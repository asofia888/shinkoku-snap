import { useState } from 'react';
import { Asset, AssetMethod, TAX_CLASS_LABEL, TaxClass, Transaction, TxStatus, TxType } from '../types';
import { categoriesOf, guessCategory } from '../data/categories';
import { todayIso, uid, yen } from '../lib/format';
import { AI_FAILED_HINT, aiCategorizeOne } from '../lib/categorize';
import { ASSET_THRESHOLD, baseRevenueOf } from '../lib/tax';
import { defaultTaxClass, effectiveCtMethod } from '../lib/consumptionTax';
import { grossFromNet, roundGrossFromNet, Withheld, withholdingTaxOf } from '../lib/withholding';
import { nonExpenseWarning } from '../lib/nonExpense';
import { transferWarning } from '../lib/transfer';
import { smallAssetLimit, usedAssetLife } from '../lib/depreciation';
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
  const [paidDate, setPaidDate] = useState(initial?.paidDate ?? '');
  const [amount, setAmount] = useState(initial ? String(initial.amount) : '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [category, setCategory] = useState(initial?.category ?? 'misc');
  const [status, setStatus] = useState<TxStatus>(initial?.status ?? 'business');
  const [ratio, setRatio] = useState(initial?.businessRatio ?? 100);
  const [memo, setMemo] = useState(initial?.memo ?? '');
  const [asset, setAsset] = useState<Asset | undefined>(initial?.asset);
  const [taxClass, setTaxClass] = useState<TaxClass | undefined>(initial?.taxClass);
  const [noInvoice, setNoInvoice] = useState(initial?.noInvoice ?? false);
  const [withheld, setWithheld] = useState((initial?.withholding ?? 0) > 0);
  const [withholding, setWithholding] = useState(initial?.withholding ? String(initial.withholding) : '');
  // 中古資産の耐用年数(簡便法)の入力: 法定耐用年数・経過年数・経過月数
  const [used, setUsed] = useState<{ legal: string; years: string; months: string } | null>(null);
  const [error, setError] = useState('');
  const [guessing, setGuessing] = useState(false);
  const [aiFailed, setAiFailed] = useState(false);
  const { state, settingsFor } = useStore();
  // 申告区分・消費税の設定は取引の日付の年分のものを使う
  const txYear = Number(date.slice(0, 4)) || new Date().getFullYear();
  const txSettings = settingsFor(txYear);
  const aiOn = txSettings.aiCategorization;
  const isBlue = txSettings.filingType !== 'white';
  const { ctTaxable } = txSettings;
  const ctMethod = effectiveCtMethod(txSettings.ctMethod, baseRevenueOf(state.transactions, txSettings, txYear));
  // 税区分が計算に影響するのは、売上(全方式)と一般課税の経費
  const showTaxClass = ctTaxable && (type === 'income' || ctMethod === 'general');
  const amt = Math.round(Number(amount));
  const showAsset = type === 'expense' && status === 'business' && (amt >= ASSET_THRESHOLD || asset !== undefined);
  // 少額減価償却資産の特例の上限は取得日(=取引の日付)で決まる
  const smallLimit = smallAssetLimit(date);
  const smallLimitMan = smallLimit / 10_000;
  const wh = Math.round(Number(withholding));
  // 源泉徴収後の入金額(手取り)のまま入力しているように見える場合の額面
  const netHint = type === 'income' && !withheld && amt > 0 ? roundGrossFromNet(amt) : null;
  const notExpense = type === 'expense' && status === 'business' ? nonExpenseWarning(description) : null;
  const caution = notExpense ?? (status === 'business' ? transferWarning(description, type) : null);

  const applyWithheld = (w: Withheld) => {
    setWithheld(true);
    setAmount(String(w.gross));
    setWithholding(String(w.withholding));
  };

  const toggleWithheld = (on: boolean) => {
    setWithheld(on);
    if (on && !withholding && amt > 0) setWithholding(String(withholdingTaxOf(amt)));
  };

  const chooseAssetMethod = (m: AssetMethod | 'none') => {
    if (m === 'none') return setAsset(undefined);
    // 除却・売却の入力は定額法・定率法だけ(一括償却資産は除却しても3年で償却を続ける)
    const keepDisposal = (m === 'straight' || m === 'declining') && asset?.disposal;
    setAsset({ method: m, usefulLife: asset?.usefulLife ?? 4, ...(keepDisposal ? { disposal: asset.disposal } : {}) });
  };

  const changeUsed = (next: { legal: string; years: string; months: string }) => {
    setUsed(next);
    const legal = Math.round(Number(next.legal));
    const elapsed = Math.round(Number(next.years || 0)) * 12 + Math.round(Number(next.months || 0));
    if (asset && legal >= 2 && legal <= 50 && elapsed >= 0) setAsset({ ...asset, usefulLife: usedAssetLife(legal, elapsed) });
  };

  const runGuess = async () => {
    const desc = description.trim();
    if (!aiOn || !desc) {
      setCategory(guessCategory(description, type));
      return;
    }
    setGuessing(true);
    setAiFailed(false);
    try {
      const r = await aiCategorizeOne(desc, type);
      setCategory(r.category);
      setAiFailed(r.failed);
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
    if (assetToSave?.method === 'small' && amt >= smallLimit)
      return setError(
        `少額減価償却資産の特例は${smallLimitMan}万円未満の資産だけが対象です(2026年3月までの取得は30万円未満、4月からは40万円未満)`,
      );
    if (assetToSave?.method === 'lump' && amt >= 200_000) return setError('一括償却資産は20万円未満の資産だけが対象です');
    const usesLife = assetToSave?.method === 'straight' || assetToSave?.method === 'declining';
    if (usesLife && !(assetToSave.usefulLife >= 2 && assetToSave.usefulLife <= 50))
      return setError('耐用年数は2〜50年で入力してください');
    const disposal = usesLife ? assetToSave.disposal : undefined;
    if (disposal && !(/^\d{4}-\d{2}-\d{2}$/.test(disposal.date) && disposal.date >= date))
      return setError('除却・売却した日は、購入した日以後の日付で入力してください');
    const withholdingToSave = type === 'income' && withheld && wh > 0 ? wh : undefined;
    if (type === 'income' && withheld && !(Number.isFinite(wh) && wh >= 0 && wh < amt))
      return setError('源泉徴収税額は0円以上、金額より少なく入力してください');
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
      // eslint-disable-next-line react-hooks/purity -- 保存ボタンのイベントハンドラの中で、レンダー中には呼ばれない
      createdAt: initial?.createdAt ?? Date.now(),
      asset: assetToSave && { method: assetToSave.method, usefulLife: assetToSave.usefulLife, ...(disposal ? { disposal } : {}) },
      taxClass,
      noInvoice: type === 'expense' && noInvoice ? true : undefined,
      withholding: withholdingToSave,
      paidDate: type === 'income' && paidDate ? paidDate : undefined,
      importKey: initial?.importKey,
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
        <span>{type === 'income' ? '発生日(納品・サービスの提供を終えた日)' : '日付'}</span>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </label>

      {type === 'income' && (
        <label className="field">
          <span>入金日(任意)</span>
          <input type="date" value={paidDate} onChange={(e) => setPaidDate(e.target.value)} />
          <small className="help">
            売上は入金日ではなく発生日の年分に計上します。12月に納品して翌年1月に入金された売上は、発生日を12月にしてください。
          </small>
        </label>
      )}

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

      {type === 'income' && (
        <div className="field">
          <label className="field check">
            <input type="checkbox" checked={withheld} onChange={(e) => toggleWithheld(e.target.checked)} />
            <span>源泉徴収されている(報酬から所得税が天引きされている)</span>
          </label>
          {netHint && (
            <p className="warn-box">
              {yen(amt)}は、額面{yen(netHint.gross)}から源泉徴収税額{yen(netHint.withholding)}を差し引いた入金額かもしれません。売上は源泉徴収される前の額面で計上します。
              <button type="button" className="mini-btn" onClick={() => applyWithheld(netHint)}>
                額面{yen(netHint.gross)}に直す
              </button>
            </p>
          )}
          {withheld && (
            <>
              <label className="field">
                <span>源泉徴収税額(円)</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  placeholder="0"
                  value={withholding}
                  onChange={(e) => setWithholding(e.target.value)}
                />
              </label>
              <div className="btn-row">
                <button
                  type="button"
                  className="mini-btn"
                  disabled={!(amt > 0)}
                  onClick={() => setWithholding(String(withholdingTaxOf(amt)))}
                >
                  金額から計算(10.21%)
                </button>
                <button
                  type="button"
                  className="mini-btn"
                  disabled={!(amt > 0)}
                  onClick={() => applyWithheld(grossFromNet(amt))}
                >
                  入力した金額は入金額(手取り)→額面に直す
                </button>
              </div>
              <small className="help">
                金額には源泉徴収される前の額面(請求額)を入力します。
                {amt > 0 && Number.isFinite(wh) && wh < amt && `入金額は${yen(amt - wh)}です。`}
                消費税を別に請求し、税抜きの報酬に対して源泉徴収されている場合は、支払明細の源泉徴収税額を入力してください。
              </small>
            </>
          )}
        </div>
      )}

      <label className="field">
        <span>摘要(内容)</span>
        <input
          type="text"
          placeholder="例: JR東日本 新幹線代"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </label>
      {caution && (
        <p className="warn-box">
          {caution}
          <button type="button" className="mini-btn" onClick={() => setStatus('private')}>
            対象外にする
          </button>
        </p>
      )}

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
      {aiFailed && <p className="warn-box">AIで判定できなかったため、キーワードで判定しました。{AI_FAILED_HINT}</p>}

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
            <option value="small">少額減価償却資産: 全額を今年の経費に(青色申告・{smallLimitMan}万円未満)</option>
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
          {(asset?.method === 'straight' || asset?.method === 'declining') && (
            <>
              <label className="field check">
                <input
                  type="checkbox"
                  checked={used !== null}
                  onChange={(e) => setUsed(e.target.checked ? { legal: String(asset.usefulLife), years: '', months: '' } : null)}
                />
                <span>中古で購入した(耐用年数を簡便法で計算)</span>
              </label>
              {used && (
                <>
                  <div className="life-row">
                    <span>新品の法定耐用年数</span>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={2}
                      max={50}
                      className="life-input"
                      value={used.legal}
                      onChange={(e) => changeUsed({ ...used, legal: e.target.value })}
                      aria-label="新品の法定耐用年数"
                    />
                    <span>年・経過</span>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      className="life-input"
                      value={used.years}
                      onChange={(e) => changeUsed({ ...used, years: e.target.value })}
                      aria-label="経過年数"
                    />
                    <span>年</span>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={11}
                      className="life-input"
                      value={used.months}
                      onChange={(e) => changeUsed({ ...used, months: e.target.value })}
                      aria-label="経過月数"
                    />
                    <span>か月</span>
                  </div>
                  <small className="help">
                    (法定耐用年数−経過年数)+経過年数×20%(1年未満切捨て・最低2年)→ 耐用年数{asset.usefulLife}年。例: 4年落ちの普通自動車(法定6年)は2年
                  </small>
                </>
              )}
              <label className="field check">
                <input
                  type="checkbox"
                  checked={asset.disposal !== undefined}
                  onChange={(e) =>
                    setAsset({
                      method: asset.method,
                      usefulLife: asset.usefulLife,
                      ...(e.target.checked ? { disposal: { date: todayIso(), kind: 'scrap' as const } } : {}),
                    })
                  }
                />
                <span>除却(廃棄)・売却した</span>
              </label>
              {asset.disposal && (
                <>
                  <div className="life-row">
                    <input
                      type="date"
                      value={asset.disposal.date}
                      onChange={(e) => asset.disposal && setAsset({ ...asset, disposal: { ...asset.disposal, date: e.target.value } })}
                      aria-label="除却・売却した日"
                    />
                    <select
                      value={asset.disposal.kind}
                      onChange={(e) =>
                        asset.disposal &&
                        setAsset({ ...asset, disposal: { ...asset.disposal, kind: e.target.value as 'scrap' | 'sale' } })
                      }
                      aria-label="除却か売却か"
                    >
                      <option value="scrap">除却・廃棄</option>
                      <option value="sale">売却</option>
                    </select>
                  </div>
                  <small className="help">
                    {asset.disposal.kind === 'scrap'
                      ? 'その月までの償却費と、残りの未償却残高(固定資産除却損)を経費にします。'
                      : 'その月までの償却費を経費にします。売却額と未償却残高の差額は事業所得ではなく譲渡所得(総合課税)になるため、このアプリでは計算しません。'}
                  </small>
                </>
              )}
            </>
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
