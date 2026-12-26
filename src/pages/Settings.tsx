import { useMemo, useRef } from 'react';
import { sanitizeState, useStore } from '../store';
import { FILING_LABEL, FILING_TYPES, FilingType } from '../types';
import { makeDemoData, unsetOnly } from '../lib/demo';
import { readFileText } from '../lib/csv';
import { downloadBackup } from '../lib/backup';
import { fullDate, isoDate } from '../lib/format';
import {
  baseRevenueOf,
  blueDeductionLimit,
  businessRevenueOf,
  computeTax,
  dependentIncomeLimit,
  specificRelativeDeduction,
} from '../lib/tax';
import { SIMPLIFIED_TYPES, specialMethodStatus } from '../lib/consumptionTax';
import { lifeInsuranceDeductions } from '../lib/lifeInsurance';
import { defaultTaxYear } from '../lib/deadlines';
import { NumField } from '../components/NumField';
import { BalanceFields } from '../components/BalanceFields';
import { NhiFields } from '../components/NhiFields';
import { YearSelect } from '../components/YearSelect';

/** 個人事業税の税率と主な業種 */
const BUSINESS_TAX_RATES: { rate: number; label: string }[] = [
  { rate: 5, label: '5%: 物品販売・飲食店・不動産貸付・デザイン・コンサルタント・広告・写真・士業など(多くの業種)' },
  { rate: 4, label: '4%: 畜産業・水産業など(第2種事業)' },
  { rate: 3, label: '3%: あんま・マッサージ・はり・きゅうなど' },
  { rate: 0, label: '対象外: 法定業種に当たらない(文筆業・作家・芸術家など)' },
];

const FILING_HELP: Record<FilingType, string> = {
  blue75:
    'e-Taxで提出し、仕訳帳・総勘定元帳を優良な電子帳簿として保存している場合(2027年分からは請求書等のデータ保存でも可)',
  blue65: '複式簿記で記帳し、e-Taxで提出する場合。このアプリの仕訳帳・総勘定元帳・貸借対照表を使えます',
  blue55: '複式簿記で記帳し、確定申告書を紙で提出する場合(2027年分からは10万円控除)',
  blue10: '簡易簿記(収支の記録だけ)の場合。2027年分からは、2年前の収入が1,000万円を超えると控除なし',
  white: '青色申告承認申請書を提出していない場合はこちら(わからなければこちら)',
};

export function Settings() {
  const { state, settings: s, settingsFor, carriedFrom, actions, backup } = useStore();
  const limitMan = dependentIncomeLimit(state.year) / 10_000;
  // 所得の上限に相当する給与収入(給与だけの場合)
  const salaryLimitMan = state.year >= 2026 ? 136 : state.year === 2025 ? 123 : 103;
  const calc = useMemo(() => computeTax(state.transactions, s, state.year), [state.transactions, s, state.year]);
  const life = lifeInsuranceDeductions(s);
  const spouseItem = calc.deductionItems.find((d) => d.label === '配偶者控除' || d.label === '配偶者特別控除');
  // 前年分の計算で生じた、本年に繰り越せる損失
  const prevCalc = useMemo(
    () => computeTax(state.transactions, settingsFor(state.year - 1), state.year - 1),
    [state.transactions, settingsFor, state.year],
  );
  const prior2FromTxs = businessRevenueOf(state.transactions, state.year - 2);
  const prior2Revenue = baseRevenueOf(state.transactions, s, state.year);
  const relatives = s.specificRelativeIncomes;
  const setRelatives = (list: number[]) => actions.patchSettings({ specificRelativeIncomes: list });
  const fileRef = useRef<HTMLInputElement>(null);

  const loadDemo = () => {
    const hasOwnData = state.transactions.length > 0 || Object.keys(state.yearSettings).length > 0;
    if (
      hasOwnData &&
      !confirm(
        `入力済みのデータに、${state.year}年分のサンプルの取引を追加します(税額の計算に混ざります。入力済みの設定の金額は変えません)。よろしいですか?`,
      )
    )
      return;
    const demo = makeDemoData(state.year);
    actions.addTxs(demo.transactions);
    actions.patchSettings(unsetOnly(demo.settings, s));
    alert(`${demo.transactions.length}件のサンプル取引を追加しました。`);
  };

  const exportJson = async () => {
    if (await downloadBackup(state)) actions.markBackedUp();
    else alert('バックアップは保存されていません。共有シートで「ファイルに保存」などを選んでください。');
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
      yearSettings: {},
      balances: {},
      aiCategorization: false,
      year: defaultTaxYear(),
    });
  };

  return (
    <div className="page">
      <header className="page-head">
        <h1>設定</h1>
        <YearSelect />
      </header>

      <p className="help year-note">
        申告区分・所得・控除・消費税の設定は<strong>{state.year}年分</strong>
        のものです。年分ごとに保存されるので、ほかの年分の計算は変わりません。
      </p>
      {carriedFrom !== null && (
        <p className="warn-box">
          {state.year}年分の設定はまだありません。{carriedFrom}
          年分から申告区分・家族・消費税・国民健康保険の設定だけを引き継いで表示しています(金額は0円)。内容を確認して入力すると、{state.year}
          年分の設定として保存されます。
        </p>
      )}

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
                {ft !== 'white' && `・${blueDeductionLimit(ft, state.year, prior2Revenue) / 10_000}万円控除`}
                <small>{FILING_HELP[ft]}</small>
              </span>
            </label>
          ))}
        </div>
      </div>

      <div className="card">
        <h3>給与収入(会社員の副業・掛け持ちの場合)</h3>
        <p className="help">
          会社などから給与を受け取っている場合は、源泉徴収票の金額を入力してください。事業の所得と合算して税額を計算します。
        </p>
        <NumField
          label="給与の支払金額(円)"
          help="源泉徴収票の「支払金額」。勤務先が複数ある場合は合計"
          value={s.salaryRevenue}
          onChange={(v) => actions.patchSettings({ salaryRevenue: v })}
        />
        <NumField
          label="給与の源泉徴収税額(円)"
          help="源泉徴収票の「源泉徴収税額」"
          value={s.salaryWithholding}
          onChange={(v) => actions.patchSettings({ salaryWithholding: v })}
        />
      </div>

      <div className="card">
        <h3>その他の所得</h3>
        <p className="help">該当するものだけ入力してください。</p>
        <NumField
          label="不動産所得の収入金額(円)"
          help="家賃・駐車場代などの収入"
          value={s.realEstateRevenue}
          onChange={(v) => actions.patchSettings({ realEstateRevenue: v })}
        />
        <NumField
          label="不動産所得の必要経費(円)"
          help="減価償却費・管理費・借入金の利子など。赤字は事業・給与の所得から差し引きます(土地を買うための借入金の利子分を除く)"
          value={s.realEstateExpenses}
          onChange={(v) => actions.patchSettings({ realEstateExpenses: v })}
        />
        <NumField
          label="雑所得の収入金額(円)"
          help="事業といえない副業・原稿料・暗号資産の売却益など(公的年金は対象外)"
          value={s.miscRevenue}
          onChange={(v) => actions.patchSettings({ miscRevenue: v })}
        />
        <NumField
          label="雑所得の必要経費(円)"
          help="赤字になっても、他の所得からは差し引けません"
          value={s.miscExpenses}
          onChange={(v) => actions.patchSettings({ miscExpenses: v })}
        />
        <NumField
          label="上場株式等の譲渡所得等(円・損失はマイナス)"
          help="特定口座年間取引報告書の譲渡の「差引金額」。源泉徴収ありの特定口座は申告しなくても構いませんが、損失を配当と相殺したり複数の口座を通算したりする場合に入力します。申告すると合計所得金額が増え、配偶者控除などに影響することがあります"
          value={s.stockGains}
          onChange={(v) => actions.patchSettings({ stockGains: v })}
          allowNegative
        />
        <NumField
          label="上場株式等の配当所得(分離課税で申告する額・円)"
          value={s.stockDividends}
          onChange={(v) => actions.patchSettings({ stockDividends: v })}
        />
        <NumField
          label="上場株式等で源泉徴収された所得税(円)"
          help="年間取引報告書の「源泉徴収税額(所得税)」。住民税分は含めません"
          value={s.stockWithheld}
          onChange={(v) => actions.patchSettings({ stockWithheld: v })}
        />
        <NumField
          label="上場株式等で源泉徴収された住民税(円)"
          help="年間取引報告書の住民税の欄(「株式等譲渡所得割額」と「配当割額」)の合計。住民税から差し引き、引ききれない分は還付されます"
          value={s.stockResidentWithheld}
          onChange={(v) => actions.patchSettings({ stockResidentWithheld: v })}
        />
        {s.stockWithheld > 0 && s.stockResidentWithheld === 0 && (
          <p className="warn-box">
            所得税が源泉徴収されている場合は、通常は住民税(5%)も源泉徴収されています。入力しないと住民税の概算が多めになります。
          </p>
        )}
      </div>

      <div className="card">
        <h3>所得控除など</h3>
        <NumField
          label="社会保険料控除(円)"
          help="国民年金・国民健康保険などの年間支払額。会社員は源泉徴収票の「社会保険料等の金額」も合算"
          value={s.socialInsurance}
          onChange={(v) => actions.patchSettings({ socialInsurance: v })}
        />
        <NumField
          label="小規模企業共済等掛金控除(円)"
          help="iDeCo・小規模企業共済の年間掛金"
          value={s.ideco}
          onChange={(v) => actions.patchSettings({ ideco: v })}
        />
        <p className="sub-head">生命保険料控除(支払った保険料の年額)</p>
        <p className="help">
          保険会社から届く「生命保険料控除証明書」の区分ごとに、1年間に支払った保険料(証明書の「申告額」など)を入力すると、控除額を自動計算します。新契約は2012年1月1日以後、旧契約は2011年12月31日以前に結んだ契約です。会社員の方は、源泉徴収票の「生命保険料の金額の内訳」の保険料も同じ区分に合算してください。
        </p>
        <NumField
          label="一般の生命保険料・新契約(円)"
          value={s.lifeNewGeneral}
          onChange={(v) => actions.patchSettings({ lifeNewGeneral: v })}
        />
        <NumField
          label="一般の生命保険料・旧契約(円)"
          help="旧契約の医療保険・がん保険もここに入力します"
          value={s.lifeOldGeneral}
          onChange={(v) => actions.patchSettings({ lifeOldGeneral: v })}
        />
        <NumField
          label="介護医療保険料(円)"
          help="2012年以後に契約した医療保険・がん保険・介護保険など"
          value={s.lifeCare}
          onChange={(v) => actions.patchSettings({ lifeCare: v })}
        />
        <NumField
          label="個人年金保険料・新契約(円)"
          help="「個人年金保険料税制適格特約」が付いた契約だけ。付いていない個人年金保険は一般の生命保険料に入力します"
          value={s.lifeNewPension}
          onChange={(v) => actions.patchSettings({ lifeNewPension: v })}
        />
        <NumField
          label="個人年金保険料・旧契約(円)"
          value={s.lifeOldPension}
          onChange={(v) => actions.patchSettings({ lifeOldPension: v })}
        />
        {life.source === 'premiums' && (
          <p className="help">
            → 生命保険料控除 所得税{life.income.toLocaleString('ja-JP')}円・住民税{life.resident.toLocaleString('ja-JP')}
            円が適用されます
            {s.lifeInsurance > 0 && `(以前に入力した控除額${s.lifeInsurance.toLocaleString('ja-JP')}円は使っていません)`}
          </p>
        )}
        {life.source === 'legacy' && (
          <p className="warn-box">
            以前に入力した控除額{s.lifeInsurance.toLocaleString('ja-JP')}
            円で計算しています(住民税は概算)。上の欄に支払った保険料を入力すると、所得税・住民税とも正確に自動計算します。
            <br />
            <button type="button" className="mini-btn" onClick={() => actions.patchSettings({ lifeInsurance: 0 })}>
              以前の入力を消す
            </button>
          </p>
        )}
        <NumField
          label="支払った地震保険料(円)"
          help="自宅などの地震保険料の年間支払額。控除額は自動計算されます(所得税は最大5万円、住民税は半額で最大2.5万円)。旧長期損害保険料は「その他の所得控除」に"
          value={s.earthquakeInsurance}
          onChange={(v) => actions.patchSettings({ earthquakeInsurance: v })}
        />
        <NumField
          label="支払った医療費(円)"
          help="控除額は自動計算されます(10万円または所得の5%を超えた分)"
          value={s.medical}
          onChange={(v) => actions.patchSettings({ medical: v })}
        />
        <NumField
          label="寄附金・ふるさと納税(円)"
          help="ふるさと納税として計算します。所得税は寄附金控除(寄附額−2,000円)、住民税は基本分+特例分の税額控除を自動計算します。確定申告をするとワンストップ特例は使えないため、すべての寄附を入力してください"
          value={s.donation}
          onChange={(v) => actions.patchSettings({ donation: v })}
        />
        <label className="field check">
          <input
            type="checkbox"
            checked={s.spouse}
            onChange={(e) => actions.patchSettings({ spouse: e.target.checked })}
          />
          <span>配偶者がいる(生計を一にしている)</span>
        </label>
        {s.spouse && (
          <>
            <NumField
              label="配偶者の合計所得金額(円)"
              help={`給与(パート)だけなら給与収入から給与所得控除を引いた額。${state.year}年分は給与収入${salaryLimitMan}万円以下なら所得${limitMan}万円以下で配偶者控除、所得133万円以下なら配偶者特別控除の対象です。事業専従者として給与を受けている配偶者は対象外です。`}
              value={s.spouseIncome}
              onChange={(v) => actions.patchSettings({ spouseIncome: v })}
            />
            <label className="field check">
              <input
                type="checkbox"
                checked={s.spouseElderly}
                onChange={(e) => actions.patchSettings({ spouseElderly: e.target.checked })}
              />
              <span>配偶者が70歳以上({state.year}年12月31日時点)</span>
            </label>
            <p className="help">
              {s.familySpouseWorker
                ? '→ 配偶者が事業専従者のため、配偶者控除・配偶者特別控除は受けられません'
                : spouseItem
                  ? `→ ${spouseItem.label} ${spouseItem.amount.toLocaleString('ja-JP')}円が適用されます`
                  : '→ 配偶者またはご本人の所得が上限を超えるため、配偶者控除・配偶者特別控除は受けられません'}
            </p>
          </>
        )}
        <NumField
          label="一般の扶養親族の人数(16〜18歳・23〜69歳)"
          help={`年齢は${state.year}年12月31日時点。${state.year}年分は合計所得が${limitMan}万円以下(給与だけなら給与収入${salaryLimitMan}万円以下)の親族が対象`}
          value={s.dependents}
          onChange={(v) => actions.patchSettings({ dependents: v })}
        />
        <NumField
          label="特定扶養親族の人数(19〜22歳)"
          value={s.dependentsSpecial}
          onChange={(v) => actions.patchSettings({ dependentsSpecial: v })}
        />
        {state.year >= 2025 && (
          <div className="field">
            <span>特定親族(19〜22歳で、合計所得が{limitMan}万円超123万円以下の親族)の合計所得金額</span>
            {relatives.map((inc, i) => (
              <div key={i} className="ratio-row">
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={inc === 0 ? '' : inc}
                  placeholder="0"
                  aria-label={`特定親族${i + 1}人目の合計所得金額`}
                  onChange={(e) => {
                    const n = Math.round(Number(e.target.value));
                    setRelatives(relatives.map((x, j) => (j === i ? (Number.isFinite(n) && n > 0 ? n : 0) : x)));
                  }}
                />
                <small className="relative-result">
                  {specificRelativeDeduction(state.year, inc) > 0
                    ? `控除 ${specificRelativeDeduction(state.year, inc).toLocaleString('ja-JP')}円`
                    : inc <= dependentIncomeLimit(state.year)
                      ? '特定扶養親族へ'
                      : '対象外'}
                </small>
                <button type="button" className="mini-btn" onClick={() => setRelatives(relatives.filter((_, j) => j !== i))}>
                  削除
                </button>
              </div>
            ))}
            {relatives.length < 10 && (
              <button type="button" className="mini-btn add-btn" onClick={() => setRelatives([...relatives, 0])}>
                ＋ 特定親族を追加
              </button>
            )}
            <small className="help">
              給与(アルバイト)だけなら給与収入から給与所得控除を引いた額(給与収入{salaryLimitMan}万円超〜{state.year >= 2026 ? 197 : 188}
              万円以下が対象)。所得が{limitMan}万円以下の場合は上の「特定扶養親族」に数えてください。
            </small>
          </div>
        )}
        <NumField
          label="老人扶養親族の人数(70歳以上・同居老親等以外)"
          value={s.dependentsElderly}
          onChange={(v) => actions.patchSettings({ dependentsElderly: v })}
        />
        <NumField
          label="同居老親等の人数(70歳以上の父母・祖父母で同居)"
          value={s.dependentsElderlyCohabiting}
          onChange={(v) => actions.patchSettings({ dependentsElderlyCohabiting: v })}
        />
        <NumField
          label="16歳未満の扶養親族の人数"
          help={`扶養控除はありませんが、住民税が非課税になる所得の判定に使います${state.year === 2024 ? '。令和6年分の定額減税(1人3万円)の人数にも入ります' : ''}`}
          value={s.dependentsUnder16}
          onChange={(v) => actions.patchSettings({ dependentsUnder16: v })}
        />
        <NumField
          label="その他の所得控除(円)"
          help="寡婦・ひとり親・障害者・勤労学生控除などの合計(住民税も同じ額で概算します)"
          value={s.otherDeductions}
          onChange={(v) => actions.patchSettings({ otherDeductions: v })}
        />
      </div>

      <div className="card">
        <h3>事業専従者(家族従業員)</h3>
        <p className="help">
          生計を一にする15歳以上の親族で、1年のうち6か月を超えて事業に専ら従事している人。専従者は配偶者控除・扶養控除の対象になりません。
          {s.filingType === 'white'
            ? '白色申告では給与を経費にできない代わりに、事業専従者控除(配偶者86万円・その他1人50万円まで)を自動で差し引きます。'
            : '青色申告では「青色事業専従者給与に関する届出書」の範囲で支払った給与を、勘定科目「専従者給与」で記録すると経費になります。'}
        </p>
        <label className="field check">
          <input
            type="checkbox"
            checked={s.familySpouseWorker}
            onChange={(e) => actions.patchSettings({ familySpouseWorker: e.target.checked })}
          />
          <span>配偶者が事業専従者</span>
        </label>
        <NumField
          label="配偶者以外の事業専従者の人数"
          value={s.familyWorkers}
          onChange={(v) => actions.patchSettings({ familyWorkers: Math.min(10, v) })}
        />
        {calc.familyDeduction > 0 && (
          <p className="help">→ 事業専従者控除 {calc.familyDeduction.toLocaleString('ja-JP')}円を差し引きます</p>
        )}
      </div>

      <div className="card">
        <h3>源泉徴収・予定納税</h3>
        <p className="help">
          報酬の源泉徴収税額は、取引の編集画面で売上ごとに入力すると自動で集計されます(
          {state.year}年分は{calc.withholdingFromTxs.toLocaleString('ja-JP')}円)。
        </p>
        <NumField
          label="取引に入力していない報酬の源泉徴収税額(円)"
          help="支払調書・支払明細の源泉徴収税額のうち、取引ごとに入力していない分。取引に入力した分と二重にならないようにしてください"
          value={s.withholding}
          onChange={(v) => actions.patchSettings({ withholding: v })}
        />
        <NumField
          label="予定納税額(円)"
          help="7月・11月に納めた所得税の予定納税(第1期・第2期)の合計。前年の申告納税額が15万円以上だと、6月ごろ税務署から通知が届きます"
          value={s.prepaidTax}
          onChange={(v) => actions.patchSettings({ prepaidTax: v })}
        />
      </div>

      <div className="card">
        <h3>住宅ローン控除・損失の繰越</h3>
        <NumField
          label="住宅借入金等特別控除額(円)"
          help="「(特定増改築等)住宅借入金等特別控除額の計算明細書」で計算した控除額。所得税から引ききれない分は住民税から差し引きます(所得税の課税所得の5%・97,500円まで)"
          value={s.housingLoanCredit}
          onChange={(v) => actions.patchSettings({ housingLoanCredit: v })}
        />
        <NumField
          label="前年から繰り越された純損失(円)"
          help="青色申告をした年の事業などの赤字のうち、まだ差し引いていない額(前年の確定申告書第四表の「翌年以後に繰り越す損失額」)。3年を過ぎた分は含めません"
          value={s.carriedLoss}
          onChange={(v) => actions.patchSettings({ carriedLoss: v })}
        />
        {prevCalc.lossToCarry > 0 && prevCalc.lossToCarry !== s.carriedLoss && (
          <p className="warn-box">
            {state.year - 1}年分の計算では、翌年に繰り越せる純損失が{prevCalc.lossToCarry.toLocaleString('ja-JP')}円あります。
            <button type="button" className="mini-btn" onClick={() => actions.patchSettings({ carriedLoss: prevCalc.lossToCarry })}>
              この金額を入力
            </button>
          </p>
        )}
        <NumField
          label="前年から繰り越された上場株式等の譲渡損失(円)"
          help="確定申告で繰り越した上場株式等の譲渡損失のうち、まだ差し引いていない額(3年以内)。株式等の譲渡・配当所得から差し引きます"
          value={s.carriedStockLoss}
          onChange={(v) => actions.patchSettings({ carriedStockLoss: v })}
        />
        {prevCalc.stockLossToCarry > 0 && prevCalc.stockLossToCarry !== s.carriedStockLoss && (
          <p className="warn-box">
            {state.year - 1}年分の計算では、翌年に繰り越せる上場株式等の譲渡損失が
            {prevCalc.stockLossToCarry.toLocaleString('ja-JP')}円あります。
            <button
              type="button"
              className="mini-btn"
              onClick={() => actions.patchSettings({ carriedStockLoss: prevCalc.stockLossToCarry })}
            >
              この金額を入力
            </button>
          </p>
        )}
      </div>

      <div className="card">
        <h3>個人事業税</h3>
        <label className="field">
          <span>業種と税率</span>
          <select
            value={s.businessTaxRate}
            onChange={(e) => actions.patchSettings({ businessTaxRate: Number(e.target.value) })}
          >
            {BUSINESS_TAX_RATES.map((b) => (
              <option key={b.rate} value={b.rate}>
                {b.label}
              </option>
            ))}
          </select>
        </label>
        <p className="help">
          事業主控除290万円を差し引いて概算します。プログラマー・ライターなど業種の判断が分かれる場合は、都道府県税事務所に確認してください。
        </p>
      </div>

      <div className="card">
        <h3>国民健康保険料(翌年度の概算)</h3>
        <NhiFields calc={calc} />
      </div>

      <div className="card">
        <h3>消費税(インボイス)</h3>
        <NumField
          label={`${state.year - 2}年(2年前)の事業の収入金額(円)`}
          help={`消費税の納税義務と、簡易簿記の青色申告特別控除(2027年分から)の判定に使います。空欄なら登録済みの${state.year - 2}年の取引から集計します(現在${prior2FromTxs.toLocaleString('ja-JP')}円)。このアプリに${state.year - 2}年の取引をすべては登録していない場合に入力してください`}
          value={s.baseYearRevenue}
          onChange={(v) => actions.patchSettings({ baseYearRevenue: v })}
        />
        <label className="field check">
          <input
            type="checkbox"
            checked={s.ctTaxable}
            onChange={(e) => actions.patchSettings({ ctTaxable: e.target.checked })}
          />
          <span>消費税の課税事業者である(インボイス登録している、または2年前の売上が1,000万円超)</span>
        </label>
        {s.ctTaxable && (
          <div className="radio-col">
            <label className={`filing-option ${s.ctMethod === 'special' ? 'on' : ''}`}>
              <input
                type="radio"
                name="ct-method"
                checked={s.ctMethod === 'special'}
                onChange={() => actions.patchSettings({ ctMethod: 'special' })}
              />
              <span>
                2割特例・3割特例
                <small>
                  インボイス登録をきっかけに課税事業者になった個人事業者向け。売上の消費税の2割(2026年分まで)・3割(2027・2028年分)を納めます
                </small>
              </span>
            </label>
            <label className={`filing-option ${s.ctMethod === 'simplified' ? 'on' : ''}`}>
              <input
                type="radio"
                name="ct-method"
                checked={s.ctMethod === 'simplified'}
                onChange={() => actions.patchSettings({ ctMethod: 'simplified' })}
              />
              <span>
                簡易課税
                <small>事前に「簡易課税制度選択届出書」の提出が必要。売上の消費税に業種ごとのみなし仕入率を掛けて計算します</small>
              </span>
            </label>
            {s.ctMethod === 'special' && specialMethodStatus(prior2Revenue) !== 'ok' && (
              <p className="warn-box">
                {specialMethodStatus(prior2Revenue) === 'unavailable'
                  ? `${state.year - 2}年の売上が1,000万円を超えているため、${state.year}年分は2割特例・3割特例を使えません。一般課税で計算します。簡易課税の届出をしている場合は簡易課税を選んでください。`
                  : `${state.year - 2}年の売上が1,000万円を超えています。課税売上高(課税事業者だった年は税抜き)が1,000万円を超えていれば、2割特例・3割特例は使えません。`}
              </p>
            )}
            {s.ctMethod === 'simplified' && (
              <label className="field">
                <span>事業区分</span>
                <select
                  value={s.ctSimplifiedType}
                  onChange={(e) => actions.patchSettings({ ctSimplifiedType: Number(e.target.value) })}
                >
                  {SIMPLIFIED_TYPES.map((t) => (
                    <option key={t.type} value={t.type}>
                      {t.label} みなし仕入率{t.rate}%
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className={`filing-option ${s.ctMethod === 'general' ? 'on' : ''}`}>
              <input
                type="radio"
                name="ct-method"
                checked={s.ctMethod === 'general'}
                onChange={() => actions.patchSettings({ ctMethod: 'general' })}
              />
              <span>
                一般課税(本則課税)
                <small>売上の消費税から経費の消費税を差し引きます。取引ごとに税区分とインボイスの有無を設定してください</small>
              </span>
            </label>
          </div>
        )}
        <p className="help">
          取引の金額は税込みとして計算します。売上の税区分(10%・軽減税率)は取引の編集画面で変更できます。計算結果は「申告」タブに表示されます。
        </p>
      </div>

      <div className="card">
        <h3>{state.year}年の期首・期末残高(在庫・貸借対照表)</h3>
        <p className="help">
          商品の在庫がある場合は、棚卸資産を入力すると売上原価に反映されます。複式簿記で青色申告する場合は、ほかの残高も入力すると「申告」タブに貸借対照表と帳簿(CSV)を作れます。事業用と個人のお金を分けていない場合は空欄のままで構いません。
        </p>
        <BalanceFields />
      </div>

      <div className="card">
        <h3>AI勘定科目の自動判定(すべての年分で共通)</h3>
        <label className="field check">
          <input
            type="checkbox"
            checked={s.aiCategorization}
            onChange={(e) => actions.patchSettings({ aiCategorization: e.target.checked })}
          />
          <span>AIで勘定科目を自動判定する</span>
        </label>
        <p className="help">
          オンにすると、取引の<strong>摘要のみ</strong>をサーバー経由でAI(Gemini)に送信し、勘定科目を推定します。
          金額・日付・メモなど他のデータは送信されません。オフのときは、従来どおり端末内のキーワード判定のみで動作します。
        </p>
        <p className="help">
          サーバーに無料枠のGemini APIキーを設定している場合、送信した摘要はGoogleのサービス改善に使われ、人が読むこともあります(Googleの利用規約による)。取引先名など知られたくない内容がある場合は、オフのまま使うか、有料枠のAPIキーを使ってください。
        </p>
      </div>

      <div className="card">
        <h3>データ管理(すべての年分で共通)</h3>
        <div className="data-actions">
          <button className="btn ghost" onClick={loadDemo}>
            サンプルデータを読み込む
          </button>
          <button className="btn ghost" onClick={() => void exportJson()}>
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
        <p className="help">
          前回のバックアップ:{' '}
          {backup.lastBackupAt === null ? 'まだありません' : fullDate(isoDate(new Date(backup.lastBackupAt)))}
        </p>
        <p className="help">
          データはこの端末のブラウザ(localStorage)にのみ保存されます。ブラウザの履歴・サイトデータを削除したり端末を買い替えたりすると消えるため、定期的にバックアップを書き出して、パソコンやクラウドに保管してください。
        </p>
        <p className="help">
          iPhone・iPadのSafariでは、このサイトを7日以上開かないとデータが消えることがあります。「ホーム画面に追加」して使うと消えにくくなります(ホーム画面のアプリはSafariとデータが別になるため、先にバックアップを書き出し、ホーム画面のアプリで読み込んでください)。
        </p>
      </div>

      <p className="disclaimer">
        申告スナップ v1.0 — タックスナップを参考にした個人用確定申告アプリ。税額は令和7〜9年分(2025〜2027年)の税制に基づく簡易計算です。
      </p>
    </div>
  );
}
