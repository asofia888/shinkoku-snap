import React, { createContext, useContext, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  Asset,
  BalanceItems,
  DEFAULT_SETTINGS,
  EMPTY_BALANCE,
  FILING_TYPES,
  Settings,
  TaxClass,
  Transaction,
  TxStatus,
  YearBalances,
} from './types';

const STORAGE_KEY = 'shinkoku-snap-v1';
const BACKUP_META_KEY = 'shinkoku-snap-backup-v1';

/** バックアップ(JSON書き出し)の状況。端末ごとの情報なのでバックアップ本体には含めない */
export interface BackupStatus {
  lastBackupAt: number | null;
  /** 取引・設定を最後に変更した日時 */
  lastChangeAt: number | null;
}

export interface State {
  transactions: Transaction[];
  settings: Settings;
  year: number;
}

type Action =
  | { type: 'add'; txs: Transaction[] }
  | { type: 'update'; tx: Transaction }
  | { type: 'remove'; id: string }
  | { type: 'classify'; id: string; status: TxStatus; category?: string }
  | { type: 'settings'; patch: Partial<Settings> }
  | { type: 'year'; year: number }
  | { type: 'replaceAll'; state: State };

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'add':
      return { ...state, transactions: [...state.transactions, ...action.txs] };
    case 'update':
      return { ...state, transactions: state.transactions.map((t) => (t.id === action.tx.id ? action.tx : t)) };
    case 'remove':
      return { ...state, transactions: state.transactions.filter((t) => t.id !== action.id) };
    case 'classify':
      return {
        ...state,
        transactions: state.transactions.map((t) =>
          t.id === action.id ? { ...t, status: action.status, category: action.category ?? t.category } : t,
        ),
      };
    case 'settings':
      return { ...state, settings: { ...state.settings, ...action.patch } };
    case 'year':
      return { ...state, year: action.year };
    case 'replaceAll':
      return action.state;
  }
}

function sanitizeAsset(raw: unknown): Asset | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const a = raw as Record<string, unknown>;
  if (a.method !== 'small' && a.method !== 'lump' && a.method !== 'straight' && a.method !== 'declining') return undefined;
  const life = typeof a.usefulLife === 'number' && a.usefulLife >= 2 && a.usefulLife <= 50 ? Math.round(a.usefulLife) : 4;
  return { method: a.method, usefulLife: life };
}

function sanitizeTx(raw: unknown): Transaction | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const t = raw as Record<string, unknown>;
  if (typeof t.id !== 'string' || typeof t.date !== 'string' || typeof t.amount !== 'number') return null;
  return {
    id: t.id,
    date: t.date,
    description: typeof t.description === 'string' ? t.description : '',
    amount: Math.abs(t.amount),
    type: t.type === 'income' ? 'income' : 'expense',
    category: typeof t.category === 'string' ? t.category : 'misc',
    status: t.status === 'business' || t.status === 'private' ? t.status : 'pending',
    businessRatio:
      typeof t.businessRatio === 'number' && t.businessRatio >= 1 && t.businessRatio <= 100
        ? Math.round(t.businessRatio)
        : 100,
    memo: typeof t.memo === 'string' ? t.memo : undefined,
    createdAt: typeof t.createdAt === 'number' ? t.createdAt : Date.now(),
    asset: t.type === 'income' ? undefined : sanitizeAsset(t.asset),
    taxClass: TAX_CLASSES.includes(t.taxClass as TaxClass) ? (t.taxClass as TaxClass) : undefined,
    noInvoice: t.type === 'expense' && t.noInvoice === true ? true : undefined,
  };
}

const TAX_CLASSES: TaxClass[] = ['std', 'food', 'news', 'none'];

const isAmount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

function sanitizeBalanceItems(raw: unknown): BalanceItems {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const out = { ...EMPTY_BALANCE };
  for (const k of Object.keys(out) as (keyof BalanceItems)[]) {
    const v = r[k];
    if (isAmount(v)) out[k] = Math.round(v);
  }
  return out;
}

function sanitizeBalances(raw: unknown): Record<string, YearBalances> {
  const out: Record<string, YearBalances> = {};
  if (typeof raw !== 'object' || raw === null) return out;
  for (const [year, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^\d{4}$/.test(year) || typeof v !== 'object' || v === null) continue;
    const y = v as Record<string, unknown>;
    out[year] = { opening: sanitizeBalanceItems(y.opening), closing: sanitizeBalanceItems(y.closing) };
  }
  return out;
}

/** 既定値と同じ型の値だけを採用する(古いバックアップや不正な値への対策) */
function sanitizeSettings(raw: unknown): Settings {
  const out: Settings = { ...DEFAULT_SETTINGS };
  if (typeof raw !== 'object' || raw === null) return out;
  const r = raw as Record<string, unknown>;
  const o = out as unknown as Record<string, unknown>;
  // 数値・真偽値・文字列の項目(マイナスを入力できるのは株式の譲渡損益だけ)
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    const v = r[key];
    if (typeof o[key] === 'object' || typeof v !== typeof o[key]) continue;
    if (typeof v === 'number' && !(Number.isFinite(v) && (v >= 0 || key === 'stockGains'))) continue;
    o[key] = v;
  }
  if (!FILING_TYPES.includes(out.filingType)) out.filingType = DEFAULT_SETTINGS.filingType;
  if (!['special', 'simplified', 'general'].includes(out.ctMethod)) out.ctMethod = DEFAULT_SETTINGS.ctMethod;
  if (!(Number.isInteger(out.ctSimplifiedType) && out.ctSimplifiedType >= 1 && out.ctSimplifiedType <= 6))
    out.ctSimplifiedType = DEFAULT_SETTINGS.ctSimplifiedType;
  out.specificRelativeIncomes = Array.isArray(r.specificRelativeIncomes)
    ? r.specificRelativeIncomes.filter(isAmount).slice(0, 10)
    : [];
  out.balances = sanitizeBalances(r.balances);
  return out;
}

export function sanitizeState(raw: unknown): State {
  const fallback: State = { transactions: [], settings: { ...DEFAULT_SETTINGS }, year: new Date().getFullYear() };
  if (typeof raw !== 'object' || raw === null) return fallback;
  const r = raw as Record<string, unknown>;
  const txs = Array.isArray(r.transactions)
    ? r.transactions.map(sanitizeTx).filter((t): t is Transaction => t !== null)
    : [];
  const settings = sanitizeSettings(r.settings);
  const year = typeof r.year === 'number' && r.year >= 2000 && r.year <= 2100 ? r.year : fallback.year;
  return { transactions: txs, settings, year };
}

function loadInitial(): State {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return sanitizeState(JSON.parse(raw));
  } catch {
    // 破損データは初期化するが、空の状態で上書きされる前に元のデータを別名で退避しておく
    if (raw) {
      try {
        localStorage.setItem(`${STORAGE_KEY}-broken-${Date.now()}`, raw);
      } catch {
        // 退避できなくてもアプリは起動する
      }
    }
  }
  return sanitizeState(null);
}

function loadBackupStatus(): BackupStatus {
  try {
    const r = JSON.parse(localStorage.getItem(BACKUP_META_KEY) ?? 'null') as Partial<BackupStatus> | null;
    return {
      lastBackupAt: typeof r?.lastBackupAt === 'number' ? r.lastBackupAt : null,
      lastChangeAt: typeof r?.lastChangeAt === 'number' ? r.lastChangeAt : null,
    };
  } catch {
    return { lastBackupAt: null, lastChangeAt: null };
  }
}

export interface Actions {
  addTxs: (txs: Transaction[]) => void;
  updateTx: (tx: Transaction) => void;
  removeTx: (id: string) => void;
  classify: (id: string, status: TxStatus, category?: string) => void;
  patchSettings: (patch: Partial<Settings>) => void;
  setYear: (year: number) => void;
  replaceAll: (state: State) => void;
  /** バックアップを書き出したことを記録する */
  markBackedUp: () => void;
}

interface StoreValue {
  state: State;
  actions: Actions;
  backup: BackupStatus;
  /** localStorage への保存に失敗している(容量超過など) */
  saveFailed: boolean;
}

const StoreContext = createContext<StoreValue | null>(null);

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = useReducer(reducer, undefined, loadInitial);
  const [backup, setBackup] = useState(loadBackupStatus);
  const [saveFailed, setSaveFailed] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      setSaveFailed(false);
    } catch {
      // 容量超過など。アプリは動作継続し、画面で知らせる
      setSaveFailed(true);
    }
  }, [state]);

  // 取引・設定の変更日時を記録する(起動直後の読み込みは変更に数えない)
  const initial = useRef(state);
  useEffect(() => {
    if (state.transactions === initial.current.transactions && state.settings === initial.current.settings) return;
    setBackup((b) => ({ ...b, lastChangeAt: Date.now() }));
  }, [state.transactions, state.settings]);

  useEffect(() => {
    try {
      localStorage.setItem(BACKUP_META_KEY, JSON.stringify(backup));
    } catch {
      // 保存失敗は本体の保存側で知らせる
    }
  }, [backup]);

  // データができたら、ブラウザに保存データを消されにくくするよう要求する(対応ブラウザのみ)
  const hasData = state.transactions.length > 0;
  useEffect(() => {
    if (!hasData || !navigator.storage?.persist) return;
    void navigator.storage
      .persisted()
      .then((p) => p || navigator.storage.persist())
      .catch(() => undefined);
  }, [hasData]);

  const actions = useMemo<Actions>(
    () => ({
      addTxs: (txs) => dispatch({ type: 'add', txs }),
      updateTx: (tx) => dispatch({ type: 'update', tx }),
      removeTx: (id) => dispatch({ type: 'remove', id }),
      classify: (id, status, category) => dispatch({ type: 'classify', id, status, category }),
      patchSettings: (patch) => dispatch({ type: 'settings', patch }),
      setYear: (year) => dispatch({ type: 'year', year }),
      replaceAll: (s) => dispatch({ type: 'replaceAll', state: s }),
      markBackedUp: () => setBackup((b) => ({ ...b, lastBackupAt: Date.now() })),
    }),
    [],
  );

  const value = useMemo(() => ({ state, actions, backup, saveFailed }), [state, actions, backup, saveFailed]);
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used within StoreProvider');
  return ctx;
}
