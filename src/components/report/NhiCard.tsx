import { NhiResult } from '../../lib/nhi';
import { yen } from '../../lib/format';
import { NHI_PART_LABEL } from '../../types';

/** 翌年度の国民健康保険料の概算 */
export function NhiCard({ nhi }: { nhi: NhiResult }) {
  const fy = nhi.fiscalYear;
  return (
    <div className="card table-card">
      <h3>国民健康保険料({fy}年度の概算)</h3>
      <table>
        <tbody>
          {nhi.parts
            .filter((p) => p.amount > 0)
            .map((p) => (
              <tr key={p.part}>
                <td>
                  {NHI_PART_LABEL[p.part]}
                  <small className="asset-detail">
                    所得割{yen(p.incomeLevy)} + 均等割・平等割{yen(p.fixedLevy)}
                    {p.capped && '(限度額を適用)'}
                  </small>
                </td>
                <td>{yen(p.amount)}</td>
              </tr>
            ))}
          <tr className="strong total">
            <td>
              年間の保険料
              <small className="asset-detail">月平均 {yen(nhi.total / 12)}</small>
            </td>
            <td>{yen(nhi.total)}</td>
          </tr>
        </tbody>
      </table>
      {nhi.reduction > 0 && (
        <p className="help">
          世帯の所得が基準以下のため、均等割・平等割を{nhi.reduction}割軽減しています。軽減を受けるには、所得がない人も含めて所得の申告が必要です。
        </p>
      )}
      <p className="help">
        {fy}年4月〜{fy + 1}年3月の保険料で、{fy}
        年6月ごろに届く通知で確定します。支払った保険料は経費ではなく、支払った年の社会保険料控除になります。
        {nhi.provisional && `${fy}年度の限度額・軽減の基準は未確認のため、2026年度の額で仮計算しています。`}
        料率や端数の扱いは市区町村により異なります。世帯主が会社の健康保険に入っている場合などは、軽減の判定が変わることがあります。
      </p>
    </div>
  );
}
