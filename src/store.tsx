import React, { createContext, useContext, useEffect, useMemo, useReducer } from 'react';
import { DEFAULT_SETTINGS, Settings, Transaction, TxStatus } from './types';

const STORAGE_KEY = 'shinkoku-snap-v1';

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
  };
}

export function sanitizeState(raw: unknown): State {
  const fallback: State = { transactions: [], settings: { ...DEFAULT_SETTINGS }, year: new Date().getFullYear() };
  if (typeof raw !== 'object' || raw === null) return fallback;
  const r = raw as Record<string, unknown>;
  const txs = Array.isArray(r.transactions)
    ? r.transactions.map(sanitizeTx).filter((t): t is Transaction => t !== null)
    : [];
  const settings =
    typeof r.settings === 'object' && r.settings !== null
      ? { ...DEFAULT_SETTINGS, ...(r.settings as Partial<Settings>) }
      : { ...DEFAULT_SETTINGS };
  const year = typeof r.year === 'number' && r.year >= 2000 && r.year <= 2100 ? r.year : fallback.year;
  return { transactions: txs, settings, year };
}

function loadInitial(): State {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return sanitizeState(JSON.parse(raw));
  } catch {
    // 破損データは初期化する
  }
  return sanitizeState(null);
}

export interface Actions {
  addTxs: (txs: Transaction[]) => void;
  updateTx: (tx: Transaction) => void;
  removeTx: (id: string) => void;
  classify: (id: string, status: TxStatus, category?: string) => void;
  patchSettings: (patch: Partial<Settings>) => void;
  setYear: (year: number) => void;
  replaceAll: (state: State) => void;
}

const StoreContext = createContext<{ state: State; actions: Actions } | null>(null);

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = useReducer(reducer, undefined, loadInitial);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // 容量超過などは無視(アプリは動作継続)
    }
  }, [state]);

  const actions = useMemo<Actions>(
    () => ({
      addTxs: (txs) => dispatch({ type: 'add', txs }),
      updateTx: (tx) => dispatch({ type: 'update', tx }),
      removeTx: (id) => dispatch({ type: 'remove', id }),
      classify: (id, status, category) => dispatch({ type: 'classify', id, status, category }),
      patchSettings: (patch) => dispatch({ type: 'settings', patch }),
      setYear: (year) => dispatch({ type: 'year', year }),
      replaceAll: (s) => dispatch({ type: 'replaceAll', state: s }),
    }),
    [],
  );

  const value = useMemo(() => ({ state, actions }), [state, actions]);
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used within StoreProvider');
  return ctx;
}
