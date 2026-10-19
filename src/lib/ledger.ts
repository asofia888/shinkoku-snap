import { categoryLabel } from '../data/categories';
import {
  Asset,
  BALANCE_ASSET_KEYS,
  BALANCE_LABEL,
  BALANCE_LIABILITY_KEYS,
  BalanceItems,
  Settings,
  Transaction,
} from '../types';
import { depreciationFor } from './depreciation';
import { balancesFor, businessAmount, TaxResult } from './tax';

/**
 * 複式簿記の帳簿(簡易版)。
 * 事業用と個人のお金を分けていない前提で、売上の入金は「事業主貸」、経費の支払いは「事業主借」で処理する。
 * 取引は発生した日(売上は請求・納品の日)で記録されている前提。年末の現金・預金・売掛金などの残高は、
 * 入力された期首・期末残高との差額を事業主貸・事業主借で調整する。
 */

export interface JournalEntry {
  date: string;
  debit: string;
  credit: string;
  amount: number;
  memo: string;
}

const OWNER_DRAW = '事業主貸';
const OWNER_CONTRIB = '事業主借';
const CAPITAL = '元入金';
const DEPRECIATION = '減価償却費';
const INVENTORY = '商品';
const PURCHASES = '仕入高';

function assetAccount(asset: Asset): string {
  return asset.method === 'lump' ? '一括償却資産' : '工具器具備品';
}

/** 貸借対照表の科目名(棚卸資産は帳簿上「商品」) */
function balanceAccount(key: keyof BalanceItems): string {
  return key === 'inventory' ? INVENTORY : BALANCE_LABEL[key];
}

export function buildJournal(transactions: Transaction[], settings: Settings, year: number, calc: TaxResult): JournalEntry[] {
  const prefix = `${year}-`;
  const end = `${year}-12-31`;
  const entries: JournalEntry[] = [];
  const push = (date: string, debit: string, credit: string, amount: number, memo: string) => {
    if (amount > 0) entries.push({ date, debit, credit, amount, memo });
  };

  const bal = balancesFor(settings, year);
  push(`${year}-01-01`, PURCHASES, INVENTORY, bal.opening.inventory, '期首商品棚卸高');

  const txs = transactions
    .filter((t) => t.status === 'business' && t.date.startsWith(prefix))
    .sort((a, b) => (a.date === b.date ? a.createdAt - b.createdAt : a.date.localeCompare(b.date)));
  for (const t of txs) {
    // 源泉徴収された所得税も個人の税金の前払いなので、額面の全額を事業主貸とする
    if (t.type === 'income')
      push(
        t.date,
        OWNER_DRAW,
        categoryLabel(t.category),
        t.amount,
        t.withholding ? `${t.description}(源泉徴収税額${t.withholding.toLocaleString('ja-JP')}円を含む)` : t.description,
      );
    else if (t.asset) push(t.date, assetAccount(t.asset), OWNER_CONTRIB, t.amount, t.description);
    else push(t.date, categoryLabel(t.category), OWNER_CONTRIB, businessAmount(t), t.description);
  }

  // 決算整理: 減価償却(家事分は事業主貸)・期末棚卸・残高の調整
  for (const a of calc.assets) {
    const account = assetAccount(a.asset);
    // 除却・売却した年は、その日付で償却と除却を記帳する
    const date = a.asset.disposal && a.disposedValue > 0 ? a.asset.disposal.date : end;
    push(date, DEPRECIATION, account, a.businessDepreciation, `${a.description} 減価償却`);
    push(date, OWNER_DRAW, account, a.depreciation - a.businessDepreciation, `${a.description} 減価償却(家事分)`);
    // 除却の事業分は固定資産除却損、家事分と売却(譲渡所得になる)は事業主貸で資産から外す
    push(date, categoryLabel('disposal_loss'), account, a.disposalLoss, `${a.description} 除却`);
    const sold = a.asset.disposal?.kind === 'sale';
    push(date, OWNER_DRAW, account, a.disposedValue - a.disposalLoss, `${a.description} ${sold ? '売却' : '除却(家事分)'}`);
  }
  push(end, INVENTORY, PURCHASES, bal.closing.inventory, '期末商品棚卸高');
  // 資産の増加・負債の減少は事業主借、資産の減少・負債の増加は事業主貸で調整する
  for (const key of BALANCE_ASSET_KEYS) {
    if (key === 'inventory') continue;
    const d = bal.closing[key] - bal.opening[key];
    const memo = `${BALANCE_LABEL[key]}の残高調整`;
    if (d > 0) push(end, balanceAccount(key), OWNER_CONTRIB, d, memo);
    else push(end, OWNER_DRAW, balanceAccount(key), -d, memo);
  }
  for (const key of BALANCE_LIABILITY_KEYS) {
    const d = bal.closing[key] - bal.opening[key];
    const memo = `${BALANCE_LABEL[key]}の残高調整`;
    if (d > 0) push(end, OWNER_DRAW, balanceAccount(key), d, memo);
    else push(end, balanceAccount(key), OWNER_CONTRIB, -d, memo);
  }
  return entries;
}

export interface BalanceRow {
  label: string;
  opening: number;
  closing: number;
}

export interface BalanceSheet {
  assets: BalanceRow[];
  liabilities: BalanceRow[];
  /** 期首・期末の資産合計と、負債・資本の合計 */
  assetTotal: { opening: number; closing: number };
  liabilityTotal: { opening: number; closing: number };
  balanced: boolean;
}

/** 減価償却資産の期首・期末の未償却残高(科目別) */
function depreciableBalances(transactions: Transaction[], year: number): Map<string, { opening: number; closing: number }> {
  const out = new Map<string, { opening: number; closing: number }>();
  for (const t of transactions) {
    if (t.status !== 'business' || t.type !== 'expense' || !t.asset) continue;
    const startYear = Number(t.date.slice(0, 4));
    if (startYear > year) continue;
    const opening = startYear < year ? depreciationFor(t.amount, t.date, t.asset, year - 1).bookValue : 0;
    const closing = depreciationFor(t.amount, t.date, t.asset, year).bookValue;
    const key = assetAccount(t.asset);
    const cur = out.get(key) ?? { opening: 0, closing: 0 };
    out.set(key, { opening: cur.opening + opening, closing: cur.closing + closing });
  }
  return out;
}

export function buildBalanceSheet(
  transactions: Transaction[],
  settings: Settings,
  year: number,
  journal: JournalEntry[],
  calc: TaxResult,
): BalanceSheet {
  const bal = balancesFor(settings, year);
  const assets: BalanceRow[] = BALANCE_ASSET_KEYS.map((k) => ({
    label: BALANCE_LABEL[k],
    opening: bal.opening[k],
    closing: bal.closing[k],
  }));
  for (const [label, v] of depreciableBalances(transactions, year)) assets.push({ label, ...v });
  const liabilities: BalanceRow[] = BALANCE_LIABILITY_KEYS.map((k) => ({
    label: BALANCE_LABEL[k],
    opening: bal.opening[k],
    closing: bal.closing[k],
  }));

  const sum = (rows: BalanceRow[], k: 'opening' | 'closing') => rows.reduce((s, r) => s + r[k], 0);
  const capital = sum(assets, 'opening') - sum(liabilities, 'opening');
  const draw = journal.filter((e) => e.debit === OWNER_DRAW).reduce((s, e) => s + e.amount, 0);
  const contrib = journal.filter((e) => e.credit === OWNER_CONTRIB).reduce((s, e) => s + e.amount, 0);

  assets.push({ label: OWNER_DRAW, opening: 0, closing: draw });
  liabilities.push(
    { label: OWNER_CONTRIB, opening: 0, closing: contrib },
    { label: CAPITAL, opening: capital, closing: capital },
    { label: '青色申告特別控除前の所得金額', opening: 0, closing: calc.profit },
  );
  const assetTotal = { opening: sum(assets, 'opening'), closing: sum(assets, 'closing') };
  const liabilityTotal = { opening: sum(liabilities, 'opening'), closing: sum(liabilities, 'closing') };
  return {
    assets: assets.filter((r) => r.opening !== 0 || r.closing !== 0),
    liabilities: liabilities.filter((r) => r.opening !== 0 || r.closing !== 0 || r.label === CAPITAL),
    assetTotal,
    liabilityTotal,
    balanced: assetTotal.opening === liabilityTotal.opening && assetTotal.closing === liabilityTotal.closing,
  };
}

const quote = (s: string) => `"${s.replace(/"/g, '""')}"`;

export function journalToCsv(entries: JournalEntry[]): string {
  const lines = entries.map((e) => [e.date, e.debit, e.amount, e.credit, e.amount, quote(e.memo)].join(','));
  return '﻿' + ['日付,借方科目,借方金額,貸方科目,貸方金額,摘要', ...lines].join('\r\n');
}

/** 貸方が増える科目(負債・資本・収益) */
function isCreditNature(account: string, revenueAccounts: Set<string>): boolean {
  return (
    revenueAccounts.has(account) ||
    account === OWNER_CONTRIB ||
    account === CAPITAL ||
    BALANCE_LIABILITY_KEYS.some((k) => BALANCE_LABEL[k] === account)
  );
}

/** 総勘定元帳(科目ごとの取引と残高)。資産・負債の科目は期首残高から始める */
export function ledgerToCsv(entries: JournalEntry[], settings: Settings, year: number, transactions: Transaction[]): string {
  const revenueAccounts = new Set(
    transactions.filter((t) => t.type === 'income').map((t) => categoryLabel(t.category)),
  );
  const bal = balancesFor(settings, year);
  const opening = new Map<string, number>();
  for (const k of [...BALANCE_ASSET_KEYS, ...BALANCE_LIABILITY_KEYS]) {
    if (bal.opening[k] !== 0) opening.set(balanceAccount(k), bal.opening[k]);
  }
  for (const [label, v] of depreciableBalances(transactions, year)) if (v.opening !== 0) opening.set(label, v.opening);

  const byAccount = new Map<string, { date: string; other: string; memo: string; debit: number; credit: number }[]>();
  const add = (account: string, row: { date: string; other: string; memo: string; debit: number; credit: number }) => {
    const list = byAccount.get(account) ?? [];
    list.push(row);
    byAccount.set(account, list);
  };
  for (const e of entries) {
    add(e.debit, { date: e.date, other: e.credit, memo: e.memo, debit: e.amount, credit: 0 });
    add(e.credit, { date: e.date, other: e.debit, memo: e.memo, debit: 0, credit: e.amount });
  }
  for (const account of opening.keys()) if (!byAccount.has(account)) byAccount.set(account, []);

  const lines: string[] = [];
  for (const account of [...byAccount.keys()].sort((a, b) => a.localeCompare(b, 'ja'))) {
    const credit = isCreditNature(account, revenueAccounts);
    let balance = opening.get(account) ?? 0;
    if (balance !== 0) lines.push([quote(account), `${year}-01-01`, '', '前期繰越', '', '', balance].join(','));
    for (const r of byAccount.get(account) ?? []) {
      balance += credit ? r.credit - r.debit : r.debit - r.credit;
      lines.push([quote(account), r.date, quote(r.other), quote(r.memo), r.debit || '', r.credit || '', balance].join(','));
    }
  }
  return '﻿' + ['勘定科目,日付,相手科目,摘要,借方金額,貸方金額,残高', ...lines].join('\r\n');
}
