import { Settings, TaxClass, Transaction } from '../types';
import { baseRevenueOf } from './tax';

/** 勘定科目ごとの既定の税区分(取引ごとに変更できる) */
const DEFAULT_TAX_CLASS: Record<string, TaxClass> = {
  misc_income: 'none', // ポイント・キャッシュバックなどは不課税が多い
  rent: 'none', // 住宅の家賃は非課税(事務所・コワーキングは10%に変更)
  taxes_dues: 'none',
  insurance: 'none',
  interest: 'none',
  depreciation: 'none', // 償却費は課税仕入れではない(資産は購入時に計上)
  disposal_loss: 'none',
  salaries: 'none', // 給与は不課税
  family_salary: 'none',
  dues: 'none', // 会費は対価性がなければ不課税
  bad_debts: 'none',
};

export function defaultTaxClass(category: string): TaxClass {
  return DEFAULT_TAX_CLASS[category] ?? 'std';
}

export function taxClassOf(t: Transaction): TaxClass {
  return t.taxClass ?? defaultTaxClass(t.category);
}

/** 簡易課税の事業区分とみなし仕入率 */
export const SIMPLIFIED_TYPES: { type: number; label: string; rate: number }[] = [
  { type: 1, label: '第1種(卸売業)', rate: 90 },
  { type: 2, label: '第2種(小売業など)', rate: 80 },
  { type: 3, label: '第3種(製造業・建設業など)', rate: 70 },
  { type: 4, label: '第4種(飲食店業など)', rate: 60 },
  { type: 5, label: '第5種(サービス業・デザイン・ITなど)', rate: 50 },
  { type: 6, label: '第6種(不動産業)', rate: 40 },
];

interface Rate {
  key: string;
  label: string;
  /** 税率(%) */
  total: number;
  /** うち国税(消費税)の税率(%)。残りは地方消費税 */
  national: number;
}

const RATE_10: Rate = { key: '10', label: '10%', total: 10, national: 7.8 };
const RATE_8: Rate = { key: '8', label: '8%(軽減税率)', total: 8, national: 6.24 };
const RATE_1: Rate = { key: '1', label: '1%(飲食料品の臨時税率)', total: 1, national: 0.78 };

/** 取引日の税率。飲食料品は2027年4月1日〜2029年3月31日の2年間は1% */
function rateOf(cls: TaxClass, date: string): Rate | null {
  if (cls === 'none') return null;
  if (cls === 'std') return RATE_10;
  if (cls === 'food' && date >= '2027-04-01' && date <= '2029-03-31') return RATE_1;
  return RATE_8;
}

/** インボイスのない仕入れ(免税事業者からの仕入れなど)のうち控除できる割合(%) */
export function noInvoiceCreditPercent(date: string): number {
  if (date < '2023-10-01') return 100;
  if (date < '2026-10-01') return 80;
  if (date < '2028-10-01') return 70;
  if (date < '2030-10-01') return 50;
  if (date < '2031-10-01') return 30;
  return 0;
}

export type AppliedMethod = 'twenty' | 'thirty' | 'simplified' | 'general';

export const APPLIED_METHOD_LABEL: Record<AppliedMethod, string> = {
  twenty: '2割特例',
  thirty: '3割特例',
  simplified: '簡易課税',
  general: '一般課税(本則課税)',
};

export interface ConsumptionTaxResult {
  /** 課税事業者として計算したか(免税事業者・特例の期間外なら null) */
  method: AppliedMethod | null;
  /** 税率ごとの課税売上 */
  sales: { label: string; taxIncluded: number; base: number; tax: number }[];
  /** 売上に係る消費税額(国税分) */
  salesTax: number;
  /** 控除対象仕入税額(国税分) */
  deduction: number;
  /** 差引税額(国税分。100円未満切捨て。マイナスは還付) */
  nationalTax: number;
  /** 地方消費税 */
  localTax: number;
  /** 納付税額の合計 */
  total: number;
  /** 2年前(基準期間)の事業の収入 */
  baseYearRevenue: number;
  notes: string[];
}

const floorTo = (n: number, unit: number) => Math.trunc(n / unit) * unit;

/**
 * 消費税の概算(個人事業者・税込経理・割戻し計算)。
 * 課税標準額は税率ごとに 税込売上 × 100/(100+税率) を千円未満切捨て、消費税額はその国税分。
 */
export function computeConsumptionTax(transactions: Transaction[], settings: Settings, year: number): ConsumptionTaxResult {
  const prefix = `${year}-`;
  const txs = transactions.filter((t) => t.status === 'business' && t.date.startsWith(prefix));
  const baseYearRevenue = baseRevenueOf(transactions, settings, year);
  const notes: string[] = [];
  const empty: ConsumptionTaxResult = {
    method: null,
    sales: [],
    salesTax: 0,
    deduction: 0,
    nationalTax: 0,
    localTax: 0,
    total: 0,
    baseYearRevenue,
    notes,
  };

  if (!settings.ctTaxable) {
    if (baseYearRevenue > 10_000_000) {
      notes.push(
        `${year - 2}年の売上が1,000万円を超えているため、${year}年は消費税の課税事業者になる可能性があります(正確には税抜きの課税売上高で判定)。`,
      );
    }
    return empty;
  }

  let method: AppliedMethod;
  if (settings.ctMethod === 'special') {
    if (year <= 2026) method = 'twenty';
    else if (year <= 2028) method = 'thirty';
    else {
      notes.push('2割特例は令和8年分、3割特例は令和10年分までです。簡易課税か一般課税を選んでください。');
      return empty;
    }
  } else {
    method = settings.ctMethod;
  }
  if (method === 'simplified' && baseYearRevenue > 50_000_000) {
    notes.push('簡易課税は、2年前(基準期間)の課税売上高が5,000万円以下の場合だけ使えます。');
  }

  // 売上に係る消費税額(税率ごとに課税標準額を求める)
  const salesByRate = new Map<Rate, number>();
  for (const t of txs) {
    if (t.type !== 'income') continue;
    const rate = rateOf(taxClassOf(t), t.date);
    if (rate) salesByRate.set(rate, (salesByRate.get(rate) ?? 0) + t.amount);
  }
  const sales = [...salesByRate.entries()]
    .sort((a, b) => b[0].total - a[0].total)
    .map(([rate, taxIncluded]) => {
      const base = floorTo((taxIncluded * 100) / (100 + rate.total), 1000);
      return { label: rate.label, taxIncluded, base, tax: Math.floor((base * rate.national) / 100) };
    });
  const salesTax = sales.reduce((s, r) => s + r.tax, 0);

  let deduction: number;
  if (method === 'twenty') deduction = Math.floor(salesTax * 0.8);
  else if (method === 'thirty') deduction = Math.floor(salesTax * 0.7);
  else if (method === 'simplified') {
    const rate = SIMPLIFIED_TYPES.find((s) => s.type === settings.ctSimplifiedType)?.rate ?? 50;
    deduction = Math.floor((salesTax * rate) / 100);
  } else {
    // 一般課税: 事業分の課税仕入れ(資産は購入した年に全額)。インボイスがないものは経過措置の割合だけ控除
    let credit = 0;
    for (const t of txs) {
      if (t.type !== 'expense') continue;
      const rate = rateOf(taxClassOf(t), t.date);
      if (!rate) continue;
      const amount = (t.amount * t.businessRatio) / 100;
      const pct = t.noInvoice ? noInvoiceCreditPercent(t.date) : 100;
      credit += (amount * rate.national * pct) / ((100 + rate.total) * 100);
    }
    deduction = Math.floor(credit);
    if (txs.some((t) => t.type === 'expense' && t.noInvoice)) {
      notes.push('インボイスのない仕入れは、経過措置の割合(2026年10月から70%など)だけ控除しています。');
    }
  }

  const nationalTax = floorTo(salesTax - deduction, 100);
  const localTax = floorTo((nationalTax * 22) / 78, 100);
  if (method === 'twenty' || method === 'thirty') {
    notes.push(
      `${APPLIED_METHOD_LABEL[method]}は、インボイス登録をきっかけに免税事業者から課税事業者になった個人事業者が使えます(2年前の課税売上高が1,000万円超の年は使えません)。`,
    );
  }
  notes.push('消費税は税込経理で計算しています。納めた消費税は、納付した年の経費(租税公課)になります。');

  return { method, sales, salesTax, deduction, nationalTax, localTax, total: nationalTax + localTax, baseYearRevenue, notes };
}
