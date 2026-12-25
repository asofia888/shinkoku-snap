import { describe, expect, it } from 'vitest';
import { settings, tx } from '../test/factory';
import {
  basicDeduction,
  blueDeductionLimit,
  computeTax,
  incomeTaxOf,
  salaryIncomeAmount,
  specificRelativeDeduction,
  spouseDeduction,
  surtaxNames,
} from './tax';

describe('incomeTaxOf(速算表)', () => {
  it.each([
    [0, 0],
    [1_000_000, 50_000],
    [1_949_000, 97_450],
    [3_000_000, 202_500],
    [7_000_000, 974_000], // 国税庁の計算例
    [10_000_000, 1_764_000],
    [50_000_000, 17_704_000],
  ])('課税所得 %i 円 → %i 円', (taxable, tax) => {
    expect(incomeTaxOf(taxable)).toBe(tax);
  });
});

describe('basicDeduction(基礎控除)', () => {
  it.each([
    [2024, 24_000_000, 480_000],
    [2024, 24_000_001, 320_000],
    [2024, 25_000_001, 0],
    [2025, 1_320_000, 950_000],
    [2025, 1_320_001, 880_000],
    [2025, 4_890_000, 680_000],
    [2025, 6_550_000, 630_000],
    [2025, 6_550_001, 580_000],
    [2026, 4_890_000, 1_040_000],
    [2026, 4_890_001, 670_000],
    [2026, 6_550_001, 620_000],
    [2027, 1_000_000, 1_040_000],
  ])('%i年分・合計所得 %i 円 → %i 円', (year, income, amount) => {
    expect(basicDeduction(year, income)).toBe(amount);
  });
});

describe('salaryIncomeAmount(給与所得)', () => {
  it.each([
    [2024, 1_000_000, 450_000],
    [2024, 1_700_000, 1_120_000],
    [2024, 5_000_000, 3_560_000],
    [2024, 7_000_000, 5_200_000],
    [2024, 10_000_000, 8_050_000],
    [2025, 1_600_000, 950_000],
    [2025, 1_900_000, 1_250_000],
    [2026, 2_624_000, 1_756_800], // 小数の誤差で1円少なくならない
    [2026, 500_000, 0],
    [2026, 2_000_000, 1_260_000],
    [2026, 2_190_000, 1_450_000],
    [2026, 2_200_000, 1_460_000],
  ])('%i年分・給与収入 %i 円 → %i 円', (year, revenue, income) => {
    expect(salaryIncomeAmount(year, revenue)).toBe(income);
  });
});

describe('blueDeductionLimit(青色申告特別控除の上限)', () => {
  it('令和8年分まで', () => {
    expect(blueDeductionLimit('blue75', 2026, 0)).toBe(650_000);
    expect(blueDeductionLimit('blue65', 2026, 0)).toBe(650_000);
    expect(blueDeductionLimit('blue55', 2026, 0)).toBe(550_000);
    expect(blueDeductionLimit('blue10', 2026, 20_000_000)).toBe(100_000);
    expect(blueDeductionLimit('white', 2026, 0)).toBe(0);
  });
  it('令和9年分から', () => {
    expect(blueDeductionLimit('blue75', 2027, 0)).toBe(750_000);
    expect(blueDeductionLimit('blue65', 2027, 0)).toBe(650_000);
    expect(blueDeductionLimit('blue55', 2027, 0)).toBe(100_000);
    expect(blueDeductionLimit('blue10', 2027, 10_000_000)).toBe(100_000);
    expect(blueDeductionLimit('blue10', 2027, 10_000_001)).toBe(0);
  });
  it('2年前の収入は設定の入力を優先し、なければ取引から集計する', () => {
    const old = [tx({ date: '2025-05-01', amount: 11_000_000, type: 'income' })];
    expect(computeTax(old, settings({ filingType: 'blue10' }), 2027).blueLimit).toBe(0);
    expect(computeTax(old, settings({ filingType: 'blue10', baseYearRevenue: 9_000_000 }), 2027).blueLimit).toBe(100_000);
    expect(computeTax([], settings({ filingType: 'blue10', baseYearRevenue: 11_000_000 }), 2027).blueLimit).toBe(0);
  });
});

describe('spouseDeduction(配偶者控除・配偶者特別控除)', () => {
  it('配偶者の所得が扶養の上限以下なら配偶者控除', () => {
    expect(spouseDeduction(2026, 5_000_000, 620_000, false)).toEqual({ label: '配偶者控除', amount: 380_000 });
    expect(spouseDeduction(2026, 5_000_000, 620_000, true)).toEqual({ label: '配偶者控除', amount: 480_000 });
    expect(spouseDeduction(2026, 9_200_000, 0, false)).toEqual({ label: '配偶者控除', amount: 260_000 });
  });
  it('上限を超えると配偶者特別控除(逓減)', () => {
    expect(spouseDeduction(2026, 5_000_000, 620_001, false)).toEqual({ label: '配偶者特別控除', amount: 380_000 });
    expect(spouseDeduction(2026, 5_000_000, 1_000_000, false)).toEqual({ label: '配偶者特別控除', amount: 360_000 });
    expect(spouseDeduction(2024, 5_000_000, 500_000, false)).toEqual({ label: '配偶者特別控除', amount: 380_000 });
  });
  it('対象外', () => {
    expect(spouseDeduction(2026, 5_000_000, 1_330_001, false)).toBeNull();
    expect(spouseDeduction(2026, 10_000_001, 0, false)).toBeNull();
  });
});

describe('specificRelativeDeduction(特定親族特別控除)', () => {
  it.each([
    [2024, 1_000_000, 0],
    [2025, 600_000, 630_000],
    [2026, 600_000, 0], // 62万円以下は特定扶養親族
    [2026, 1_000_000, 410_000],
    [2026, 1_230_001, 0],
  ])('%i年分・親族の所得 %i 円 → %i 円', (year, income, amount) => {
    expect(specificRelativeDeduction(year, income)).toBe(amount);
  });
});

describe('computeTax', () => {
  const sales = (amount: number, date = '2026-05-01') => tx({ date, amount, type: 'income', category: 'sales' });
  const cost = (amount: number, extra: Partial<Parameters<typeof tx>[0]> = {}) =>
    tx({ date: '2026-05-01', amount, ...extra });

  it('白色申告の基本ケース(所得税・住民税・事業税)', () => {
    const r = computeTax([sales(5_000_000), cost(1_000_000)], settings({ socialInsurance: 500_000 }), 2026);
    expect(r.profit).toBe(4_000_000);
    expect(r.deductionTotal).toBe(1_540_000);
    expect(r.taxableIncome).toBe(2_460_000);
    expect(r.incomeTax).toBe(148_500);
    expect(r.reconstructionTax).toBe(3_118);
    expect(r.totalTax).toBe(151_618);
    expect(r.finalTax).toBe(151_600);
    // 住民税: 所得割 (400万−50万−43万)×10% = 307,000 − 調整控除 2,500 + 均等割 5,000
    expect(r.residentTax).toBe(309_500);
    expect(r.businessTax).toBe(55_000);
  });

  it('青色申告特別控除65万円', () => {
    const r = computeTax(
      [sales(5_000_000), cost(1_000_000)],
      settings({ filingType: 'blue65', socialInsurance: 500_000 }),
      2026,
    );
    expect(r.blueDeduction).toBe(650_000);
    expect(r.businessIncome).toBe(3_350_000);
    expect(r.taxableIncome).toBe(1_810_000);
    expect(r.totalTax).toBe(92_400);
    // 事業税は青色申告特別控除前の所得で計算する
    expect(r.businessTax).toBe(55_000);
  });

  it('青色申告特別控除は不動産所得から先に差し引く', () => {
    const r = computeTax(
      [sales(1_000_000)],
      settings({ filingType: 'blue65', realEstateRevenue: 2_000_000, realEstateExpenses: 1_800_000 }),
      2026,
    );
    expect(r.realEstateBlue).toBe(200_000);
    expect(r.blueDeduction).toBe(450_000);
    expect(r.realEstateIncome).toBe(0);
    expect(r.businessIncome).toBe(550_000);
  });

  it('家事按分・未仕分け・対象外', () => {
    const r = computeTax(
      [
        sales(1_000_000),
        cost(100_000, { businessRatio: 50 }),
        cost(30_000, { status: 'pending' }),
        cost(40_000, { status: 'private' }),
        cost(50_000, { date: '2025-12-31' }),
      ],
      settings(),
      2026,
    );
    expect(r.expenseTotal).toBe(50_000);
  });

  it('減価償却資産は購入額ではなく償却費を計上し、翌年以降も計上する', () => {
    const pc = cost(200_000, { date: '2026-07-01', category: 'supplies', asset: { method: 'straight', usefulLife: 4 } });
    const r2026 = computeTax([sales(1_000_000), pc], settings(), 2026);
    expect(r2026.expenseTotal).toBe(25_000);
    expect(r2026.assets[0]).toMatchObject({ depreciation: 25_000, bookValue: 175_000 });
    const r2027 = computeTax([pc], settings(), 2027);
    expect(r2027.expenseTotal).toBe(50_000);
  });

  it('売上原価(期首棚卸+仕入−期末棚卸)', () => {
    const empty = { cash: 0, deposits: 0, receivables: 0, inventory: 0, otherAssets: 0, payables: 0, accrued: 0, loans: 0, otherLiabilities: 0 };
    const r = computeTax(
      [sales(2_000_000), cost(1_000_000, { category: 'purchases' })],
      settings({
        balances: { '2026': { opening: { ...empty, inventory: 100_000 }, closing: { ...empty, inventory: 300_000 } } },
      }),
      2026,
    );
    expect(r.cogs).toEqual({ opening: 100_000, purchases: 1_000_000, closing: 300_000, total: 800_000 });
    expect(r.expenseTotal).toBe(800_000);
  });

  it('事業の赤字は給与所得と損益通算する', () => {
    const r = computeTax([sales(500_000), cost(1_500_000)], settings({ salaryRevenue: 5_000_000 }), 2026);
    expect(r.salaryIncome).toBe(3_560_000);
    expect(r.generalIncome).toBe(2_560_000);
  });

  it('雑所得の赤字・株式の損失は0として扱う', () => {
    const r = computeTax(
      [sales(1_000_000)],
      settings({ miscExpenses: 100_000, stockGains: -500_000, stockDividends: 300_000 }),
      2026,
    );
    expect(r.miscIncome).toBe(0);
    expect(r.stockIncome).toBe(0);
    expect(r.totalIncome).toBe(1_000_000);
  });

  it('税額が0なら源泉徴収税額は全額還付(100円未満を切り捨てない)', () => {
    const r = computeTax([sales(1_000_000)], settings({ withholding: 102_100 }), 2026);
    expect(r.totalTax).toBe(0);
    expect(r.finalTax).toBe(-102_100);
  });

  it('取引ごとの源泉徴収税額を集計し、設定の源泉徴収税額と合算する', () => {
    const r = computeTax(
      [
        tx({ date: '2026-05-01', amount: 1_000_000, type: 'income', withholding: 102_100 }),
        tx({ date: '2025-05-01', amount: 1_000_000, type: 'income', withholding: 102_100 }),
        tx({ date: '2026-06-01', amount: 100_000, type: 'income', withholding: 10_210, status: 'pending' }),
      ],
      settings({ withholding: 5_000, salaryWithholding: 1_000 }),
      2026,
    );
    expect(r.revenue).toBe(1_000_000);
    expect(r.withholdingFromTxs).toBe(102_100);
    expect(r.withholding).toBe(108_100);
  });

  it('予定納税額を差し引いて第3期分の税額を求める', () => {
    const base = [sales(5_000_000), cost(1_000_000)];
    // 所得税等 151,618円 → 申告納税額 151,600円 → 予定納税 100,000円 → 第3期分 51,600円
    const pay = computeTax(base, settings({ socialInsurance: 500_000, prepaidTax: 100_000 }), 2026);
    expect(pay.declaredTax).toBe(151_600);
    expect(pay.finalTax).toBe(51_600);
    // 予定納税が申告納税額より多ければ還付
    const refund = computeTax(base, settings({ socialInsurance: 500_000, prepaidTax: 200_000 }), 2026);
    expect(refund.finalTax).toBe(-48_400);
    // 源泉徴収で申告納税額がマイナスなら、予定納税額も合わせて還付
    const both = computeTax(base, settings({ socialInsurance: 500_000, withholding: 160_000, prepaidTax: 50_000 }), 2026);
    expect(both.declaredTax).toBe(-8_382);
    expect(both.finalTax).toBe(-58_382);
  });

  it('医療費控除・寄附金控除', () => {
    const r = computeTax([sales(3_000_000)], settings({ medical: 150_000, donation: 50_000 }), 2026);
    expect(r.deductionItems).toContainEqual({ label: '医療費控除', amount: 50_000 });
    expect(r.deductionItems).toContainEqual({ label: '寄附金控除', amount: 48_000 });
  });

  it('地震保険料控除(所得税は最大5万円)', () => {
    const r = computeTax([sales(4_000_000)], settings({ earthquakeInsurance: 60_000 }), 2026);
    expect(r.deductionItems).toContainEqual({ label: '地震保険料控除', amount: 50_000 });
  });

  it('住宅ローン控除は算出税額から差し引き、残りは住民税から', () => {
    const r = computeTax([sales(5_000_000), cost(1_000_000)], settings({ socialInsurance: 500_000, housingLoanCredit: 200_000 }), 2026);
    expect(r.computedTax).toBe(148_500);
    expect(r.housingLoanCredit).toBe(148_500);
    expect(r.incomeTax).toBe(0);
    expect(r.totalTax).toBe(0);
    // 住民税: 304,500 − 住宅ローン控除の残り 51,500 + 5,000
    expect(r.resident.housingLoanCredit).toBe(51_500);
    expect(r.residentTax).toBe(258_000);
  });

  it('個人事業税は業種の税率で計算し、法定業種に当たらなければ0', () => {
    const base = [sales(5_000_000), cost(1_000_000)];
    expect(computeTax(base, settings({ businessTaxRate: 3 }), 2026).businessTax).toBe(33_000);
    expect(computeTax(base, settings({ businessTaxRate: 0 }), 2026).businessTax).toBe(0);
  });

  describe('事業専従者', () => {
    const familySalary = cost(1_000_000, { category: 'family_salary' });

    it('白色申告は専従者給与を経費にせず、事業専従者控除を差し引く', () => {
      const r = computeTax(
        [sales(5_000_000), familySalary],
        settings({ familySpouseWorker: true, familyWorkers: 1, spouse: true }),
        2026,
      );
      expect(r.familySalaryExcluded).toBe(1_000_000);
      expect(r.profit).toBe(5_000_000);
      // 1人あたり 500万÷3 = 1,666,666円 との少ない方: 配偶者86万円+その他50万円
      expect(r.familyDeduction).toBe(1_360_000);
      expect(r.businessIncome).toBe(3_640_000);
      // 専従者の配偶者は配偶者控除の対象外
      expect(r.deductionItems.find((d) => d.label === '配偶者控除')).toBeUndefined();
      // 事業税も専従者控除の後: (500万−136万−290万)×5%
      expect(r.businessTax).toBe(37_000);
    });

    it('白色申告で所得が少なければ 所得÷(人数+1) が上限', () => {
      const r = computeTax([sales(600_000)], settings({ familySpouseWorker: true }), 2026);
      expect(r.familyDeduction).toBe(300_000);
    });

    it('青色申告は専従者給与を経費にする', () => {
      const r = computeTax([sales(5_000_000), familySalary], settings({ filingType: 'blue65', familySpouseWorker: true }), 2026);
      expect(r.expenseTotal).toBe(1_000_000);
      expect(r.familyDeduction).toBe(0);
    });
  });

  describe('損失の繰越控除', () => {
    it('青色申告の純損失は翌年に繰り越せる(白色は不可)', () => {
      const loss = [sales(1_000_000), cost(3_000_000)];
      expect(computeTax(loss, settings({ filingType: 'blue65' }), 2026).lossToCarry).toBe(2_000_000);
      expect(computeTax(loss, settings(), 2026).lossToCarry).toBe(0);
    });

    it('繰り越した純損失を総所得金額から差し引く(合計所得金額は差し引く前)', () => {
      const r = computeTax([sales(5_000_000)], settings({ carriedLoss: 2_000_000 }), 2026);
      expect(r.totalIncome).toBe(5_000_000);
      expect(r.lossCarryforward).toBe(2_000_000);
      // 基礎控除は合計所得金額500万円で判定(67万円)
      expect(r.deductionItems).toContainEqual({ label: '基礎控除', amount: 670_000 });
      expect(r.taxableIncome).toBe(2_330_000);
      expect(r.lossToCarry).toBe(0);
    });

    it('総所得金額から引ききれない純損失は、株式等の所得からは差し引かずに翌年へ繰り越す', () => {
      const r = computeTax([sales(5_000_000)], settings({ carriedLoss: 7_000_000, stockGains: 1_000_000 }), 2026);
      expect(r.lossCarryforward).toBe(5_000_000);
      expect(r.taxableIncome).toBe(0);
      // 合計所得金額600万円 → 基礎控除67万円は株式等の所得から差し引ける
      expect(r.stockTaxable).toBe(330_000);
      expect(r.lossToCarry).toBe(2_000_000);
    });

    it('株式等の所得だけの年は、純損失を差し引かない(所得税・住民税とも)', () => {
      const without = computeTax([], settings({ stockGains: 5_000_000 }), 2026);
      const r = computeTax([], settings({ stockGains: 5_000_000, carriedLoss: 3_000_000 }), 2026);
      expect(r.lossCarryforward).toBe(0);
      expect(r.stockTax).toBe(649_500); // (500万円−基礎控除67万円)×15%
      expect(r.residentTax).toBe(without.residentTax);
      expect(r.lossToCarry).toBe(3_000_000);
    });

    it('上場株式等の譲渡損失は配当と通算した残りを繰り越し、翌年の株式等の所得から差し引く', () => {
      expect(computeTax([], settings({ stockGains: -500_000, stockDividends: 200_000 }), 2026).stockLossToCarry).toBe(300_000);
      const r = computeTax([], settings({ stockGains: 1_000_000, carriedStockLoss: 300_000 }), 2026);
      expect(r.stockLossCarryforward).toBe(300_000);
      expect(r.totalIncome).toBe(1_000_000);
      expect(r.stockIncome).toBe(1_000_000);
    });
  });

  describe('減価償却資産の除却・売却と少額減価償却資産', () => {
    const asset = (kind: 'scrap' | 'sale') =>
      tx({
        date: '2026-01-10',
        amount: 1_000_000,
        businessRatio: 80,
        asset: { method: 'straight', usefulLife: 10, disposal: { date: '2028-06-30', kind } },
      });

    it('除却は未償却残高(事業分)を固定資産除却損にする', () => {
      const r = computeTax([asset('scrap')], settings(), 2028);
      expect(r.assets[0]).toMatchObject({ businessDepreciation: 40_000, disposedValue: 750_000, disposalLoss: 600_000 });
      expect(r.expenseTotal).toBe(640_000);
      expect(computeTax([asset('scrap')], settings(), 2029).assets).toEqual([]);
    });

    it('売却は譲渡所得になるため経費にしない', () => {
      const r = computeTax([asset('sale')], settings(), 2028);
      expect(r.assets[0]).toMatchObject({ disposedValue: 750_000, disposalLoss: 0 });
      expect(r.expenseTotal).toBe(40_000);
    });

    it('少額減価償却資産の取得価額を年分ごとに合計する', () => {
      const small = (date: string) => tx({ date, amount: 250_000, asset: { method: 'small', usefulLife: 4 } });
      const r = computeTax([small('2026-01-01'), small('2026-02-01'), small('2025-12-01')], settings({ filingType: 'blue65' }), 2026);
      expect(r.smallAssetTotal).toBe(500_000);
    });
  });
});

describe('令和6年分の定額減税', () => {
  const income = (amount: number, year = 2024) => tx({ date: `${year}-05-01`, amount, type: 'income', category: 'sales' });

  it('本人・同一生計配偶者・扶養親族(16歳未満を含む)1人につき3万円を所得税から差し引く', () => {
    const r = computeTax([income(5_000_000)], settings({ spouse: true, dependents: 1, dependentsUnder16: 1 }), 2024);
    // 500万−(配偶者38万+扶養38万+基礎48万)=376万円 → 324,500円
    expect(r.computedTax).toBe(324_500);
    expect(r.fixedCredit).toEqual({ people: 4, limit: 120_000, applied: 120_000 });
    expect(r.incomeTax).toBe(204_500);
    // 復興特別所得税は定額減税の後の額にかかる
    expect(r.reconstructionTax).toBe(4_294);
  });

  it('住宅ローン控除の後に差し引き、引ききれない分は還付しない', () => {
    const r = computeTax([income(2_000_000)], settings({ housingLoanCredit: 60_000, withholding: 10_000 }), 2024);
    expect(r.computedTax).toBe(76_000);
    expect(r.fixedCredit).toEqual({ people: 1, limit: 30_000, applied: 16_000 });
    expect(r.incomeTax).toBe(0);
    expect(r.finalTax).toBe(-10_000); // 源泉徴収された分だけ
  });

  it('事業専従者・所得が48万円を超える配偶者は人数に入らない', () => {
    const people = (patch: Parameters<typeof settings>[0]) =>
      computeTax([income(5_000_000)], settings({ spouse: true, ...patch }), 2024).fixedCredit?.people;
    expect(people({})).toBe(2);
    expect(people({ familySpouseWorker: true })).toBe(1);
    expect(people({ spouseIncome: 480_001 })).toBe(1);
  });

  it('合計所得金額1,805万円超、令和6年分以外は対象外', () => {
    expect(computeTax([income(18_050_000)], settings(), 2024).fixedCredit?.applied).toBe(30_000);
    expect(computeTax([income(18_050_001)], settings(), 2024).fixedCredit).toBeNull();
    expect(computeTax([income(5_000_000, 2025)], settings(), 2025).fixedCredit).toBeNull();
    expect(computeTax([income(5_000_000, 2023)], settings(), 2023).fixedCredit).toBeNull();
  });

  it('令和7年度の住民税: 合計所得1,000万円超で同一生計配偶者がいれば1万円', () => {
    const credit = (amount: number, spouse = true) =>
      computeTax([income(amount)], settings({ spouse }), 2024).resident.fixedCredit;
    expect(credit(12_000_000)).toBe(10_000);
    expect(credit(12_000_000, false)).toBe(0);
    expect(credit(10_000_000)).toBe(0);
    expect(credit(18_050_001)).toBe(0);
  });
});

describe('防衛特別所得税(令和9年分から)', () => {
  it('税の名前は変わるが、合計の税率は2.1%のまま', () => {
    expect(surtaxNames(2026).names).toEqual(['復興特別所得税']);
    expect(surtaxNames(2027).names).toEqual(['防衛特別所得税', '復興特別所得税']);
    const of = (year: number) =>
      computeTax([tx({ date: `${year}-05-01`, amount: 5_000_000, type: 'income', category: 'sales' })], settings(), year);
    expect(of(2027).incomeTax).toBe(of(2026).incomeTax);
    expect(of(2027).totalTax).toBe(of(2026).totalTax);
  });
});
