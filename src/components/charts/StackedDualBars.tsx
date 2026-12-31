import { useState } from 'react';
import { useExportTable, round } from '@/lib/excelExport';
import { useRevealProgress } from '@/lib/anim';
import { clickableProps } from '@/lib/clickIntent';
import { formatCurrency, formatNumber } from '@/lib/format';

export interface StackPart { label: string; colors: [string, string] }
interface Datum {
  label: string;
  /** Left axis, stacked (e.g. [orders, times abandoned]). */
  stack: number[];
  /** Right axis (e.g. revenue). */
  right: number;
}
interface Props {
  data: Datum[];
  parts: StackPart[];
  rightLabel: string;
  rightColors?: [string, string];
  rightCurrency?: boolean;
  height?: number;
  onSelect?: (index: number) => void;
  onOpen?: (index: number) => void;
  activeLabel?: string;
  /** false = each left-axis part gets its own bar (side by side) instead of one stacked bar. */
  stacked?: boolean;
}

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 1.2, 1.6, 2, 2.4, 3, 4, 5, 6, 8, 10]) if (v <= m * p) return m * p;
  return 10 * p;
}

/**
 * Per item: one STACKED bar on the left axis (e.g. orders + times abandoned)
 * and one bar on its OWN right axis (e.g. revenue) — so a 12 next to ₹1.2L stays readable.
 */
export function StackedDualBars({ data, parts, rightLabel, rightColors = ['#facc15', '#d97706'], rightCurrency = true, height = 300, onSelect, onOpen, activeLabel, stacked = true }: Props) {
  useExportTable(data.map((d) => ({ Name: d.label, ...Object.fromEntries(parts.map((p, i) => [p.label, round(d.stack[i] ?? 0)])), [rightLabel]: round(d.right) })), { chart: true });
  const [ref, progress] = useRevealProgress<HTMLDivElement>(700);
  const [hover, setHover] = useState<number | null>(null);
  const lMax = niceMax(Math.max(0, ...data.map((d) => (stacked ? d.stack.reduce((s, v) => s + v, 0) : Math.max(0, ...d.stack)))) * 1.08);
  const rMax = niceMax(Math.max(0, ...data.map((d) => d.right)) * 1.08);
  const ticks = [1, 0.75, 0.5, 0.25, 0];
  const fr = (v: number) => (rightCurrency ? formatCurrency(v, true) : formatNumber(v));

  return (
    <div ref={ref} className="w-full">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-ink-600 dark:text-white/70">
        <span className="flex flex-wrap items-center gap-3">
          {parts.map((p) => <span key={p.label} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: p.colors[0] }} />{p.label}</span>)}
          <span className="text-ink-400 dark:text-white/40">(left axis{stacked ? ', stacked' : ''})</span>
        </span>
        <span className="flex items-center gap-1.5"><span className="text-ink-400 dark:text-white/40">(right axis)</span> {rightLabel}<span className="h-2.5 w-2.5 rounded-sm" style={{ background: rightColors[0] }} /></span>
      </div>
      <div className="flex" style={{ height }}>
        <div className="relative w-10 shrink-0">
          <div className="absolute inset-x-0 top-0 bottom-8">
            {ticks.map((t) => <span key={t} className="absolute right-1.5 -translate-y-1/2 text-[10px] tabular-nums" style={{ top: `${(1 - t) * 100}%`, color: parts[0]?.colors[0] }}>{formatNumber(Math.round(lMax * t * 10) / 10)}</span>)}
          </div>
        </div>
        <div className="relative flex-1 pb-8">
          <div className="absolute inset-0 bottom-8">
            {ticks.map((t) => <div key={t} className={`absolute left-0 right-0 border-t ${t === 0 ? 'border-ink-300 dark:border-white/25' : 'border-dashed border-ink-200 dark:border-white/10'}`} style={{ top: `${(1 - t) * 100}%` }} />)}
          </div>
          <div className="relative flex h-full items-end justify-around gap-6 px-4">
            {data.map((d, i) => {
              const total = d.stack.reduce((s, v) => s + v, 0);
              const hl = (total / lMax) * 100 * progress;
              const hr = (d.right / rMax) * 100 * progress;
              return (
                <div key={d.label} className={`relative flex h-full ${stacked ? 'max-w-[260px] gap-3' : 'max-w-[320px] gap-2'} flex-1 items-end justify-center transition-opacity duration-200 ${onSelect || onOpen ? 'cursor-pointer' : ''}`}
                  style={{ opacity: activeLabel && d.label !== activeLabel ? 0.3 : 1 }}
                  onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} {...clickableProps(i, { onSelect, onOpen }, d.label)}>
                  {/* separate bars on the left axis */}
                  {!stacked && d.stack.map((v, k) => {
                    const h = (v / lMax) * 100 * progress;
                    return (
                      <div key={k} className="relative flex h-full w-full max-w-[80px] items-end">
                        <div className="w-full rounded-t-xl transition-[height] duration-500" style={{ height: `${h}%`, background: `linear-gradient(180deg, ${parts[k].colors[0]}, ${parts[k].colors[1]})`, boxShadow: hover === i ? `0 0 18px -4px ${parts[k].colors[0]}` : 'none' }} />
                        <span className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap text-sm font-bold text-ink-900 dark:text-white" style={{ bottom: `calc(${h}% + 4px)`, opacity: progress }}>{formatNumber(v)}</span>
                      </div>
                    );
                  })}
                  {/* stacked bar */}
                  {stacked && <div className="relative flex h-full w-full max-w-[90px] items-end">
                    <div className="flex w-full flex-col-reverse overflow-hidden rounded-t-xl transition-[height] duration-500" style={{ height: `${hl}%`, boxShadow: hover === i ? `0 0 18px -4px ${parts[0]?.colors[0]}` : 'none' }}>
                      {d.stack.map((v, k) => (
                        <div key={k} style={{ height: total ? `${(v / total) * 100}%` : 0, background: `linear-gradient(180deg, ${parts[k].colors[0]}, ${parts[k].colors[1]})` }}
                          className={k > 0 && v ? 'border-b-2 border-black/40' : ''} />
                      ))}
                    </div>
                    <span className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap text-center text-sm font-bold leading-tight text-ink-900 dark:text-white" style={{ bottom: `calc(${hl}% + 4px)`, opacity: progress }}>
                      {d.stack.map((v) => formatNumber(v)).join(' + ')}
                    </span>
                  </div>}
                  {/* right bar */}
                  <div className={`relative flex h-full w-full items-end ${stacked ? 'max-w-[90px]' : 'max-w-[80px]'}`}>
                    <div className="w-full rounded-t-xl transition-[height] duration-500" style={{ height: `${hr}%`, background: `linear-gradient(180deg, ${rightColors[0]}, ${rightColors[1]})`, boxShadow: hover === i ? `0 0 18px -4px ${rightColors[0]}` : 'none' }} />
                    <span className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap text-sm font-bold text-ink-900 dark:text-white" style={{ bottom: `calc(${hr}% + 4px)`, opacity: progress }}>{fr(d.right)}</span>
                  </div>
                  <span className="absolute top-full mt-2 w-full truncate text-center text-sm font-semibold text-ink-700 dark:text-white/80" title={d.label}>{d.label}</span>
                  {hover === i && (
                    <div className="pointer-events-none absolute -top-2 left-1/2 z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-lg border border-ink-200 bg-white/95 px-3 py-2 text-xs shadow-xl dark:border-white/10 dark:bg-slate-900/95">
                      <p className="font-semibold text-ink-900 dark:text-white">{d.label}</p>
                      {parts.map((p, k) => <p key={p.label} className="text-ink-600 dark:text-white/70">{p.label}: <b>{formatNumber(d.stack[k] ?? 0)}</b></p>)}
                      <p className="text-ink-600 dark:text-white/70">{rightLabel}: <b>{rightCurrency ? formatCurrency(d.right) : formatNumber(d.right)}</b></p>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
        <div className="relative w-14 shrink-0">
          <div className="absolute inset-x-0 top-0 bottom-8">
            {ticks.map((t) => <span key={t} className="absolute left-1.5 -translate-y-1/2 text-[10px] tabular-nums" style={{ top: `${(1 - t) * 100}%`, color: rightColors[0] }}>{fr(rMax * t)}</span>)}
          </div>
        </div>
      </div>
    </div>
  );
}
