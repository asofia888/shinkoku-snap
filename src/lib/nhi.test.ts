import { describe, expect, it } from 'vitest';
import { settings, tx } from '../test/factory';
import { DEFAULT_NHI, NhiMember, NhiSettings } from '../types';
import { computeNhi, NhiIncome } from './nhi';
import { computeTax } from './tax';

// 新宿区の令和8年度の料率
const RATES: NhiSettings['rates'] = {
  medical: { rate: 7.51, perCapita: 47_600, perHousehold: 0 },
  support: { rate: 2.8, perCapita: 17_600, perHousehold: 0 },
  care: { rate: 2.43, perCapita: 17_800, perHousehold: 0 },
  child: { rate: 0.27, perCapita: 1_873, perHousehold: 0 },
};
const nhi = (patch: Partial<NhiSettings> = {}): NhiSettings => ({ ...DEFAULT_NHI, enabled: true, rates: RATES, ...patch });
const self = (income: number, patch: Partial<NhiIncome> = {}): NhiIncome => ({
  income,
  basicDeduction: 430_000,
  addBack: 0,
  salaried: false,
  ...patch,
});
const member = (patch: Partial<NhiMember> = {}): NhiMember => ({ age: 'adult', incomeType: 'none', income: 0, ...patch });

describe('国民健康保険料の概算', () => {
  // 新宿区「令和8年度 国民健康保険料 概算早見表(総所得金額等)」。軽減のない所得の範囲
  it.each([
    [1_100_000, 137_959, 172_040],
    [2_000_000, 233_179, 289_130],
    [3_000_000, 338_979, 419_230],
    [4_700_000, 518_839, 640_400],
  ])('新宿区の早見表と一致する: 総所得金額等 %i円', (income, without, withCare) => {
    expect(computeNhi(nhi(), self(income), 2025)?.total).toBe(without);
    expect(computeNhi(nhi({ selfCare: true }), self(income), 2025)?.total).toBe(withCare);
  });

  // 新宿区「減額基準額早見表」: [人数, 給与所得者等の数, 7割, 5割, 2割]
  it.each([
    [1, 0, 430_000, 740_000, 1_000_000],
    [2, 2, 530_000, 1_150_000, 1_670_000],
    [4, 1, 430_000, 1_670_000, 2_710_000],
    [5, 3, 630_000, 2_180_000, 3_480_000],
  ])('軽減の基準額: %i人・給与所得者等%i人', (count, salaried, seven, five, two) => {
    const members = Array.from({ length: count - 1 }, (_, i) =>
      member(i < salaried - 1 ? { incomeType: 'salary', income: 1 } : {}),
    );
    const others = Math.max(0, salaried - 1);
    const at = (judged: number) =>
      computeNhi(nhi({ members }), self(judged - others, { salaried: salaried > 0 }), 2025)?.reduction;
    expect([at(seven), at(seven + 1), at(five), at(five + 1), at(two), at(two + 1)]).toEqual([7, 5, 5, 2, 2, 0]);
  });

  it('未就学児の均等割は半額(軽減後にさらに半額)で、子ども分の均等割は18歳未満なら0円', () => {
    // 世田谷区の軽減早見表: 7割軽減の未就学児は、医療分+支援金分の65,200円が9,780円
    const of = (members: NhiMember[]) => computeNhi(nhi({ members }), self(0), 2025)!;
    expect(of([member({ age: 'preschool' })]).total - of([]).total).toBe(9_780);
    expect(of([member({ age: 'under18' })]).total - of([]).total).toBe(19_560);
  });

  it('区分ごとに賦課限度額までにする', () => {
    const r = computeNhi(nhi({ selfCare: true }), self(20_000_000), 2025)!;
    expect(r.parts.map((p) => p.amount)).toEqual([670_000, 260_000, 170_000, 30_000]);
    expect(r.parts.every((p) => p.capped)).toBe(true);
    // 令和7年度は子ども・子育て支援金分がなく、合計109万円まで
    expect(computeNhi(nhi({ selfCare: true }), self(20_000_000), 2024)?.total).toBe(1_090_000);
  });

  it('平等割は1世帯に1回で、軽減の対象。介護分は40〜64歳がいるときだけ', () => {
    const rates = { ...DEFAULT_NHI.rates, medical: { rate: 0, perCapita: 0, perHousehold: 20_000 }, care: { rate: 0, perCapita: 0, perHousehold: 5_000 } };
    expect(computeNhi(nhi({ rates, members: [member()] }), self(5_000_000), 2025)?.total).toBe(20_000);
    expect(computeNhi(nhi({ rates, members: [member({ age: 'care' })] }), self(0), 2025)?.total).toBe(7_500);
  });

  it('専従者給与は、所得割の対象だが軽減の判定では本人の所得に戻す', () => {
    const members = [member({ incomeType: 'familyWorker', income: 220_000 })];
    // 本人30万円+専従者給与96万円=126万円 → 2人世帯の5割(105万円)を超え、2割(157万円)以下
    expect(computeNhi(nhi({ members }), self(300_000, { addBack: 960_000 }), 2025)?.reduction).toBe(2);
    expect(computeNhi(nhi({ members }), self(300_000), 2025)?.reduction).toBe(7);
  });

  it('未加入・料率が未入力なら計算しない。確認前の年度は仮計算とする', () => {
    expect(computeNhi(nhi({ enabled: false }), self(1), 2025)).toBeNull();
    expect(computeNhi(nhi({ rates: DEFAULT_NHI.rates }), self(1), 2025)).toBeNull();
    expect(computeNhi(nhi(), self(1), 2025)?.provisional).toBe(false);
    expect(computeNhi(nhi(), self(1), 2026)).toMatchObject({ fiscalYear: 2027, provisional: true });
  });

  it('申告の計算から、青色申告特別控除・繰越控除の後の所得で計算する', () => {
    const sale = tx({ date: '2025-05-01', amount: 4_650_000, type: 'income', category: 'sales' });
    const of = (patch: Parameters<typeof settings>[0]) => computeTax([sale], settings({ nhi: nhi(), ...patch }), 2025).nhi?.total;
    expect(of({ filingType: 'blue65' })).toBe(444_779); // 所得400万円
    expect(of({ filingType: 'blue65', carriedLoss: 1_000_000 })).toBe(338_979); // 300万円
    // 所得控除(社会保険料控除など)では変わらない
    expect(of({ filingType: 'blue65', socialInsurance: 500_000 })).toBe(444_779);
  });
});
