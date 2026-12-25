import React, { useEffect, useRef, useState } from 'react';
import { Transaction } from '../types';
import { categoriesOf, guessCategory } from '../data/categories';
import { fullDate, yen } from '../lib/format';
import { ASSET_THRESHOLD } from '../lib/tax';
import { roundGrossFromNet } from '../lib/withholding';
import { nonExpenseWarning } from '../lib/nonExpense';
import { transferWarning } from '../lib/transfer';
import { maybePriorYearSale } from '../lib/accrual';

interface SwipeDeckProps {
  deck: Transaction[];
  onDecide: (tx: Transaction, business: boolean, category: string) => void;
  canUndo: boolean;
  onUndo: () => void;
}

const THRESHOLD = 100;

/** Tinder風のスワイプ仕分けデッキ。右=計上 / 左=対象外 */
export function SwipeDeck({ deck, onDecide, canUndo, onUndo }: SwipeDeckProps) {
  const top: Transaction | undefined = deck[0];
  const [drag, setDrag] = useState({ dx: 0, dy: 0, active: false });
  const [leaving, setLeaving] = useState<{ tx: Transaction; dir: 1 | -1 } | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  // カードの上で選び直した科目。いちばん上のカードが変わると、そのカードの科目(自動判定)に戻る
  const [picked, setPicked] = useState<{ id: string; category: string } | null>(null);
  const category = top
    ? picked?.id === top.id
      ? picked.category
      : top.category || guessCategory(top.description, top.type)
    : 'misc';
  const setCategory = (c: string) => {
    if (top) setPicked({ id: top.id, category: c });
  };

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const fly = (dir: 1 | -1) => {
    if (!top || leaving) return;
    const tx = top;
    const cat = category;
    setLeaving({ tx, dir });
    setDrag({ dx: 0, dy: 0, active: false });
    start.current = null;
    timer.current = window.setTimeout(() => {
      setLeaving(null);
      onDecide(tx, dir === 1, cat);
    }, 230);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (leaving) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    start.current = { x: e.clientX, y: e.clientY };
    setDrag({ dx: 0, dy: 0, active: true });
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!start.current) return;
    setDrag({ dx: e.clientX - start.current.x, dy: e.clientY - start.current.y, active: true });
  };
  const onPointerUp = () => {
    if (!start.current) return;
    const dx = drag.dx;
    start.current = null;
    if (Math.abs(dx) > THRESHOLD) {
      fly(dx > 0 ? 1 : -1);
    } else {
      setDrag({ dx: 0, dy: 0, active: false });
    }
  };

  const visible = deck.slice(0, 3);
  const rightLabel = (t: Transaction) => (t.type === 'income' ? '売上' : '経費');

  return (
    <div className="swipe-area">
      <div className="deck">
        {visible
          .map((t, i) => {
            const isLeaving = leaving?.tx.id === t.id;
            const isTop = i === 0 && !leaving;
            const style: React.CSSProperties = {
              zIndex: 10 - i,
              transform: `translateY(${i * 12}px) scale(${1 - i * 0.045})`,
            };
            let cls = 'scard';
            if (isTop) {
              style.transform = `translate(${drag.dx}px, ${drag.dy * 0.25}px) rotate(${drag.dx * 0.06}deg)`;
              if (drag.active) cls += ' dragging';
            }
            if (isLeaving) cls += leaving.dir === 1 ? ' fly-right' : ' fly-left';
            const yesOpacity = isLeaving && leaving.dir === 1 ? 1 : isTop ? Math.min(1, Math.max(0, drag.dx) / THRESHOLD) : 0;
            const noOpacity = isLeaving && leaving.dir === -1 ? 1 : isTop ? Math.min(1, Math.max(0, -drag.dx) / THRESHOLD) : 0;
            const netHint = t.type === 'income' && !t.withholding ? roundGrossFromNet(t.amount) : null;
            const notExpense = t.type === 'expense' ? nonExpenseWarning(t.description) : null;
            const transfer = notExpense ? null : transferWarning(t.description, t.type);

            return (
              <div
                key={t.id}
                className={cls}
                style={style}
                onPointerDown={isTop ? onPointerDown : undefined}
                onPointerMove={isTop ? onPointerMove : undefined}
                onPointerUp={isTop ? onPointerUp : undefined}
                onPointerCancel={isTop ? onPointerUp : undefined}
              >
                <span className="stag stag-yes" style={{ opacity: yesOpacity }}>
                  {rightLabel(t)}
                </span>
                <span className="stag stag-no" style={{ opacity: noOpacity }}>
                  対象外
                </span>
                <div className="scard-date">{fullDate(t.date)}</div>
                <div className="scard-desc">{t.description}</div>
                <div className={`scard-amount ${t.type === 'income' ? 'pos' : ''}`}>
                  {t.type === 'income' ? '+' : ''}
                  {yen(t.amount)}
                </div>
                <div className="scard-cat">
                  <span className="scard-cat-label">勘定科目(自動判定)</span>
                  <select
                    value={i === 0 ? category : t.category}
                    onChange={(e) => setCategory(e.target.value)}
                    onPointerDown={(e) => e.stopPropagation()}
                    disabled={i !== 0}
                  >
                    {categoriesOf(t.type).map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                {notExpense && (
                  <div className="scard-note danger">
                    <strong>経費にならない可能性があります。</strong>
                    {notExpense}(左にスワイプで対象外)
                  </div>
                )}
                {transfer && (
                  <div className="scard-note danger">
                    {transfer}(左にスワイプで対象外)
                  </div>
                )}
                {!transfer && maybePriorYearSale(t) && (
                  <div className="scard-note">
                    前年中に納品・提供を終えた仕事の入金なら、前年分の売上です。計上後に「取引」で発生日を直してください
                  </div>
                )}
                {t.type === 'expense' && t.amount >= ASSET_THRESHOLD && !t.asset && !notExpense && !transfer && (
                  <div className="scard-note">
                    10万円以上の機材は減価償却が必要な場合あり。計上後に「取引」で設定できます
                  </div>
                )}
                {netHint && (
                  <div className="scard-note">
                    額面{yen(netHint.gross)}から源泉徴収({yen(netHint.withholding)})された入金かもしれません。計上後に「取引」で額面に直してください
                  </div>
                )}
                <div className="scard-hint">
                  <span>← 対象外</span>
                  <span>{rightLabel(t)}にする →</span>
                </div>
              </div>
            );
          })
          .reverse()}
      </div>

      <div className="swipe-buttons">
        <button className="round-btn no" onClick={() => fly(-1)} disabled={!top} aria-label="対象外にする">
          ✕
        </button>
        <button className="round-btn undo" onClick={onUndo} disabled={!canUndo} aria-label="ひとつ戻す">
          ↶
        </button>
        <button className="round-btn yes" onClick={() => fly(1)} disabled={!top} aria-label="経費にする">
          ✓
        </button>
      </div>
    </div>
  );
}
