import { TxType } from '../types';

export interface Category {
  id: string;
  label: string;
  type: TxType;
  /** 摘要からの自動判定に使うキーワード(小文字) */
  keywords: string[];
}

export const CATEGORIES: Category[] = [
  // ── 収入 ──────────────────────────────
  { id: 'sales', label: '売上', type: 'income', keywords: ['売上', '報酬', '請求', '振込', '入金'] },
  { id: 'misc_income', label: '雑収入', type: 'income', keywords: ['ポイント', 'キャッシュバック', '還元'] },

  // ── 経費 ──────────────────────────────
  { id: 'purchases', label: '仕入高', type: 'expense', keywords: ['仕入', '卸'] },
  {
    id: 'travel',
    label: '旅費交通費',
    type: 'expense',
    keywords: ['jr', 'ジェイアール', 'メトロ', '地下鉄', '鉄道', 'タクシー', 'suica', 'pasmo', 'スイカ', '新幹線', '航空', 'ana', 'jal', 'ホテル', '宿泊', 'バス', '高速', 'etc', '駐車', 'ガソリン', 'eneos', '出光'],
  },
  {
    id: 'communication',
    label: '通信費',
    type: 'expense',
    keywords: ['docomo', 'ドコモ', 'au ', 'kddi', 'ソフトバンク', 'softbank', '楽天モバイル', 'ahamo', 'povo', 'wi-fi', 'wifi', 'ocn', 'nuro', 'プロバイダ', 'サーバ', 'さくらインターネット', 'aws', 'クラウド', 'ドメイン', '切手', '郵便'],
  },
  {
    id: 'supplies',
    label: '消耗品費',
    type: 'expense',
    keywords: ['amazon', 'アマゾン', 'ヨドバシ', 'ビック', '文具', '事務', 'ダイソー', 'セリア', '100均', 'ホームセンター', 'コクヨ', 'インク', '用紙', 'pc', 'パソコン', 'マウス', 'ケーブル', '電池'],
  },
  {
    id: 'entertainment',
    label: '接待交際費',
    type: 'expense',
    keywords: ['居酒屋', 'レストラン', '寿司', '焼肉', '料理', 'ダイニング', '会食', '懇親', '手土産', '贈答', 'ギフト', 'カフェ', '喫茶', 'スターバックス', 'ドトール', 'タリーズ', '飲食'],
  },
  { id: 'utilities', label: '水道光熱費', type: 'expense', keywords: ['電力', '電気', 'ガス', '水道', 'でんき'] },
  { id: 'rent', label: '地代家賃', type: 'expense', keywords: ['家賃', '賃料', '不動産', 'レンタルオフィス', 'コワーキング', '管理費'] },
  { id: 'advertising', label: '広告宣伝費', type: 'expense', keywords: ['広告', 'ads', 'リスティング', 'チラシ', '宣伝', 'プロモーション'] },
  { id: 'outsourcing', label: '外注工賃', type: 'expense', keywords: ['外注', '業務委託', 'ランサーズ', 'クラウドワークス', 'ココナラ', 'デザイン料'] },
  { id: 'fees', label: '支払手数料', type: 'expense', keywords: ['手数料', 'paypal', 'stripe', '振込料', '決済'] },
  { id: 'books', label: '新聞図書費', type: 'expense', keywords: ['書店', '書籍', 'kindle', 'ブック', '本屋', '新聞', '雑誌', '紀伊國屋', 'ジュンク', '有隣堂'] },
  { id: 'shipping', label: '荷造運賃', type: 'expense', keywords: ['ヤマト', '佐川', 'ゆうパック', '宅急便', '運送', '配送', 'メルカリ便', '梱包'] },
  { id: 'taxes_dues', label: '租税公課', type: 'expense', keywords: ['印紙', '事業税', '固定資産税', '組合費', '会費'] },
  { id: 'insurance', label: '損害保険料', type: 'expense', keywords: ['損保', '火災保険', '賠償'] },
  { id: 'repairs', label: '修繕費', type: 'expense', keywords: ['修理', '修繕', 'リペア'] },
  { id: 'welfare', label: '福利厚生費', type: 'expense', keywords: ['健康診断', '常備薬'] },
  { id: 'depreciation', label: '減価償却費', type: 'expense', keywords: [] },
  { id: 'interest', label: '利子割引料', type: 'expense', keywords: ['利息', '借入'] },
  { id: 'misc', label: '雑費', type: 'expense', keywords: [] },
];

export const INCOME_CATEGORIES = CATEGORIES.filter((c) => c.type === 'income');
export const EXPENSE_CATEGORIES = CATEGORIES.filter((c) => c.type === 'expense');

const byId = new Map(CATEGORIES.map((c) => [c.id, c]));

export function categoryLabel(id: string): string {
  return byId.get(id)?.label ?? id;
}

export function categoriesOf(type: TxType): Category[] {
  return type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
}

/** 摘要のテキストから勘定科目をAI風に自動判定する */
export function guessCategory(description: string, type: TxType): string {
  const text = description.toLowerCase();
  for (const c of CATEGORIES) {
    if (c.type !== type) continue;
    if (c.keywords.some((k) => text.includes(k))) return c.id;
  }
  return type === 'income' ? 'sales' : 'misc';
}
