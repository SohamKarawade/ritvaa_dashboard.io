import { useMemo, useState } from 'react';
import { Archive, CalendarClock, Hourglass, IndianRupee, Snail } from 'lucide-react';
import { KPICard } from '@/components/KPICard';
import { ChartCard } from '@/components/ChartCard';
import { BarChart } from '@/components/charts/BarChart';
import { formatCurrency, formatNumber } from '@/lib/format';
import { useStockSource, type StockItem } from '@/lib/stock';
import { clickableProps } from '@/lib/clickIntent';
import { AGES, ageOf, applyStockFilter, kpiClick, noStockFilter, StockFilters, StockHeader, StockPies, stockFilterKey, StockTable, toggle, useStockGallery, useStockPage, type StockFilter, useStockFilter } from '@/components/StockBits';

/**
 * Stock → Slow & Dead Stock: money sitting in pieces that don't sell.
 *   Stopped selling  in stock, sold before, nothing in the last 90 days
 *   Never sold       in stock, no sale yet
 *   Slow movers      sells, but the stock lasts more than 180 days at that speed
 */

type Tab = 'dead' | 'never' | 'slow';
const SLOW_DAYS = 180;

export function DeadStock() {
  const { data, state, reload } = useStockPage();
  const [src, setSrc] = useStockSource();
  const [f, setF] = useStockFilter();   // shared by every Stock page
  const [tab, setTab] = useState<Tab>('dead');
  const gallery = useStockGallery(data, src);
  const view = data?.views[src];
  const items = useMemo(() => (data && view ? applyStockFilter(view.items, f, data).filter((i) => i.available > 0) : []), [data, view, f]);
  const lists = useMemo(() => {
    const byValue = (a: StockItem, b: StockItem) => b.value - a.value || b.available - a.available;
    return {
      dead: items.filter((i) => i.sold90 <= 0 && i.soldAll > 0).sort(byValue),
      never: items.filter((i) => i.soldAll <= 0).sort(byValue),
      slow: items.filter((i) => i.sold90 > 0 && (i.daysLeft ?? 0) > SLOW_DAYS).sort(byValue),
    };
  }, [items]);

  if (state || !data || !view) return <>{state}</>;
  if (gallery.node) return gallery.node;
  const sum = (l: StockItem[], k: 'available' | 'value') => l.reduce((s, i) => s + i[k], 0);
  const stuck = [...lists.dead, ...lists.never];
  const key = stockFilterKey(f) + tab + src;
  const kpi = (label: string, list: StockItem[]) => kpiClick(label, list, f, setF, gallery.open);
  const TABS: { key: Tab; label: string; note: string }[] = [
    { key: 'dead', label: 'Stopped selling', note: 'Sold before, nothing in the last 90 days' },
    { key: 'never', label: 'Never sold', note: 'In stock, no sale yet' },
    { key: 'slow', label: 'Slow movers', note: `Selling, but the stock lasts more than ${SLOW_DAYS} days` },
  ];
  const cur = TABS.find((t) => t.key === tab)!;
  const rows = lists[tab];
  const noMrp = rows.filter((i) => !i.mrp);

  // How long since the last sale (value of the pieces still in stock)
  const ageLabels = [...AGES.map(([l]) => l), 'Never sold'];
  const ageData = ageLabels.map((label) => ({ label, value: items.filter((i) => ageOf(i, data) === label).reduce((s, i) => s + i.value, 0) }));

  return (
    <div className="space-y-4 px-3 py-4 sm:space-y-6 sm:px-6 sm:py-6">
      <StockHeader title="Slow & Dead Stock" icon={Archive} note="Money sitting in pieces that don't sell — candidates for offers, store display or no re-order" data={data} onReload={reload} />
      <StockFilters items={view.items} f={f} onChange={setF} source={{ data, value: src, onChange: setSrc }}
        extra={
          <div className="mt-2 flex flex-wrap items-center gap-1 rounded-xl bg-ink-100/70 p-1 dark:bg-white/5">
            {TABS.map((t) => (
              <button key={t.key} {...clickableProps(0, { onSelect: () => setTab(t.key), onOpen: () => gallery.open(t.label, lists[t.key]) }, t.label)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-all duration-300 ${tab === t.key ? 'bg-gradient-to-r from-brand-500 to-accent-500 text-white shadow-glow' : 'text-ink-500 hover:text-ink-900 dark:text-white/60 dark:hover:text-white'}`}>
                {t.label} · {formatNumber(lists[t.key].length)}
              </button>
            ))}
          </div>
        } />

      <div key={src} className="space-y-4 sm:space-y-6 animate-fade-in-up">
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <KPICard icon={Archive} label="Not sold in 90 days" value={stuck.length} format="number" gradientFrom="#64748b" gradientTo="#475569" delay={0.05} animateKey={key} sublabel={`${formatNumber(lists.never.length)} never sold at all`} {...kpi('Not sold in 90 days', stuck)} />
          <KPICard icon={Hourglass} label="Pieces sitting" value={sum(stuck, 'available')} format="number" gradientFrom="#f59e0b" gradientTo="#f97316" delay={0.1} animateKey={key} sublabel="In those SKUs" {...kpi('Pieces sitting', stuck)} />
          <KPICard icon={IndianRupee} label="Value locked" value={sum(stuck, 'value')} format="currency" compact gradientFrom="#e11d48" gradientTo="#f43f5e" delay={0.15} animateKey={key} sublabel="Available × MRP" {...kpi('Value locked', stuck.filter((i) => i.value > 0))} />
          <KPICard icon={Snail} label="Slow movers" value={lists.slow.length} format="number" gradientFrom="#8b5cf6" gradientTo="#6366f1" delay={0.2} animateKey={key} sublabel={`${formatCurrency(sum(lists.slow, 'value'), true)} · ${SLOW_DAYS}+ days of stock`} {...kpi('Slow movers', lists.slow)} />
        </div>

        <StockPies items={rows} measure={(i) => i.value || 0} label="Value locked" format="currency" f={f} onFilter={setF} onOpen={gallery.open} animKey={key}
          note={`${cur.label} · value at MRP${noMrp.length ? ` (${formatNumber(noMrp.length)} SKUs without MRP not in the pies)` : ''} · click to filter, double-click for products`} />

        <ChartCard title="Time since the last sale" subtitle="Value (MRP) of the pieces in stock, by how long ago the SKU last sold · click a bar to filter, double-click for products" icon={<CalendarClock className="h-4 w-4 text-amber-500" />} delay={0.3}>
          <BarChart key={`age-${key}`} data={ageData} valueFormat="currency" share height={240} gradientFrom="#f59e0b" gradientTo="#e11d48" animateKey={key}
            onSelect={(i) => setF(toggle(f, 'age', ageData[i].label))}
            onOpen={(i) => gallery.open(`Last sale · ${ageData[i].label}`, items.filter((x) => ageOf(x, data) === ageData[i].label))}
            activeLabel={f.age !== 'All' ? f.age : undefined} />
        </ChartCard>

        <ChartCard title={`${cur.label} · ${formatNumber(rows.length)} products`}
          subtitle={`${cur.note} · ${formatNumber(sum(rows, 'available'))} pieces · ${formatCurrency(sum(rows, 'value'), true)} · biggest value first · click a row for the SKU`}
          icon={<Archive className="h-4 w-4 text-slate-400" />} delay={0.35}>
          <StockTable key={tab} rows={rows}
            cols={tab === 'slow' ? ['location', 'available', 'sold90', 'days', 'lastSale', 'mrp', 'value'] : ['location', 'available', 'lastSale', 'mrp', 'value']}
            empty="Nothing here for these filters." />
        </ChartCard>
      </div>
    </div>
  );
}
