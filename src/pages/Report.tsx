import { useMemo } from 'react';
import { useStore } from '../store';
import { computeTax } from '../lib/tax';
import { yen } from '../lib/format';
import { categoryLabel } from '../data/categories';
import { downloadText, transactionsToCsv } from '../lib/csv';
import { YearSelect } from '../components/YearSelect';
import { FILING_LABEL } from '../types';

export function Report() {
  const { state } = useStore();
  const calc = useMemo(
    () => computeTax(state.transactions, state.settings, state.year),
    [state.transactions, state.settings, state.year],
  );

  const exportCsv = () => {
    const txs = state.transactions
      .filter((t) => t.date.startsWith(`${state.year}-`))
      .sort((a, b) => a.date.localeCompare(b.date));
    downloadText(`shinkoku-${state.year}-transactions.csv`, transactionsToCsv(txs));
  };

  const refund = calc.finalTax < 0;

  return (
    <div className="page report">
      <header className="page-head">
        <h1>申告サマリー</h1>
        <YearSelect />
      </header>

      <p className="report-sub">
        {state.year}年分・{FILING_LABEL[state.settings.filingType]}
      </p>

      <div className="card table-card">
        <h3>収支内訳(損益)</h3>
        <table>
          <tbody>
            <tr className="strong">
              <td>売上(収入)金額</td>
              <td>{yen(calc.revenue)}</td>
            </tr>
            {calc.expensesByCategory.map((e) => (
              <tr key={e.category} className="indent">
                <td>{categoryLabel(e.category)}</td>
                <td>{yen(e.amount)}</td>
              </tr>
            ))}
            <tr className="strong">
              <td>経費合計</td>
              <td>{yen(calc.expenseTotal)}</td>
            </tr>
            <tr>
              <td>差引金額</td>
              <td>{yen(calc.profit)}</td>
            </tr>
            <tr>
              <td>青色申告特別控除</td>
              <td>−{yen(calc.blueDeduction).slice(1)}</td>
            </tr>
            <tr className="strong total">
              <td>事業所得(合計所得金額)</td>
              <td>{yen(calc.businessIncome)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="card table-card">
        <h3>所得控除</h3>
        <table>
          <tbody>
            {calc.deductionItems.length === 0 && (
              <tr>
                <td>適用される控除はありません</td>
                <td>—</td>
              </tr>
            )}
            {calc.deductionItems.map((d) => (
              <tr key={d.label}>
                <td>{d.label}</td>
                <td>{yen(d.amount)}</td>
              </tr>
            ))}
            <tr className="strong total">
              <td>所得控除合計</td>
              <td>{yen(calc.deductionTotal)}</td>
            </tr>
          </tbody>
        </table>
        <p className="help">控除の金額は「設定」タブで入力できます。</p>
      </div>

      <div className="card table-card">
        <h3>税額の計算</h3>
        <table>
          <tbody>
            <tr>
              <td>課税所得金額(千円未満切捨て)</td>
              <td>{yen(calc.taxableIncome)}</td>
            </tr>
            <tr>
              <td>所得税</td>
              <td>{yen(calc.incomeTax)}</td>
            </tr>
            <tr>
              <td>復興特別所得税(2.1%)</td>
              <td>{yen(calc.reconstructionTax)}</td>
            </tr>
            <tr className="strong">
              <td>所得税及び復興特別所得税の額</td>
              <td>{yen(calc.totalTax)}</td>
            </tr>
            {calc.withholding > 0 && (
              <tr>
                <td>源泉徴収税額</td>
                <td>−{yen(calc.withholding).slice(1)}</td>
              </tr>
            )}
            <tr className={`strong total ${refund ? 'pos-row' : ''}`}>
              <td>{refund ? '還付される税金' : '申告納税額(100円未満切捨て)'}</td>
              <td>{yen(Math.abs(calc.finalTax))}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="card table-card">
        <h3>参考(申告後に納付)</h3>
        <table>
          <tbody>
            <tr>
              <td>住民税(概算: 所得割10%+均等割)</td>
              <td>{yen(calc.residentTax)}</td>
            </tr>
            <tr>
              <td>個人事業税(概算: 税率5%の業種)</td>
              <td>{yen(calc.businessTax)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="report-actions no-print">
        <button className="btn primary" onClick={() => window.print()}>
          印刷 / PDF保存
        </button>
        <button className="btn ghost" onClick={exportCsv}>
          取引CSVを書き出す
        </button>
      </div>

      <p className="disclaimer">
        ※ 本アプリの計算は簡易シミュレーションです。e-Tax・確定申告書等作成コーナーへの転記時は、国税庁の最新情報および税理士の確認のもとで申告してください。住民税・事業税は自治体や業種により異なります。
      </p>
    </div>
  );
}
