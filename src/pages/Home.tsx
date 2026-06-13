import { useMemo } from 'react';
import { useStore } from '../store';
import { computeTax } from '../lib/tax';
import { yen } from '../lib/format';
import { BarChart } from '../components/BarChart';
import { YearSelect } from '../components/YearSelect';
import { FILING_LABEL } from '../types';

interface HomeProps {
  onNavigate: (tab: 'swipe' | 'tx' | 'report' | 'settings') => void;
}

export function Home({ onNavigate }: HomeProps) {
  const { state } = useStore();
  const calc = useMemo(
    () => computeTax(state.transactions, state.settings, state.year),
    [state.transactions, state.settings, state.year],
  );
  const pending = state.transactions.filter((t) => t.status === 'pending').length;
  const empty = state.transactions.length === 0;

  // 確定申告期限(翌年3月15日)までの日数
  const deadline = new Date(state.year + 1, 2, 15);
  const daysLeft = Math.ceil((deadline.getTime() - Date.now()) / 86_400_000);

  const refund = calc.finalTax < 0;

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
          <span className="stat-label">事業所得({FILING_LABEL[state.settings.filingType]}適用後)</span>
          <strong>{yen(calc.businessIncome)}</strong>
        </div>
      </div>

      <div className={`card tax-card ${refund ? 'refund' : ''}`}>
        <span className="tax-card-label">{refund ? '還付される見込み額' : '予想納税額(所得税+復興特別所得税)'}</span>
        <strong className="tax-card-amount">{yen(Math.abs(calc.finalTax))}</strong>
        <div className="tax-card-rows">
          <span>
            所得税等 {yen(calc.totalTax)}
            {calc.withholding > 0 && <> − 源泉徴収 {yen(calc.withholding)}</>}
          </span>
          <span>住民税(概算) {yen(calc.residentTax)}</span>
          {calc.businessTax > 0 && <span>個人事業税(概算) {yen(calc.businessTax)}</span>}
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

      {daysLeft >= 0 && daysLeft <= 400 && (
        <div className="card deadline">
          <span>
            {state.year}年分の申告期限 <strong>{state.year + 1}年3月15日</strong>
          </span>
          <span className="deadline-days">
            あと<strong>{daysLeft}</strong>日
          </span>
        </div>
      )}
    </div>
  );
}
