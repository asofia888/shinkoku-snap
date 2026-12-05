import { describe, expect, it } from 'vitest';
import { settings, tx } from '../test/factory';
import { computeTax } from './tax';
import {
  LifePremiums,
  lifeInsuranceDeductions,
  lifeInsuranceIncomeDeduction,
  lifeInsuranceResidentDeduction,
} from './lifeInsurance';

const none: LifePremiums = { newGeneral: 0, oldGeneral: 0, care: 0, newPension: 0, oldPension: 0 };
const p = (patch: Partial<LifePremiums>): LifePremiums => ({ ...none, ...patch });

describe('生命保険料控除(所得税)', () => {
  it('新契約: 2万円以下は全額・4万円以下は1/2+1万円・8万円以下は1/4+2万円・超えると4万円', () => {
    expect(lifeInsuranceIncomeDeduction(p({ newGeneral: 15_000 }))).toBe(15_000);
    expect(lifeInsuranceIncomeDeduction(p({ newGeneral: 30_000 }))).toBe(25_000);
    expect(lifeInsuranceIncomeDeduction(p({ newGeneral: 50_000 }))).toBe(32_500);
    expect(lifeInsuranceIncomeDeduction(p({ newGeneral: 100_000 }))).toBe(40_000);
  });

  it('1円未満の端数は切り上げ', () => {
    expect(lifeInsuranceIncomeDeduction(p({ newGeneral: 30_001 }))).toBe(25_001);
    expect(lifeInsuranceIncomeDeduction(p({ care: 50_001 }))).toBe(32_501);
  });

  it('旧契約: 2.5万円以下は全額・5万円以下は1/2+1.25万円・10万円以下は1/4+2.5万円・超えると5万円', () => {
    expect(lifeInsuranceIncomeDeduction(p({ oldGeneral: 20_000 }))).toBe(20_000);
    expect(lifeInsuranceIncomeDeduction(p({ oldGeneral: 30_000 }))).toBe(27_500);
    expect(lifeInsuranceIncomeDeduction(p({ oldGeneral: 80_000 }))).toBe(45_000);
    expect(lifeInsuranceIncomeDeduction(p({ oldPension: 120_000 }))).toBe(50_000);
  });

  it('同じ区分に新旧の両方: 合算は4万円まで、旧だけの方が多ければ旧(最大5万円)', () => {
    // 新25,000+旧27,500 → 合算は4万円が上限
    expect(lifeInsuranceIncomeDeduction(p({ newGeneral: 30_000, oldGeneral: 30_000 }))).toBe(40_000);
    // 旧だけで5万円 > 合算の上限4万円
    expect(lifeInsuranceIncomeDeduction(p({ newGeneral: 30_000, oldGeneral: 100_000 }))).toBe(50_000);
    // 少額なら合算
    expect(lifeInsuranceIncomeDeduction(p({ newPension: 10_000, oldPension: 10_000 }))).toBe(20_000);
  });

  it('3区分の合計は12万円まで', () => {
    expect(lifeInsuranceIncomeDeduction(p({ newGeneral: 100_000, care: 100_000, newPension: 100_000 }))).toBe(120_000);
    expect(lifeInsuranceIncomeDeduction(p({ oldGeneral: 200_000, care: 100_000, oldPension: 200_000 }))).toBe(120_000);
  });
});

describe('生命保険料控除(住民税)', () => {
  it('新契約: 1.2万円以下は全額・3.2万円以下は1/2+6千円・5.6万円以下は1/4+1.4万円・超えると2.8万円', () => {
    expect(lifeInsuranceResidentDeduction(p({ newGeneral: 10_000 }))).toBe(10_000);
    expect(lifeInsuranceResidentDeduction(p({ newGeneral: 20_000 }))).toBe(16_000);
    expect(lifeInsuranceResidentDeduction(p({ newGeneral: 50_000 }))).toBe(26_500);
    expect(lifeInsuranceResidentDeduction(p({ care: 100_000 }))).toBe(28_000);
  });

  it('旧契約: 1.5万円以下は全額・4万円以下は1/2+7,500円・7万円以下は1/4+1.75万円・超えると3.5万円', () => {
    expect(lifeInsuranceResidentDeduction(p({ oldGeneral: 15_000 }))).toBe(15_000);
    expect(lifeInsuranceResidentDeduction(p({ oldGeneral: 30_000 }))).toBe(22_500);
    expect(lifeInsuranceResidentDeduction(p({ oldGeneral: 50_000 }))).toBe(30_000);
    expect(lifeInsuranceResidentDeduction(p({ oldGeneral: 100_000 }))).toBe(35_000);
  });

  it('新旧合算は2.8万円まで、合計は7万円まで', () => {
    expect(lifeInsuranceResidentDeduction(p({ newGeneral: 30_000, oldGeneral: 30_000 }))).toBe(28_000);
    expect(lifeInsuranceResidentDeduction(p({ oldGeneral: 100_000, care: 100_000, oldPension: 100_000 }))).toBe(70_000);
  });
});

describe('設定からの生命保険料控除', () => {
  const sales = tx({ date: '2026-05-01', amount: 4_000_000, type: 'income', category: 'sales' });

  it('支払保険料から所得税・住民税それぞれの額で計算する', () => {
    const r = computeTax([sales], settings({ socialInsurance: 500_000, lifeNewGeneral: 50_000 }), 2026);
    expect(r.deductionItems.find((d) => d.label === '生命保険料控除')?.amount).toBe(32_500);
    // 住民税: 400万 − 社会保険料50万 − 生命保険料2.65万 − 基礎控除43万 = 304.35万 → 千円未満切捨て
    expect(r.resident.taxable).toBe(3_043_000);
  });

  it('以前のバージョンで入力した控除額は、保険料の入力がなければそのまま使う(住民税は7割で概算)', () => {
    expect(lifeInsuranceDeductions(settings({ lifeInsurance: 50_000 }))).toEqual({
      income: 50_000,
      resident: 35_000,
      source: 'legacy',
    });
  });

  it('保険料の入力があれば、以前の控除額より優先する', () => {
    expect(lifeInsuranceDeductions(settings({ lifeInsurance: 120_000, lifeCare: 30_000 }))).toEqual({
      income: 25_000,
      resident: 21_000,
      source: 'premiums',
    });
  });

  it('入力がなければ0', () => {
    expect(lifeInsuranceDeductions(settings())).toEqual({ income: 0, resident: 0, source: 'none' });
  });
});
