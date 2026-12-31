import { useMemo, useState } from 'react';
import { Boxes, CalendarDays, CalendarRange, IndianRupee, Layers, Lock, Package, PackageX, PieChart, Truck, Wallet, Warehouse } from 'lucide-react';
import { KPICard } from '@/components/KPICard';
import { ChartCard } from '@/components/ChartCard';
import { BarChart } from '@/components/charts/BarChart';
import { DonutChart } from '@/components/charts/DonutChart';
import { formatCurrency, formatNumber } from '@/lib/format';
import { priceAt, SOURCE_LABEL, STATUS_COLOR, STATUS_LABEL, useStockSource, type StockItem, type StockStatus } from '@/lib/stock';
import { isOnlineOnly } from '@/lib/access';
import { applyStockFilter, bandOf, kpiClick, MRP_BANDS, noStockFilter, StockCheck, StockFilters, StockHeader, StockPies, stockFilterKey, toggle, useStockGallery, useStockPage, type StockFilter, useStockFilter } from '@/components/StockBits';

/** Stock → Stock Analysis: what is in stock, where the money sits, and how healthy it is. */

type Measure = 'pieces' | 'value';

export function StockAnalysis() {
  const { data, state, reload } = useStockPage();
  const [src, setSrc] = useStockSource();
  const [f, setF] = useStockFilter();   // shared by every Stock page
  const [m, setM] = useState<Measure>('pieces');
  const gallery = useStockGallery(data, src);
  const view = data?.views[src];
  const items = useMemo(() => (data && view ? applyStockFilter(view.items, f, data) : []), [data, view, f]);
  const inStock = useMemo(() => items.filter((i) => i.available > 0), [items]);
  // Ritvaa HO vs Store vs Central Factory split of the same products (filters applied, any view)
  const allItems = useMemo(() => (data ? applyStockFilter(data.views.all.items, f, data) : []), [data, f]);
  const key = stockFilterKey(f) + m + src;

  if (state || !data || !view) return <>{state}</>;
  if (gallery.node) return gallery.node;

  const pieces = inStock.reduce((s, i) => s + i.available, 0);
  const value = inStock.reduce((s, i) => s + i.value, 0);
  const noMrp = inStock.filter((i) => !i.mrp);
  const committed = items.reduce((s, i) => s + i.committed, 0);
  const transit = items.reduce((s, i) => s + i.transit, 0);
  const soldOut = items.filter((i) => i.status === 'out' && i.soldAll > 0);
  const sold30 = items.reduce((s, i) => s + i.sold30, 0);
  const sold60 = items.reduce((s, i) => s + i.sold60, 0);
  const sold90 = items.reduce((s, i) => s + i.sold90, 0);
  // KPI cards: single click = only the SKUs behind the number, double click = their pictures
  const kpi = (label: string, list: StockItem[]) => kpiClick(label, list, f, setF, gallery.open);
  // KPI line under each number: base price and MRP of the pieces that number counts
  // MRP of those pieces at the place they are in / sold from (same rule as Stock value: HO pieces at HO MRP, Store pieces at Store price)
  // Central Factory has no sales of its own
  const useHo = src === 'all' || src === 'ho', useStore = src === 'all' || src === 'store';
  const ho = (i: StockItem) => priceAt(i, 'ho'), st = (i: StockItem) => priceAt(i, 'store');
  const soldMrp = (n: 'd30' | 'd60' | 'd90') => (i: StockItem) => (useHo ? i.online[n] * ho(i) : 0) + (useStore ? i.store[n] * st(i) : 0);
  const worth = (list: StockItem[], qty: (i: StockItem) => number, mrpOf: (i: StockItem) => number) => {
    let base = 0, mrp = 0;
    for (const i of list) { const q = qty(i); if (q > 0) { base += q * (i.baseCost ?? 0); mrp += mrpOf(i); } }
    return { base, mrp };
  };
  const money = (v: number) => formatCurrency(v, true);
  const both = (list: StockItem[], qty: (i: StockItem) => number, mrpOf: (i: StockItem) => number) => { const w = worth(list, qty, mrpOf); return isOnlineOnly() ? `MRP ${money(w.mrp)}` : `Base ${money(w.base)} · MRP ${money(w.mrp)}`; };
  const measure = (i: StockItem) => (m === 'value' ? i.value : i.available);
  const fmt = m === 'value' ? 'currency' : 'number';

  // Stock health: out of stock / no stock record count only SKUs that have sold
  const statuses: StockStatus[] = ['out', 'restock', 'low', 'healthy', 'untracked'];
  const inStatus = (s: StockStatus) => items.filter((i) => i.status === s && ((s !== 'out' && s !== 'untracked') || i.soldAll > 0));
  const statusData = statuses.map((s) => ({ label: STATUS_LABEL[s], value: inStatus(s).length, color: STATUS_COLOR[s], key: s })).filter((x) => x.value > 0);

  const locData = [
    { label: 'Ritvaa HO', value: allItems.reduce((s, i) => s + i.loc.ho.available, 0), worth: allItems.reduce((s, i) => s + i.loc.ho.available * priceAt(i, 'ho'), 0), color: '#8b5cf6', src: 'ho' as const },
    { label: 'Store', value: allItems.reduce((s, i) => s + i.loc.store.available, 0), worth: allItems.reduce((s, i) => s + i.loc.store.available * priceAt(i, 'store'), 0), color: '#14b8a6', src: 'store' as const },
    { label: 'Central Factory', value: allItems.reduce((s, i) => s + i.loc.central.available, 0), worth: allItems.reduce((s, i) => s + i.loc.central.available * priceAt(i, 'central'), 0), color: '#f59e0b', src: 'central' as const },
  ];
  const bandLabels = [...MRP_BANDS.map(([l]) => l), ...(noMrp.length && m === 'pieces' ? ['MRP not known'] : [])];
  const bands = bandLabels.map((label) => ({ label, value: inStock.filter((i) => bandOf(i) === label).reduce((s, i) => s + measure(i), 0) }));

  const toggleBtn = (
    <div className="mt-2 flex items-center gap-1 rounded-xl bg-ink-100/70 p-1 dark:bg-white/5">
      {(['pieces', 'value'] as Measure[]).map((x) => (
        <button key={x} onClick={() => setM(x)}
          className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-all duration-300 ${m === x ? 'bg-gradient-to-r from-brand-500 to-accent-500 text-white shadow-glow' : 'text-ink-500 hover:text-ink-900 dark:text-white/60 dark:hover:text-white'}`}>
          {x === 'pieces' ? 'Charts by pieces' : 'Charts by stock value (MRP)'}
        </button>
      ))}
    </div>
  );

  return (
    <div className="space-y-4 px-3 py-4 sm:space-y-6 sm:px-6 sm:py-6">
      <StockHeader title="Stock Analysis" icon={Boxes} note="What is in stock, where the money sits, and how healthy it is" data={data} onReload={reload} />
      <StockCheck data={data} />
      <StockFilters items={view.items} f={f} onChange={setF} extra={toggleBtn} source={{ data, value: src, onChange: setSrc }} />

      <div key={src} className="space-y-4 sm:space-y-6 animate-fade-in-up">
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-5">
          <KPICard icon={Layers} label="SKUs in stock" value={inStock.length} format="number" gradientFrom="#8b5cf6" gradientTo="#6366f1" delay={0.02} animateKey={key} sublabel={both(inStock, (i) => i.available, (i) => i.value)} {...kpi('SKUs in stock', inStock)} />
          <KPICard icon={Package} label="Pieces available" value={pieces} format="number" gradientFrom="#10b981" gradientTo="#14b8a6" delay={0.05} animateKey={key} sublabel={both(inStock, (i) => i.available, (i) => i.value)} {...kpi('Pieces available', inStock)} />
          <KPICard icon={Lock} label="Committed" value={committed} format="number" gradientFrom="#64748b" gradientTo="#94a3b8" delay={0.08} animateKey={key} sublabel={both(items, (i) => i.committed, (i) => i.committed * ho(i))} {...kpi('Committed', items.filter((i) => i.committed > 0))} />
          <KPICard icon={Truck} label="In transit" value={transit} format="number" gradientFrom="#0ea5e9" gradientTo="#6366f1" delay={0.11} animateKey={key} sublabel={both(items, (i) => i.transit, (i) => i.transit * ho(i))} {...kpi('In transit', items.filter((i) => i.transit > 0))} />
          <KPICard icon={Warehouse} label="Total pieces" value={pieces + committed + transit} format="number" gradientFrom="#8b5cf6" gradientTo="#ec4899" delay={0.14} animateKey={key} sublabel={both(items, (i) => i.total, (i) => i.value + (i.committed + i.transit) * ho(i))} {...kpi('Total pieces', items.filter((i) => i.total > 0))} />
          <KPICard icon={IndianRupee} label="Stock value" value={value} format="currency" compact gradientFrom="#f59e0b" gradientTo="#f97316" delay={0.17} animateKey={key} sublabel={isOnlineOnly() ? 'MRP of pieces in stock' : `Base ${money(worth(inStock, (i) => i.available, (i) => i.value).base)}`} {...kpi('Stock value', inStock.filter((i) => i.value > 0))} />
          <KPICard icon={CalendarDays} label="Sold in 30 days" value={sold30} format="number" gradientFrom="#06b6d4" gradientTo="#3b82f6" delay={0.2} animateKey={key} sublabel={both(items, (i) => i.sold30, soldMrp('d30'))} {...kpi('Sold in 30 days', items.filter((i) => i.sold30 > 0))} />
          <KPICard icon={CalendarRange} label="Sold in 60 days" value={sold60} format="number" gradientFrom="#a855f7" gradientTo="#d946ef" delay={0.23} animateKey={key} sublabel={both(items, (i) => i.sold60, soldMrp('d60'))} {...kpi('Sold in 60 days', items.filter((i) => i.sold60 > 0))} />
          <KPICard icon={Wallet} label="Sold in 90 days" value={sold90} format="number" gradientFrom="#ec4899" gradientTo="#8b5cf6" delay={0.26} animateKey={key} sublabel={both(items, (i) => i.sold90, soldMrp('d90'))} {...kpi('Sold in 90 days', items.filter((i) => i.sold90 > 0))} />
          <KPICard icon={PackageX} label="Sold out" value={soldOut.length} format="number" gradientFrom="#e11d48" gradientTo="#f43f5e" delay={0.29} animateKey={key} sublabel={both(soldOut, () => 1, (i) => i.mrp ?? 0)} {...kpi('Sold out', soldOut)} />
        </div>

        <StockPies items={inStock} measure={measure} label={m === 'value' ? 'Stock value' : 'Pieces'} format={fmt} f={f} onFilter={setF}
          onOpen={gallery.open} animKey={key} />

        <div className="grid gap-4 sm:gap-6 lg:grid-cols-2">
          <ChartCard title="Stock health" subtitle="SKUs by status · out of stock / no stock record count only SKUs that have sold · click to filter, double-click for products" icon={<PieChart className="h-4 w-4 text-emerald-500" />} delay={0.25}>
            <DonutChart key={`health-${key}`} data={statusData} centerLabel="SKUs" centerValue={statusData.reduce((s, x) => s + x.value, 0)} size={200} thickness={30} animateKey={key}
              onSelect={(i) => setF(toggle(f, 'status', statusData[i].label))}
              onOpen={(i) => gallery.open(`Status · ${statusData[i].label}`, inStatus(statusData[i].key))}
              activeLabel={f.status !== 'All' ? f.status : undefined} />
          </ChartCard>
          <ChartCard title="Where the stock is · pieces" subtitle="Ritvaa HO vs Store vs Central Factory (same filters) · click to look at one place, double-click for its products" icon={<Warehouse className="h-4 w-4 text-violet-500" />} delay={0.28}>
            <DonutChart key={`loc-${key}`} data={locData.filter((x) => x.value > 0)} centerLabel="Pieces"
              centerValue={locData.reduce((s, x) => s + x.value, 0)} size={200} thickness={30} animateKey={key}
              onSelect={(i) => { const s = locData.filter((x) => x.value > 0)[i].src; setSrc(src === s ? 'all' : s); }}
              onOpen={(i) => { const s = locData.filter((x) => x.value > 0)[i].src; gallery.open(`${SOURCE_LABEL[s]} stock`, applyStockFilter(data.views[s].items, f, data).filter((x) => x.available > 0)); }}
              activeLabel={src === 'all' ? undefined : SOURCE_LABEL[src]} />
            <p className="mt-2 text-center text-xs text-ink-500 dark:text-white/50">Stock value: Ritvaa HO {formatCurrency(locData[0].worth, true)} · Store {formatCurrency(locData[1].worth, true)} · Central Factory {formatCurrency(locData[2].worth, true)} (pieces with a known MRP)</p>
          </ChartCard>
        </div>

        <ChartCard title={`By price (MRP) · ${m === 'value' ? 'stock value' : 'pieces'}`} subtitle="Where the stock sits by price of one piece · click a bar to filter, double-click for products" icon={<IndianRupee className="h-4 w-4 text-emerald-500" />} delay={0.32}>
          <BarChart key={`band-${key}`} data={bands} valueFormat={fmt} share height={240} gradientFrom="#10b981" gradientTo="#14b8a6" animateKey={key}
            onSelect={(i) => setF(toggle(f, 'band', bands[i].label))}
            onOpen={(i) => gallery.open(`Price · ${bands[i].label}`, inStock.filter((x) => bandOf(x) === bands[i].label))}
            activeLabel={f.band !== 'All' ? f.band : undefined} />
        </ChartCard>
      </div>
    </div>
  );
}
