import { useMemo, useState } from 'react';
import { round, useExportTable } from '@/lib/excelExport';
import { chartClickHandler } from '@/lib/clickIntent';
import { formatCurrency, formatNumber } from '@/lib/format';
import { MAIN, RAMPS, isDarkFill, rampColor } from '@/components/charts/PriceHeatmap';
import { WEEKDAYS, type DayHourCell } from '@/lib/storeData';

// ---------------------------------------------------------------------------
//  Sales by Day / Time (store): rows = weekday, columns = hour the bill was
//  rung up, colour = revenue or bills. Same look as the Price Range Heatmap.
//  Click filters (a day, an hour or one cell), double-click opens products.
// ---------------------------------------------------------------------------

export interface DayHourSelection { weekday?: string; hour?: string }

interface Props {
  cells: DayHourCell[];
  activeWeekday?: string;
  activeHour?: string;
  onSelect: (sel: DayHourSelection) => void;
  onOpen?: (sel: DayHourSelection, title: string, label: string) => void;
  /** Wording (default store: "Revenue" / "Bills" / "bills") — the Abandoned Cart page uses "Value" / "Carts". */
  labels?: { revenue: string; orders: string; unit: string; time?: string };
}

const BASE_MEASURES = [
  { key: 'revenue', label: 'Revenue', ramp: 'emerald' as const },
  { key: 'orders', label: 'Bills', ramp: 'violet' as const },
];
const hourLabel = (h: number) => `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? ' am' : ' pm'}`;

export function DayHourHeatmap({ cells, activeWeekday, activeHour, onSelect, onOpen, labels }: Props) {
  const MEASURES = labels
    ? [{ ...BASE_MEASURES[0], label: labels.revenue }, { ...BASE_MEASURES[1], label: labels.orders }]
    : BASE_MEASURES;
  const unit = labels?.unit ?? 'bills';
  const [mi, setMi] = useState(0);
  const [hover, setHover] = useState<{ r: number; c: number } | null>(null);
  const m = MEASURES[mi];
  const val = (c?: DayHourCell) => (c ? (m.key === 'revenue' ? c.revenue : c.orders) : 0);
  const fmt = (v: number) => (m.key === 'revenue' ? formatCurrency(v, true) : formatNumber(v));

  const { hours, grid } = useMemo(() => {
    const hs = [...new Set(cells.map((c) => c.hour))].sort((a, b) => a - b);
    const lo = hs.length ? hs[0] : 10, hi = hs.length ? hs[hs.length - 1] : 21;
    const hours = Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
    const grid = new Map(cells.map((c) => [`${c.weekday}|${c.hour}`, c]));
    return { hours, grid };
  }, [cells]);

  const rowTotal = (wd: string) => hours.reduce((s, h) => s + val(grid.get(`${wd}|${h}`)), 0);
  const colTotal = (h: number) => WEEKDAYS.reduce((s, wd) => s + val(grid.get(`${wd}|${h}`)), 0);
  const grand = WEEKDAYS.reduce((s, wd) => s + rowTotal(wd), 0);
  const cellMax = Math.max(0, ...cells.map((c) => val(c)));
  const stops = RAMPS[m.ramp];

  // Excel export: weekday × hour for the chosen measure
  useExportTable(WEEKDAYS.map((wd) => ({
    Day: wd,
    ...Object.fromEntries(hours.map((h) => [hourLabel(h), round(val(grid.get(`${wd}|${h}`)))])),
    [`Total ${m.label}`]: round(rowTotal(wd)),
  })), { chart: true });

  const click = (sel: DayHourSelection, title: string, label: string) =>
    chartClickHandler(0, { onSelect: () => onSelect(sel), onOpen: onOpen ? () => onOpen(sel, title, label) : undefined });
  const keys = (fn: (e: { detail: number }) => void) => (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn({ detail: 0 }); }
  };
  const hoverCell = hover ? grid.get(`${WEEKDAYS[hover.r]}|${hours[hover.c]}`) : undefined;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-ink-500 dark:text-white/50">Day of the week ↓ · {labels?.time ?? 'time the bill was made'} →</p>
        <div className="flex gap-1 rounded-xl bg-ink-100/70 p-1 dark:bg-white/5">
          {MEASURES.map((mm, i) => (
            <button key={mm.key} onClick={() => { setMi(i); setHover(null); }}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${i === mi ? 'text-white shadow-md' : 'text-ink-500 hover:text-ink-900 dark:text-white/60 dark:hover:text-white'}`}
              style={i === mi ? { background: MAIN[mm.ramp] } : undefined}>
              {mm.label}
            </button>
          ))}
        </div>
      </div>

      {cells.length === 0 ? (
        <div className="flex h-[160px] items-center justify-center text-sm text-ink-500 dark:text-white/50">No {unit} with a time in this period.</div>
      ) : (
        <>
          <div className="relative overflow-x-auto scrollbar-thin" onMouseLeave={() => setHover(null)}>
            <div className="grid min-w-[720px] gap-[3px]" style={{ gridTemplateColumns: `minmax(64px, 0.8fr) repeat(${hours.length}, minmax(52px, 1fr)) minmax(78px, 0.9fr)` }}>
              <div className="flex items-end px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-ink-400 dark:text-white/40">Day</div>
              {hours.map((h, c) => {
                const on = activeHour === String(h);
                const fn = click({ hour: String(h) }, 'Time', hourLabel(h));
                return (
                  <div key={h} role="button" tabIndex={0} onClick={fn} onKeyDown={keys(fn)} title={`${hourLabel(h)} — click to filter, double-click for products`}
                    className={`cursor-pointer rounded-md px-1 pb-1.5 pt-1 text-center text-[11px] font-bold tabular-nums transition-colors ${
                      on ? 'bg-ink-900 text-white dark:bg-white dark:text-ink-900' : hover?.c === c ? 'text-ink-900 dark:text-white' : 'text-ink-600 dark:text-white/70 hover:text-ink-900 dark:hover:text-white'}`}>
                    {hourLabel(h)}
                  </div>
                );
              })}
              <div className="px-1 pb-1.5 pt-1 text-center text-[11px] font-bold text-ink-900 dark:text-white">Total</div>

              {WEEKDAYS.map((wd, ri) => {
                const rowOn = activeWeekday === wd;
                const rowFn = click({ weekday: wd }, 'Day', wd);
                return (
                  <div key={`${m.key}-${wd}`} className="contents">
                    <div role="button" tabIndex={0} onClick={rowFn} onKeyDown={keys(rowFn)} title={`${wd} — click to filter, double-click for products`}
                      className={`flex cursor-pointer items-center rounded-md px-2 text-xs font-semibold transition-colors ${
                        rowOn ? 'bg-ink-900 text-white dark:bg-white dark:text-ink-900' : hover?.r === ri ? 'text-ink-900 dark:text-white' : 'text-ink-700 dark:text-white/80 hover:text-ink-900 dark:hover:text-white'}`}>
                      {wd}
                    </div>
                    {hours.map((h, c) => {
                      const v = val(grid.get(`${wd}|${h}`));
                      const rgb = v > 0 && cellMax > 0 ? rampColor(stops, 0.08 + 0.92 * Math.sqrt(v / cellMax)) : null;
                      const darkText = rgb ? !isDarkFill(rgb) : true;
                      const dimmed = (activeWeekday && !rowOn) || (activeHour && activeHour !== String(h));
                      const fn = click({ weekday: wd, hour: String(h) }, 'Day · Time', `${wd} · ${hourLabel(h)}`);
                      return (
                        <div key={h} role="button" tabIndex={0} onClick={fn} onKeyDown={keys(fn)} onMouseEnter={() => setHover({ r: ri, c })}
                          className={`heat-cell flex h-11 cursor-pointer items-center justify-center rounded-md text-center outline-none transition-[opacity,transform,box-shadow] duration-150 hover:z-10 hover:scale-[1.06] hover:shadow-lg focus-visible:ring-2 focus-visible:ring-brand-400 ${rgb ? '' : 'bg-ink-50 dark:bg-white/[0.03]'}`}
                          style={{ background: rgb ? `rgb(${rgb.join(',')})` : undefined, opacity: dimmed ? 0.35 : 1, animationDelay: `${Math.min(ri * 18 + c * 12, 320)}ms` }}>
                          {v > 0
                            ? <span className={`text-[12px] font-bold tabular-nums ${darkText ? 'text-ink-900' : 'text-white'}`}>{fmt(v)}</span>
                            : <span className="text-[11px] text-ink-300 dark:text-white/15">–</span>}
                        </div>
                      );
                    })}
                    <div className="flex items-center justify-center rounded-md border border-ink-200/70 text-center dark:border-white/10">
                      <span className="text-[12px] font-bold tabular-nums text-ink-900 dark:text-white">{fmt(rowTotal(wd))}</span>
                    </div>
                  </div>
                );
              })}

              <div className="flex items-center px-2 pt-1 text-xs font-bold text-ink-900 dark:text-white">All days</div>
              {hours.map((h) => (
                <div key={`t-${h}`} className="flex flex-col items-center justify-center rounded-md border border-ink-200/70 py-1.5 text-center leading-tight dark:border-white/10">
                  <span className="text-[12px] font-bold tabular-nums text-ink-900 dark:text-white">{fmt(colTotal(h))}</span>
                  <span className="text-[9.5px] tabular-nums text-ink-500 dark:text-white/50">{grand > 0 ? `${((colTotal(h) / grand) * 100).toFixed(0)}%` : ''}</span>
                </div>
              ))}
              <div className="flex items-center justify-center rounded-md py-1.5 text-center text-white" style={{ background: MAIN[m.ramp] }}>
                <span className="text-[12px] font-bold tabular-nums">{fmt(grand)}</span>
              </div>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-[10.5px] text-ink-500 dark:text-white/50">
              <span>Low</span>
              <span className="h-2 w-32 rounded-full" style={{ background: `linear-gradient(90deg, ${[0.08, 0.35, 0.6, 0.8, 1].map((t) => `rgb(${rampColor(stops, t).join(',')})`).join(',')})` }} />
              <span>High</span>
              <span className="ml-2">· bottom % = share of all {m.label.toLowerCase()}</span>
            </div>
            <div className="min-h-[18px] text-[11px] text-ink-600 dark:text-white/70">
              {hover && (
                <span><b>{WEEKDAYS[hover.r]} · {hourLabel(hours[hover.c])}</b> — {formatCurrency(hoverCell?.revenue ?? 0, true)} · {formatNumber(hoverCell?.orders ?? 0)} {unit}</span>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
