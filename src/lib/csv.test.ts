import { afterEach, describe, expect, it, vi } from 'vitest';
import { tx } from '../test/factory';
import { defaultAmountMode, downloadText, excludeDuplicates, parseCsv, rowType, splitRefunds } from './csv';

describe('parseCsv', () => {
  it('日付・摘要・金額の列を推測する', () => {
    expect(parseCsv('日付,摘要,金額\n2026/4/1,JR東日本,-1200\n')).toEqual({
      rows: [{ date: '2026-04-01', description: 'JR東日本', amount: -1200 }],
      bank: false,
    });
  });

  it('出金・入金が別の列の銀行明細(残高の列は無視)', () => {
    const csv = '日付,摘要,お支払金額,お預り金額,差引残高\n2026/04/01,ﾃﾞﾝｷﾀﾞｲ,5000,,100000\n2026/04/25,ｶ)ﾃｯｸﾗﾎﾞ,,89790,189790\n';
    const r = parseCsv(csv);
    expect(r.rows.map((row) => row.amount)).toEqual([-5000, 89790]);
    expect(r.bank).toBe(true);
  });

  it('和暦・区切りなし8桁の日付、カンマ付きの金額', () => {
    expect(parseCsv('R8.4.1,書籍,"1,500"\n20260402,Amazon,3000\n').rows).toEqual([
      { date: '2026-04-01', description: '書籍', amount: 1500 },
      { date: '2026-04-02', description: 'Amazon', amount: 3000 },
    ]);
  });

  it('日付や金額のない行は読み飛ばす', () => {
    expect(parseCsv('ご利用明細\n\n合計,,9999\n').rows).toEqual([]);
  });
});

describe('金額の扱い(収入・支出)と返品', () => {
  const card = parseCsv('利用日,利用店名,利用金額\n2026/04/01,Amazon,3000\n2026/04/02,ヨドバシ,5000\n2026/04/03,Amazon 返品,-3000\n');

  it('返品(マイナス)が少しあるカード明細は「すべて支出」', () => {
    expect(defaultAmountMode(card)).toBe('expense');
  });

  it('残高の列がある銀行明細は、入金が多くても符号で分ける', () => {
    const bank = parseCsv('日付,摘要,金額,残高\n2026/04/01,売上,50000,50000\n2026/04/02,売上,30000,80000\n2026/04/03,家賃,-10000,70000\n');
    expect(defaultAmountMode(bank)).toBe('sign');
  });

  it('マイナスが多い明細は符号で分ける', () => {
    expect(defaultAmountMode(parseCsv('2026/04/01,a,-1\n2026/04/02,b,-2\n2026/04/03,c,3\n'))).toBe('sign');
  });

  it('「すべて支出」では返品の行を取り込まずに分ける', () => {
    const { rows, refunds } = splitRefunds(card.rows, 'expense');
    expect(rows.map((r) => r.amount)).toEqual([3000, 5000]);
    expect(refunds.map((r) => r.description)).toEqual(['Amazon 返品']);
    expect(rows.every((r) => rowType(r, 'expense') === 'expense')).toBe(true);
  });

  it('符号で分けるときは返品として除かない', () => {
    expect(splitRefunds(card.rows, 'sign').refunds).toEqual([]);
    expect(rowType(card.rows[2], 'sign')).toBe('expense');
    expect(rowType(card.rows[0], 'sign')).toBe('income');
  });
});

describe('excludeDuplicates', () => {
  it('登録済みと同じ取引(日付・金額・摘要)を件数で突き合わせて除く', () => {
    const rows = [
      { date: '2026-04-01', description: 'Amazon', amount: -3000 },
      { date: '2026-04-01', description: 'Amazon', amount: -3000 },
      { date: '2026-04-02', description: 'Amazon', amount: -3000 },
    ];
    const existing = [tx({ date: '2026-04-01', amount: 3000, description: 'Amazon' })];
    const r = excludeDuplicates(rows, existing);
    expect(r.duplicates).toBe(1);
    expect(r.fresh).toHaveLength(2);
  });

  it('源泉徴収を入力した収入は、入金額(額面−源泉徴収税額)で突き合わせる', () => {
    const rows = [{ date: '2026-04-25', description: 'ｶ)ﾃｯｸﾗﾎﾞ', amount: 89_790 }];
    const existing = [
      tx({ date: '2026-04-25', amount: 100_000, withholding: 10_210, type: 'income', description: 'ｶ)ﾃｯｸﾗﾎﾞ' }),
    ];
    expect(excludeDuplicates(rows, existing).duplicates).toBe(1);
  });

  it('発生日を前年に直した売上も、入金日で突き合わせて二重に取り込まない', () => {
    const rows = [{ date: '2027-01-29', description: 'ｶ)ﾃｯｸﾗﾎﾞ', amount: 110_000 }];
    const existing = [
      tx({ date: '2026-12-20', paidDate: '2027-01-29', amount: 110_000, type: 'income', description: 'ｶ)ﾃｯｸﾗﾎﾞ' }),
    ];
    expect(excludeDuplicates(rows, existing).duplicates).toBe(1);
  });
});

describe('downloadText(iPhoneの共有シート)', () => {
  afterEach(() => vi.unstubAllGlobals());
  const stub = (share: () => Promise<void>) =>
    vi.stubGlobal('navigator', { userAgent: 'iPhone', canShare: () => true, share });

  it('共有できたら true、キャンセルしたら false', async () => {
    stub(() => Promise.resolve());
    expect(await downloadText('a.json', '{}')).toBe(true);
    stub(() => Promise.reject(new DOMException('canceled', 'AbortError')));
    expect(await downloadText('a.json', '{}')).toBe(false);
  });
});
