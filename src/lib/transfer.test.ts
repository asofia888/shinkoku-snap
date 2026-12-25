import { describe, expect, it } from 'vitest';
import { transferWarning } from './transfer';

describe('transferWarning', () => {
  it.each(['ﾐﾂｲｽﾐﾄﾓｶ-ﾄﾞ', 'ラクテンカード', '楽天カードサービス', '口座振替 ｱﾒﾂｸｽ', 'ﾋﾞﾕ-ｶ-ﾄﾞ', 'dカード', 'JCB', 'カード引落'])(
    'カードの引き落とし: %s',
    (d) => expect(transferWarning(d, 'expense')).toContain('クレジットカード'),
  );

  it.each(['ATM 引出', 'ｺﾝﾋﾞﾆATM', 'カード引出し', '現金引出'])('ATM: %s', (d) =>
    expect(transferWarning(d, 'expense')).toContain('ATM'),
  );

  it('収入: ATMの入金・口座間の振替は警告し、カード会社からの入金(売上の決済代金)は警告しない', () => {
    expect(transferWarning('ATM 入金', 'income')).toContain('ATM');
    expect(transferWarning('口座間振替', 'income')).toContain('自分の口座');
    expect(transferWarning('ﾐﾂｲｽﾐﾄﾓｶ-ﾄﾞ', 'income')).toBeNull();
  });

  it.each([
    'ATM手数料',
    '楽天カード 年会費',
    'SDカード 64GB',
    'ギフトカード',
    '名刺カード印刷',
    '口座振替 東京電力',
    '振込手数料',
    '引き出し 収納',
    'Amazon.co.jp',
    'TREATMENT サロン',
  ])('実際の支払いは null: %s', (d) => expect(transferWarning(d, 'expense')).toBeNull());
});
