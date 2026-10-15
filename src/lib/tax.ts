import { Asset, EMPTY_BALANCE, FilingType, Settings, Transaction, YearBalances } from '../types';
import { depreciationFor } from './depreciation';

export interface DeductionItem {
  label: string;
  amount: number;
}

export interface AssetRow {
  id: string;
  description: string;
  date: string;
  /** 取得価額 */
  cost: number;
  asset: Asset;
  businessRatio: number;
  /** 本年分の償却費(家事分を含む) */
  depreciation: number;
  /** 必要経費に算入する額(事業利用割合を適用) */
  businessDepreciation: number;
  /** 期末の未償却残高 */
  bookValue: number;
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
  /** 売上原価の内訳(棚卸資産の入力がある場合) */
  cogs: { opening: number; purchases: number; closing: number; total: number } | null;
  /** この年分・申告区分で受けられる青色申告特別控除の上限 */
  blueLimit: number;
  /** 適用された青色申告特別控除(事業所得から差し引いた分) */
  blueDeduction: number;
  /** 事業所得(青色控除後)。赤字ならマイナス */
  businessIncome: number;
  /** 不動産所得(青色控除後)と、そこから差し引いた青色申告特別控除 */
  realEstateIncome: number;
  realEstateBlue: number;
  /** 給与の収入金額 */
  salaryRevenue: number;
  /** 給与所得(給与所得控除後) */
  salaryIncome: number;
  /** 雑所得(赤字は0) */
  miscIncome: number;
  /** 総所得金額(総合課税の所得の合計。損益通算後) */
  generalIncome: number;
  /** 上場株式等の譲渡・配当所得(申告分離課税。損失は0) */
  stockIncome: number;
  /** 合計所得金額(総所得金額+申告分離課税の所得) */
  totalIncome: number;
  /** 本年分の減価償却の明細 */
  assets: AssetRow[];
  deductionItems: DeductionItem[];
  deductionTotal: number;
  /** 課税総所得金額(千円未満切捨て) */
  taxableIncome: number;
  /** 上場株式等の課税所得と税額(15%) */
  stockTaxable: number;
  stockTax: number;
  /** 所得税(基準所得税額。総合課税分+申告分離課税分) */
  incomeTax: number;
  /** 復興特別所得税(2.1%) */
  reconstructionTax: number;
  /** 所得税+復興特別所得税 */
  totalTax: number;
  /** 源泉徴収税額(報酬分+給与分+上場株式等の分) */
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

/** これ以上の経費は資産(減価償却)に当たる可能性がある */
export const ASSET_THRESHOLD = 100_000;

/** 指定した年分の事業の収入金額(売上・雑収入) */
export function businessRevenueOf(transactions: Transaction[], year: number): number {
  const prefix = `${year}-`;
  return transactions
    .filter((t) => t.status === 'business' && t.type === 'income' && t.date.startsWith(prefix))
    .reduce((sum, t) => sum + t.amount, 0);
}

/**
 * 青色申告特別控除の上限。
 * - 令和8年分まで: 複式簿記+e-Tax(または優良な電子帳簿) 65万円 / 複式簿記+紙 55万円 / 簡易簿記 10万円
 * - 令和9年分以後: 複式簿記+e-Tax+優良な電子帳簿等 75万円 / 複式簿記+e-Tax 65万円 / 複式簿記+紙 10万円 /
 *   簡易簿記 10万円(前々年の事業・不動産の収入が1,000万円超なら0円)
 */
export function blueDeductionLimit(filingType: FilingType, year: number, prior2Revenue: number): number {
  if (filingType === 'white') return 0;
  if (year <= 2026) {
    if (filingType === 'blue75' || filingType === 'blue65') return 650_000;
    if (filingType === 'blue55') return 550_000;
    return 100_000;
  }
  if (filingType === 'blue75') return 750_000;
  if (filingType === 'blue65') return 650_000;
  if (filingType === 'blue55') return 100_000;
  return prior2Revenue > 10_000_000 ? 0 : 100_000;
}

/** 年分の期首・期末残高。期首は前年の期末残高があればそれを引き継ぐ */
export function balancesFor(settings: Settings, year: number): YearBalances {
  const prev = settings.balances[String(year - 1)];
  const cur = settings.balances[String(year)];
  return {
    opening: prev ? prev.closing : (cur?.opening ?? EMPTY_BALANCE),
    closing: cur?.closing ?? EMPTY_BALANCE,
  };
}

/** 税制を確認済みの最終年分。これより後の年分は直近の制度で仮計算する */
export const TAX_RULES_LATEST_YEAR = 2027;

/**
 * 基礎控除。
 * - 令和8・9年分(2026-2027): 令和8年度改正。本則62万円+特例加算(所得489万円以下42万円・655万円以下5万円)
 * - 令和10年分(2028)以降: 未確定のため令和8・9年分の額で仮計算
 * - 令和7年分(2025): 令和7年度改正。所得に応じた上乗せあり
 * - 令和6年分(2024)以前: 旧制度(48万円)
 */
export function basicDeduction(year: number, totalIncome: number): number {
  if (year >= 2026) {
    if (totalIncome <= 4_890_000) return 1_040_000;
    if (totalIncome <= 6_550_000) return 670_000;
    if (totalIncome <= 23_500_000) return 620_000;
    if (totalIncome <= 24_000_000) return 480_000;
    if (totalIncome <= 24_500_000) return 320_000;
    if (totalIncome <= 25_000_000) return 160_000;
    return 0;
  }
  if (year === 2025) {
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
  if (totalIncome <= 24_000_000) return 480_000;
  if (totalIncome <= 24_500_000) return 320_000;
  if (totalIncome <= 25_000_000) return 160_000;
  return 0;
}

/**
 * 給与所得の金額(給与の収入金額 − 給与所得控除)。
 * 収入660万円未満は所得税法別表第五によるため、その刻み(4,000円)を再現する。
 */
export function salaryIncomeAmount(year: number, revenue: number): number {
  if (revenue <= 0) return 0;
  if (revenue >= 8_500_000) return revenue - 1_950_000;
  if (revenue >= 6_600_000) return Math.floor(revenue * 0.9) - 1_100_000;
  const a = Math.floor(revenue / 4000) * 4000;
  const table = a <= 3_600_000 ? Math.floor(a * 0.7) - 80_000 : Math.floor(a * 0.8) - 440_000;
  if (year >= 2026) {
    // 令和8・9年分: 最低保障74万円(収入220万円まで)
    if (revenue < 2_191_000) return Math.max(0, revenue - 740_000);
    if (revenue < 2_193_000) return 1_451_000;
    if (revenue < 2_196_000) return 1_453_000;
    if (revenue < 2_200_000) return 1_456_000;
    return table;
  }
  if (year === 2025) {
    if (revenue < 1_900_000) return Math.max(0, revenue - 650_000);
    return table;
  }
  if (revenue < 1_625_000) return Math.max(0, revenue - 550_000);
  if (revenue < 1_800_000) return Math.floor(a * 0.6) + 100_000;
  return table;
}

// 特定親族特別控除: [特定親族の合計所得の上限, 控除額]
const SPECIFIC_RELATIVE: [number, number][] = [
  [850_000, 630_000],
  [900_000, 610_000],
  [950_000, 510_000],
  [1_000_000, 410_000],
  [1_050_000, 310_000],
  [1_100_000, 210_000],
  [1_150_000, 110_000],
  [1_200_000, 60_000],
  [1_230_000, 30_000],
];

/**
 * 特定親族特別控除(令和7年分から)。19〜22歳で、所得が扶養の上限を超え123万円以下の親族1人あたりの額。
 * 所得が上限以下なら特定扶養親族(扶養控除)の対象なので0。
 */
export function specificRelativeDeduction(year: number, relativeIncome: number): number {
  if (year < 2025 || relativeIncome <= dependentIncomeLimit(year)) return 0;
  return SPECIFIC_RELATIVE.find(([max]) => relativeIncome <= max)?.[1] ?? 0;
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

/** 配偶者控除・扶養控除の対象となる親族の合計所得の上限 */
export function dependentIncomeLimit(year: number): number {
  if (year >= 2026) return 620_000;
  if (year === 2025) return 580_000;
  return 480_000;
}

// 配偶者特別控除: [配偶者の合計所得の上限, 本人の合計所得 900万円以下/950万円以下/1,000万円以下 の控除額]
const SPOUSE_SPECIAL: [number, [number, number, number]][] = [
  [950_000, [380_000, 260_000, 130_000]],
  [1_000_000, [360_000, 240_000, 120_000]],
  [1_050_000, [310_000, 210_000, 110_000]],
  [1_100_000, [260_000, 180_000, 90_000]],
  [1_150_000, [210_000, 140_000, 70_000]],
  [1_200_000, [160_000, 110_000, 60_000]],
  [1_250_000, [110_000, 80_000, 40_000]],
  [1_300_000, [60_000, 40_000, 20_000]],
  [1_330_000, [30_000, 20_000, 10_000]],
];

/** 配偶者控除または配偶者特別控除(本人・配偶者の合計所得による) */
export function spouseDeduction(
  year: number,
  ownIncome: number,
  spouseIncome: number,
  elderly: boolean,
): DeductionItem | null {
  if (ownIncome > 10_000_000) return null;
  const tier = ownIncome <= 9_000_000 ? 0 : ownIncome <= 9_500_000 ? 1 : 2;
  if (spouseIncome <= dependentIncomeLimit(year)) {
    const amounts = elderly ? [480_000, 320_000, 160_000] : [380_000, 260_000, 130_000];
    return { label: '配偶者控除', amount: amounts[tier] };
  }
  const band = SPOUSE_SPECIAL.find(([max]) => spouseIncome <= max);
  return band ? { label: '配偶者特別控除', amount: band[1][tier] } : null;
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
    if (t.type === 'expense' && t.asset) continue; // 資産は下で償却費として計上する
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

  // 売上原価: 期首棚卸高+仕入高−期末棚卸高(決算で計上するため12月に集計)
  const bal = balancesFor(settings, year);
  const purchases = byCat.get('purchases') ?? 0;
  const inventoryAdjust = bal.opening.inventory - bal.closing.inventory;
  const cogs =
    bal.opening.inventory > 0 || bal.closing.inventory > 0
      ? { opening: bal.opening.inventory, purchases, closing: bal.closing.inventory, total: purchases + inventoryAdjust }
      : null;
  if (inventoryAdjust !== 0) {
    expenseTotal += inventoryAdjust;
    monthlyExpense[11] += inventoryAdjust;
    byCat.set('purchases', purchases + inventoryAdjust);
  }

  // 減価償却: 前年以前に買った資産も含めて本年分の償却費を計上する(決算でまとめて計上するため12月に集計)
  const assets: AssetRow[] = [];
  for (const t of transactions) {
    if (t.status !== 'business' || t.type !== 'expense' || !t.asset) continue;
    const { amount, bookValue } = depreciationFor(t.amount, t.date, t.asset, year);
    if (amount <= 0) continue;
    const amt = Math.round((amount * t.businessRatio) / 100);
    assets.push({
      id: t.id,
      description: t.description,
      date: t.date,
      cost: t.amount,
      asset: t.asset,
      businessRatio: t.businessRatio,
      depreciation: amount,
      businessDepreciation: amt,
      bookValue,
    });
    expenseTotal += amt;
    monthlyExpense[11] += amt;
    byCat.set('depreciation', (byCat.get('depreciation') ?? 0) + amt);
  }
  assets.sort((a, b) => a.date.localeCompare(b.date));

  const profit = revenue - expenseTotal;
  const reProfit = settings.realEstateRevenue - settings.realEstateExpenses;
  // 青色申告特別控除は不動産所得・事業所得の黒字の合計を限度に、不動産所得→事業所得の順で差し引く
  const blueLimit = blueDeductionLimit(settings.filingType, year, businessRevenueOf(transactions, year - 2));
  const blueTotal = Math.min(blueLimit, Math.max(0, reProfit) + Math.max(0, profit));
  const realEstateBlue = Math.min(blueTotal, Math.max(0, reProfit));
  const blueDeduction = blueTotal - realEstateBlue;
  const businessIncome = profit - blueDeduction;
  const realEstateIncome = reProfit - realEstateBlue;
  const salaryRevenue = settings.salaryRevenue;
  const salaryIncome = salaryIncomeAmount(year, salaryRevenue);
  // 雑所得の赤字は他の所得と損益通算できない
  const miscIncome = Math.max(0, settings.miscRevenue - settings.miscExpenses);
  // 事業所得・不動産所得の赤字は給与所得などと損益通算する
  const generalIncome = businessIncome + realEstateIncome + salaryIncome + miscIncome;
  // 上場株式等(申告分離課税): 譲渡損失は配当と通算。残った損失は0(繰越控除は未対応)
  const stockIncome = Math.max(0, settings.stockGains + settings.stockDividends);
  const totalIncome = Math.max(0, generalIncome) + stockIncome;
  const positiveIncome = totalIncome;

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
  if (settings.spouse) {
    const sp = spouseDeduction(year, positiveIncome, settings.spouseIncome, settings.spouseElderly);
    if (sp) add(sp.label, sp.amount);
  }
  add(
    '扶養控除',
    settings.dependents * 380_000 +
      settings.dependentsSpecial * 630_000 +
      settings.dependentsElderly * 480_000 +
      settings.dependentsElderlyCohabiting * 580_000,
  );
  add(
    '特定親族特別控除',
    settings.specificRelativeIncomes.reduce((sum, inc) => sum + specificRelativeDeduction(year, inc), 0),
  );
  add('その他の控除', settings.otherDeductions);
  const basic = basicDeduction(year, positiveIncome);
  add('基礎控除', basic);

  const deductionTotal = items.reduce((s, i) => s + i.amount, 0);
  // 所得控除は総所得金額から差し引き、引ききれない分を申告分離課税の所得から差し引く
  const taxableIncome = Math.floor(Math.max(0, generalIncome - deductionTotal) / 1000) * 1000;
  const leftover = Math.max(0, deductionTotal - Math.max(0, generalIncome));
  const stockTaxable = Math.floor(Math.max(0, stockIncome - leftover) / 1000) * 1000;
  const stockTax = Math.floor(stockTaxable * 0.15);
  const incomeTax = incomeTaxOf(taxableIncome) + stockTax;
  const reconstructionTax = Math.floor(incomeTax * 0.021);
  const totalTax = incomeTax + reconstructionTax;
  const withholding = settings.withholding + settings.salaryWithholding + settings.stockWithheld;
  const balance = totalTax - withholding;
  const finalTax = balance >= 0 ? Math.floor(balance / 100) * 100 : balance;

  // 住民税の概算: 基礎控除を43万円に置き換え、所得割10%(上場株式等は5%)+均等割(森林環境税込み)5,000円
  const rtDeduction = deductionTotal - basic + 430_000;
  const rtBase = Math.floor(Math.max(0, generalIncome - rtDeduction) / 1000) * 1000;
  const rtLeftover = Math.max(0, rtDeduction - Math.max(0, generalIncome));
  const rtStock = Math.floor(Math.max(0, stockIncome - rtLeftover) / 1000) * 1000;
  const residentTax =
    rtBase > 0 || rtStock > 0 ? Math.floor(rtBase * 0.1) + Math.floor(rtStock * 0.05) + 5_000 : 0;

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
    cogs,
    blueLimit,
    blueDeduction,
    businessIncome,
    realEstateIncome,
    realEstateBlue,
    salaryRevenue,
    salaryIncome,
    miscIncome,
    generalIncome,
    stockIncome,
    totalIncome,
    assets,
    deductionItems: items,
    deductionTotal,
    taxableIncome,
    stockTaxable,
    stockTax,
    incomeTax,
    reconstructionTax,
    totalTax,
    withholding,
    finalTax,
    residentTax,
    businessTax,
    monthlyIncome,
    monthlyExpense,
  };
}
