import { useRef } from 'react';
import type { LucideIcon } from 'lucide-react';
import { toCell, useExportKpi } from '@/lib/excelExport';

interface StatTileProps {
  icon: LucideIcon;
  label: string;
  /** Main value, already formatted (can be a name, e.g. the best courier). */
  value: string;
  sublabel?: string;
  gradientFrom: string;
  gradientTo: string;
  delay?: number;
  /** Colour the value (e.g. green for best, red for worst). */
  tone?: 'good' | 'bad';
}

/** KPI card in the same style as KPICard, for values that are text (partner names) or pre-formatted. */
export function StatTile({ icon: Icon, label, value, sublabel, gradientFrom, gradientTo, delay = 0, tone }: StatTileProps) {
  const valueCls = tone === 'good'
    ? 'text-emerald-600 dark:text-emerald-400'
    : tone === 'bad'
      ? 'text-rose-600 dark:text-rose-400'
      : 'text-ink-900 dark:text-white';
  const ref = useRef<HTMLDivElement>(null);
  useExportKpi(ref, label, toCell(value), sublabel);
  return (
    <div
      ref={ref}
      className="group relative overflow-hidden rounded-2xl glass-card p-3.5 sm:p-5 transition-all duration-300 hover:-translate-y-1 hover:shadow-glow animate-fade-in-up"
      style={{ animationDelay: `${delay}s` }}
    >
      <div
        className="absolute -inset-px rounded-2xl opacity-0 group-hover:opacity-100 transition-opacity duration-500 pointer-events-none"
        style={{ background: `linear-gradient(135deg, ${gradientFrom}20, ${gradientTo}10)` }}
      />
      <div className="relative flex items-start justify-between gap-2">
        <div className="flex-1 min-w-0">
          <p className="text-[10px] sm:text-xs font-medium text-ink-600 dark:text-white/60 uppercase tracking-wider leading-tight">{label}</p>
          <p className={`mt-1.5 sm:mt-2 text-lg sm:text-2xl font-bold leading-tight break-words sm:truncate ${valueCls}`} title={value}>{value}</p>
          {sublabel && <p className="mt-1 text-[10.5px] sm:text-xs leading-snug text-ink-500 dark:text-white/50">{sublabel}</p>}
        </div>
        <div
          className="flex h-7 w-7 sm:h-8 sm:w-8 shrink-0 -mt-1 items-center justify-center rounded-lg transition-transform duration-300 group-hover:scale-110"
          style={{ background: `linear-gradient(135deg, ${gradientFrom}, ${gradientTo})` }}
        >
          <Icon className="h-4 w-4 text-white" strokeWidth={2.5} />
        </div>
      </div>
      <div
        className="absolute bottom-0 left-0 right-0 h-1 opacity-60 group-hover:opacity-100 transition-opacity"
        style={{ background: `linear-gradient(90deg, ${gradientFrom}, ${gradientTo})` }}
      />
    </div>
  );
}
