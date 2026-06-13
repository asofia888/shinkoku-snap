import React from 'react';

interface SheetProps {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}

/** 画面下から出るモーダルシート */
export function Sheet({ title, onClose, children }: SheetProps) {
  return (
    <div className="overlay" onClick={onClose} role="dialog" aria-modal="true" aria-label={title}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h3>{title}</h3>
          <button className="sheet-close" onClick={onClose} aria-label="閉じる">
            ✕
          </button>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}
