import { useMemo, useState } from 'react';
import { useStore } from '../store';
import { SwipeDeck } from '../components/SwipeDeck';
import { Transaction } from '../types';

interface SwipeProps {
  onNavigate: (tab: 'tx') => void;
}

export function Swipe({ onNavigate }: SwipeProps) {
  const { state, actions } = useStore();
  const [history, setHistory] = useState<string[]>([]);
  const [frontId, setFrontId] = useState<string | null>(null);

  const pending = useMemo(
    () =>
      state.transactions
        .filter((t) => t.status === 'pending')
        .sort((a, b) => (a.date === b.date ? a.createdAt - b.createdAt : a.date.localeCompare(b.date))),
    [state.transactions],
  );

  // 「戻す」したカードを先頭に出す
  const deck = useMemo(() => {
    if (!frontId) return pending;
    const i = pending.findIndex((t) => t.id === frontId);
    if (i < 0) return pending;
    return [pending[i], ...pending.slice(0, i), ...pending.slice(i + 1)];
  }, [pending, frontId]);

  const decide = (tx: Transaction, business: boolean, category: string) => {
    actions.classify(tx.id, business ? 'business' : 'private', business ? category : undefined);
    setHistory((h) => [...h, tx.id]);
    setFrontId(null);
  };

  const undo = () => {
    const last = history[history.length - 1];
    if (!last) return;
    actions.classify(last, 'pending');
    setHistory((h) => h.slice(0, -1));
    setFrontId(last);
  };

  return (
    <div className="page">
      <header className="page-head">
        <h1>スワイプ仕分け</h1>
        {deck.length > 0 && <span className="count-pill">残り {deck.length} 件</span>}
      </header>

      {deck.length === 0 ? (
        <div className="card empty-deck">
          <div className="empty-emoji">🎉</div>
          <h2>すべて仕分け済みです</h2>
          <p>取引ページから手入力またはCSV取込で追加すると、ここに未仕分けのカードが届きます。</p>
          <button className="btn primary" onClick={() => onNavigate('tx')}>
            取引を追加する
          </button>
        </div>
      ) : (
        <>
          <p className="swipe-guide">
            右にスワイプで<strong className="pos">経費・売上に計上</strong>、左で
            <strong className="neg">対象外</strong>。科目はカード上で変更できます。
          </p>
          <SwipeDeck deck={deck} onDecide={decide} canUndo={history.length > 0} onUndo={undo} />
        </>
      )}
    </div>
  );
}
