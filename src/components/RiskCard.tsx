import type { LucideIcon } from 'lucide-react';
import { useRef } from 'react';
import { round, useExportKpi } from '@/lib/excelExport';
import { useAnimatedValue } from '@/lib/anim';
import { formatCurrency, formatNumber } from '@/lib/format';

interface RiskCardProps {
  icon: LucideIcon;
  label: string;
  value: number;
  format: 'currency' | 'number';
  gradientFrom: string;
  gradientTo: string;
  delay?: number;
  animateKey?: string;
  /** Optional explanation, shown when hovering the card. */
  hint?: string;
}

export function RiskCard({
  icon: Icon,
  label,
  value,
  format,
  gradientFrom,
  gradientTo,
  delay = 0,
  animateKey,
  hint,
}: RiskCardProps) {
  const display = useAnimatedValue(value, 700);
  const ref = useRef<HTMLDivElement>(null);
  useExportKpi(ref, label, round(value));
  const revealKey = animateKey ?? '';

  const formatted = format === 'currency' ? formatCurrency(display, false) : formatNumber(display);

  return (
    <div
      ref={ref}
      key={revealKey}
      title={hint}
      className="group relative overflow-hidden rounded-2xl glass-card p-3 sm:p-4 transition-all duration-300 hover:-translate-y-1 animate-fade-in-up"
      style={{
        animationDelay: `${delay}s`,
        boxShadow: `0 4px 24px -12px ${gradientFrom}40`,
      }}
    >
      <div
        className="absolute inset-0 opacity-5 group-hover:opacity-10 transition-opacity"
        style={{ background: `linear-gradient(135deg, ${gradientFrom}, ${gradientTo})` }}
      />
      <div className="relative flex items-center gap-2.5 sm:gap-3">
        <div
          className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-lg transition-transform duration-300 group-hover:scale-110"
          style={{ background: `linear-gradient(135deg, ${gradientFrom}, ${gradientTo})` }}
        >
          <Icon className="h-4 w-4 text-white" strokeWidth={2.5} />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-[10px] sm:text-[11px] font-medium text-ink-600 dark:text-white/60 uppercase tracking-wider truncate">
            {label}
          </p>
          <p className="text-[15px] sm:text-lg font-bold leading-tight break-words" style={{ color: gradientFrom }}>
            {formatted}
          </p>
        </div>
      </div>
    </div>
  );
}
