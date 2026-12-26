import { useState } from 'react';
import { useStore } from '../store';
import { hasNhiRates } from '../lib/nhi';
import { yen } from '../lib/format';
import { TaxResult } from '../lib/tax';
import {
  NHI_AGE_LABEL,
  NHI_INCOME_LABEL,
  NHI_PART_LABEL,
  NHI_PARTS,
  NhiAge,
  NhiIncomeType,
  NhiMember,
  NhiRate,
  NhiSettings,
} from '../types';
import { NumField } from './NumField';

const MAX_MEMBERS = 10;

/** 小数(7.51 など)を入力できる欄。入力途中の「0.」が消えないよう、文字のまま持つ */
function RateInput({ value, label, onChange }: { value: number; label: string; onChange: (v: number) => void }) {
  const [text, setText] = useState(value === 0 ? '' : String(value));
  const parse = (s: string) => {
    const n = Number(s.normalize('NFKC').replace(/[,%円\s]/g, ''));
    return Number.isFinite(n) && n > 0 ? n : 0;
  };
  // ほかの場所で値が変わったとき(年分の切り替えなど)は、新しい値を表示する
  const shown = parse(text) === value ? text : value === 0 ? '' : String(value);
  return (
    <input
      type="text"
      inputMode="decimal"
      value={shown}
      placeholder="0"
      aria-label={label}
      onChange={(e) => {
        setText(e.target.value);
        onChange(parse(e.target.value));
      }}
      // 入力を終えたら、全角や桁区切りを半角の数字にそろえる
      onBlur={() => setText(value === 0 ? '' : String(value))}
    />
  );
}

/** 国民健康保険料の概算に使う設定(加入者・市区町村の料率) */
export function NhiFields({ calc }: { calc: TaxResult }) {
  const { state, settings, actions } = useStore();
  const nhi = settings.nhi;
  const patch = (p: Partial<NhiSettings>) => actions.patchSettings({ nhi: { ...nhi, ...p } });
  const setMember = (i: number, p: Partial<NhiMember>) =>
    patch({ members: nhi.members.map((m, j) => (j === i ? { ...m, ...p } : m)) });
  const fy = state.year + 1;

  return (
    <>
      <label className="field check">
        <input type="checkbox" checked={nhi.enabled} onChange={(e) => patch({ enabled: e.target.checked })} />
        <span>国民健康保険に加入している(保険料を概算する)</span>
      </label>
      {nhi.enabled && (
        <>
          <p className="help">
            {state.year}年分の所得から、<strong>{fy}年度({fy}年4月〜{fy + 1}年3月)</strong>
            の保険料を概算します。1年を通して同じ人が加入している前提です。国民健康保険組合(文芸美術・建設など)の保険料は計算方法が違うため、対象外です。
          </p>
          <label className="field check">
            <input type="checkbox" checked={nhi.selfCare} onChange={(e) => patch({ selfCare: e.target.checked })} />
            <span>ご本人が40〜64歳(介護分がかかる)</span>
          </label>

          <div className="field">
            <span>ご本人以外の加入者(同じ世帯で国民健康保険に入っている家族)</span>
            {nhi.members.map((m, i) => (
              <div key={i} className="nhi-member">
                <div className="nhi-member-head">
                  <strong>{i + 1}人目</strong>
                  <button
                    type="button"
                    className="mini-btn"
                    aria-label={`${i + 1}人目を削除`}
                    onClick={() => patch({ members: nhi.members.filter((_, j) => j !== i) })}
                  >
                    削除
                  </button>
                </div>
                <select
                  value={m.age}
                  aria-label={`${i + 1}人目の年齢`}
                  onChange={(e) => setMember(i, { age: e.target.value as NhiAge })}
                >
                  {(Object.keys(NHI_AGE_LABEL) as NhiAge[]).map((a) => (
                    <option key={a} value={a}>
                      {NHI_AGE_LABEL[a]}
                    </option>
                  ))}
                </select>
                <select
                  value={m.incomeType}
                  aria-label={`${i + 1}人目の所得の種類`}
                  onChange={(e) => {
                    const incomeType = e.target.value as NhiIncomeType;
                    setMember(i, incomeType === 'none' ? { incomeType, income: 0 } : { incomeType });
                  }}
                >
                  {(Object.keys(NHI_INCOME_LABEL) as NhiIncomeType[]).map((t) => (
                    <option key={t} value={t}>
                      {NHI_INCOME_LABEL[t]}
                    </option>
                  ))}
                </select>
                {m.incomeType !== 'none' && (
                  <NumField
                    label={`${i + 1}人目の${state.year}年の合計所得金額(円)`}
                    help="給与なら、収入ではなく給与所得控除後の金額"
                    value={m.income}
                    onChange={(v) => setMember(i, { income: v })}
                  />
                )}
              </div>
            ))}
            {nhi.members.length < MAX_MEMBERS && (
              <button
                type="button"
                className="mini-btn nhi-add"
                onClick={() => patch({ members: [...nhi.members, { age: 'adult', incomeType: 'none', income: 0 }] })}
              >
                ＋ 加入者を追加
              </button>
            )}
          </div>

          <div className="field">
            <span>お住まいの市区町村の料率</span>
            <small className="help">
              「(市区町村名) 国民健康保険料 料率」で検索すると、市区町村のページに載っています。平等割がない市区町村は空欄のままにします。
              {fy}年度の料率がまだ発表されていなければ、いまの年度の料率で概算できます。
            </small>
            <div className="bal-grid">
              <div className="bal-row nhi-row bal-head">
                <span />
                <span>所得割(%)</span>
                <span>均等割(円/人)</span>
                <span>平等割(円/世帯)</span>
              </div>
              {NHI_PARTS.map((part) => {
                const set = (p: Partial<NhiRate>) =>
                  patch({ rates: { ...nhi.rates, [part]: { ...nhi.rates[part], ...p } } });
                const r = nhi.rates[part];
                const name = NHI_PART_LABEL[part];
                return (
                  <div key={part} className="bal-row nhi-row">
                    <span>{name}</span>
                    <RateInput label={`${name}の所得割(%)`} value={r.rate} onChange={(v) => set({ rate: Math.min(100, v) })} />
                    <RateInput label={`${name}の均等割(円)`} value={r.perCapita} onChange={(v) => set({ perCapita: Math.round(v) })} />
                    <RateInput
                      label={`${name}の平等割(円)`}
                      value={r.perHousehold}
                      onChange={(v) => set({ perHousehold: Math.round(v) })}
                    />
                  </div>
                );
              })}
            </div>
            <small className="help">
              子ども・子育て支援金分の均等割に「18歳以上均等割」がある場合は、合計した額を入力してください。資産割がある市区町村の資産割は計算しません。
            </small>
          </div>

          {calc.nhi ? (
            <p className="help">
              → {fy}年度の国民健康保険料の概算 <strong>{yen(calc.nhi.total)}</strong>(月平均 {yen(calc.nhi.total / 12)}
              )。内訳は「申告」タブに表示します。
            </p>
          ) : (
            !hasNhiRates(nhi.rates) && <p className="warn-box">料率を入力すると、保険料の概算を表示します。</p>
          )}
        </>
      )}
    </>
  );
}
