import { useStore } from '../store';
import { dateWithWeekday, daysUntil, filingSchedule } from '../lib/deadlines';

interface DeadlineCardProps {
  /** 青色申告特別控除の上限(期限内申告が条件になる55万・65万・75万円の案内に使う) */
  blueLimit: number;
  /** 還付になる見込み */
  refund: boolean;
}

/** 表示中の年分の確定申告の期限(所得税・消費税)と振替納税の引き落とし日 */
export function DeadlineCard({ blueLimit, refund }: DeadlineCardProps) {
  const { state, settings } = useStore();
  const now = new Date();
  const s = filingSchedule(state.year);
  const showCt = settings.ctTaxable;

  // 最後の予定(振替納税の引き落とし日、未発表なら申告期限)を過ぎたら、またはまだ先すぎる年分は表示しない
  const last = s.directDebit
    ? showCt
      ? s.directDebit.consumptionTax
      : s.directDebit.incomeTax
    : showCt
      ? s.consumptionTaxDue
      : s.incomeTaxDue;
  if (daysUntil(last, now) < 0 || daysUntil(s.incomeTaxDue, now) > 400) return null;

  // 次に来る申告期限までの日数
  const dues = [
    { label: '所得税の申告期限', date: s.incomeTaxDue },
    ...(showCt ? [{ label: '消費税の申告期限', date: s.consumptionTaxDue }] : []),
  ];
  const next = dues.find((d) => daysUntil(d.date, now) >= 0);

  return (
    <div className="card deadline">
      <div className="deadline-head">
        <h3>{state.year}年分の確定申告</h3>
        {next && (
          <span className="deadline-days">
            {next.label}まで あと<strong>{daysUntil(next.date, now)}</strong>日
          </span>
        )}
      </div>
      <dl className="deadline-list">
        <dt>申告期間</dt>
        <dd>
          {dateWithWeekday(s.periodStart)}〜{dateWithWeekday(s.incomeTaxDue)}
        </dd>
        <dt>所得税の申告・納付期限</dt>
        <dd>{dateWithWeekday(s.incomeTaxDue)}</dd>
        {showCt && (
          <>
            <dt>消費税の申告・納付期限</dt>
            <dd>{dateWithWeekday(s.consumptionTaxDue)}</dd>
          </>
        )}
        <dt>振替納税の引き落とし日</dt>
        <dd>
          {s.directDebit ? (
            <>
              所得税 {dateWithWeekday(s.directDebit.incomeTax)}
              {showCt && (
                <>
                  <br />
                  消費税 {dateWithWeekday(s.directDebit.consumptionTax)}
                </>
              )}
            </>
          ) : (
            '例年4月中旬〜下旬(国税庁が発表)'
          )}
        </dd>
      </dl>
      <p className="help">
        振替納税(口座からの引き落とし)を初めて使うときは、申告期限までに振替依頼書を税務署に出します。
        {refund && '還付申告は、申告期間の前(1月1日)から出せます。'}
        {blueLimit > 100_000 &&
          `青色申告特別控除の${blueLimit / 10_000}万円は、期限内に申告することが条件です(期限を過ぎると10万円)。`}
      </p>
    </div>
  );
}
