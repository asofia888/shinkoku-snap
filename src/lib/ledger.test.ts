import { describe, expect, it } from 'vitest';
import { settings, tx } from '../test/factory';
import { EMPTY_BALANCE, Settings, Transaction } from '../types';
import { buildBalanceSheet, buildJournal } from './ledger';
import { computeTax } from './tax';

function books(transactions: Transaction[], s: Settings, year: number) {
  const calc = computeTax(transactions, s, year);
  const journal = buildJournal(transactions, s, year, calc);
  return { calc, journal, bs: buildBalanceSheet(transactions, s, year, journal, calc) };
}

describe('帳簿と貸借対照表', () => {
  const s = settings({
    filingType: 'blue65',
    balances: {
      '2026': {
        opening: { ...EMPTY_BALANCE, deposits: 500_000 },
        closing: { ...EMPTY_BALANCE, deposits: 800_000, receivables: 100_000 },
      },
    },
  });

  it('売上(源泉徴収あり)・按分した経費・減価償却で貸借が一致する', () => {
    const txs = [
      tx({ date: '2026-04-25', amount: 100_000, type: 'income', withholding: 10_210 }),
      tx({ date: '2026-04-27', amount: 130_000, category: 'rent', businessRatio: 50 }),
      tx({ date: '2026-07-01', amount: 200_000, asset: { method: 'straight', usefulLife: 4 }, businessRatio: 80 }),
    ];
    const { journal, bs } = books(txs, s, 2026);
    expect(bs.balanced).toBe(true);
    expect(journal.find((e) => e.credit === '売上')?.memo).toContain('源泉徴収税額10,210円を含む');
  });

  it('除却・売却した年も貸借が一致し、資産の残高は0になる', () => {
    for (const kind of ['scrap', 'sale'] as const) {
      const pc = tx({
        date: '2025-01-10',
        amount: 400_000,
        businessRatio: 80,
        asset: { method: 'straight', usefulLife: 4, disposal: { date: '2026-06-30', kind } },
      });
      const { journal, bs } = books([pc], s, 2026);
      expect(bs.balanced).toBe(true);
      expect(bs.assets.find((r) => r.label === '工具器具備品')?.closing ?? 0).toBe(0);
      expect(journal.some((e) => e.debit === '固定資産除却損')).toBe(kind === 'scrap');
    }
  });
});
