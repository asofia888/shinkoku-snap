import { useMemo, useRef, useState } from 'react';
import { useStore } from '../store';
import { assetLabel, Transaction } from '../types';
import { categoryLabel, guessCategory } from '../data/categories';
import { shortDate, uid, yen } from '../lib/format';
import {
  AmountMode,
  defaultAmountMode,
  excludeDuplicates,
  parseCsv,
  ParsedCsv,
  readFileText,
  rowKey,
  rowType,
  splitRefunds,
} from '../lib/csv';
import { transferWarning } from '../lib/transfer';
import { AI_FAILED_HINT, aiCategorize } from '../lib/categorize';
import { Sheet } from '../components/Sheet';
import { TransactionForm } from '../components/TransactionForm';
import { YearSelect } from '../components/YearSelect';

type Filter = 'all' | 'income' | 'expense' | 'pending' | 'private';

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'すべて' },
  { id: 'income', label: '収入' },
  { id: 'expense', label: '支出' },
  { id: 'pending', label: '未仕分け' },
  { id: 'private', label: '対象外' },
];

export function Transactions() {
  const { state, actions } = useStore();
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [adding, setAdding] = useState(false);
  const [csv, setCsv] = useState<(ParsedCsv & { text: string }) | null>(null);
  const importRows = csv?.rows ?? null;
  const [amountMode, setAmountMode] = useState<AmountMode>('sign');
  const [importing, setImporting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return state.transactions
      .filter((t) => t.date.startsWith(`${state.year}-`))
      .filter((t) => {
        if (filter === 'income') return t.type === 'income';
        if (filter === 'expense') return t.type === 'expense';
        if (filter === 'pending') return t.status === 'pending';
        if (filter === 'private') return t.status === 'private';
        return true;
      })
      .filter((t) => !q || t.description.toLowerCase().includes(q) || (t.memo ?? '').toLowerCase().includes(q))
      .sort((a, b) => (a.date === b.date ? b.createdAt - a.createdAt : b.date.localeCompare(a.date)));
  }, [state.transactions, state.year, filter, query]);

  const groups = useMemo(() => {
    const map = new Map<string, Transaction[]>();
    for (const t of list) {
      const key = t.date.slice(0, 7);
      const arr = map.get(key) ?? [];
      arr.push(t);
      map.set(key, arr);
    }
    return [...map.entries()];
  }, [list]);

  const onCsvFile = async (file: File) => {
    try {
      const text = await readFileText(file);
      const parsed = parseCsv(text);
      if (parsed.rows.length === 0 && parsed.amountColumns.length === 0) {
        alert('CSVから取引を読み取れませんでした。「日付・摘要・金額」を含むCSVを指定してください。');
        return;
      }
      setAmountMode(defaultAmountMode(parsed));
      setCsv({ ...parsed, text });
    } catch {
      alert('ファイルの読み込みに失敗しました。');
    }
  };

  const closeImport = () => {
    setCsv(null);
    // 同じファイルをもう一度選べるようにする
    if (fileRef.current) fileRef.current.value = '';
  };

  const importPlan = useMemo(() => {
    if (!importRows) return null;
    const { rows, refunds } = splitRefunds(importRows, amountMode);
    return { ...excludeDuplicates(rows, state.transactions), refunds };
  }, [importRows, amountMode, state.transactions]);

  const freshIncomes = importPlan && amountMode === 'sign' ? importPlan.fresh.filter((r) => r.amount > 0) : [];
  const earlyIncomes = freshIncomes.filter((r) => /^\d{4}-0[12]-/.test(r.date)).length;
  const transferCount =
    importPlan?.fresh.filter((r) => transferWarning(r.description, rowType(r, amountMode)) !== null).length ?? 0;

  const confirmImport = async () => {
    if (!importPlan || importPlan.fresh.length === 0 || importing) return;
    const typed = importPlan.fresh.map((r) => ({ r, type: rowType(r, amountMode) }));

    let categories: string[];
    let failed = 0;
    if (state.aiCategorization) {
      setImporting(true);
      try {
        const result = await aiCategorize(typed.map(({ r, type }) => ({ description: r.description, type })));
        categories = result.categories;
        failed = result.failed;
      } finally {
        setImporting(false);
      }
    } else {
      categories = typed.map(({ r, type }) => guessCategory(r.description, type));
    }

    const txs: Transaction[] = typed.map(({ r, type }, i) => ({
      id: uid(),
      date: r.date,
      description: r.description,
      amount: Math.abs(r.amount),
      type,
      category: categories[i],
      status: 'pending' as const,
      businessRatio: 100,
      createdAt: Date.now(),
      importKey: rowKey(r),
      // 入出金の明細の日付は入金日。発生日を後で直せるよう、入金日を別に残す
      ...(type === 'income' && amountMode === 'sign' ? { paidDate: r.date } : {}),
    }));
    actions.addTxs(txs);
    closeImport();
    if (failed > 0)
      alert(
        `${txs.length}件を取り込みました。うち${failed}件はAIで判定できなかったため、キーワードで勘定科目を判定しました。${AI_FAILED_HINT}`,
      );
  };

  return (
    <div className="page">
      <header className="page-head">
        <h1>取引</h1>
        <YearSelect />
      </header>

      <div className="toolbar">
        <button className="btn primary small" onClick={() => setAdding(true)}>
          ＋ 追加
        </button>
        <button className="btn ghost small" onClick={() => fileRef.current?.click()}>
          CSV取込
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".csv,text/csv"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void onCsvFile(f);
          }}
        />
        <input
          className="search"
          type="search"
          placeholder="摘要を検索"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      <div className="chips">
        {FILTERS.map((f) => (
          <button key={f.id} className={`chip ${filter === f.id ? 'on' : ''}`} onClick={() => setFilter(f.id)}>
            {f.label}
          </button>
        ))}
      </div>

      {groups.length === 0 && (
        <div className="card empty-list">
          <p>{state.year}年の取引はまだありません。「＋ 追加」または「CSV取込」から登録してください。</p>
        </div>
      )}

      {groups.map(([month, txs]) => (
        <section key={month} className="month-group">
          <h3 className="month-label">
            {Number(month.slice(5, 7))}月
            <span className="month-sum">{txs.length}件</span>
          </h3>
          <div className="card list-card">
            {txs.map((t) => (
              <button key={t.id} className="row" onClick={() => setEditing(t)}>
                <span className="row-date">{shortDate(t.date)}</span>
                <span className="row-main">
                  <span className="row-desc">{t.description}</span>
                  <span className="row-chips">
                    {t.status === 'business' && <em className="chip tiny">{categoryLabel(t.category)}</em>}
                    {t.status === 'business' && t.asset && (
                      <em className="chip tiny">{assetLabel(t.asset)}</em>
                    )}
                    {t.status === 'pending' && <em className="chip tiny warn">未仕分け</em>}
                    {t.status === 'private' && <em className="chip tiny mute">対象外</em>}
                    {t.type === 'expense' && t.status === 'business' && t.businessRatio < 100 && (
                      <em className="chip tiny">按分{t.businessRatio}%</em>
                    )}
                  </span>
                </span>
                <span className={`row-amount ${t.type === 'income' ? 'pos' : 'neg'}`}>
                  {t.type === 'income' ? '+' : '−'}
                  {yen(t.amount)}
                </span>
              </button>
            ))}
          </div>
        </section>
      ))}

      {adding && (
        <Sheet title="取引を追加" onClose={() => setAdding(false)}>
          <TransactionForm
            onSave={(tx) => {
              actions.addTxs([tx]);
              setAdding(false);
            }}
            onClose={() => setAdding(false)}
          />
        </Sheet>
      )}

      {editing && (
        <Sheet title="取引を編集" onClose={() => setEditing(null)}>
          <TransactionForm
            initial={editing}
            onSave={(tx) => {
              actions.updateTx(tx);
              setEditing(null);
            }}
            onDelete={() => {
              if (confirm('この取引を削除しますか?')) {
                actions.removeTx(editing.id);
                setEditing(null);
              }
            }}
            onClose={() => setEditing(null)}
          />
        </Sheet>
      )}

      {csv && (
        <Sheet title={`CSV取込(${csv.rows.length}件)`} onClose={closeImport}>
          <div className="import-box">
            <p className="help">
              読み取った取引は<strong>未仕分け</strong>として追加され、スワイプで仕分けできます。
            </p>
            {state.aiCategorization && (
              <p className="help">AIで勘定科目を自動判定してから取り込みます。</p>
            )}
            {csv.amountColumns.length > 1 && (
              <label className="field">
                <span>金額の列(下のプレビューの金額が違う場合は選び直してください)</span>
                <select
                  value={csv.amountColumn ?? 'auto'}
                  onChange={(e) => {
                    const col = e.target.value === 'auto' ? null : Number(e.target.value);
                    const parsed = parseCsv(csv.text, col);
                    setCsv({ ...parsed, text: csv.text });
                    setAmountMode(defaultAmountMode(parsed));
                  }}
                >
                  {csv.amountColumn === null && <option value="auto">自動(行ごとに推測)</option>}
                  {csv.amountColumns.map((c) => (
                    <option key={c.index} value={c.index}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {csv.skipped > 0 && (
              <p className="warn-box">金額を読み取れない行が{csv.skipped}件あり、取り込みません(金額が空欄や0円の行など)。</p>
            )}
            <div className="field">
              <span>金額の扱い(明細の内容から自動で選んでいます。下のプレビューで収入/支出を確認してください)</span>
              <div className="radio-col">
                <label>
                  <input
                    type="radio"
                    checked={amountMode === 'sign'}
                    onChange={() => setAmountMode('sign')}
                  />
                  マイナス=支出 / プラス=収入(銀行明細など)
                </label>
                <label>
                  <input
                    type="radio"
                    checked={amountMode === 'expense'}
                    onChange={() => setAmountMode('expense')}
                  />
                  すべて支出(クレジットカード明細など)
                </label>
                <label>
                  <input
                    type="radio"
                    checked={amountMode === 'income'}
                    onChange={() => setAmountMode('income')}
                  />
                  すべて収入(売上一覧など)
                </label>
              </div>
            </div>
            {importPlan && importPlan.refunds.length > 0 && (
              <div className="warn-box">
                <p>
                  マイナスの金額の行が{importPlan.refunds.length}件あります。
                  {amountMode === 'expense' ? '返品・返金' : '売上の取消・返金'}
                  とみなして取り込みません。元の取引をスワイプで「対象外」にするか、「取引」タブで金額を減らしてください。
                </p>
                {importPlan.refunds.slice(0, 5).map((r, i) => (
                  <div key={i} className="import-row">
                    <span>{r.date}</span>
                    <span className="import-desc">{r.description}</span>
                    <span>{yen(r.amount)}</span>
                  </div>
                ))}
                {importPlan.refunds.length > 5 && <p className="help">…ほか {importPlan.refunds.length - 5} 件</p>}
              </div>
            )}
            {importPlan && importPlan.duplicates > 0 && (
              <p className="warn-box">
                {importPlan.fresh.length === 0
                  ? 'すべて登録済みの取引です。二重計上を防ぐため取り込みません。'
                  : `うち${importPlan.duplicates}件は登録済みの取引と同じ明細のため、二重計上を防ぐために取り込みません。`}
              </p>
            )}
            {importPlan && importPlan.similar.length > 0 && (
              <div className="warn-box">
                <p>
                  日付と金額が同じ取引が登録済みの行が{importPlan.similar.length}
                  件あります。以前に取り込んで摘要を編集した取引なら、二重計上になります。取り込んだ後、重複していれば削除してください。
                </p>
                {importPlan.similar.slice(0, 5).map((r, i) => (
                  <div key={i} className="import-row">
                    <span>{r.date}</span>
                    <span className="import-desc">{r.description}</span>
                    <span>{yen(Math.abs(r.amount))}</span>
                  </div>
                ))}
                {importPlan.similar.length > 5 && <p className="help">…ほか {importPlan.similar.length - 5} 件</p>}
              </div>
            )}
            {freshIncomes.length > 0 && (
              <p className="warn-box">
                収入{freshIncomes.length}件は、明細の日付(入金日)で登録します。売上は納品・サービスの提供を終えた日(発生日)の年分に計上するため、年をまたぐ入金は取込後に「取引」で発生日を直してください。
                {earlyIncomes > 0 && `1〜2月の入金が${earlyIncomes}件あり、前年分の売上の可能性があります。`}
              </p>
            )}
            {transferCount > 0 && (
              <p className="warn-box">
                カードの引き落とし・ATM・口座間の振替のように見える行が{transferCount}
                件あります。計上すると二重になることがあるため、仕分けカードの案内を確認して「対象外」にしてください。
              </p>
            )}
            {importPlan && importPlan.fresh.length > 0 && (
              <div className="import-preview">
                {importPlan.fresh.slice(0, 5).map((r, i) => {
                  const income = rowType(r, amountMode) === 'income';
                  return (
                    <div key={i} className="import-row">
                      <span>{r.date}</span>
                      <span className="import-desc">{r.description}</span>
                      <span className={income ? 'pos' : 'neg'}>
                        {income ? '収入 +' : '支出 −'}
                        {yen(Math.abs(r.amount))}
                      </span>
                    </div>
                  );
                })}
                {importPlan.fresh.length > 5 && <p className="help">…ほか {importPlan.fresh.length - 5} 件</p>}
              </div>
            )}
            <div className="form-actions">
              <button className="btn ghost" onClick={closeImport} disabled={importing}>
                キャンセル
              </button>
              <button
                className="btn primary"
                onClick={() => void confirmImport()}
                disabled={importing || !importPlan || importPlan.fresh.length === 0}
              >
                {importing ? 'AI判定中…' : `${importPlan?.fresh.length ?? 0}件を取り込む`}
              </button>
            </div>
          </div>
        </Sheet>
      )}
    </div>
  );
}
