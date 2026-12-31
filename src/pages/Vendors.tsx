import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Factory, ShoppingBag, IndianRupee, Package, Users, Crown, BarChart3, PieChart, Layers, AlertTriangle,
  Table2, Info, Globe, Store, Search, Maximize2, X, Tags, ArrowUp, ArrowDown, ArrowUpDown, Gem, Sparkles,
} from 'lucide-react';

import type { Filters } from '@/lib/types';
import { KPICard } from '@/components/KPICard';
import { ChartCard } from '@/components/ChartCard';
import { HBarChart } from '@/components/charts/HBarChart';
import { DonutChart } from '@/components/charts/DonutChart';
import { SegmentedToggle } from '@/components/SegmentedToggle';
import { PRICE_BANDS, priceBandLabel } from '@/lib/priceBands';
import { SkuGallery } from '@/components/SkuGallery';
import { formatCurrency, formatNumber } from '@/lib/format';
import { chartClickHandler, clickableProps } from '@/lib/clickIntent';
import { useExportTable, round } from '@/lib/excelExport';
import { useStock } from '@/lib/stock';
import { periodLabel } from '@/pages/Overview';
import { vendorAnalysis, vendorGallery, type VendorRow, type VendorGroup } from '@/lib/vendors';

interface Props {
  filters: Filters;
  onCrossFilter: (patch: Partial<Filters>) => void;
  storeReady: boolean;
}

interface GalleryState { vendor?: string; category?: string; price?: string; patch?: Partial<Filters>; title: string; value: string }

const COLORS = ['#8b5cf6', '#06b6d4', '#f43f5e', '#f59e0b', '#10b981', '#6366f1', '#ec4899', '#14b8a6', '#f97316', '#3b82f6'];
const pct = (v: number | null, d = 1) => (v === null ? '—' : `${v.toFixed(d)}%`);

export function Vendors({ filters, onCrossFilter, storeReady }: Props) {
  const res = useMemo(() => vendorAnalysis(filters, storeReady), [filters, storeReady]);
  const { data: stock } = useStock();
  const [gal, setGal] = useState<GalleryState | null>(null);
  useEffect(() => { document.querySelector('main')?.scrollTo({ top: 0 }); }, [gal]);
  const animateKey = JSON.stringify([filters, storeReady]);

  const picked = filters.vendor && filters.vendor !== 'All' ? filters.vendor : '';
  const vendors = res.vendors;
  const sellers = vendors.filter((v) => v.pieces > 0);
  const top = sellers[0];
  const pickedRow = picked ? vendors.find((v) => v.name === picked) : undefined;

  // Stock in hand per vendor (both places, latest stock files)
  const stockBy = useMemo(() => {
    const m = new Map<string, { pieces: number; value: number }>();
    for (const i of stock?.items ?? []) {
      // Stock items carry "code · name" (e.g. "99 · INHOUSE"): match on the name
      const raw = (i.vendor || '').includes(' · ') ? i.vendor.split(' · ').slice(1).join(' · ') : i.vendor || '';
      const k = raw.replace(/\s+/g, ' ').trim() || 'Not specified';
      const e = m.get(k) ?? { pieces: 0, value: 0 };
      e.pieces += Math.max(0, i.available); e.value += Math.max(0, i.value);
      m.set(k, e);
    }
    return m;
  }, [stock]);

  const pick = (name: string) => onCrossFilter({ vendor: picked === name ? 'All' : name });
  const open = (vendor: string | undefined, title: string, value: string, category?: string, price?: string) => setGal({ vendor, category, price, title, value });
  const [zoom, setZoom] = useState<ZoomKey | null>(null);
  const [priceMetric, setPriceMetric] = useState<'pieces' | 'revenue'>('pieces');

  // The price-range map keeps every price range when one is picked (the clicked one stays in view)
  const resNoPrice = useMemo(() => (filters.price ? vendorAnalysis({ ...filters, price: undefined }, storeReady) : res), [res, filters, storeReady]);
  const priceSellers = useMemo(() => resNoPrice.vendors.filter((v) => v.pieces > 0), [resNoPrice]);

  const byRevenueAll = sellers;
  const byOrdersAll = useMemo(() => [...sellers].sort((a, b) => b.orders - a.orders || b.revenue - a.revenue), [sellers]);
  const qualityAll = useMemo(() => vendors.filter((v) => v.onlinePieces + v.rtoPieces + v.cancelledPieces >= 5 && v.badRate !== null)
    .sort((a, b) => (b.badRate ?? 0) - (a.badRate ?? 0)), [vendors]);
  // On the page: the top ones, plus the picked vendor when it is further down
  const withPicked = (list: VendorRow[], n: number) => {
    const head = list.slice(0, n);
    if (!picked || head.some((v) => v.name === picked)) return head;
    const row = list.find((v) => v.name === picked);
    return row ? [...head, row] : head;
  };
  const rankOf = (list: VendorRow[], name: string) => list.findIndex((v) => v.name === name) + 1;
  const donut = useMemo(() => {
    const head = sellers.slice(0, 7).map((v, i) => ({ label: v.name, value: round(v.revenue), color: COLORS[i % COLORS.length] }));
    const rest = sellers.slice(7).reduce((s, v) => s + v.revenue, 0);
    return rest > 0 ? [...head, { label: `Other ${sellers.length - 7} vendors`, value: round(rest), color: '#94a3b8' }] : head;
  }, [sellers]);

  // Full vendor table → Excel (every vendor)
  useExportTable(vendors.map((v, i) => ({
    Rank: i + 1, Vendor: v.name, 'Total orders': v.orders, 'Online orders': v.onlineOrders, 'Store bills': v.storeBills,
    'Pieces sold': v.pieces, 'Online pieces': v.onlinePieces, 'Store pieces': v.storePieces,
    'Revenue (₹)': round(v.revenue), 'Online revenue (₹)': round(v.onlineRevenue), 'Store revenue (₹)': round(v.storeRevenue),
    'Share of revenue %': round(v.share, 2), 'Avg price per piece (₹)': round(v.avgPiece), 'Products (SKUs)': v.products,
    'Top category': v.topCategory, 'RTO pieces (online)': v.rtoPieces, 'Cancelled pieces (online)': v.cancelledPieces,
    'RTO + cancelled %': v.badRate === null ? '' : round(v.badRate, 1), 'Last sale': v.lastSale,
    'Stock in hand (pcs)': stockBy.get(v.name)?.pieces ?? '', 'Stock value (₹)': stockBy.has(v.name) ? round(stockBy.get(v.name)!.value) : '',
  })), { title: 'Vendors' });

  // Category / collection bars: each keeps all its bars when one is picked (the picked one highlighted)
  const catGroups = useMemo(() => (filters.category !== 'All' ? vendorAnalysis({ ...filters, category: 'All' }, storeReady) : res).byCategory, [res, filters, storeReady]);
  const collGroups = useMemo(() => (filters.collection !== 'All' ? vendorAnalysis({ ...filters, collection: 'All' }, storeReady) : res).byCollection, [res, filters, storeReady]);
  if (gal) {
    const g = vendorGallery({ ...filters, ...gal.patch }, storeReady, gal.vendor, gal.category, gal.price);
    return (
      <div className="px-3 py-4 sm:px-6 sm:py-6">
        <SkuGallery title={gal.title} value={gal.value} note="online orders + store bills, cancelled / RTO / returns left out"
          gallery={g} periodLabel={periodLabel(filters)} onBack={() => setGal(null)} backLabel="Back to Vendors" stockSource="all" />
      </div>
    );
  }

  // ---- the charts (drawn with the top vendors on the page, with all of them in the zoom panel) ----
  const totalRevenue = sellers.reduce((s, v) => s + v.revenue, 0);
  const salesChart = (rows: VendorRow[]) => rows.length ? (
    <HBarChart data={rows.map((v) => ({ label: v.name, value: v.revenue }))} valueFormat="currency" share={totalRevenue}
      valueFormatter={(n, i) => `${formatCurrency(n, true)}${rows.length < sellers.length && i >= 15 ? ` · #${rankOf(byRevenueAll, rows[i].name)}` : ''}`}
      gradientFrom="#10b981" gradientTo="#06b6d4" animateKey={animateKey} activeLabel={picked || undefined}
      onSelect={(i) => pick(rows[i].name)} onOpen={(i) => open(rows[i].name, 'Vendor', rows[i].name)} />
  ) : <Empty />;
  const ordersChart = (rows: VendorRow[]) => rows.length ? (
    <HBarChart data={rows.map((v) => ({ label: v.name, value: v.orders }))} valueFormat="number"
      valueFormatter={(n, i) => `${formatNumber(n)} · ${rows[i].onlineOrders} online / ${rows[i].storeBills} store${rows.length < sellers.length && i >= 15 ? ` · #${rankOf(byOrdersAll, rows[i].name)}` : ''}`}
      gradientFrom="#8b5cf6" gradientTo="#ec4899" animateKey={animateKey} activeLabel={picked || undefined}
      onSelect={(i) => pick(rows[i].name)} onOpen={(i) => open(rows[i].name, 'Vendor', rows[i].name)} />
  ) : <Empty />;
  const splitChart = (rows: VendorRow[]) => rows.length ? <SplitBars rows={rows} active={picked} animateKey={animateKey} onPick={pick} onOpen={(v) => open(v, 'Vendor', v)} /> : <Empty />;
  const qualityChart = (rows: VendorRow[]) => rows.length ? (
    <HBarChart data={rows.map((v) => ({ label: v.name, value: round(v.badRate ?? 0, 1) }))} max={100}
      valueFormatter={(n, i) => `${n}% · ${rows[i].rtoPieces} RTO · ${rows[i].cancelledPieces} cancelled`}
      gradientFrom="#f43f5e" gradientTo="#f59e0b" animateKey={animateKey} activeLabel={picked || undefined}
      onSelect={(i) => pick(rows[i].name)} onOpen={(i) => open(rows[i].name, 'Vendor', rows[i].name)} />
  ) : <Empty text="No vendor with 5+ online pieces in this period." />;
  const catChart = (rows: VendorRow[], allCats: boolean) => rows.length ? (
    <Matrix rows={rows} picked={picked} active={filters.category !== 'All' ? filters.category : ''} maxCols={allCats ? 99 : 8}
      cols={(r) => [...r.categories.entries()].map(([k, v]) => ({ key: k, label: k, value: v }))}
      fmt={(v) => formatCurrency(v, true)} hue="139, 92, 246"
      onPick={(v, c) => onCrossFilter({ vendor: v, category: c })} onOpen={(v, c) => open(v, 'Vendor', `${v} · ${c}`, c)} />
  ) : <Empty />;
  const priceChart = (rows: VendorRow[]) => rows.length ? (
    <Matrix rows={rows} picked={picked} active={filters.price ? priceBandLabel(filters.price) : ''} maxCols={99} keepOrder
      cols={(r) => PRICE_BANDS.filter((b) => r.prices.has(b.key)).map((b) => ({ key: b.key, label: b.label, value: priceMetric === 'pieces' ? r.prices.get(b.key)!.pieces : r.prices.get(b.key)!.revenue }))}
      order={PRICE_BANDS.map((b) => b.label)}
      fmt={(v) => (priceMetric === 'pieces' ? `${formatNumber(v)} pc` : formatCurrency(v, true))} hue="6, 182, 212"
      rowShare
      onPick={(v, c) => onCrossFilter({ vendor: v, price: PRICE_BANDS.find((b) => b.label === c)?.key })}
      onOpen={(v, c) => open(v, 'Vendor', `${v} · ${c}`, undefined, PRICE_BANDS.find((b) => b.label === c)?.key)} />
  ) : <Empty />;
  const groupChart = (rows: VendorGroup[], key: 'category' | 'collection', from: string, to: string) => rows.length ? (
    <HBarChart data={rows.map((g) => ({ label: g.name, value: g.revenue }))} valueFormat="currency" share
      valueFormatter={(n, i) => `${formatCurrency(n, true)} · ${formatNumber(rows[i].pieces)} pc`}
      gradientFrom={from} gradientTo={to} animateKey={animateKey}
      activeLabel={filters[key] !== 'All' ? filters[key] : undefined}
      onSelect={(i) => onCrossFilter({ [key]: filters[key] === rows[i].name ? 'All' : rows[i].name } as Partial<Filters>)}
      onOpen={(i) => setGal({ vendor: picked || undefined, patch: { [key]: rows[i].name } as Partial<Filters>, title: key === 'category' ? 'Category' : 'Collection', value: `${rows[i].name}${picked ? ` · ${picked}` : ''}` })} />
  ) : <Empty />;

  const metricToggle = (
    <SegmentedToggle value={priceMetric} onChange={(v) => setPriceMetric(v as 'pieces' | 'revenue')} options={[['pieces', 'Pieces'], ['revenue', 'Revenue']]} />
  );

  const ZOOMS: Record<ZoomKey, { title: string; subtitle: string; body: () => React.ReactNode; actions?: React.ReactNode }> = {
    sales: { title: 'Sales by vendor — all vendors', subtitle: `Revenue · ${sellers.length} vendors`, body: () => salesChart(byRevenueAll) },
    orders: { title: 'Orders by vendor — all vendors', subtitle: 'Online orders + store bills', body: () => ordersChart(byOrdersAll) },
    split: { title: 'Online vs store — all vendors', subtitle: 'Revenue split by where it sold', body: () => splitChart(byRevenueAll) },
    quality: { title: 'RTO + cancellation — all vendors', subtitle: 'Vendors with 5+ online pieces', body: () => qualityChart(qualityAll) },
    category: { title: 'What each vendor sells — all vendors', subtitle: 'Revenue per vendor and category', body: () => catChart(byRevenueAll, true) },
    price: { title: 'Price ranges each vendor sells — all vendors', subtitle: `${priceMetric === 'pieces' ? 'Pieces' : 'Revenue'} per vendor and price of one piece`, body: () => priceChart(priceSellers), actions: metricToggle },
  };
  const zoomBtn = (k: ZoomKey) => (
    <button onClick={() => setZoom(k)} title="Zoom in: every vendor" className="inline-flex items-center gap-1 rounded-lg bg-brand-500/10 px-2 py-1 text-[11px] font-semibold text-brand-700 dark:text-brand-200 hover:bg-brand-500/20">
      <Maximize2 className="h-3.5 w-3.5" /> All {k === 'quality' ? qualityAll.length : k === 'price' ? priceSellers.length : sellers.length}
    </button>
  );

  const t = res.totals;
  return (
    <div className="px-3 py-4 sm:px-6 sm:py-6 space-y-4 sm:space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3 animate-fade-in-up">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-ink-900 dark:text-white flex items-center gap-2">
            <Factory className="h-6 w-6 text-brand-500" /> Vendors
          </h1>
          <p className="text-xs sm:text-sm text-ink-500 dark:text-white/55 mt-0.5">
            Online orders and store bills together, vendor-wise · {periodLabel(filters)}{picked ? ` · ${picked}` : ''}
          </p>
        </div>
      </div>
      {res.notes.length > 0 && (
        <p className="flex items-center gap-2 rounded-xl bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200"><Info className="h-4 w-4 shrink-0" />{res.notes.join(' ')}</p>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
        <KPICard icon={Users} label={picked ? 'Vendor' : 'Total vendors'} value={picked ? 1 : sellers.length} format="number" gradientFrom="#8b5cf6" gradientTo="#6366f1"
          sublabel={picked ? picked : `with a sale · ${vendors.length - sellers.length} more with only RTO / cancelled`} delay={0} animateKey={animateKey} />
        <KPICard icon={ShoppingBag} label="Total orders" value={t.orders} format="number" gradientFrom="#06b6d4" gradientTo="#0ea5e9"
          sublabel={`${formatNumber(t.onlineOrders)} online · ${formatNumber(t.storeBills)} store bills`} delay={0.05} animateKey={animateKey} />
        <KPICard icon={IndianRupee} label="Revenue" value={t.revenue} format="currency" compact gradientFrom="#10b981" gradientTo="#22d3ee"
          sublabel={`${formatCurrency(t.onlineRevenue, true)} online · ${formatCurrency(t.storeRevenue, true)} store`} delay={0.1} animateKey={animateKey} />
        <KPICard icon={Package} label="Pieces sold" value={t.pieces} format="number" gradientFrom="#f59e0b" gradientTo="#facc15"
          sublabel={`${formatNumber(t.products)} products · avg ${formatCurrency(t.pieces ? t.revenue / t.pieces : 0)} a piece`} delay={0.15} animateKey={animateKey} />
        <KPICard icon={AlertTriangle} label="RTO + cancelled" value={(() => { const s = picked ? vendors.filter((v) => v.name === picked) : vendors; const bad = s.reduce((a, v) => a + v.rtoPieces + v.cancelledPieces, 0); const all = bad + s.reduce((a, v) => a + v.onlinePieces, 0); return all ? (bad / all) * 100 : 0; })()}
          format="percent" decimals={1} gradientFrom="#f43f5e" gradientTo="#f97316" sublabel="of online pieces" delay={0.2} animateKey={animateKey} />
      </div>

      {/* Top vendor + share */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6">
        <ChartCard className="lg:col-span-2" title={picked ? `${picked}` : 'Top vendors'} subtitle={picked ? `#${rankOf(byRevenueAll, picked) || '—'} by revenue · click to clear, double-click for its products` : 'By revenue · click to filter, double-click for their products'} icon={<Crown className="h-5 w-5 text-amber-500" />}>
          {(pickedRow ?? top) ? <Podium rows={pickedRow ? [pickedRow] : sellers.slice(0, 3)} stockBy={stockBy} onPick={pick} onOpen={(v) => open(v, 'Vendor', v)} /> : <Empty />}
        </ChartCard>
        <ChartCard title="Revenue share" subtitle="Click to filter · double-click for products" icon={<PieChart className="h-5 w-5 text-pink-500" />} delay={0.05}>
          {donut.length ? (
            <DonutChart data={donut} centerLabel="vendors" centerValue={sellers.length} animateKey={animateKey} activeLabel={picked || undefined}
              onSelect={(i) => i < 7 && pick(donut[i].label)} onOpen={(i) => (i < 7 ? open(donut[i].label, 'Vendor', donut[i].label) : open(undefined, 'Vendors', 'All'))} />
          ) : <Empty />}
        </ChartCard>
      </div>

      {/* Order-wise + sale-wise bars */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
        <ChartCard title="Sales by vendor" subtitle={`Revenue · top 15 of ${sellers.length}${picked && rankOf(byRevenueAll, picked) > 15 ? ' + the picked vendor' : ''} · click to filter, double-click for products`} icon={<IndianRupee className="h-5 w-5 text-emerald-500" />} actions={zoomBtn('sales')}>
          {salesChart(withPicked(byRevenueAll, 15))}
        </ChartCard>
        <ChartCard title="Orders by vendor" subtitle={`Online orders + store bills · top 15${picked && rankOf(byOrdersAll, picked) > 15 ? ' + the picked vendor' : ''} · click to filter, double-click for products`} icon={<BarChart3 className="h-5 w-5 text-brand-500" />} delay={0.05} actions={zoomBtn('orders')}>
          {ordersChart(withPicked(byOrdersAll, 15))}
        </ChartCard>
      </div>

      {/* Category + collection */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
        <ChartCard title={`Sales by category${picked ? ` · ${picked}` : ''}`} subtitle={`Revenue · online + store · ${catGroups.length} categories · click to filter, double-click for products`} icon={<Gem className="h-5 w-5 text-pink-500" />}>
          {groupChart(catGroups, 'category', '#ec4899', '#8b5cf6')}
        </ChartCard>
        <ChartCard title={`Sales by collection${picked ? ` · ${picked}` : ''}`} subtitle={`Revenue · online + store · ${collGroups.length} collections · click to filter, double-click for products`} icon={<Sparkles className="h-5 w-5 text-amber-500" />} delay={0.05}>
          {groupChart(collGroups, 'collection', '#f59e0b', '#f43f5e')}
        </ChartCard>
      </div>

      {/* Online vs store + quality */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
        <ChartCard title="Online vs store" subtitle="Revenue of each vendor, split by where it sold · top 12 · click to filter, double-click for products" icon={<Layers className="h-5 w-5 text-cyan-500" />} actions={zoomBtn('split')}>
          {splitChart(withPicked(byRevenueAll, 12))}
        </ChartCard>
        <ChartCard title="RTO + cancellation by vendor" subtitle="Online pieces in RTO / cancelled orders ÷ all its online pieces (vendors with 5+ pieces) · top 12" icon={<AlertTriangle className="h-5 w-5 text-rose-500" />} delay={0.05} actions={zoomBtn('quality')}>
          {qualityChart(withPicked(qualityAll, 12))}
        </ChartCard>
      </div>

      {/* Vendor x category — full row */}
      <ChartCard title="What each vendor sells" subtitle="Revenue per vendor and category · top 10 vendors · click a cell to filter both, double-click for its products" icon={<Layers className="h-5 w-5 text-violet-500" />} actions={zoomBtn('category')}>
        {catChart(withPicked(byRevenueAll, 10), false)}
      </ChartCard>

      {/* Vendor x price range — full row */}
      <ChartCard title="Price ranges each vendor sells" subtitle={`${priceMetric === 'pieces' ? 'Pieces sold' : 'Revenue'} per vendor and price of one piece · % = share of that vendor's ${priceMetric === 'pieces' ? 'pieces' : 'revenue'} · top 10 · click a cell to filter, double-click for its products`}
        icon={<Tags className="h-5 w-5 text-cyan-500" />} actions={<div className="flex items-center gap-2">{metricToggle}{zoomBtn('price')}</div>}>
        {priceChart(withPicked(priceSellers, 10))}
      </ChartCard>

      {/* Full table */}
      <VendorTable rows={vendors} stockBy={stockBy} picked={picked} onPick={pick} onOpen={(v) => open(v, 'Vendor', v)} />

      {zoom && (
        <ZoomPanel title={ZOOMS[zoom].title} subtitle={ZOOMS[zoom].subtitle} actions={ZOOMS[zoom].actions} onClose={() => setZoom(null)}>
          {ZOOMS[zoom].body()}
        </ZoomPanel>
      )}
    </div>
  );
}

type ZoomKey = 'sales' | 'orders' | 'split' | 'quality' | 'category' | 'price';

/** Big panel over the page with one chart showing every vendor. */
function ZoomPanel({ title, subtitle, actions, onClose, children }: { title: string; subtitle: string; actions?: React.ReactNode; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-2 sm:p-6" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm animate-fade-in" onClick={onClose} />
      <div className="relative flex h-full max-h-[94vh] w-full max-w-7xl flex-col overflow-hidden rounded-3xl border border-ink-200 dark:border-white/10 bg-white dark:bg-slate-900 shadow-2xl animate-fade-in">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-200 dark:border-white/10 px-5 py-4">
          <div>
            <h3 className="flex items-center gap-2 font-display text-lg font-bold text-ink-900 dark:text-white"><Maximize2 className="h-5 w-5 text-brand-500" />{title}</h3>
            <p className="text-xs text-ink-500 dark:text-white/55">{subtitle} · click to filter, double-click for products · Esc to close</p>
          </div>
          <div className="flex items-center gap-2">
            {actions}
            <button onClick={onClose} className="rounded-xl p-2 text-ink-500 hover:bg-ink-100 dark:text-white/60 dark:hover:bg-white/10" aria-label="Close"><X className="h-5 w-5" /></button>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-5">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

function Podium({ rows, stockBy, onPick, onOpen }: { rows: VendorRow[]; stockBy: Map<string, { pieces: number; value: number }>; onPick: (v: string) => void; onOpen: (v: string) => void }) {
  const grad = ['linear-gradient(135deg,#f59e0b,#f43f5e)', 'linear-gradient(135deg,#8b5cf6,#06b6d4)', 'linear-gradient(135deg,#10b981,#06b6d4)'];
  return (
    <div className={`grid gap-3 ${rows.length > 1 ? 'md:grid-cols-3' : ''}`}>
      {rows.map((v, i) => (
        <div key={v.name} {...clickableProps(i, { onSelect: () => onPick(v.name), onOpen: () => onOpen(v.name) }, v.name)}
          className={`relative overflow-hidden rounded-2xl p-4 text-white shadow-lg transition-transform hover:-translate-y-0.5 cursor-pointer ${i === 0 ? 'md:row-span-1' : ''}`}
          style={{ background: grad[i] ?? grad[1] }}>
          <span className="absolute -right-6 -top-6 h-24 w-24 rounded-full bg-white/15" />
          <p className="text-[11px] font-bold uppercase tracking-wider text-white/80">{rows.length > 1 ? `#${i + 1} vendor` : 'Vendor'}</p>
          <p className="mt-1 text-lg font-extrabold leading-tight">{v.name}</p>
          <p className="mt-2 text-2xl font-black">{formatCurrency(v.revenue, true)}</p>
          <p className="text-xs text-white/85">{pct(v.share)} of revenue · {formatNumber(v.orders)} orders · {formatNumber(v.pieces)} pcs</p>
          <div className="mt-3 grid grid-cols-2 gap-1.5 text-[11px]">
            <span className="rounded-lg bg-white/15 px-2 py-1"><Globe className="mr-1 inline h-3 w-3" />{formatCurrency(v.onlineRevenue, true)} online</span>
            <span className="rounded-lg bg-white/15 px-2 py-1"><Store className="mr-1 inline h-3 w-3" />{formatCurrency(v.storeRevenue, true)} store</span>
            <span className="rounded-lg bg-white/15 px-2 py-1">Top: {v.topCategory || '—'}</span>
            <span className="rounded-lg bg-white/15 px-2 py-1">RTO+cancel {pct(v.badRate, 0)}</span>
            <span className="col-span-2 rounded-lg bg-white/15 px-2 py-1">In stock: {stockBy.has(v.name) ? `${formatNumber(stockBy.get(v.name)!.pieces)} pcs · ${formatCurrency(stockBy.get(v.name)!.value, true)}` : '—'}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

/** Horizontal bars split online (violet) / store (cyan). */
function SplitBars({ rows, active, animateKey, onPick, onOpen }: { rows: VendorRow[]; active: string; animateKey: string; onPick: (v: string) => void; onOpen: (v: string) => void }) {
  const [shown, setShown] = useState(false);
  useEffect(() => { setShown(false); const t = setTimeout(() => setShown(true), 60); return () => clearTimeout(t); }, [animateKey]);
  const max = Math.max(1, ...rows.map((r) => r.revenue));
  return (
    <div className="space-y-2">
      <div className="flex gap-4 text-[11px] text-ink-500 dark:text-white/55">
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-violet-500" />Online</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-cyan-500" />Store</span>
      </div>
      {rows.map((r, i) => (
        <div key={r.name} {...clickableProps(i, { onSelect: () => onPick(r.name), onOpen: () => onOpen(r.name) }, r.name)}
          className={`grid grid-cols-[minmax(0,140px)_1fr_auto] items-center gap-2 rounded-lg px-1 py-0.5 cursor-pointer hover:bg-ink-100/60 dark:hover:bg-white/[0.04] ${active && active !== r.name ? 'opacity-40' : ''}`}>
          <span className="truncate text-xs font-medium text-ink-700 dark:text-white/80" title={r.name}>{r.name}</span>
          <span className="flex h-4 overflow-hidden rounded-full bg-ink-100 dark:bg-white/5">
            <span className="h-full bg-gradient-to-r from-violet-500 to-fuchsia-500 transition-all duration-700" style={{ width: shown ? `${(r.onlineRevenue / max) * 100}%` : 0 }} title={`Online ${formatCurrency(r.onlineRevenue)}`} />
            <span className="h-full bg-gradient-to-r from-cyan-500 to-sky-400 transition-all duration-700" style={{ width: shown ? `${(r.storeRevenue / max) * 100}%` : 0 }} title={`Store ${formatCurrency(r.storeRevenue)}`} />
          </span>
          <span className="w-36 text-right text-[11px] tabular-nums text-ink-600 dark:text-white/65">
            <b className="text-ink-900 dark:text-white">{formatCurrency(r.revenue, true)}</b> · {r.revenue ? Math.round((r.storeRevenue / r.revenue) * 100) : 0}% store
          </span>
        </div>
      ))}
    </div>
  );
}

interface MCol { key: string; label: string; value: number }
/**
 * Vendor × something grid (category, price range); cell colour by value.
 * `rowShare` adds each cell's % of that vendor's row total.
 */
function Matrix({ rows, picked, active, cols, order, keepOrder = false, maxCols, fmt, hue, rowShare = false, onPick, onOpen }: {
  rows: VendorRow[]; picked: string; active: string; cols: (r: VendorRow) => MCol[]; order?: string[]; keepOrder?: boolean; maxCols: number;
  fmt: (v: number) => string; hue: string; rowShare?: boolean;
  onPick: (v: string, c: string) => void; onOpen: (v: string, c: string) => void;
}) {
  const perRow = rows.map((r) => new Map(cols(r).map((c) => [c.label, c.value])));
  const colTotals = new Map<string, number>();
  for (const m of perRow) for (const [c, v] of m) colTotals.set(c, (colTotals.get(c) ?? 0) + v);
  let labels = [...colTotals.entries()].sort((x, y) => y[1] - x[1]).slice(0, maxCols).map(([c]) => c);
  if (keepOrder && order) labels = order.filter((l) => labels.includes(l));
  const max = Math.max(1, ...perRow.flatMap((m) => labels.map((c) => m.get(c) ?? 0)));
  let k = 0;
  return (
    <div className="overflow-x-auto scrollbar-thin">
      <table data-export-skip className="w-full border-separate border-spacing-1 text-[11px]" style={{ minWidth: 200 + labels.length * 78 }}>
        <thead>
          <tr>
            <th className="sticky left-0 z-[1] w-48 bg-white/0" />
            {labels.map((c) => <th key={c} className={`px-1 pb-1 text-center font-semibold ${active === c ? 'text-brand-600 dark:text-brand-300' : 'text-ink-500 dark:text-white/55'}`}>{c}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, ri) => {
            const m = perRow[ri];
            const rowTot = [...m.values()].reduce((s, v) => s + v, 0);
            return (
              <tr key={r.name} className={picked && picked !== r.name ? 'opacity-40' : ''}>
                <td className="truncate pr-2 text-xs font-medium text-ink-700 dark:text-white/80 max-w-[200px]" title={r.name}>{r.name}</td>
                {labels.map((c) => {
                  const v = m.get(c) ?? 0;
                  const a = v / max;
                  const idx = k++;
                  const share = rowShare && rowTot ? Math.round((v / rowTot) * 100) : null;
                  return (
                    <td key={c} onClick={v ? chartClickHandler(idx, { onSelect: () => onPick(r.name, c), onOpen: () => onOpen(r.name, c) }) : undefined}
                      title={v ? `${r.name} · ${c}: ${fmt(v)}${share !== null ? ` (${share}% of this vendor)` : ''} — click to filter, double-click for products` : `${r.name} · ${c}: none`}
                      className={`h-10 rounded-lg text-center font-semibold tabular-nums transition-transform ${v ? 'cursor-pointer hover:scale-105' : ''} ${active === c && picked === r.name ? 'ring-2 ring-brand-500' : ''}`}
                      style={{ background: v ? `rgba(${hue}, ${0.12 + 0.8 * a})` : 'rgba(148,163,184,0.08)', color: a > 0.45 ? '#fff' : undefined }}>
                      <span className={a > 0.45 ? '' : 'text-ink-700 dark:text-white/75'}>
                        {v ? fmt(v) : '·'}
                        {v && share !== null ? <span className="block text-[9px] font-medium opacity-80">{share}%</span> : null}
                      </span>
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

type SortKey = 'name' | 'orders' | 'pieces' | 'revenue' | 'split' | 'share' | 'avgPiece' | 'products' | 'topCategory' | 'badRate' | 'stock' | 'lastSale';
function VendorTable({ rows, stockBy, picked, onPick, onOpen }: { rows: VendorRow[]; stockBy: Map<string, { pieces: number; value: number }>; picked: string; onPick: (v: string) => void; onOpen: (v: string) => void }) {
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({ key: 'revenue', dir: 'desc' });
  // Text columns start A → Z, number / date columns start highest first; a second click turns it round.
  const TEXT: SortKey[] = ['name', 'topCategory'];
  const clickSort = (key: SortKey) => setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: TEXT.includes(key) ? 'asc' : 'desc' }));
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    const r = rows.filter((x) => !t || x.name.toLowerCase().includes(t) || x.topCategory.toLowerCase().includes(t));
    const val = (v: VendorRow): string | number | null => {
      switch (sort.key) {
        case 'name': return v.name.toLowerCase();
        case 'topCategory': return v.topCategory ? v.topCategory.toLowerCase() : null;
        case 'orders': return v.orders;
        case 'pieces': return v.pieces;
        case 'revenue': return v.revenue;
        case 'split': return v.revenue ? v.onlineRevenue / v.revenue : null; // online share
        case 'share': return v.share;
        case 'avgPiece': return v.pieces ? v.avgPiece : null;
        case 'products': return v.products;
        case 'badRate': return v.badRate;
        case 'stock': return stockBy.has(v.name) ? stockBy.get(v.name)!.pieces : null;
        case 'lastSale': return v.lastSale || null;
      }
    };
    const sign = sort.dir === 'asc' ? 1 : -1;
    return [...r].sort((a, b) => {
      const x = val(a), y = val(b);
      if (x === null && y === null) return a.name.localeCompare(b.name);
      if (x === null) return 1; // blanks always last
      if (y === null) return -1;
      const c = typeof x === 'string' ? x.localeCompare(String(y)) : x - (y as number);
      return c !== 0 ? sign * c : a.name.localeCompare(b.name);
    });
  }, [rows, q, sort, stockBy]);
  const th = 'px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-ink-500 dark:text-white/50 whitespace-nowrap';
  const sortTh = (k: SortKey, label: string, right = true, title?: string) => {
    const on = sort.key === k;
    const Icon = !on ? ArrowUpDown : sort.dir === 'asc' ? ArrowUp : ArrowDown;
    return (
      <th className={`${th} ${right ? 'text-right' : 'text-left'}`} aria-sort={on ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
        <button onClick={() => clickSort(k)} title={title ?? `Sort by ${label.toLowerCase()} — click again to reverse`}
          className={`inline-flex items-center gap-1 uppercase tracking-wider hover:text-ink-900 dark:hover:text-white ${on ? 'text-brand-600 dark:text-brand-300' : ''}`}>
          {label}<Icon className={`h-3 w-3 ${on ? '' : 'opacity-40'}`} />
        </button>
      </th>
    );
  };
  return (
    <ChartCard title="All vendors" subtitle={`${rows.length} vendors · click a row to filter, double-click for its products · Export Excel has every vendor and column`}
      icon={<Table2 className="h-5 w-5 text-brand-500" />}
      actions={
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search vendor or category"
            className="w-52 rounded-lg border border-ink-200 dark:border-white/10 bg-white/70 dark:bg-white/5 py-1.5 pl-8 pr-2 text-xs text-ink-800 dark:text-white placeholder:text-ink-400 focus:outline-none focus:ring-2 focus:ring-brand-500/40" />
        </div>
      }>
      <div className="-mx-1 overflow-x-auto scrollbar-thin">
        <table data-export-skip className="w-full min-w-[1100px] text-sm">
          <thead>
            <tr className="border-b border-ink-200 dark:border-white/10">
              <th className={`${th} text-left`}>#</th>
              {sortTh('name', 'Vendor', false)}
              {sortTh('orders', 'Orders')}
              {sortTh('pieces', 'Pieces')}
              {sortTh('revenue', 'Revenue')}
              {sortTh('split', 'Online / store', true, 'Sort by the online share of revenue — click again to reverse')}
              {sortTh('share', 'Share')}
              {sortTh('avgPiece', 'Avg / piece')}
              {sortTh('products', 'Products')}
              {sortTh('topCategory', 'Top category', false)}
              {sortTh('badRate', 'RTO+cancel')}
              {sortTh('stock', 'In stock')}
              {sortTh('lastSale', 'Last sale', false)}
            </tr>
          </thead>
          <tbody>
            {list.map((v, i) => (
              <tr key={v.name} {...clickableProps(i, { onSelect: () => onPick(v.name), onOpen: () => onOpen(v.name) }, v.name)}
                className={`cursor-pointer border-b border-ink-100 dark:border-white/5 transition-colors hover:bg-ink-50 dark:hover:bg-white/5 ${picked === v.name ? 'bg-brand-500/10' : picked ? 'opacity-50' : ''}`}>
                <td className="px-3 py-2 text-ink-400 dark:text-white/40">{i + 1}</td>
                <td className="px-3 py-2 font-semibold text-ink-900 dark:text-white min-w-[180px]">{v.name}</td>
                <td className="px-3 py-2 text-right tabular-nums">{formatNumber(v.orders)}<span className="block whitespace-nowrap text-[10px] text-ink-400 dark:text-white/40">{v.onlineOrders} online · {v.storeBills} store</span></td>
                <td className="px-3 py-2 text-right tabular-nums">{formatNumber(v.pieces)}</td>
                <td className="px-3 py-2 text-right font-semibold tabular-nums text-ink-900 dark:text-white">{formatCurrency(v.revenue)}</td>
                <td className="px-3 py-2 text-right text-xs tabular-nums text-ink-600 dark:text-white/65">{formatCurrency(v.onlineRevenue, true)} / {formatCurrency(v.storeRevenue, true)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{pct(v.share)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{v.pieces ? formatCurrency(v.avgPiece) : '—'}</td>
                <td className="px-3 py-2 text-right tabular-nums">{formatNumber(v.products)}</td>
                <td className="px-3 py-2 text-ink-600 dark:text-white/70">{v.topCategory || '—'}</td>
                <td className={`px-3 py-2 text-right tabular-nums ${v.badRate !== null && v.badRate >= 50 ? 'text-rose-600 dark:text-rose-300 font-semibold' : ''}`}>{pct(v.badRate, 0)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{stockBy.has(v.name) ? formatNumber(stockBy.get(v.name)!.pieces) : '—'}</td>
                <td className="px-3 py-2 whitespace-nowrap text-ink-600 dark:text-white/65">{v.lastSale ? new Date(`${v.lastSale}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </ChartCard>
  );
}

function Empty({ text = 'No vendor sales for these filters.' }: { text?: string }) {
  return <p className="py-10 text-center text-sm text-ink-500 dark:text-white/50">{text}</p>;
}
