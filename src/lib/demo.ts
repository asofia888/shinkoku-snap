import { Transaction, TxStatus, TxType, YearSettings } from '../types';
import { guessCategory } from '../data/categories';
import { uid } from './format';
import { withholdingTaxOf } from './withholding';

function mk(
  date: string,
  description: string,
  amount: number,
  type: TxType,
  category: string,
  status: TxStatus,
  businessRatio = 100,
): Transaction {
  return { id: uid(), date, description, amount, type, category, status, businessRatio, createdAt: Date.now() };
}

/** 源泉徴収された報酬(額面で計上し、源泉徴収税額を記録する) */
function withheld(date: string, description: string, gross: number): Transaction {
  return { ...mk(date, description, gross, 'income', 'sales', 'business'), withholding: withholdingTaxOf(gross) };
}

/** サンプルの設定のうち、まだ入力していない(0円の)項目だけを返す。入力済みの金額は上書きしない */
export function unsetOnly(sample: Partial<YearSettings>, current: YearSettings): Partial<YearSettings> {
  return Object.fromEntries(
    Object.entries(sample).filter(([k]) => current[k as keyof YearSettings] === 0),
  ) as Partial<YearSettings>;
}

/** 動作確認用のサンプルデータ(1〜6月の取引+未仕分け数件) */
export function makeDemoData(year: number): { transactions: Transaction[]; settings: Partial<YearSettings> } {
  const y = year;
  const txs: Transaction[] = [];
  const salesByMonth = [550_000, 620_000, 480_000, 660_000, 590_000, 640_000];

  salesByMonth.forEach((amt, i) => {
    const m = String(i + 1).padStart(2, '0');
    txs.push(withheld(`${y}-${m}-25`, `(株)テックラボ 業務委託報酬 ${i + 1}月分`, amt));
    txs.push(mk(`${y}-${m}-27`, '自宅家賃(事務所兼用)', 130_000, 'expense', 'rent', 'business', 50));
    txs.push(mk(`${y}-${m}-10`, 'ドコモ 携帯電話料金', 8_800, 'expense', 'communication', 'business', 80));
    txs.push(mk(`${y}-${m}-15`, '東京電力 電気料金', 11_500, 'expense', 'utilities', 'business', 30));
  });

  txs.push(
    mk(`${y}-01-09`, 'ヨドバシカメラ モニター購入', 42_800, 'expense', 'supplies', 'business'),
    mk(`${y}-02-03`, 'JR東日本 新幹線(東京-大阪) 打合せ', 28_460, 'expense', 'travel', 'business'),
    mk(`${y}-02-03`, '居酒屋つばき クライアント会食', 14_200, 'expense', 'entertainment', 'business'),
    mk(`${y}-03-12`, '技術評論社 技術書3冊', 9_240, 'expense', 'books', 'business'),
    mk(`${y}-03-30`, 'ランサーズ ロゴデザイン外注', 33_000, 'expense', 'outsourcing', 'business'),
    mk(`${y}-04-08`, 'Amazon.co.jp プリンタインク・コピー用紙', 6_980, 'expense', 'supplies', 'business'),
    mk(`${y}-04-21`, 'さくらインターネット サーバー年額', 15_180, 'expense', 'communication', 'business'),
    mk(`${y}-05-13`, 'Google広告 リスティング費用', 22_000, 'expense', 'advertising', 'business'),
    mk(`${y}-05-29`, 'ヤマト運輸 納品物発送', 1_850, 'expense', 'shipping', 'business'),
  );

  // 未仕分け(スワイプ体験用)
  const pend = (date: string, desc: string, amount: number, type: TxType = 'expense') =>
    mk(date, desc, amount, type, guessCategory(desc, type), 'pending');
  txs.push(
    pend(`${y}-06-01`, 'スターバックス 渋谷店', 1_180),
    pend(`${y}-06-02`, 'Amazon.co.jp ワイヤレスマウス', 3_480),
    pend(`${y}-06-03`, 'JR東日本 モバイルSuicaチャージ', 5_000),
    pend(`${y}-06-04`, 'Netflix 月額料金', 1_590),
    pend(`${y}-06-05`, '紀伊國屋書店 新宿本店', 4_620),
    pend(`${y}-06-06`, 'セブンイレブン 飲料・昼食', 980),
    pend(`${y}-06-08`, '振込 カ)デザインオフィス', 89_790, 'income'), // 額面10万円から源泉徴収された入金
    pend(`${y}-06-09`, 'ENEOS セルフ給油', 6_200),
    pend(`${y}-06-10`, 'ダイソー 収納用品', 770),
  );

  return {
    transactions: txs,
    settings: {
      socialInsurance: 480_000,
    },
  };
}
