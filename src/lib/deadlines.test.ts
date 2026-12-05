import { describe, expect, it } from 'vitest';
import {
  adjustToWeekday,
  dateWithWeekday,
  daysUntil,
  defaultTaxYear,
  filingSchedule,
  filingSeasonYear,
} from './deadlines';

describe('確定申告の期限', () => {
  it('土曜・日曜は翌月曜日にずらす', () => {
    expect(adjustToWeekday('2025-03-15')).toBe('2025-03-17'); // 土曜
    expect(adjustToWeekday('2025-02-16')).toBe('2025-02-17'); // 日曜
    expect(adjustToWeekday('2027-03-15')).toBe('2027-03-15'); // 月曜
  });

  it('2026年分(令和8年分): 申告期間・所得税と消費税の期限・振替日', () => {
    expect(filingSchedule(2026)).toEqual({
      year: 2026,
      periodStart: '2027-02-16',
      incomeTaxDue: '2027-03-15',
      consumptionTaxDue: '2027-03-31',
      directDebit: { incomeTax: '2027-04-23', consumptionTax: '2027-04-30' },
    });
  });

  it('振替日が未発表の年分は null。消費税の期限が土曜なら翌月曜日', () => {
    const s = filingSchedule(2028);
    expect(s.incomeTaxDue).toBe('2029-03-15');
    expect(s.consumptionTaxDue).toBe('2029-04-02');
    expect(s.directDebit).toBeNull();
  });

  it('曜日つきの日付と、期限までの日数(当日は0)', () => {
    expect(dateWithWeekday('2027-03-15')).toBe('2027年3月15日(月)');
    expect(daysUntil('2027-03-15', new Date(2027, 2, 14, 23, 30))).toBe(1);
    expect(daysUntil('2027-03-15', new Date(2027, 2, 15, 9, 0))).toBe(0);
    expect(daysUntil('2027-03-15', new Date(2026, 11, 5))).toBe(100);
  });
});

describe('表示する年分', () => {
  it('1〜3月は申告する前年分、4月以後はその年', () => {
    expect(filingSeasonYear(new Date(2027, 0, 5))).toBe(2026);
    expect(filingSeasonYear(new Date(2027, 2, 31))).toBe(2026);
    expect(filingSeasonYear(new Date(2027, 3, 1))).toBeNull();
    expect(defaultTaxYear(new Date(2027, 1, 10))).toBe(2026);
    expect(defaultTaxYear(new Date(2026, 11, 5))).toBe(2026);
  });
});
