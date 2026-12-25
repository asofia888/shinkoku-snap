import { describe, expect, it } from 'vitest';
import { guessCategory } from './categories';

describe('guessCategory', () => {
  it.each([
    ['JR東日本 新幹線', 'travel'],
    ['ANA 羽田-福岡', 'travel'],
    ['ETC利用 首都高', 'travel'],
    ['ENEOS セルフ給油', 'vehicle'],
    ['ドコモ 携帯電話料金', 'communication'],
    ['au 携帯料金', 'communication'],
    ['ﾔﾏﾄｳﾝﾕ', 'shipping'],
    ['ＡＭＡＺＯＮ．ＣＯ．ＪＰ', 'supplies'],
    ['PCデポ', 'supplies'],
    ['スターバックス 渋谷店', 'meeting'],
    ['居酒屋 打ち合わせ', 'entertainment'],
    ['東京ガス', 'utilities'],
    ['Udemy 講座', 'training'],
    ['商工会 年会費', 'dues'],
    ['Google Ads', 'advertising'],
    ['クラウドワークス', 'outsourcing'],
    ['さくらのクラウド', 'communication'],
    ['Adobe', 'communication'],
    ['OPENAI *CHATGPT', 'communication'],
    ['Google Workspace', 'communication'],
  ])('%s → %s', (desc, id) => {
    expect(guessCategory(desc, 'expense')).toBe(id);
  });

  it.each([
    ['Panasonic ドライヤー', 'travel'],
    ['Sketch サブスク', 'travel'],
    ['Google Analytics', 'travel'],
    ['ガスト 昼食', 'utilities'],
    ['ニトリ バスタオル', 'travel'],
    ['Adobe downloads', 'advertising'],
  ])('英単語の一部などに誤って一致しない: %s(%s ではない)', (desc, wrong) => {
    expect(guessCategory(desc, 'expense')).not.toBe(wrong);
  });

  it('該当がなければ雑費・売上', () => {
    expect(guessCategory('不明な支払い', 'expense')).toBe('misc');
    expect(guessCategory('(株)テックラボ 業務委託報酬', 'income')).toBe('sales');
  });
});
