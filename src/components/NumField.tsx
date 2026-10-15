interface NumFieldProps {
  label: string;
  help?: string;
  value: number;
  onChange: (v: number) => void;
  /** マイナスの入力を許可する(株式の譲渡損失など) */
  allowNegative?: boolean;
}

export function NumField({ label, help, value, onChange, allowNegative }: NumFieldProps) {
  return (
    <label className="field">
      <span>{label}</span>
      <input
        type="number"
        inputMode={allowNegative ? 'text' : 'numeric'}
        min={allowNegative ? undefined : 0}
        value={value === 0 ? '' : value}
        placeholder="0"
        onChange={(e) => {
          const n = Math.round(Number(e.target.value));
          onChange(Number.isFinite(n) && (allowNegative || n > 0) ? n : 0);
        }}
      />
      {help && <small className="help">{help}</small>}
    </label>
  );
}
