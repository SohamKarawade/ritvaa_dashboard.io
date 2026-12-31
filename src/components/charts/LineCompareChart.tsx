import { useMemo, useState, useId } from 'react';
import { shareRows, useExportTable, valueHeader, round } from '@/lib/excelExport';
import { labelIndexes, useElementWidth, useRevealProgress } from '@/lib/anim';
import { formatNumber } from '@/lib/format';
import { chartClickHandler } from '@/lib/clickIntent';

interface LineCompareChartProps {
  labels: string[];
  /** Main series (drawn as a filled area + line). */
  values: number[];
  /** Comparison series (drawn as a line). */
  compare: number[];
  /** Flat reference value (dashed line), e.g. the period's average. */
  reference?: number;
  valueLabel: string;
  compareLabel: string;
  referenceLabel?: string;
  height?: number;
  color?: string;
  compareColor?: string;
  decimals?: number;
  /** Single click on a point: filter by it. Double click: products for it. */
  onSelect?: (index: number) => void;
  onOpen?: (index: number) => void;
  /** Point the page is filtered by (drawn highlighted). */
  activeIndex?: number;
  /** Custom number format for the axis / tooltip (e.g. money). */
  formatValue?: (v: number) => string;
}

/** Smooth curve through the points; control points are kept inside [top, bottom]
 *  so the line never dips below zero between two points. */
function smooth(pts: { x: number; y: number }[], top: number, bottom: number): string {
  if (!pts.length) return '';
  const c = (v: number) => Math.min(bottom, Math.max(top, v));
  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i === 0 ? 0 : i - 1];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2 < pts.length ? i + 2 : i + 1];
    d += ` C ${p1.x + (p2.x - p0.x) / 6} ${c(p1.y + (p2.y - p0.y) / 6)}, ${p2.x - (p3.x - p1.x) / 6} ${c(p2.y - (p3.y - p1.y) / 6)}, ${p2.x} ${p2.y}`;
  }
  return d;
}

/** Two lines on one chart (e.g. deliveries per day vs their 7-day average) with a dashed reference line. */
export function LineCompareChart({
  labels, values, compare, reference, valueLabel, compareLabel, referenceLabel = 'Average',
  height = 280, color = '#10b981', compareColor = '#f59e0b', decimals = 1,
  onSelect, onOpen, activeIndex, formatValue,
}: LineCompareChartProps) {
  useExportTable(labels.map((l, i) => ({ Period: l, [valueLabel]: round(values[i] ?? 0, decimals), [compareLabel]: round(compare[i] ?? 0, decimals), ...(reference !== undefined ? { [referenceLabel]: round(reference, decimals) } : {}) })), { chart: true });
  const [ref, progress] = useRevealProgress<HTMLDivElement>(800);
  const [hover, setHover] = useState<number | null>(null);
  const gid = useId().replace(/[^a-zA-Z0-9_-]/g, '');

  // Drawn at the real on-screen width, so nothing is squeezed on phones.
  const [boxRef, W] = useElementWidth<HTMLDivElement>(900);
  const pad = { top: 16, right: W < 520 ? 10 : 16, bottom: 28, left: formatValue ? 54 : 40 };
  const iw = W - pad.left - pad.right;
  const ih = height - pad.top - pad.bottom;
  const max = Math.max(1, ...values, ...compare, reference ?? 0) * 1.1;
  const x = (i: number) => pad.left + (labels.length <= 1 ? iw / 2 : (i / (labels.length - 1)) * iw);
  const y = (v: number) => pad.top + ih - (v / max) * ih;

  const main = useMemo(() => values.map((v, i) => ({ x: x(i), y: y(v) })), [values, max, W, height]); // eslint-disable-line react-hooks/exhaustive-deps
  const comp = useMemo(() => compare.map((v, i) => ({ x: x(i), y: y(v) })), [compare, max, W, height]); // eslint-disable-line react-hooks/exhaustive-deps
  const mainPath = smooth(main, pad.top, pad.top + ih);
  const area = main.length ? `${mainPath} L ${main[main.length - 1].x} ${pad.top + ih} L ${main[0].x} ${pad.top + ih} Z` : '';
  const compPath = smooth(comp, pad.top, pad.top + ih);

  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => max * t);
  const xShown = labelIndexes(labels.length, iw, W < 520 ? 58 : 70);
  const fmt = (v: number) => (formatValue ? formatValue(v) : Number.isInteger(v) ? formatNumber(v) : v.toFixed(decimals));

  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    let best = 0;
    let dist = Infinity;
    main.forEach((p, i) => {
      const dd = Math.abs(p.x - px);
      if (dd < dist) { dist = dd; best = i; }
    });
    setHover(best);
  };

  return (
    <div ref={ref} className="relative w-full">
      {/* Legend */}
      <div className="mb-2 flex flex-wrap items-center gap-4 text-xs text-ink-600 dark:text-white/70">
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: color }} />{valueLabel}</span>
        <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded" style={{ background: compareColor }} />{compareLabel}</span>
        {reference !== undefined && (
          <span className="flex items-center gap-1.5">
            <span className="w-4 border-t-2 border-dashed border-ink-400 dark:border-white/50" />
            {referenceLabel}: <b className="text-ink-900 dark:text-white">{reference.toFixed(decimals)}</b>
          </span>
        )}
      </div>
      <div ref={boxRef} style={{ height }} className="relative">
        <svg width={W} height={height} viewBox={`0 0 ${W} ${height}`} className="block" onMouseMove={onMove} onMouseLeave={() => setHover(null)}
          onClick={(e) => { if (hover !== null) chartClickHandler(hover, { onSelect, onOpen })(e); }}
          style={{ cursor: (onSelect || onOpen) && hover !== null ? 'pointer' : 'default' }}>
          <defs>
            <linearGradient id={`lc-${gid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity="0.45" />
              <stop offset="100%" stopColor={color} stopOpacity="0.02" />
            </linearGradient>
            <clipPath id={`lcclip-${gid}`}>
              <rect x={0} y={0} width={pad.left + iw * progress + 1} height={height} />
            </clipPath>
          </defs>
          {ticks.map((t, i) => (
            <g key={i}>
              <line x1={pad.left} x2={W - pad.right} y1={y(t)} y2={y(t)} stroke="currentColor" className="text-ink-200 dark:text-white/10" strokeDasharray="4 4" />
              <text x={pad.left - 6} y={y(t) + 4} textAnchor="end" fontSize="10" className="fill-ink-400 dark:fill-white/40">{fmt(Math.round(t * 10) / 10)}</text>
            </g>
          ))}
          {labels.map((l, i) => xShown.has(i) && (
            <text key={i} x={x(i)} y={height - 8} textAnchor={i === labels.length - 1 ? 'end' : i === 0 && W < 520 ? 'start' : 'middle'} fontSize="10" className="fill-ink-400 dark:fill-white/40">{l}</text>
          ))}
          <g clipPath={`url(#lcclip-${gid})`}>
            <path d={area} fill={`url(#lc-${gid})`} />
            <path d={mainPath} fill="none" stroke={color} strokeWidth={2.2} vectorEffect="non-scaling-stroke" />
            <path d={compPath} fill="none" stroke={compareColor} strokeWidth={2.5} vectorEffect="non-scaling-stroke" />
          </g>
          {reference !== undefined && (
            <line x1={pad.left} x2={W - pad.right} y1={y(reference)} y2={y(reference)} stroke="currentColor" className="text-ink-400 dark:text-white/50" strokeDasharray="6 5" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
          )}
          {activeIndex !== undefined && activeIndex >= 0 && main[activeIndex] && (
            <circle cx={main[activeIndex].x} cy={main[activeIndex].y} r={6} fill={color} stroke="white" strokeWidth={2} vectorEffect="non-scaling-stroke" />
          )}
          {hover !== null && main[hover] && (
            <line x1={main[hover].x} x2={main[hover].x} y1={pad.top} y2={pad.top + ih} stroke="currentColor" className="text-ink-300 dark:text-white/25" vectorEffect="non-scaling-stroke" />
          )}
        </svg>
        {hover !== null && main[hover] && (
          <div
            className="pointer-events-none absolute z-10 rounded-lg border border-ink-200 dark:border-white/10 bg-white/95 dark:bg-slate-900/95 px-3 py-2 text-xs shadow-xl"
            style={{ left: `${(main[hover].x / W) * 100}%`, top: 4, transform: main[hover].x / W < 0.2 ? 'none' : main[hover].x / W > 0.8 ? 'translateX(-100%)' : 'translateX(-50%)' }}
          >
            <p className="mb-1 font-semibold text-ink-900 dark:text-white">{labels[hover]}</p>
            <p className="text-ink-600 dark:text-white/70"><span style={{ color }}>●</span> {valueLabel}: <b>{fmt(values[hover])}</b></p>
            <p className="text-ink-600 dark:text-white/70"><span style={{ color: compareColor }}>●</span> {compareLabel}: <b>{formatValue ? formatValue(compare[hover]) : compare[hover].toFixed(decimals)}</b></p>
          </div>
        )}
      </div>
    </div>
  );
}
