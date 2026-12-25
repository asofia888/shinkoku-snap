import { Transaction } from '../types';

/**
 * 売上の計上時期(発生主義)の確認。
 * 売上は入金日ではなく、納品・サービスの提供を終えた日の年分に計上する。
 * 取引の date は発生日、paidDate は入金日。銀行明細から取り込んだ直後は、どちらも入金日になっている。
 */

/** 発生日が入金日のままになっている1〜2月の入金。前年の売上の可能性がある */
export function maybePriorYearSale(t: Transaction): boolean {
  return t.type === 'income' && t.status !== 'private' && t.paidDate === t.date && /^\d{4}-0[12]-/.test(t.date);
}

/** 指定した年の1〜2月の入金のうち、前年の売上の可能性があるもの */
export function maybePriorYearSales(transactions: Transaction[], year: number): Transaction[] {
  return transactions.filter((t) => t.date.startsWith(`${year}-`) && maybePriorYearSale(t));
}

/** 指定した年分の売上のうち、入金日が翌年以後のもの(年末の売掛金)の合計 */
export function yearEndReceivables(transactions: Transaction[], year: number): number {
  return transactions
    .filter(
      (t) =>
        t.type === 'income' &&
        t.status === 'business' &&
        t.date.startsWith(`${year}-`) &&
        t.paidDate !== undefined &&
        t.paidDate > `${year}-12-31`,
    )
    .reduce((sum, t) => sum + t.amount, 0);
}
