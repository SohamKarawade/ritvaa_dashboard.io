import type { LucideIcon } from 'lucide-react';
import { useRef } from 'react';
import { useAnimatedValue } from '@/lib/anim';
import { round, useExportKpi } from '@/lib/excelExport';
import { formatCurrency, formatNumber } from '@/lib/format';
import { clickableProps } from '@/lib/clickIntent';

interface KPICardProps {
  icon: LucideIcon;
  label: string;
  value: number;
  format: 'currency' | 'number' | 'percent';
  compact?: boolean;
  suffix?: string;
  gradientFrom: string;
  gradientTo: string;
  sublabel?: string;
  delay?: number;
  animateKey?: string;
  /** Optional (Stock pages): single click filters by this number, double click opens its products. */
  onSelect?: () => void;
  onOpen?: () => void;
  /** Highlighted while the page is filtered by this card. */
  active?: boolean;
  /** Decimals for format "number" (default: whole numbers). */
  decimals?: number;
}

export function KPICard({
  icon: Icon,
  label,
  value,
  format,
  compact = false,
  suffix,
  gradientFrom,
  gradientTo,
  sublabel,
  delay = 0,
  animateKey,
  onSelect,
  onOpen,
  active = false,
  decimals,
}: KPICardProps) {
  const display = useAnimatedValue(value, 700);
  const ref = useRef<HTMLDivElement>(null);
  useExportKpi(ref, label, format === 'percent' ? `${value.toFixed(1)}%` : round(value), sublabel);
  const revealKey = animateKey ?? '';

  const formatted =
    format === 'currency' ? formatCurrency(display, compact) :
    format === 'percent' ? `${display.toFixed(1)}%` :
    decimals ? display.toLocaleString('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) :
    formatNumber(display);

  return (
    <div
      ref={ref}
      key={revealKey}
      className={`group relative overflow-hidden rounded-2xl glass-card p-3.5 sm:p-5 transition-all duration-300 hover:-translate-y-1 hover:shadow-glow animate-fade-in-up ${onSelect || onOpen ? 'cursor-pointer select-none' : ''}`}
      style={{ animationDelay: `${delay}s`, ...(active ? { boxShadow: `0 0 0 2px ${gradientFrom}, 0 12px 28px -14px ${gradientFrom}` } : {}) }}
      {...clickableProps(0, { onSelect: onSelect && (() => onSelect()), onOpen: onOpen && (() => onOpen()) }, label)}
    >
      {/* Gradient glow on hover */}
      <div
        className="absolute -inset-px rounded-2xl opacity-0 group-hover:opacity-100 transition-opacity duration-500 pointer-events-none"
        style={{
          background: `linear-gradient(135deg, ${gradientFrom}20, ${gradientTo}10)`,
        }}
      />
      <div className="relative flex items-start justify-between gap-2">
        <div className="flex-1 min-w-0">
          <p className="text-[10px] sm:text-xs font-medium text-ink-600 dark:text-white/60 uppercase tracking-wider leading-tight">
            {label}
          </p>
          <p className="mt-1.5 sm:mt-2 text-lg sm:text-2xl font-bold text-ink-900 dark:text-white break-words leading-tight">
            {formatted}{suffix}
          </p>
          {sublabel && (
            <p className="mt-1 text-[10.5px] sm:text-xs leading-snug text-ink-500 dark:text-white/50">{sublabel}</p>
          )}
        </div>
        <div
          className="flex h-7 w-7 sm:h-8 sm:w-8 shrink-0 -mt-1 items-center justify-center rounded-lg transition-transform duration-300 group-hover:scale-110"
          style={{
            background: `linear-gradient(135deg, ${gradientFrom}, ${gradientTo})`,
          }}
        >
          <Icon className="h-4 w-4 text-white" strokeWidth={2.5} />
        </div>
      </div>
      {/* Bottom gradient line */}
      <div
        className="absolute bottom-0 left-0 right-0 h-1 opacity-60 group-hover:opacity-100 transition-opacity"
        style={{ background: `linear-gradient(90deg, ${gradientFrom}, ${gradientTo})` }}
      />
    </div>
  );
}
