import { describe, expect, it } from 'vitest';
import { settings, tx } from '../test/factory';
import { computeTax } from './tax';

const sales = (amount: number) => tx({ date: '2026-05-01', amount, type: 'income', category: 'sales' });

describe('住民税の概算', () => {
  it('基礎控除43万円・調整控除(合計課税所得200万円超は最低2,500円)', () => {
    const r = computeTax([sales(4_000_000)], settings({ socialInsurance: 500_000 }), 2026).resident;
    expect(r.taxable).toBe(3_070_000);
    expect(r.incomeLevy).toBe(307_000);
    expect(r.adjustment).toBe(2_500);
    expect(r.total).toBe(309_500);
  });

  it('配偶者控除・扶養控除は住民税の額(33万円)で、差額は調整控除に反映', () => {
    const r = computeTax(
      [sales(4_000_000)],
      settings({ socialInsurance: 500_000, spouse: true, dependents: 1 }),
      2026,
    ).resident;
    // 50万+33万+33万+43万 = 159万円
    expect(r.taxable).toBe(2_410_000);
    expect(r.adjustment).toBe(2_500);
    expect(r.total).toBe(243_500);
  });

  it('合計課税所得200万円以下の調整控除は 人的控除の差と課税所得の少ない方×5%', () => {
    const r = computeTax([sales(460_000)], settings(), 2026).resident;
    expect(r.taxable).toBe(30_000);
    expect(r.adjustment).toBe(1_500);
    expect(r.total).toBe(6_500);
  });

  it('生命保険料控除は最大7万円、地震保険料控除は支払額の半分で最大2.5万円', () => {
    const r = computeTax(
      [sales(4_000_000)],
      settings({ socialInsurance: 500_000, lifeInsurance: 120_000, earthquakeInsurance: 60_000 }),
      2026,
    ).resident;
    expect(r.taxable).toBe(2_975_000);
    expect(r.total).toBe(300_000);
  });

  it('ふるさと納税は基本分+特例分の税額控除(自己負担2,000円)', () => {
    const without = computeTax([sales(4_000_000)], settings({ socialInsurance: 500_000 }), 2026);
    const withDonation = computeTax([sales(4_000_000)], settings({ socialInsurance: 500_000, donation: 50_000 }), 2026);
    // 基本分 (5万−2千)×10% = 4,800 + 特例分 4.8万×(90%−10%×1.021) = 38,299
    expect(withDonation.resident.donationCredit).toBe(43_099);
    expect(withDonation.residentTax).toBe(266_400);
    // 所得税と住民税の軽減額の合計は、寄附額−2,000円とほぼ同じ
    const saved = without.totalTax + without.residentTax - (withDonation.totalTax + withDonation.residentTax);
    expect(Math.abs(saved - 48_000)).toBeLessThan(100);
  });

  it('非課税限度額: 単身は合計所得45万円以下なら均等割も非課税', () => {
    expect(computeTax([sales(450_000)], settings(), 2026).residentTax).toBe(0);
  });

  it('非課税限度額: 扶養1人なら所得割は112万円以下、均等割は101万円以下で非課税', () => {
    const r = computeTax([sales(1_100_000)], settings({ dependents: 1 }), 2026).resident;
    expect(r.incomeLevy).toBe(0);
    expect(r.perCapita).toBe(5_000);
  });

  it('非課税限度額の人数に、16歳未満の扶養親族を含める', () => {
    const r = computeTax([sales(1_100_000)], settings({ dependentsUnder16: 1 }), 2026).resident;
    expect(r.incomeLevy).toBe(0);
    expect(r.perCapita).toBe(5_000);
  });

  it('株式等で源泉徴収された住民税を差し引き、引ききれない分は還付になる', () => {
    const stock = { socialInsurance: 500_000, stockGains: 1_000_000 };
    const before = computeTax([sales(4_000_000)], settings(stock), 2026);
    const after = computeTax([sales(4_000_000)], settings({ ...stock, stockResidentWithheld: 50_000 }), 2026);
    // 所得割 307,000+50,000−調整控除2,500、均等割5,000
    expect(before.residentTax).toBe(359_500);
    expect(after.residentTax).toBe(309_500);
    // 所得税には影響しない
    expect(after.finalTax).toBe(before.finalTax);

    // 株式の利益100万円だけ: (100万−43万)×5%=28,500円+均等割5,000円−源泉徴収50,000円
    const only = computeTax([], settings({ stockGains: 1_000_000, stockResidentWithheld: 50_000 }), 2026);
    expect(only.resident.incomeLevy).toBe(28_500);
    expect(only.residentTax).toBe(-16_500);
  });

  it('調整控除の計算に、申告分離課税の株式等の所得を含めない', () => {
    // 課税総所得金額 3万円: 人的控除の差5万円との少ない方×5%
    const withStock = computeTax([sales(460_000)], settings({ stockGains: 3_000_000 }), 2026).resident;
    expect(withStock.taxable).toBe(30_000);
    expect(withStock.adjustment).toBe(1_500);
    expect(computeTax([], settings({ stockGains: 3_000_000 }), 2026).resident.adjustment).toBe(0);
  });
});
