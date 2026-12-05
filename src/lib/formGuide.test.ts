import { describe, expect, it } from 'vitest';
import { settings, tx } from '../test/factory';
import { EMPTY_BALANCE, Settings, Transaction } from '../types';
import { computeTax } from './tax';
import { buildFormGuide, FormGuide } from './formGuide';

const income = (date: string, amount: number, category = 'sales') => tx({ date, amount, type: 'income', category });
const expense = (amount: number, category: string, date = '2026-06-10') => tx({ date, amount, category });

function guideFor(txs: Transaction[], s: Settings): { guide: FormGuide; calc: ReturnType<typeof computeTax> } {
  const calc = computeTax(txs, s, 2026);
  return { guide: buildFormGuide(calc, txs, s.filingType === 'white' ? 'white' : 'blue'), calc };
}

const line = (g: FormGuide, no: string) => g.lines.find((l) => l.no === no)?.amount;

describe('青色申告決算書(一般用)の損益計算書', () => {
  const txs = [
    income('2026-03-15', 600_000),
    income('2026-09-30', 400_000),
    income('2026-12-01', 10_000, 'misc_income'),
    expense(50_000, 'travel'),
    expense(30_000, 'vehicle'),
    expense(20_000, 'meeting'),
    expense(5_000, 'misc'),
    expense(100_000, 'family_salary'),
  ];

  it('印刷済みの科目・空欄の科目・雑費を欄に割り当て、所得金額まで計算する', () => {
    const { guide, calc } = guideFor(txs, settings({ filingType: 'blue65' }));
    expect(line(guide, '①')).toBe(1_010_000);
    expect(line(guide, '②')).toBeUndefined(); // 仕入・棚卸がなければ売上原価の欄は省略
    expect(line(guide, '⑦')).toBe(1_010_000);
    expect(line(guide, '⑪')).toBe(50_000);
    // 印刷されていない科目は金額の大きい順に空欄(㉕〜)へ
    expect(guide.lines.find((l) => l.no === '㉕')).toMatchObject({ label: '車両費', amount: 30_000, custom: true });
    expect(guide.lines.find((l) => l.no === '㉖')).toMatchObject({ label: '会議費', amount: 20_000, custom: true });
    expect(line(guide, '㉛')).toBe(5_000);
    expect(line(guide, '㉜')).toBe(105_000); // 専従者給与は経費の計に含めない
    expect(line(guide, '㉝')).toBe(905_000);
    expect(line(guide, '㊳')).toBe(100_000);
    expect(line(guide, '㊸')).toBe(805_000);
    expect(line(guide, '㊸')).toBe(calc.profit);
    expect(line(guide, '㊹')).toBe(650_000);
    expect(line(guide, '㊺')).toBe(calc.businessIncome);
    expect(guide.overflow).toEqual([]);
  });

  it('2ページ目の月別売上は雑収入を分けて集計する', () => {
    const { guide } = guideFor(txs, settings({ filingType: 'blue65' }));
    expect(guide.monthly?.sales[2]).toBe(600_000);
    expect(guide.monthly?.sales[8]).toBe(400_000);
    expect(guide.monthly?.otherRevenue).toBe(10_000);
  });

  it('空欄(6行)に入りきらない科目は、金額の小さいものを overflow にする', () => {
    const custom = ['vehicle', 'meeting', 'training', 'fees', 'books', 'dues', 'disposal_loss'];
    const many = [income('2026-01-10', 2_000_000), ...custom.map((c, i) => expense(10_000 * (i + 1), c))];
    const { guide } = guideFor(many, settings({ filingType: 'blue65' }));
    expect(guide.lines.filter((l) => l.custom).map((l) => l.no)).toEqual(['㉕', '㉖', '㉗', '㉘', '㉙', '㉚', null]);
    expect(guide.overflow).toEqual(['車両費']); // 最も金額が小さい科目
  });

  it('棚卸があれば売上原価(②〜⑥)を記入する', () => {
    const s = settings({
      filingType: 'blue65',
      balances: {
        '2026': { opening: { ...EMPTY_BALANCE, inventory: 50_000 }, closing: { ...EMPTY_BALANCE, inventory: 80_000 } },
      },
    });
    const { guide, calc } = guideFor([income('2026-04-01', 1_000_000), expense(300_000, 'purchases', '2026-04-02')], s);
    expect(line(guide, '②')).toBe(50_000);
    expect(line(guide, '③')).toBe(300_000);
    expect(line(guide, '④')).toBe(350_000);
    expect(line(guide, '⑤')).toBe(80_000);
    expect(line(guide, '⑥')).toBe(270_000);
    expect(line(guide, '⑦')).toBe(730_000);
    expect(line(guide, '㉜')).toBe(0);
    expect(line(guide, '㊸')).toBe(calc.profit);
    expect(guide.monthly?.purchases[3]).toBe(300_000);
  });
});

describe('収支内訳書(一般用)', () => {
  it('①売上と③その他の収入を分け、⑪〜⑯と「その他の経費」に割り当てる', () => {
    const txs = [
      income('2026-02-01', 1_500_000),
      income('2026-08-01', 20_000, 'misc_income'),
      expense(200_000, 'outsourcing'),
      expense(60_000, 'rent'),
      expense(15_000, 'taxes_dues'),
      expense(40_000, 'vehicle'),
      expense(3_000, 'misc'),
      expense(300_000, 'family_salary'), // 白色申告では経費にならない
    ];
    const { guide, calc } = guideFor(txs, settings({ filingType: 'white', familySpouseWorker: true }));
    expect(line(guide, '①')).toBe(1_500_000);
    expect(line(guide, '③')).toBe(20_000);
    expect(line(guide, '④')).toBe(1_520_000);
    expect(line(guide, '⑩')).toBe(1_520_000);
    expect(line(guide, '⑫')).toBe(200_000);
    expect(line(guide, '⑮')).toBe(60_000);
    expect(line(guide, '㋑')).toBe(15_000);
    expect(guide.lines.find((l) => l.no === '㋾')).toMatchObject({ label: '車両費', amount: 40_000, custom: true });
    expect(line(guide, '㋹')).toBe(3_000);
    expect(line(guide, '⑰')).toBe(58_000);
    expect(line(guide, '⑱')).toBe(318_000);
    expect(line(guide, '⑲')).toBe(1_202_000);
    expect(line(guide, '⑲')).toBe(calc.profit);
    expect(line(guide, '⑳')).toBe(calc.familyDeduction);
    expect(line(guide, '㉑')).toBe(calc.businessIncome);
    expect(guide.monthly).toBeNull();
  });
});
