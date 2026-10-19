import { describe, expect, it } from 'vitest';
import { grossFromNet, roundGrossFromNet, withholdingTaxOf } from './withholding';

describe('withholdingTaxOf', () => {
  it.each([
    [0, 0],
    [10_000, 1_021],
    [55_555, 5_672],
    [1_000_000, 102_100],
    [1_500_000, 204_200], // 102,100 + 50万円×20.42%
  ])('%i 円 → %i 円', (base, tax) => {
    expect(withholdingTaxOf(base)).toBe(tax);
  });
});

describe('roundGrossFromNet', () => {
  it('税込の額面から源泉徴収された入金', () => {
    expect(roundGrossFromNet(89_790)).toEqual({ gross: 100_000, withholding: 10_210 });
    expect(roundGrossFromNet(1_295_800)).toEqual({ gross: 1_500_000, withholding: 204_200 });
  });

  it('税抜きの報酬に対して源泉徴収された入金(消費税10%を別に請求)', () => {
    expect(roundGrossFromNet(99_790)).toEqual({ gross: 110_000, withholding: 10_210 });
  });

  it('源泉徴収と関係のない金額は null', () => {
    expect(roundGrossFromNet(100_000)).toBeNull();
    expect(roundGrossFromNet(12_345)).toBeNull();
    expect(roundGrossFromNet(500)).toBeNull();
  });
});

describe('grossFromNet', () => {
  it('きりのよい額面がなくても、入金額と一致する額面を求める', () => {
    for (const net of [8_979, 12_345, 500_001, 897_900, 897_901, 3_000_000]) {
      const { gross, withholding } = grossFromNet(net);
      expect(gross - withholding).toBe(net);
      expect(withholding).toBe(withholdingTaxOf(gross));
    }
  });
});
