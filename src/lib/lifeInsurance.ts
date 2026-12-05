import type { YearSettings } from '../types';

/**
 * 生命保険料控除(所得税・住民税)。区分ごとの支払保険料から控除額を計算する。
 * - 新契約(2012年1月1日以後の契約): 一般・介護医療・個人年金の3区分
 * - 旧契約(2011年12月31日以前の契約): 一般・個人年金の2区分
 * - 同じ区分に新旧の両方があるときは、旧だけ・新だけ・新旧合算(上限 所得税4万円/住民税2.8万円)の有利な方
 * - 合計の上限は 所得税12万円・住民税7万円
 * 計算の1円未満の端数は切り上げる。
 */

type Bracket = [upTo: number, rate: number, add: number];

// [支払保険料の上限, 掛ける割合, 加える額]。最後の区分を超えたら上限額
const INCOME_NEW: Bracket[] = [
  [20_000, 1, 0],
  [40_000, 1 / 2, 10_000],
  [80_000, 1 / 4, 20_000],
];
const INCOME_OLD: Bracket[] = [
  [25_000, 1, 0],
  [50_000, 1 / 2, 12_500],
  [100_000, 1 / 4, 25_000],
];
const RESIDENT_NEW: Bracket[] = [
  [12_000, 1, 0],
  [32_000, 1 / 2, 6_000],
  [56_000, 1 / 4, 14_000],
];
const RESIDENT_OLD: Bracket[] = [
  [15_000, 1, 0],
  [40_000, 1 / 2, 7_500],
  [70_000, 1 / 4, 17_500],
];

function byBrackets(paid: number, brackets: Bracket[], max: number): number {
  if (paid <= 0) return 0;
  const b = brackets.find(([upTo]) => paid <= upTo);
  return b ? Math.ceil(paid * b[1] + b[2]) : max;
}

interface Rules {
  newRule: Bracket[];
  oldRule: Bracket[];
  /** 新契約の1区分の上限(新旧合算の上限も同じ) */
  newMax: number;
  oldMax: number;
  total: number;
}

const INCOME: Rules = { newRule: INCOME_NEW, oldRule: INCOME_OLD, newMax: 40_000, oldMax: 50_000, total: 120_000 };
const RESIDENT: Rules = { newRule: RESIDENT_NEW, oldRule: RESIDENT_OLD, newMax: 28_000, oldMax: 35_000, total: 70_000 };

/** 1区分の控除額。新旧の両方があれば、旧だけ・新旧合算(上限あり)の多い方(新だけは合算より多くならない) */
function category(newPaid: number, oldPaid: number, r: Rules): number {
  const n = byBrackets(newPaid, r.newRule, r.newMax);
  const o = byBrackets(oldPaid, r.oldRule, r.oldMax);
  if (oldPaid <= 0) return n;
  if (newPaid <= 0) return o;
  return Math.max(o, Math.min(r.newMax, n + o));
}

export interface LifePremiums {
  /** 一般の生命保険料(新契約) */
  newGeneral: number;
  /** 一般の生命保険料(旧契約) */
  oldGeneral: number;
  /** 介護医療保険料 */
  care: number;
  /** 個人年金保険料(新契約) */
  newPension: number;
  /** 個人年金保険料(旧契約) */
  oldPension: number;
}

function deduction(p: LifePremiums, r: Rules): number {
  const sum =
    category(p.newGeneral, p.oldGeneral, r) +
    byBrackets(p.care, r.newRule, r.newMax) +
    category(p.newPension, p.oldPension, r);
  return Math.min(r.total, sum);
}

/** 所得税の生命保険料控除(最大12万円) */
export function lifeInsuranceIncomeDeduction(p: LifePremiums): number {
  return deduction(p, INCOME);
}

/** 住民税の生命保険料控除(最大7万円) */
export function lifeInsuranceResidentDeduction(p: LifePremiums): number {
  return deduction(p, RESIDENT);
}

export function premiumsOf(s: YearSettings): LifePremiums {
  return {
    newGeneral: s.lifeNewGeneral,
    oldGeneral: s.lifeOldGeneral,
    care: s.lifeCare,
    newPension: s.lifeNewPension,
    oldPension: s.lifeOldPension,
  };
}

export interface LifeInsuranceDeductions {
  income: number;
  resident: number;
  /**
   * premiums: 支払保険料から計算 / legacy: 以前のバージョンで入力した控除額(住民税は概算) / none: 入力なし
   */
  source: 'premiums' | 'legacy' | 'none';
}

/**
 * 設定から所得税・住民税の生命保険料控除を求める。
 * 支払保険料の入力があればそこから計算し、なければ以前のバージョンで入力した控除額(lifeInsurance)を使う。
 */
export function lifeInsuranceDeductions(s: YearSettings): LifeInsuranceDeductions {
  const p = premiumsOf(s);
  if (p.newGeneral + p.oldGeneral + p.care + p.newPension + p.oldPension > 0) {
    return { income: lifeInsuranceIncomeDeduction(p), resident: lifeInsuranceResidentDeduction(p), source: 'premiums' };
  }
  if (s.lifeInsurance > 0) {
    // 控除額しかわからないため、住民税は上限(1区分2.8万円・合計7万円)に近い7割で概算する
    const income = Math.min(120_000, s.lifeInsurance);
    return { income, resident: Math.min(70_000, Math.round(income * 0.7)), source: 'legacy' };
  }
  return { income: 0, resident: 0, source: 'none' };
}
