import type { Asset } from '../types';

/**
 * 200%定率法の償却率・改定償却率・保証率(平成24年4月1日以後取得)。
 * 減価償却資産の耐用年数等に関する省令 別表第十。[償却率(千分率), 改定償却率(千分率), 保証率(10万分率)]
 */
const DECLINING_TABLE: Record<number, [number, number, number]> = {
  2: [1000, 0, 0],
  3: [667, 1000, 11089],
  4: [500, 1000, 12499],
  5: [400, 500, 10800],
  6: [333, 334, 9911],
  7: [286, 334, 8680],
  8: [250, 334, 7909],
  9: [222, 250, 7126],
  10: [200, 250, 6552],
  11: [182, 200, 5992],
  12: [167, 200, 5566],
  13: [154, 167, 5180],
  14: [143, 167, 4854],
  15: [133, 143, 4565],
  16: [125, 143, 4294],
  17: [118, 125, 4038],
  18: [111, 112, 3884],
  19: [105, 112, 3693],
  20: [100, 112, 3486],
  21: [95, 100, 3335],
  22: [91, 100, 3182],
  23: [87, 91, 3052],
  24: [83, 84, 2969],
  25: [80, 84, 2841],
  26: [77, 84, 2716],
  27: [74, 77, 2624],
  28: [71, 72, 2568],
  29: [69, 72, 2463],
  30: [67, 72, 2366],
  31: [65, 67, 2286],
  32: [63, 67, 2216],
  33: [61, 63, 2161],
  34: [59, 63, 2097],
  35: [57, 59, 2051],
  36: [56, 59, 1974],
  37: [54, 56, 1950],
  38: [53, 56, 1882],
  39: [51, 53, 1860],
  40: [50, 53, 1791],
  41: [49, 50, 1741],
  42: [48, 50, 1694],
  43: [47, 48, 1664],
  44: [45, 46, 1664],
  45: [44, 46, 1634],
  46: [43, 44, 1601],
  47: [43, 44, 1532],
  48: [42, 44, 1499],
  49: [41, 42, 1475],
  50: [40, 42, 1440]};

/**
 * 少額減価償却資産の特例(青色申告)の対象となる取得価額の上限(この額未満が対象)。
 * 令和8年度税制改正で、2026年4月1日以後に取得した資産は40万円未満に引き上げ(適用期限は2029年3月31日)。
 * 年300万円までの上限は変わらない。
 */
export function smallAssetLimit(acquiredDate: string): number {
  return acquiredDate >= '2026-04-01' ? 400_000 : 300_000;
}

/** 定率法を選べる耐用年数か */
export function hasDecliningRate(usefulLife: number): boolean {
  return usefulLife in DECLINING_TABLE;
}

/**
 * 中古資産の耐用年数(簡便法)。
 * 法定耐用年数の全部を経過していれば 法定耐用年数×20%、一部なら (法定耐用年数−経過年数)+経過年数×20%。
 * 月数で計算して1年未満は切り捨て、2年未満なら2年。
 */
export function usedAssetLife(legalLife: number, elapsedMonths: number): number {
  const legal = legalLife * 12;
  // ×20% の端数が出ないよう5倍して計算する
  const fiveTimesMonths = elapsedMonths >= legal ? legal : legal * 5 - elapsedMonths * 4;
  return Math.max(2, Math.floor(fiveTimesMonths / 60));
}

export interface Depreciation {
  /** 本年分の償却費(家事分を含む) */
  amount: number;
  /** 期末の未償却残高(除却・売却した年以後は0) */
  bookValue: number;
  /** 本年に除却・売却した場合の、その時点の未償却残高 */
  disposedValue: number;
}

/**
 * 指定した年分の償却費(家事分を含む)と期末の未償却残高。
 * - 初年度は事業に使い始めた月(=購入日の月)から12月までの月割り
 * - 定額法・定率法は最後に1円(備忘価額)を残す
 * - 定額法の償却率は 1/耐用年数 を小数点以下3位に切り上げ(平成19年4月1日以後取得)
 * - 定率法は調整前償却額が償却保証額(取得価額×保証率)を下回った年から、改定取得価額×改定償却率の均等償却に切り替える
 * - 除却・売却した年は、その月までの月割りで償却し、残りを disposedValue とする。
 *   一括償却資産は除却しても3年で償却を続ける
 */
export function depreciationFor(cost: number, date: string, asset: Asset, year: number): Depreciation {
  const startYear = Number(date.slice(0, 4));
  if (year < startYear) return { amount: 0, bookValue: cost, disposedValue: 0 };
  const k = year - startYear;
  if (asset.method === 'small') return { amount: k === 0 ? cost : 0, bookValue: 0, disposedValue: 0 };
  if (asset.method === 'lump') {
    const third = Math.floor(cost / 3);
    if (k >= 2) return { amount: k === 2 ? cost - third * 2 : 0, bookValue: 0, disposedValue: 0 };
    return { amount: third, bookValue: cost - third * (k + 1), disposedValue: 0 };
  }
  const disposalYear = asset.disposal ? Number(asset.disposal.date.slice(0, 4)) : Infinity;
  if (year > disposalYear) return { amount: 0, bookValue: 0, disposedValue: 0 };
  const startMonth = Number(date.slice(5, 7));
  const disposalMonth = asset.disposal ? Number(asset.disposal.date.slice(5, 7)) : 12;
  const declining = asset.method === 'declining' ? DECLINING_TABLE[asset.usefulLife] : undefined;
  const straightRate = Math.ceil(1000 / asset.usefulLife);
  let book = cost;
  let amount = 0;
  let revisedBase = 0; // 定率法で均等償却に切り替えた年の期首未償却残高(改定取得価額)
  for (let y = startYear; y <= year; y++) {
    const from = y === startYear ? startMonth : 1;
    const to = y === disposalYear ? disposalMonth : 12;
    const months = Math.max(0, to - from + 1);
    let full: number; // 12か月分の償却費 × 月数(切り上げは最後に行う)
    if (!declining) {
      full = cost * straightRate * months;
    } else {
      const [rate, revisedRate, guarantee] = declining;
      // 調整前償却額(期首未償却残高×償却率) < 償却保証額(取得価額×保証率) になったら切り替える
      if (revisedBase === 0 && guarantee > 0 && book * rate * 100 < cost * guarantee) revisedBase = book;
      full = revisedBase > 0 ? revisedBase * revisedRate * months : book * rate * months;
    }
    amount = Math.max(0, Math.min(Math.ceil(full / 12_000), book - 1));
    book -= amount;
  }
  if (year === disposalYear) return { amount, bookValue: 0, disposedValue: book };
  return { amount, bookValue: book, disposedValue: 0 };
}
