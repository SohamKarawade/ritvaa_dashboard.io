import { useMemo, useRef, useState } from 'react';
import { HeartPulse, PackageX, AlertTriangle, TrendingDown, CheckCircle2 } from 'lucide-react';
import { ChartCard } from '@/components/ChartCard';
import { formatCurrency, formatNumber } from '@/lib/format';
import { LOW_DAYS, RESTOCK_DAYS, SOURCE_LABEL, STATUS_COLOR, STATUS_LABEL, stockUp, useStockSource, type StockItem, type StockStatus } from '@/lib/stock';
import { applyStockFilter, noStockFilter, StockFilters, StockHeader, StockPies, stockFilterKey, StockTable, useStockGallery, useStockPage, type StockFilter, useStockFilter } from '@/components/StockBits';
import { clickableProps } from '@/lib/clickIntent';
import { round, useExportTable } from '@/lib/excelExport';

/**
 * Stock → Restock Status: every product as Needs restock / Running low /
 * Healthy (and Out of stock), with how long its stock lasts.
 */

const TABS: { key: StockStatus; icon: typeof PackageX; note: string }[] = [
  { key: 'restock', icon: AlertTriangle, note: `Has sold and 1 piece left, or runs out within ${RESTOCK_DAYS} days` },
  { key: 'low', icon: TrendingDown, note: `Has sold and 2–3 pieces left, or runs out within ${LOW_DAYS} days` },
  { key: 'healthy', icon: CheckCircle2, note: `Enough for more than ${LOW_DAYS} days (or not selling yet)` },
  { key: 'out', icon: PackageX, note: '0 available, or dropped out of the latest stock file' },
];

const SORTS: Record<StockStatus, (a: StockItem, b: StockItem) => number> = {
  untracked: (a, b) => b.sold90 - a.sold90,
  restock: (a, b) => b.speed - a.speed || a.available - b.available,
  low: (a, b) => (a.daysLeft ?? 1e9) - (b.daysLeft ?? 1e9) || b.speed - a.speed,
  healthy: (a, b) => b.sold90 - a.sold90 || b.available - a.available,
  out: (a, b) => b.sold90 - a.sold90 || b.soldAll - a.soldAll,
};

export function StockHealth() {
  const { data, state, reload } = useStockPage();
  const [src, setSrc] = useStockSource();
  const [f, setF] = useStockFilter();   // shared by every Stock page
  const [tab, setTab] = useState<StockStatus>('restock');
  const [soldOnly, setSoldOnly] = useState(true);
  const gallery = useStockGallery(data, src);
  const view = data?.views[src];
  const items = useMemo(() => (data && view ? applyStockFilter(view.items, f, data) : []), [data, view, f]);
  // "Out of stock" would list every SKU that ever left the stock file; by default
  // only the ones that have sold (worth buying again).
  const inTab = (s: StockStatus) => items.filter((i) => i.status === s && (s !== 'out' || !soldOnly || i.soldAll > 0));
  const rows = useMemo(() => inTab(tab).sort(SORTS[tab]), [items, tab, soldOnly]); // eslint-disable-line react-hooks/exhaustive-deps
  const up60 = (i: StockItem) => stockUp(i, 60);

  // Excel export: the four status counts
  const tabsRef = useRef<HTMLDivElement>(null);
  useExportTable(TABS.map((t) => {
    const l = inTab(t.key);
    return { Status: STATUS_LABEL[t.key], Products: l.length, 'Pieces left': l.reduce((s, i) => s + i.available, 0), 'Stock value (₹)': round(l.reduce((s, i) => s + i.value, 0)), 'Order for 60 days': l.reduce((s, i) => s + up60(i), 0), Rule: t.note };
  }), { title: `Products by status · ${SOURCE_LABEL[src]}`, ref: tabsRef });

  if (state || !data || !view) return <>{state}</>;
  if (gallery.node) return gallery.node;
  const cur = TABS.find((t) => t.key === tab)!;
  const pieces = rows.reduce((s, i) => s + i.available, 0);
  const value = rows.reduce((s, i) => s + i.value, 0);
  const toOrder = rows.reduce((s, i) => s + up60(i), 0);
  const key = stockFilterKey(f) + tab + src + soldOnly;

  return (
    <div className="space-y-4 px-3 py-4 sm:space-y-6 sm:px-6 sm:py-6">
      <StockHeader title="Restock Status" icon={HeartPulse} note="Which products need restock, are about to run out, or are healthy" data={data} onReload={reload} />
      <StockFilters items={view.items} f={f} onChange={setF} source={{ data, value: src, onChange: setSrc }}
        extra={tab === 'out' ? (
          <label className="mt-2 flex items-center gap-2 text-xs font-medium text-ink-600 dark:text-white/70">
            <input type="checkbox" checked={soldOnly} onChange={(e) => setSoldOnly(e.target.checked)} className="accent-brand-500" />
            Only SKUs that have sold
          </label>
        ) : undefined} />

      <div key={src} className="space-y-4 sm:space-y-6 animate-fade-in-up">
        <div ref={tabsRef} className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          {TABS.map((t, k) => {
            const list = inTab(t.key);
            const on = t.key === tab;
            const c = STATUS_COLOR[t.key];
            return (
              <button key={t.key} {...clickableProps(0, { onSelect: () => setTab(t.key), onOpen: () => gallery.open(STATUS_LABEL[t.key], list) }, STATUS_LABEL[t.key])}
                className={`relative overflow-hidden rounded-2xl border p-4 text-left transition-all duration-300 animate-fade-in-up ${on ? 'border-transparent text-white shadow-lg' : 'glass-card border-ink-200 hover:-translate-y-0.5 dark:border-white/10'}`}
                style={{ animationDelay: `${k * 0.04}s`, ...(on ? { background: `linear-gradient(135deg, ${c}, ${c}cc)`, boxShadow: `0 12px 28px -14px ${c}` } : {}) }}>
                <div className="flex items-center gap-2">
                  <t.icon className="h-4 w-4" style={{ color: on ? '#fff' : c }} />
                  <span className={`text-sm font-semibold ${on ? 'text-white' : 'text-ink-800 dark:text-white/85'}`}>{STATUS_LABEL[t.key]}</span>
                </div>
                <p className={`mt-1.5 text-3xl font-black tabular-nums ${on ? 'text-white' : 'text-ink-900 dark:text-white'}`}>{formatNumber(list.length)}</p>
                <p className={`mt-0.5 text-[11px] leading-snug ${on ? 'text-white/85' : 'text-ink-500 dark:text-white/50'}`}>{t.note}</p>
                {!on && <span className="absolute bottom-0 left-0 h-1 w-full" style={{ background: c }} />}
              </button>
            );
          })}
        </div>

        <StockPies items={rows} measure={() => 1} label="Products" f={f} onFilter={setF} onOpen={gallery.open} animKey={key}
          note={`${STATUS_LABEL[tab]} products · click a slice to filter, double-click for its products`} />

        <ChartCard
          title={`${STATUS_LABEL[tab]} · ${formatNumber(rows.length)} products`}
          subtitle={`${cur.note} · ${formatNumber(pieces)} pieces left (${formatCurrency(value, true)})${toOrder ? ` · order ${formatNumber(toOrder)} pieces for 60 days of sales` : ''} · click a row for the SKU`}
          icon={<cur.icon className="h-4 w-4" style={{ color: STATUS_COLOR[tab] }} />}
          delay={0.2}
        >
          <StockTable key={tab} rows={rows} stockUpOf={up60}
            cols={tab === 'healthy' ? ['location', 'available', 'sold30', 'sold90', 'days', 'lastSale', 'value'] : ['location', 'available', 'sold30', 'sold90', 'speed', 'days', 'lastSale', 'stockUp']}
            empty={`No products ${STATUS_LABEL[tab].toLowerCase()} for these filters.`} />
        </ChartCard>
      </div>
    </div>
  );
}
