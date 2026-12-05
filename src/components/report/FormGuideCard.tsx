import { useMemo } from 'react';
import { useStore } from '../../store';
import { TaxResult } from '../../lib/tax';
import { buildFormGuide } from '../../lib/formGuide';
import { yen } from '../../lib/format';

/** 青色申告決算書・収支内訳書の欄ごとの金額(確定申告書等作成コーナーや用紙への転記用) */
export function FormGuideCard({ calc }: { calc: TaxResult }) {
  const { state, settings } = useStore();
  const ft = settings.filingType;
  const kind = ft === 'white' ? 'white' : 'blue';
  const guide = useMemo(() => buildFormGuide(calc, state.transactions, kind), [calc, state.transactions, kind]);
  const blue = kind === 'blue';
  const doubleEntry = ft === 'blue75' || ft === 'blue65' || ft === 'blue55';
  const hasRealEstate = settings.realEstateRevenue > 0 || settings.realEstateExpenses > 0;
  const hasCustom = guide.lines.some((l) => l.custom);
  const usesSmallAsset = calc.assets.some((a) => a.asset.method === 'small' && a.date.startsWith(`${calc.year}-`));
  const monthly = guide.monthly;
  const hasPurchases = monthly !== null && monthly.purchases.some((n) => n !== 0);

  return (
    <div className="card table-card">
      <h3>{blue ? '青色申告決算書への転記' : '収支内訳書への転記'}</h3>
      <p className="help">{guide.title}の欄ごとの金額です。</p>
      <table>
        <tbody>
          {guide.lines.map((l, i) => (
            <tr key={`${l.no}-${l.label}-${i}`} className={l.total ? 'strong' : l.indent ? 'indent' : undefined}>
              <td>
                <span className="form-no">{l.no ?? '—'}</span>
                {l.label}
                {l.custom && (
                  <small className="asset-detail">
                    {l.no ? '空欄の行に科目名を書いて記入' : '空欄の行が足りません(下の注意を参照)'}
                  </small>
                )}
              </td>
              <td>{yen(l.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {guide.overflow.length > 0 && (
        <p className="warn-box">
          科目名を書く空欄の行({guide.customSlots}行)より科目が多いため、{guide.overflow.join('・')}
          は空欄に入りません。紙で提出する場合は、金額の小さい科目を雑費などにまとめて記入してください。
          {!blue && '確定申告書等作成コーナーでは、「追加」ボタンで科目名を入力する欄を増やせます。'}
        </p>
      )}

      {monthly && (monthly.sales.some((n) => n !== 0) || hasPurchases || monthly.otherRevenue !== 0) && (
        <>
          <p className="sub-head">2ページ目「月別売上(収入)金額及び仕入金額」</p>
          <table className="bs-table">
            <thead>
              <tr>
                <th>月</th>
                <th>売上(収入)金額</th>
                {hasPurchases && <th>仕入金額</th>}
              </tr>
            </thead>
            <tbody>
              {monthly.sales.map((n, m) => (
                <tr key={m}>
                  <td>{m + 1}月</td>
                  <td>{yen(n)}</td>
                  {hasPurchases && <td>{yen(monthly.purchases[m])}</td>}
                </tr>
              ))}
              {monthly.otherRevenue !== 0 && (
                <tr>
                  <td>雑収入</td>
                  <td>{yen(monthly.otherRevenue)}</td>
                  {hasPurchases && <td />}
                </tr>
              )}
              <tr className="strong">
                <td>計</td>
                <td>{yen(monthly.sales.reduce((s, n) => s + n, 0) + monthly.otherRevenue)}</td>
                {hasPurchases && <td>{yen(monthly.purchases.reduce((s, n) => s + n, 0))}</td>}
              </tr>
            </tbody>
          </table>
        </>
      )}

      <p className="help">
        欄の番号は令和7年分の様式によります。{calc.year}
        年分の用紙と番号が違う場合は、科目名で探して記入してください。
      </p>
      {hasCustom && (
        <p className="help">
          科目名が印刷されていない科目は、空欄の行({blue ? '㉕〜㉚' : '「その他の経費」の㋾〜㋟'}
          )に科目名を書いて記入します。作成コーナーでは、科目名を入力できる欄(任意科目欄)を使います。
        </p>
      )}
      {blue ? (
        <p className="help">
          3ページ目の「減価償却費の計算」には上の「減価償却の明細」を転記します。給料賃金・専従者給与・地代家賃などがあれば、2・3ページ目の内訳欄にも記入します。
          {usesSmallAsset && '少額減価償却資産の特例を使った資産は、「減価償却費の計算」の摘要欄に「措法28の2」と書きます。'}
          {doubleEntry && '㊸の金額は、4ページ目の貸借対照表の「青色申告特別控除前の所得金額」と一致します。'}
        </p>
      ) : (
        <p className="help">①売上・⑥仕入・⑬減価償却費・⑮地代家賃・⑯利子割引料は、2ページ目の明細欄にも記入します。</p>
      )}
      {hasRealEstate && (
        <p className="help">不動産所得は、別の用紙(不動産所得用の{blue ? '青色申告決算書' : '収支内訳書'})に記入します。</p>
      )}
    </div>
  );
}
