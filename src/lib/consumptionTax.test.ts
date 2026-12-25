import { describe, expect, it } from 'vitest';
import { settings, tx } from '../test/factory';
import { computeConsumptionTax, noInvoiceCreditPercent } from './consumptionTax';

const sales = (amount: number, date = '2026-05-01') => tx({ date, amount, type: 'income', category: 'sales' });

describe('computeConsumptionTax', () => {
  it('免税事業者なら計算しない。2年前の売上が1,000万円超なら知らせる', () => {
    const r = computeConsumptionTax([sales(11_000_000, '2024-06-01')], settings(), 2026);
    expect(r.method).toBeNull();
    expect(r.baseYearRevenue).toBe(11_000_000);
    expect(r.notes[0]).toContain('課税事業者になる可能性');
  });

  it('2年前の取引がアプリにない場合は、設定の2年前の収入金額で判定する', () => {
    const r = computeConsumptionTax([], settings({ baseYearRevenue: 12_000_000 }), 2026);
    expect(r.baseYearRevenue).toBe(12_000_000);
    expect(r.notes[0]).toContain('課税事業者になる可能性');
  });

  it('2割特例(令和8年分)', () => {
    const r = computeConsumptionTax([sales(11_000_000)], settings({ ctTaxable: true }), 2026);
    expect(r.method).toBe('twenty');
    expect(r.salesTax).toBe(780_000);
    expect(r.nationalTax).toBe(156_000);
    expect(r.localTax).toBe(44_000);
    expect(r.total).toBe(200_000);
  });

  it('3割特例(令和9年分)', () => {
    const r = computeConsumptionTax([sales(11_000_000, '2027-05-01')], settings({ ctTaxable: true }), 2027);
    expect(r.method).toBe('thirty');
    expect(r.total).toBe(300_000);
  });

  it('2年前の売上が1,000万円を超える年は特例を使わず、一般課税で計算して警告する', () => {
    const txs = (d: string) => [sales(11_000_000, d), tx({ date: d, amount: 1_100_000 })];
    const s = settings({ ctTaxable: true, baseYearRevenue: 15_000_000 });
    const r = computeConsumptionTax(txs('2026-05-01'), s, 2026);
    expect(r.method).toBe('general');
    expect(r.total).toBe(900_000);
    expect(r.warning).toContain('2割特例を使えません');
    const r27 = computeConsumptionTax(txs('2027-05-01'), s, 2027);
    expect(r27.method).toBe('general');
    expect(r27.warning).toContain('3割特例を使えません');
  });

  it('2年前の売上が税込1,000万円超1,100万円以下なら、特例で計算して確認を促す', () => {
    const calc = (base: number) =>
      computeConsumptionTax([sales(11_000_000)], settings({ ctTaxable: true, baseYearRevenue: base }), 2026);
    expect(calc(10_000_000).warning).toBeNull();
    expect(calc(11_000_000)).toMatchObject({ method: 'twenty', total: 200_000 });
    expect(calc(11_000_000).warning).toContain('課税売上高');
    expect(calc(11_000_001).method).toBe('general');
  });

  it('特例の期間が終わったら計算しない', () => {
    const r = computeConsumptionTax([sales(11_000_000, '2029-05-01')], settings({ ctTaxable: true }), 2029);
    expect(r.method).toBeNull();
  });

  it('還付になる場合は100円未満を切り捨てず、1円単位で計算する', () => {
    const r = computeConsumptionTax(
      [sales(1_100_000), tx({ date: '2026-05-01', amount: 3_333_333 })],
      settings({ ctTaxable: true, ctMethod: 'general' }),
      2026,
    );
    // 78,000 − 236,363 = −158,363、地方消費税はその22/78
    expect(r.nationalTax).toBe(-158_363);
    expect(r.localTax).toBe(-44_666);
    expect(r.total).toBe(-203_029);
  });

  it('簡易課税(第5種・みなし仕入率50%)', () => {
    const r = computeConsumptionTax(
      [sales(11_000_000)],
      settings({ ctTaxable: true, ctMethod: 'simplified', ctSimplifiedType: 5 }),
      2026,
    );
    expect(r.total).toBe(500_000);
  });

  it('一般課税: 課税仕入れを控除する(住宅家賃は対象外)', () => {
    const r = computeConsumptionTax(
      [sales(11_000_000), tx({ date: '2026-05-01', amount: 1_100_000 }), tx({ date: '2026-05-01', amount: 500_000, category: 'rent' })],
      settings({ ctTaxable: true, ctMethod: 'general' }),
      2026,
    );
    expect(r.deduction).toBe(78_000);
    expect(r.total).toBe(900_000);
  });

  it('一般課税: インボイスのない仕入れは経過措置の割合だけ控除', () => {
    const r = computeConsumptionTax(
      [sales(11_000_000), tx({ date: '2026-11-01', amount: 1_100_000, noInvoice: true })],
      settings({ ctTaxable: true, ctMethod: 'general' }),
      2026,
    );
    expect(r.deduction).toBe(54_600);
    expect(r.nationalTax).toBe(725_400);
    expect(r.localTax).toBe(204_600);
  });

  it('飲食料品は2027年4月から1%', () => {
    const r = computeConsumptionTax(
      [tx({ date: '2027-05-01', amount: 1_010_000, type: 'income', category: 'sales', taxClass: 'food' })],
      settings({ ctTaxable: true }),
      2027,
    );
    expect(r.sales).toEqual([{ label: '1%(飲食料品の臨時税率)', taxIncluded: 1_010_000, base: 1_000_000, tax: 7_800 }]);
  });
});

describe('noInvoiceCreditPercent(インボイスのない仕入れの経過措置)', () => {
  it.each([
    ['2023-09-30', 100],
    ['2023-10-01', 80],
    ['2026-09-30', 80],
    ['2026-10-01', 70],
    ['2028-10-01', 50],
    ['2030-10-01', 30],
    ['2031-10-01', 0],
  ])('%s → %i%', (date, pct) => {
    expect(noInvoiceCreditPercent(date)).toBe(pct);
  });
});
