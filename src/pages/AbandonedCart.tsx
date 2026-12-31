import { useEffect, useMemo, useState } from 'react';
import {
  ShoppingCart, IndianRupee, Package, TrendingUp, CreditCard, RotateCcw, Users, MessageCircle,
  LineChart, BarChart3, PieChart, Layers, Tag, Gem, Megaphone, Factory, Clock, Wallet, Image as ImageIcon,
  AlertCircle, Loader2, X, Search, ExternalLink, Phone,
} from 'lucide-react';

import type { Filters } from '@/lib/types';
import { KPICard } from '@/components/KPICard';
import { ChartCard } from '@/components/ChartCard';
import { AreaChart } from '@/components/charts/AreaChart';
import { BarChart } from '@/components/charts/BarChart';
import { HBarChart } from '@/components/charts/HBarChart';
import { DonutChart } from '@/components/charts/DonutChart';
import { DayHourHeatmap } from '@/components/charts/DayHourHeatmap';
import { SkuGallery } from '@/components/SkuGallery';
import { SegmentedToggle } from '@/components/SegmentedToggle';
import { openSkuDetail } from '@/components/StockDetail';
import { formatCurrency, formatNumber } from '@/lib/format';
import { chartClickHandler } from '@/lib/clickIntent';
import { useExportTable, round } from '@/lib/excelExport';
import { shopifyImage, getSkuImage } from '@/lib/analytics';
import { WaSendButton, WaTemplatesButton } from '@/components/WhatsAppMessages';
import { STATUS_COLOR, useStock } from '@/lib/stock';
import { periodLabel } from '@/pages/Overview';
import {
  loadAbandoned, scope as scopeOf, kpis as kpisOf, series as seriesOf, byCart, byItem, dayHour, topProducts, gallery as galleryOf, followUps,
  bandOf, stageLabel, STAGE_ORDER, VALUE_BANDS, TYPE_LABEL, CART_FILTER_NAMES,
  type AbandonedData, type CartFilters,
} from '@/lib/abandoned';
import { SaleTag } from '@/components/SaleTag';
import { ZoomImg } from '@/components/ZoomImg';

interface Props {
  filters: Filters;
  /** Category / collection / brand clicks filter the whole dashboard (same as the other pages). */
  onCrossFilter: (patch: Partial<Filters>) => void;
}

const COLORS = ['#8b5cf6', '#06b6d4', '#f43f5e', '#f59e0b', '#10b981', '#6366f1', '#ec4899', '#14b8a6', '#f97316', '#3b82f6', '#a855f7', '#eab308', '#64748b'];
const SOURCE_COLOR: Record<string, string> = {
  Facebook: '#3b82f6', Instagram: '#ec4899', Google: '#f59e0b', WhatsApp: '#10b981', 'Not Tracked': '#94a3b8',
};

interface GalleryState { patch: Partial<Filters>; local: CartFilters; title: string; value: string }

export function AbandonedCart({ filters, onCrossFilter }: Props) {
  const [data, setData] = useState<AbandonedData | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    loadAbandoned().then(setData).catch((e) => setError(e instanceof Error ? e.message : 'Could not load the abandoned carts'));
  }, []);

  // Page's own click filters + "unique carts" switch
  const [local, setLocal] = useState<CartFilters>({});
  const [unique, setUnique] = useState(false);
  const pick = (patch: CartFilters) => {
    const k = Object.keys(patch)[0] as keyof CartFilters;
    setLocal((l) => (l[k] === patch[k] ? { ...l, [k]: undefined } : { ...l, ...patch }));
  };
  const activeLocal = (Object.keys(local) as (keyof CartFilters)[]).filter((k) => local[k]);

  // Double click: product page for that slice
  const [gal, setGal] = useState<GalleryState | null>(null);
  const open = (patch: Partial<Filters>, loc: CartFilters, title: string, value: string) => setGal({ patch, local: loc, title, value });
  useEffect(() => { document.querySelector('main')?.scrollTo({ top: 0 }); }, [gal]);

  const active = (v: string | undefined) => (v && v !== 'All' ? v : undefined);
  const animateKey = JSON.stringify([filters, local, unique, !!data]);

  const sc = useMemo(() => (data ? scopeOf(data, filters, local, unique) : null), [data, filters, local, unique]);
  // A chart keeps all its bars when it was the one clicked (the clicked bar is highlighted)
  const scSkip = (k: keyof CartFilters) => (data && local[k] ? scopeOf(data, filters, local, unique, k) : sc);
  const k = useMemo(() => (sc ? kpisOf(sc) : null), [sc]);
  const days = useMemo(() => (sc ? seriesOf(sc) : []), [sc]);
  const stages = useMemo(() => { const s = scSkip('stage'); return s ? byCart(s, (c) => c.stage, STAGE_ORDER) : []; }, [sc, local.stage]); // eslint-disable-line react-hooks/exhaustive-deps
  const sources = useMemo(() => { const s = scSkip('source'); return s ? byCart(s, (c) => c.source) : []; }, [sc, local.source]); // eslint-disable-line react-hooks/exhaustive-deps
  const campaigns = useMemo(() => { const s = scSkip('campaign'); return s ? byCart(s, (c) => c.campaign || 'Not tracked').slice(0, 12) : []; }, [sc, local.campaign]); // eslint-disable-line react-hooks/exhaustive-deps
  const bands = useMemo(() => { const s = scSkip('band'); return s ? byCart(s, (c) => bandOf(c.value), VALUE_BANDS.map((b) => b.label)) : []; }, [sc, local.band]); // eslint-disable-line react-hooks/exhaustive-deps
  const types = useMemo(() => { const s = scSkip('type'); return s ? byCart(s, (c) => c.type || 'Not known') : []; }, [sc, local.type]); // eslint-disable-line react-hooks/exhaustive-deps
  // Product groupings ignore the dashboard's own filter on that dimension so the clicked bar stays among the others
  const scNoProd = (key: 'category' | 'collection' | 'brand') => (data ? scopeOf(data, { ...filters, [key]: 'All' }, local, unique) : null);
  const cats = useMemo(() => { const s = scNoProd('category'); return s ? byItem(s, (i) => i.category) : []; }, [data, filters, local, unique]); // eslint-disable-line react-hooks/exhaustive-deps
  const colls = useMemo(() => { const s = scNoProd('collection'); return s ? byItem(s, (i) => i.collection) : []; }, [data, filters, local, unique]); // eslint-disable-line react-hooks/exhaustive-deps
  const brands = useMemo(() => { const s = scNoProd('brand'); return s ? byItem(s, (i) => i.brand) : []; }, [data, filters, local, unique]); // eslint-disable-line react-hooks/exhaustive-deps
  const vendors = useMemo(() => { const s = scSkip('vendor'); return s ? byItem(s, (i) => i.vendor).slice(0, 12) : []; }, [sc, local.vendor]); // eslint-disable-line react-hooks/exhaustive-deps
  const heat = useMemo(() => { const s = data ? scopeOf(data, filters, { ...local, weekday: undefined, hour: undefined }, unique) : null; return s ? dayHour(s) : { cells: [], noTime: 0 }; }, [data, filters, local, unique]);
  const products = useMemo(() => (sc ? topProducts(sc, filters) : []), [sc, filters]);
  const people = useMemo(() => (sc ? followUps(sc) : []), [sc]);

  const galScope = useMemo(() => (data && gal ? scopeOf(data, { ...filters, ...gal.patch }, { ...local, ...gal.local }, unique) : null), [data, gal, filters, local, unique]);
  const galData = useMemo(() => (galScope && gal ? galleryOf(galScope, { ...filters, ...gal.patch }) : null), [galScope, gal, filters]);

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-3 text-center px-6 py-20">
        <AlertCircle className="h-10 w-10 text-rose-500" />
        <p className="text-ink-900 dark:text-white font-semibold">Couldn't load the abandoned carts</p>
        <p className="text-ink-500 dark:text-white/60 text-sm max-w-md">{error}</p>
        <button onClick={() => { setError(''); loadAbandoned(true).then(setData).catch((e) => setError(String(e?.message ?? e))); }}
          className="mt-2 px-4 py-2 rounded-lg bg-brand-500/20 text-brand-600 dark:text-brand-200 text-sm font-medium">Retry</button>
      </div>
    );
  }
  if (!data || !sc || !k) {
    return <div className="flex flex-col items-center justify-center h-full gap-3 py-24"><Loader2 className="h-9 w-9 animate-spin text-brand-500" /><p className="text-sm text-ink-500 dark:text-white/60">Loading abandoned carts…</p></div>;
  }
  if (!data.carts.length) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 text-center px-6 py-24">
        <ShoppingCart className="h-10 w-10 text-brand-500" />
        <p className="text-ink-900 dark:text-white font-semibold">No abandoned carts loaded yet</p>
        <p className="text-ink-500 dark:text-white/60 text-sm max-w-md">Put the cleaned abandoned-cart Excel (Order Wise + Product Wise sheets) in the <b>Abandoned Cart</b> folder next to Reports. It loads by itself in a few seconds.</p>
      </div>
    );
  }

  if (gal && galData) {
    return (
      <div className="px-3 py-4 sm:px-6 sm:py-6">
        <SkuGallery
          title={gal.title} value={gal.value}
          note={`abandoned carts${unique ? ' (unique)' : ''}, free gift items left out`}
          gallery={galData} periodLabel={periodLabel({ ...filters, ...gal.patch })}
          onBack={() => setGal(null)} backLabel="Back to Abandoned Cart"
          words={{ units: 'Units left in carts', value: 'Value left in carts', most: 'Most left', tag: 'in carts', one: 'cart', many: 'carts', last: 'last added', lastColumn: 'Last added to a cart' }}
        />
      </div>
    );
  }


  return (
    <div className="px-3 py-4 sm:px-6 sm:py-6 space-y-4 sm:space-y-6">
      {/* Heading */}
      <div className="flex flex-wrap items-end justify-between gap-3 animate-fade-in-up">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-ink-900 dark:text-white flex items-center gap-2">
            <ShoppingCart className="h-6 w-6 text-brand-500" /> Abandoned Cart
          </h1>
          <p className="text-xs sm:text-sm text-ink-500 dark:text-white/55 mt-0.5">
            Customers who added products but didn't pay · {periodLabel(filters)}
            {data.loaded ? ` · file loaded ${data.loaded.loaded_at}` : ''}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-ink-500 dark:text-white/45 hidden sm:inline">Repeat carts</span>
          <SegmentedToggle value={unique ? 'u' : 'a'} onChange={(v) => setUnique(v === 'u')} options={[['a', 'Count all'], ['u', 'Count once']]} />
        </div>
      </div>

      {/* The page's own click filters */}
      {activeLocal.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 animate-fade-in">
          <span className="text-xs text-ink-500 dark:text-white/50">Filtered by</span>
          {activeLocal.map((key) => (
            <button key={key} onClick={() => setLocal((l) => ({ ...l, [key]: undefined }))}
              className="inline-flex items-center gap-1 rounded-full bg-brand-500/15 px-2.5 py-1 text-xs font-medium text-brand-700 dark:text-brand-200 hover:bg-brand-500/25">
              {CART_FILTER_NAMES[key]}: {key === 'stage' ? stageLabel(String(local[key])) : key === 'type' ? TYPE_LABEL[String(local[key])] ?? local[key] : key === 'hour' ? `${local.hour}:00` : String(local[key])}
              <X className="h-3 w-3" />
            </button>
          ))}
          <button onClick={() => setLocal({})} className="text-xs font-medium text-rose-500 hover:underline">Clear all</button>
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
        <KPICard icon={IndianRupee} label="Abandoned Value" value={k.value} format="currency" gradientFrom="#f43f5e" gradientTo="#f97316" delay={0.05} animateKey={animateKey}
          sublabel={unique ? `${formatNumber(k.carts)} unique carts` : `${formatCurrency(k.uniqueValue, true)} if repeat carts count once`} />
        <KPICard icon={ShoppingCart} label="Abandoned Carts" value={k.carts} format="number" gradientFrom="#8b5cf6" gradientTo="#6366f1" delay={0.1} animateKey={animateKey}
          sublabel={`${formatNumber(k.customers)} customers${unique ? '' : ` · ${formatNumber(k.repeats)} repeat carts`}`}
          onSelect={() => pick({ outcome: 'abandoned' })} active={local.outcome === 'abandoned'} />
        <KPICard icon={Package} label="Units Left in Carts" value={k.units} format="number" gradientFrom="#06b6d4" gradientTo="#3b82f6" delay={0.15} animateKey={animateKey}
          sublabel={`${formatNumber(k.skus)} different products`} onOpen={() => open({}, {}, 'Abandoned', 'All products')} />
        <KPICard icon={TrendingUp} label="Avg Cart Value" value={k.avg} format="currency" gradientFrom="#f59e0b" gradientTo="#f97316" delay={0.2} animateKey={animateKey} sublabel="Per abandoned cart" />
        <KPICard icon={CreditCard} label="Left at Payment" value={k.paymentStage} format="number" gradientFrom="#ef4444" gradientTo="#f43f5e" delay={0.25} animateKey={animateKey}
          sublabel={`${formatCurrency(k.paymentValue, true)} · closest to buying`}
          onSelect={() => pick({ stage: 'payment' })} active={local.stage === 'payment'} />
        <KPICard icon={RotateCcw} label="Recovered" value={k.recovered} format="number" gradientFrom="#10b981" gradientTo="#14b8a6" delay={0.3} animateKey={animateKey}
          sublabel={`${formatCurrency(k.recoveredValue, true)} · ${k.recoveryRate.toFixed(1)}% of carts came back and paid`}
          onSelect={() => pick({ outcome: 'recovered' })} active={local.outcome === 'recovered'} />
        <KPICard icon={Users} label="Repeat Abandoners" value={k.repeatCustomers} format="number" gradientFrom="#ec4899" gradientTo="#8b5cf6" delay={0.35} animateKey={animateKey}
          sublabel="Customers who left 2+ carts" />
        <KPICard icon={MessageCircle} label="WhatsApp Opted In" value={k.whatsappYes} format="number" gradientFrom="#22c55e" gradientTo="#10b981" delay={0.4} animateKey={animateKey}
          sublabel={`Carts that agreed to WhatsApp messages${k.whatsappAsked ? ` · ${((k.whatsappYes / k.whatsappAsked) * 100).toFixed(0)}% of those asked` : ''}`} />
      </div>

      <p className="-mt-2 text-xs text-ink-500 dark:text-white/40">
        Tip: click any bar, slice or point to filter the page · double-click it to see the products left in those carts.
        {k.noProducts > 0 && ` ${formatNumber(k.noProducts)} carts (${formatCurrency(k.noProductsValue, true)}) have no product details — they count in the cart totals, not in the product charts.`}
        {data.tests > 0 && ` ${formatNumber(data.tests)} test entries left out.`}
      </p>

      {/* Over time */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ChartCard title="Abandoned Value Over Time" subtitle="Value of carts left each day" delay={0.1} icon={<LineChart className="h-4 w-4 text-rose-500" />}>
          <AreaChart key={`v-${animateKey}`} data={days.map((d) => ({ label: d.label, value: d.value }))} valueFormat="currency" color="#f43f5e" color2="#f97316" animateKey={animateKey} showTrendline
            onSelect={(i) => pick({ date: days[i].date })} onOpen={(i) => open({}, { date: days[i].date }, 'Date', days[i].label)}
            activeIndex={local.date ? days.findIndex((d) => d.date === local.date) : undefined} />
        </ChartCard>
        <ChartCard title="Abandoned Carts Over Time" subtitle="Carts left each day" delay={0.15} icon={<BarChart3 className="h-4 w-4 text-violet-500" />}>
          <AreaChart key={`c-${animateKey}`} data={days.map((d) => ({ label: d.label, value: d.carts }))} valueFormat="number" color="#8b5cf6" color2="#06b6d4" animateKey={animateKey} showTrendline
            onSelect={(i) => pick({ date: days[i].date })} onOpen={(i) => open({}, { date: days[i].date }, 'Date', days[i].label)}
            activeIndex={local.date ? days.findIndex((d) => d.date === local.date) : undefined} />
        </ChartCard>
      </div>

      {/* Where they leave + where they come from */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ChartCard title="Where Customers Leave" subtitle="Carts by the last step reached · browsing → payment" delay={0.2} icon={<Layers className="h-4 w-4 text-amber-500" />}>
          <BarChart key={`st-${animateKey}`} data={stages.map((s, i) => ({ label: stageLabel(s.name), value: s.carts, color: ['#94a3b8', '#8b5cf6', '#06b6d4', '#f59e0b', '#f43f5e', '#ef4444'][i % 6] }))}
            valueFormat="number" share height={230} gradientFrom="#f59e0b" gradientTo="#f43f5e" animateKey={animateKey}
            onSelect={(i) => pick({ stage: stages[i].name })} onOpen={(i) => open({}, { stage: stages[i].name }, 'Left at', stageLabel(stages[i].name))}
            activeLabel={local.stage ? stageLabel(local.stage) : undefined} />
          <p className="mt-2 text-[11px] text-ink-500 dark:text-white/45">
            {stages.map((s) => `${stageLabel(s.name)}: ${formatCurrency(s.value, true)}`).join(' · ')}
          </p>
        </ChartCard>
        <ChartCard title="Traffic Source" subtitle="Where abandoned visitors came from (value)" delay={0.25} icon={<PieChart className="h-4 w-4 text-pink-500" />}>
          <div className="flex min-h-[280px] items-center justify-center">
            <DonutChart key={`src-${animateKey}`} data={sources.map((s, i) => ({ label: s.name, value: s.value, color: SOURCE_COLOR[s.name] ?? COLORS[(i + 4) % COLORS.length] }))}
              centerLabel="Value" centerValue={sources.reduce((a, s) => a + s.value, 0)} size={250} thickness={34} animateKey={animateKey} compactLegend={sources.length > 6}
              onSelect={(i) => pick({ source: sources[i].name })} onOpen={(i) => open({}, { source: sources[i].name }, 'Source', sources[i].name)}
              activeLabel={local.source} />
          </div>
        </ChartCard>
      </div>

      {/* Category + collection */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ChartCard title="Most Abandoned Categories" subtitle="Units left in carts · click to filter, double-click for products" delay={0.3} icon={<Tag className="h-4 w-4 text-violet-500" />}>
          <HBarChart key={`cat-${animateKey}`} data={cats.map((c) => ({ label: c.name, value: c.units }))} valueFormat="number" share
            gradientFrom="#8b5cf6" gradientTo="#ec4899" animateKey={animateKey}
            onSelect={(i) => onCrossFilter({ category: cats[i].name })} onOpen={(i) => open({ category: cats[i].name }, {}, 'Category', cats[i].name)}
            activeLabel={active(filters.category)} />
          <p className="mt-2 text-[11px] text-ink-500 dark:text-white/45">
            By value: {cats.slice().sort((a, b) => b.value - a.value).slice(0, 4).map((c) => `${c.name} ${formatCurrency(c.value, true)}`).join(' · ')}
          </p>
        </ChartCard>
        <ChartCard title="Most Abandoned Collections" subtitle="Units left in carts" delay={0.35} icon={<Gem className="h-4 w-4 text-cyan-500" />}>
          <div className="flex min-h-[280px] items-center justify-center">
            <DonutChart key={`col-${animateKey}`} data={colls.map((c, i) => ({ label: c.name, value: c.units, color: COLORS[i % COLORS.length] }))}
              centerLabel="Units" centerValue={colls.reduce((a, c) => a + c.units, 0)} size={250} thickness={34} animateKey={animateKey}
              onSelect={(i) => onCrossFilter({ collection: colls[i].name })} onOpen={(i) => open({ collection: colls[i].name }, {}, 'Collection', colls[i].name)}
              activeLabel={active(filters.collection)} />
          </div>
        </ChartCard>
      </div>

      {/* Brand, value bands, cart type */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <ChartCard title="By Brand" subtitle="Units left in carts" delay={0.38} icon={<Gem className="h-4 w-4 text-amber-500" />}>
          <div className="flex min-h-[230px] items-center justify-center">
            <DonutChart key={`br-${animateKey}`} data={brands.map((b, i) => ({ label: b.name, value: b.units, color: ['#8b5cf6', '#f59e0b', '#06b6d4', '#64748b'][i % 4] }))}
              centerLabel="Units" centerValue={brands.reduce((a, b) => a + b.units, 0)} size={200} thickness={30} animateKey={animateKey}
              onSelect={(i) => onCrossFilter({ brand: brands[i].name })} onOpen={(i) => open({ brand: brands[i].name }, {}, 'Brand', brands[i].name)}
              activeLabel={active(filters.brand)} />
          </div>
        </ChartCard>
        <ChartCard title="Cart Value" subtitle="Abandoned carts by cart value" delay={0.4} icon={<Wallet className="h-4 w-4 text-emerald-500" />}>
          <BarChart key={`band-${animateKey}`} data={bands.map((b) => ({ label: b.name, value: b.carts }))} valueFormat="number" share height={200}
            gradientFrom="#10b981" gradientTo="#06b6d4" animateKey={animateKey}
            onSelect={(i) => pick({ band: bands[i].name })} onOpen={(i) => open({}, { band: bands[i].name }, 'Cart value', bands[i].name)}
            activeLabel={local.band} />
        </ChartCard>
        <ChartCard title="Cart Type" subtitle="Checkout started, cart only, or browsing session" delay={0.42} icon={<ShoppingCart className="h-4 w-4 text-indigo-500" />}>
          <div className="flex min-h-[230px] items-center justify-center">
            <DonutChart key={`ty-${animateKey}`} data={types.map((t, i) => ({ label: TYPE_LABEL[t.name] ?? t.name, value: t.carts, color: ['#6366f1', '#f43f5e', '#f59e0b', '#64748b'][i % 4] }))}
              centerLabel="Carts" centerValue={types.reduce((a, t) => a + t.carts, 0)} size={200} thickness={30} animateKey={animateKey}
              onSelect={(i) => pick({ type: types[i].name })} onOpen={(i) => open({}, { type: types[i].name }, 'Type', TYPE_LABEL[types[i].name] ?? types[i].name)}
              activeLabel={local.type ? TYPE_LABEL[local.type] ?? local.type : undefined} />
          </div>
        </ChartCard>
      </div>

      {/* Campaigns + vendors */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ChartCard title="Top Campaigns" subtitle="Abandoned value by ad campaign (UTM)" delay={0.44} icon={<Megaphone className="h-4 w-4 text-blue-500" />}>
          <HBarChart key={`cmp-${animateKey}`} data={campaigns.map((c) => ({ label: c.name, value: c.value }))} valueFormat="currency"
            gradientFrom="#3b82f6" gradientTo="#06b6d4" animateKey={animateKey}
            onSelect={(i) => pick({ campaign: campaigns[i].name })} onOpen={(i) => open({}, { campaign: campaigns[i].name }, 'Campaign', campaigns[i].name)}
            activeLabel={local.campaign} />
        </ChartCard>
        <ChartCard title="By Vendor" subtitle="Units left in carts" delay={0.46} icon={<Factory className="h-4 w-4 text-teal-500" />}>
          <HBarChart key={`ven-${animateKey}`} data={vendors.map((v) => ({ label: v.name, value: v.units }))} valueFormat="number" share
            gradientFrom="#14b8a6" gradientTo="#10b981" animateKey={animateKey}
            onSelect={(i) => pick({ vendor: vendors[i].name })} onOpen={(i) => open({}, { vendor: vendors[i].name }, 'Vendor', vendors[i].name)}
            activeLabel={local.vendor} />
        </ChartCard>
      </div>

      {/* When */}
      <ChartCard title="When Carts Are Abandoned" subtitle={`By day and hour the cart was created${heat.noTime ? ` · ${formatNumber(heat.noTime)} without a time left out` : ''}`} delay={0.48} icon={<Clock className="h-4 w-4 text-violet-500" />}>
        <DayHourHeatmap cells={heat.cells} activeWeekday={local.weekday} activeHour={local.hour}
          labels={{ revenue: 'Value', orders: 'Carts', unit: 'carts', time: 'time the cart was created' }}
          onSelect={(s) => setLocal((l) => ({ ...l, weekday: s.weekday && l.weekday === s.weekday && !s.hour ? undefined : s.weekday, hour: s.hour && l.hour === s.hour && !s.weekday ? undefined : s.hour }))}
          onOpen={(s, title, label) => open({}, { weekday: s.weekday, hour: s.hour }, title, label)} />
      </ChartCard>

      {/* Products */}
      <ProductsGrid products={products} activeSku={local.sku} onPick={(sku) => pick({ sku })} onAll={() => open({}, {}, 'Abandoned', 'All products')} animateKey={animateKey} />

      {/* People to follow up */}
      <FollowUps rows={people} />
    </div>
  );
}

// ---------------------------------------------------------------------------

function ProductsGrid({ products, activeSku, onPick, onAll, animateKey }: {
  products: ReturnType<typeof topProducts>; activeSku?: string; onPick: (sku: string) => void; onAll: () => void; animateKey: string;
}) {
  const { data: stockData } = useStock();
  const stock = stockData ? stockData.views.ho : null;
  const [q, setQ] = useState('');
  const [n, setN] = useState(12);
  const shown = products.filter((p) => !q || `${p.name} ${p.sku}`.toLowerCase().includes(q.toLowerCase()));
  const [broken, setBroken] = useState<Set<string>>(new Set());
  useExportTable(products.map((p) => ({
    SKU: p.sku, Product: p.name, Category: p.category, Collection: p.collection, Brand: p.brand, Vendor: p.vendor,
    'Units in carts': p.units, 'Value in carts (₹)': round(p.value), Carts: p.carts, 'Sold online (same period)': p.sold, 'Last added': p.last,
    'Ritvaa HO stock': stock?.bySku.get(p.sku)?.available ?? '',
  })), { title: 'Abandoned products' });
  return (
    <ChartCard title="Most Abandoned Products" subtitle="Click a product to filter the page · double-click for everything about it (stock, sales)" delay={0.5}
      icon={<ImageIcon className="h-4 w-4 text-pink-500" />}
      actions={
        <div className="flex items-center gap-2">
          <div className="relative hidden sm:block">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-ink-400 dark:text-white/40" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search product / SKU"
              className="w-48 pl-8 pr-2 py-1.5 rounded-lg bg-ink-50 dark:bg-white/5 text-xs text-ink-900 dark:text-white border border-ink-200 dark:border-white/10 outline-none focus:border-brand-400" />
          </div>
          <button onClick={onAll} className="rounded-lg bg-brand-500/15 px-3 py-1.5 text-xs font-medium text-brand-700 dark:text-brand-200 hover:bg-brand-500/25">All products</button>
        </div>
      }>
      {shown.length === 0 ? <p className="py-10 text-center text-sm text-ink-500 dark:text-white/50">No products in these carts.</p> : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3">
            {shown.slice(0, n).map((p, i) => {
              const st = stock?.bySku.get(p.sku);
              const on = activeSku === p.sku;
              const img = p.image && !broken.has(p.sku || p.name) ? p.image : null;
              return (
                <button key={`${p.sku}${p.name}`} title={`${p.name} — click to filter, double-click for details`}
                  onClick={chartClickHandler(i, { onSelect: () => p.sku && onPick(p.sku), onOpen: () => { if (!p.sku || !openSkuDetail(p.sku, shown.map((x) => x.sku).filter(Boolean))) window.open(p.url || `./?product=${encodeURIComponent(p.sku)}`, '_blank', 'noopener'); } })}
                  className={`group text-left rounded-2xl overflow-hidden border transition-all duration-300 hover:-translate-y-1 hover:shadow-glow animate-fade-in-up ${on ? 'border-brand-500 ring-2 ring-brand-500/40' : activeSku ? 'border-ink-200/60 dark:border-white/10 opacity-50' : 'border-ink-200/60 dark:border-white/10'} bg-white/60 dark:bg-white/[0.03]`}
                  style={{ animationDelay: `${Math.min(i, 12) * 0.03}s` }} data-anim={animateKey}>
                  <div className="relative aspect-square bg-ink-50 dark:bg-white/5">
                    {img ? (
                      <span className="absolute inset-0 overflow-hidden">
                        <ZoomImg src={shopifyImage(img, 700)} alt={p.name} loading="lazy" onError={() => setBroken((b) => new Set(b).add(p.sku || p.name))}
                          className="h-full w-full object-cover" />
                      </span>
                    ) : <div className="flex h-full items-center justify-center text-ink-300 dark:text-white/25"><ImageIcon className="h-7 w-7" /></div>}
                    <span className="absolute top-2 left-2 rounded-full bg-rose-500 px-2 py-0.5 text-[11px] font-bold text-white shadow">#{i + 1} · {formatNumber(p.units)} in carts</span>
                    {st && st.status !== 'untracked' && (
                      <span className="absolute bottom-2 right-2 rounded-full px-2 py-0.5 text-[10px] font-semibold shadow-sm bg-white/95 dark:bg-slate-900/95" style={{ color: STATUS_COLOR[st.status] }}>
                        {st.available > 0 ? `${formatNumber(st.available)} in stock` : 'Out of stock'}
                      </span>
                    )}
                  </div>
                  <div className="p-2.5 space-y-0.5">
                    <p className="text-xs font-semibold text-ink-900 dark:text-white line-clamp-2 leading-snug">{p.name}</p>
                    <p className="font-mono text-[10px] text-ink-500 dark:text-white/45">{p.sku || 'no SKU'} <SaleTag sku={p.sku} className="ml-1 font-sans" showOff={false} /></p>
                    <p className="text-[11px] text-ink-600 dark:text-white/60">{formatCurrency(p.value, true)} · {formatNumber(p.carts)} cart{p.carts === 1 ? '' : 's'}</p>
                    <p className="text-[11px] text-ink-500 dark:text-white/45">Sold online: <b className="text-ink-800 dark:text-white/85">{formatNumber(p.sold)}</b></p>
                  </div>
                </button>
              );
            })}
          </div>
          {shown.length > n && (
            <div className="mt-3 text-center">
              <button onClick={() => setN((v) => v + 12)} className="rounded-lg px-4 py-1.5 text-xs font-medium text-brand-600 dark:text-brand-300 hover:bg-brand-500/10">Show more ({formatNumber(shown.length - n)} more)</button>
            </div>
          )}
        </>
      )}
    </ChartCard>
  );
}

function FollowUps({ rows: all }: { rows: ReturnType<typeof followUps> }) {
  const [q, setQ] = useState('');
  const [n, setN] = useState(15);
  const [sort, setSort] = useState<'latest' | 'value'>('latest');
  // ₹0 carts (browsing only, nothing in the cart) are left out — nothing to follow up
  const rows = useMemo(() => {
    const r = all.filter((x) => x.value > 0);
    return sort === 'value' ? [...r].sort((a, b) => b.value - a.value) : r;
  }, [all, sort]);
  const shown = rows.filter((r) => !q || `${r.name} ${r.phone} ${r.email} ${r.lines.map((l) => l.name).join(' ')}`.toLowerCase().includes(q.toLowerCase()));
  useExportTable(rows.map((r) => ({
    Date: r.at.replace('T', ' '), Customer: r.name, Phone: r.phone, Email: r.email, 'Left at': stageLabel(r.stage), Source: r.source,
    Campaign: r.campaign, Products: r.lines.map((l) => l.name).join(' | '), 'Cart value (₹)': round(r.value), 'Carts left': r.carts,
    'WhatsApp consent': r.whatsapp === null ? '' : r.whatsapp ? 'Yes' : 'No',
  })), { title: 'Customers to follow up' });
  return (
    <ChartCard title="Customers to Follow Up" subtitle={`${formatNumber(rows.length)} customers with a phone number and something in the cart · one row per customer (their latest cart)`} delay={0.52}
      icon={<Phone className="h-4 w-4 text-emerald-500" />}
      actions={
        <div className="flex flex-wrap items-center gap-2">
        <WaTemplatesButton />
        <SegmentedToggle value={sort} onChange={(v) => setSort(v as 'latest' | 'value')} options={[['latest', 'Latest'], ['value', 'Highest value']]} />
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-ink-400 dark:text-white/40" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, phone, product"
            className="w-44 sm:w-56 pl-8 pr-2 py-1.5 rounded-lg bg-ink-50 dark:bg-white/5 text-xs text-ink-900 dark:text-white border border-ink-200 dark:border-white/10 outline-none focus:border-brand-400" />
        </div>
        </div>
      }>
      <div className="overflow-x-auto -mx-1">
        <table data-export-skip className="w-full min-w-[760px] text-xs">
          <thead>
            <tr className="text-left text-[10px] uppercase tracking-wider text-ink-500 dark:text-white/45 border-b border-ink-200/60 dark:border-white/10">
              <th className="py-2 px-2">When</th><th className="py-2 px-2">Customer</th><th className="py-2 px-2">Products</th>
              <th className="py-2 px-2 text-right">Value</th><th className="py-2 px-2">Left at</th><th className="py-2 px-2">Source</th><th className="py-2 px-2"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-200/50 dark:divide-white/5">
            {shown.slice(0, n).map((r) => (
              <tr key={r.id} className="hover:bg-ink-50/70 dark:hover:bg-white/[0.03]">
                <td className="py-2 px-2 whitespace-nowrap text-ink-600 dark:text-white/60">
                  {new Date(r.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}{r.at.slice(11, 16) !== '00:00' ? `, ${r.at.slice(11, 16)}` : ''}
                </td>
                <td className="py-2 px-2">
                  <p className="font-medium text-ink-900 dark:text-white">{r.name || 'No name'}</p>
                  <p className="text-[11px] text-ink-500 dark:text-white/45 tabular-nums">{r.phone}{r.carts > 1 ? ` · ${r.carts} carts` : ''}</p>
                </td>
                <td className="py-2 px-2 max-w-[260px]">
                  <p className="truncate text-ink-800 dark:text-white/80" title={r.lines.map((l) => l.name).join(', ')}>{r.lines.length ? r.lines.map((l) => l.name).join(', ') : <span className="text-ink-400 dark:text-white/35">no product details</span>}</p>
                </td>
                <td className="py-2 px-2 text-right font-semibold tabular-nums text-ink-900 dark:text-white">{formatCurrency(r.value)}</td>
                <td className="py-2 px-2 whitespace-nowrap">
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${r.stage === 'payment' || r.stage === 'checkout_summary' ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300' : 'bg-ink-100 dark:bg-white/10 text-ink-600 dark:text-white/60'}`}>{stageLabel(r.stage)}</span>
                </td>
                <td className="py-2 px-2 whitespace-nowrap text-ink-600 dark:text-white/60">{r.source}</td>
                <td className="py-2 px-2 whitespace-nowrap text-right">
                  {r.whatsapp !== false && (
                    <WaSendButton customer={{
                      name: r.name, phone: r.phone, products: r.lines.map((l) => getSkuImage(l.sku)?.title || l.name), value: r.value,
                      link: r.lines.map((l) => getSkuImage(l.sku)?.url).find(Boolean) ?? null,
                    }} />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {shown.length > n && (
        <div className="mt-3 text-center">
          <button onClick={() => setN((v) => v + 25)} className="rounded-lg px-4 py-1.5 text-xs font-medium text-brand-600 dark:text-brand-300 hover:bg-brand-500/10">Show more ({formatNumber(shown.length - n)} more)</button>
        </div>
      )}
    </ChartCard>
  );
}
