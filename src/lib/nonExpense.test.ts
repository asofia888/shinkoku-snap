import { describe, expect, it } from 'vitest';
import { nonExpenseWarning } from './nonExpense';

describe('nonExpenseWarning', () => {
  it.each([
    ['国民年金保険料', '社会保険料控除'],
    ['ｺｸﾐﾝﾈﾝｷﾝ', '社会保険料控除'],
    ['国保 新宿区', '社会保険料控除'],
    ['住民税 第1期', '住民税は経費になりません'],
    ['ｼﾞﾕｳﾐﾝｾﾞｲ', '住民税は経費になりません'],
    ['所得税 予定納税 第1期', '予定納税額'],
    ['さとふる ふるさと納税', '寄附金控除'],
    ['日本生命 保険料', '生命保険料控除'],
    ['ﾆﾂﾎﾟﾝｾｲﾒｲ', '生命保険料控除'],
    ['iDeCo 掛金', '小規模企業共済等掛金控除'],
    ['〇〇歯科クリニック', '医療費控除'],
    ['駐車違反 反則金', '経費になりません'],
  ])('%s', (desc, expected) => {
    expect(nonExpenseWarning(desc)).toContain(expected);
  });

  it('生命保険・地震保険は、控除額ではなく支払った保険料の入力を案内する', () => {
    expect(nonExpenseWarning('日本生命 保険料')).toContain('区分ごとに支払った保険料を入力');
    const quake = nonExpenseWarning('地震保険 自宅');
    expect(quake).toContain('「支払った地震保険料」に支払額を入力');
    expect(quake).not.toContain('その他の所得控除');
  });

  it.each(['JR東日本 新幹線', '全国保証 家賃保証料', '事業税 第1期', 'さくらインターネット', '火災保険(事務所)'])(
    '経費になりうるものは null: %s',
    (desc) => {
      expect(nonExpenseWarning(desc)).toBeNull();
    },
  );
});
