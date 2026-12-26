import { Settings } from '../types';
import { DeductionItem, dependentIncomeLimit, marginalRatePercent, specificRelativeDeduction } from './taxTables';
import { lifeInsuranceDeductions } from './lifeInsurance';

/**
 * 住民税(所得割・均等割)の概算。所得税との違いを反映する。
 * - 人的控除の額(基礎控除43万円・配偶者控除33万円・扶養控除33万円など)と生命保険料控除(住民税の計算式)・地震保険料控除の上限
 * - 寄附金は所得控除ではなく税額控除(基本分10%+ふるさと納税の特例分)
 * - 調整控除、所得税から引ききれなかった住宅ローン控除
 * - 非課税限度額(1級地の基準)
 * 税率は標準税率(市町村民税6%+道府県民税4%)、均等割は森林環境税を含めて5,000円とする。
 */

export interface ResidentTaxInput {
  /** 総所得金額(繰越控除後) */
  generalIncome: number;
  /** 上場株式等の所得(繰越控除後) */
  stockIncome: number;
  /** 合計所得金額 */
  totalIncome: number;
  /** 所得税と同じ額の所得控除(社会保険料・小規模企業共済等掛金・医療費・その他の控除) */
  sameDeductions: number;
  /** 所得税の配偶者控除・配偶者特別控除(受けない場合は null) */
  spouse: DeductionItem | null;
  /** 所得税の課税総所得金額(ふるさと納税の特例分の割合を決める) */
  incomeTaxable: number;
  /** 所得税の課税総所得金額等(住宅ローン控除の上限の計算用) */
  incomeTaxableTotal: number;
  /** 所得税から引ききれなかった住宅ローン控除 */
  housingLoanLeft: number;
}

export interface ResidentTaxResult {
  /** 課税総所得金額(千円未満切捨て) */
  taxable: number;
  /** 上場株式等の課税所得(千円未満切捨て) */
  stockTaxable: number;
  /** 所得割(税額控除前) */
  incomeLevy: number;
  /** 調整控除 */
  adjustment: number;
  /** 住宅借入金等特別税額控除 */
  housingLoanCredit: number;
  /** 寄附金税額控除(基本分+ふるさと納税の特例分) */
  donationCredit: number;
  /** 定額減税(令和6年分の所得に対する令和7年度の住民税だけ) */
  fixedCredit: number;
  /** 均等割(森林環境税を含む) */
  perCapita: number;
  /** 上場株式等で源泉徴収された住民税(配当割額・株式等譲渡所得割額) */
  stockWithheld: number;
  /** 合計(所得割は100円未満切捨て)。源泉徴収された住民税を引ききれなければマイナス(還付) */
  total: number;
}

const floor1000 = (n: number) => Math.floor(Math.max(0, n) / 1000) * 1000;

/** 住民税の基礎控除 */
export function residentBasic(totalIncome: number): number {
  if (totalIncome <= 24_000_000) return 430_000;
  if (totalIncome <= 24_500_000) return 290_000;
  if (totalIncome <= 25_000_000) return 150_000;
  return 0;
}

/** 住民税の配偶者控除・配偶者特別控除(上限は所得税より低い) */
function residentSpouse(sp: DeductionItem | null, totalIncome: number, elderly: boolean): number {
  if (!sp) return 0;
  const tier = totalIncome <= 9_000_000 ? 0 : totalIncome <= 9_500_000 ? 1 : 2;
  const cap = sp.label === '配偶者控除' && elderly ? [380_000, 260_000, 130_000] : [330_000, 220_000, 110_000];
  return Math.min(sp.amount, cap[tier]);
}

export function computeResidentTax(settings: Settings, year: number, f: ResidentTaxInput): ResidentTaxResult {
  const s = settings;
  const spouse = residentSpouse(f.spouse, f.totalIncome, s.spouseElderly);
  const dependents =
    s.dependents * 330_000 +
    s.dependentsSpecial * 450_000 +
    s.dependentsElderly * 380_000 +
    s.dependentsElderlyCohabiting * 450_000;
  const specific = s.specificRelativeIncomes.reduce(
    (sum, inc) => sum + Math.min(450_000, specificRelativeDeduction(year, inc)),
    0,
  );
  // 生命保険料控除は支払保険料から住民税の額(1区分2.8万円・合計7万円まで)で計算する
  const life = lifeInsuranceDeductions(s).resident;
  const quake = Math.min(25_000, Math.floor(s.earthquakeInsurance / 2));
  const deductions = f.sameDeductions + spouse + dependents + specific + life + quake + residentBasic(f.totalIncome);

  const taxable = floor1000(f.generalIncome - deductions);
  const leftover = Math.max(0, deductions - Math.max(0, f.generalIncome));
  const stockTaxable = floor1000(f.stockIncome - leftover);
  const levyBeforeCheck = taxable / 10 + stockTaxable / 20; // 千円単位なので割り切れる

  // 非課税限度額(1級地): 単身は合計所得45万円以下、扶養などがいれば 35万円×(本人+人数)+10万円+加算額
  const sameHousehold = s.spouse && !s.familySpouseWorker && s.spouseIncome <= dependentIncomeLimit(year) ? 1 : 0;
  const people = sameHousehold + s.dependents + s.dependentsSpecial + s.dependentsElderly + s.dependentsElderlyCohabiting + s.dependentsUnder16;
  const limit = (extra: number) => (people === 0 ? 450_000 : 350_000 * (1 + people) + 100_000 + extra);
  const incomeLevy = f.totalIncome <= limit(320_000) ? 0 : levyBeforeCheck;
  const perCapita = f.totalIncome <= limit(210_000) ? 0 : 5_000;

  // 調整控除(合計所得金額2,500万円以下): 人的控除の差(基礎控除は5万円)をもとに5%
  let adjustment = 0;
  if (incomeLevy > 0 && f.totalIncome <= 25_000_000) {
    const diff =
      50_000 +
      (f.spouse ? Math.max(0, f.spouse.amount - spouse) : 0) +
      s.dependents * 50_000 +
      s.dependentsSpecial * 180_000 +
      s.dependentsElderly * 100_000 +
      s.dependentsElderlyCohabiting * 130_000;
    // 合計課税所得金額。申告分離課税の株式等の所得は含めない
    const t = taxable;
    adjustment =
      t <= 2_000_000 ? Math.floor(Math.min(diff, t) / 20) : Math.max(2_500, Math.floor((diff - (t - 2_000_000)) / 20));
    adjustment = Math.min(adjustment, incomeLevy);
  }
  const afterAdjustment = incomeLevy - adjustment;

  // 住宅ローン控除(所得税から引ききれない分。所得税の課税総所得金額等の5%・97,500円まで)
  const housingLoanCredit = Math.min(
    f.housingLoanLeft,
    Math.floor(f.incomeTaxableTotal / 20),
    97_500,
    afterAdjustment,
  );

  // 寄附金税額控除(寄附金はすべてふるさと納税として計算する)
  let donationCredit = 0;
  if (s.donation > 2_000 && incomeLevy > 0) {
    const base = Math.min(s.donation, Math.floor(((Math.max(0, f.generalIncome) + f.stockIncome) * 3) / 10));
    const basic = Math.floor((Math.max(0, base - 2_000) * 10) / 100);
    // 特例分: (寄附金−2,000円)×(90%−所得税の税率×1.021)。所得割(調整控除後)の2割まで
    const specialRate = 90_000 - marginalRatePercent(f.incomeTaxable) * 1_021; // 10万分率
    const special = Math.min(
      Math.floor(((s.donation - 2_000) * specialRate) / 100_000),
      Math.floor(afterAdjustment / 5),
    );
    donationCredit = Math.min(basic + special, afterAdjustment - housingLoanCredit);
  }

  // 令和7年度の定額減税: 本人の合計所得金額が1,000万円超1,805万円以下で、同一生計配偶者がいる場合に1万円。
  // (配偶者控除を受けられる人・扶養親族の分は、前年の令和6年度の住民税で減税済み)
  const afterTaxCredits = afterAdjustment - housingLoanCredit - donationCredit;
  const fixedCredit =
    year === 2024 && sameHousehold === 1 && f.totalIncome > 10_000_000 && f.totalIncome <= 18_050_000
      ? Math.min(10_000, afterTaxCredits)
      : 0;

  // 源泉徴収された住民税は所得割から差し引く。引ききれない分は均等割に充て、残りは還付される(1円単位)
  const afterCredits = afterTaxCredits - fixedCredit - s.stockResidentWithheld;
  const levy = afterCredits >= 0 ? Math.floor(afterCredits / 100) * 100 : afterCredits;
  return {
    taxable,
    stockTaxable,
    incomeLevy,
    adjustment,
    housingLoanCredit,
    donationCredit,
    fixedCredit,
    perCapita,
    stockWithheld: s.stockResidentWithheld,
    total: levy + perCapita,
  };
}
