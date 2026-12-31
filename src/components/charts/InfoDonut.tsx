import { useState } from 'react';
import { shareRows, toCell, useExportTable, valueHeader, round } from '@/lib/excelExport';
import { clickableProps } from '@/lib/clickIntent';
import { useRevealProgress } from '@/lib/anim';

interface InfoDonutDatum {
  label: string;
  /** Size of the slice. */
  value: number;
  color: string;
  /** Figures shown in the middle of the donut when this slice is hovered / selected. */
  info: { label: string; value: string }[];
}

interface InfoDonutProps {
  data: InfoDonutDatum[];
  /** Figures shown in the middle when nothing is hovered (the totals). */
  totalInfo: { label: string; value: string }[];
  totalLabel?: string;
  size?: number;
  thickness?: number;
  animateKey?: string;
  onSelect?: (index: number) => void;
  onOpen?: (index: number) => void;
  activeLabel?: string;
  /** 'side': legend on the right with each slice's % (like Payment Split). */
  legend?: 'below' | 'side';
  /** Word after the % in the middle ("of units"). */
  shareOf?: string;
}

/**
 * Donut whose middle shows a slice's figures (e.g. Qty · Amount · Orders) on
 * hover, and the totals otherwise. The legend only carries the names, so it
 * stays short however many slices there are.
 */
export function InfoDonut({
  data, totalInfo, totalLabel = 'Total', size = 290, thickness = 36, animateKey,
  onSelect, onOpen, activeLabel, legend = 'below', shareOf = 'units',
}: InfoDonutProps) {
  useExportTable(shareRows(data, 'Value', (i) => Object.fromEntries(data[i].info.map((s) => [s.label, toCell(s.value)]))), { chart: true });
  const [ref, progress] = useRevealProgress<HTMLDivElement>(700);
  const [hover, setHover] = useState<number | null>(null);
  const dimmed = (l: string) => !!activeLabel && l !== activeLabel;

  const total = data.reduce((s, d) => s + Math.max(0, d.value), 0) || 1;
  const grow = 8;
  const r = (size - thickness - grow) / 2;
  const c = size / 2;
  const circ = 2 * Math.PI * r;

  let acc = 0;
  const segs = data.map((d) => {
    const frac = Math.max(0, d.value) / total;
    const start = acc;
    acc += frac;
    return { ...d, frac, start };
  });

  // Middle: hovered slice, else the selected one, else totals.
  const activeIdx = activeLabel ? data.findIndex((d) => d.label === activeLabel) : -1;
  const shownIdx = hover ?? (activeIdx >= 0 ? activeIdx : null);
  const shown = shownIdx !== null ? segs[shownIdx] : null;
  const info = shown ? shown.info : totalInfo;

  return (
    <div ref={ref} className="flex w-full flex-col items-center gap-5">
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ overflow: 'visible' }}>
          <circle cx={c} cy={c} r={r} fill="none" stroke="currentColor" className="text-ink-200 dark:text-white/10" strokeWidth={thickness} />
          {segs.map((s, i) => (
            <circle
              key={`${animateKey ?? ''}-${i}`}
              cx={c} cy={c} r={r} fill="none"
              stroke={s.color}
              strokeWidth={hover === i ? thickness + grow : thickness}
              strokeDasharray={`${s.frac * circ * progress} ${circ}`}
              strokeDashoffset={-s.start * circ * progress}
              transform={`rotate(-90 ${c} ${c})`}
              style={{
                transition: 'stroke-width 0.2s, opacity 0.2s',
                opacity: dimmed(s.label) ? 0.25 : 1,
                cursor: onSelect || onOpen ? 'pointer' : 'default',
                filter: hover === i ? `drop-shadow(0 0 8px ${s.color})` : 'none',
                outline: 'none',
              }}
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              {...clickableProps(i, { onSelect, onOpen }, s.label)}
            />
          ))}
        </svg>
        {/* Middle */}
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-12 text-center">
          <p className="max-w-full truncate text-xs font-semibold uppercase tracking-wider" style={{ color: shown ? shown.color : undefined }}>
            <span className={shown ? '' : 'text-ink-500 dark:text-white/50'}>{shown ? shown.label : totalLabel}</span>
          </p>
          {shown && <p className="text-[11px] text-ink-400 dark:text-white/40">{((shown.frac) * 100).toFixed(1)}% of {shareOf}</p>}
          <div className="mt-2 space-y-1">
            {info.map((x) => (
              <div key={x.label} className="flex items-baseline justify-center gap-2">
                <span className="text-[10px] uppercase tracking-wider text-ink-500 dark:text-white/45">{x.label}</span>
                <span className="text-lg font-bold tabular-nums text-ink-900 dark:text-white">{x.value}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Legend: names only (side: name + %) */}
      {legend === 'side' ? (
        <div className="flex flex-wrap justify-center gap-x-6 gap-y-2">
          {segs.map((s, i) => (
            <div
              key={`${animateKey ?? ''}-s-${i}`}
              className="flex cursor-pointer items-center gap-3 rounded-md px-1.5 py-0.5 transition-opacity hover:bg-ink-100/60 dark:hover:bg-white/5"
              style={{ opacity: (hover !== null && hover !== i) || dimmed(s.label) ? 0.4 : 1 }}
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              {...clickableProps(i, { onSelect, onOpen }, s.label)}
            >
              <span className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: s.color }} />
                <span className="text-sm font-medium text-ink-700 dark:text-white/80">{s.label}</span>
              </span>
              <span className="text-sm font-bold tabular-nums text-ink-900 dark:text-white">{(s.frac * 100).toFixed(1)}%</span>
            </div>
          ))}
        </div>
      ) : (
      <div className="flex flex-wrap justify-center gap-x-4 gap-y-2">
        {segs.map((s, i) => (
          <div
            key={`${animateKey ?? ''}-l-${i}`}
            className="flex cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-0.5 transition-opacity hover:bg-ink-100/60 dark:hover:bg-white/5"
            style={{ opacity: (hover !== null && hover !== i) || dimmed(s.label) ? 0.4 : 1 }}
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
            {...clickableProps(i, { onSelect, onOpen }, s.label)}
          >
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />
            <span className="text-xs font-medium text-ink-700 dark:text-white/80">{s.label}</span>
          </div>
        ))}
      </div>
      )}
    </div>
  );
}
