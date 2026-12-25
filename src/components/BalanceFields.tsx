import { useStore } from '../store';
import { balancesFor } from '../lib/tax';
import { yearEndReceivables } from '../lib/accrual';
import { yen } from '../lib/format';
import { BALANCE_ASSET_KEYS, BALANCE_LABEL, BALANCE_LIABILITY_KEYS, BalanceItems } from '../types';

/** 選択中の年分の期首・期末残高(期首は前年の期末があれば引き継いで編集不可) */
export function BalanceFields() {
  const { state, settings, actions } = useStore();
  const year = state.year;
  const { opening, closing } = balancesFor(settings, year);
  const carried = String(year - 1) in settings.balances;

  const receivables = yearEndReceivables(state.transactions, year);

  const update = (side: 'opening' | 'closing', key: keyof BalanceItems, value: number) => {
    const next = { opening, closing, [side]: { ...(side === 'opening' ? opening : closing), [key]: value } };
    actions.patchSettings({ balances: { ...settings.balances, [String(year)]: next } });
  };

  const cell = (side: 'opening' | 'closing', key: keyof BalanceItems) => {
    const v = side === 'opening' ? opening[key] : closing[key];
    return (
      <input
        type="number"
        inputMode="numeric"
        min={0}
        value={v === 0 ? '' : v}
        placeholder="0"
        disabled={side === 'opening' && carried}
        aria-label={`${BALANCE_LABEL[key]}(${side === 'opening' ? '期首' : '期末'})`}
        onChange={(e) => {
          const n = Math.round(Number(e.target.value));
          update(side, key, Number.isFinite(n) && n > 0 ? n : 0);
        }}
      />
    );
  };

  const rows = (keys: readonly (keyof BalanceItems)[]) =>
    keys.map((k) => (
      <div key={k} className="bal-row">
        <span>{BALANCE_LABEL[k]}</span>
        {cell('opening', k)}
        {cell('closing', k)}
      </div>
    ));

  return (
    <div className="bal-grid">
      <div className="bal-row bal-head">
        <span />
        <span>期首(1月1日)</span>
        <span>期末(12月31日)</span>
      </div>
      {rows(BALANCE_ASSET_KEYS)}
      <div className="bal-row bal-head">
        <span>負債</span>
      </div>
      {rows(BALANCE_LIABILITY_KEYS)}
      {receivables > 0 && receivables !== closing.receivables && (
        <p className="warn-box">
          入金日が翌年以後の{year}年分の売上が{yen(receivables)}あります(年末の売掛金)。
          <button type="button" className="mini-btn" onClick={() => update('closing', 'receivables', receivables)}>
            期末の売掛金に入力
          </button>
        </p>
      )}
      {carried && <p className="help">期首は{year - 1}年の期末残高を引き継いでいます。</p>}
    </div>
  );
}
