import { BLUE_DEDUCTION, Settings, Transaction } from '../types';

export interface DeductionItem {
  label: string;
  amount: number;
}

export interface TaxResult {
  year: number;
  /** 売上(収入)合計 */
  revenue: number;
  /** 経費合計(家事按分適用後) */
  expenseTotal: number;
  expensesByCategory: { category: string; amount: number }[];
  /** 差引金額(青色申告特別控除前の所得) */
  profit: number;
  /** 適用された青色申告特別控除 */
  blueDeduction: number;
  /** 事業所得(青色控除後)。赤字ならマイナス */
  businessIncome: number;
  deductionItems: DeductionItem[];
  deductionTotal: number;
  /** 課税所得(千円未満切捨て) */
  taxableIncome: number;
  /** 所得税(基準所得税額) */
  incomeTax: number;
  /** 復興特別所得税(2.1%) */
  reconstructionTax: number;
  /** 所得税+復興特別所得税 */
  totalTax: number;
  withholding: number;
  /** 申告納税額(100円未満切捨て)。マイナスは還付 */
  finalTax: number;
  /** 住民税の概算(所得割10%+均等割) */
  residentTax: number;
  /** 個人事業税の概算(税率5%の業種の場合) */
  businessTax: number;
  monthlyIncome: number[];
  monthlyExpense: number[];
}

/** 経費は家事按分(事業利用割合)を適用した金額で計上する */
export function businessAmount(t: Transaction): number {
  const ratio = t.type === 'expense' ? (t.businessRatio ?? 100) : 100;
  return Math.round((t.amount * ratio) / 100);
}

/**
 * 基礎控除。
 * 令和7・8年分(2025-2026)は税制改正による所得に応じた上乗せあり、
 * 令和9年分(2027)以降は恒久措置、それ以前は旧制度(48万円)。
 */
export function basicDeduction(year: number, totalIncome: number): number {
  if (year >= 2025 && year <= 2026) {
    if (totalIncome <= 1_320_000) return 950_000;
    if (totalIncome <= 3_360_000) return 880_000;
    if (totalIncome <= 4_890_000) return 680_000;
    if (totalIncome <= 6_550_000) return 630_000;
    if (totalIncome <= 23_500_000) return 580_000;
    if (totalIncome <= 24_000_000) return 480_000;
    if (totalIncome <= 24_500_000) return 320_000;
    if (totalIncome <= 25_000_000) return 160_000;
    return 0;
  }
  if (year >= 2027) {
    if (totalIncome <= 1_320_000) return 950_000;
    if (totalIncome <= 23_500_000) return 580_000;
    if (totalIncome <= 24_000_000) return 480_000;
    if (totalIncome <= 24_500_000) return 320_000;
    if (totalIncome <= 25_000_000) return 160_000;
    return 0;
  }
  if (totalIncome <= 24_000_000) return 480_000;
  if (totalIncome <= 24_500_000) return 320_000;
  if (totalIncome <= 25_000_000) return 160_000;
  return 0;
}

/** 所得税の速算表(課税所得は千円未満切捨て済み前提) */
const BRACKETS = [
  { limit: 1_949_000, rate: 0.05, deduction: 0 },
  { limit: 3_299_000, rate: 0.1, deduction: 97_500 },
  { limit: 6_949_000, rate: 0.2, deduction: 427_500 },
  { limit: 8_999_000, rate: 0.23, deduction: 636_000 },
  { limit: 17_999_000, rate: 0.33, deduction: 1_536_000 },
  { limit: 39_999_000, rate: 0.4, deduction: 2_796_000 },
  { limit: Infinity, rate: 0.45, deduction: 4_796_000 },
];

export function incomeTaxOf(taxable: number): number {
  for (const b of BRACKETS) {
    if (taxable <= b.limit) return Math.max(0, Math.floor(taxable * b.rate - b.deduction));
  }
  return 0;
}

/** 配偶者控除(一般・本人の合計所得による逓減) */
export function spouseDeduction(totalIncome: number): number {
  if (totalIncome <= 9_000_000) return 380_000;
  if (totalIncome <= 9_500_000) return 260_000;
  if (totalIncome <= 10_000_000) return 130_000;
  return 0;
}

export function computeTax(transactions: Transaction[], settings: Settings, year: number): TaxResult {
  const prefix = `${year}-`;
  const inYear = transactions.filter((t) => t.status === 'business' && t.date.startsWith(prefix));

  const monthlyIncome = new Array<number>(12).fill(0);
  const monthlyExpense = new Array<number>(12).fill(0);
  const byCat = new Map<string, number>();
  let revenue = 0;
  let expenseTotal = 0;

  for (const t of inYear) {
    const m = Number(t.date.slice(5, 7)) - 1;
    const amt = businessAmount(t);
    if (t.type === 'income') {
      revenue += amt;
      if (m >= 0 && m < 12) monthlyIncome[m] += amt;
    } else {
      expenseTotal += amt;
      if (m >= 0 && m < 12) monthlyExpense[m] += amt;
      byCat.set(t.category, (byCat.get(t.category) ?? 0) + amt);
    }
  }

  const profit = revenue - expenseTotal;
  // 青色申告特別控除は所得(黒字)を限度に適用
  const blueDeduction = Math.min(BLUE_DEDUCTION[settings.filingType], Math.max(0, profit));
  const businessIncome = profit - blueDeduction;
  const totalIncome = businessIncome; // 本アプリは事業所得のみを扱う
  const positiveIncome = Math.max(0, totalIncome);

  const items: DeductionItem[] = [];
  const add = (label: string, amount: number) => {
    if (amount > 0) items.push({ label, amount });
  };

  add('社会保険料控除', settings.socialInsurance);
  add('小規模企業共済等掛金控除', settings.ideco);
  add('生命保険料控除', Math.min(120_000, settings.lifeInsurance));
  if (settings.medical > 0) {
    const threshold = Math.min(100_000, Math.floor(positiveIncome * 0.05));
    add('医療費控除', Math.min(2_000_000, Math.max(0, settings.medical - threshold)));
  }
  if (settings.donation > 0) {
    add('寄附金控除', Math.max(0, Math.min(settings.donation, Math.floor(positiveIncome * 0.4)) - 2_000));
  }
  if (settings.spouse) add('配偶者控除', spouseDeduction(positiveIncome));
  add('扶養控除', settings.dependents * 380_000 + settings.dependentsSpecial * 630_000);
  add('その他の控除', settings.otherDeductions);
  const basic = basicDeduction(year, positiveIncome);
  add('基礎控除', basic);

  const deductionTotal = items.reduce((s, i) => s + i.amount, 0);
  const taxableIncome = Math.floor(Math.max(0, totalIncome - deductionTotal) / 1000) * 1000;
  const incomeTax = incomeTaxOf(taxableIncome);
  const reconstructionTax = Math.floor(incomeTax * 0.021);
  const totalTax = incomeTax + reconstructionTax;
  const balance = totalTax - settings.withholding;
  const finalTax = balance >= 0 ? Math.floor(balance / 100) * 100 : balance;

  // 住民税の概算: 基礎控除を43万円に置き換え、所得割10%+均等割(森林環境税込み)5,000円
  const rtDeduction = deductionTotal - basic + 430_000;
  const rtBase = Math.floor(Math.max(0, totalIncome - rtDeduction) / 1000) * 1000;
  const residentTax = rtBase > 0 ? Math.floor(rtBase * 0.1) + 5_000 : 0;

  // 個人事業税の概算: (青色控除前の所得 - 事業主控除290万円) × 5%
  const businessTax = Math.floor(Math.max(0, profit - 2_900_000) * 0.05);

  const expensesByCategory = [...byCat.entries()]
    .map(([category, amount]) => ({ category, amount }))
    .sort((a, b) => b.amount - a.amount);

  return {
    year,
    revenue,
    expenseTotal,
    expensesByCategory,
    profit,
    blueDeduction,
    businessIncome,
    deductionItems: items,
    deductionTotal,
    taxableIncome,
    incomeTax,
    reconstructionTax,
    totalTax,
    withholding: settings.withholding,
    finalTax,
    residentTax,
    businessTax,
    monthlyIncome,
    monthlyExpense,
  };
}
