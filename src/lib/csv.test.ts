import { afterEach, describe, expect, it, vi } from 'vitest';
import { tx } from '../test/factory';
import { defaultAmountMode, downloadText, excludeDuplicates, parseCsv, rowKey, rowType, splitRefunds } from './csv';

describe('parseCsv', () => {
  it('日付・摘要・金額の列を推測する', () => {
    expect(parseCsv('日付,摘要,金額\n2026/4/1,JR東日本,-1200\n')).toMatchObject({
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

describe('金額の列', () => {
  const amounts = (csv: string, col?: number) => parseCsv(csv, col).rows.map((r) => r.amount);

  it('金額より前に伝票番号の列があっても、見出しの「金額」の列を読む', () => {
    const r = parseCsv('取引日,伝票番号,内容,金額\n2026/04/01,10023,文具店,5500\n');
    expect(r.rows).toEqual([{ date: '2026-04-01', description: '文具店', amount: 5500 }]);
    expect(r.amountColumn).toBe(3);
    expect(r.amountColumns.map((c) => c.index)).toEqual([3]);
  });

  it('利用金額と手数料込みの総額があれば、利用金額を読む', () => {
    expect(amounts('利用日,店名,支払総額,支払手数料,利用金額\n2026/04/01,A店,5100,100,5000\n')).toEqual([5000]);
  });

  it('「税込金額」も金額の列として読み、途中の小計の行は見出しとみなさない', () => {
    expect(amounts('日付,番号,店名,税込金額\n2026/04/01,1,A店,5000\n小計金額,,,\n2026/04/02,2,B店,3000\n')).toEqual([5000, 3000]);
  });

  it('金額の見出しがなければ、番号・回数の列を除いて推測する', () => {
    expect(amounts('日付,会員番号,回数,お店,円\n2026/04/01,12345,1,A店,5000\n')).toEqual([5000]);
  });

  it('見出しがない明細は、候補から選んだ列を読める', () => {
    const csv = '2026/04/01,10023,文具店,5500\n2026/04/02,10024,書店,1200\n';
    const r = parseCsv(csv);
    expect(r.amountColumn).toBeNull();
    expect(r.amountColumns).toEqual([
      { index: 1, label: '2列目(例: 10023)' },
      { index: 3, label: '4列目(例: 5500)' },
    ]);
    expect(amounts(csv, 3)).toEqual([5500, 1200]);
  });

  it('0で始まる番号や別の日付の列(8桁)を金額と読まない', () => {
    expect(amounts('20260401,20260527,00123,A店,5000\n')).toEqual([5000]);
  });

  it('金額が空欄の行は、別の列の数字で埋めずに件数を知らせる', () => {
    const r = parseCsv('日付,内容,金額,ポイント\n2026/04/01,A店,5000,50\n2026/04/02,B店,,30\n');
    expect(r.rows).toHaveLength(1);
    expect(r.skipped).toBe(1);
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

  it('取り込んだ取引は、摘要・金額・日付を編集しても再取込で重複と判定する', () => {
    const row = { date: '2026-04-01', description: 'アマゾン', amount: -3000 };
    const edited = tx({ date: '2026-04-02', amount: 2500, description: 'マウス', importKey: rowKey(row) });
    expect(excludeDuplicates([row], [edited])).toEqual({ fresh: [], duplicates: 1, similar: [] });
    // 同じ明細が2行あれば、1行は新しい取引
    expect(excludeDuplicates([row, row], [edited]).fresh).toHaveLength(1);
  });

  it('キーのない取引と日付・金額だけが同じ行は、除かずに知らせる', () => {
    const row = { date: '2026-04-01', description: 'アマゾン', amount: -3000 };
    const r = excludeDuplicates([row, row], [tx({ date: '2026-04-01', amount: 3000, description: 'マウス' })]);
    expect(r.fresh).toHaveLength(2);
    expect(r.similar).toEqual([row]);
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
