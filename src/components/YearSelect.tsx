import { useStore } from '../store';

export function YearSelect() {
  const { state, actions } = useStore();
  const current = new Date().getFullYear();
  const years = new Set<number>([current - 1, current, state.year]);
  for (const t of state.transactions) {
    const y = Number(t.date.slice(0, 4));
    if (y >= 2000 && y <= 2100) years.add(y);
  }
  for (const y of Object.keys(state.yearSettings)) years.add(Number(y));
  const sorted = [...years].sort((a, b) => b - a);

  return (
    <select
      className="year-select"
      value={state.year}
      onChange={(e) => actions.setYear(Number(e.target.value))}
      aria-label="対象年分"
    >
      {sorted.map((y) => (
        <option key={y} value={y}>
          {y}年分
        </option>
      ))}
    </select>
  );
}
