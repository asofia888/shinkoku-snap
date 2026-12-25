import { TxType } from '../types';

/**
 * 経費や売上ではなく「お金の移動」にすぎない明細(カードの引き落とし・ATM・口座間の振替)を摘要から見分ける。
 * 銀行明細とカード明細の両方を取り込むと、カードの引き落としが二重計上になるため。
 */

/** 半角カナ→全角、銀行明細の「ｶ-ﾄﾞ」の長音のハイフン→「ー」、空白を除いて小文字にそろえる */
function normalize(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s/g, '')
    .replace(/([ァ-ヶー])[-‐−–—]/g, '$1ー');
}

// 銀行明細では小さい「ュ」「ィ」が大きい「ユ」「イ」になる
const CARD =
  /カード(引落|引き落|代金|支払|利用代金)|クレジットカード|(三井住友|ミツイスミトモ|楽天|ラクテン|ビュー|ビユー|エポス|イオン|セゾン|オリコ|ライフ|paypay|ペイペイ|(?<![a-z0-9])d)カード|クレデ[ィイ]セゾン|ニコス|(?<![a-z0-9])jcb(?![a-z0-9])|ジェーシービー|ジエーシービー|アメックス|アメツクス|アメリカンエキスプレス|アメリカン・エキスプレス|(?<![a-z])amex(?![a-z])|ダイナース/;
const ATM = /(?<![a-z0-9])atm(?![a-z])|現金引|預金引|カード引出|カード引き出/;
const OWN_ACCOUNT = /口座間|資金移動|自己口座|本人口座|定期預金|定期積金/;
// 手数料・年会費などは実際の費用
const REAL_COST = /手数料|年会費|決済|利息/;

const CARD_MESSAGE =
  'クレジットカードの引き落としのようです。カード明細も取り込んでいる場合、計上すると経費が二重になります。「対象外」にして、経費はカード明細の1件ごとに計上してください。';
const ATM_MESSAGE =
  'ATMでの現金の出し入れのようです。お金の移動なので、経費や売上になりません。現金で払った経費は、支払いごとに追加してください。';
const OWN_ACCOUNT_MESSAGE = '自分の口座の間でのお金の移動のようです。経費や売上になりません。';

/** お金の移動の可能性がある明細なら、その理由の案内。該当しなければ null */
export function transferWarning(description: string, type: TxType): string | null {
  const text = normalize(description);
  if (REAL_COST.test(text)) return null;
  if (ATM.test(text)) return ATM_MESSAGE;
  // カード会社からの入金は売上の決済代金のことがあるため、支出だけを対象にする
  if (type === 'expense' && CARD.test(text)) return CARD_MESSAGE;
  if (OWN_ACCOUNT.test(text)) return OWN_ACCOUNT_MESSAGE;
  return null;
}
