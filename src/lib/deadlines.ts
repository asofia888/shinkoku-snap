/**
 * 確定申告の期限・振替納税の日。
 * - 所得税: 申告期間は翌年2月16日〜3月15日。納付期限も3月15日
 * - 消費税(個人事業者): 申告・納付期限は翌年3月31日
 * - 期限が土曜・日曜に当たるときは翌月曜日(国税通則法10条2項。2月16日・3月15日・3月31日は祝日にならない)
 * - 振替納税の引き落とし日は国税庁が毎年発表する
 */

/** 振替納税の振替日(国税庁「納付税額(納期限)及び振替日」)。年分ごと */
const DIRECT_DEBIT: Record<number, { incomeTax: string; consumptionTax: string }> = {
  // 令和8年分
  2026: { incomeTax: '2027-04-23', consumptionTax: '2027-04-30' },
};

function parse(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function toIso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** 土曜・日曜なら翌月曜日にずらす */
export function adjustToWeekday(iso: string): string {
  const d = parse(iso);
  const day = d.getDay();
  if (day === 6) d.setDate(d.getDate() + 2);
  else if (day === 0) d.setDate(d.getDate() + 1);
  return toIso(d);
}

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];

/** 2027年3月15日(月) */
export function dateWithWeekday(iso: string): string {
  const d = parse(iso);
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日(${WEEKDAYS[d.getDay()]})`;
}

/** now の日付から iso の日付までの日数(当日は0) */
export function daysUntil(iso: string, now: Date = new Date()): number {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((parse(iso).getTime() - today.getTime()) / 86_400_000);
}

export interface FilingSchedule {
  year: number;
  /** 所得税の申告期間の初日(還付申告は1月1日から出せる) */
  periodStart: string;
  /** 所得税の申告・納付期限 */
  incomeTaxDue: string;
  /** 消費税の申告・納付期限 */
  consumptionTaxDue: string;
  /** 振替納税の振替日。まだ発表されていない年分は null */
  directDebit: { incomeTax: string; consumptionTax: string } | null;
}

export function filingSchedule(year: number): FilingSchedule {
  const next = year + 1;
  return {
    year,
    periodStart: adjustToWeekday(`${next}-02-16`),
    incomeTaxDue: adjustToWeekday(`${next}-03-15`),
    consumptionTaxDue: adjustToWeekday(`${next}-03-31`),
    directDebit: DIRECT_DEBIT[year] ?? null,
  };
}

/**
 * 確定申告の時期(1〜3月)なら、申告する年分(前年)。それ以外は null。
 * 初めて使うときの表示年分や、年分の切り替えの案内に使う
 */
export function filingSeasonYear(now: Date = new Date()): number | null {
  return now.getMonth() < 3 ? now.getFullYear() - 1 : null;
}

/** 初めて使うときに表示する年分。1〜3月は申告する前年分、4月以後はその年 */
export function defaultTaxYear(now: Date = new Date()): number {
  return filingSeasonYear(now) ?? now.getFullYear();
}
