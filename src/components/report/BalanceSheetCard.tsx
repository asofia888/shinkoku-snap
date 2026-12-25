import { useMemo } from 'react';
import { useStore } from '../../store';
import { TaxResult } from '../../lib/tax';
import { buildBalanceSheet, buildJournal, journalToCsv, ledgerToCsv } from '../../lib/ledger';
import { downloadText } from '../../lib/csv';
import { yen } from '../../lib/format';

/** 複式簿記の帳簿(仕訳帳・総勘定元帳のCSV)と貸借対照表 */
export function BalanceSheetCard({ calc }: { calc: TaxResult }) {
  const { state, settings } = useStore();
  const { transactions, year } = state;
  const journal = useMemo(() => buildJournal(transactions, settings, year, calc), [transactions, settings, year, calc]);
  const bs = useMemo(
    () => buildBalanceSheet(transactions, settings, year, journal, calc),
    [transactions, settings, year, journal, calc],
  );
  const pending = transactions.filter((t) => t.status === 'pending' && t.date.startsWith(`${year}-`)).length;

  const rows = (list: typeof bs.assets) =>
    list.map((r) => (
      <tr key={r.label}>
        <td>{r.label}</td>
        <td>{yen(r.opening)}</td>
        <td>{yen(r.closing)}</td>
      </tr>
    ));

  return (
    <div className="card table-card">
      <h3>貸借対照表(複式簿記)</h3>
      {pending > 0 && <p className="warn-box">未仕分けの取引が{pending}件あります。仕分けてから帳簿を作成してください。</p>}
      {!bs.balanced && <p className="warn-box">貸借が一致していません。期首・期末残高の入力を確認してください。</p>}
      <table className="bs-table">
        <thead>
          <tr>
            <th>資産</th>
            <th>1月1日</th>
            <th>12月31日</th>
          </tr>
        </thead>
        <tbody>
          {rows(bs.assets)}
          <tr className="strong total">
            <td>合計</td>
            <td>{yen(bs.assetTotal.opening)}</td>
            <td>{yen(bs.assetTotal.closing)}</td>
          </tr>
        </tbody>
        <thead>
          <tr>
            <th>負債・資本</th>
            <th />
            <th />
          </tr>
        </thead>
        <tbody>
          {rows(bs.liabilities)}
          <tr className="strong total">
            <td>合計</td>
            <td>{yen(bs.liabilityTotal.opening)}</td>
            <td>{yen(bs.liabilityTotal.closing)}</td>
          </tr>
        </tbody>
      </table>
      <p className="help">
        事業用と個人のお金を分けていない前提で、売上の入金は「事業主貸」、経費の支払いは「事業主借」として記帳しています。取引は発生した日(売上は請求・納品の日)で登録し、期首・期末の残高は「設定」タブで入力してください。この帳簿が正規の簿記の要件を満たすかは、税務署や税理士に確認してください。
      </p>
      <div className="report-actions no-print">
        <button className="btn ghost" onClick={() => void downloadText(`shinkoku-${year}-journal.csv`, journalToCsv(journal))}>
          仕訳帳CSV
        </button>
        <button
          className="btn ghost"
          onClick={() => void downloadText(`shinkoku-${year}-ledger.csv`, ledgerToCsv(journal, settings, year, transactions))}
        >
          総勘定元帳CSV
        </button>
      </div>
    </div>
  );
}
