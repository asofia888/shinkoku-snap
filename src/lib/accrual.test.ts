import { describe, expect, it } from 'vitest';
import { tx } from '../test/factory';
import { maybePriorYearSales, yearEndReceivables } from './accrual';

const income = (date: string, paidDate?: string, amount = 100_000) => tx({ type: 'income', date, paidDate, amount });

describe('売上の計上時期', () => {
  it('発生日が入金日のままの1〜2月の入金だけを挙げる', () => {
    const jan = income('2027-01-29', '2027-01-29');
    const txs = [
      jan,
      income('2027-03-01', '2027-03-01'), // 3月以後
      income('2027-01-10', '2027-02-28'), // 発生日を確認済み
      income('2027-01-10'), // 手入力(入金日なし)
      { ...income('2027-01-29', '2027-01-29'), status: 'private' as const },
    ];
    expect(maybePriorYearSales(txs, 2027)).toEqual([jan]);
    expect(maybePriorYearSales(txs, 2026)).toEqual([]);
  });

  it('入金日が翌年以後の売上を年末の売掛金として集計する', () => {
    const txs = [
      income('2026-12-20', '2027-01-29', 110_000),
      income('2026-12-20', '2026-12-31', 50_000),
      income('2025-12-20', '2026-01-31', 70_000),
    ];
    expect(yearEndReceivables(txs, 2026)).toBe(110_000);
    expect(yearEndReceivables(txs, 2025)).toBe(70_000);
  });
});
