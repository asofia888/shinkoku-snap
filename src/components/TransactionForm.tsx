import { useState } from 'react';
import { Transaction, TxStatus, TxType } from '../types';
import { categoriesOf, guessCategory } from '../data/categories';
import { todayIso, uid } from '../lib/format';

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
  const [error, setError] = useState('');

  const switchType = (t: TxType) => {
    setType(t);
    setCategory(guessCategory(description, t));
  };

  const save = () => {
    const amt = Math.round(Number(amount));
    if (!date) return setError('日付を入力してください');
    if (!description.trim()) return setError('摘要(内容)を入力してください');
    if (!Number.isFinite(amt) || amt <= 0) return setError('金額は1円以上で入力してください');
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
          <button className="mini-btn" onClick={() => setCategory(guessCategory(description, type))} type="button">
            自動判定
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
