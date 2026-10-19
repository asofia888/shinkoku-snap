/**
 * 報酬・料金の源泉徴収税額(所得税及び復興特別所得税)。
 * 1回の支払金額が100万円以下は10.21%、100万円を超える部分は20.42%(1円未満切捨て)。
 */
export function withholdingTaxOf(base: number): number {
  if (base <= 0) return 0;
  if (base <= 1_000_000) return Math.floor((base * 1021) / 10_000);
  return 102_100 + Math.floor(((base - 1_000_000) * 2042) / 10_000);
}

export interface Withheld {
  /** 額面(源泉徴収される前の請求額。消費税を別に請求していればそれも含む) */
  gross: number;
  /** 源泉徴収税額 */
  withholding: number;
}

/** taxExcluded: 報酬と消費税(10%)を分けて請求し、税抜きの報酬に対して源泉徴収された場合 */
function fromBase(base: number, taxExcluded: boolean): Withheld {
  return { gross: taxExcluded ? base + base / 10 : base, withholding: withholdingTaxOf(base) };
}

/**
 * 入金額が「きりのよい額面(千円単位)から源泉徴収された金額」と一致すれば、その額面と源泉徴収税額を返す。
 * 例: 入金 89,790円 → 額面 100,000円・源泉徴収 10,210円 / 入金 99,790円 → 額面 110,000円(税抜10万円+消費税)・源泉徴収 10,210円
 */
export function roundGrossFromNet(net: number): Withheld | null {
  if (!Number.isInteger(net) || net < 1_000) return null;
  for (const taxExcluded of [false, true]) {
    const r = taxExcluded ? 1.1 : 1;
    const est = net <= r * 1_000_000 - 102_100 ? net / (r - 0.1021) : (net - 102_100) / (r - 0.2042);
    const b = Math.round(est / 1_000) * 1_000;
    for (const base of [b - 1_000, b, b + 1_000]) {
      if (base <= 0) continue;
      const w = fromBase(base, taxExcluded);
      if (w.gross - w.withholding === net) return w;
    }
  }
  return null;
}

/** 源泉徴収後の入金額から額面を逆算する。きりのよい額面が見つからなければ、入金額と一致する最小の額面 */
export function grossFromNet(net: number): Withheld {
  const round = roundGrossFromNet(net);
  if (round) return round;
  const est = net <= 897_900 ? net / 0.8979 : (net - 102_100) / 0.7958;
  for (let g = Math.max(1, Math.floor(est) - 3); g <= Math.ceil(est) + 3; g++) {
    if (g - withholdingTaxOf(g) === net) return fromBase(g, false);
  }
  return fromBase(Math.round(est), false);
}
