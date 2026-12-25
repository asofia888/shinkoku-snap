import { APPLIED_METHOD_LABEL, ConsumptionTaxResult } from '../../lib/consumptionTax';
import { yen } from '../../lib/format';

export function ConsumptionTaxCard({ ct }: { ct: ConsumptionTaxResult }) {
  if (!ct.method) {
    if (ct.notes.length === 0) return null;
    return (
      <div className="card table-card">
        <h3>消費税</h3>
        {ct.notes.map((n) => (
          <p key={n} className="warn-box">
            {n}
          </p>
        ))}
      </div>
    );
  }
  const refund = ct.total < 0;
  return (
    <div className="card table-card">
      <h3>消費税(概算・{APPLIED_METHOD_LABEL[ct.method]})</h3>
      {ct.warning && <p className="warn-box">{ct.warning}</p>}
      <table>
        <tbody>
          {ct.sales.map((s) => (
            <tr key={s.label}>
              <td>
                課税売上 {s.label}(税込 {yen(s.taxIncluded)})
                <small className="asset-detail">課税標準額 {yen(s.base)}</small>
              </td>
              <td>{yen(s.tax)}</td>
            </tr>
          ))}
          <tr>
            <td>売上に係る消費税額(国税分)</td>
            <td>{yen(ct.salesTax)}</td>
          </tr>
          <tr>
            <td>控除対象仕入税額</td>
            <td>−{yen(ct.deduction).slice(1)}</td>
          </tr>
          <tr>
            <td>消費税(国税{!refund && '・100円未満切捨て'})</td>
            <td>{yen(ct.nationalTax)}</td>
          </tr>
          <tr>
            <td>地方消費税</td>
            <td>{yen(ct.localTax)}</td>
          </tr>
          <tr className={`strong total ${refund ? 'pos-row' : ''}`}>
            <td>{refund ? '還付される消費税' : '納める消費税の合計'}</td>
            <td>{yen(Math.abs(ct.total))}</td>
          </tr>
        </tbody>
      </table>
      {ct.notes.map((n) => (
        <p key={n} className="help">
          {n}
        </p>
      ))}
    </div>
  );
}
