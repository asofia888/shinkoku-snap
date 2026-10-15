import { useMemo } from 'react';
import { useStore } from '../store';
import { ASSET_THRESHOLD, computeTax, TAX_RULES_LATEST_YEAR } from '../lib/tax';
import { computeConsumptionTax } from '../lib/consumptionTax';
import { fullDate, yen } from '../lib/format';
import { categoryLabel } from '../data/categories';
import { downloadText, transactionsToCsv } from '../lib/csv';
import { YearSelect } from '../components/YearSelect';
import { ConsumptionTaxCard } from '../components/report/ConsumptionTaxCard';
import { BalanceSheetCard } from '../components/report/BalanceSheetCard';
import { assetLabel, FILING_LABEL } from '../types';

export function Report() {
  const { state } = useStore();
  const { settings, year } = state;
  const calc = useMemo(
    () => computeTax(state.transactions, settings, year),
    [state.transactions, settings, year],
  );
  const ct = useMemo(
    () => computeConsumptionTax(state.transactions, settings, year),
    [state.transactions, settings, year],
  );

  const exportCsv = () => {
    const txs = state.transactions
      .filter((t) => t.date.startsWith(`${year}-`))
      .sort((a, b) => a.date.localeCompare(b.date));
    downloadText(`shinkoku-${year}-transactions.csv`, transactionsToCsv(txs));
  };

  const ft = settings.filingType;
  const doubleEntry = ft === 'blue75' || ft === 'blue65' || ft === 'blue55';
  const refund = calc.finalTax < 0;
  const hasSalary = calc.salaryRevenue > 0;
  const hasRealEstate = settings.realEstateRevenue > 0 || settings.realEstateExpenses > 0;
  const hasMisc = settings.miscRevenue > 0;
  const hasStock = settings.stockGains !== 0 || settings.stockDividends > 0;
  const hasOtherIncome = hasSalary || hasRealEstate || hasMisc || hasStock;
  const yearTxs = state.transactions.filter(
    (t) => t.status === 'business' && t.type === 'expense' && t.date.startsWith(`${year}-`),
  );
  // 資産の設定がない高額の消耗品費・雑費(パソコンなどの機材の可能性)
  const possibleAssets = yearTxs.filter(
    (t) => !t.asset && t.amount >= ASSET_THRESHOLD && (t.category === 'supplies' || t.category === 'misc'),
  ).length;
  const smallAssetOnWhite = ft === 'white' && yearTxs.some((t) => t.asset?.method === 'small');
  const depreciationTotal = calc.assets.reduce((sum, a) => sum + a.businessDepreciation, 0);
  // 売上原価を別に表示する場合は、仕入高を経費の一覧から外す
  const expenseRows = calc.cogs ? calc.expensesByCategory.filter((e) => e.category !== 'purchases') : calc.expensesByCategory;

  return (
    <div className="page report">
      <header className="page-head">
        <h1>申告サマリー</h1>
        <YearSelect />
      </header>

      <p className="report-sub">
        {year}年分・{FILING_LABEL[ft]}
        {ft !== 'white' && `・${calc.blueLimit / 10_000}万円控除`}
      </p>

      {ft === 'blue75' && (
        <p className="warn-box">
          この控除には、仕訳帳・総勘定元帳を「優良な電子帳簿」の要件(訂正・削除の履歴の保存など)を満たすソフトで保存し、届出をする必要があります。このアプリのCSVだけでは要件を満たしません。
        </p>
      )}
      {year >= 2027 && ft === 'blue55' && (
        <p className="warn-box">
          2027年分から、複式簿記でも紙で提出する場合の青色申告特別控除は10万円になりました。e-Taxで提出すると65万円です。
        </p>
      )}
      {year >= 2027 && ft === 'blue10' && calc.blueLimit === 0 && (
        <p className="warn-box">
          {year - 2}
          年の収入が1,000万円を超えているため、2027年分からは簡易簿記では青色申告特別控除を受けられません。複式簿記ならe-Taxで65万円の控除を受けられます。
        </p>
      )}
      {hasSalary && calc.businessIncome + calc.realEstateIncome + calc.miscIncome <= 200_000 && (
        <p className="warn-box">
          給与所得者で給与以外の所得が20万円以下なら、所得税の確定申告は不要な場合があります(給与が1か所で年末調整済みの場合など)。ただし住民税の申告は必要です。医療費控除などで確定申告する場合は、これらの所得も含めて申告します。
        </p>
      )}
      {possibleAssets > 0 && (
        <p className="warn-box">
          10万円以上の消耗品費・雑費が{possibleAssets}
          件あります。パソコンなどの機材なら、原則として購入した年に全額を経費にできません。「取引」タブで該当の取引を開き、減価償却の扱いを設定してください。
        </p>
      )}
      {smallAssetOnWhite && (
        <p className="warn-box">
          少額減価償却資産の特例(30万円未満を全額経費)は青色申告の人だけが使えます。白色申告の場合は、該当の取引を一括償却資産(20万円未満)か定額法に変更してください。
        </p>
      )}
      {year > TAX_RULES_LATEST_YEAR && (
        <p className="warn-box">
          {year}年分の基礎控除は未確定のため、令和8・9年分(2026・2027年分)の額で仮計算しています。
        </p>
      )}

      <div className="card table-card">
        <h3>収支内訳(損益)</h3>
        <table>
          <tbody>
            <tr className="strong">
              <td>売上(収入)金額</td>
              <td>{yen(calc.revenue)}</td>
            </tr>
            {calc.cogs && (
              <>
                <tr className="indent">
                  <td>期首商品棚卸高</td>
                  <td>{yen(calc.cogs.opening)}</td>
                </tr>
                <tr className="indent">
                  <td>仕入金額</td>
                  <td>{yen(calc.cogs.purchases)}</td>
                </tr>
                <tr className="indent">
                  <td>期末商品棚卸高</td>
                  <td>−{yen(calc.cogs.closing).slice(1)}</td>
                </tr>
                <tr>
                  <td>売上原価</td>
                  <td>{yen(calc.cogs.total)}</td>
                </tr>
              </>
            )}
            {expenseRows.map((e) => (
              <tr key={e.category} className="indent">
                <td>{categoryLabel(e.category)}</td>
                <td>{yen(e.amount)}</td>
              </tr>
            ))}
            <tr className="strong">
              <td>{calc.cogs ? '売上原価・経費合計' : '経費合計'}</td>
              <td>{yen(calc.expenseTotal)}</td>
            </tr>
            <tr>
              <td>差引金額</td>
              <td>{yen(calc.profit)}</td>
            </tr>
            <tr>
              <td>青色申告特別控除</td>
              <td>−{yen(calc.blueDeduction).slice(1)}</td>
            </tr>
            <tr className="strong total">
              <td>{hasOtherIncome ? '事業所得' : '事業所得(合計所得金額)'}</td>
              <td>{yen(calc.businessIncome)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      {hasOtherIncome && (
        <div className="card table-card">
          <h3>所得の合計</h3>
          <table>
            <tbody>
              <tr>
                <td>事業所得</td>
                <td>{yen(calc.businessIncome)}</td>
              </tr>
              {hasRealEstate && (
                <tr>
                  <td>
                    不動産所得
                    {calc.realEstateBlue > 0 && (
                      <small className="asset-detail">青色申告特別控除 {yen(calc.realEstateBlue)} を差し引き後</small>
                    )}
                  </td>
                  <td>{yen(calc.realEstateIncome)}</td>
                </tr>
              )}
              {hasSalary && (
                <tr>
                  <td>給与所得(給与収入 {yen(calc.salaryRevenue)})</td>
                  <td>{yen(calc.salaryIncome)}</td>
                </tr>
              )}
              {hasMisc && (
                <tr>
                  <td>雑所得</td>
                  <td>{yen(calc.miscIncome)}</td>
                </tr>
              )}
              <tr className="strong">
                <td>総所得金額</td>
                <td>{yen(calc.generalIncome)}</td>
              </tr>
              {hasStock && (
                <tr>
                  <td>上場株式等の譲渡・配当所得(申告分離課税)</td>
                  <td>{yen(calc.stockIncome)}</td>
                </tr>
              )}
              <tr className="strong total">
                <td>合計所得金額</td>
                <td>{yen(calc.totalIncome)}</td>
              </tr>
            </tbody>
          </table>
          {hasStock && settings.stockGains + settings.stockDividends < 0 && (
            <p className="help">株式の損失は翌年以降3年間繰り越せますが、このアプリでは繰越控除を計算していません。</p>
          )}
        </div>
      )}

      {calc.assets.length > 0 && (
        <div className="card table-card">
          <h3>減価償却の明細(本年分)</h3>
          <table>
            <tbody>
              {calc.assets.map((a) => (
                <tr key={a.id}>
                  <td>
                    {a.description}
                    <small className="asset-detail">
                      {fullDate(a.date)}取得・取得価額{yen(a.cost)}・{assetLabel(a.asset)}
                      {a.businessRatio < 100 && `・償却費${yen(a.depreciation)}のうち事業分${a.businessRatio}%`}
                      ・期末残高{yen(a.bookValue)}
                    </small>
                  </td>
                  <td>{yen(a.businessDepreciation)}</td>
                </tr>
              ))}
              <tr className="strong total">
                <td>減価償却費(必要経費に算入)</td>
                <td>{yen(depreciationTotal)}</td>
              </tr>
            </tbody>
          </table>
          <p className="help">青色申告決算書・収支内訳書の「減価償却費の計算」欄に転記してください。</p>
        </div>
      )}

      <div className="card table-card">
        <h3>所得控除</h3>
        <table>
          <tbody>
            {calc.deductionItems.length === 0 && (
              <tr>
                <td>適用される控除はありません</td>
                <td>—</td>
              </tr>
            )}
            {calc.deductionItems.map((d) => (
              <tr key={d.label}>
                <td>{d.label}</td>
                <td>{yen(d.amount)}</td>
              </tr>
            ))}
            <tr className="strong total">
              <td>所得控除合計</td>
              <td>{yen(calc.deductionTotal)}</td>
            </tr>
          </tbody>
        </table>
        <p className="help">控除の金額は「設定」タブで入力できます。</p>
      </div>

      <div className="card table-card">
        <h3>税額の計算</h3>
        <table>
          <tbody>
            <tr>
              <td>課税される所得金額(千円未満切捨て)</td>
              <td>{yen(calc.taxableIncome)}</td>
            </tr>
            {hasStock && (
              <>
                <tr>
                  <td>上場株式等の課税所得(千円未満切捨て)</td>
                  <td>{yen(calc.stockTaxable)}</td>
                </tr>
                <tr className="indent">
                  <td>うち上場株式等の所得税(15%)</td>
                  <td>{yen(calc.stockTax)}</td>
                </tr>
              </>
            )}
            <tr>
              <td>所得税</td>
              <td>{yen(calc.incomeTax)}</td>
            </tr>
            <tr>
              <td>復興特別所得税(2.1%)</td>
              <td>{yen(calc.reconstructionTax)}</td>
            </tr>
            <tr className="strong">
              <td>所得税及び復興特別所得税の額</td>
              <td>{yen(calc.totalTax)}</td>
            </tr>
            {calc.withholding > 0 && (
              <tr>
                <td>源泉徴収税額</td>
                <td>−{yen(calc.withholding).slice(1)}</td>
              </tr>
            )}
            <tr className={`strong total ${refund ? 'pos-row' : ''}`}>
              <td>{refund ? '還付される税金' : '申告納税額(100円未満切捨て)'}</td>
              <td>{yen(Math.abs(calc.finalTax))}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <ConsumptionTaxCard ct={ct} />

      <div className="card table-card">
        <h3>参考(申告後に納付)</h3>
        <table>
          <tbody>
            <tr>
              <td>住民税(概算: 所得割10%{hasStock && '・上場株式等5%'}+均等割)</td>
              <td>{yen(calc.residentTax)}</td>
            </tr>
            <tr>
              <td>個人事業税(概算: 税率5%の業種)</td>
              <td>{yen(calc.businessTax)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      {doubleEntry && <BalanceSheetCard calc={calc} />}

      <div className="report-actions no-print">
        <button className="btn primary" onClick={() => window.print()}>
          印刷 / PDF保存
        </button>
        <button className="btn ghost" onClick={exportCsv}>
          取引CSVを書き出す
        </button>
      </div>

      <p className="disclaimer">
        ※ 本アプリの計算は簡易シミュレーションです。e-Tax・確定申告書等作成コーナーへの転記時は、国税庁の最新情報および税理士の確認のもとで申告してください。住民税・事業税は自治体や業種により異なります。
      </p>
    </div>
  );
}
