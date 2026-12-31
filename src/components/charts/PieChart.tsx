import { useId, useState } from 'react';
import { arcGradient, lighten } from '@/lib/gradient';
import { shareRows, toCell, useExportTable, valueHeader, round } from '@/lib/excelExport';
import { clickableProps } from '@/lib/clickIntent';
import { useAnimatedValue, useRevealProgress } from '@/lib/anim';
import { formatCurrency, formatNumber } from '@/lib/format';

interface PieDatum {
  label: string;
  value: number;
  color: string;
  /** End colour of the slice's gradient (default: a lighter `color`). */
  color2?: string;
  /** Figures shown as small cells under the label in the legend (e.g. Units / Revenue / Orders). */
  stats?: { label: string; value: string }[];
  /** Raw figures for the Excel export (instead of the formatted stats). */
  exportExtra?: Record<string, string | number>;
}

interface PieChartProps {
  data: PieDatum[];
  size?: number;
  /** Unit word shown after values ("units"). */
  unit?: string;
  animateKey?: string;
  /** Single click: filter the dashboard by this slice. */
  onSelect?: (index: number) => void;
  /** Double click: open the product page for this slice. */
  onOpen?: (index: number) => void;
  /** Label of the slice the dashboard is filtered by — the others are dimmed. */
  activeLabel?: string;
  /** How values read in the legend (default plain numbers). */
  valueFormat?: 'number' | 'currency';
  /** One line per slice in the legend (name · value · %); hover a slice for its figures. */
  compactLegend?: boolean;
}

/**
 * Donut chart with a value legend (name · value · %), in the same style as
 * DonutChart: the ring sweeps in when it scrolls into view, the hovered slice
 * grows with a glow, and the middle shows the hovered slice (or the total).
 * Single click filters, double click opens the product page — same as every
 * other chart. (Kept under the name PieChart so every chart that used the pie
 * is a donut now.)
 */
export function PieChart({ data, size = 250, unit = '', animateKey, onSelect, onOpen, activeLabel, valueFormat = 'number', compactLegend = false }: PieChartProps) {
  const fmtV = (v: number) => (valueFormat === 'currency' ? formatCurrency(v, true) : formatNumber(v));
  useExportTable(shareRows(data, valueFormat === 'currency' ? 'Amount (₹)' : unit ? unit[0].toUpperCase() + unit.slice(1) : 'Value', (i) => data[i].exportExtra ?? Object.fromEntries((data[i].stats ?? []).map((s) => [s.label, toCell(s.value)]))), { chart: true });
  const [ref, progress] = useRevealProgress<HTMLDivElement>(700);
  const [rawHover, setHoverIdx] = useState<number | null>(null);
  // Ignore a hover left over from before the data changed (e.g. after a click filtered it).
  const hoverIdx = rawHover !== null && rawHover < data.length ? rawHover : null;
  const dimmed = (label: string) => !!activeLabel && label !== activeLabel;

  const total = data.reduce((s, d) => s + Math.max(0, d.value), 0) || 1;
  const thickness = Math.max(18, Math.round(size * 0.15));
  const grow = 6; // the hovered slice gets this much thicker
  const radius = (size - thickness - grow) / 2;
  const c = size / 2;
  const circ = 2 * Math.PI * radius;

  let cursor = 0;
  const slices = data.map((d) => {
    const frac = Math.max(0, d.value) / total;
    const start = cursor;
    cursor += frac;
    return { ...d, frac, start };
  });

  const hovered = hoverIdx !== null ? slices[hoverIdx] : null;
  const center = useAnimatedValue(hovered ? hovered.value : total, 400);
  const gid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const end = (d: { color: string; color2?: string }) => d.color2 ?? lighten(d.color);

  return (
    <div ref={ref} className="flex flex-col items-center gap-5">
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ overflow: 'visible' }}>
          <defs>
            {slices.map((s, i) => {
              const g = arcGradient(c, radius, s.start, s.frac);
              return (
                <linearGradient key={i} id={`${gid}-${i}`} gradientUnits="userSpaceOnUse" x1={g.x1} y1={g.y1} x2={g.x2} y2={g.y2}>
                  <stop offset="0%" stopColor={s.color} />
                  <stop offset="100%" stopColor={end(s)} />
                </linearGradient>
              );
            })}
          </defs>
          {/* Background ring while the slices sweep in */}
          <circle cx={c} cy={c} r={radius} fill="none" stroke="currentColor" strokeWidth={thickness}
            className="text-ink-200 dark:text-white/15" opacity={0.3} />
          {slices.map((s, i) => {
            if (s.frac <= 0) return null;
            return (
              <circle
                key={`${animateKey ?? ''}-${i}`}
                cx={c} cy={c} r={radius} fill="none"
                stroke={`url(#${gid}-${i})`}
                strokeWidth={hoverIdx === i ? thickness + grow : thickness}
                strokeDasharray={`${s.frac * circ * progress} ${circ}`}
                strokeDashoffset={-s.start * circ}
                strokeLinecap="butt"
                transform={`rotate(-90 ${c} ${c})`}
                style={{
                  transition: 'stroke-width 0.2s, opacity 0.2s',
                  filter: hoverIdx === i ? `drop-shadow(0 0 8px ${s.color})` : 'none',
                  cursor: onSelect || onOpen ? 'pointer' : 'default',
                  opacity: dimmed(s.label) ? 0.25 : 1,
                  outline: 'none',
                }}
                onMouseEnter={() => setHoverIdx(i)}
                onMouseLeave={() => setHoverIdx(null)}
                {...clickableProps(i, { onSelect, onOpen }, s.label)}
              />
            );
          })}
        </svg>
        {/* Middle: the hovered slice, otherwise the total */}
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
          <span className="max-w-full truncate text-[10px] font-medium uppercase tracking-wider text-ink-400 dark:text-white/40">
            {hovered ? hovered.label : 'Total'}
          </span>
          <span className={`font-bold leading-tight tabular-nums text-ink-900 dark:text-white ${size < 190 ? 'text-lg' : 'text-2xl'}`}>
            {fmtV(center)}
          </span>
          {hovered ? (
            <span className="mt-0.5 text-xs font-semibold" style={{ color: hovered.color }}>{(hovered.frac * 100).toFixed(1)}%</span>
          ) : unit ? (
            <span className="mt-0.5 text-xs font-medium text-ink-400 dark:text-white/40">{unit}</span>
          ) : null}
        </div>
      </div>

      {/* Legend */}
      <div className="flex w-full max-w-[340px] flex-col gap-3">
        {/* Figures of the hovered slice — the space is always kept, so the rows never jump */}
        {compactLegend && (
          <div className="-mt-1 mb-1 grid h-[42px] grid-cols-3 gap-1.5">
            {hovered?.stats ? hovered.stats.map((st) => (
              <div key={st.label} className="rounded-lg border border-ink-200 bg-ink-50 px-2 py-1 animate-fade-in dark:border-white/10 dark:bg-white/[0.04]" style={{ borderLeft: `3px solid ${hovered.color}` }}>
                <p className="text-[9px] uppercase tracking-wider text-ink-500 dark:text-white/45">{st.label}</p>
                <p className="text-xs font-bold tabular-nums text-ink-900 dark:text-white">{st.value}</p>
              </div>
            )) : <p className="col-span-3 self-center text-[11px] text-ink-400 dark:text-white/40">Hover a slice for its figures</p>}
          </div>
        )}
        {compactLegend ? slices.map((s, i) => (
          <div
            key={`${animateKey ?? ''}-cl-${i}`}
            className="-my-1 flex cursor-pointer items-center justify-between gap-3 rounded-md px-1 py-0.5 transition-opacity hover:bg-ink-50 dark:hover:bg-white/[0.04]"
            style={{ opacity: (hoverIdx !== null && hoverIdx !== i) || dimmed(s.label) ? 0.4 : 1 }}
            onMouseEnter={() => setHoverIdx(i)}
            onMouseLeave={() => setHoverIdx(null)}
            {...clickableProps(i, { onSelect, onOpen }, s.label)}
          >
            <span className="flex min-w-0 items-center gap-2">
              <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: `linear-gradient(135deg, ${s.color}, ${end(s)})` }} />
              <span className="truncate text-sm font-medium text-ink-800 dark:text-white/85">{s.label}</span>
            </span>
            <span className="flex shrink-0 items-baseline gap-2 tabular-nums">
              <span className="text-sm font-semibold text-ink-900 dark:text-white">{fmtV(s.value)}</span>
              <span className="w-12 text-right text-xs text-ink-500 dark:text-white/50">{(s.frac * 100).toFixed(1)}%</span>
            </span>
          </div>
        )) : slices.map((s, i) => (
          <div
            key={`${animateKey ?? ''}-legend-${i}`}
            className="cursor-pointer transition-opacity"
            style={{ opacity: (hoverIdx !== null && hoverIdx !== i) || dimmed(s.label) ? 0.4 : 1 }}
            onMouseEnter={() => setHoverIdx(i)}
            onMouseLeave={() => setHoverIdx(null)}
            {...clickableProps(i, { onSelect, onOpen }, s.label)}
          >
            <div className="mb-1.5 flex items-center justify-between gap-3">
              <span className="flex min-w-0 items-center gap-2">
                <span className="h-3 w-3 shrink-0 rounded-sm" style={{ background: `linear-gradient(135deg, ${s.color}, ${end(s)})` }} />
                <span className="truncate text-sm font-semibold text-ink-800 dark:text-white/90">{s.label}</span>
              </span>
              <span className="text-sm font-bold tabular-nums text-ink-900 dark:text-white">{(s.frac * 100).toFixed(1)}%</span>
            </div>
            {/* Figures as cells */}
            <div className="grid grid-cols-3 gap-1.5">
              {(s.stats ?? [{ label: unit || 'Value', value: fmtV(s.value) }]).map((st) => (
                <div
                  key={st.label}
                  className="rounded-lg border border-ink-200 dark:border-white/10 bg-ink-50 dark:bg-white/[0.04] px-2.5 py-1.5"
                  style={{ borderLeft: `3px solid ${s.color}` }}
                >
                  <p className="text-[10px] uppercase tracking-wider text-ink-500 dark:text-white/45">{st.label}</p>
                  <p className="text-sm font-bold tabular-nums text-ink-900 dark:text-white">{st.value}</p>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export const formatPieMoney = (v: number) => formatCurrency(v, true);
