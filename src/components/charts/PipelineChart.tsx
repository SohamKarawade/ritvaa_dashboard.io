import { clickableProps } from '@/lib/clickIntent';
import { shareRows, useExportTable, valueHeader, round } from '@/lib/excelExport';
import { useRevealProgress } from '@/lib/anim';
import type { OrderStatus } from '@/lib/types';
import { formatNumber } from '@/lib/format';

interface PipelineData {
  status: OrderStatus | string;
  count: number;
}
export interface PipelineStage { label: string; color: string; color2: string }

interface PipelineChartProps {
  data: PipelineData[];
  animateKey?: string;
  /** Single click: filter by this status. Double click: products in these orders. */
  onSelect?: (index: number) => void;
  onOpen?: (index: number) => void;
  /** Status the dashboard is filtered by — the other stages are dimmed. */
  activeStatus?: string;
  /** Stage names / colours for statuses that aren't online order statuses (store bill types). */
  stages?: Record<string, PipelineStage>;
}

const statusConfig: Record<string, PipelineStage> = {
  placed: { label: 'Placed', color: '#6366f1', color2: '#818cf8' },
  pending: { label: 'Pending', color: '#64748b', color2: '#94a3b8' },
  confirmed: { label: 'Confirmed', color: '#0ea5e9', color2: '#38bdf8' },
  in_transit: { label: 'In Transit', color: '#06b6d4', color2: '#22d3ee' },
  delivered: { label: 'Delivered', color: '#10b981', color2: '#34d399' },
  rto: { label: 'RTO', color: '#f59e0b', color2: '#fbbf24' },
  cancelled: { label: 'Cancelled', color: '#ef4444', color2: '#f87171' },
  returned: { label: 'Returned', color: '#f97316', color2: '#fb923c' },
};

export function PipelineChart({ data, animateKey, onSelect, onOpen, activeStatus, stages }: PipelineChartProps) {
  const cfgOf = (s: string) => stages?.[s] ?? statusConfig[s] ?? { label: s, color: '#64748b', color2: '#94a3b8' };
  useExportTable(shareRows(data.map((d) => ({ label: cfgOf(d.status).label, value: d.count })), 'Orders'), { chart: true });
  const dimmed = (status: string) => !!activeStatus && status !== activeStatus;
  const [ref, progress] = useRevealProgress<HTMLDivElement>(600);
  const revealKey = animateKey ?? '';
  const total = data.reduce((s, d) => s + d.count, 0) || 1;

  return (
    <div ref={ref} className="w-full">
      {/* Flow bar */}
      <div className="flex h-6 rounded-full overflow-hidden gap-0.5 mb-5">
        {data.map((d, i) => {
          const cfg = cfgOf(d.status);
          const w = (d.count / total) * 100 * progress;
          return (
            <div
              key={`${revealKey}-${i}`}
              className={`h-full rounded-full transition-all duration-500 ${onSelect || onOpen ? 'cursor-pointer' : ''}`}
              style={{
                width: `${w}%`,
                background: `linear-gradient(90deg, ${cfg.color}, ${cfg.color2})`,
                opacity: dimmed(d.status) ? 0.25 : 1,
              }}
              {...clickableProps(i, { onSelect, onOpen }, `${cfg.label}: ${d.count}`)}
            />
          );
        })}
      </div>

      {/* Stage cards */}
      <div className={`grid gap-3 ${data.length <= 3 ? 'grid-cols-1 sm:grid-cols-3' : data.length === 4 ? 'grid-cols-2 lg:grid-cols-4' : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6'}`}>
        {data.map((d, i) => {
          const cfg = cfgOf(d.status);
          return (
            <div
              key={`${revealKey}-card-${i}`}
              className={`group relative rounded-xl p-4 border transition-all duration-300 hover:scale-105 ${onSelect || onOpen ? 'cursor-pointer' : 'cursor-default'}`}
              style={{
                borderColor: activeStatus === d.status ? cfg.color : `${cfg.color}40`,
                background: `linear-gradient(135deg, ${cfg.color}12, transparent)`,
                opacity: dimmed(d.status) ? 0.35 : 1,
                boxShadow: activeStatus === d.status ? `0 0 18px -4px ${cfg.color}` : 'none',
              }}
              {...clickableProps(i, { onSelect, onOpen }, cfg.label)}
            >
              <div
                className="absolute top-0 left-0 right-0 h-1.5 rounded-t-xl"
                style={{ background: `linear-gradient(90deg, ${cfg.color}, ${cfg.color2})` }}
              />
              <p className="text-xs uppercase tracking-wider font-semibold text-ink-500 dark:text-white/50 mt-1.5">
                {cfg.label}
              </p>
              <p className="text-3xl font-bold text-ink-900 dark:text-white mt-1">
                {formatNumber(d.count * progress)}
              </p>
              <p className="text-xs text-ink-400 dark:text-white/40 mt-0.5">
                {((d.count / total) * 100).toFixed(1)}%
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
}
