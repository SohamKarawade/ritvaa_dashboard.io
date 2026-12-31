import { clickableProps } from '@/lib/clickIntent';
import { shareRows, useExportTable, valueHeader, round } from '@/lib/excelExport';
import { useState } from 'react';
import { useRevealProgress } from '@/lib/anim';
import { formatCurrency, formatNumber, shareText, shareTotal } from '@/lib/format';

interface HBarDatum {
  label: string;
  value: number;
  color?: string;
}

interface HBarChartProps {
  data: HBarDatum[];
  height?: number;
  valueFormat?: 'currency' | 'number';
  gradientFrom?: string;
  gradientTo?: string;
  animateKey?: string;
  /** Taller bars that stretch to fill the card (used by "By Collection"). */
  fillHeight?: boolean;
  /** Single click: filter the dashboard by this item. */
  onSelect?: (index: number) => void;
  /** Double click: open the product page for this item. */
  onOpen?: (index: number) => void;
  /** Label of the item the dashboard is filtered by — the others are dimmed. */
  activeLabel?: string;
  /** Custom value text (e.g. "4.5 days"); overrides valueFormat. */
  valueFormatter?: (v: number, index: number) => string;
  /**
   * Show each bar's % of the total next to its value. `true` = % of the bars
   * shown; a number = % of that total (use it when only the top few are shown).
   */
  share?: number | boolean;
  /** Value of a full-width bar (default: the biggest bar shown). */
  max?: number;
  /** Used inside BarChart (which registers the data itself). */
  noExport?: boolean;
  /** Sheet name in the Excel export when the card holds more than one chart. */
  exportTitle?: string;
}

export function HBarChart({
  data,
  height,
  valueFormat = 'currency',
  gradientFrom = '#8b5cf6',
  gradientTo = '#06b6d4',
  animateKey,
  fillHeight = false,
  onSelect,
  onOpen,
  activeLabel,
  valueFormatter,
  share,
  max: maxProp,
  noExport = false,
  exportTitle,
}: HBarChartProps) {
  useExportTable(noExport ? null : shareRows(data, valueHeader(valueFormat)), { chart: true, title: exportTitle });
  const total = shareTotal(share, data.map((d) => d.value));
  const clickable = !!(onSelect || onOpen);
  const [ref, progress] = useRevealProgress<HTMLDivElement>(600);
  const [hover, setHover] = useState<number | null>(null);
  const revealKey = animateKey ?? '';
  const max = maxProp && maxProp > 0 ? maxProp : Math.max(...data.map((d) => d.value), 1);
  // Label column starts at the far left and is only as wide as the longest
  // label (between 6 and 20 characters), so every chart lines up on the left.
  const labelWidth = `${Math.min(Math.max(...data.map((d) => d.label.length), 6), 20) + 1}ch`;
  const h = height ?? (fillHeight ? Math.max(data.length * 52 + 8, 320) : data.length * 36 + 8);
  const barH = fillHeight ? 'h-10' : 'h-7';

  return (
    <div ref={ref} style={{ height: h }} className="w-full flex flex-col gap-2 justify-between">
      {data.map((d, i) => {
        const targetW = (d.value / max) * 100;
        const animatedW = targetW * progress;
        const isHover = hover === i;
        return (
          <div
            key={`${revealKey}-${i}`}
            className={`group flex items-center gap-3 flex-1 transition-opacity duration-200 ${clickable ? 'cursor-pointer' : ''}`}
            style={{ opacity: activeLabel && d.label !== activeLabel ? 0.3 : 1 }}
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
            {...clickableProps(i, { onSelect, onOpen }, d.label)}
          >
            <span
              style={{ width: labelWidth }}
              className={`shrink-0 text-xs font-medium truncate text-left transition-colors ${
                clickable && isHover
                  ? 'text-ink-900 dark:text-white underline underline-offset-2'
                  : 'text-ink-600 dark:text-white/70'
              }`}
              title={d.label}
            >
              {d.label}
            </span>
            <div className={`flex-1 relative ${fillHeight ? 'h-full' : barH} rounded-lg bg-ink-100 dark:bg-white/5 overflow-hidden`}>
              <div
                className="absolute inset-y-0 left-0 rounded-lg transition-all duration-300"
                style={{
                  width: `${animatedW}%`,
                  background: d.color
                    ? d.color
                    : `linear-gradient(90deg, ${gradientFrom}, ${gradientTo})`,
                  boxShadow: isHover ? `0 0 16px -4px ${gradientFrom}` : 'none',
                  transform: isHover ? 'translateY(-1px)' : 'none',
                }}
              />
              <span className="absolute inset-y-0 right-2 flex items-center text-xs font-bold text-ink-700 dark:text-white">
                {valueFormatter ? valueFormatter(d.value, i) : valueFormat === 'currency' ? formatCurrency(d.value, true) : formatNumber(d.value)}
                {total > 0 && <span className="ml-1.5 font-semibold text-ink-500 dark:text-white/60">· {shareText(d.value, total)}</span>}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
