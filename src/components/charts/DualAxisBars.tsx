import { useState } from 'react';
import { shareRows, useExportTable, valueHeader, round } from '@/lib/excelExport';
import { useRevealProgress } from '@/lib/anim';
import { clickableProps } from '@/lib/clickIntent';
import { formatCurrency, formatNumber, shareText } from '@/lib/format';

interface DualAxisDatum {
  label: string;
  /** Left axis (e.g. orders). */
  a: number;
  /** Right axis (e.g. revenue). */
  b: number;
}

interface DualAxisBarsProps {
  data: DualAxisDatum[];
  aLabel: string;
  bLabel: string;
  aColor?: [string, string];
  bColor?: [string, string];
  /** b is money (₹) — formats the right axis and labels as currency. */
  bCurrency?: boolean;
  height?: number;
  /** Show each bar's % of its series total under its value. */
  share?: boolean;
  /** Single click on an item (e.g. filter by that month). */
  onSelect?: (index: number) => void;
  /** Double click: the products of this bar. */
  onOpen?: (index: number) => void;
  /** Label of the selected item — the others are dimmed. */
  activeLabel?: string;
}

/** Round up to a tidy axis maximum (divides cleanly into 4 steps). */
function niceMax(v: number): number {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 1.2, 1.6, 2, 2.4, 3, 4, 5, 6, 8, 10]) if (v <= m * p) return m * p;
  return 10 * p;
}

/**
 * Two bars per item, each on its OWN y-axis — left axis for `a` (orders),
 * right axis for `b` (revenue) — so a 3 next to ₹10,000 is still readable.
 */
export function DualAxisBars({
  data, aLabel, bLabel, aColor = ['#8b5cf6', '#6366f1'], bColor = ['#f59e0b', '#f97316'],
  bCurrency = true, height = 260, share = false, onSelect, onOpen, activeLabel,
}: DualAxisBarsProps) {
  useExportTable(data.map((d) => ({ Name: d.label, [aLabel]: round(d.a), [bLabel]: round(d.b) })), { chart: true });
  const aTotal = share ? data.reduce((s, d) => s + d.a, 0) : 0;
  const bTotal = share ? data.reduce((s, d) => s + d.b, 0) : 0;
  const [ref, progress] = useRevealProgress<HTMLDivElement>(700);
  const [hover, setHover] = useState<number | null>(null);
  // A little more head room when a % line sits above each bar.
  const room = share ? 1.18 : 1.05;
  const aMax = niceMax(Math.max(0, ...data.map((d) => d.a)) * room);
  const bMax = niceMax(Math.max(0, ...data.map((d) => d.b)) * room);
  const ticks = [1, 0.75, 0.5, 0.25, 0];
  const fa = (v: number) => formatNumber(v);
  const fb = (v: number) => (bCurrency ? formatCurrency(v, true) : formatNumber(v));

  return (
    <div ref={ref} className="w-full">
      {/* Legend */}
      <div className="mb-3 flex items-center justify-between text-xs font-medium text-ink-600 dark:text-white/70">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: aColor[0] }} />{aLabel} <span className="text-ink-400 dark:text-white/40">(left axis)</span>
        </span>
        <span className="flex items-center gap-1.5">
          <span className="text-ink-400 dark:text-white/40">(right axis)</span> {bLabel}<span className="h-2.5 w-2.5 rounded-sm" style={{ background: bColor[0] }} />
        </span>
      </div>

      <div className="flex" style={{ height }}>
        {/* Left axis */}
        <div className="relative w-10 shrink-0">
          <div className="absolute inset-x-0 top-0 bottom-8">
            {ticks.map((t) => (
              <span key={t} className="absolute right-1.5 -translate-y-1/2 text-[10px] tabular-nums" style={{ top: `${(1 - t) * 100}%`, color: aColor[0] }}>
                {fa(Math.round(aMax * t * 10) / 10)}
              </span>
            ))}
          </div>
        </div>

        {/* Plot */}
        <div className="relative flex-1 pb-8">
          {/* grid */}
          <div className="absolute inset-0 bottom-8">
            {ticks.map((t) => (
              <div key={t} className={`absolute left-0 right-0 border-t ${t === 0 ? 'border-ink-300 dark:border-white/25' : 'border-dashed border-ink-200 dark:border-white/10'}`} style={{ top: `${(1 - t) * 100}%` }} />
            ))}
          </div>
          <div className="relative flex h-full items-end justify-around gap-6 px-4">
            {data.map((d, i) => {
              const ha = (d.a / aMax) * 100 * progress;
              const hb = (d.b / bMax) * 100 * progress;
              return (
                <div
                  key={d.label}
                  className={`relative flex h-full max-w-[260px] flex-1 items-end justify-center gap-3 transition-opacity duration-200 ${onSelect || onOpen ? 'cursor-pointer' : ''}`}
                  style={{ opacity: activeLabel && d.label !== activeLabel ? 0.3 : 1 }}
                  onMouseEnter={() => setHover(i)}
                  onMouseLeave={() => setHover(null)}
                  {...clickableProps(i, { onSelect, onOpen }, d.label)}
                >
                  {[{ h: ha, v: fa(d.a), c: aColor, p: shareText(d.a, aTotal) }, { h: hb, v: fb(d.b), c: bColor, p: shareText(d.b, bTotal) }].map((bar, k) => (
                    <div key={k} className="relative flex h-full w-full max-w-[90px] items-end">
                      <div
                        className="w-full rounded-t-xl transition-[height] duration-500"
                        style={{
                          height: `${bar.h}%`,
                          background: `linear-gradient(180deg, ${bar.c[0]}, ${bar.c[1]})`,
                          boxShadow: hover === i ? `0 0 18px -4px ${bar.c[0]}` : 'none',
                        }}
                      />
                      <span
                        className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap text-center text-sm font-bold leading-tight text-ink-900 dark:text-white"
                        style={{ bottom: `calc(${bar.h}% + 4px)`, opacity: progress }}
                      >
                        {bar.v}
                        {bar.p && <span className="block text-[11px] font-semibold text-ink-500 dark:text-white/60">{bar.p}</span>}
                      </span>
                    </div>
                  ))}
                  <span className="absolute top-full mt-2 w-full truncate text-center text-sm font-semibold text-ink-700 dark:text-white/80" title={d.label}>
                    {d.label}
                  </span>
                  {hover === i && (
                    <div className="pointer-events-none absolute -top-2 left-1/2 z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-lg border border-ink-200 dark:border-white/10 bg-white/95 dark:bg-slate-900/95 px-3 py-2 text-xs shadow-xl">
                      <p className="font-semibold text-ink-900 dark:text-white">{d.label}</p>
                      <p className="text-ink-600 dark:text-white/70">{aLabel}: <b>{fa(d.a)}</b>{aTotal > 0 && ` · ${shareText(d.a, aTotal)}`}</p>
                      <p className="text-ink-600 dark:text-white/70">{bLabel}: <b>{formatCurrency(d.b)}</b>{bTotal > 0 && ` · ${shareText(d.b, bTotal)}`}</p>
                      {d.a > 0 && <p className="text-ink-500 dark:text-white/50">Avg per order: {formatCurrency(d.b / d.a)}</p>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Right axis */}
        <div className="relative w-14 shrink-0">
          <div className="absolute inset-x-0 top-0 bottom-8">
            {ticks.map((t) => (
              <span key={t} className="absolute left-1.5 -translate-y-1/2 text-[10px] tabular-nums" style={{ top: `${(1 - t) * 100}%`, color: bColor[0] }}>
                {fb(bMax * t)}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
