interface BarChartProps {
  income: number[];
  expense: number[];
}

/** 月別の収入・経費を並べた棒グラフ(SVG) */
export function BarChart({ income, expense }: BarChartProps) {
  const W = 360;
  const H = 150;
  const padB = 18;
  const padT = 8;
  const max = Math.max(1, ...income, ...expense);
  const slot = W / 12;
  const barW = Math.min(9, slot / 3);
  const scale = (v: number) => ((H - padB - padT) * v) / max;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="bar-chart" role="img" aria-label="月別の収入と経費">
      {[0.5, 1].map((r) => (
        <line
          key={r}
          x1={0}
          x2={W}
          y1={H - padB - (H - padB - padT) * r}
          y2={H - padB - (H - padB - padT) * r}
          stroke="#e6e9f2"
          strokeDasharray="3 3"
        />
      ))}
      {income.map((v, i) => {
        const x = i * slot + slot / 2;
        return (
          <g key={i}>
            <rect
              x={x - barW - 1}
              y={H - padB - scale(v)}
              width={barW}
              height={scale(v)}
              rx={2}
              fill="#0fa36b"
              opacity={v > 0 ? 1 : 0.15}
            />
            <rect
              x={x + 1}
              y={H - padB - scale(expense[i])}
              width={barW}
              height={scale(expense[i])}
              rx={2}
              fill="#e5484d"
              opacity={expense[i] > 0 ? 0.9 : 0.15}
            />
            <text x={x} y={H - 5} textAnchor="middle" fontSize="9" fill="#69728c">
              {i + 1}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
