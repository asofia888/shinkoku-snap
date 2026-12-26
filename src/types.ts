export type TxType = 'income' | 'expense';

/** pending: 未仕分け / business: 事業(計上) / private: 対象外(プライベート) */
export type TxStatus = 'pending' | 'business' | 'private';

export interface Transaction {
  id: string;
  /** 発生日(YYYY-MM-DD)。売上は納品・サービスの提供を終えた日。この日付の年分に計上する */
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
  /** 源泉徴収税額(収入のみ)。amount は源泉徴収される前の額面 */
  withholding?: number;
  /** 入金日(収入のみ。YYYY-MM-DD)。銀行明細から取り込むと、発生日を直しても入金日はここに残る */
  paidDate?: string;
  /** CSVから取り込んだときの明細の行(日付|金額|摘要)。編集しても変えず、再取込の重複判定に使う */
  importKey?: string;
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
 * small: 少額減価償却資産の特例(青色申告・30万円未満。2026年4月以後の取得は40万円未満。購入年に全額)
 * lump: 一括償却資産(20万円未満。3年で均等)
 * straight: 定額法(耐用年数で按分)
 * declining: 定率法(200%定率法。税務署への届出が必要)
 */
export type AssetMethod = 'small' | 'lump' | 'straight' | 'declining';

export interface Asset {
  method: AssetMethod;
  /** 耐用年数(定額法・定率法で使用。中古資産は簡便法で計算した年数) */
  usefulLife: number;
  /**
   * 除却(廃棄)・売却した日。その月までの償却費を計上し、
   * 除却なら未償却残高を固定資産除却損に、売却なら譲渡所得の計算に回す(このアプリでは計算しない)
   */
  disposal?: { date: string; kind: 'scrap' | 'sale' };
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

/** 国民健康保険料の区分: 医療分・後期高齢者支援金分・介護分・子ども・子育て支援金分 */
export const NHI_PARTS = ['medical', 'support', 'care', 'child'] as const;
export type NhiPart = (typeof NHI_PARTS)[number];

export const NHI_PART_LABEL: Record<NhiPart, string> = {
  medical: '医療分',
  support: '後期高齢者支援金分',
  care: '介護分(40〜64歳)',
  child: '子ども・子育て支援金分',
};

/** 市区町村の料率 */
export interface NhiRate {
  /** 所得割(%) */
  rate: number;
  /** 均等割(1人あたり・円) */
  perCapita: number;
  /** 平等割(1世帯あたり・円) */
  perHousehold: number;
}

export type NhiRates = Record<NhiPart, NhiRate>;

export type NhiAge = 'preschool' | 'under18' | 'adult' | 'care';

export const NHI_AGE_LABEL: Record<NhiAge, string> = {
  preschool: '未就学児',
  under18: '小学生〜18歳になる年度末まで',
  adult: '18〜39歳・65〜74歳',
  care: '40〜64歳',
};

/** familyWorker: 事業専従者として受け取った給与(軽減の判定では所得に含めない) */
export type NhiIncomeType = 'none' | 'salary' | 'familyWorker' | 'other';

export const NHI_INCOME_LABEL: Record<NhiIncomeType, string> = {
  none: '所得なし',
  salary: '給与・年金の所得がある',
  familyWorker: '専従者給与だけがある',
  other: 'その他の所得がある',
};

export interface NhiMember {
  age: NhiAge;
  incomeType: NhiIncomeType;
  /** 合計所得金額 */
  income: number;
}

export interface NhiSettings {
  /** 国民健康保険に加入している */
  enabled: boolean;
  /** 本人が40〜64歳 */
  selfCare: boolean;
  /** 本人以外の加入者 */
  members: NhiMember[];
  rates: NhiRates;
}

const NO_NHI_RATE: NhiRate = { rate: 0, perCapita: 0, perHousehold: 0 };

export const DEFAULT_NHI: NhiSettings = {
  enabled: false,
  selfCare: false,
  members: [],
  rates: { medical: NO_NHI_RATE, support: NO_NHI_RATE, care: NO_NHI_RATE, child: NO_NHI_RATE },
};

/** 年分ごとの設定(申告区分・所得・控除・消費税など) */
export interface YearSettings {
  filingType: FilingType;
  /** 社会保険料控除(国民年金・国保などの支払額) */
  socialInsurance: number;
  /** 小規模企業共済等掛金控除(iDeCo等) */
  ideco: number;
  /**
   * 以前のバージョンで入力した生命保険料控除の額(計算済みの控除額・最大12万円)。
   * 支払保険料(lifeNewGeneral など)の入力があればそちらから計算し、これは使わない
   */
  lifeInsurance: number;
  /** 支払った生命保険料(年額)。新契約は2012年1月1日以後、旧契約は2011年12月31日以前の契約 */
  lifeNewGeneral: number;
  lifeOldGeneral: number;
  /** 介護医療保険料(新契約のみ) */
  lifeCare: number;
  lifeNewPension: number;
  lifeOldPension: number;
  /** 支払った地震保険料(控除額は自動計算。所得税は最大5万円・住民税は半額で最大2.5万円) */
  earthquakeInsurance: number;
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
  /** 16歳未満の扶養親族の人数(扶養控除はないが、住民税の非課税限度額と令和6年分の定額減税の人数に入る) */
  dependentsUnder16: number;
  /** その他の所得控除(寡婦・障害者控除など) */
  otherDeductions: number;
  /** 住宅借入金等特別控除額(計算明細書で計算した額。所得税から引ききれない分は住民税から) */
  housingLoanCredit: number;
  /** 前年から繰り越された純損失の金額(青色申告の年に生じたもの・3年以内) */
  carriedLoss: number;
  /** 前年から繰り越された上場株式等の譲渡損失の金額(3年以内) */
  carriedStockLoss: number;
  /** 個人事業税の税率(%)。業種により5・4・3、法定業種に当たらなければ0 */
  businessTaxRate: number;
  /** 配偶者が事業専従者(配偶者控除・配偶者特別控除の対象外になる) */
  familySpouseWorker: boolean;
  /** 配偶者以外の事業専従者の人数 */
  familyWorkers: number;
  /** 取引に入力していない報酬の源泉徴収税額(取引ごとの源泉徴収税額は自動で集計する) */
  withholding: number;
  /** 予定納税額(第1期・第2期の合計) */
  prepaidTax: number;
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
  /** 上場株式等で源泉徴収された住民税(配当割額・株式等譲渡所得割額) */
  stockResidentWithheld: number;
  /** 消費税の課税事業者(インボイス登録または2年前の課税売上高が1,000万円超) */
  ctTaxable: boolean;
  ctMethod: ConsumptionTaxMethod;
  /** 簡易課税の事業区分(1〜6) */
  ctSimplifiedType: number;
  /** 2年前(基準期間)の事業の収入金額。0なら登録済みの取引から集計する(アプリに取引がない年のため) */
  baseYearRevenue: number;
  /** 国民健康保険料の概算 */
  nhi: NhiSettings;
}

/** ある年分の計算に使う設定(その年分の設定+すべての年分で共通の設定) */
export interface Settings extends YearSettings {
  /** 年分("2026" など)ごとの期首・期末残高 */
  balances: Record<string, YearBalances>;
  /** AIによる勘定科目の自動判定を使う(オンの場合、取引の摘要のみ外部APIに送信。既定はオフ) */
  aiCategorization: boolean;
}

/**
 * 設定のない年分を表示するとき、近い年分から引き継ぐ項目(申告区分・家族・消費税の届出など、毎年変わりにくいもの)。
 * 金額は年分ごとに異なるため引き継がない(国民健康保険は、加入者と料率を引き継ぎ、加入者の所得は0円にする)。
 */
export const CARRY_OVER_KEYS = [
  'filingType',
  'spouse',
  'spouseElderly',
  'dependents',
  'dependentsSpecial',
  'dependentsElderly',
  'dependentsElderlyCohabiting',
  'dependentsUnder16',
  'ctTaxable',
  'ctMethod',
  'ctSimplifiedType',
  'businessTaxRate',
  'familySpouseWorker',
  'familyWorkers',
  'nhi',
] as const satisfies readonly (keyof YearSettings)[];

export const DEFAULT_YEAR_SETTINGS: YearSettings = {
  // 青色申告は事前の承認申請が必要なため、初期値は白色申告にする
  filingType: 'white',
  socialInsurance: 0,
  ideco: 0,
  lifeInsurance: 0,
  lifeNewGeneral: 0,
  lifeOldGeneral: 0,
  lifeCare: 0,
  lifeNewPension: 0,
  lifeOldPension: 0,
  earthquakeInsurance: 0,
  medical: 0,
  donation: 0,
  spouse: false,
  spouseIncome: 0,
  spouseElderly: false,
  dependents: 0,
  dependentsSpecial: 0,
  dependentsElderly: 0,
  dependentsElderlyCohabiting: 0,
  dependentsUnder16: 0,
  specificRelativeIncomes: [],
  otherDeductions: 0,
  housingLoanCredit: 0,
  carriedLoss: 0,
  carriedStockLoss: 0,
  businessTaxRate: 5,
  familySpouseWorker: false,
  familyWorkers: 0,
  withholding: 0,
  prepaidTax: 0,
  salaryRevenue: 0,
  salaryWithholding: 0,
  realEstateRevenue: 0,
  realEstateExpenses: 0,
  miscRevenue: 0,
  miscExpenses: 0,
  stockGains: 0,
  stockDividends: 0,
  stockWithheld: 0,
  stockResidentWithheld: 0,
  ctTaxable: false,
  ctMethod: 'special',
  ctSimplifiedType: 5,
  baseYearRevenue: 0,
  nhi: DEFAULT_NHI,
};

export const DEFAULT_SETTINGS: Settings = { ...DEFAULT_YEAR_SETTINGS, balances: {}, aiCategorization: false };

export const FILING_LABEL: Record<FilingType, string> = {
  blue75: '青色申告(複式簿記+e-Tax+優良な電子帳簿)',
  blue65: '青色申告(複式簿記+e-Tax)',
  blue55: '青色申告(複式簿記+紙で提出)',
  blue10: '青色申告(簡易簿記)',
  white: '白色申告',
};
