import { useRef } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { VendorStat } from '@/lib/analytics';
import { clickableProps } from '@/lib/clickIntent';
import { formatCurrency } from '@/lib/format';
import { round, useExportTable } from '@/lib/excelExport';

const COLORS: [string, string][] = [
  ['#8b5cf6', '#06b6d4'], ['#3b82f6', '#6366f1'], ['#10b981', '#14b8a6'], ['#f59e0b', '#f97316'],
  ['#ec4899', '#8b5cf6'], ['#14b8a6', '#06b6d4'], ['#f43f5e', '#ec4899'], ['#6366f1', '#8b5cf6'],
];

interface VendorTilesProps {
  stats: VendorStat[];
  /** Vendor the page is filtered by (others are dimmed). */
  activeVendor?: string;
  onSelect?: (index: number) => void;
  onOpen?: (index: number) => void;
}

/** One tile per vendor — orders received, revenue, units, products — in a row that slides sideways. */
export function VendorTiles({ stats, activeVendor, onSelect, onOpen }: VendorTilesProps) {
  const row = useRef<HTMLDivElement>(null);
  const total = stats.reduce((s, v) => s + v.revenue, 0) || 1;
  useExportTable(stats.map((v) => ({ Vendor: v.name, Orders: v.orders, 'Revenue (₹)': round(v.revenue), 'Share %': round((v.revenue / total) * 100, 1), Units: v.units, Products: v.products })), { chart: true, fallbackTitle: 'Vendors', ref: row });
  const slide = (dir: 1 | -1) => row.current?.scrollBy({ left: dir * 260, behavior: 'smooth' });

  if (stats.length === 0) {
    return (
      <div className="flex h-[160px] items-center justify-center text-sm text-ink-500 dark:text-white/50 text-center px-6">
        No vendor matches — or no vendor data for this period (Vendor column of Product_Detail.xlsx).
      </div>
    );
  }

  return (
    <div className="relative">
      {stats.length > 2 && (
        <>
          <button
            onClick={() => slide(-1)}
            className="absolute left-0 top-1/2 -translate-y-1/2 z-10 h-8 w-8 rounded-full border border-ink-200 dark:border-white/15 bg-white dark:bg-slate-800 shadow-lg flex items-center justify-center text-ink-600 dark:text-white/70 hover:text-brand-500"
            aria-label="Previous vendors"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            onClick={() => slide(1)}
            className="absolute right-0 top-1/2 -translate-y-1/2 z-10 h-8 w-8 rounded-full border border-ink-200 dark:border-white/15 bg-white dark:bg-slate-800 shadow-lg flex items-center justify-center text-ink-600 dark:text-white/70 hover:text-brand-500"
            aria-label="More vendors"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </>
      )}
      <div ref={row} className={`flex gap-3 overflow-x-auto scrollbar-thin snap-x snap-mandatory scroll-px-10 pb-2 ${stats.length > 2 ? 'px-10' : 'px-1'}`}>
        {stats.map((v, i) => {
          const [from, to] = COLORS[i % COLORS.length];
          const share = (v.revenue / total) * 100;
          const dimmed = !!activeVendor && activeVendor !== v.name;
          return (
            <div
              key={v.name}
              className={`group relative snap-start shrink-0 w-[230px] overflow-hidden rounded-2xl glass-card p-4 transition-all duration-300 ${
                onSelect || onOpen ? 'cursor-pointer hover:-translate-y-1 hover:shadow-glow' : ''
              } ${activeVendor === v.name ? 'ring-2 ring-brand-400' : ''}`}
              style={{ opacity: dimmed ? 0.35 : 1 }}
              {...clickableProps(i, { onSelect, onOpen }, v.name)}
            >
              <div className="text-sm font-semibold text-ink-900 dark:text-white truncate" title={v.name}>{v.name}</div>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <div>
                  <div className="min-h-[28px] text-[10px] leading-tight uppercase tracking-wider text-ink-500 dark:text-white/50">Orders received</div>
                  <div className="text-xl font-bold text-ink-900 dark:text-white tabular-nums">{v.orders.toLocaleString('en-IN')}</div>
                </div>
                <div>
                  <div className="min-h-[28px] text-[10px] leading-tight uppercase tracking-wider text-ink-500 dark:text-white/50">Revenue</div>
                  <div className="text-xl font-bold text-ink-900 dark:text-white tabular-nums">{formatCurrency(v.revenue, true)}</div>
                </div>
              </div>
              <div className="mt-2 text-[11px] text-ink-500 dark:text-white/50">
                {v.units.toLocaleString('en-IN')} units · {v.products} products · {share.toFixed(1)}% of revenue
              </div>
              <div className="mt-2 h-1.5 rounded-full bg-ink-100 dark:bg-white/10 overflow-hidden">
                <div className="h-full rounded-full" style={{ width: `${share}%`, background: `linear-gradient(90deg, ${from}, ${to})` }} />
              </div>
              <div
                className="absolute bottom-0 left-0 right-0 h-1 opacity-60 group-hover:opacity-100 transition-opacity"
                style={{ background: `linear-gradient(90deg, ${from}, ${to})` }}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
