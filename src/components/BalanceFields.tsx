import { useStore } from '../store';
import { balancesFor } from '../lib/tax';
import { BALANCE_ASSET_KEYS, BALANCE_LABEL, BALANCE_LIABILITY_KEYS, BalanceItems } from '../types';

/** 選択中の年分の期首・期末残高(期首は前年の期末があれば引き継いで編集不可) */
export function BalanceFields() {
  const { state, actions } = useStore();
  const year = state.year;
  const { opening, closing } = balancesFor(state.settings, year);
  const carried = String(year - 1) in state.settings.balances;

  const update = (side: 'opening' | 'closing', key: keyof BalanceItems, value: number) => {
    const next = { opening, closing, [side]: { ...(side === 'opening' ? opening : closing), [key]: value } };
    actions.patchSettings({ balances: { ...state.settings.balances, [String(year)]: next } });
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
      {carried && <p className="help">期首は{year - 1}年の期末残高を引き継いでいます。</p>}
    </div>
  );
}
