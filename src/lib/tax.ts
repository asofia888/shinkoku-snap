import { Asset, EMPTY_BALANCE, FilingType, Settings, Transaction, YearBalances } from '../types';
import { depreciationFor } from './depreciation';
import { DeductionItem, dependentIncomeLimit, incomeTaxOf, specificRelativeDeduction, spouseDeduction } from './taxTables';
import { computeNhi, NhiResult } from './nhi';
import { computeResidentTax, residentBasic, ResidentTaxResult } from './residentTax';
import { lifeInsuranceDeductions } from './lifeInsurance';

export type { DeductionItem } from './taxTables';
export { dependentIncomeLimit, incomeTaxOf, specificRelativeDeduction, spouseDeduction } from './taxTables';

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
  /** 本年に除却・売却した時点の未償却残高 */
  disposedValue: number;
  /** 必要経費に算入する固定資産除却損(除却の場合。事業利用割合を適用) */
  disposalLoss: number;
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
  /** 白色申告の事業専従者控除 */
  familyDeduction: number;
  /** 白色申告で経費から除いた専従者給与 */
  familySalaryExcluded: number;
  /** 本年に取得した少額減価償却資産の取得価額の合計(年300万円まで) */
  smallAssetTotal: number;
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
  /** 合計所得金額(総所得金額+申告分離課税の所得。繰越控除の前) */
  totalIncome: number;
  /** 純損失の繰越控除額(本年に差し引いた額) */
  lossCarryforward: number;
  /** 上場株式等の譲渡損失の繰越控除額(本年に差し引いた額) */
  stockLossCarryforward: number;
  /** 翌年以後に繰り越す純損失(青色申告)・上場株式等の譲渡損失 */
  lossToCarry: number;
  stockLossToCarry: number;
  /** 本年分の減価償却の明細 */
  assets: AssetRow[];
  deductionItems: DeductionItem[];
  deductionTotal: number;
  /** 課税総所得金額(千円未満切捨て) */
  taxableIncome: number;
  /** 上場株式等の課税所得と税額(15%) */
  stockTaxable: number;
  stockTax: number;
  /** 算出税額(総合課税分+申告分離課税分) */
  computedTax: number;
  /** 住宅借入金等特別控除(所得税から差し引いた額) */
  housingLoanCredit: number;
  /** 令和6年分の定額減税(対象の年分で、合計所得金額が1,805万円以下の場合)。limit のうち所得税から引けた額が applied */
  fixedCredit: { people: number; limit: number; applied: number } | null;
  /** 所得税(基準所得税額。算出税額−税額控除−定額減税) */
  incomeTax: number;
  /** 復興特別所得税(2.1%)。令和9年分からは防衛特別所得税(1%)と復興特別所得税(1.1%)の合計 */
  reconstructionTax: number;
  /** 所得税+復興特別所得税(令和9年分からは防衛特別所得税も含む) */
  totalTax: number;
  /** 源泉徴収税額(報酬分+給与分+上場株式等の分) */
  withholding: number;
  /** うち取引ごとに入力した報酬の源泉徴収税額 */
  withholdingFromTxs: number;
  /** 申告納税額(所得税等−源泉徴収税額。100円未満切捨て)。マイナスは還付 */
  declaredTax: number;
  /** 予定納税額 */
  prepaidTax: number;
  /** 第3期分の税額(申告納税額−予定納税額。100円未満切捨て)。マイナスは還付 */
  finalTax: number;
  /** 住民税の概算(所得割+均等割) */
  residentTax: number;
  /** 住民税の内訳 */
  resident: ResidentTaxResult;
  /** 個人事業税の概算(設定の業種の税率) */
  businessTax: number;
  /** 翌年度の国民健康保険料の概算(加入していない・料率が未入力なら null) */
  nhi: NhiResult | null;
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
 * 2年前(基準期間)の事業の収入金額。設定に入力があればそれを使い、なければ登録済みの取引から集計する
 * (アプリを使い始める前の年分は取引がないため)。
 */
export function baseRevenueOf(transactions: Transaction[], settings: Settings, year: number): number {
  return settings.baseYearRevenue > 0 ? settings.baseYearRevenue : businessRevenueOf(transactions, year - 2);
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
  // 0.7 などの小数を掛けると誤差で1円少なくなることがあるため、整数で計算する
  if (revenue >= 6_600_000) return Math.floor((revenue * 9) / 10) - 1_100_000;
  const a = Math.floor(revenue / 4000) * 4000;
  const table = a <= 3_600_000 ? (a * 7) / 10 - 80_000 : (a * 8) / 10 - 440_000;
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
  if (revenue < 1_800_000) return (a * 6) / 10 + 100_000;
  return table;
}

/**
 * 所得税に上乗せされる税の名前。令和9年分から、防衛特別所得税(1%)が加わり、復興特別所得税は2.1%から1.1%に下がる。
 * 合計の税率は2.1%のまま変わらない
 */
export function surtaxNames(year: number): { withRates: string; names: string[] } {
  return year >= 2027
    ? { withRates: '防衛特別所得税(1%)・復興特別所得税(1.1%)', names: ['防衛特別所得税', '復興特別所得税'] }
    : { withRates: '復興特別所得税(2.1%)', names: ['復興特別所得税'] };
}

/**
 * 令和6年分の定額減税(令和6年分特別税額控除)。
 * 本人・同一生計配偶者・扶養親族(16歳未満を含む)1人につき3万円。合計所得金額1,805万円以下の人が対象。
 * 事業専従者は人数に入らない。本人の所得が1,000万円を超えて配偶者控除を受けられない場合も、同一生計配偶者なら入る
 */
function fixedCreditOf(settings: Settings, year: number, totalIncome: number): { people: number; limit: number } | null {
  if (year !== 2024 || totalIncome > 18_050_000) return null;
  const spouse = settings.spouse && !settings.familySpouseWorker && settings.spouseIncome <= dependentIncomeLimit(year) ? 1 : 0;
  const people =
    1 +
    spouse +
    settings.dependents +
    settings.dependentsSpecial +
    settings.dependentsElderly +
    settings.dependentsElderlyCohabiting +
    settings.dependentsUnder16;
  return { people, limit: people * 30_000 };
}

export function computeTax(transactions: Transaction[], settings: Settings, year: number): TaxResult {
  const prefix = `${year}-`;
  const inYear = transactions.filter((t) => t.status === 'business' && t.date.startsWith(prefix));
  const white = settings.filingType === 'white';

  const monthlyIncome = new Array<number>(12).fill(0);
  const monthlyExpense = new Array<number>(12).fill(0);
  const byCat = new Map<string, number>();
  let revenue = 0;
  let expenseTotal = 0;
  let familySalaryExcluded = 0;

  for (const t of inYear) {
    if (t.type === 'expense' && t.asset) continue; // 資産は下で償却費として計上する
    const m = Number(t.date.slice(5, 7)) - 1;
    const amt = businessAmount(t);
    if (t.type === 'income') {
      revenue += amt;
      if (m >= 0 && m < 12) monthlyIncome[m] += amt;
    } else if (white && t.category === 'family_salary') {
      // 白色申告では専従者に支払った給与は経費にならず、代わりに事業専従者控除を差し引く
      familySalaryExcluded += amt;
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

  // 減価償却: 前年以前に買った資産も含めて本年分の償却費を計上する(決算でまとめて計上するため12月に集計)。
  // 除却した資産は未償却残高を固定資産除却損にする(売却は譲渡所得になるため経費にしない)
  const assets: AssetRow[] = [];
  let smallAssetTotal = 0;
  for (const t of transactions) {
    if (t.status !== 'business' || t.type !== 'expense' || !t.asset) continue;
    if (t.asset.method === 'small' && t.date.startsWith(prefix)) smallAssetTotal += t.amount;
    const { amount, bookValue, disposedValue } = depreciationFor(t.amount, t.date, t.asset, year);
    if (amount <= 0 && disposedValue <= 0) continue;
    const amt = Math.round((amount * t.businessRatio) / 100);
    const disposalLoss = t.asset.disposal?.kind === 'scrap' ? Math.round((disposedValue * t.businessRatio) / 100) : 0;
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
      disposedValue,
      disposalLoss,
    });
    expenseTotal += amt + disposalLoss;
    monthlyExpense[11] += amt + disposalLoss;
    if (amt > 0) byCat.set('depreciation', (byCat.get('depreciation') ?? 0) + amt);
    if (disposalLoss > 0) byCat.set('disposal_loss', (byCat.get('disposal_loss') ?? 0) + disposalLoss);
  }
  assets.sort((a, b) => a.date.localeCompare(b.date));

  const profit = revenue - expenseTotal;
  const reProfit = settings.realEstateRevenue - settings.realEstateExpenses;
  // 青色申告特別控除は不動産所得・事業所得の黒字の合計を限度に、不動産所得→事業所得の順で差し引く
  const blueLimit = blueDeductionLimit(settings.filingType, year, baseRevenueOf(transactions, settings, year));
  const blueTotal = Math.min(blueLimit, Math.max(0, reProfit) + Math.max(0, profit));
  const realEstateBlue = Math.min(blueTotal, Math.max(0, reProfit));
  const blueDeduction = blueTotal - realEstateBlue;
  // 白色申告の事業専従者控除: 1人ごとに 配偶者86万円・その他50万円 と 事業所得÷(専従者の数+1) の少ない方
  const familyCount = (settings.familySpouseWorker ? 1 : 0) + settings.familyWorkers;
  let familyDeduction = 0;
  if (white && familyCount > 0 && profit > 0) {
    const perPerson = Math.floor(profit / (familyCount + 1));
    familyDeduction =
      (settings.familySpouseWorker ? Math.min(860_000, perPerson) : 0) +
      settings.familyWorkers * Math.min(500_000, perPerson);
  }
  const businessIncome = profit - blueDeduction - familyDeduction;
  const realEstateIncome = reProfit - realEstateBlue;
  const salaryRevenue = settings.salaryRevenue;
  const salaryIncome = salaryIncomeAmount(year, salaryRevenue);
  // 雑所得の赤字は他の所得と損益通算できない
  const miscIncome = Math.max(0, settings.miscRevenue - settings.miscExpenses);
  // 事業所得・不動産所得の赤字は給与所得などと損益通算する
  const generalIncome = businessIncome + realEstateIncome + salaryIncome + miscIncome;
  // 上場株式等(申告分離課税): 譲渡損失は配当と通算する
  const stockIncome = Math.max(0, settings.stockGains + settings.stockDividends);
  // 合計所得金額は繰越控除の前の金額(配偶者控除・基礎控除などの判定に使う)
  const totalIncome = Math.max(0, generalIncome) + stockIncome;

  // 繰越控除: 株式等の譲渡損失は株式等の所得から、純損失は総所得金額からだけ差し引く
  // (申告分離課税の株式等の所得からは差し引けない)
  const stockLossCarryforward = Math.min(settings.carriedStockLoss, stockIncome);
  const lossCarryforward = Math.min(settings.carriedLoss, Math.max(0, generalIncome));
  const generalAfterLoss = Math.max(0, generalIncome) - lossCarryforward;
  const stockAfterLoss = stockIncome - stockLossCarryforward;
  // 総所得金額等(医療費控除・寄附金控除の限度の計算に使う。繰越控除の後)
  const incomeForLimits = generalAfterLoss + stockAfterLoss;
  // 翌年以後に繰り越す損失。純損失を繰り越せるのは青色申告の年の損失だけ(3年を過ぎた分は入力から除いてもらう)
  const lossToCarry = (white ? 0 : Math.max(0, -generalIncome)) + (settings.carriedLoss - lossCarryforward);
  const stockLossToCarry =
    Math.max(0, -(settings.stockGains + settings.stockDividends)) + (settings.carriedStockLoss - stockLossCarryforward);

  const items: DeductionItem[] = [];
  const add = (label: string, amount: number) => {
    if (amount > 0) items.push({ label, amount });
  };

  add('社会保険料控除', settings.socialInsurance);
  add('小規模企業共済等掛金控除', settings.ideco);
  const life = lifeInsuranceDeductions(settings);
  add('生命保険料控除', life.income);
  add('地震保険料控除', Math.min(50_000, settings.earthquakeInsurance));
  const medicalDeduction =
    settings.medical > 0
      ? Math.min(2_000_000, Math.max(0, settings.medical - Math.min(100_000, Math.floor(incomeForLimits / 20))))
      : 0;
  add('医療費控除', medicalDeduction);
  if (settings.donation > 0) {
    add('寄附金控除', Math.max(0, Math.min(settings.donation, Math.floor((incomeForLimits * 2) / 5)) - 2_000));
  }
  // 事業専従者は配偶者控除・配偶者特別控除の対象にならない
  const sp =
    settings.spouse && !settings.familySpouseWorker
      ? spouseDeduction(year, totalIncome, settings.spouseIncome, settings.spouseElderly)
      : null;
  if (sp) add(sp.label, sp.amount);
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
  const basic = basicDeduction(year, totalIncome);
  add('基礎控除', basic);

  const deductionTotal = items.reduce((s, i) => s + i.amount, 0);
  // 所得控除は総所得金額から差し引き、引ききれない分を申告分離課税の所得から差し引く
  const taxableIncome = Math.floor(Math.max(0, generalAfterLoss - deductionTotal) / 1000) * 1000;
  const leftover = Math.max(0, deductionTotal - generalAfterLoss);
  const stockTaxable = Math.floor(Math.max(0, stockAfterLoss - leftover) / 1000) * 1000;
  const stockTax = Math.floor(stockTaxable * 0.15);
  const computedTax = incomeTaxOf(taxableIncome) + stockTax;
  // 税額控除(住宅借入金等特別控除)。引ききれない分は住民税から差し引く
  const housingLoanCredit = Math.min(settings.housingLoanCredit, computedTax);
  // 定額減税は、ほかの税額控除の後に差し引く。引ききれない分は還付されない(市区町村の給付金の対象)
  const fixed = fixedCreditOf(settings, year, totalIncome);
  const fixedCredit = fixed && { ...fixed, applied: Math.min(fixed.limit, computedTax - housingLoanCredit) };
  const incomeTax = computedTax - housingLoanCredit - (fixedCredit?.applied ?? 0);
  // 令和9年分からは防衛特別所得税1%+復興特別所得税1.1%(合計は同じ2.1%)
  const reconstructionTax = Math.floor(incomeTax * 0.021);
  const totalTax = incomeTax + reconstructionTax;
  const withholdingFromTxs = inYear.reduce((s, t) => s + (t.type === 'income' ? (t.withholding ?? 0) : 0), 0);
  const withholding = withholdingFromTxs + settings.withholding + settings.salaryWithholding + settings.stockWithheld;
  // 納める税金は100円未満切捨て、還付される税金は1円単位
  const floor100 = (n: number) => (n >= 0 ? Math.floor(n / 100) * 100 : n);
  const declaredTax = floor100(totalTax - withholding);
  const prepaidTax = settings.prepaidTax;
  const finalTax = floor100(declaredTax - prepaidTax);

  const resident = computeResidentTax(settings, year, {
    generalIncome: generalAfterLoss,
    stockIncome: stockAfterLoss,
    totalIncome,
    sameDeductions: settings.socialInsurance + settings.ideco + medicalDeduction + settings.otherDeductions,
    spouse: sp,
    incomeTaxable: taxableIncome,
    incomeTaxableTotal: taxableIncome + stockTaxable,
    housingLoanLeft: settings.housingLoanCredit - housingLoanCredit,
  });

  // 個人事業税の概算: (青色申告特別控除前の所得−白色の事業専従者控除−事業主控除290万円)×業種の税率
  const businessTax = Math.floor((Math.max(0, profit - familyDeduction - 2_900_000) * settings.businessTaxRate) / 100);

  const nhi = computeNhi(
    settings.nhi,
    {
      income: incomeForLimits,
      basicDeduction: residentBasic(totalIncome),
      // 白色は事業専従者控除、青色は経費にした専従者給与
      addBack: familyDeduction + (byCat.get('family_salary') ?? 0),
      // 給与所得者等の数に入るのは、給与収入が55万円を超える人
      salaried: salaryRevenue > 550_000,
    },
    year,
  );

  const expensesByCategory = [...byCat.entries()]
    .map(([category, amount]) => ({ category, amount }))
    .sort((a, b) => b.amount - a.amount);

  return {
    year,
    revenue,
    expenseTotal,
    expensesByCategory,
    profit,
    familyDeduction,
    familySalaryExcluded,
    smallAssetTotal,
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
    lossCarryforward,
    stockLossCarryforward,
    lossToCarry,
    stockLossToCarry,
    assets,
    deductionItems: items,
    deductionTotal,
    taxableIncome,
    stockTaxable,
    stockTax,
    computedTax,
    housingLoanCredit,
    fixedCredit,
    incomeTax,
    reconstructionTax,
    totalTax,
    withholding,
    withholdingFromTxs,
    declaredTax,
    prepaidTax,
    finalTax,
    residentTax: resident.total,
    resident,
    businessTax,
    nhi,
    monthlyIncome,
    monthlyExpense,
  };
}
