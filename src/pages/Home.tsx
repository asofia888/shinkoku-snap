import { useMemo } from 'react';
import { useStore } from '../store';
import { computeTax, surtaxNames } from '../lib/tax';
import { computeConsumptionTax } from '../lib/consumptionTax';
import { backupReminder, downloadBackup } from '../lib/backup';
import { yen } from '../lib/format';
import { BarChart } from '../components/BarChart';
import { YearSelect } from '../components/YearSelect';
import { DeadlineCard } from '../components/DeadlineCard';
import { filingSeasonYear } from '../lib/deadlines';

interface HomeProps {
  onNavigate: (tab: 'swipe' | 'tx' | 'report' | 'settings') => void;
}

export function Home({ onNavigate }: HomeProps) {
  const { state, settings, actions, backup } = useStore();
  const calc = useMemo(
    () => computeTax(state.transactions, settings, state.year),
    [state.transactions, settings, state.year],
  );
  const ct = useMemo(
    () => computeConsumptionTax(state.transactions, settings, state.year),
    [state.transactions, settings, state.year],
  );
  const pending = state.transactions.filter((t) => t.status === 'pending').length;
  const empty = state.transactions.length === 0;
  const remind = backupReminder(backup, !empty);

  // 確定申告の時期(1〜3月)に、前年分の取引があるのに別の年分を表示していれば切り替えを案内する
  const season = filingSeasonYear();
  const otherSeasonYear =
    season !== null && state.year !== season && state.transactions.some((t) => t.date.startsWith(`${season}-`))
      ? season
      : null;

  const refund = calc.finalTax < 0;

  const exportBackup = async () => {
    if (await downloadBackup(state)) actions.markBackedUp();
    else alert('バックアップは保存されていません。共有シートで「ファイルに保存」などを選んでください。');
  };

  return (
    <div className="page">
      <header className="page-head">
        <h1 className="app-title">申告スナップ</h1>
        <YearSelect />
      </header>

      {empty && (
        <div className="card welcome">
          <h2>ようこそ 👋</h2>
          <p>
            スワイプで経費を仕分けして、確定申告の数字を自動計算するアプリです。まずは取引を追加するか、設定からサンプルデータを読み込んでみてください。
          </p>
          <p>
            申告区分は<strong>白色申告</strong>になっています。青色申告の承認を受けている場合は、「設定」で申告区分を変更してください。
          </p>
          <div className="welcome-actions">
            <button className="btn primary" onClick={() => onNavigate('tx')}>
              取引を追加する
            </button>
            <button className="btn ghost" onClick={() => onNavigate('settings')}>
              サンプルを試す
            </button>
          </div>
        </div>
      )}

      {otherSeasonYear !== null && (
        <div className="card season-switch">
          <p>
            いまは<strong>{otherSeasonYear}年分</strong>の確定申告の時期です(表示中は{state.year}年分)。
          </p>
          <button className="btn primary small" onClick={() => actions.setYear(otherSeasonYear)}>
            {otherSeasonYear}年分を表示する
          </button>
        </div>
      )}

      {pending > 0 && (
        <button className="banner" onClick={() => onNavigate('swipe')}>
          <span className="banner-num">{pending}</span>
          <span className="banner-text">
            未仕分けの取引があります
            <small>スワイプでサクッと仕分けましょう</small>
          </span>
          <span className="banner-arrow">→</span>
        </button>
      )}

      {remind && (
        <div className="card backup-remind">
          <p>
            <strong>{remind}</strong>
            データはこの端末のブラウザにだけ保存されています。端末の故障やブラウザのデータ削除に備えて、バックアップを書き出しておきましょう。
          </p>
          <button
            className="btn ghost small"
            onClick={() => void exportBackup()}
          >
            バックアップを書き出す
          </button>
        </div>
      )}

      <div className="stat-grid">
        <div className="card stat">
          <span className="stat-label">売上</span>
          <strong className="pos">{yen(calc.revenue)}</strong>
        </div>
        <div className="card stat">
          <span className="stat-label">経費</span>
          <strong className="neg">{yen(calc.expenseTotal)}</strong>
        </div>
        <div className="card stat wide">
          <span className="stat-label">
            事業所得{calc.blueDeduction > 0 && `(青色申告特別控除${yen(calc.blueDeduction)}適用後)`}
          </span>
          <strong>{yen(calc.businessIncome)}</strong>
        </div>
      </div>

      <div className={`card tax-card ${refund ? 'refund' : ''}`}>
        <span className="tax-card-label">{refund ? '還付される見込み額' : `予想納税額(${['所得税', ...surtaxNames(state.year).names].join('+')})`}</span>
        <strong className="tax-card-amount">{yen(Math.abs(calc.finalTax))}</strong>
        <div className="tax-card-rows">
          <span>
            所得税等 {yen(calc.totalTax)}
            {calc.withholding > 0 && <> − 源泉徴収 {yen(calc.withholding)}</>}
            {calc.prepaidTax > 0 && <> − 予定納税 {yen(calc.prepaidTax)}</>}
          </span>
          <span>
            住民税(概算{calc.residentTax < 0 && '・還付'}) {yen(Math.abs(calc.residentTax))}
          </span>
          {calc.businessTax > 0 && <span>個人事業税(概算) {yen(calc.businessTax)}</span>}
          {ct.method && <span>消費税(概算) {yen(ct.total)}</span>}
          {calc.nhi && (
            <span>
              国民健康保険料({calc.nhi.fiscalYear}年度の概算) {yen(calc.nhi.total)}
            </span>
          )}
        </div>
        <button className="tax-card-link" onClick={() => onNavigate('report')}>
          計算の内訳を見る →
        </button>
      </div>

      <div className="card">
        <div className="card-head">
          <h3>月別の収支</h3>
          <div className="legend">
            <i className="dot green" />
            収入
            <i className="dot red" />
            経費
          </div>
        </div>
        <BarChart income={calc.monthlyIncome} expense={calc.monthlyExpense} />
      </div>

      <DeadlineCard blueLimit={calc.blueLimit} refund={refund} />
    </div>
  );
}
