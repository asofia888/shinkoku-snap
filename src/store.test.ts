import { describe, expect, it } from 'vitest';
import { reducer, sanitizeState, settingsFor, State, stateFromOtherTab, yearSettingsFor } from './store';
import { makeDemoData, unsetOnly } from './lib/demo';
import { tx } from './test/factory';
import { DEFAULT_NHI, DEFAULT_YEAR_SETTINGS, EMPTY_BALANCE } from './types';

const emptyState = (patch: Partial<State> = {}): State => ({
  transactions: [],
  yearSettings: {},
  balances: {},
  aiCategorization: false,
  year: 2026,
  ...patch,
});

describe('sanitizeState', () => {
  it('不正なデータは既定値にする', () => {
    const s = sanitizeState('broken');
    expect(s.transactions).toEqual([]);
    expect(s.yearSettings).toEqual({});
    expect(settingsFor(s, 2026).filingType).toBe('white');
  });

  it('不正な取引を除き、値を補正する', () => {
    const s = sanitizeState({
      transactions: [
        { id: 'a', date: '2026-04-01', amount: -1000, type: 'expense', businessRatio: 500 },
        { id: 'b', date: '2026-04-01' },
      ],
      yearSettings: { '2026': { filingType: 'blue99', socialInsurance: -1, withholding: 1000 }, abc: {} },
      year: 2026,
    });
    expect(s.transactions).toHaveLength(1);
    expect(s.transactions[0]).toMatchObject({ amount: 1000, businessRatio: 100, status: 'pending', category: 'misc' });
    expect(Object.keys(s.yearSettings)).toEqual(['2026']);
    expect(s.yearSettings['2026']).toMatchObject({ filingType: 'white', socialInsurance: 0, withholding: 1000 });
  });

  it('源泉徴収税額は収入で、金額より少ない場合だけ残す', () => {
    const base = { date: '2026-04-01', amount: 100_000 };
    const s = sanitizeState({
      transactions: [
        { ...base, id: 'a', type: 'income', withholding: 10_210 },
        { ...base, id: 'b', type: 'expense', withholding: 10_210 },
        { ...base, id: 'c', type: 'income', withholding: 100_000 },
        { ...base, id: 'd', type: 'income', withholding: -5 },
      ],
    });
    expect(s.transactions.map((t) => t.withholding)).toEqual([10_210, undefined, undefined, undefined]);
  });

  it('入金日は収入で、日付の形式が正しい場合だけ残す', () => {
    const base = { date: '2026-12-20', amount: 1000 };
    const s = sanitizeState({
      transactions: [
        { ...base, id: 'a', type: 'income', paidDate: '2027-01-29' },
        { ...base, id: 'b', type: 'income', paidDate: 'x' },
        { ...base, id: 'c', type: 'expense', paidDate: '2027-01-29' },
      ],
    });
    expect(s.transactions.map((t) => t.paidDate)).toEqual(['2027-01-29', undefined, undefined]);
  });

  it('事業税の税率・専従者の人数・資産の除却日を検証する', () => {
    const s = sanitizeState({
      transactions: [
        { id: 'a', date: '2026-01-01', amount: 1, asset: { method: 'straight', usefulLife: 4, disposal: { date: '2027-03-01', kind: 'scrap' } } },
        { id: 'b', date: '2026-01-01', amount: 1, asset: { method: 'straight', usefulLife: 4, disposal: { date: 'x', kind: 'scrap' } } },
      ],
      yearSettings: { '2026': { businessTaxRate: 7, familyWorkers: 2.6 } },
    });
    expect(s.transactions[0].asset?.disposal).toEqual({ date: '2027-03-01', kind: 'scrap' });
    expect(s.transactions[1].asset).toEqual({ method: 'straight', usefulLife: 4 });
    expect(s.yearSettings['2026']).toMatchObject({ businessTaxRate: 5, familyWorkers: 3 });
  });

  it('旧形式(設定が共通)は、取引のある年分と表示中の年分に同じ設定をコピーする', () => {
    const balances = { '2025': { opening: EMPTY_BALANCE, closing: { ...EMPTY_BALANCE, cash: 5000 } } };
    const s = sanitizeState({
      transactions: [
        { id: 'a', date: '2024-04-01', amount: 1000 },
        { id: 'b', date: '2025-04-01', amount: 1000 },
      ],
      settings: { filingType: 'blue65', socialInsurance: 300_000, balances, aiCategorization: true },
      year: 2026,
    });
    expect(Object.keys(s.yearSettings).sort()).toEqual(['2024', '2025', '2026']);
    for (const y of ['2024', '2025', '2026']) {
      expect(s.yearSettings[y]).toMatchObject({ filingType: 'blue65', socialInsurance: 300_000 });
    }
    expect(s.balances['2025'].closing.cash).toBe(5000);
    expect(s.aiCategorization).toBe(true);
  });

  it('新形式は書き出して読み込んでも変わらない', () => {
    const state = emptyState({
      yearSettings: { '2026': { ...DEFAULT_YEAR_SETTINGS, filingType: 'blue65', prepaidTax: 120_000 } },
      aiCategorization: true,
    });
    expect(sanitizeState(JSON.parse(JSON.stringify(state)))).toEqual(state);
  });
});

describe('ほかのタブの変更の取り込み', () => {
  it('データを取り込み、表示中の年分はそのままにする', () => {
    const raw = JSON.stringify(emptyState({ transactions: [tx({ date: '2025-04-01', amount: 1000 })], year: 2025 }));
    const s = stateFromOtherTab(raw, 2026);
    expect(s?.transactions).toHaveLength(1);
    expect(s?.year).toBe(2026);
  });

  it('消えた・壊れたデータでは置き換えない', () => {
    for (const raw of [null, '', '{broken', 'null', '{}']) expect(stateFromOtherTab(raw, 2026)).toBeNull();
  });
});

describe('サンプルデータの設定', () => {
  it('入力済みの金額は上書きしない', () => {
    const { settings } = makeDemoData(2026);
    expect(unsetOnly(settings, DEFAULT_YEAR_SETTINGS)).toEqual(settings);
    expect(unsetOnly(settings, { ...DEFAULT_YEAR_SETTINGS, socialInsurance: 300_000 })).toEqual({});
  });
});

describe('年分ごとの設定', () => {
  const ys = {
    '2025': {
      ...DEFAULT_YEAR_SETTINGS,
      filingType: 'blue65' as const,
      socialInsurance: 300_000,
      spouse: true,
      dependents: 2,
      ctTaxable: true,
      ctMethod: 'simplified' as const,
    },
  };

  it('設定のない年分は、近い年分から申告区分・家族・消費税だけを引き継ぐ(金額は0)', () => {
    for (const year of [2026, 2024]) {
      expect(yearSettingsFor(ys, year)).toMatchObject({
        filingType: 'blue65',
        spouse: true,
        dependents: 2,
        ctTaxable: true,
        ctMethod: 'simplified',
        socialInsurance: 0,
      });
    }
    expect(yearSettingsFor({}, 2026)).toEqual(DEFAULT_YEAR_SETTINGS);
  });

  it('設定の変更は表示中の年分だけに保存し、残高・AI判定は共通で保存する', () => {
    const balances = { '2026': { opening: EMPTY_BALANCE, closing: EMPTY_BALANCE } };
    const next = reducer(emptyState({ yearSettings: ys, year: 2026 }), {
      type: 'settings',
      patch: { socialInsurance: 200_000, balances, aiCategorization: true },
    });
    expect(next.yearSettings['2025'].socialInsurance).toBe(300_000);
    expect(next.yearSettings['2026']).toMatchObject({ socialInsurance: 200_000, filingType: 'blue65' });
    expect(next.yearSettings['2026']).not.toHaveProperty('balances');
    expect(next.balances).toBe(balances);
    expect(next.aiCategorization).toBe(true);
  });

  it('国民健康保険は加入者と料率を引き継ぎ、加入者の所得は0円にする', () => {
    const medical = { rate: 7.51, perCapita: 47_600, perHousehold: 0 };
    const nhi = {
      ...DEFAULT_NHI,
      enabled: true,
      members: [{ age: 'care' as const, incomeType: 'salary' as const, income: 900_000 }],
      rates: { ...DEFAULT_NHI.rates, medical },
    };
    const next = yearSettingsFor({ '2025': { ...DEFAULT_YEAR_SETTINGS, nhi } }, 2026).nhi;
    expect(next).toEqual({ ...nhi, members: [{ age: 'care', incomeType: 'salary', income: 0 }] });
  });

  it('国民健康保険の不正な値を補正する(以前のバックアップにはない)', () => {
    const of = (nhi: unknown) => sanitizeState({ transactions: [], yearSettings: { '2026': { nhi } } }).yearSettings['2026'].nhi;
    expect(of(undefined)).toEqual(DEFAULT_NHI);
    const r = of({
      enabled: true,
      members: [{ age: 'x' }, null, { age: 'care', incomeType: 'y', income: 5 }],
      rates: { medical: { rate: -1, perCapita: 47_600, perHousehold: 'a' } },
    });
    expect(r.members).toEqual([{ age: 'care', incomeType: 'none', income: 0 }]);
    expect(r.rates.medical).toEqual({ rate: 0, perCapita: 47_600, perHousehold: 0 });
  });

  it('残高だけの変更では年分の設定を作らない', () => {
    const next = reducer(emptyState(), { type: 'settings', patch: { balances: {} } });
    expect(next.yearSettings).toEqual({});
  });
});
