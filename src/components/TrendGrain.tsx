/**
 * Tiny Week / Month / Full slicer for "Revenue Over Time" and "Orders Over Time"
 * (one state for both charts, so moving one moves the other).
 *   Full   every day (as before)
 *   Week   one point per week (Mon - Sun)
 *   Month  one point per month
 */
export type Grain = 'week' | 'month' | 'full';

export interface GrainPoint { label: string; revenue: number; orders: number; date?: string; start?: string; end?: string }

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function groupSeries(points: { label: string; revenue: number; orders: number; date?: string }[], grain: Grain): GrainPoint[] {
  if (grain === 'full' || points.some((p) => !p.date)) return points.map((p) => ({ ...p, start: p.date, end: p.date }));
  const m = new Map<string, GrainPoint>();
  for (const p of points) {
    const d = new Date(p.date + 'T00:00:00');
    let key: string, label: string, start: string, end: string;
    if (grain === 'month') {
      key = p.date!.slice(0, 7);
      start = `${key}-01`;
      end = ymd(new Date(d.getFullYear(), d.getMonth() + 1, 0));
      label = `${MON[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`;
    } else {
      const mon = new Date(d); mon.setDate(d.getDate() - ((d.getDay() + 6) % 7));
      const sun = new Date(mon); sun.setDate(mon.getDate() + 6);
      key = start = ymd(mon); end = ymd(sun);
      label = `${mon.getDate()} ${MON[mon.getMonth()]}`;
    }
    const e = m.get(key) ?? { label, revenue: 0, orders: 0, start, end };
    e.revenue += p.revenue; e.orders += p.orders;
    m.set(key, e);
  }
  return [...m.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([, v]) => v);
}

export function GrainToggle({ value, onChange }: { value: Grain; onChange: (g: Grain) => void }) {
  return (
    <div className="flex items-center gap-0.5 rounded-lg bg-ink-100/70 p-0.5 dark:bg-white/5">
      {(['week', 'month', 'full'] as Grain[]).map((g) => (
        <button key={g} onClick={() => onChange(g)}
          className={`rounded-md px-2 py-1 text-[11px] font-semibold capitalize transition-all ${value === g ? 'bg-gradient-to-r from-brand-500 to-accent-500 text-white shadow' : 'text-ink-500 hover:text-ink-900 dark:text-white/55 dark:hover:text-white'}`}>
          {g}
        </button>
      ))}
    </div>
  );
}
