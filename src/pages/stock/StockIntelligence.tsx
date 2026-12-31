import { useMemo, useState } from 'react';
import { Brain, Flame, Hourglass, IndianRupee, PackagePlus, Rocket, ShoppingCart, TimerReset } from 'lucide-react';
import { KPICard } from '@/components/KPICard';
import { ChartCard } from '@/components/ChartCard';
import { BarChart } from '@/components/charts/BarChart';
import { formatNumber } from '@/lib/format';
import { stockUp, useStockSource, type StockItem } from '@/lib/stock';
import { applyStockFilter, kpiClick, LASTS, lastsOf, noStockFilter, StockFilters, StockHeader, StockPies, stockFilterKey, StockTable, toggle, useStockGallery, useStockPage, type StockFilter, useStockFilter } from '@/components/StockBits';

/**
 * Stock → Stock Intelligence
 *  1. Fast sellers about to run out, with how many pieces to stock up
 *  2. Rising demand: selling faster in the last 30 days than over 90 days
 *  3. How long the stock of every selling SKU lasts
 *  4. Selling, but never in a stock file
 */

const TARGETS = [30, 45, 60, 90];

export function StockIntelligence() {
  const { data, state, reload } = useStockPage();
  const [src, setSrc] = useStockSource();
  const [f, setF] = useStockFilter();   // shared by every Stock page
  const [days, setDays] = useState(60);
  const gallery = useStockGallery(data, src);
  const view = data?.views[src];
  const items = useMemo(() => (data && view ? applyStockFilter(view.items, f, data) : []), [data, view, f]);

  // Fast sellers that are out, need restock or are running low — most urgent first
  const urgent = useMemo(
    () => items.filter((i) => i.fast && (i.status === 'out' || i.status === 'restock' || i.status === 'low'))
      .sort((a, b) => (a.available <= 0 ? -1 : 0) - (b.available <= 0 ? -1 : 0) || (a.daysLeft ?? 0) - (b.daysLeft ?? 0) || b.speed - a.speed),
    [items],
  );
  // Selling faster lately: 30-day pace at least 1.5× the 90-day pace, 2+ sold in 30 days
  const rising = useMemo(
    () => items.filter((i) => i.tracked && i.sold30 >= 2 && i.sold30 / 30 >= 1.5 * (i.sold90 / 90))
      .sort((a, b) => b.sold30 - a.sold30 || (a.daysLeft ?? 1e9) - (b.daysLeft ?? 1e9)),
    [items],
  );
  // Selling in the last 90 days but never in this place's stock file
  const untracked = useMemo(() => items.filter((i) => i.status === 'untracked' && i.sold90 > 0).sort((a, b) => b.sold90 - a.sold90), [items]);

  if (state || !data || !view) return <>{state}</>;
  if (gallery.node) return gallery.node;
  const up = (i: StockItem) => stockUp(i, days);
  const pieces = urgent.reduce((s, i) => s + up(i), 0);
  const cost = urgent.reduce((s, i) => s + up(i) * i.mrp, 0);
  const weekly = urgent.filter((i) => i.available <= 0).reduce((s, i) => s + i.speed * 7, 0);
  const key = stockFilterKey(f) + days + src;
  const kpi = (label: string, list: StockItem[]) => kpiClick(label, list, f, setF, gallery.open);
  const toBuy = urgent.filter((i) => up(i) > 0);

  // How long the stock of every selling SKU lasts at its current speed
  const selling = items.filter((i) => i.sold90 > 0 && i.tracked);
  const lastsData = LASTS.map(([label]) => ({ label, value: selling.filter((i) => lastsOf(i) === label).length }));

  const picker = (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-ink-600 dark:text-white/70">
      <TimerReset className="h-4 w-4 text-brand-500" /> Stock up for
      <div className="flex items-center gap-1 rounded-xl bg-ink-100/70 p-1 dark:bg-white/5">
        {TARGETS.map((d) => (
          <button key={d} onClick={() => setDays(d)}
            className={`rounded-lg px-3 py-1.5 font-medium transition-all duration-300 ${days === d ? 'bg-gradient-to-r from-brand-500 to-accent-500 text-white shadow-glow' : 'text-ink-500 hover:text-ink-900 dark:text-white/60 dark:hover:text-white'}`}>
            {d} days
          </button>
        ))}
      </div>
      of sales
    </div>
  );

  return (
    <div className="space-y-4 px-3 py-4 sm:space-y-6 sm:px-6 sm:py-6">
      <StockHeader title="Stock Intelligence" icon={Brain}
        note={`Products that sell a lot but are about to run out — and how many to stock up (fast seller = top 20 %, ${view.fastMin}+ sold in 90 days)`}
        data={data} onReload={reload} />
      <StockFilters items={view.items} f={f} onChange={setF} extra={picker} source={{ data, value: src, onChange: setSrc }} />

      <div key={src} className="space-y-4 sm:space-y-6 animate-fade-in-up">
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <KPICard icon={Flame} label="Fast sellers running out" value={urgent.length} format="number" gradientFrom="#e11d48" gradientTo="#f97316" delay={0.05} animateKey={key} sublabel={`${urgent.filter((i) => i.available <= 0).length} already at 0`} {...kpi('Fast sellers running out', urgent)} />
          <KPICard icon={PackagePlus} label="Pieces to stock up" value={pieces} format="number" gradientFrom="#8b5cf6" gradientTo="#06b6d4" delay={0.1} animateKey={key} sublabel={`for ${days} days of sales`} {...kpi('Pieces to stock up', toBuy)} />
          <KPICard icon={IndianRupee} label="Value at MRP" value={cost} format="currency" compact gradientFrom="#f59e0b" gradientTo="#f97316" delay={0.15} animateKey={key} sublabel="Of the pieces to stock up" {...kpi('Value at MRP · to stock up', toBuy)} />
          <KPICard icon={ShoppingCart} label="Sales at risk / week" value={weekly} format="number" gradientFrom="#64748b" gradientTo="#e11d48" delay={0.2} animateKey={key} sublabel="Units/week of sold-out fast sellers" {...kpi('Sold-out fast sellers', urgent.filter((i) => i.available <= 0))} />
        </div>

        <StockPies items={urgent} measure={up} label="Pieces to stock up" f={f} onFilter={setF} onOpen={gallery.open} animKey={key}
          note={`Fast sellers running out · ${days} days of sales · click to filter, double-click for products`} />

        <ChartCard title="How long the stock lasts" subtitle={`Selling SKUs (sold in the last 90 days) by days of stock left at their current speed · ${formatNumber(selling.length)} SKUs · click a bar to filter, double-click for products`}
          icon={<Hourglass className="h-4 w-4 text-amber-500" />} delay={0.25}>
          <BarChart key={`lasts-${key}`} data={lastsData} valueFormat="number" share height={240} gradientFrom="#f97316" gradientTo="#f59e0b" animateKey={key}
            onSelect={(i) => setF(toggle(f, 'lasts', lastsData[i].label))}
            onOpen={(i) => gallery.open(`Stock lasts · ${lastsData[i].label}`, selling.filter((x) => lastsOf(x) === lastsData[i].label))}
            activeLabel={f.lasts !== 'All' ? f.lasts : undefined} />
        </ChartCard>

        <ChartCard
          title="Sells a lot, about to go out of stock"
          subtitle={`Fast sellers that are out, need restock or are running low · Order now = pieces for ${days} days of sales minus what is available · click a row for the SKU`}
          icon={<Flame className="h-4 w-4 text-rose-500" />} delay={0.3}>
          <StockTable rows={urgent} stockUpOf={up}
            cols={['status', 'location', 'available', 'sold30', 'sold90', 'speed', 'days', 'stockUp']}
            empty="No fast seller is running low — nice." />
        </ChartCard>

        <ChartCard title="Rising demand" subtitle="Selling at least 1.5× faster in the last 30 days than over 90 days — check these before they run out"
          icon={<Rocket className="h-4 w-4 text-violet-500" />} delay={0.35}>
          <StockTable rows={rising} stockUpOf={up}
            cols={['status', 'location', 'available', 'sold30', 'sold90', 'days', 'stockUp']} empty="No product is picking up speed right now." />
        </ChartCard>

        <ChartCard title="Selling, but no stock record"
          subtitle={`Sold in the last 90 days, but never in the ${src === 'all' ? 'Ritvaa HO, Store or Central Factory' : src === 'ho' ? 'Ritvaa HO' : src === 'central' ? 'Central Factory' : 'Store'} stock file — check where they are kept or if they need adding`}
          icon={<ShoppingCart className="h-4 w-4 text-slate-400" />} delay={0.4}>
          <StockTable rows={untracked} cols={['sold30', 'sold90', 'speed', 'lastSale']}
            empty="Every SKU that sells is in the stock file." />
        </ChartCard>
      </div>
    </div>
  );
}
