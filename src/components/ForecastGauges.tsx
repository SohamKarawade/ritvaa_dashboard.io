import { useEffect, useId, useRef, useState } from 'react';
import { BrainCircuit, Info } from 'lucide-react';
import { formatCurrency, formatNumber } from '@/lib/format';
import { chartClickHandler } from '@/lib/clickIntent';
import { useExportTable, round } from '@/lib/excelExport';
import type { MetricForecast, MonthForecast } from '@/lib/forecast';

// ---------------------------------------------------------------------------
//  Four speedometers: orders (to date · full month) and revenue (to date ·
//  full month), from lib/forecast.ts. Single click = filter the page to the
//  month so far, double click = products of the month.
// ---------------------------------------------------------------------------

const nice = (s: string) => new Date(s + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const monthName = (s: string) => new Date(s + 'T00:00:00').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });

interface PanelProps {
  f: MonthForecast;
  /** "orders" / "bills" */
  unit: string;
  animateKey: string;
  onSelect?: () => void;
  onOpen?: () => void;
}

export function ForecastPanel({ f, unit, animateKey, onSelect, onOpen }: PanelProps) {
  const [showHow, setShowHow] = useState(false);
  const click = (i: number) => chartClickHandler(i, { onSelect: onSelect ? () => onSelect() : undefined, onOpen: onOpen ? () => onOpen() : undefined });
  const u = unit[0].toUpperCase() + unit.slice(1);
  useExportTable([
    ...(['orders', 'revenue'] as const).map((k) => {
      const m = f[k];
      return {
        Measure: k === 'orders' ? u : 'Revenue (₹)', Month: monthName(f.monthStart), 'As of': f.asOf,
        'Actual so far': round(m.actualToDate), 'Target to date': m.targetToDate === null ? '' : round(m.targetToDate),
        'Month target': m.targetMonth === null ? '' : round(m.targetMonth), 'Projected finish': round(m.projected),
        'Model': m.model, 'Tested on past forecasts': m.tested, 'Typical error %': m.error === null ? '' : round(m.error * 100),
      };
    }),
  ], { chart: true, title: 'Forecast' });

  const rows: { key: 'orders' | 'revenue'; label: string; fmt: (v: number) => string; full: (v: number) => string }[] = [
    // Small filters (a few orders a month): one decimal so 0.5 doesn't show as 0
    { key: 'orders', label: u, fmt: (v) => smallNum(v), full: (v) => smallNum(v) },
    { key: 'revenue', label: 'Revenue', fmt: (v) => formatCurrency(v, true), full: (v) => formatCurrency(Math.round(v)) },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-500 dark:text-white/50">
        <span>
          <b className="text-ink-800 dark:text-white/85">{monthName(f.monthStart)}</b> · day {f.dayOfMonth} of {f.daysInMonth}
          {f.complete ? ' · month complete' : f.asOf < f.dataEnd ? ` · as of ${nice(f.asOf)} (end of the picked dates)` : ` · data till ${nice(f.asOf)}`}
          {f.shiftedFrom && <span className="ml-1 text-amber-600 dark:text-amber-300">· no data yet for {monthName(f.shiftedFrom)}, showing the latest month</span>}
        </span>
        <button onClick={() => setShowHow((v) => !v)} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 hover:bg-ink-100 dark:hover:bg-white/10">
          <Info className="h-3.5 w-3.5" /> How it's predicted
        </button>
      </div>
      {showHow && (
        <div className="rounded-xl bg-ink-50 dark:bg-white/[0.04] p-3 text-[11px] leading-relaxed text-ink-600 dark:text-white/60 animate-fade-in">
          20 forecasting models (moving averages, weekday pattern, exponential smoothing, Holt trend, Holt-Winters weekly, ridge regression, weekly trend, growth) are
          tested on your past months: standing on the 1st, 8th, 15th and 22nd of each finished month, each one forecasts the rest of that month and is compared
          with what really happened. The most accurate one — or the average of the best three, if that tested better — sets the target, using only data from
          before this month. <b>Target to date</b> = what it expected by today; <b>month target</b> = what it expected for the whole month;
          <b> projected finish</b> = actual so far + its forecast for the days left. The ± is how far off it typically was in those tests — it gets better as more months load.
        </div>
      )}
      {rows.map((r, ri) => {
        const m = f[r.key];
        return (
          <div key={r.key}>
            <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-ink-600 dark:text-white/60">{r.label}</p>
              <ModelChip m={m} />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div role="button" tabIndex={0} onClick={click(ri * 2)} title="Click to show this month so far · double-click for its products">
                <Gauge
                  title={f.complete ? 'Whole month vs target' : `To date · till ${nice(f.asOf)}`}
                  value={m.actualToDate} target={tgt(m.targetToDate)} fmt={r.fmt} full={r.full}
                  targetLabel={f.complete ? 'target' : `expected by ${nice(f.asOf)}`}
                  animateKey={animateKey} delay={0.05 + ri * 0.1}
                  lowNote={m.lowData ? 'Not enough history before this month to set a target yet' : undefined}
                />
              </div>
              <div role="button" tabIndex={0} onClick={click(ri * 2 + 1)} title="Click to show this month so far · double-click for its products">
                <Gauge
                  title="Full month target"
                  value={m.actualToDate} target={tgt(m.targetMonth)} projected={f.complete ? undefined : m.projected} error={m.error}
                  fmt={r.fmt} full={r.full} targetLabel="month target"
                  animateKey={animateKey} delay={0.1 + ri * 0.1}
                  lowNote={m.lowData ? `Early estimate: on the current pace ≈ ${r.full(m.projected)} this month` : undefined}
                />
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function ModelChip({ m }: { m: MetricForecast }) {
  if (m.lowData) return <span className="text-[10px] text-amber-600 dark:text-amber-300">Building history · run-rate only</span>;
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-500/10 px-2.5 py-1 text-[10px] text-brand-700 dark:text-brand-200" title={m.model}>
      <BrainCircuit className="h-3 w-3" />
      <span className="max-w-[260px] truncate">{m.model}</span>
      {m.error !== null && <span className="font-semibold">· ±{Math.round(m.error * 100)}% in {m.tested} tests</span>}
    </span>
  );
}

// ---------------------------------------------------------------------------
//  The speedometer
// ---------------------------------------------------------------------------

interface GaugeProps {
  title: string;
  value: number;
  target: number | null;
  projected?: number;
  error?: number | null;
  fmt: (v: number) => string;
  full: (v: number) => string;
  targetLabel: string;
  animateKey: string;
  delay?: number;
  lowNote?: string;
}

const START = -120, SWEEP = 240; // degrees, 0 = straight up
const R = 92, CX = 120, CY = 118, W = 16;
const polar = (deg: number, r = R) => {
  const a = ((deg - 90) * Math.PI) / 180;
  return [CX + r * Math.cos(a), CY + r * Math.sin(a)];
};
const arc = (from: number, to: number, r = R) => {
  const [x1, y1] = polar(from, r), [x2, y2] = polar(to, r);
  return `M ${x1} ${y1} A ${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x2} ${y2}`;
};

function band(pct: number | null): { a: string; b: string; text: string; label: string } {
  if (pct === null) return { a: '#8b5cf6', b: '#06b6d4', text: '#8b5cf6', label: 'Early estimate' };
  if (pct >= 100) return { a: '#10b981', b: '#22d3ee', text: '#10b981', label: 'Ahead of target' };
  if (pct >= 85) return { a: '#84cc16', b: '#10b981', text: '#65a30d', label: 'On track' };
  if (pct >= 65) return { a: '#f59e0b', b: '#facc15', text: '#d97706', label: 'Slightly behind' };
  return { a: '#f43f5e', b: '#f97316', text: '#e11d48', label: 'Behind target' };
}

function headBand(pct: number | null): { a: string; b: string; text: string; label: string } {
  if (pct === null) return band(null);
  const r = Math.round(pct);
  if (pct >= 100) return { a: '#10b981', b: '#22d3ee', text: '#10b981', label: `Heading for ${r}% · beat` };
  if (pct >= 85) return { a: '#84cc16', b: '#10b981', text: '#65a30d', label: `Heading for ${r}%` };
  if (pct >= 65) return { a: '#f59e0b', b: '#facc15', text: '#d97706', label: `Heading for ${r}%` };
  return { a: '#f43f5e', b: '#f97316', text: '#e11d48', label: `Heading for ${r}%` };
}

function Gauge({ title, value, target, projected, error, fmt, full, targetLabel, animateKey, delay = 0, lowNote }: GaugeProps) {
  const id = useId().replace(/:/g, '');
  const pct = target && target > 0 ? (value / target) * 100 : null;
  // Full-month dial: judge by where the month is heading (projected finish),
  // not by the part of the month already gone — day 8 of 31 is never 100%.
  const headPct = projected !== undefined && target && target > 0 ? (projected / target) * 100 : null;
  const b = projected !== undefined ? headBand(headPct) : band(pct);
  // Scale: target sits at ~80% of the dial, so being ahead still has room
  const ref = Math.max(target ?? 0, projected ?? 0, value, 1);
  const max = niceMax(target ? Math.max(target / 0.8, value * 1.08, (projected ?? 0) * 1.05) : ref * 1.25);
  const toDeg = (v: number) => START + (Math.min(Math.max(v, 0), max) / max) * SWEEP;

  // Animate: needle sweeps from 0, number counts up
  const [t, setT] = useState(0);
  const raf = useRef(0);
  useEffect(() => {
    setT(0);
    const t0 = performance.now() + delay * 1000;
    const step = (now: number) => {
      const k = Math.min(1, Math.max(0, (now - t0) / 1300));
      setT(1 - (1 - k) ** 3);
      if (k < 1) raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf.current);
  }, [animateKey, value, target, delay]);
  const shown = value * t;
  const needle = toDeg(shown);
  const ticks = Array.from({ length: 41 }, (_, i) => START + (i / 40) * SWEEP);

  return (
    <div className="relative rounded-2xl border border-ink-200/60 dark:border-white/10 bg-gradient-to-b from-white/80 to-white/40 dark:from-white/[0.05] dark:to-white/[0.015] p-4 transition-all hover:-translate-y-0.5 hover:shadow-glow cursor-pointer select-none">
      <div className="flex items-start justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-500 dark:text-white/50">{title}</p>
        <span className="rounded-full px-2 py-0.5 text-[10px] font-bold" style={{ background: `${b.a}22`, color: b.text }}>{b.label}</span>
      </div>
      <svg viewBox="0 0 240 200" className="mx-auto mt-1 w-full max-w-[300px]">
        <defs>
          <linearGradient id={`g${id}`} x1="0" y1="1" x2="1" y2="0">
            <stop offset="0%" stopColor={b.a} />
            <stop offset="100%" stopColor={b.b} />
          </linearGradient>
          <filter id={`glow${id}`} x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="4" result="blur" />
            <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
          <radialGradient id={`hub${id}`}>
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="100%" stopColor={b.a} />
          </radialGradient>
        </defs>
        {/* track */}
        <path d={arc(START, START + SWEEP)} fill="none" strokeWidth={W} strokeLinecap="round" className="stroke-ink-200/80 dark:stroke-white/[0.08]" />
        {/* error band around the month target */}
        {target !== null && error ? (
          <path d={arc(toDeg(target * (1 - error)), toDeg(target * (1 + error)), R + W / 2 + 6)} fill="none" strokeWidth={3} strokeLinecap="round" stroke={b.a} opacity={0.35} />
        ) : null}
        {/* progress */}
        {shown > 0 && <path d={arc(START, needle)} fill="none" stroke={`url(#g${id})`} strokeWidth={W} strokeLinecap="round" filter={`url(#glow${id})`} />}
        {/* ticks */}
        {ticks.map((d, i) => {
          const major = i % 10 === 0;
          const [x1, y1] = polar(d, R - W / 2 - 5), [x2, y2] = polar(d, R - W / 2 - (major ? 13 : 8));
          return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth={major ? 1.6 : 0.8} strokeLinecap="round" className={major ? 'stroke-ink-400 dark:stroke-white/40' : 'stroke-ink-300/70 dark:stroke-white/15'} />;
        })}
        {/* projected finish (ghost) */}
        {projected !== undefined && projected > value && (
          <path d={arc(toDeg(Math.max(shown, 0.0001)), toDeg(Math.max(shown, value + (projected - value) * t)))} fill="none" stroke={b.b} strokeWidth={W} strokeLinecap="round" opacity={0.18} />
        )}
        {projected !== undefined && projected > value && (() => {
          const [x1, y1] = polar(toDeg(projected), R - W / 2 - 1), [x2, y2] = polar(toDeg(projected), R + W / 2 + 1);
          return <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={b.b} strokeWidth={2.5} strokeDasharray="3 2.5" opacity={t} />;
        })()}
        {/* target marker */}
        {target !== null && (() => {
          const d = toDeg(target);
          const [x1, y1] = polar(d, R - W / 2 - 3), [x2, y2] = polar(d, R + W / 2 + 3);
          const [tx, ty] = polar(d, R + W / 2 + 14);
          return (
            <g>
              <line x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth={3} strokeLinecap="round" className="stroke-ink-900 dark:stroke-white" />
              <text x={tx} y={ty} textAnchor="middle" dominantBaseline="middle" className="fill-ink-600 dark:fill-white/70" style={{ fontSize: 9, fontWeight: 700 }}>🎯</text>
            </g>
          );
        })()}
        {/* needle */}
        <g transform={`rotate(${needle} ${CX} ${CY})`}>
          <path d={`M ${CX - 3.5} ${CY} L ${CX} ${CY - R + 14} L ${CX + 3.5} ${CY} Z`} className="fill-ink-800 dark:fill-white" opacity={0.9} />
        </g>
        <circle cx={CX} cy={CY} r={9} fill={`url(#hub${id})`} stroke={b.a} strokeWidth={2} />
        {/* labels: 0 and max */}
        {(() => { const [x, y] = polar(START, R + 2); return <text x={x - 2} y={y + 16} textAnchor="middle" className="fill-ink-400 dark:fill-white/35" style={{ fontSize: 9 }}>0</text>; })()}
        {(() => { const [x, y] = polar(START + SWEEP, R + 2); return <text x={x + 2} y={y + 16} textAnchor="middle" className="fill-ink-400 dark:fill-white/35" style={{ fontSize: 9 }}>{fmt(max)}</text>; })()}
        {/* center */}
        <text x={CX} y={CY + 36} textAnchor="middle" className="fill-ink-900 dark:fill-white" style={{ fontSize: 26, fontWeight: 800, fontFamily: 'var(--font-display, inherit)' }}>{fmt(Number.isInteger(value) ? Math.round(shown) : shown)}</text>
        <text x={CX} y={CY + 54} textAnchor="middle" className="fill-ink-500 dark:fill-white/50" style={{ fontSize: 10 }}>
          {target !== null ? `of ${fmt(target)} ${targetLabel}` : 'so far this month'}
        </text>
        {pct !== null && (
          <text x={CX} y={CY - 26} textAnchor="middle" style={{ fontSize: 15, fontWeight: 800, fill: b.text }}>{Math.round(pct * t)}%</text>
        )}
      </svg>
      <div className="-mt-2 flex flex-wrap justify-center gap-x-3 gap-y-0.5 text-[11px] text-ink-600 dark:text-white/60">
        {target !== null && <span>Target <b className="text-ink-900 dark:text-white">{full(target)}</b></span>}
        {projected !== undefined && <span>Projected finish <b className="text-ink-900 dark:text-white">{full(projected)}</b>{error ? <span className="text-ink-400 dark:text-white/40"> ±{Math.round(error * 100)}%</span> : null}</span>}
        {target !== null && projected === undefined && <span>{value >= target ? `+${full(value - target)} above` : `${full(target - value)} short`}</span>}
      </div>
      {lowNote && <p className="mt-1.5 text-center text-[10px] text-amber-600 dark:text-amber-300">{lowNote}</p>}
    </div>
  );
}

/** A target under half an order / ₹50 (very small filters) is shown as "no target". */
function smallNum(v: number): string {
  return Math.abs(v) < 10 && Math.round(v * 10) % 10 !== 0 ? v.toFixed(1) : formatNumber(Math.round(v));
}

function tgt(v: number | null): number | null {
  return v !== null && v >= 0.5 ? v : null;
}

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  const step = n <= 1 ? 1 : n <= 1.2 ? 1.2 : n <= 1.5 ? 1.5 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 3 ? 3 : n <= 4 ? 4 : n <= 5 ? 5 : n <= 6 ? 6 : n <= 8 ? 8 : 10;
  return step * p;
}
