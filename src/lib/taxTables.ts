/**
 * 所得税の税率表と人的控除の額(所得税・住民税の計算で共通に使う)。
 */

export interface DeductionItem {
  label: string;
  amount: number;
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

/** 所得税の速算表(課税所得は千円未満切捨て済み前提)。percent は税率(%) */
const BRACKETS = [
  { limit: 1_949_000, rate: 0.05, percent: 5, deduction: 0 },
  { limit: 3_299_000, rate: 0.1, percent: 10, deduction: 97_500 },
  { limit: 6_949_000, rate: 0.2, percent: 20, deduction: 427_500 },
  { limit: 8_999_000, rate: 0.23, percent: 23, deduction: 636_000 },
  { limit: 17_999_000, rate: 0.33, percent: 33, deduction: 1_536_000 },
  { limit: 39_999_000, rate: 0.4, percent: 40, deduction: 2_796_000 },
  { limit: Infinity, rate: 0.45, percent: 45, deduction: 4_796_000 },
];

export function incomeTaxOf(taxable: number): number {
  for (const b of BRACKETS) {
    if (taxable <= b.limit) return Math.max(0, Math.floor(taxable * b.rate - b.deduction));
  }
  return 0;
}

/** 課税総所得金額に適用される所得税の税率(%)。課税所得が0なら0 */
export function marginalRatePercent(taxable: number): number {
  if (taxable <= 0) return 0;
  return BRACKETS.find((b) => taxable <= b.limit)?.percent ?? 45;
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
