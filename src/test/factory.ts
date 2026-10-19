import { DEFAULT_SETTINGS, Settings, Transaction } from '../types';

let seq = 0;

/** テスト用の取引。既定は事業の経費(按分100%) */
export function tx(partial: Partial<Transaction> & Pick<Transaction, 'date' | 'amount'>): Transaction {
  seq += 1;
  return {
    id: `t${seq}`,
    description: '取引',
    type: 'expense',
    category: partial.type === 'income' ? 'sales' : 'misc',
    status: 'business',
    businessRatio: 100,
    createdAt: seq,
    ...partial,
  };
}

export function settings(patch: Partial<Settings> = {}): Settings {
  return { ...DEFAULT_SETTINGS, ...patch };
}
