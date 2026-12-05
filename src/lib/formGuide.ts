import { categoryLabel } from '../data/categories';
import type { Transaction } from '../types';
import { businessAmount, TaxResult } from './tax';

/**
 * 青色申告決算書(一般用)の損益計算書・収支内訳書(一般用)へ転記するための、欄ごとの金額。
 * 欄の番号は令和7年分の様式(国税庁「青色申告決算書(一般用)の書き方」・確定申告書等作成コーナーの手引き)による。
 */

export type FormKind = 'blue' | 'white';

export interface FormLine {
  /** 用紙の欄の番号(①・㉕・㋑ など)。空欄の行が足りない科目は null */
  no: string | null;
  label: string;
  amount: number;
  /** 計・差引金額など、ほかの欄から計算する欄 */
  total?: boolean;
  /** 用紙に印刷されていない科目(空欄の行に科目名を書いて記入する) */
  custom?: boolean;
  /** 内訳の行(字下げして表示) */
  indent?: boolean;
}

export interface FormGuide {
  kind: FormKind;
  /** 用紙の名前と箇所 */
  title: string;
  lines: FormLine[];
  /** 科目名を書いて記入できる空欄の行の数 */
  customSlots: number;
  /** 空欄の行に入りきらない科目の名前(金額の小さいもの) */
  overflow: string[];
  /** 青色申告決算書2ページ目「月別売上(収入)金額及び仕入金額」 */
  monthly: { sales: number[]; purchases: number[]; otherRevenue: number } | null;
}

// 青色申告決算書(一般用)1ページ目 損益計算書の経費の欄(⑧〜㉔は科目名が印刷済み、㉕〜㉚は空欄、㉛は雑費)
const BLUE_PRINTED: [string, string][] = [
  ['⑧', 'taxes_dues'],
  ['⑨', 'shipping'],
  ['⑩', 'utilities'],
  ['⑪', 'travel'],
  ['⑫', 'communication'],
  ['⑬', 'advertising'],
  ['⑭', 'entertainment'],
  ['⑮', 'insurance'],
  ['⑯', 'repairs'],
  ['⑰', 'supplies'],
  ['⑱', 'depreciation'],
  ['⑲', 'welfare'],
  ['⑳', 'salaries'],
  ['㉑', 'outsourcing'],
  ['㉒', 'interest'],
  ['㉓', 'rent'],
  ['㉔', 'bad_debts'],
];
const BLUE_BLANKS = ['㉕', '㉖', '㉗', '㉘', '㉙', '㉚'];

// 収支内訳書(一般用)1ページ目の経費の欄。⑪〜⑯と、⑰「その他の経費」の内訳(㋑〜㋸は印刷済み、㋾〜㋟は空欄、㋹は雑費)
const WHITE_MAIN: [string, string][] = [
  ['⑪', 'salaries'],
  ['⑫', 'outsourcing'],
  ['⑬', 'depreciation'],
  ['⑭', 'bad_debts'],
  ['⑮', 'rent'],
  ['⑯', 'interest'],
];
const WHITE_OTHER: [string, string][] = [
  ['㋑', 'taxes_dues'],
  ['㋺', 'shipping'],
  ['㋩', 'utilities'],
  ['㋥', 'travel'],
  ['㋭', 'communication'],
  ['㋬', 'advertising'],
  ['㋣', 'entertainment'],
  ['㋠', 'insurance'],
  ['㋷', 'repairs'],
  ['㋦', 'supplies'],
  ['㋸', 'welfare'],
];
const WHITE_BLANKS = ['㋾', '㋻', '㋕', '㋵', '㋟'];

/** 売上原価の欄に入る科目と、専従者給与(青色は経費とは別の欄・白色は経費にならない) */
const NOT_EXPENSE_ROWS = new Set(['purchases', 'family_salary']);

/**
 * 経費の欄を作る。科目名が印刷された欄に入らない科目は、金額の大きい順に空欄の行へ割り当てる
 * (行が足りない分は no を null にして overflow に入れる)
 */
function expenseLines(
  amounts: Map<string, number>,
  printed: [string, string][],
  blanks: string[],
  miscNo: string,
  indent: boolean,
): { lines: FormLine[]; overflow: string[] } {
  const printedIds = new Set(printed.map(([, id]) => id));
  const lines: FormLine[] = [];
  for (const [no, id] of printed) {
    const amount = amounts.get(id) ?? 0;
    if (amount !== 0) lines.push({ no, label: categoryLabel(id), amount, indent });
  }
  const custom = [...amounts.entries()]
    .filter(([id, amount]) => amount !== 0 && id !== 'misc' && !printedIds.has(id) && !NOT_EXPENSE_ROWS.has(id))
    .sort((a, b) => b[1] - a[1]);
  const overflow: string[] = [];
  custom.forEach(([id, amount], i) => {
    const no = blanks[i] ?? null;
    if (no === null) overflow.push(categoryLabel(id));
    lines.push({ no, label: categoryLabel(id), amount, custom: true, indent });
  });
  const misc = amounts.get('misc') ?? 0;
  if (misc !== 0) lines.push({ no: miscNo, label: categoryLabel('misc'), amount: misc, indent });
  return { lines, overflow };
}

export function buildFormGuide(calc: TaxResult, transactions: Transaction[], kind: FormKind): FormGuide {
  const prefix = `${calc.year}-`;
  const amounts = new Map(calc.expensesByCategory.map((e) => [e.category, e.amount]));

  // 売上(雑収入を分ける)・仕入の月別。資産の購入は減価償却費として計上するため除く
  const sales = new Array<number>(12).fill(0);
  const purchasesByMonth = new Array<number>(12).fill(0);
  let otherRevenue = 0;
  for (const t of transactions) {
    if (t.status !== 'business' || !t.date.startsWith(prefix) || t.asset) continue;
    const m = Number(t.date.slice(5, 7)) - 1;
    if (!(m >= 0 && m < 12)) continue;
    if (t.type === 'income') {
      if (t.category === 'misc_income') otherRevenue += t.amount;
      else sales[m] += t.amount;
    } else if (t.category === 'purchases') {
      purchasesByMonth[m] += businessAmount(t);
    }
  }

  // 売上原価(棚卸の入力がなければ 仕入金額=売上原価)
  const purchases = calc.cogs ? calc.cogs.purchases : (amounts.get('purchases') ?? 0);
  const opening = calc.cogs?.opening ?? 0;
  const closing = calc.cogs?.closing ?? 0;
  const costOfSales = opening + purchases - closing;
  const hasCogs = purchases !== 0 || opening !== 0 || closing !== 0;
  const grossProfit = calc.revenue - costOfSales;
  const familySalary = kind === 'blue' ? (amounts.get('family_salary') ?? 0) : 0;
  const expenseSum = [...amounts.entries()]
    .filter(([id]) => !NOT_EXPENSE_ROWS.has(id))
    .reduce((sum, [, amount]) => sum + amount, 0);

  const lines: FormLine[] = [];
  const push = (no: string | null, label: string, amount: number, total = false) =>
    lines.push({ no, label, amount, ...(total ? { total } : {}) });

  if (kind === 'blue') {
    push('①', '売上(収入)金額(雑収入を含む)', calc.revenue);
    if (hasCogs) {
      push('②', '期首商品(製品)棚卸高', opening);
      push('③', '仕入金額(製品製造原価)', purchases);
      push('④', '小計(②+③)', opening + purchases, true);
      push('⑤', '期末商品(製品)棚卸高', closing);
      push('⑥', '差引原価(④−⑤)', costOfSales, true);
    }
    push('⑦', hasCogs ? '差引金額(①−⑥)' : '差引金額', grossProfit, true);
    const ex = expenseLines(amounts, BLUE_PRINTED, BLUE_BLANKS, '㉛', true);
    lines.push(...ex.lines);
    push('㉜', '経費の計', expenseSum, true);
    push('㉝', '差引金額(⑦−㉜)', grossProfit - expenseSum, true);
    if (familySalary !== 0) {
      push('㊳', '専従者給与', familySalary);
      push('㊷', '繰入額等の計', familySalary, true);
    }
    push('㊸', '青色申告特別控除前の所得金額', calc.profit, true);
    push('㊹', '青色申告特別控除額', calc.blueDeduction);
    push('㊺', '所得金額(㊸−㊹)', calc.businessIncome, true);
    return {
      kind,
      title: '青色申告決算書(一般用) 1ページ目「損益計算書」',
      lines,
      customSlots: BLUE_BLANKS.length,
      overflow: ex.overflow,
      monthly: { sales, purchases: purchasesByMonth, otherRevenue },
    };
  }

  push('①', '売上(収入)金額', calc.revenue - otherRevenue);
  if (otherRevenue !== 0) push('③', 'その他の収入(雑収入)', otherRevenue);
  push('④', '計', calc.revenue, true);
  if (hasCogs) {
    push('⑤', '期首商品(製品)棚卸高', opening);
    push('⑥', '仕入金額', purchases);
    push('⑦', '小計(⑤+⑥)', opening + purchases, true);
    push('⑧', '期末商品(製品)棚卸高', closing);
    push('⑨', '差引原価(⑦−⑧)', costOfSales, true);
  }
  push('⑩', hasCogs ? '差引金額(④−⑨)' : '差引金額', grossProfit, true);
  for (const [no, id] of WHITE_MAIN) {
    const amount = amounts.get(id) ?? 0;
    if (amount !== 0) push(no, categoryLabel(id), amount);
  }
  // ⑰ その他の経費: ⑪〜⑯以外の経費の内訳(㋑〜㋹)と、その計
  const otherAmounts = new Map([...amounts].filter(([id]) => !WHITE_MAIN.some(([, main]) => main === id)));
  const other = expenseLines(otherAmounts, WHITE_OTHER, WHITE_BLANKS, '㋹', true);
  const otherSum = other.lines.reduce((sum, l) => sum + l.amount, 0);
  lines.push(...other.lines);
  push('⑰', 'その他の経費の計', otherSum, true);
  push('⑱', '経費計', expenseSum, true);
  push('⑲', '専従者控除前の所得金額(⑩−⑱)', calc.profit, true);
  if (calc.familyDeduction !== 0) push('⑳', '専従者控除', calc.familyDeduction);
  push('㉑', calc.familyDeduction !== 0 ? '所得金額(⑲−⑳)' : '所得金額', calc.businessIncome, true);
  return {
    kind,
    title: '収支内訳書(一般用) 1ページ目',
    lines,
    customSlots: WHITE_BLANKS.length,
    overflow: other.overflow,
    monthly: null,
  };
}
