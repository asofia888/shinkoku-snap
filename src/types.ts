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
}

export type FilingType = 'blue65' | 'blue55' | 'blue10' | 'white';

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
  /** 配偶者控除を受ける */
  spouse: boolean;
  /** 一般扶養親族の人数(16歳以上) */
  dependents: number;
  /** 特定扶養親族の人数(19〜23歳) */
  dependentsSpecial: number;
  /** その他の所得控除(寡婦・障害者控除など) */
  otherDeductions: number;
  /** 源泉徴収税額の合計(報酬から天引きされた税金) */
  withholding: number;
}

export const DEFAULT_SETTINGS: Settings = {
  filingType: 'blue65',
  socialInsurance: 0,
  ideco: 0,
  lifeInsurance: 0,
  medical: 0,
  donation: 0,
  spouse: false,
  dependents: 0,
  dependentsSpecial: 0,
  otherDeductions: 0,
  withholding: 0,
};

export const BLUE_DEDUCTION: Record<FilingType, number> = {
  blue65: 650_000,
  blue55: 550_000,
  blue10: 100_000,
  white: 0,
};

export const FILING_LABEL: Record<FilingType, string> = {
  blue65: '青色申告(65万円控除)',
  blue55: '青色申告(55万円控除)',
  blue10: '青色申告(10万円控除)',
  white: '白色申告',
};
