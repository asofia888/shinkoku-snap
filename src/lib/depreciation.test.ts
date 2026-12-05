import { describe, expect, it } from 'vitest';
import { Asset } from '../types';
import { depreciationFor, smallAssetLimit, usedAssetLife } from './depreciation';

/** 取得した年から n 年分の償却費 */
function schedule(cost: number, date: string, asset: Asset, years: number): number[] {
  const start = Number(date.slice(0, 4));
  return Array.from({ length: years }, (_, k) => depreciationFor(cost, date, asset, start + k).amount);
}

describe('depreciationFor', () => {
  it('取得前の年分は0', () => {
    expect(depreciationFor(1_000_000, '2026-01-01', { method: 'straight', usefulLife: 10 }, 2025)).toEqual({
      amount: 0,
      bookValue: 1_000_000,
      disposedValue: 0,
    });
  });

  it('定額法: 最終年は備忘価額1円を残す', () => {
    const s = schedule(1_000_000, '2026-01-10', { method: 'straight', usefulLife: 10 }, 11);
    expect(s).toEqual([...Array(9).fill(100_000), 99_999, 0]);
    expect(depreciationFor(1_000_000, '2026-01-10', { method: 'straight', usefulLife: 10 }, 2040).bookValue).toBe(1);
  });

  it('定額法: 初年度は事業に使い始めた月から月割り', () => {
    expect(schedule(1_000_000, '2026-07-01', { method: 'straight', usefulLife: 10 }, 2)).toEqual([50_000, 100_000]);
  });

  it('定率法(200%): 国税庁の計算例(取得価額100万円・耐用年数10年)', () => {
    const s = schedule(1_000_000, '2026-01-01', { method: 'declining', usefulLife: 10 }, 10);
    // 7年目に調整前償却額(52,428円)が償却保証額(65,520円)を下回り、改定償却率で均等償却に切り替わる
    expect(s).toEqual([200_000, 160_000, 128_000, 102_400, 81_920, 65_536, 65_536, 65_536, 65_536, 65_535]);
    expect(depreciationFor(1_000_000, '2026-01-01', { method: 'declining', usefulLife: 10 }, 2035).bookValue).toBe(1);
  });

  it('一括償却資産: 月割りせず3年で均等', () => {
    expect(schedule(150_000, '2026-12-01', { method: 'lump', usefulLife: 4 }, 4)).toEqual([50_000, 50_000, 50_000, 0]);
    expect(schedule(100_000, '2026-01-01', { method: 'lump', usefulLife: 4 }, 3)).toEqual([33_333, 33_333, 33_334]);
  });

  it('少額減価償却資産: 取得した年に全額', () => {
    expect(depreciationFor(250_000, '2026-09-01', { method: 'small', usefulLife: 4 }, 2026)).toEqual({
      amount: 250_000,
      bookValue: 0,
      disposedValue: 0,
    });
    expect(depreciationFor(250_000, '2026-09-01', { method: 'small', usefulLife: 4 }, 2027).amount).toBe(0);
  });

  it('少額減価償却資産の上限: 2026年3月までの取得は30万円未満、4月以後は40万円未満(令和8年度改正)', () => {
    expect(smallAssetLimit('2025-12-31')).toBe(300_000);
    expect(smallAssetLimit('2026-03-31')).toBe(300_000);
    expect(smallAssetLimit('2026-04-01')).toBe(400_000);
    expect(smallAssetLimit('2027-06-15')).toBe(400_000);
    // 35万円のパソコン(2026年5月取得)も取得した年に全額
    expect(depreciationFor(350_000, '2026-05-20', { method: 'small', usefulLife: 4 }, 2026).amount).toBe(350_000);
  });

  it('除却した年はその月までの月割りで償却し、残りを除却する', () => {
    const asset: Asset = { method: 'straight', usefulLife: 10, disposal: { date: '2028-06-30', kind: 'scrap' } };
    expect(schedule(1_000_000, '2026-01-10', asset, 3)).toEqual([100_000, 100_000, 50_000]);
    expect(depreciationFor(1_000_000, '2026-01-10', asset, 2028)).toEqual({
      amount: 50_000,
      bookValue: 0,
      disposedValue: 750_000,
    });
    expect(depreciationFor(1_000_000, '2026-01-10', asset, 2029)).toEqual({ amount: 0, bookValue: 0, disposedValue: 0 });
  });

  it('取得した年に除却した場合も月割り', () => {
    const asset: Asset = { method: 'straight', usefulLife: 10, disposal: { date: '2026-09-15', kind: 'sale' } };
    expect(depreciationFor(1_000_000, '2026-04-01', asset, 2026)).toEqual({
      amount: 50_000,
      bookValue: 0,
      disposedValue: 950_000,
    });
  });

  it('一括償却資産は除却しても3年で償却を続ける', () => {
    const asset: Asset = { method: 'lump', usefulLife: 4, disposal: { date: '2026-12-01', kind: 'scrap' } };
    expect(schedule(150_000, '2026-01-01', asset, 3)).toEqual([50_000, 50_000, 50_000]);
  });
});

describe('usedAssetLife(中古資産の耐用年数・簡便法)', () => {
  it.each([
    [6, 48, 2], // 普通自動車・4年落ち: (6−4)+4×20% = 2.8 → 2年
    [6, 30, 4], // 2年6か月経過: (72−30)+30×20% = 48か月 → 4年
    [6, 72, 2], // 全部経過: 6×20% = 1.2 → 最低2年
    [10, 36, 7],
    [15, 200, 3],
  ])('法定耐用年数%i年・経過%iか月 → %i年', (legal, elapsed, life) => {
    expect(usedAssetLife(legal, elapsed)).toBe(life);
  });
});
