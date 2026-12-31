import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { isOnlineOnly } from '@/lib/access';
import {
  Flame, Globe, Store, ShoppingCart, TrendingUp, Sparkles, Layers, Gem, MapPin, Building2, Crown, Loader2,
  ArrowUpRight, ArrowDownRight, PieChart, Rocket, Info,
} from 'lucide-react';

import type { Filters } from '@/lib/types';
import { KPICard } from '@/components/KPICard';
import { ChartCard } from '@/components/ChartCard';
import { HBarChart } from '@/components/charts/HBarChart';
import { DonutChart } from '@/components/charts/DonutChart';
import { SkuGallery } from '@/components/SkuGallery';
import { SegmentedToggle } from '@/components/SegmentedToggle';
import { Spotlight, hideBroken, type SpotItem } from '@/components/Spotlight';
import { openSkuDetail } from '@/components/StockDetail';
import { formatCurrency, formatNumber } from '@/lib/format';
import { chartClickHandler } from '@/lib/clickIntent';
import { useExportTable, round } from '@/lib/excelExport';
import { shopifyImage, type GalleryItem, type SkuGalleryData } from '@/lib/analytics';
import { loadAbandoned, type AbandonedData } from '@/lib/abandoned';
import { collectDemand, sourceSpans, commonEnd, coverageNotes, type DemandEvent, type DemandKind } from '@/lib/demand';
import { trendWindow, trendItems, trendGroups, trendPlaces, topCustomers, growthOf, type Mix, type TrendItem, type Window } from '@/lib/trending';

interface Props {
  filters: Filters;
  onCrossFilter: (patch: Partial<Filters>) => void;
  storeReady: boolean;
}

interface Local { kind?: DemandKind; cust?: string; custName?: string }
interface GalleryState { patch: Partial<Filters>; local: Local; title: string; value: string }

const KIND_LABEL: Record<DemandKind, string> = { online: 'Sold online', store: 'Sold in store', cart: 'Left in carts' };
const KIND_COLOR: Record<DemandKind, [string, string]> = { online: ['#8b5cf6', '#a78bfa'], store: ['#06b6d4', '#67e8f9'], cart: ['#f43f5e', '#fb7185'] };
const MIX_NOTE: Record<Mix, string> = {
  combined: 'Demand = pieces sold online + in store + ½ × pieces left in carts',
  sales: 'Demand = pieces sold online + in store',
  carts: 'Demand = pieces left in abandoned carts',
};

const pctText = (g: number | null) => (g === null ? 'new' : `${g >= 0 ? '+' : ''}${Math.round(g * 100)}%`);
const fmtD = (v: number) => (Number.isInteger(v) ? formatNumber(v) : v.toLocaleString('en-IN', { maximumFractionDigits: 1 }));

export function Trending({ filters, onCrossFilter, storeReady }: Props) {
  const [ab, setAb] = useState<AbandonedData | null>(null);
  const [abState, setAbState] = useState<'loading' | 'ready' | 'none'>('loading');
  useEffect(() => { loadAbandoned().then((d) => { setAb(d); setAbState('ready'); }).catch(() => setAbState('none')); }, []);

  const [mix, setMix] = useState<Mix>('combined');
  const [local, setLocal] = useState<Local>({});
  const [spot, setSpot] = useState<number | null>(null);
  const [gal, setGal] = useState<GalleryState | null>(null);
  useEffect(() => { document.querySelector('main')?.scrollTo({ top: 0 }); }, [gal]);

  const ready = abState !== 'loading';
  const opts = useMemo(() => ({ abandoned: ab, storeReady }), [ab, storeReady]);
  const spans = useMemo(() => (ready ? sourceSpans(opts) : null), [ready, opts]);
  const win = useMemo<Window | null>(() => (spans ? trendWindow(filters, commonEnd(spans)) : null), [spans, filters]);
  const notes = useMemo(() => (spans && win ? coverageNotes(spans, win.prevStart, win.end) : []), [spans, win]);

  const applyLocal = (es: DemandEvent[], l: Local) => es.filter((e) => (!l.kind || e.kind === l.kind) && (!l.cust || e.cust === l.cust));
  const events = (f: Filters, l: Local) => {
    if (!win) return { cur: [] as DemandEvent[], prev: [] as DemandEvent[] };
    const all = applyLocal(collectDemand(f, win.prevStart, win.end, opts), l);
    return { cur: all.filter((e) => e.date >= win.start), prev: all.filter((e) => e.date < win.start) };
  };
  const base = useMemo(() => events(filters, local), [win, filters, local, opts]); // eslint-disable-line react-hooks/exhaustive-deps
  const noKind = useMemo(() => (local.kind ? events(filters, { ...local, kind: undefined }) : base), [base, win, filters, local, opts]); // eslint-disable-line react-hooks/exhaustive-deps
  const noCat = useMemo(() => (filters.category !== 'All' ? events({ ...filters, category: 'All' }, local) : base), [base, win, filters, local, opts]); // eslint-disable-line react-hooks/exhaustive-deps
  const noColl = useMemo(() => (filters.collection !== 'All' ? events({ ...filters, collection: 'All' }, local) : base), [base, win, filters, local, opts]); // eslint-disable-line react-hooks/exhaustive-deps
  const noPlace = useMemo(() => (filters.state || filters.city ? events({ ...filters, state: undefined, city: undefined }, local) : base), [base, win, filters, local, opts]); // eslint-disable-line react-hooks/exhaustive-deps
  const noCust = useMemo(() => (local.cust ? events(filters, { ...local, cust: undefined }) : base), [base, win, filters, local, opts]); // eslint-disable-line react-hooks/exhaustive-deps

  const items = useMemo(() => (win ? trendItems(base.cur, base.prev, win, mix) : []), [base, win, mix]);
  const sum = (es: DemandEvent[], k: DemandKind) => es.reduce((a, e) => a + (e.kind === k ? e.qty : 0), 0);
  const kp = useMemo(() => ({
    online: sum(base.cur, 'online'), onlineB: sum(base.prev, 'online'),
    store: sum(base.cur, 'store'), storeB: sum(base.prev, 'store'),
    cart: sum(base.cur, 'cart'), cartB: sum(base.prev, 'cart'),
    rising: items.filter((i) => i.rising || i.isNew).length,
    salesValue: base.cur.reduce((a, e) => a + (e.kind !== 'cart' ? e.value : 0), 0),
  }), [base, items]);
  const mixData = useMemo(() => (['online', 'store', 'cart'] as DemandKind[]).map((k) => ({ k, v: sum(noKind.cur, k) })).filter((x) => x.v > 0), [noKind]);
  const cats = useMemo(() => trendGroups(noCat.cur, noCat.prev, (e) => e.category, mix).slice(0, 10), [noCat, mix]);
  const colls = useMemo(() => trendGroups(noColl.cur, noColl.prev, (e) => e.collection, mix).slice(0, 10), [noColl, mix]);
  const states = useMemo(() => trendPlaces(noPlace.cur, noPlace.prev, 'state').slice(0, 5), [noPlace]);
  const cities = useMemo(() => trendPlaces(noPlace.cur, noPlace.prev, 'city').slice(0, 5), [noPlace]);
  const custs = useMemo(() => topCustomers(noCust.cur, 3), [noCust]);
  const risers = useMemo(() => items.filter((i) => i.demand >= 2).slice().sort((a, b) => (b.growth ?? 9) - (a.growth ?? 9) || b.demand - a.demand).slice(0, 8), [items]);

  const tiles = items.slice(0, 10);
  const spotItems = useMemo<SpotItem[]>(() => tiles.map((t, i) => toSpot(t, i)), [tiles]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- double click: products of the clicked slice ----
  const open = (patch: Partial<Filters>, l: Local, title: string, value: string) => setGal({ patch, local: l, title, value });
  const galData = useMemo<SkuGalleryData | null>(() => {
    if (!gal || !win) return null;
    const ev = events({ ...filters, ...gal.patch }, { ...local, ...gal.local });
    const list: GalleryItem[] = trendItems(ev.cur, ev.prev, win, mix).map((t) => ({
      sku: t.sku || t.name, name: t.name, vendor: t.vendor, gender: '', onlineTitle: t.name, category: t.category, collection: t.collection,
      qty: t.online + t.store + t.cartUnits, revenue: t.salesValue, orders: t.carts, lastSold: t.last, image: t.image, productUrl: t.url,
    }));
    return { items: list, totalQty: list.reduce((a, i) => a + i.qty, 0), totalRevenue: list.reduce((a, i) => a + i.revenue, 0), imagesFound: list.filter((i) => i.image).length };
  }, [gal, win, filters, local, mix]); // eslint-disable-line react-hooks/exhaustive-deps

  const animateKey = JSON.stringify([filters, local, mix, ready, storeReady]);
  const pickLocal = (patch: Local) => {
    const k = Object.keys(patch)[0] as keyof Local;
    setLocal((l) => (l[k] === patch[k] ? { ...l, [k]: undefined, ...(k === 'cust' ? { custName: undefined } : {}) } : { ...l, ...patch }));
  };
  const cross = (key: 'category' | 'collection' | 'state' | 'city', v: string) => {
    const cur = filters[key];
    onCrossFilter({ [key]: cur === v ? (key === 'state' || key === 'city' ? undefined : 'All') : v } as Partial<Filters>);
  };

  // Excel export of the page's main table
  useExportTable(items.map((t, i) => ({
    Rank: i + 1, SKU: t.sku, Product: t.name, Category: t.category, Collection: t.collection,
    'Sold online (pc)': t.online, 'Sold in store (pc)': t.store, 'Left in carts (pc)': t.cartUnits, Carts: t.carts,
    Demand: round(t.demand), 'Demand before': round(t.prevDemand), 'Trend %': t.growth === null ? 'new' : round(t.growth * 100), 'Sales value (₹)': round(t.salesValue),
  })), { title: 'Trending products' });

  if (!ready || !win) {
    return <div className="flex flex-col items-center justify-center gap-3 py-24"><Loader2 className="h-9 w-9 animate-spin text-brand-500" /><p className="text-sm text-ink-500 dark:text-white/60">Finding what's trending…</p></div>;
  }

  if (gal && galData) {
    return (
      <div className="px-3 py-4 sm:px-6 sm:py-6">
        <SkuGallery
          title={gal.title} value={gal.value}
          note={isOnlineOnly() ? 'online sales and abandoned carts' : 'online + store sales and abandoned carts'}
          gallery={galData} periodLabel={win.label.split(' vs ')[0]}
          onBack={() => setGal(null)} backLabel="Back to Trending" stockSource="all"
          words={{ units: 'Pieces (sold + in carts)', value: 'Sales value', most: 'Most wanted', tag: 'wanted', one: 'cart', many: 'carts', last: 'last', lastColumn: 'Last seen' }}
        />
      </div>
    );
  }

  const delta = (now: number, before: number) => {
    const g = growthOf(now, before);
    if (!now && !before) return `none now or in the ${win.days} days before`;
    return g === null ? `new · nothing in the ${win.days} days before` : `${g >= 0 ? '▲' : '▼'} ${Math.abs(Math.round(g * 100))}% vs the ${win.days} days before (${formatNumber(before)})`;
  };
  const groupBars = (gs: { name: string; demand: number; growth: number | null }[]) => gs.map((g) => ({ label: g.name, value: Math.round(g.demand * 10) / 10 }));
  const growthFmt = (gs: { name: string; demand: number; growth: number | null }[]) => (v: number, i: number) =>
    `${fmtD(v)}${gs[i] ? ` · ${pctText(gs[i].growth)}` : ''}`;

  return (
    <div className="px-3 py-4 sm:px-6 sm:py-6 space-y-4 sm:space-y-6">
      {/* Heading */}
      <div className="flex flex-wrap items-end justify-between gap-3 animate-fade-in-up">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-ink-900 dark:text-white flex items-center gap-2">
            <Flame className="h-6 w-6 text-orange-500" /> Trending
          </h1>
          <p className="text-xs sm:text-sm text-ink-500 dark:text-white/55 mt-0.5">
            {isOnlineOnly() ? 'Online sales and abandoned carts together' : 'Online sales, store sales and abandoned carts together'} · {win.label}
            {filters.dateRange === 'full' ? ' (last 30 days with online orders and carts)' : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {local.kind && <Chip text={`Showing: ${KIND_LABEL[local.kind]}`} onClear={() => setLocal((l) => ({ ...l, kind: undefined }))} />}
          {local.cust && <Chip text={`Customer: ${local.custName}`} onClear={() => setLocal((l) => ({ ...l, cust: undefined, custName: undefined }))} />}
          <SegmentedToggle value={mix} onChange={(v) => setMix(v as Mix)} options={[['combined', 'Combined'], ['sales', 'Sales only'], ['carts', 'Carts only']]} />
        </div>
      </div>
      {((!storeReady && !isOnlineOnly()) || abState === 'none' || filters.state || filters.city || notes.length > 0) && (
        <p className="flex items-center gap-2 rounded-xl bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-200">
          <Info className="h-4 w-4 shrink-0" />
          {!storeReady && !isOnlineOnly() ? 'Store sales are still loading — they will be added in a moment. ' : ''}
          {abState === 'none' ? 'Abandoned carts could not be loaded, so carts are not counted. ' : ''}
          {filters.state || filters.city ? 'A place is picked: carts have no address, so only sales with that customer address are counted. ' : ''}
          {notes.length ? `Data check (now + before): ${notes.join(' · ')}.` : ''}
        </p>
      )}

      {/* KPIs */}
      <div className={`grid grid-cols-2 gap-3 sm:gap-4 ${isOnlineOnly() ? 'lg:grid-cols-4' : 'lg:grid-cols-5'}`}>
        <KPICard icon={Globe} label="Sold online" value={kp.online} format="number" suffix=" pc" gradientFrom="#8b5cf6" gradientTo="#6366f1" sublabel={delta(kp.online, kp.onlineB)} delay={0} animateKey={animateKey}
          onSelect={() => pickLocal({ kind: 'online' })} onOpen={() => open({}, { kind: 'online' }, 'Trending', 'Sold online')} active={local.kind === 'online'} />
        {!isOnlineOnly() && <KPICard icon={Store} label="Sold in store" value={kp.store} format="number" suffix=" pc" gradientFrom="#06b6d4" gradientTo="#0ea5e9" sublabel={storeReady ? delta(kp.store, kp.storeB) : 'loading…'} delay={0.05} animateKey={animateKey}
          onSelect={() => pickLocal({ kind: 'store' })} onOpen={() => open({}, { kind: 'store' }, 'Trending', 'Sold in store')} active={local.kind === 'store'} />}
        <KPICard icon={ShoppingCart} label="Left in carts" value={kp.cart} format="number" suffix=" pc" gradientFrom="#f43f5e" gradientTo="#f97316" sublabel={delta(kp.cart, kp.cartB)} delay={0.1} animateKey={animateKey}
          onSelect={() => pickLocal({ kind: 'cart' })} onOpen={() => open({}, { kind: 'cart' }, 'Trending', 'Left in carts')} active={local.kind === 'cart'} />
        <KPICard icon={TrendingUp} label="Sales value" value={kp.salesValue} format="currency" compact gradientFrom="#10b981" gradientTo="#22d3ee" sublabel={isOnlineOnly() ? 'online, paid' : 'online + store, paid'} delay={0.15} animateKey={animateKey}
          onOpen={() => open({}, {}, 'Trending', 'All products')} />
        <KPICard icon={Rocket} label="Rising products" value={kp.rising} format="number" gradientFrom="#f59e0b" gradientTo="#facc15" sublabel="up ≥25% or new" delay={0.2} animateKey={animateKey}
          onOpen={() => open({}, {}, 'Trending', 'All products')} />
      </div>

      {/* Top 10 bubbles */}
      <ChartCard
        title="Top 10 trending now"
        subtitle={`Bigger bubble = more demand · ${MIX_NOTE[mix]} · click a bubble to view it, double-click for stock & details`}
        icon={<Sparkles className="h-5 w-5 text-amber-500" />}
      >
        {tiles.length ? (
          <>
            <Bubbles items={tiles} animateKey={animateKey} onView={setSpot} />
            <div className="mt-3 flex flex-wrap justify-center gap-x-4 gap-y-1 text-[11px] text-ink-500 dark:text-white/55">
              {tiles.map((t, i) => (
                <button key={t.key} onClick={() => setSpot(i)} className="hover:text-ink-900 dark:hover:text-white">
                  <b className="text-ink-700 dark:text-white/80">{i + 1}.</b> {t.name} <span className="tabular-nums">({fmtD(Math.round(t.demand * 10) / 10)})</span>
                </button>
              ))}
            </div>
          </>
        ) : (
          <p className="py-16 text-center text-sm text-ink-500 dark:text-white/50">Nothing sold or left in carts in this period with these filters.</p>
        )}
      </ChartCard>

      {/* Mix + categories + collections */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6">
        <ChartCard title="Where the demand comes from" subtitle="Pieces · click to show one, double-click for its products" icon={<PieChart className="h-5 w-5 text-brand-500" />} delay={0.05}>
          <DonutChart
            data={mixData.map((x) => ({ label: KIND_LABEL[x.k], value: x.v, color: KIND_COLOR[x.k][0], color2: KIND_COLOR[x.k][1] }))}
            centerLabel="pieces" centerValue={mixData.reduce((a, x) => a + x.v, 0)} animateKey={animateKey}
            activeLabel={local.kind ? KIND_LABEL[local.kind] : undefined}
            onSelect={(i) => pickLocal({ kind: mixData[i].k })}
            onOpen={(i) => open({}, { kind: mixData[i].k }, 'Trending', KIND_LABEL[mixData[i].k])}
          />
        </ChartCard>
        <ChartCard title="Trending categories" subtitle="Demand · change vs before" icon={<Layers className="h-5 w-5 text-cyan-500" />} delay={0.1}>
          <HBarChart data={groupBars(cats)} valueFormatter={growthFmt(cats)} gradientFrom="#8b5cf6" gradientTo="#ec4899" animateKey={animateKey}
            activeLabel={filters.category !== 'All' ? filters.category : undefined}
            onSelect={(i) => cross('category', cats[i].name)} onOpen={(i) => open({ category: cats[i].name }, {}, 'Category', cats[i].name)} exportTitle="Trending categories" />
        </ChartCard>
        <ChartCard title="Trending collections" subtitle="Demand · change vs before" icon={<Gem className="h-5 w-5 text-pink-500" />} delay={0.15}>
          <HBarChart data={groupBars(colls)} valueFormatter={growthFmt(colls)} gradientFrom="#06b6d4" gradientTo="#10b981" animateKey={animateKey}
            activeLabel={filters.collection !== 'All' ? filters.collection : undefined}
            onSelect={(i) => cross('collection', colls[i].name)} onOpen={(i) => open({ collection: colls[i].name }, {}, 'Collection', colls[i].name)} exportTitle="Trending collections" />
        </ChartCard>
      </div>

      {/* Places + customers */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6">
        <ChartCard title="Top 5 trending states" subtitle={`Pieces sold online${isOnlineOnly() ? '' : ' + in store'} (customer address) · change vs before`} icon={<MapPin className="h-5 w-5 text-rose-500" />} delay={0.05}>
          {states.length ? (
            <HBarChart data={groupBars(states)} valueFormatter={growthFmt(states)} gradientFrom="#f43f5e" gradientTo="#f59e0b" animateKey={animateKey}
              activeLabel={filters.state} onSelect={(i) => cross('state', states[i].name)} onOpen={(i) => open({ state: states[i].name }, {}, 'State', states[i].name)} exportTitle="Top states" />
          ) : <Empty />}
        </ChartCard>
        <ChartCard title="Top 5 trending cities" subtitle={`Pieces sold online${isOnlineOnly() ? '' : ' + in store'} (customer address) · change vs before`} icon={<Building2 className="h-5 w-5 text-amber-500" />} delay={0.1}>
          {cities.length ? (
            <HBarChart data={groupBars(cities)} valueFormatter={growthFmt(cities)} gradientFrom="#6366f1" gradientTo="#06b6d4" animateKey={animateKey}
              activeLabel={filters.city} onSelect={(i) => cross('city', cities[i].name)} onOpen={(i) => open({ city: cities[i].name }, {}, 'City', cities[i].name)} exportTitle="Top cities" />
          ) : <Empty />}
        </ChartCard>
        <ChartCard title="Top 3 customers" subtitle="Most spent in this period · click to show only them, double-click for what they bought" icon={<Crown className="h-5 w-5 text-amber-400" />} delay={0.15}>
          <Customers list={custs} active={local.cust} onSelect={(c) => pickLocal({ cust: c.key, custName: c.name })} onOpen={(c) => open({}, { cust: c.key }, 'Customer', c.name)} />
        </ChartCard>
      </div>

      {/* Rising fastest */}
      <ChartCard title="Rising fastest" subtitle={`Biggest jump vs the ${win.days} days before (demand ≥ 2) · click a photo to view it`} icon={<ArrowUpRight className="h-5 w-5 text-emerald-500" />} delay={0.05}>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-3">
          {risers.map((t) => {
            const i = tiles.findIndex((x) => x.key === t.key);
            return (
              <button key={t.key} onClick={chartClickHandler(0, { onSelect: () => (i >= 0 ? setSpot(i) : openSkuDetail(t.sku)), onOpen: () => t.sku && openSkuDetail(t.sku, risers.map((r) => r.sku)) })}
                className="flex items-center gap-3 rounded-2xl border border-ink-200/60 dark:border-white/10 bg-white/60 dark:bg-white/[0.03] p-2.5 text-left transition-all hover:-translate-y-0.5 hover:shadow-glow">
                <Thumb src={t.image} className="h-16 w-16" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink-900 dark:text-white">{t.name}</p>
                  <p className="truncate text-[11px] text-ink-500 dark:text-white/50">{t.category} · {fmtD(t.prevDemand)} → {fmtD(t.demand)}</p>
                  <Spark values={t.weeks} />
                </div>
                <GrowthPill g={t.growth} />
              </button>
            );
          })}
          {!risers.length && <Empty />}
        </div>
      </ChartCard>

      {spot !== null && spotItems.length > 0 && (
        <Spotlight items={spotItems} index={Math.min(spot, spotItems.length - 1)} onIndex={setSpot} onClose={() => setSpot(null)} />
      )}
    </div>
  );

  function toSpot(t: TrendItem, i: number): SpotItem {
    return {
      key: t.key, sku: t.sku, name: t.name, image: t.image, url: t.url,
      subtitle: `#${i + 1} trending · ${t.category}${t.collection && t.collection !== 'Unmapped' ? ` · ${t.collection}` : ''}`,
      badge: t.isNew ? { text: 'NEW', from: '#f59e0b', to: '#f43f5e' } : t.rising ? { text: `▲ ${pctText(t.growth)}`, from: '#10b981', to: '#22d3ee' } : undefined,
      stats: [
        { label: 'Demand', value: fmtD(Math.round(t.demand * 10) / 10), tone: 'brand' },
        { label: 'Trend vs before', value: pctText(t.growth), tone: t.growth === null || t.growth >= 0 ? 'good' : 'bad' },
        { label: 'Sold online', value: `${formatNumber(t.online)} pc` },
        { label: 'Sold in store', value: `${formatNumber(t.store)} pc` },
        { label: 'Left in carts', value: `${formatNumber(t.cartUnits)} pc · ${t.carts} cart${t.carts === 1 ? '' : 's'}` },
        { label: 'Sales value', value: formatCurrency(t.salesValue) },
      ],
      bars: { values: t.weeks, label: `Demand per week · ${win!.label.split(' vs ')[0]}` },
      note: `${MIX_NOTE[mix]}. Before: ${fmtD(Math.round(t.prevDemand * 10) / 10)} in the ${win!.days} days before.`,
    };
  }
}

// ---------------------------------------------------------------------------
//  Bubbles: the top 10 products as round photos — bubble AREA follows demand
//  (twice the demand = twice the area), packed tightly around the #1.
// ---------------------------------------------------------------------------
interface Placed { x: number; y: number; r: number }

/** Greedy circle packing: each next circle goes to the free spot nearest the middle, touching two others. */
function pack(radii: number[], gap: number): Placed[] {
  const out: Placed[] = [];
  const free = (x: number, y: number, r: number) => out.every((c) => Math.hypot(c.x - x, c.y - y) >= c.r + r + gap - 1e-6);
  radii.forEach((r, i) => {
    if (i === 0) { out.push({ x: 0, y: 0, r }); return; }
    if (i === 1) { out.push({ x: out[0].r + r + gap, y: 0, r }); return; }
    let best: Placed | null = null;
    let bestD = Infinity;
    const consider = (x: number, y: number) => {
      if (!free(x, y, r)) return;
      const d = Math.hypot(x, y * 1.35); // a little wider than tall
      if (d < bestD) { bestD = d; best = { x, y, r }; }
    };
    for (let a = 0; a < out.length; a++) {
      const A = out[a];
      // touching A alone (a ring of spots)
      for (let k = 0; k < 24; k++) {
        const t = (k / 24) * Math.PI * 2;
        consider(A.x + Math.cos(t) * (A.r + r + gap), A.y + Math.sin(t) * (A.r + r + gap));
      }
      for (let b = a + 1; b < out.length; b++) {
        const B = out[b];
        const ra = A.r + r + gap, rb = B.r + r + gap;
        const dx = B.x - A.x, dy = B.y - A.y, d = Math.hypot(dx, dy);
        if (d === 0 || d > ra + rb || d < Math.abs(ra - rb)) continue;
        const l = (ra * ra - rb * rb + d * d) / (2 * d);
        const h = Math.sqrt(Math.max(0, ra * ra - l * l));
        const mx = A.x + (dx * l) / d, my = A.y + (dy * l) / d;
        consider(mx + (h * dy) / d, my - (h * dx) / d);
        consider(mx - (h * dy) / d, my + (h * dx) / d);
      }
    }
    out.push(best ?? { x: 0, y: out.reduce((m, c) => Math.max(m, c.y + c.r), 0) + r + gap, r });
  });
  return out;
}

const RING: [string, string][] = [
  ['#f59e0b', '#f43f5e'], ['#8b5cf6', '#06b6d4'], ['#10b981', '#06b6d4'], ['#ec4899', '#8b5cf6'], ['#3b82f6', '#22d3ee'],
  ['#f97316', '#facc15'], ['#14b8a6', '#84cc16'], ['#6366f1', '#ec4899'], ['#06b6d4', '#3b82f6'], ['#f43f5e', '#f59e0b'],
];

function Bubbles({ items, animateKey, onView }: { items: TrendItem[]; animateKey: string; onView: (i: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el); setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  const maxD = Math.max(...items.map((t) => t.demand), 0.0001);
  // area ∝ demand; smallest bubble at least 28% of the biggest's width so its photo still shows
  const radii = items.map((t) => Math.max(0.28, Math.sqrt(t.demand / maxD)) * 100);
  const placed = pack(radii, 6);
  const minX = Math.min(...placed.map((c) => c.x - c.r)), maxX = Math.max(...placed.map((c) => c.x + c.r));
  const minY = Math.min(...placed.map((c) => c.y - c.r)), maxY = Math.max(...placed.map((c) => c.y + c.r));
  const pad = 8;
  const maxH = w < 640 ? 520 : 560;
  const sc = w ? Math.min((w - pad * 2) / (maxX - minX), (maxH - pad * 2) / (maxY - minY)) : 0;
  const h = sc ? (maxY - minY) * sc + pad * 2 : 360;
  const offX = w ? (w - (maxX - minX) * sc) / 2 : 0;
  return (
    <div ref={ref} className="relative w-full" style={{ height: h }}>
      <style>{`@keyframes bubbleIn{0%{opacity:0;transform:scale(.3)}70%{opacity:1;transform:scale(1.06)}100%{opacity:1;transform:scale(1)}}@keyframes bubbleFloat{0%,100%{translate:0 0}50%{translate:0 -5px}}`}</style>
      {sc > 0 && items.map((t, i) => {
        const c = placed[i];
        const d = c.r * 2 * sc;
        const left = offX + (c.x - c.r - minX) * sc, top = pad + (c.y - c.r - minY) * sc;
        const [a, b] = RING[i % RING.length];
        const big = d >= 150, mid = d >= 95;
        return (
          <div key={`${animateKey}-${t.key}`} className="absolute" style={{ left, top, width: d, height: d, animation: `bubbleIn .7s cubic-bezier(.2,.9,.3,1.2) ${i * 0.07}s both, bubbleFloat ${5 + (i % 4)}s ease-in-out ${1 + i * 0.3}s infinite` }}>
            <button
              onClick={chartClickHandler(i, { onSelect: () => onView(i), onOpen: () => (t.sku ? openSkuDetail(t.sku, items.map((x) => x.sku).filter(Boolean)) : onView(i)) })}
              title={`#${i + 1} ${t.name} — ${t.online} online · ${t.store} store · ${t.cartUnits} in carts · click to view, double-click for stock & details`}
              className="group relative h-full w-full rounded-full p-[3px] shadow-xl transition-transform duration-300 hover:scale-[1.06] hover:z-10 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
              style={{ background: `linear-gradient(135deg, ${a}, ${b})`, boxShadow: `0 10px 30px -10px ${a}aa` }}
            >
              <span className="relative block h-full w-full overflow-hidden rounded-full bg-gradient-to-br from-white to-ink-100 dark:from-ink-800 dark:to-ink-900">
                <Gem className="absolute inset-0 m-auto h-1/3 w-1/3 text-brand-400/50" />
                {t.image && (
                  <img onError={hideBroken} src={shopifyImage(t.image, Math.min(800, Math.ceil(d * 2)))} alt={t.name} loading="lazy"
                    className="absolute inset-0 h-full w-full object-cover transition-transform duration-700 group-hover:scale-110" />
                )}
                <span className={`absolute inset-0 bg-gradient-to-t from-black/75 via-black/5 to-transparent transition-opacity ${mid ? '' : 'opacity-0 group-hover:opacity-100'}`} />
                {mid && (
                  <span className="absolute inset-x-0 bottom-[14%] px-[14%] text-center">
                    <span className={`font-semibold leading-tight text-white line-clamp-2 ${big ? 'text-sm' : 'text-[11px]'}`}>{t.name}</span>
                    <span className={`mt-0.5 block font-bold text-amber-300 ${big ? 'text-xs' : 'text-[10px]'}`}>{fmtD(Math.round(t.demand * 10) / 10)} demand · {pctText(t.growth)}</span>
                  </span>
                )}
              </span>
              <span className="absolute left-[8%] top-[8%] flex items-center justify-center rounded-full font-black text-white shadow-lg"
                style={{ background: `linear-gradient(135deg, ${a}, ${b})`, width: Math.max(22, d * 0.2), height: Math.max(22, d * 0.2), fontSize: Math.max(10, d * 0.08) }}>
                {i === 0 ? '🔥' : i + 1}
              </span>
            </button>
          </div>
        );
      })}
    </div>
  );
}

function Customers({ list, active, onSelect, onOpen }: { list: ReturnType<typeof topCustomers>; active?: string; onSelect: (c: ReturnType<typeof topCustomers>[number]) => void; onOpen: (c: ReturnType<typeof topCustomers>[number]) => void }) {
  if (!list.length) return <Empty />;
  const medal = ['linear-gradient(135deg,#f59e0b,#facc15)', 'linear-gradient(135deg,#94a3b8,#e2e8f0)', 'linear-gradient(135deg,#b45309,#f59e0b)'];
  return (
    <div className="space-y-2.5">
      {list.map((c, i) => (
        <button key={c.key} onClick={chartClickHandler(i, { onSelect: () => onSelect(c), onOpen: () => onOpen(c) })}
          className={`w-full rounded-2xl border p-3 text-left transition-all hover:-translate-y-0.5 hover:shadow-glow ${active === c.key ? 'border-brand-500 bg-brand-500/10' : active ? 'border-ink-200/60 dark:border-white/10 opacity-50' : 'border-ink-200/60 dark:border-white/10 bg-white/60 dark:bg-white/[0.03]'}`}>
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-black text-white shadow" style={{ background: medal[i] }}>{i + 1}</span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-ink-900 dark:text-white">{c.name}</p>
              <p className="truncate text-[11px] text-ink-500 dark:text-white/50">
                <span className={`mr-1 rounded px-1.5 py-px text-[9px] font-bold text-white ${c.channel === 'Online' ? 'bg-brand-500' : 'bg-cyan-500'}`}>{c.channel}</span>
                {[c.city, c.state].filter(Boolean).join(', ') || 'Address not known'}
              </p>
            </div>
            <div className="text-right">
              <p className="text-sm font-bold text-ink-900 dark:text-white">{formatCurrency(c.spend, true)}</p>
              <p className="text-[10px] text-ink-500 dark:text-white/50">{c.orders} {c.channel === 'Online' ? 'order' : 'bill'}{c.orders === 1 ? '' : 's'} · {c.units} pc</p>
            </div>
          </div>
          <div className="mt-2 flex gap-1.5">
            {c.products.slice(0, 5).map((p) => <Thumb key={p.key} src={p.image} className="h-10 w-10" title={`${p.name} × ${p.qty}`} />)}
          </div>
        </button>
      ))}
    </div>
  );
}

function Thumb({ src, className = '', title }: { src: string | null; className?: string; title?: string }) {
  return (
    <span className={`relative shrink-0 overflow-hidden rounded-xl bg-gradient-to-br from-brand-500/15 to-cyan-500/10 ${className}`} title={title}>
      <Gem className="absolute inset-0 m-auto h-5 w-5 text-brand-400/60" />
      {src && <img onError={hideBroken} src={shopifyImage(src, 160)} alt="" loading="lazy" className="relative h-full w-full object-cover" />}
    </span>
  );
}

function Spark({ values }: { values: number[] }) {
  const m = Math.max(1, ...values);
  return (
    <div className="mt-1 flex h-5 items-end gap-0.5">
      {values.map((v, i) => <span key={i} className="flex-1 rounded-sm bg-gradient-to-t from-emerald-500 to-cyan-400" style={{ height: `${Math.max(8, (v / m) * 100)}%` }} />)}
    </div>
  );
}

function GrowthPill({ g }: { g: number | null }) {
  const up = g === null || g >= 0;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={`inline-flex shrink-0 items-center gap-0.5 rounded-full px-2 py-1 text-xs font-bold ${up ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300' : 'bg-rose-500/15 text-rose-600 dark:text-rose-300'}`}>
      <Icon className="h-3.5 w-3.5" />{pctText(g)}
    </span>
  );
}

function Chip({ text, onClear }: { text: string; onClear: () => void }) {
  return (
    <button onClick={onClear} className="rounded-full bg-brand-500/15 px-3 py-1 text-xs font-medium text-brand-700 dark:text-brand-200 hover:bg-brand-500/25">{text} ✕</button>
  );
}

function Empty() {
  return <p className="py-10 text-center text-sm text-ink-500 dark:text-white/50">Nothing in this period.</p>;
}

