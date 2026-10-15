export type TxType = 'income' | 'expense';

/** pending: 未仕分け / business: 事業(計上) / private: 対象外(プライベート) */
export type TxStatus = 'pending' | 'business' | 'private';

export interface Transaction {
  id: string;
  /** YYYY-MM-DD */
  date: string;
  description: string;
  /** 正の金額(円) */
  amount: number;
  type: TxType;
  /** 勘定科目ID (data/categories.ts) */
  category: string;
  status: TxStatus;
  /** 家事按分: 事業利用割合(%) 1-100。経費のみ有効 */
  businessRatio: number;
  memo?: string;
  createdAt: number;
  /** 10万円以上の機材などを資産として計上する場合の減価償却の方法(経費のみ) */
  asset?: Asset;
  /** 消費税の税区分。未設定なら勘定科目から推定する */
  taxClass?: TaxClass;
  /** インボイス(適格請求書)のない仕入れ(免税事業者からの仕入れなど)。一般課税の経費のみ */
  noInvoice?: boolean;
}

/**
 * std: 標準税率10%
 * food: 軽減税率の飲食料品(8%。2027年4月〜2029年3月は1%)
 * news: 軽減税率の新聞(8%)
 * none: 対象外(非課税・不課税・免税)
 */
export type TaxClass = 'std' | 'food' | 'news' | 'none';

export const TAX_CLASS_LABEL: Record<TaxClass, string> = {
  std: '10%',
  food: '軽減(飲食料品)',
  news: '軽減(新聞)',
  none: '対象外',
};

/**
 * small: 少額減価償却資産の特例(青色申告・30万円未満。購入年に全額)
 * lump: 一括償却資産(20万円未満。3年で均等)
 * straight: 定額法(耐用年数で按分)
 * declining: 定率法(200%定率法。税務署への届出が必要)
 */
export type AssetMethod = 'small' | 'lump' | 'straight' | 'declining';

export interface Asset {
  method: AssetMethod;
  /** 耐用年数(定額法・定率法で使用) */
  usefulLife: number;
}

export const ASSET_METHOD_LABEL: Record<AssetMethod, string> = {
  small: '少額減価償却資産',
  lump: '一括償却資産(3年)',
  straight: '定額法',
  declining: '定率法',
};

/** 「定額法4年」のような表示 */
export function assetLabel(asset: Asset): string {
  const usesLife = asset.method === 'straight' || asset.method === 'declining';
  return `${ASSET_METHOD_LABEL[asset.method]}${usesLife ? `${asset.usefulLife}年` : ''}`;
}

/**
 * 記帳と提出の方法。控除額は年分によって変わる(lib/tax.ts の blueDeductionLimit)。
 * blue75: 複式簿記+e-Tax+優良な電子帳簿(または電子取引データの保存)
 * blue65: 複式簿記+e-Tax
 * blue55: 複式簿記+紙で提出
 * blue10: 簡易簿記
 */
export type FilingType = 'blue75' | 'blue65' | 'blue55' | 'blue10' | 'white';

export const FILING_TYPES: FilingType[] = ['blue75', 'blue65', 'blue55', 'blue10', 'white'];

/** 消費税の計算方法。special は2割特例(令和8年分まで)・3割特例(令和9・10年分) */
export type ConsumptionTaxMethod = 'special' | 'simplified' | 'general';

/** 貸借対照表の科目ごとの残高 */
export interface BalanceItems {
  cash: number;
  deposits: number;
  receivables: number;
  inventory: number;
  otherAssets: number;
  payables: number;
  accrued: number;
  loans: number;
  otherLiabilities: number;
}

export const BALANCE_ASSET_KEYS = ['cash', 'deposits', 'receivables', 'inventory', 'otherAssets'] as const;
export const BALANCE_LIABILITY_KEYS = ['payables', 'accrued', 'loans', 'otherLiabilities'] as const;

export const BALANCE_LABEL: Record<keyof BalanceItems, string> = {
  cash: '現金',
  deposits: '預金',
  receivables: '売掛金',
  inventory: '棚卸資産(商品の在庫)',
  otherAssets: 'その他の資産',
  payables: '買掛金',
  accrued: '未払金',
  loans: '借入金',
  otherLiabilities: 'その他の負債',
};

export const EMPTY_BALANCE: BalanceItems = {
  cash: 0,
  deposits: 0,
  receivables: 0,
  inventory: 0,
  otherAssets: 0,
  payables: 0,
  accrued: 0,
  loans: 0,
  otherLiabilities: 0,
};

/** 年分ごとの期首・期末残高 */
export interface YearBalances {
  opening: BalanceItems;
  closing: BalanceItems;
}

export interface Settings {
  filingType: FilingType;
  /** 社会保険料控除(国民年金・国保などの支払額) */
  socialInsurance: number;
  /** 小規模企業共済等掛金控除(iDeCo等) */
  ideco: number;
  /** 生命保険料控除(計算済みの控除額・最大12万円) */
  lifeInsurance: number;
  /** 年間に支払った医療費(控除額は自動計算) */
  medical: number;
  /** 寄附金(ふるさと納税など・控除額は自動計算) */
  donation: number;
  /** 配偶者控除・配偶者特別控除を受ける(生計を一にする配偶者がいる) */
  spouse: boolean;
  /** 配偶者の合計所得金額 */
  spouseIncome: number;
  /** 配偶者が70歳以上(老人控除対象配偶者) */
  spouseElderly: boolean;
  /** 一般扶養親族の人数(16〜18歳・23〜69歳) */
  dependents: number;
  /** 特定扶養親族の人数(19〜22歳) */
  dependentsSpecial: number;
  /** 特定親族(19〜22歳で所得が扶養の上限を超える親族)それぞれの合計所得金額 */
  specificRelativeIncomes: number[];
  /** 老人扶養親族の人数(70歳以上・同居老親等以外) */
  dependentsElderly: number;
  /** 同居老親等の人数(70歳以上の父母・祖父母で同居) */
  dependentsElderlyCohabiting: number;
  /** その他の所得控除(寡婦・障害者控除など) */
  otherDeductions: number;
  /** 源泉徴収税額の合計(報酬から天引きされた税金) */
  withholding: number;
  /** 給与の収入金額(源泉徴収票の「支払金額」。会社員の副業など) */
  salaryRevenue: number;
  /** 給与の源泉徴収税額(源泉徴収票の「源泉徴収税額」) */
  salaryWithholding: number;
  /** 不動産所得の収入金額・必要経費 */
  realEstateRevenue: number;
  realEstateExpenses: number;
  /** 雑所得(公的年金以外)の収入金額・必要経費 */
  miscRevenue: number;
  miscExpenses: number;
  /** 上場株式等の譲渡所得等の金額(損失はマイナス) */
  stockGains: number;
  /** 上場株式等の配当所得(申告分離課税で申告する額) */
  stockDividends: number;
  /** 上場株式等で源泉徴収された所得税(復興特別所得税を含む) */
  stockWithheld: number;
  /** 消費税の課税事業者(インボイス登録または2年前の課税売上高が1,000万円超) */
  ctTaxable: boolean;
  ctMethod: ConsumptionTaxMethod;
  /** 簡易課税の事業区分(1〜6) */
  ctSimplifiedType: number;
  /** 年分("2026" など)ごとの期首・期末残高 */
  balances: Record<string, YearBalances>;
  /** AIによる勘定科目の自動判定を使う(オンの場合、取引の摘要のみ外部APIに送信。既定はオフ) */
  aiCategorization: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  // 青色申告は事前の承認申請が必要なため、初期値は白色申告にする
  filingType: 'white',
  socialInsurance: 0,
  ideco: 0,
  lifeInsurance: 0,
  medical: 0,
  donation: 0,
  spouse: false,
  spouseIncome: 0,
  spouseElderly: false,
  dependents: 0,
  dependentsSpecial: 0,
  dependentsElderly: 0,
  dependentsElderlyCohabiting: 0,
  specificRelativeIncomes: [],
  otherDeductions: 0,
  withholding: 0,
  salaryRevenue: 0,
  salaryWithholding: 0,
  realEstateRevenue: 0,
  realEstateExpenses: 0,
  miscRevenue: 0,
  miscExpenses: 0,
  stockGains: 0,
  stockDividends: 0,
  stockWithheld: 0,
  ctTaxable: false,
  ctMethod: 'special',
  ctSimplifiedType: 5,
  balances: {},
  aiCategorization: false,
};

export const FILING_LABEL: Record<FilingType, string> = {
  blue75: '青色申告(複式簿記+e-Tax+優良な電子帳簿)',
  blue65: '青色申告(複式簿記+e-Tax)',
  blue55: '青色申告(複式簿記+紙で提出)',
  blue10: '青色申告(簡易簿記)',
  white: '白色申告',
};
