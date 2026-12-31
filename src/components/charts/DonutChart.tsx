import { clickableProps } from '@/lib/clickIntent';
import { shareRows, useExportTable, valueHeader, round } from '@/lib/excelExport';
import { useId, useState } from 'react';
import { arcGradient, lighten } from '@/lib/gradient';
import { useRevealProgress, useAnimatedValue } from '@/lib/anim';
import { formatCurrency, formatNumber } from '@/lib/format';

interface DonutDatum {
  label: string;
  value: number;
  color: string;
  /** End colour of the slice's gradient (default: a lighter `color`). */
  color2?: string;
}

interface DonutChartProps {
  data: DonutDatum[];
  size?: number;
  thickness?: number;
  centerLabel?: string;
  centerValue?: number;
  animateKey?: string;
  /** Two-column scrollable legend + compact ₹ values, for charts with many slices. */
  compactLegend?: boolean;
  /** Single click: filter the dashboard by this item. */
  onSelect?: (index: number) => void;
  /** Double click: open the product page for this item. */
  onOpen?: (index: number) => void;
  /** Label of the item the dashboard is filtered by — the others are dimmed. */
  activeLabel?: string;
}

function formatCompact(v: number): string {
  return formatCurrency(v, true);
}

export function DonutChart({
  data,
  size = 200,
  thickness = 28,
  centerLabel,
  centerValue,
  animateKey,
  compactLegend = false,
  onSelect,
  onOpen,
  activeLabel,
}: DonutChartProps) {
  useExportTable(shareRows(data), { chart: true });
  const dimmed = (label: string) => !!activeLabel && label !== activeLabel;
  const [ref, progress] = useRevealProgress<HTMLDivElement>(600);
  const [rawHover, setHoverIdx] = useState<number | null>(null);
  // Ignore a hover left over from before the data changed (e.g. after a click filtered it).
  const hoverIdx = rawHover !== null && rawHover < data.length ? rawHover : null;
  const revealKey = animateKey ?? '';

  const total = data.reduce((s, d) => s + d.value, 0) || 1;
  // Leave room so the thicker hovered ring isn't clipped at the edge.
  const hoverGrow = 6;
  const radius = (size - thickness - hoverGrow) / 2;
  const circumference = 2 * Math.PI * radius;
  const center = size / 2;

  let cumulativeAngle = -90; // start from top

  const segments = data.map((d) => {
    const fraction = d.value / total;
    const startAngle = cumulativeAngle;
    const endAngle = startAngle + fraction * 360;
    cumulativeAngle = endAngle;
    return { ...d, fraction, startAngle, endAngle };
  });

  // Center shows the hovered slice's value, otherwise the total.
  const centerTarget = hoverIdx !== null ? data[hoverIdx].value : centerValue ?? total;
  const animatedCenter = useAnimatedValue(centerTarget, 400);

  const gid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const end = (d: DonutDatum) => d.color2 ?? lighten(d.color);
  return (
    <div ref={ref} className="flex flex-col items-center gap-4">
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ overflow: 'visible' }}>
          <defs>
            {segments.map((seg, i) => {
              const g = arcGradient(center, radius, (seg.startAngle + 90) / 360, seg.fraction);
              return (
                <linearGradient key={i} id={`${gid}-${i}`} gradientUnits="userSpaceOnUse" x1={g.x1} y1={g.y1} x2={g.x2} y2={g.y2}>
                  <stop offset="0%" stopColor={seg.color} />
                  <stop offset="100%" stopColor={end(seg)} />
                </linearGradient>
              );
            })}
          </defs>
          {/* Background ring */}
          <circle
            cx={center} cy={center} r={radius}
            fill="none"
            stroke="currentColor"
            className="text-ink-200 dark:text-white/15"
            strokeWidth={thickness}
            opacity={0.3}
          />
          {segments.map((seg, i) => {
            const dashLen = seg.fraction * circumference * progress;
            const segOffset = -((seg.startAngle + 90) / 360) * circumference;
            return (
              <g key={`${revealKey}-${i}`}>
                <circle
                  cx={center} cy={center} r={radius}
                  fill="none"
                  stroke={`url(#${gid}-${i})`}
                  strokeWidth={hoverIdx === i ? thickness + hoverGrow : thickness}
                  strokeDasharray={`${dashLen} ${circumference}`}
                  strokeDashoffset={segOffset}
                  strokeLinecap="butt"
                  style={{
                    transition: 'stroke-width 0.2s, stroke-dasharray 0.8s ease-out, opacity 0.2s',
                    filter: hoverIdx === i ? `drop-shadow(0 0 8px ${seg.color})` : 'none',
                    cursor: 'pointer',
                    opacity: dimmed(seg.label) ? 0.25 : 1,
                    outline: 'none',
                  }}
                  onMouseEnter={() => setHoverIdx(i)}
                  onMouseLeave={() => setHoverIdx(null)}
                  {...clickableProps(i, { onSelect, onOpen }, seg.label)}
                />
              </g>
            );
          })}
        </svg>
        {/* Center text */}
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <span className="text-[10px] uppercase tracking-wider text-ink-400 dark:text-white/40 font-medium">
            {hoverIdx !== null ? data[hoverIdx].label : centerLabel ?? 'Total'}
          </span>
          <span className={`font-bold text-ink-900 dark:text-white leading-tight ${size < 190 ? 'text-lg' : 'text-2xl'}`}>
            {compactLegend ? formatCompact(animatedCenter) : formatNumber(animatedCenter)}
          </span>
          {hoverIdx !== null ? (
            <span className="text-xs font-medium mt-1" style={{ color: data[hoverIdx].color }}>
              {((data[hoverIdx].value / total) * 100).toFixed(1)}%
            </span>
          ) : (
            centerLabel && (
              <span className="text-xs font-medium mt-1 text-ink-400 dark:text-white/40">total</span>
            )
          )}
        </div>
      </div>

      {/* Legend */}
      <div
        className={
          compactLegend
            ? 'mx-auto grid w-full max-w-[340px] grid-cols-2 gap-x-6 gap-y-1 max-h-[150px] overflow-y-auto scrollbar-thin pr-1'
            : 'flex flex-wrap justify-center gap-x-5 gap-y-2'
        }
      >
        {data.map((d, i) => (
          <div
            key={`${revealKey}-legend-${i}`}
            className="flex items-center gap-1.5 cursor-pointer transition-opacity rounded"
            style={{ opacity: (hoverIdx !== null && hoverIdx !== i) || dimmed(d.label) ? 0.4 : 1 }}
            onMouseEnter={() => setHoverIdx(i)}
            onMouseLeave={() => setHoverIdx(null)}
            {...clickableProps(i, { onSelect, onOpen }, d.label)}
          >
            <span
              className={compactLegend ? 'w-2.5 h-2.5 rounded-full shrink-0' : 'w-3 h-3 rounded-full shrink-0'}
              style={{ background: `linear-gradient(135deg, ${d.color}, ${end(d)})` }}
            />
            <span
              className={
                compactLegend
                  ? 'text-[11px] font-medium text-ink-600 dark:text-white/70 truncate'
                  : 'text-xs font-medium text-ink-600 dark:text-white/70'
              }
            >
              {d.label}
            </span>
            <span
              className={
                compactLegend
                  ? 'text-[11px] font-bold text-ink-900 dark:text-white ml-auto'
                  : 'text-xs font-bold text-ink-900 dark:text-white ml-1'
              }
            >
              {((d.value / total) * 100).toFixed(1)}%
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
