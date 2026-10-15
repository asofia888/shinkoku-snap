import { useState } from 'react';
import { Asset, AssetMethod, TAX_CLASS_LABEL, TaxClass, Transaction, TxStatus, TxType } from '../types';
import { categoriesOf, guessCategory } from '../data/categories';
import { todayIso, uid } from '../lib/format';
import { aiCategorizeOne } from '../lib/categorize';
import { ASSET_THRESHOLD } from '../lib/tax';
import { defaultTaxClass } from '../lib/consumptionTax';
import { useStore } from '../store';

/** 主な資産の耐用年数(減価償却資産の耐用年数等に関する省令 別表第一・第三) */
const USEFUL_LIFE_PRESETS: { label: string; years: number }[] = [
  { label: 'パソコン', years: 4 },
  { label: 'カメラ', years: 5 },
  { label: 'ソフトウェア', years: 5 },
  { label: '普通自動車(新車)', years: 6 },
  { label: '軽自動車(新車)', years: 4 },
  { label: '机・いす(金属製)', years: 15 },
];

interface TransactionFormProps {
  initial?: Transaction;
  onSave: (tx: Transaction) => void;
  onDelete?: () => void;
  onClose: () => void;
}

export function TransactionForm({ initial, onSave, onDelete, onClose }: TransactionFormProps) {
  const [type, setType] = useState<TxType>(initial?.type ?? 'expense');
  const [date, setDate] = useState(initial?.date ?? todayIso());
  const [amount, setAmount] = useState(initial ? String(initial.amount) : '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [category, setCategory] = useState(initial?.category ?? 'misc');
  const [status, setStatus] = useState<TxStatus>(initial?.status ?? 'business');
  const [ratio, setRatio] = useState(initial?.businessRatio ?? 100);
  const [memo, setMemo] = useState(initial?.memo ?? '');
  const [asset, setAsset] = useState<Asset | undefined>(initial?.asset);
  const [taxClass, setTaxClass] = useState<TaxClass | undefined>(initial?.taxClass);
  const [noInvoice, setNoInvoice] = useState(initial?.noInvoice ?? false);
  const [error, setError] = useState('');
  const [guessing, setGuessing] = useState(false);
  const { state } = useStore();
  const aiOn = state.settings.aiCategorization;
  const isBlue = state.settings.filingType !== 'white';
  const { ctTaxable, ctMethod } = state.settings;
  // 税区分が計算に影響するのは、売上(全方式)と一般課税の経費
  const showTaxClass = ctTaxable && (type === 'income' || ctMethod === 'general');
  const amt = Math.round(Number(amount));
  const showAsset = type === 'expense' && status === 'business' && (amt >= ASSET_THRESHOLD || asset !== undefined);

  const chooseAssetMethod = (m: AssetMethod | 'none') => {
    setAsset(m === 'none' ? undefined : { method: m, usefulLife: asset?.usefulLife ?? 4 });
  };

  const runGuess = async () => {
    const desc = description.trim();
    if (!aiOn || !desc) {
      setCategory(guessCategory(description, type));
      return;
    }
    setGuessing(true);
    try {
      setCategory(await aiCategorizeOne(desc, type));
    } finally {
      setGuessing(false);
    }
  };

  const switchType = (t: TxType) => {
    setType(t);
    setCategory(guessCategory(description, t));
  };

  const save = () => {
    if (!date) return setError('日付を入力してください');
    if (!description.trim()) return setError('摘要(内容)を入力してください');
    if (!Number.isFinite(amt) || amt <= 0) return setError('金額は1円以上で入力してください');
    const assetToSave = type === 'expense' && status === 'business' ? asset : undefined;
    if (assetToSave?.method === 'small' && amt >= 300_000)
      return setError('少額減価償却資産の特例は30万円未満の資産だけが対象です');
    if (assetToSave?.method === 'lump' && amt >= 200_000) return setError('一括償却資産は20万円未満の資産だけが対象です');
    const usesLife = assetToSave?.method === 'straight' || assetToSave?.method === 'declining';
    if (usesLife && !(assetToSave.usefulLife >= 2 && assetToSave.usefulLife <= 50))
      return setError('耐用年数は2〜50年で入力してください');
    const cats = categoriesOf(type);
    const cat = cats.some((c) => c.id === category) ? category : cats[0].id;
    onSave({
      id: initial?.id ?? uid(),
      date,
      description: description.trim(),
      amount: amt,
      type,
      category: cat,
      status,
      businessRatio: type === 'expense' ? Math.min(100, Math.max(1, Math.round(ratio))) : 100,
      memo: memo.trim() || undefined,
      createdAt: initial?.createdAt ?? Date.now(),
      asset: assetToSave,
      taxClass,
      noInvoice: type === 'expense' && noInvoice ? true : undefined,
    });
  };

  return (
    <div className="tx-form">
      <div className="seg">
        <button className={type === 'expense' ? 'on' : ''} onClick={() => switchType('expense')}>
          支出
        </button>
        <button className={type === 'income' ? 'on' : ''} onClick={() => switchType('income')}>
          収入
        </button>
      </div>

      <label className="field">
        <span>日付</span>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </label>

      <label className="field">
        <span>金額(円)</span>
        <input
          type="number"
          inputMode="numeric"
          min={1}
          placeholder="0"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
      </label>

      <label className="field">
        <span>摘要(内容)</span>
        <input
          type="text"
          placeholder="例: JR東日本 新幹線代"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </label>

      <label className="field">
        <span>
          勘定科目
          <button className="mini-btn" onClick={() => void runGuess()} type="button" disabled={guessing}>
            {guessing ? '判定中…' : aiOn ? 'AI判定' : '自動判定'}
          </button>
        </span>
        <select value={category} onChange={(e) => setCategory(e.target.value)}>
          {categoriesOf(type).map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </label>

      <label className="field">
        <span>状態</span>
        <select value={status} onChange={(e) => setStatus(e.target.value as TxStatus)}>
          <option value="business">{type === 'income' ? '売上に計上' : '経費に計上'}</option>
          <option value="pending">未仕分け(あとでスワイプ)</option>
          <option value="private">対象外(プライベート)</option>
        </select>
      </label>

      {type === 'expense' && status === 'business' && (
        <label className="field">
          <span>家事按分: 事業利用 {ratio}%</span>
          <div className="ratio-row">
            <input
              type="range"
              min={10}
              max={100}
              step={5}
              value={ratio}
              onChange={(e) => setRatio(Number(e.target.value))}
            />
            {[100, 50, 30].map((r) => (
              <button key={r} type="button" className={`mini-btn ${ratio === r ? 'on' : ''}`} onClick={() => setRatio(r)}>
                {r}%
              </button>
            ))}
          </div>
        </label>
      )}

      {showAsset && (
        <div className="field">
          <span>10万円以上の機材など(減価償却)</span>
          <select
            value={asset?.method ?? 'none'}
            onChange={(e) => chooseAssetMethod(e.target.value as AssetMethod | 'none')}
          >
            <option value="none">資産ではない(全額を今年の経費にする)</option>
            <option value="small">少額減価償却資産: 全額を今年の経費に(青色申告・30万円未満)</option>
            <option value="lump">一括償却資産: 3年で均等に経費に(20万円未満)</option>
            <option value="straight">減価償却(定額法): 耐用年数に応じて毎年同じ額を経費に</option>
            <option value="declining">減価償却(定率法): 最初の年ほど多く経費に(届出が必要)</option>
          </select>
          {(asset?.method === 'straight' || asset?.method === 'declining') && (
            <div className="life-row">
              <input
                type="number"
                inputMode="numeric"
                min={2}
                max={50}
                className="life-input"
                value={asset.usefulLife}
                onChange={(e) => setAsset({ ...asset, usefulLife: Math.round(Number(e.target.value)) })}
                aria-label="耐用年数"
              />
              <span>年</span>
              {USEFUL_LIFE_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  className={`mini-btn ${asset.usefulLife === p.years ? 'on' : ''}`}
                  onClick={() => setAsset({ ...asset, usefulLife: p.years })}
                >
                  {p.label}
                  {p.years}年
                </button>
              ))}
            </div>
          )}
          <small className="help">
            {asset === undefined
              ? 'パソコン・カメラ・車など10万円以上で1年以上使う物は、原則として購入した年に全額を経費にできません。家賃・外注費など物の購入でなければこのままで構いません。'
              : asset.method === 'small' && !isBlue
                ? '少額減価償却資産の特例は青色申告の人だけが使えます。白色申告なら一括償却資産(20万円未満)か定額法を選んでください。'
                : asset.method === 'declining'
                  ? '定率法を使うには、購入した年の確定申告期限までに税務署へ「減価償却資産の償却方法の届出書」を出す必要があります(建物・建物附属設備・構築物・ソフトウェアには使えません)。'
                  : '購入額ではなく、その年の償却費が「減価償却費」として経費に計上されます(翌年以降の分も自動で計上)。'}
          </small>
        </div>
      )}

      {showTaxClass && (
        <div className="field">
          <span>消費税の税区分</span>
          <select
            value={taxClass ?? 'auto'}
            onChange={(e) => setTaxClass(e.target.value === 'auto' ? undefined : (e.target.value as TaxClass))}
          >
            <option value="auto">自動({TAX_CLASS_LABEL[defaultTaxClass(category)]})</option>
            <option value="std">10%</option>
            <option value="food">軽減税率・飲食料品(8%。2027年4月〜2029年3月は1%)</option>
            <option value="news">軽減税率・新聞(8%)</option>
            <option value="none">対象外(非課税・不課税)</option>
          </select>
          {type === 'expense' && (
            <label className="field check">
              <input type="checkbox" checked={noInvoice} onChange={(e) => setNoInvoice(e.target.checked)} />
              <span>インボイス(適格請求書)がない仕入れ</span>
            </label>
          )}
          <small className="help">
            住宅の家賃・保険料・税金・借入金の利息などは対象外です。事務所の家賃やコワーキングは10%にしてください。
          </small>
        </div>
      )}

      <label className="field">
        <span>メモ(任意)</span>
        <input type="text" value={memo} onChange={(e) => setMemo(e.target.value)} />
      </label>

      {error && <p className="form-error">{error}</p>}

      <div className="form-actions">
        {onDelete && (
          <button className="btn danger" onClick={onDelete}>
            削除
          </button>
        )}
        <button className="btn ghost" onClick={onClose}>
          キャンセル
        </button>
        <button className="btn primary" onClick={save}>
          保存
        </button>
      </div>
    </div>
  );
}
