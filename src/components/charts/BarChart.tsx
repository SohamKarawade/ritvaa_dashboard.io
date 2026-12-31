import { clickableProps } from '@/lib/clickIntent';
import { shareRows, useExportTable, valueHeader, round } from '@/lib/excelExport';
import { useState } from 'react';
import { useRevealProgress, useAnimatedValue, useElementWidth } from '@/lib/anim';
import { HBarChart } from './HBarChart';
import { formatCurrency, formatNumber, shareText, shareTotal } from '@/lib/format';

interface BarDatum {
  label: string;
  value: number;
  color?: string;
}

interface BarChartProps {
  data: BarDatum[];
  /** Pixels, or '100%' to fill the card (use with ChartCard fill). */
  height?: number | string;
  /** Wide bars, bigger value and axis labels, and a base line at the bottom. */
  big?: boolean;
  valueFormat?: 'currency' | 'number';
  gradientFrom?: string;
  gradientTo?: string;
  animateKey?: string;
  /** Single click: filter the dashboard by this item. */
  onSelect?: (index: number) => void;
  /** Double click: open the product page for this item. */
  onOpen?: (index: number) => void;
  /** Label of the item the dashboard is filtered by — the others are dimmed. */
  activeLabel?: string;
  /**
   * Show each bar's % of the total under its value. `true` = % of the bars
   * shown; a number = % of that total.
   */
  share?: number | boolean;
}

export function BarChart({
  data,
  height = 240,
  valueFormat = 'currency',
  gradientFrom = '#8b5cf6',
  gradientTo = '#06b6d4',
  animateKey,
  onSelect,
  onOpen,
  activeLabel,
  big = false,
  share,
}: BarChartProps) {
  useExportTable(shareRows(data, valueHeader(valueFormat)), { chart: true });
  const total = shareTotal(share, data.map((d) => d.value));
  const [ref, progress] = useRevealProgress<HTMLDivElement>(600);
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(...data.map((d) => d.value), 1);

  // Reset reveal when animateKey changes
  const revealKey = animateKey ?? '';

  const fmt = (v: number) => (valueFormat === 'currency' ? formatCurrency(v, true) : formatNumber(v));

  // On a phone, too many bars get too thin to read: show them as a list of
  // horizontal bars instead (same data, same clicks).
  const [boxRef, boxW] = useElementWidth<HTMLDivElement>(typeof window !== 'undefined' ? Math.max(300, window.innerWidth - 80) : 1000);
  const asList = boxW < 760 && data.length * (big ? 64 : 46) > boxW;

  return (
    <div
      ref={(el) => {
        (boxRef as React.MutableRefObject<HTMLDivElement | null>).current = el;
        (ref as React.MutableRefObject<HTMLDivElement | null>).current = el;
      }}
      className="w-full"
      style={{ height: asList ? undefined : height }}
    >
    {asList ? (
      <HBarChart
        data={data}
        noExport
        valueFormat={valueFormat}
        gradientFrom={gradientFrom}
        gradientTo={gradientTo}
        animateKey={animateKey}
        onSelect={onSelect}
        onOpen={onOpen}
        activeLabel={activeLabel}
        share={total > 0 ? total : undefined}
      />
    ) : (
    <div className="relative w-full" style={{ height: '100%', minHeight: big ? 260 : undefined }}>
      {big && <div className="pointer-events-none absolute left-0 right-0 bottom-12 border-t border-ink-200 dark:border-white/15" />}
      <div className={`flex items-end justify-between h-full ${big ? 'gap-4 pt-8 pb-12' : 'gap-2 pt-6 pb-7'}`}>
        {data.map((d, i) => {
          // Tallest bar leaves room above it for its value (and % line).
          const targetH = (d.value / max) * (total > 0 ? 82 : 88);
          const animatedH = targetH * progress;
          const isHover = hover === i;
          return (
            <div
              key={`${revealKey}-${i}`}
              className={`group relative flex flex-1 flex-col items-center justify-end h-full transition-opacity duration-200 ${onSelect || onOpen ? 'cursor-pointer' : ''}`}
              style={{ opacity: activeLabel && d.label !== activeLabel ? 0.3 : 1 }}
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              {...clickableProps(i, { onSelect, onOpen }, d.label)}
            >
              {/* Bar */}
              <div className={`relative w-full ${big ? 'max-w-[110px] rounded-t-xl' : 'max-w-[48px]'} rounded-t-lg overflow-hidden transition-all duration-300`}
                style={{
                  height: `${animatedH}%`,
                  transform: isHover ? 'scaleY(1.03) scaleX(1.08)' : 'scaleY(1)',
                  transformOrigin: 'bottom',
                }}
              >
                <div
                  className="absolute inset-0 rounded-t-lg transition-opacity duration-300"
                  style={{
                    background: `linear-gradient(180deg, ${gradientFrom}, ${gradientTo})`,
                    opacity: isHover ? 1 : 0.85,
                    boxShadow: isHover ? `0 0 20px -4px ${gradientFrom}` : 'none',
                  }}
                />
                <div className="absolute inset-0 rounded-t-lg opacity-30"
                  style={{ background: `linear-gradient(180deg, transparent, ${gradientTo})` }}
                />
              </div>
              {/* Value label, always visible above the bar */}
              <span
                className={`absolute ${big ? 'text-base' : 'text-[11px]'} font-bold leading-tight text-center text-ink-800 dark:text-white/90 whitespace-nowrap transition-opacity duration-300`}
                style={{ bottom: `calc(${animatedH}% + 4px)`, opacity: progress }}
              >
                {fmt(d.value)}
                {total > 0 && (
                  <span className={`block text-center font-semibold text-ink-500 dark:text-white/60 ${big ? 'text-xs' : 'text-[10px]'}`}>{shareText(d.value, total)}</span>
                )}
              </span>
              {/* Label */}
              <span className={big
                ? 'absolute top-full mt-1.5 w-full text-center text-[13px] font-semibold leading-tight text-ink-700 dark:text-white/75 line-clamp-2 break-words'
                : 'absolute bottom-0 -mb-6 text-[10px] font-medium text-ink-500 dark:text-white/50 truncate max-w-full text-center'}>
                {d.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
    )}
    </div>
  );
}

interface AnimatedNumberProps {
  value: number;
  format?: 'currency' | 'number' | 'percent';
  compact?: boolean;
  duration?: number;
}

export function AnimatedNumber({ value, format = 'number', compact = false, duration = 1200 }: AnimatedNumberProps) {
  const display = useAnimatedValue(value, duration);
  if (format === 'currency') return <>{formatCurrency(display, compact)}</>;
  if (format === 'percent') return <>{display.toFixed(1)}%</>;
  return <>{formatNumber(display)}</>;
}
