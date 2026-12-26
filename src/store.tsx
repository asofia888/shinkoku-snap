import React, { createContext, useContext, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  Asset,
  BalanceItems,
  CARRY_OVER_KEYS,
  DEFAULT_YEAR_SETTINGS,
  EMPTY_BALANCE,
  FILING_TYPES,
  NHI_AGE_LABEL,
  NHI_INCOME_LABEL,
  NhiAge,
  NhiIncomeType,
  NhiMember,
  NhiPart,
  NhiRate,
  NhiSettings,
  Settings,
  TaxClass,
  Transaction,
  TxStatus,
  YearBalances,
  YearSettings,
} from './types';
import { defaultTaxYear } from './lib/deadlines';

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
  /** 年分("2026" など)ごとの設定 */
  yearSettings: Record<string, YearSettings>;
  /** 年分ごとの期首・期末残高(期首は前年の期末を引き継ぐため、年分の設定とは別に持つ) */
  balances: Record<string, YearBalances>;
  aiCategorization: boolean;
  year: number;
}

/** 設定を引き継ぐ元の年分(前の年分で最も近いもの。なければ後の年分で最も近いもの) */
export function carryOverSource(yearSettings: Record<string, YearSettings>, year: number): number | null {
  const years = Object.keys(yearSettings).map(Number);
  const before = years.filter((y) => y < year);
  if (before.length > 0) return Math.max(...before);
  const after = years.filter((y) => y > year);
  return after.length > 0 ? Math.min(...after) : null;
}

/** 年分の設定。まだなければ近い年分から申告区分・家族・消費税の設定だけを引き継ぎ、金額は0にする */
export function yearSettingsFor(yearSettings: Record<string, YearSettings>, year: number): YearSettings {
  const own = yearSettings[String(year)];
  if (own) return own;
  const src = carryOverSource(yearSettings, year);
  if (src === null) return DEFAULT_YEAR_SETTINGS;
  const from = yearSettings[String(src)];
  const out: YearSettings = { ...DEFAULT_YEAR_SETTINGS };
  const copy = <K extends keyof YearSettings>(k: K) => {
    out[k] = from[k];
  };
  CARRY_OVER_KEYS.forEach(copy);
  out.nhi = { ...from.nhi, members: from.nhi.members.map((m) => ({ ...m, income: 0 })) };
  return out;
}

/** 指定した年分の計算に使う設定 */
export function settingsFor(state: State, year: number): Settings {
  return {
    ...yearSettingsFor(state.yearSettings, year),
    balances: state.balances,
    aiCategorization: state.aiCategorization,
  };
}

type Action =
  | { type: 'add'; txs: Transaction[] }
  | { type: 'update'; tx: Transaction }
  | { type: 'remove'; id: string }
  | { type: 'classify'; id: string; status: TxStatus; category?: string }
  | { type: 'settings'; patch: Partial<Settings> }
  | { type: 'year'; year: number }
  | { type: 'replaceAll'; state: State };

export function reducer(state: State, action: Action): State {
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
    case 'settings': {
      // 残高・AI判定はすべての年分で共通、それ以外は表示中の年分の設定として保存する
      const { balances, aiCategorization, ...patch } = action.patch;
      const key = String(state.year);
      return {
        ...state,
        balances: balances ?? state.balances,
        aiCategorization: aiCategorization ?? state.aiCategorization,
        yearSettings:
          Object.keys(patch).length > 0
            ? { ...state.yearSettings, [key]: { ...yearSettingsFor(state.yearSettings, state.year), ...patch } }
            : state.yearSettings,
      };
    }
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
  const d = (typeof a.disposal === 'object' && a.disposal !== null ? a.disposal : {}) as Record<string, unknown>;
  const kind = d.kind === 'scrap' ? 'scrap' : d.kind === 'sale' ? 'sale' : null;
  const disposal: Asset['disposal'] =
    typeof d.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.date) && kind ? { date: d.date, kind } : undefined;
  return disposal ? { method: a.method, usefulLife: life, disposal } : { method: a.method, usefulLife: life };
}

function sanitizeTx(raw: unknown): Transaction | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const t = raw as Record<string, unknown>;
  if (typeof t.id !== 'string' || typeof t.date !== 'string' || typeof t.amount !== 'number') return null;
  const amount = Math.abs(t.amount);
  return {
    id: t.id,
    date: t.date,
    description: typeof t.description === 'string' ? t.description : '',
    amount,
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
    withholding:
      t.type === 'income' && isAmount(t.withholding) && t.withholding > 0 && t.withholding < amount
        ? Math.round(t.withholding)
        : undefined,
    paidDate: t.type === 'income' && isIsoDate(t.paidDate) ? t.paidDate : undefined,
    importKey: typeof t.importKey === 'string' && t.importKey ? t.importKey : undefined,
  };
}

const isIsoDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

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

function sanitizeNhi(raw: unknown): NhiSettings {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const rawRates = (typeof r.rates === 'object' && r.rates !== null ? r.rates : {}) as Record<string, unknown>;
  const rate = (part: NhiPart): NhiRate => {
    const v = (typeof rawRates[part] === 'object' && rawRates[part] !== null ? rawRates[part] : {}) as Record<string, unknown>;
    return {
      rate: isAmount(v.rate) ? Math.min(100, v.rate) : 0,
      perCapita: isAmount(v.perCapita) ? Math.round(v.perCapita) : 0,
      perHousehold: isAmount(v.perHousehold) ? Math.round(v.perHousehold) : 0,
    };
  };
  const members = (Array.isArray(r.members) ? (r.members as unknown[]) : []).slice(0, 10).flatMap((m): NhiMember[] => {
    if (typeof m !== 'object' || m === null) return [];
    const { age, incomeType, income } = m as Record<string, unknown>;
    if (typeof age !== 'string' || !Object.keys(NHI_AGE_LABEL).includes(age)) return [];
    const type = typeof incomeType === 'string' && Object.keys(NHI_INCOME_LABEL).includes(incomeType) ? incomeType : 'none';
    return [
      {
        age: age as NhiAge,
        incomeType: type as NhiIncomeType,
        income: type !== 'none' && isAmount(income) ? Math.round(income) : 0,
      },
    ];
  });
  return {
    enabled: r.enabled === true,
    selfCare: r.selfCare === true,
    members,
    rates: { medical: rate('medical'), support: rate('support'), care: rate('care'), child: rate('child') },
  };
}

/** 既定値と同じ型の値だけを採用する(古いバックアップや不正な値への対策) */
function sanitizeYearSettings(raw: unknown): YearSettings {
  const out: YearSettings = { ...DEFAULT_YEAR_SETTINGS };
  if (typeof raw !== 'object' || raw === null) return out;
  const r = raw as Record<string, unknown>;
  const o = out as unknown as Record<string, unknown>;
  // 数値・真偽値・文字列の項目(マイナスを入力できるのは株式の譲渡損益だけ)
  for (const key of Object.keys(DEFAULT_YEAR_SETTINGS)) {
    const v = r[key];
    if (typeof o[key] === 'object' || typeof v !== typeof o[key]) continue;
    if (typeof v === 'number' && !(Number.isFinite(v) && (v >= 0 || key === 'stockGains'))) continue;
    o[key] = v;
  }
  if (!FILING_TYPES.includes(out.filingType)) out.filingType = DEFAULT_YEAR_SETTINGS.filingType;
  if (!['special', 'simplified', 'general'].includes(out.ctMethod)) out.ctMethod = DEFAULT_YEAR_SETTINGS.ctMethod;
  if (!(Number.isInteger(out.ctSimplifiedType) && out.ctSimplifiedType >= 1 && out.ctSimplifiedType <= 6))
    out.ctSimplifiedType = DEFAULT_YEAR_SETTINGS.ctSimplifiedType;
  if (![0, 3, 4, 5].includes(out.businessTaxRate)) out.businessTaxRate = DEFAULT_YEAR_SETTINGS.businessTaxRate;
  out.familyWorkers = Math.min(10, Math.round(out.familyWorkers));
  out.specificRelativeIncomes = Array.isArray(r.specificRelativeIncomes)
    ? r.specificRelativeIncomes.filter(isAmount).slice(0, 10)
    : [];
  out.nhi = sanitizeNhi(r.nhi);
  return out;
}

function sanitizeYearSettingsMap(raw: unknown): Record<string, YearSettings> {
  const out: Record<string, YearSettings> = {};
  if (typeof raw !== 'object' || raw === null) return out;
  for (const [year, v] of Object.entries(raw as Record<string, unknown>)) {
    if (/^\d{4}$/.test(year)) out[year] = sanitizeYearSettings(v);
  }
  return out;
}

export function sanitizeState(raw: unknown): State {
  const fallback: State = {
    transactions: [],
    yearSettings: {},
    balances: {},
    aiCategorization: false,
    // 1〜3月に初めて使うときは、申告する前年分を表示する
    year: defaultTaxYear(),
  };
  if (typeof raw !== 'object' || raw === null) return fallback;
  const r = raw as Record<string, unknown>;
  const txs = Array.isArray(r.transactions)
    ? r.transactions.map(sanitizeTx).filter((t): t is Transaction => t !== null)
    : [];
  const year = typeof r.year === 'number' && r.year >= 2000 && r.year <= 2100 ? r.year : fallback.year;

  if (!('yearSettings' in r) && typeof r.settings === 'object' && r.settings !== null) {
    // 旧形式(設定がすべての年分で共通)のデータ・バックアップ。計算結果が変わらないよう、
    // 取引のある年分と表示中の年分に同じ設定をコピーする
    const legacy = r.settings as Record<string, unknown>;
    const ys = sanitizeYearSettings(legacy);
    const years = new Set([String(year), ...txs.map((t) => t.date.slice(0, 4))].filter((y) => /^\d{4}$/.test(y)));
    return {
      transactions: txs,
      yearSettings: Object.fromEntries([...years].map((y) => [y, { ...ys }])),
      balances: sanitizeBalances(legacy.balances),
      aiCategorization: legacy.aiCategorization === true,
      year,
    };
  }

  return {
    transactions: txs,
    yearSettings: sanitizeYearSettingsMap(r.yearSettings),
    balances: sanitizeBalances(r.balances),
    aiCategorization: r.aiCategorization === true,
    year,
  };
}

/**
 * ほかのタブが保存したデータ。表示中の年分だけはこのタブのものを使う。
 * データが消えた・壊れている場合は null(このタブのデータを残す)
 */
export function stateFromOtherTab(raw: string | null, year: number): State | null {
  if (!raw) return null;
  try {
    const data: unknown = JSON.parse(raw);
    if (typeof data !== 'object' || data === null || !('transactions' in data)) return null;
    return { ...sanitizeState(data), year };
  } catch {
    return null;
  }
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
  /** 表示中の年分の設定 */
  settings: Settings;
  /** 指定した年分の設定(取引の日付の年分など) */
  settingsFor: (year: number) => Settings;
  /** 表示中の年分の設定がまだなく、引き継いで表示している元の年分(設定があれば null) */
  carriedFrom: number | null;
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

  // このタブが最後に読み書きした保存データと、ほかのタブから取り込んだ状態
  const lastRaw = useRef<string | null>(null);
  const adopted = useRef<State | null>(null);

  useEffect(() => {
    // ほかのタブから取り込んだ状態は保存済み。書き戻すとタブどうしで保存を繰り返してしまう
    if (state === adopted.current) return;
    let ok = true;
    try {
      const raw = JSON.stringify(state);
      localStorage.setItem(STORAGE_KEY, raw);
      lastRaw.current = raw;
    } catch {
      // 容量超過など。アプリは動作継続し、画面で知らせる
      ok = false;
    }
    setSaveFailed(!ok);
  }, [state]);

  // 取引・設定の変更日時を記録する(起動直後の読み込みは変更に数えない)
  const initial = useRef(state);
  useEffect(() => {
    const i = initial.current;
    if (
      state.transactions === i.transactions &&
      state.yearSettings === i.yearSettings &&
      state.balances === i.balances &&
      state.aiCategorization === i.aiCategorization
    )
      return;
    setBackup((b) => ({ ...b, lastChangeAt: Date.now() }));
  }, [state.transactions, state.yearSettings, state.balances, state.aiCategorization]);

  useEffect(() => {
    try {
      localStorage.setItem(BACKUP_META_KEY, JSON.stringify(backup));
    } catch {
      // 保存失敗は本体の保存側で知らせる
    }
  }, [backup]);

  // 複数のタブで開いているとき、ほかのタブの変更を取り込む(古いデータで上書きして消さないように)。
  // 停止していたタブには storage イベントが届かないことがあるため、表示に戻ったときにも確認する
  const { year } = state;
  useEffect(() => {
    const sync = () => {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw === lastRaw.current) return;
      const next = stateFromOtherTab(raw, year);
      if (!next) return;
      lastRaw.current = raw;
      adopted.current = next;
      initial.current = next; // このタブでの変更には数えない
      dispatch({ type: 'replaceAll', state: next });
      setBackup(loadBackupStatus());
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) sync();
      else if (e.key === BACKUP_META_KEY) setBackup(loadBackupStatus());
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') sync();
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener('pageshow', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('pageshow', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [year]);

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

  const settings = useMemo(
    () => settingsFor(state, state.year),
    // 取引や表示以外の変更で設定のオブジェクトが変わらないよう、設定に関わる値だけに依存する
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.yearSettings, state.balances, state.aiCategorization, state.year],
  );
  const value = useMemo(
    () => ({
      state,
      settings,
      settingsFor: (year: number) => settingsFor(state, year),
      carriedFrom: String(state.year) in state.yearSettings ? null : carryOverSource(state.yearSettings, state.year),
      actions,
      backup,
      saveFailed,
    }),
    [state, settings, actions, backup, saveFailed],
  );
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used within StoreProvider');
  return ctx;
}
