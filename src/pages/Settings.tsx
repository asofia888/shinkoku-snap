import { useRef } from 'react';
import { sanitizeState, useStore } from '../store';
import { DEFAULT_SETTINGS, FILING_LABEL, FilingType } from '../types';
import { makeDemoData } from '../lib/demo';
import { downloadText, readFileText } from '../lib/csv';

const FILING_TYPES: FilingType[] = ['blue65', 'blue55', 'blue10', 'white'];

const FILING_HELP: Record<FilingType, string> = {
  blue65: '複式簿記+e-Tax申告(または電子帳簿保存)',
  blue55: '複式簿記で紙申告',
  blue10: '簡易簿記',
  white: '青色申告の承認を受けていない場合',
};

interface NumFieldProps {
  label: string;
  help?: string;
  value: number;
  onChange: (v: number) => void;
}

function NumField({ label, help, value, onChange }: NumFieldProps) {
  return (
    <label className="field">
      <span>{label}</span>
      <input
        type="number"
        inputMode="numeric"
        min={0}
        value={value === 0 ? '' : value}
        placeholder="0"
        onChange={(e) => {
          const n = Math.round(Number(e.target.value));
          onChange(Number.isFinite(n) && n > 0 ? n : 0);
        }}
      />
      {help && <small className="help">{help}</small>}
    </label>
  );
}

export function Settings() {
  const { state, actions } = useStore();
  const s = state.settings;
  const fileRef = useRef<HTMLInputElement>(null);

  const loadDemo = () => {
    if (state.transactions.length > 0 && !confirm('サンプルデータを追加します。よろしいですか?')) return;
    const demo = makeDemoData(state.year);
    actions.addTxs(demo.transactions);
    actions.patchSettings(demo.settings);
    alert(`${demo.transactions.length}件のサンプル取引を追加しました。`);
  };

  const exportJson = () => {
    downloadText(
      `shinkoku-snap-backup-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify({ ...state, exportedAt: new Date().toISOString() }, null, 2),
      'application/json',
    );
  };

  const importJson = async (file: File) => {
    try {
      const data = JSON.parse(await readFileText(file));
      const next = sanitizeState(data);
      if (next.transactions.length === 0 && !confirm('取引が0件のバックアップです。読み込みますか?')) return;
      if (!confirm(`バックアップ(取引${next.transactions.length}件)で現在のデータを置き換えます。よろしいですか?`))
        return;
      actions.replaceAll(next);
      alert('バックアップを読み込みました。');
    } catch {
      alert('バックアップファイルの読み込みに失敗しました。');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const clearAll = () => {
    if (!confirm('すべての取引と設定を削除します。この操作は元に戻せません。よろしいですか?')) return;
    actions.replaceAll({
      transactions: [],
      settings: { ...DEFAULT_SETTINGS },
      year: new Date().getFullYear(),
    });
  };

  return (
    <div className="page">
      <header className="page-head">
        <h1>設定</h1>
      </header>

      <div className="card">
        <h3>申告区分</h3>
        <div className="radio-col">
          {FILING_TYPES.map((ft) => (
            <label key={ft} className={`filing-option ${s.filingType === ft ? 'on' : ''}`}>
              <input
                type="radio"
                name="filing"
                checked={s.filingType === ft}
                onChange={() => actions.patchSettings({ filingType: ft })}
              />
              <span>
                {FILING_LABEL[ft]}
                <small>{FILING_HELP[ft]}</small>
              </span>
            </label>
          ))}
        </div>
      </div>

      <div className="card">
        <h3>所得控除など</h3>
        <NumField
          label="社会保険料控除(円)"
          help="国民年金・国民健康保険などの年間支払額"
          value={s.socialInsurance}
          onChange={(v) => actions.patchSettings({ socialInsurance: v })}
        />
        <NumField
          label="小規模企業共済等掛金控除(円)"
          help="iDeCo・小規模企業共済の年間掛金"
          value={s.ideco}
          onChange={(v) => actions.patchSettings({ ideco: v })}
        />
        <NumField
          label="生命保険料控除(円)"
          help="計算済みの控除額を入力(最大12万円)"
          value={s.lifeInsurance}
          onChange={(v) => actions.patchSettings({ lifeInsurance: v })}
        />
        <NumField
          label="支払った医療費(円)"
          help="控除額は自動計算されます(10万円または所得の5%を超えた分)"
          value={s.medical}
          onChange={(v) => actions.patchSettings({ medical: v })}
        />
        <NumField
          label="寄附金・ふるさと納税(円)"
          help="控除額は自動計算されます(寄附額−2,000円)"
          value={s.donation}
          onChange={(v) => actions.patchSettings({ donation: v })}
        />
        <label className="field check">
          <input
            type="checkbox"
            checked={s.spouse}
            onChange={(e) => actions.patchSettings({ spouse: e.target.checked })}
          />
          <span>配偶者控除を受ける(配偶者の所得が58万円以下)</span>
        </label>
        <NumField
          label="扶養親族の人数(16歳以上)"
          value={s.dependents}
          onChange={(v) => actions.patchSettings({ dependents: v })}
        />
        <NumField
          label="特定扶養親族の人数(19〜23歳)"
          value={s.dependentsSpecial}
          onChange={(v) => actions.patchSettings({ dependentsSpecial: v })}
        />
        <NumField
          label="その他の所得控除(円)"
          help="寡婦・ひとり親・障害者控除などの合計"
          value={s.otherDeductions}
          onChange={(v) => actions.patchSettings({ otherDeductions: v })}
        />
      </div>

      <div className="card">
        <h3>源泉徴収</h3>
        <NumField
          label="源泉徴収税額の合計(円)"
          help="支払調書・支払明細に記載された源泉徴収税額(報酬の10.21%など)"
          value={s.withholding}
          onChange={(v) => actions.patchSettings({ withholding: v })}
        />
      </div>

      <div className="card">
        <h3>データ管理</h3>
        <div className="data-actions">
          <button className="btn ghost" onClick={loadDemo}>
            サンプルデータを読み込む
          </button>
          <button className="btn ghost" onClick={exportJson}>
            バックアップを書き出す(JSON)
          </button>
          <button className="btn ghost" onClick={() => fileRef.current?.click()}>
            バックアップを読み込む
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void importJson(f);
            }}
          />
          <button className="btn danger" onClick={clearAll}>
            すべてのデータを削除
          </button>
        </div>
        <p className="help">データはこの端末のブラウザ(localStorage)にのみ保存されます。</p>
      </div>

      <p className="disclaimer">
        申告スナップ v1.0 — タックスナップを参考にした個人用確定申告アプリ。税額は令和7・8年分(2025・2026年)の税制に基づく簡易計算です。
      </p>
    </div>
  );
}
