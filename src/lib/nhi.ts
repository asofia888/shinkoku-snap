import { NhiAge, NhiRates, NhiSettings, NHI_PARTS, NhiPart } from '../types';

/**
 * 国民健康保険料の概算。
 * その年分の所得から、翌年度(翌年4月〜翌々年3月)の保険料を計算する。
 * - 医療分・後期高齢者支援金分・介護分(40〜64歳)・子ども・子育て支援金分(令和8年度から)の合計
 * - 所得割: 加入者ごとに 総所得金額等 − 住民税の基礎控除額(43万円) に料率を掛ける
 * - 均等割: 加入者1人あたり / 平等割: 1世帯あたり(ない市区町村もある)
 * - 所得が少ない世帯は均等割・平等割を7割・5割・2割軽減。未就学児の均等割はさらに半額、
 *   子ども・子育て支援金分の均等割は18歳未満が全額軽減
 * 料率は市区町村ごとに違うため入力してもらう。端数処理も市区町村で違うため、1円未満切捨ての概算とする。
 */

interface NhiRule {
  caps: Record<NhiPart, number>;
  /** 5割軽減・2割軽減の判定で、加入者1人につき加える額 */
  half: number;
  fifth: number;
}

/** 年度ごとの賦課限度額と軽減判定の基準(国民健康保険法施行令) */
const RULES: Record<number, NhiRule> = {
  2024: { caps: { medical: 650_000, support: 240_000, care: 170_000, child: 0 }, half: 295_000, fifth: 545_000 },
  2025: { caps: { medical: 660_000, support: 260_000, care: 170_000, child: 0 }, half: 305_000, fifth: 560_000 },
  2026: { caps: { medical: 670_000, support: 260_000, care: 170_000, child: 30_000 }, half: 310_000, fifth: 570_000 },
};
const FIRST_FY = 2024;
/** 限度額・軽減の基準を確認済みの最終年度。これより後の年度はこの年度の額で仮計算する */
export const NHI_LATEST_FY = 2026;

export interface NhiPartResult {
  part: NhiPart;
  incomeLevy: number;
  /** 均等割・平等割(軽減後) */
  fixedLevy: number;
  /** 限度額を適用した後の額 */
  amount: number;
  capped: boolean;
}

export interface NhiResult {
  /** 保険料の年度(2027 なら2027年4月〜2028年3月) */
  fiscalYear: number;
  parts: NhiPartResult[];
  /** 均等割・平等割の軽減割合(0・2・5・7割) */
  reduction: 0 | 2 | 5 | 7;
  total: number;
  /** 限度額・軽減の基準がまだ確認できていない年度のため、仮計算している */
  provisional: boolean;
}

export interface NhiIncome {
  /** 本人の総所得金額等(純損失・株式の譲渡損失の繰越控除後。申告した株式等の所得を含む) */
  income: number;
  /** 本人の住民税の基礎控除額 */
  basicDeduction: number;
  /** 軽減の判定で本人の所得に戻す額(事業専従者控除・青色事業専従者給与) */
  addBack: number;
  /** 本人が給与所得者等の数に入るか(給与収入55万円超) */
  salaried: boolean;
}

export function hasNhiRates(rates: NhiRates): boolean {
  return NHI_PARTS.some((p) => rates[p].rate > 0 || rates[p].perCapita > 0 || rates[p].perHousehold > 0);
}

const isChild = (age: NhiAge) => age === 'preschool' || age === 'under18';

/** 国民健康保険料の概算。加入していない・料率が未入力・対応していない年度なら null */
export function computeNhi(nhi: NhiSettings, self: NhiIncome, year: number): NhiResult | null {
  const fiscalYear = year + 1;
  if (!nhi.enabled || fiscalYear < FIRST_FY || !hasNhiRates(nhi.rates)) return null;
  const rule = RULES[Math.min(fiscalYear, NHI_LATEST_FY)];

  const people: { age: NhiAge; base: number }[] = [
    { age: nhi.selfCare ? 'care' : 'adult', base: Math.max(0, self.income - self.basicDeduction) },
    ...nhi.members.map((m) => ({ age: m.age, base: Math.max(0, m.income - 430_000) })),
  ];

  // 軽減の判定: 専従者控除・専従者給与はなかったものとし、専従者が受け取った給与は所得に含めない
  const judged =
    self.income + self.addBack + nhi.members.reduce((s, m) => s + (m.incomeType === 'familyWorker' ? 0 : m.income), 0);
  const salaried =
    (self.salaried ? 1 : 0) + nhi.members.filter((m) => m.incomeType === 'salary' && m.income > 0).length;
  const line = 430_000 + Math.max(0, salaried - 1) * 100_000;
  const reduction =
    judged <= line ? 7 : judged <= line + rule.half * people.length ? 5 : judged <= line + rule.fifth * people.length ? 2 : 0;
  const keep = 10 - reduction; // 残る割合(10分率)

  const parts = NHI_PARTS.map((part): NhiPartResult => {
    const r = nhi.rates[part];
    const cap = rule.caps[part];
    // 介護分は40〜64歳の加入者だけ。子ども・子育て支援金分は令和8年度から
    const payers = part === 'care' ? people.filter((p) => p.age === 'care') : people;
    if (cap === 0 || payers.length === 0) return { part, incomeLevy: 0, fixedLevy: 0, amount: 0, capped: false };
    // 料率は小数第3位までの整数にして、小数の誤差を避ける
    const base = payers.reduce((s, p) => s + p.base, 0);
    const incomeLevy = Math.floor((base * Math.round(r.rate * 1000)) / 100_000);
    // 均等割の人数を半人単位で数える(未就学児は半額)
    const halves = payers.reduce(
      (s, p) => s + (part === 'child' && isChild(p.age) ? 0 : p.age === 'preschool' ? 1 : 2),
      0,
    );
    const fixedLevy = Math.floor((r.perCapita * halves * keep) / 20) + Math.floor((r.perHousehold * keep) / 10);
    const sum = incomeLevy + fixedLevy;
    return { part, incomeLevy, fixedLevy, amount: Math.min(cap, sum), capped: sum > cap };
  });

  return {
    fiscalYear,
    parts,
    reduction,
    total: parts.reduce((s, p) => s + p.amount, 0),
    provisional: fiscalYear > NHI_LATEST_FY,
  };
}
