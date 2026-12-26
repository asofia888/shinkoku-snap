import { useMemo } from 'react';
import { useStore } from '../store';
import { ASSET_THRESHOLD, computeTax, surtaxNames, TAX_RULES_LATEST_YEAR } from '../lib/tax';
import { computeConsumptionTax } from '../lib/consumptionTax';
import { fullDate, yen } from '../lib/format';
import { categoryLabel } from '../data/categories';
import { downloadText, transactionsToCsv } from '../lib/csv';
import { YearSelect } from '../components/YearSelect';
import { ConsumptionTaxCard } from '../components/report/ConsumptionTaxCard';
import { BalanceSheetCard } from '../components/report/BalanceSheetCard';
import { NhiCard } from '../components/report/NhiCard';
import { FormGuideCard } from '../components/report/FormGuideCard';
import { assetLabel, FILING_LABEL } from '../types';
import { roundGrossFromNet } from '../lib/withholding';
import { nonExpenseWarning } from '../lib/nonExpense';
import { transferWarning } from '../lib/transfer';
import { maybePriorYearSales } from '../lib/accrual';

export function Report() {
  const { state, settings } = useStore();
  const { year } = state;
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
    void downloadText(`shinkoku-${year}-transactions.csv`, transactionsToCsv(txs));
  };

  const ft = settings.filingType;
  const doubleEntry = ft === 'blue75' || ft === 'blue65' || ft === 'blue55';
  const refund = calc.finalTax < 0;
  const hasTaxCredit = calc.housingLoanCredit > 0 || calc.fixedCredit !== null;
  const hasSalary = calc.salaryRevenue > 0;
  const hasRealEstate = settings.realEstateRevenue > 0 || settings.realEstateExpenses > 0;
  const hasMisc = settings.miscRevenue > 0;
  const hasStock = settings.stockGains !== 0 || settings.stockDividends > 0;
  const hasOtherIncome = hasSalary || hasRealEstate || hasMisc || hasStock;
  const hasCarry =
    calc.lossCarryforward > 0 || calc.stockLossCarryforward > 0 || calc.lossToCarry > 0 || calc.stockLossToCarry > 0;
  const showIncomeTotal = hasOtherIncome || hasCarry;
  const yearTxs = state.transactions.filter(
    (t) => t.status === 'business' && t.type === 'expense' && t.date.startsWith(`${year}-`),
  );
  // 資産の設定がない高額の消耗品費・雑費(パソコンなどの機材の可能性)
  const possibleAssets = yearTxs.filter(
    (t) => !t.asset && t.amount >= ASSET_THRESHOLD && (t.category === 'supplies' || t.category === 'misc'),
  ).length;
  const smallAssetOnWhite = ft === 'white' && yearTxs.some((t) => t.asset?.method === 'small');
  // 経費に計上したもののうち、所得控除の対象や個人の税金など経費にならない可能性があるもの
  const nonExpenses = yearTxs.filter((t) => nonExpenseWarning(t.description) !== null);
  // カードの引き落とし・ATM・口座間の振替など、お金の移動を計上しているように見えるもの
  const transfers = state.transactions.filter(
    (t) => t.status === 'business' && t.date.startsWith(`${year}-`) && transferWarning(t.description, t.type) !== null,
  );
  // 発生日が入金日のままの1〜2月の入金(前年の売上の可能性)
  const nextYearDeposits = maybePriorYearSales(state.transactions, year + 1).length;
  const earlyDeposits = maybePriorYearSales(state.transactions, year).length;
  // 源泉徴収後の入金額(手取り)のまま計上しているように見える売上
  const possibleNetSales = state.transactions.filter(
    (t) =>
      t.status === 'business' &&
      t.type === 'income' &&
      t.category === 'sales' &&
      !t.withholding &&
      t.date.startsWith(`${year}-`) &&
      roundGrossFromNet(t.amount) !== null,
  ).length;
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
      {nonExpenses.length > 0 && (
        <p className="warn-box">
          経費にならない可能性がある支払いが{nonExpenses.length}件、経費に計上されています(
          {nonExpenses
            .slice(0, 3)
            .map((t) => t.description)
            .join('、')}
          {nonExpenses.length > 3 && 'など'}
          )。国民年金・国民健康保険・生命保険料・ふるさと納税・医療費などは経費ではなく所得控除の対象で、所得税・住民税は経費になりません。「取引」タブで対象外にし、所得控除は「設定」に入力してください。
        </p>
      )}
      {transfers.length > 0 && (
        <p className="warn-box">
          カードの引き落とし・ATM・口座間の振替のように見える取引が{transfers.length}件、計上されています(
          {transfers
            .slice(0, 3)
            .map((t) => t.description)
            .join('、')}
          {transfers.length > 3 && 'など'}
          )。カード明細も取り込んでいると経費が二重になります。「取引」タブで対象外にしてください。
        </p>
      )}
      {nextYearDeposits > 0 && (
        <p className="warn-box">
          {year + 1}年1〜2月に入金された売上が{nextYearDeposits}件、{year + 1}年分になっています。{year}
          年中に納品・提供を終えたものは{year}年分の売上です。「取引」タブで{year + 1}
          年分を表示し、発生日を納品・提供を終えた日に直してください。
        </p>
      )}
      {earlyDeposits > 0 && (
        <p className="warn-box">
          {year}年1〜2月に入金された売上が{earlyDeposits}件あり、発生日が入金日のままです。{year - 1}
          年中に納品・提供を終えたものは{year - 1}年分の売上なので、「取引」タブで発生日を直してください。
        </p>
      )}
      {calc.smallAssetTotal > 3_000_000 && (
        <p className="warn-box">
          少額減価償却資産の特例で全額を経費にした資産が合計{yen(calc.smallAssetTotal)}
          あります。この特例は1年で合計300万円まで(年の途中で開業した場合は月割り)です。超えた分は定額法などに変更してください。
        </p>
      )}
      {ft === 'white' && calc.familySalaryExcluded > 0 && (
        <p className="warn-box">
          白色申告では、専従者に支払った給与({yen(calc.familySalaryExcluded)}
          )は経費になりません。代わりに事業専従者控除(配偶者86万円・その他1人50万円まで)を差し引きます。
          {settings.familySpouseWorker || settings.familyWorkers > 0 ? '' : '「設定」で事業専従者を入力してください。'}
        </p>
      )}
      {possibleNetSales > 0 && (
        <p className="warn-box">
          源泉徴収された後の入金額(手取り)で計上しているように見える売上が{possibleNetSales}
          件あります。売上は源泉徴収される前の額面で計上し、源泉徴収税額は取引の編集画面で入力してください。手取りのままだと売上が少なくなり、源泉徴収税額も差し引けません。
        </p>
      )}
      {smallAssetOnWhite && (
        <p className="warn-box">
          少額減価償却資産の特例(30万円未満、2026年4月以後の取得は40万円未満を全額経費)は青色申告の人だけが使えます。白色申告の場合は、該当の取引を一括償却資産(20万円未満)か定額法に変更してください。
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
            {calc.familyDeduction > 0 && (
              <tr>
                <td>事業専従者控除</td>
                <td>−{yen(calc.familyDeduction).slice(1)}</td>
              </tr>
            )}
            <tr>
              <td>青色申告特別控除</td>
              <td>−{yen(calc.blueDeduction).slice(1)}</td>
            </tr>
            <tr className="strong total">
              <td>{showIncomeTotal ? '事業所得' : '事業所得(合計所得金額)'}</td>
              <td>{yen(calc.businessIncome)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      {showIncomeTotal && (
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
              {calc.lossCarryforward > 0 && (
                <tr>
                  <td>純損失の繰越控除</td>
                  <td>−{yen(calc.lossCarryforward).slice(1)}</td>
                </tr>
              )}
              {calc.stockLossCarryforward > 0 && (
                <tr>
                  <td>上場株式等の譲渡損失の繰越控除</td>
                  <td>−{yen(calc.stockLossCarryforward).slice(1)}</td>
                </tr>
              )}
            </tbody>
          </table>
          {(calc.lossToCarry > 0 || calc.stockLossToCarry > 0) && (
            <p className="help">
              翌年以後に繰り越せる損失:
              {calc.lossToCarry > 0 && ` 純損失 ${yen(calc.lossToCarry)}`}
              {calc.stockLossToCarry > 0 && ` 上場株式等の譲渡損失 ${yen(calc.stockLossToCarry)}`}
              。繰り越すには確定申告書第四表(損失申告用)などを期限内に提出し、翌年分の「設定」に入力してください(3年以内)。
              {ft === 'white' && settings.carriedLoss === 0 && calc.generalIncome < 0 && '白色申告の事業の赤字は原則として繰り越せません。'}
            </p>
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
                      {a.disposedValue > 0 && a.asset.disposal
                        ? a.asset.disposal.kind === 'scrap'
                          ? `・${fullDate(a.asset.disposal.date)}に除却(未償却残高${yen(a.disposedValue)}のうち${yen(a.disposalLoss)}を固定資産除却損に計上)`
                          : `・${fullDate(a.asset.disposal.date)}に売却(未償却残高${yen(a.disposedValue)}。譲渡所得はこのアプリでは計算しないため別に申告してください)`
                        : `・期末残高${yen(a.bookValue)}`}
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

      <FormGuideCard calc={calc} />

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
            {hasTaxCredit && (
              <tr>
                <td>算出税額</td>
                <td>{yen(calc.computedTax)}</td>
              </tr>
            )}
            {calc.housingLoanCredit > 0 && (
              <tr>
                <td>住宅借入金等特別控除</td>
                <td>−{yen(calc.housingLoanCredit).slice(1)}</td>
              </tr>
            )}
            {calc.fixedCredit && (
              <tr>
                <td>
                  令和6年分特別税額控除(定額減税)
                  <small className="asset-detail">
                    3万円×{calc.fixedCredit.people}人={yen(calc.fixedCredit.limit)}
                    {calc.fixedCredit.applied < calc.fixedCredit.limit &&
                      `。引ききれない${yen(calc.fixedCredit.limit - calc.fixedCredit.applied)}は還付されません(市区町村の給付金の対象になることがあります)`}
                  </small>
                </td>
                <td>−{yen(calc.fixedCredit.applied).slice(1)}</td>
              </tr>
            )}
            <tr>
              <td>{hasTaxCredit ? '差引所得税額(基準所得税額)' : '所得税'}</td>
              <td>{yen(calc.incomeTax)}</td>
            </tr>
            <tr>
              <td>{surtaxNames(year).withRates}</td>
              <td>{yen(calc.reconstructionTax)}</td>
            </tr>
            <tr className="strong">
              <td>{['所得税', ...surtaxNames(year).names].join('・')}の合計額</td>
              <td>{yen(calc.totalTax)}</td>
            </tr>
            {calc.withholding > 0 && (
              <tr>
                <td>
                  源泉徴収税額
                  {calc.withholdingFromTxs > 0 && (
                    <small className="asset-detail">うち取引に入力した報酬の分 {yen(calc.withholdingFromTxs)}</small>
                  )}
                </td>
                <td>−{yen(calc.withholding).slice(1)}</td>
              </tr>
            )}
            {calc.prepaidTax > 0 && (
              <>
                <tr>
                  <td>申告納税額(100円未満切捨て)</td>
                  <td>{yen(calc.declaredTax)}</td>
                </tr>
                <tr>
                  <td>予定納税額(第1期・第2期)</td>
                  <td>−{yen(calc.prepaidTax).slice(1)}</td>
                </tr>
              </>
            )}
            <tr className={`strong total ${refund ? 'pos-row' : ''}`}>
              <td>
                {refund
                  ? '還付される税金'
                  : calc.prepaidTax > 0
                    ? '第3期分の納める税金(100円未満切捨て)'
                    : '申告納税額(100円未満切捨て)'}
              </td>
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
              <td>
                住民税(概算{calc.residentTax < 0 && '・還付'})
                <small className="asset-detail">
                  所得割{yen(calc.resident.incomeLevy)}
                  {calc.resident.adjustment > 0 && ` − 調整控除${yen(calc.resident.adjustment)}`}
                  {calc.resident.housingLoanCredit > 0 && ` − 住宅ローン控除${yen(calc.resident.housingLoanCredit)}`}
                  {calc.resident.donationCredit > 0 && ` − 寄附金税額控除${yen(calc.resident.donationCredit)}`}
                  {calc.resident.fixedCredit > 0 && ` − 定額減税${yen(calc.resident.fixedCredit)}`}
                  {` + 均等割${yen(calc.resident.perCapita)}`}
                  {calc.resident.stockWithheld > 0 && ` − 株式等の源泉徴収${yen(calc.resident.stockWithheld)}`}
                </small>
              </td>
              <td>{yen(Math.abs(calc.residentTax))}</td>
            </tr>
            <tr>
              <td>
                {settings.businessTaxRate > 0
                  ? `個人事業税(概算: 税率${settings.businessTaxRate}%)`
                  : '個人事業税(法定業種に当たらないため対象外)'}
              </td>
              <td>{yen(calc.businessTax)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      {calc.nhi && <NhiCard nhi={calc.nhi} />}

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
