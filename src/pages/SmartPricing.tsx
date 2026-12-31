import { useEffect, useMemo, useState } from 'react';
import {
  BadgeIndianRupee, TrendingDown, ShoppingCart, PackageSearch, Loader2, Info, Percent, IndianRupee,
  BarChart3, PieChart, Layers, Gem, Search, ArrowRight, Sparkles, Archive, Snail, Boxes, Tag, Store,
} from 'lucide-react';

import type { Filters } from '@/lib/types';
import { KPICard } from '@/components/KPICard';
import { ChartCard } from '@/components/ChartCard';
import { HBarChart } from '@/components/charts/HBarChart';
import { DonutChart } from '@/components/charts/DonutChart';
import { SkuGallery } from '@/components/SkuGallery';
import { SingleSelect } from '@/components/SingleSelect';
import { Spotlight, hideBroken, type SpotItem } from '@/components/Spotlight';
import { openSkuDetail } from '@/components/StockDetail';
import { formatCurrency, formatNumber } from '@/lib/format';
import { chartClickHandler } from '@/lib/clickIntent';
import { useExportTable, round } from '@/lib/excelExport';
import { shopifyImage, periodRange, type GalleryItem, type SkuGalleryData } from '@/lib/analytics';
import { useStock, type StockItem } from '@/lib/stock';
import { loadAbandoned, type AbandonedData } from '@/lib/abandoned';
import { periodLabel } from '@/pages/Overview';
import { collectDemand, sourceSpans, coverageNotes, ymdOf } from '@/lib/demand';
import { PRICE_BANDS, bandIndex } from '@/lib/priceBands';
import {
  smartPricing, currentPrices, bandConversion, plural, ACTIONS, ACTION_LABEL, ACTION_COLOR, GROUPS, GROUP_LABEL, GROUP_COLOR, SLOW_DAYS,
  STATUSES, STATUS_LABEL, STATUS_COLOR, OVERSTOCK_PCS, OVERSTOCK_DAYS, DROP_MIN, DROP_MAX, DISC_MIN, DISC_MAX, BASE_MARGIN,
  type BaseLookup, type PriceAction, type PriceRow, type CategoryPrice, type PriceGroup, type PriceStatus,
} from '@/lib/smartPricing';
import { SaleTag } from '@/components/SaleTag';
import { ZoomImg } from '@/components/ZoomImg';

interface Props {
  filters: Filters;
  onCrossFilter: (patch: Partial<Filters>) => void;
  storeReady: boolean;
}

interface Local { action?: PriceAction; band?: string; group?: PriceGroup; status?: PriceStatus; vendor?: string; category?: string; collection?: string }
interface GalleryState { patch: Partial<Filters>; local: Local; title: string; value: string }

const GROUP_ICON: Record<PriceGroup, typeof Archive> = { carts: ShoppingCart, dead: Archive, slow: Snail };
const ICON: Record<PriceAction, typeof TrendingDown> = { drop: TrendingDown, discount: Percent };
const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
const nice = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const pct = (v: number | null) => (v === null ? '—' : `${Math.round(v * 100)}%`);
const avg = (l: PriceRow[]) => { const c = l.filter((r) => !r.held); return c.length ? c.reduce((a, r) => a + r.pct, 0) / c.length : 0; };
const matches = (r: PriceRow, l: Local, skip?: keyof Local) =>
  (skip === 'action' || !l.action || r.action === l.action)
  && (skip === 'group' || !l.group || r.groups.includes(l.group))
  && (skip === 'status' || !l.status || r.status === l.status)
  && (skip === 'band' || !l.band || PRICE_BANDS[bandIndex(r.price)]?.key === l.band)
  && (skip === 'vendor' || !l.vendor || r.vendor === l.vendor)
  && (skip === 'category' || !l.category || r.category === l.category)
  && (skip === 'collection' || !l.collection || r.collection === l.collection);

export function SmartPricing({ filters, onCrossFilter, storeReady }: Props) {
  const [ab, setAb] = useState<AbandonedData | null>(null);
  const [abState, setAbState] = useState<'loading' | 'ready' | 'none'>('loading');
  useEffect(() => { loadAbandoned().then((d) => { setAb(d); setAbState('ready'); }).catch(() => setAbState('none')); }, []);
  const { data: stock, error: stockError } = useStock();
  const asOf = stock?.meta?.sales_as_of ?? '';
  // Every SKU of the Base Price file (also SKUs that are not on the stock list)
  const [baseFile, setBaseFile] = useState<Map<string, number> | null>(null);
  useEffect(() => {
    fetch('/api/base-prices', { credentials: 'same-origin', cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setBaseFile(new Map(Object.entries((d?.prices ?? {}) as Record<string, number>).map(([k, v]) => [k.toUpperCase(), Number(v)]))))
      .catch(() => setBaseFile(new Map()));
  }, []);
  // Base price per SKU (Base Price folder); a SKU without one gets the average
  // of its category + collection, else of its category
  const baseOf = useMemo<BaseLookup>(() => {
    const bySku = new Map<string, number>();
    const cc = new Map<string, [number, number]>(), c1 = new Map<string, [number, number]>();
    const addTo = (m: Map<string, [number, number]>, k: string, v: number) => { const x = m.get(k) ?? [0, 0]; x[0] += v; x[1] += 1; m.set(k, x); };
    for (const i of stock?.items ?? []) {
      if (!i.baseCost) continue;
      bySku.set(i.sku.toUpperCase(), i.baseCost);
      addTo(cc, `${i.category}|${i.collection}`, i.baseCost);
      addTo(c1, i.category, i.baseCost);
    }
    return (sku, category, collection) => {
      const own = sku ? (baseFile?.get(sku.toUpperCase()) || bySku.get(sku.toUpperCase())) : undefined;
      if (own) return { base: own, from: 'file', note: 'Base Price file' };
      const a = cc.get(`${category}|${collection}`);
      if (a) return { base: a[0] / a[1], from: 'avg', note: `average of ${a[1]} ${category} · ${collection}` };
      const b = c1.get(category);
      if (b) return { base: b[0] / b[1], from: 'avg', note: `average of ${b[1]} ${category} (no ${collection} with a base price)` };
      return null;
    };
  }, [stock, baseFile]);

  const [local, setLocal] = useState<Local>({});
  const [query, setQuery] = useState('');
  const [spot, setSpot] = useState<number | null>(null);
  const [gal, setGal] = useState<GalleryState | null>(null);
  useEffect(() => { document.querySelector('main')?.scrollTo({ top: 0 }); }, [gal]);

  const ready = abState !== 'loading';
  const opts = useMemo(() => ({ abandoned: ab, storeReady }), [ab, storeReady]);
  // Conversion compares online sales with carts, so only days that have BOTH
  // count (online alone when there are no carts).
  const span = useMemo(() => {
    if (!ready) return null;
    const sp = sourceSpans(opts);
    const both = [sp.online, sp.cart].filter(Boolean) as { start: string; end: string }[];
    const all = [sp.online, sp.store, sp.cart].filter(Boolean) as { start: string; end: string }[];
    const today = ymdOf(new Date());
    const ds = all.length ? all.map((x) => x.start).sort()[0] : today;
    const de = all.length ? all.map((x) => x.end).sort().reverse()[0] : today;
    const cs = both.length ? both.map((x) => x.start).sort().reverse()[0] : ds;
    const ce = both.length ? both.map((x) => x.end).sort()[0] : de;
    const r = periodRange(filters);
    const ps = filters.dateRange === 'full' ? cs : ymdOf(r.start);
    const pe = filters.dateRange === 'full' ? ce : ymdOf(r.end);
    const s = ps < cs ? cs : ps, e = pe > ce ? ce : pe;
    return { ds, de, s, e, cs, ce, clipped: s !== ps || e !== pe, notes: coverageNotes(sp, s, e).filter((n) => n.startsWith('Store')) };
  }, [ready, filters, opts]);

  // Price now of every product (all dates, no filters)
  const prices = useMemo(() => {
    if (!span) return new Map<string, { price: number; from: string }>();
    const all: Filters = { ...filters, dateRange: 'full', category: 'All', collection: 'All', brand: 'All', gender: 'All', vendor: 'All', channel: 'All', paymentMode: 'All', deliveryPartner: 'All', state: undefined, city: undefined };
    const mrp = (sku: string) => stock?.bySku.get(sku)?.mrp || undefined;
    return currentPrices(collectDemand(all, span.ds, span.de, opts), mrp);
  }, [span, opts, stock]); // eslint-disable-line react-hooks/exhaustive-deps

  const eventsFor = (f: Filters) => (span && span.e >= span.s ? collectDemand(f, span.s, span.e, opts) : []);
  // Stock (all places) for the same product filters — dead / low-selling stock
  const stockFor = (f: Filters): StockItem[] => (stock?.items ?? []).filter((i) => i.available > 0
    && (f.category === 'All' || i.category === f.category) && (f.collection === 'All' || i.collection === f.collection)
    && (!f.brand || f.brand === 'All' || (i.brand || '').toLowerCase() === f.brand.toLowerCase()) && (!f.vendor || f.vendor === 'All' || i.vendor === f.vendor));
  const events = useMemo(() => eventsFor(filters), [span, filters, opts]); // eslint-disable-line react-hooks/exhaustive-deps
  const res = useMemo(() => smartPricing(events, prices, stockFor(filters), asOf, baseOf), [events, prices, stock, filters, asOf, baseOf]); // eslint-disable-line react-hooks/exhaustive-deps
  // Category chart keeps every category when one is picked
  const allCats = useMemo(() => (filters.category !== 'All' ? smartPricing(eventsFor({ ...filters, category: 'All' }), prices).cats : res.cats), [res, span, filters, opts, prices]); // eslint-disable-line react-hooks/exhaustive-deps
  const bands = useMemo(() => bandConversion(events, prices), [events, prices]);

  const k = useMemo(() => {
    const g = (x: PriceGroup) => res.rows.filter((r) => r.groups.includes(x));
    const carts = g('carts'), dead = g('dead'), slow = g('slow');
    const drops = res.rows.filter((r) => r.action === 'drop'), discs = res.rows.filter((r) => r.action === 'discount');
    const sum = (l: PriceRow[], f: (r: PriceRow) => number) => l.reduce((a, r) => a + f(r), 0);
    return {
      carts: carts.length, cartValue: sum(carts, (r) => r.cartValue), cartUnits: sum(carts, (r) => r.cartUnits),
      dead: dead.length, deadValue: sum(dead, (r) => r.stockValue), deadPcs: sum(dead, (r) => r.available ?? 0), never: dead.filter((r) => !r.everSold).length,
      slow: slow.length, slowValue: sum(slow, (r) => r.stockValue), worst: slow.filter((r) => (r.daysLeft ?? 0) > SLOW_DAYS).length,
      drops: drops.length, dropAvg: avg(drops), dropStock: sum(drops, (r) => (r.available ?? 0) * r.suggested),
      discs: discs.length, discAvg: avg(discs), extra: sum(discs, (r) => r.extraValue), extraUnits: sum(discs, (r) => r.extraUnits),
      held: res.rows.filter((r) => r.held).length, under: res.rows.filter((r) => r.underFloor).length,
      noBase: res.rows.filter((r) => r.base === null).length, avgBase: res.rows.filter((r) => r.baseFrom === 'avg').length,
    };
  }, [res]);

  // Counts for chips / donut: every other pick applies, not their own
  const countBy = <T extends string>(keys: T[], dim: keyof Local, test: (r: PriceRow, k: T) => boolean) =>
    Object.fromEntries(keys.map((x) => [x, res.rows.filter((r) => matches(r, local, dim) && test(r, x)).length])) as Record<T, number>;
  const statusCounts = useMemo(() => countBy(STATUSES, 'status', (r, s) => r.status === s), [res, local]); // eslint-disable-line react-hooks/exhaustive-deps
  const actionCounts = useMemo(() => countBy(ACTIONS, 'action', (r, a) => r.action === a), [res, local]); // eslint-disable-line react-hooks/exhaustive-deps
  const groupCounts = useMemo(() => countBy(GROUPS, 'group', (r, g) => r.groups.includes(g)), [res, local]); // eslint-disable-line react-hooks/exhaustive-deps
  const allCount = useMemo(() => res.rows.filter((r) => matches(r, local, 'group')).length, [res, local]);
  // Vendor / category / collection dropdowns: the values of the products the
  // other picks leave, most products first (each dropdown ignores its own pick)
  const optionsFor = (dim: 'vendor' | 'category' | 'collection') => {
    const m = new Map<string, number>();
    for (const r of res.rows) if (matches(r, local, dim)) { const v = r[dim] || 'Not specified'; m.set(v, (m.get(v) ?? 0) + 1); }
    const list = [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([value, count]) => ({ value, count }));
    const cur = local[dim];
    if (cur && !m.has(cur)) list.unshift({ value: cur, count: 0 });
    return { list, total: [...m.values()].reduce((a, b) => a + b, 0) };
  };
  const vendorOpts = useMemo(() => optionsFor('vendor'), [res, local]); // eslint-disable-line react-hooks/exhaustive-deps
  const categoryOpts = useMemo(() => optionsFor('category'), [res, local]); // eslint-disable-line react-hooks/exhaustive-deps
  const collectionOpts = useMemo(() => optionsFor('collection'), [res, local]); // eslint-disable-line react-hooks/exhaustive-deps

  // Money at stake (stock + carts at price now) by category
  const stakeByCat = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of res.rows) if (matches(r, local)) m.set(r.category, (m.get(r.category) ?? 0) + r.atStake);
    return [...m.entries()].map(([label, value]) => ({ label, value })).filter((x) => x.value > 0).sort((a, b) => b.value - a.value).slice(0, 10);
  }, [res, local]);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return res.rows.filter((r) => matches(r, local) && (!q || r.name.toLowerCase().includes(q) || r.sku.toLowerCase().includes(q)));
  }, [res, local, query]);
  const shown = list.slice(0, 60);
  const spotItems = useMemo<SpotItem[]>(() => shown.map(toSpot), [shown]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- double click: product page ----
  const open = (patch: Partial<Filters>, l: Local, title: string, value: string) => setGal({ patch, local: l, title, value });
  const galData = useMemo<SkuGalleryData | null>(() => {
    if (!gal) return null;
    const gf = { ...filters, ...gal.patch };
    const rows = smartPricing(eventsFor(gf), prices, stockFor(gf), asOf, baseOf).rows.filter((r) => matches(r, gal.local));
    const items: GalleryItem[] = rows.map((r) => ({
      sku: r.sku || r.name, name: r.name, vendor: r.vendor, gender: '', onlineTitle: r.name, category: r.category, collection: r.collection,
      qty: r.sold, revenue: r.salesValue, orders: r.carts, lastSold: r.lastSale || r.lastCart || r.stockLastSale || '', image: r.image, productUrl: r.url,
    }));
    return { items, totalQty: items.reduce((a, i) => a + i.qty, 0), totalRevenue: items.reduce((a, i) => a + i.revenue, 0), imagesFound: items.filter((i) => i.image).length };
  }, [gal, filters, prices, span, opts, stock, asOf, baseOf]); // eslint-disable-line react-hooks/exhaustive-deps

  // Excel: every product on the page, not just the open tab
  useExportTable(res.rows.map((r) => ({
    SKU: r.sku, Product: r.name, Category: r.category, Vendor: r.vendor, Status: STATUS_LABEL[r.status], 'Why it is here': r.groups.map((g) => GROUP_LABEL[g]).join(', '),
    Suggestion: ACTION_LABEL[r.action], '% off': round(r.pct * 100), 'Price now (₹)': round(r.price), 'Price from': r.priceFrom,
    [`New price / price after discount (₹)`]: round(r.suggested), 'Change (₹)': round(r.change),
    'Base price (₹)': r.base !== null ? round(r.base) : '', 'Base price from': r.baseFrom === 'file' ? 'Base Price file' : r.baseFrom === 'avg' ? r.baseNote : 'none',
    'Lowest allowed price: base + ₹1,000 (₹)': r.floor !== null ? round(r.floor) : '',
    'Over base after suggestion (₹)': r.base !== null ? round(r.suggested - r.base) : '', 'Held by base floor': r.held ? (r.underFloor ? 'Yes — price now under base + ₹1,000' : 'Yes') : '',
    'Category sells at (₹)': r.catSell ? round(r.catSell) : '', 'Category top price (90%) (₹)': r.catHigh ? round(r.catHigh) : '',
    'Sold online (pc)': r.online, 'Sold in store (pc)': r.store, 'Left in carts (pc)': r.cartUnits, Carts: r.carts,
    'Conversion %': r.conv === null ? '' : round(r.conv * 100), 'Category conversion %': r.catConv === null ? '' : round(r.catConv * 100),
    'In stock (pc)': r.available ?? '', 'Stock value at price now (₹)': r.stockValue ? round(r.stockValue) : '', 'Sold last 90 days (pc)': r.sold90 ?? '',
    'Days of stock': r.daysLeft === null ? '' : Math.round(r.daysLeft), 'Last sale': r.stockLastSale || r.lastSale || '',
    'Possible extra sales (pc)': r.extraUnits || '', 'Possible extra sales (₹)': r.extraValue ? round(r.extraValue) : '', Confidence: r.confidence,
    Factors: r.factors.map((f) => (f.pts ? `${f.label} (${f.pts > 0 ? '+' : ''}${f.pts})` : f.label)).join(' · '), Why: r.reason,
  })), { title: 'Price suggestions' });

  const animateKey = JSON.stringify([filters, local, ready, storeReady, !!stock]);
  const pickLocal = (patch: Local) => {
    const key = Object.keys(patch)[0] as keyof Local;
    setLocal((l) => (l[key] === patch[key] ? { ...l, [key]: undefined } : { ...l, ...patch }));
  };

  if (!ready || !span) {
    return <div className="flex flex-col items-center justify-center gap-3 py-24"><Loader2 className="h-9 w-9 animate-spin text-brand-500" /><p className="text-sm text-ink-500 dark:text-white/60">Working out prices…</p></div>;
  }
  if (gal && galData) {
    return (
      <div className="px-3 py-4 sm:px-6 sm:py-6">
        <SkuGallery
          title={gal.title} value={gal.value}
          note="online + store sales, with carts each product was left in"
          gallery={galData} periodLabel={periodLabel({ ...filters, ...gal.patch })}
          onBack={() => setGal(null)} backLabel="Back to Smart Pricing" stockSource="all"
          words={{ units: 'Pieces sold', value: 'Sales value', most: 'Most sold', tag: 'sold', one: 'cart', many: 'carts', last: 'last', lastColumn: 'Last sold / in a cart' }}
        />
      </div>
    );
  }

  const catName = filters.category !== 'All' ? filters.category : '';
  const donut = STATUSES.filter((s) => statusCounts[s] > 0).map((s) => ({ s, label: STATUS_LABEL[s], value: statusCounts[s], color: STATUS_COLOR[s][0], color2: STATUS_COLOR[s][1] }));
  const chip = (on: boolean, c: [string, string]) => ({
    className: `inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-all ${on ? 'text-white shadow' : 'bg-ink-100 dark:bg-white/5 text-ink-600 dark:text-white/60 hover:bg-ink-200 dark:hover:bg-white/10'}`,
    style: on ? { background: `linear-gradient(135deg, ${c[0]}, ${c[1]})` } : undefined,
  });

  return (
    <div className="px-3 py-4 sm:px-6 sm:py-6 space-y-4 sm:space-y-6">
      {/* Heading */}
      <div className="flex flex-wrap items-end justify-between gap-3 animate-fade-in-up">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-ink-900 dark:text-white flex items-center gap-2">
            <BadgeIndianRupee className="h-6 w-6 text-emerald-500" /> Smart Pricing
          </h1>
          <p className="text-xs sm:text-sm text-ink-500 dark:text-white/55 mt-0.5">
            A price drop for what doesn't sell, a discount for what sells too little — products mostly left in carts, dead stock and low sellers · {periodLabel(filters)}
          </p>
        </div>
      </div>
      <p className="flex items-start gap-2 rounded-xl bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
        <Info className="h-4 w-4 mt-px shrink-0" />
        <span>
          Suggestions come from sales, carts and stock — check metal weight, making cost and margin before changing a price.
          {span && span.e >= span.s ? ` Sales and carts over ${nice(span.s)} – ${nice(span.e)}${span.clipped ? ' — the days that have both online orders and abandoned-cart data' : ''}.` : ''}
          {span && span.e < span.s ? ' The picked period has no days with both online orders and cart data.' : ''}
          {span?.notes.length ? ` ${span.notes.join(' · ')}.` : ''}
          {!storeReady ? ' Store sales are still loading.' : ''}
          {abState === 'none' ? ' Abandoned carts could not be loaded, so cart products are not shown.' : ''}
          {filters.state || filters.city ? ' A place is picked: carts have no address, so they are left out.' : ''}
          {stockError ? ' The stock files could not be loaded, so dead and low-selling stock is not shown.' : !stock ? ' Stock is still loading — dead and low-selling stock will appear in a moment.' : ''}
          {stock && filters.gender && filters.gender !== 'All' ? ' The stock files have no gender, so dead and low-selling stock ignores the gender filter.' : ''}
          {stock ? ` No suggested price goes under the base price + ${inr(BASE_MARGIN)}${k.avgBase ? ` (${formatNumber(k.avgBase)} products have no base price of their own and use their category + collection average)` : ''}.` : ''}
          {k.held ? ` ${formatNumber(k.held)} products are held at their price because a cut would break that floor${k.under ? ` — ${formatNumber(k.under)} of them are already priced under base + ${inr(BASE_MARGIN)}: check those prices` : ''}.` : ''}
          {stock && k.noBase ? ` ${formatNumber(k.noBase)} products have no base price at all (not even for their category) — no floor applied to them.` : ''}
        </span>
      </p>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
        <KPICard icon={ShoppingCart} label={GROUP_LABEL.carts} value={k.carts} format="number" gradientFrom={GROUP_COLOR.carts[0]} gradientTo={GROUP_COLOR.carts[1]}
          sublabel={`${formatNumber(k.cartUnits)} pc left in carts · ${formatCurrency(k.cartValue, true)}`} delay={0} animateKey={animateKey}
          onSelect={() => pickLocal({ group: 'carts' })} onOpen={() => open({}, { group: 'carts' }, 'Smart Pricing', GROUP_LABEL.carts)} active={local.group === 'carts'} />
        <KPICard icon={Archive} label={GROUP_LABEL.dead} value={k.dead} format="number" gradientFrom={GROUP_COLOR.dead[0]} gradientTo={GROUP_COLOR.dead[1]}
          sublabel={`${formatNumber(k.deadPcs)} pc · ${formatCurrency(k.deadValue, true)} · ${formatNumber(k.never)} never sold`} delay={0.05} animateKey={animateKey}
          onSelect={() => pickLocal({ group: 'dead' })} onOpen={() => open({}, { group: 'dead' }, 'Smart Pricing', GROUP_LABEL.dead)} active={local.group === 'dead'} />
        <KPICard icon={Snail} label={GROUP_LABEL.slow} value={k.slow} format="number" gradientFrom={GROUP_COLOR.slow[0]} gradientTo={GROUP_COLOR.slow[1]}
          sublabel={`${formatNumber(k.worst)} worst selling · ${formatNumber(k.slow - k.worst)} overstocked · ${formatCurrency(k.slowValue, true)}`} delay={0.1} animateKey={animateKey}
          onSelect={() => pickLocal({ group: 'slow' })} onOpen={() => open({}, { group: 'slow' }, 'Smart Pricing', GROUP_LABEL.slow)} active={local.group === 'slow'} />
        <KPICard icon={TrendingDown} label="Price drops" value={k.drops} format="number" gradientFrom={ACTION_COLOR.drop[0]} gradientTo={ACTION_COLOR.drop[1]}
          sublabel={`avg ${pct(k.dropAvg)} lower · ${formatCurrency(k.dropStock, true)} of stock at the new price · never under base + ${inr(BASE_MARGIN)}`} delay={0.15} animateKey={animateKey}
          onSelect={() => pickLocal({ action: 'drop' })} onOpen={() => open({}, { action: 'drop' }, 'Smart Pricing', ACTION_LABEL.drop)} active={local.action === 'drop'} />
        <KPICard icon={Percent} label="Discounts" value={k.discs} format="number" gradientFrom={ACTION_COLOR.discount[0]} gradientTo={ACTION_COLOR.discount[1]}
          sublabel={`avg ${pct(k.discAvg)} off${k.extra ? ` · ≈ ${formatCurrency(k.extra, true)} possible extra sales (${formatNumber(k.extraUnits)} pc)` : ''}`} delay={0.2} animateKey={animateKey}
          onSelect={() => pickLocal({ action: 'discount' })} onOpen={() => open({}, { action: 'discount' }, 'Smart Pricing', ACTION_LABEL.discount)} active={local.action === 'discount'} />
      </div>

      {/* Category price check + what's wrong */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6">
        <ChartCard className="lg:col-span-2" title="Selling price vs cart price by category"
          subtitle="● where most pieces sell (middle price) · ● where carts are left · click to filter, double-click for products"
          icon={<Layers className="h-5 w-5 text-brand-500" />}>
          <Dumbbell cats={allCats.slice(0, 12)} active={catName} animateKey={animateKey}
            onSelect={(c) => onCrossFilter({ category: c === catName ? 'All' : c })} onOpen={(c) => open({ category: c }, {}, 'Category', c)} />
        </ChartCard>
        <ChartCard title="What's wrong" subtitle="Products by status · click to list them, double-click for photos" icon={<PieChart className="h-5 w-5 text-pink-500" />} delay={0.05}>
          {donut.length ? (
            <DonutChart data={donut} centerLabel="products" centerValue={donut.reduce((a, d) => a + d.value, 0)} animateKey={animateKey}
              activeLabel={local.status ? STATUS_LABEL[local.status] : undefined}
              onSelect={(i) => pickLocal({ status: donut[i].s })} onOpen={(i) => open({}, { ...local, status: donut[i].s }, 'Smart Pricing', donut[i].label)} />
          ) : <Empty />}
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
        <ChartCard title={`Conversion by price${catName ? ` · ${catName}` : ''}`}
          subtitle="Pieces sold online ÷ (sold + left in carts), by price now · click to list that price range, double-click for photos"
          icon={<BarChart3 className="h-5 w-5 text-cyan-500" />} delay={0.05}>
          {bands.length ? (
            <HBarChart
              data={bands.map((b) => ({ label: b.label, value: b.conv === null ? 0 : Math.round(b.conv * 1000) / 10 }))}
              valueFormatter={(v, i) => `${v}% · ${bands[i].online} sold / ${bands[i].cartUnits} in carts`}
              max={100} gradientFrom="#06b6d4" gradientTo="#8b5cf6" animateKey={animateKey}
              activeLabel={local.band ? PRICE_BANDS.find((b) => b.key === local.band)?.label : undefined}
              onSelect={(i) => pickLocal({ band: bands[i].key })} onOpen={(i) => open({}, { band: bands[i].key }, 'Price', bands[i].label)} exportTitle="Conversion by price" />
          ) : <Empty />}
        </ChartCard>
        <ChartCard title="Where the money is stuck" subtitle="Stock + cart value at price now of the products listed, by category · click to filter, double-click for photos"
          icon={<IndianRupee className="h-5 w-5 text-rose-500" />} delay={0.1}>
          {stakeByCat.length ? (
            <HBarChart data={stakeByCat} valueFormat="currency" share gradientFrom="#f43f5e" gradientTo="#f59e0b" animateKey={animateKey}
              activeLabel={catName || undefined}
              onSelect={(i) => onCrossFilter({ category: stakeByCat[i].label === catName ? 'All' : stakeByCat[i].label })}
              onOpen={(i) => open({ category: stakeByCat[i].label }, local, 'Smart Pricing', stakeByCat[i].label)} exportTitle="Money stuck by category" />
          ) : <Empty />}
        </ChartCard>
      </div>

      {/* Suggestions list */}
      <ChartCard title="Price suggestions" subtitle="Biggest money first · click a photo to view it, double-click for stock & details" icon={<Sparkles className="h-5 w-5 text-amber-500" />}
        actions={
          <div className="flex flex-wrap items-center gap-2">
          <SingleSelect label="Vendor" allLabel="vendors" icon={Store} options={vendorOpts.list} totalCount={vendorOpts.total}
            value={local.vendor} onChange={(v) => setLocal((l) => ({ ...l, vendor: v }))} />
          <SingleSelect label="Category" allLabel="categories" icon={Layers} options={categoryOpts.list} totalCount={categoryOpts.total}
            value={local.category} onChange={(v) => setLocal((l) => ({ ...l, category: v }))} />
          <SingleSelect label="Collection" allLabel="collections" icon={Gem} options={collectionOpts.list} totalCount={collectionOpts.total}
            value={local.collection} onChange={(v) => setLocal((l) => ({ ...l, collection: v }))} />
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search product or SKU"
              className="w-48 rounded-lg border border-ink-200 dark:border-white/10 bg-white/70 dark:bg-white/5 py-1.5 pl-8 pr-2 text-xs text-ink-800 dark:text-white placeholder:text-ink-400 focus:outline-none focus:ring-2 focus:ring-brand-500/40" />
          </div>
          </div>
        }>
        <div className="mb-2 flex flex-wrap gap-2">
          <button onClick={() => setLocal((l) => ({ ...l, group: undefined }))} {...chip(!local.group, ['#8b5cf6', '#22d3ee'])}>
            <Boxes className="h-3.5 w-3.5" /> All <span className="opacity-80">{allCount}</span>
          </button>
          {GROUPS.map((g) => {
            const Icon = GROUP_ICON[g];
            return (
              <button key={g} onClick={() => pickLocal({ group: g })} {...chip(local.group === g, GROUP_COLOR[g])}>
                <Icon className="h-3.5 w-3.5" /> {GROUP_LABEL[g]} <span className="opacity-80">{groupCounts[g]}</span>
              </button>
            );
          })}
          <span className="mx-1 w-px self-stretch bg-ink-200 dark:bg-white/10" />
          {ACTIONS.map((a) => {
            const Icon = ICON[a];
            return (
              <button key={a} onClick={() => pickLocal({ action: a })} {...chip(local.action === a, ACTION_COLOR[a])}>
                <Icon className="h-3.5 w-3.5" /> {ACTION_LABEL[a]} <span className="opacity-80">{actionCounts[a]}</span>
              </button>
            );
          })}
        </div>
        <div className="mb-4 flex flex-wrap gap-2">
          {STATUSES.filter((s) => statusCounts[s] > 0 || local.status === s).map((s) => (
            <button key={s} onClick={() => pickLocal({ status: s })} {...chip(local.status === s, STATUS_COLOR[s])}>
              <Tag className="h-3.5 w-3.5" /> {STATUS_LABEL[s]} <span className="opacity-80">{statusCounts[s]}</span>
            </button>
          ))}
          {local.band && (
            <button onClick={() => setLocal((l) => ({ ...l, band: undefined }))} className="rounded-xl bg-brand-500/15 px-3 py-1.5 text-xs font-medium text-brand-700 dark:text-brand-200">
              Price {PRICE_BANDS.find((b) => b.key === local.band)?.label} ✕
            </button>
          )}
        </div>
        {shown.length ? (
          <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-3">
            {shown.map((r, i) => <SuggestionCard key={r.key} r={r} i={i} onView={setSpot} list={shown} />)}
          </div>
        ) : <Empty text="Nothing here for this period and filters." />}
        {list.length > shown.length && <p className="mt-3 text-center text-xs text-ink-500 dark:text-white/50">Showing the first {shown.length} of {formatNumber(list.length)} — the Excel export has all of them.</p>}
      </ChartCard>

      <HowItWorks />

      {spot !== null && spotItems.length > 0 && (
        <Spotlight items={spotItems} index={Math.min(spot, spotItems.length - 1)} onIndex={setSpot} onClose={() => setSpot(null)} />
      )}
    </div>
  );

  function toSpot(r: PriceRow): SpotItem {
    return {
      key: r.key, sku: r.sku, name: r.name, image: r.image, url: r.url,
      subtitle: `${STATUS_LABEL[r.status]} · ${r.groups.map((g) => GROUP_LABEL[g]).join(' · ')} · ${r.category}`,
      badge: { text: r.action === 'drop' ? `${inr(r.price)} → ${inr(r.suggested)}` : `${pct(r.pct)} off → ${inr(r.suggested)}`, from: ACTION_COLOR[r.action][0], to: ACTION_COLOR[r.action][1] },
      stats: [
        { label: 'Price now', value: inr(r.price) },
        { label: r.action === 'drop' ? 'New price' : 'After discount', value: `${inr(r.suggested)} (${pct(r.pct)} ${r.action === 'drop' ? 'lower' : 'off'})`, tone: 'bad' },
        { label: `${r.category} sell at`, value: r.catSell ? `${inr(r.catSell)} · top ${r.catHigh ? inr(r.catHigh) : '—'}` : '—' },
        { label: 'Sold', value: `${r.online} online · ${r.store} store` },
        { label: 'Left in carts', value: `${r.cartUnits} pc · ${r.carts} cart${r.carts === 1 ? '' : 's'}` },
        { label: 'Conversion', value: `${pct(r.conv)} (${r.category} ${pct(r.catConv)})` },
        ...(r.available !== null ? [
          { label: 'In stock', value: `${r.available} pc · ${inr(r.stockValue)}` },
          { label: 'Last sale', value: r.stockLastSale ? nice(r.stockLastSale) : 'never sold' },
        ] : []),
      ],
      note: `${r.reason} (Price now = ${r.priceFrom}.)`,
    };
  }
}

// ---------------------------------------------------------------------------
//  Dumbbell: per category, the selling price (middle price of pieces sold)
//  and the cart price (middle price of pieces left in carts).
// ---------------------------------------------------------------------------
function Dumbbell({ cats, active, animateKey, onSelect, onOpen }: { cats: CategoryPrice[]; active: string; animateKey: string; onSelect: (c: string) => void; onOpen: (c: string) => void }) {
  const rows = cats.filter((c) => c.sellPrice || c.cartPrice);
  const [shown, setShown] = useState(false);
  useEffect(() => { setShown(false); const t = setTimeout(() => setShown(true), 60); return () => clearTimeout(t); }, [animateKey]);
  if (!rows.length) return <Empty />;
  const vals = rows.flatMap((c) => [c.sellPrice ?? 0, c.cartPrice ?? 0]).filter((v) => v > 0);
  const lo = Math.max(0, Math.min(...vals) * 0.85), hi = Math.max(...vals) * 1.05;
  const x = (v: number) => ((v - lo) / (hi - lo || 1)) * 100;
  return (
    <div className="space-y-1">
      <div className="mb-2 flex items-center gap-4 text-[11px] text-ink-500 dark:text-white/55">
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Sells at</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-rose-500" /> Left in carts at</span>
      </div>
      {rows.map((c, i) => {
        const s = c.sellPrice, k = c.cartPrice;
        const gap = s && k ? k - s : null;
        const dim = active && active !== c.category;
        return (
          <button key={c.category} onClick={chartClickHandler(i, { onSelect: () => onSelect(c.category), onOpen: () => onOpen(c.category) })}
            title={`${c.category} — click to filter, double-click for products`}
            className={`grid w-full grid-cols-[96px_1fr_92px] sm:grid-cols-[120px_1fr_120px] items-center gap-2 rounded-xl px-2 py-1.5 text-left transition-all hover:bg-ink-100/70 dark:hover:bg-white/[0.04] ${dim ? 'opacity-40' : ''} ${active === c.category ? 'bg-brand-500/10' : ''}`}>
            <span className="truncate text-xs font-medium text-ink-700 dark:text-white/80">{c.category}</span>
            <span className="relative h-6">
              <span className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-ink-200 dark:bg-white/10" />
              {s && k && (
                <span className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full transition-all duration-700"
                  style={{ left: `${shown ? x(Math.min(s, k)) : x(s)}%`, width: `${shown ? Math.abs(x(k) - x(s)) : 0}%`, background: k > s ? 'linear-gradient(90deg,#10b981,#f43f5e)' : 'linear-gradient(90deg,#f43f5e,#10b981)', opacity: 0.55 }} />
              )}
              {s && <Dot left={x(s)} color="#10b981" label={`Sells at ${inr(s)} (${c.soldUnits} pc)`} />}
              {k && <Dot left={shown ? x(k) : x(s ?? k)} color="#f43f5e" label={`In carts at ${inr(k)} (${c.cartUnits} pc)`} />}
            </span>
            <span className="text-right text-[11px] leading-tight">
              <span className="block font-semibold text-ink-900 dark:text-white">{s ? inr(s) : '—'}</span>
              <span className={`block ${gap === null ? 'text-ink-400' : gap > 0 ? 'text-rose-600 dark:text-rose-300' : 'text-emerald-600 dark:text-emerald-300'}`}>
                {gap === null ? 'no carts / sales' : `carts ${gap >= 0 ? '+' : '−'}${inr(Math.abs(gap))}`}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

function Dot({ left, color, label }: { left: number; color: string; label: string }) {
  return (
    <span title={label} className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-white dark:ring-ink-900 shadow transition-all duration-700"
      style={{ left: `${left}%`, background: color, boxShadow: `0 0 10px ${color}88` }} />
  );
}


function SuggestionCard({ r, i, onView, list }: { r: PriceRow; i: number; onView: (i: number) => void; list: PriceRow[] }) {
  const [a, b] = ACTION_COLOR[r.action];
  const [sa, sb] = STATUS_COLOR[r.status];
  const Icon = ICON[r.action];
  const drop = r.action === 'drop';
  const kept = r.held;
  const hasConv = r.conv !== null || r.cartUnits > 0;
  const convW = r.conv === null ? 0 : Math.min(100, r.conv * 100);
  const catW = r.catConv === null ? 0 : Math.min(100, r.catConv * 100);
  const scale = Math.max(convW, catW, 1);
  return (
    <div className="relative flex flex-col overflow-hidden rounded-2xl border border-ink-200/60 dark:border-white/10 bg-white/70 dark:bg-white/[0.03] p-3 transition-all hover:-translate-y-0.5 hover:shadow-glow animate-fade-in-up" style={{ animationDelay: `${Math.min(i, 12) * 0.03}s` }}>
      <span className="absolute inset-y-0 left-0 w-1" style={{ background: `linear-gradient(${sa}, ${sb})` }} />
      {/* status title */}
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="rounded-lg px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-white" style={{ background: `linear-gradient(135deg, ${sa}, ${sb})` }}>{STATUS_LABEL[r.status]}</span>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold text-white" style={{ background: `linear-gradient(135deg, ${a}, ${b})` }}>
          <Icon className="h-3 w-3" />{kept ? 'Keep price' : `${ACTION_LABEL[r.action]} ${pct(r.pct)}`}
        </span>
      </div>
      <div className="flex gap-3">
        <button onClick={chartClickHandler(i, { onSelect: () => onView(i), onOpen: () => r.sku && openSkuDetail(r.sku, list.map((x) => x.sku).filter(Boolean)) })}
          title="Click to view the photo, double-click for stock & details"
          className="relative h-28 w-24 shrink-0 overflow-hidden rounded-xl bg-gradient-to-br from-brand-500/15 to-cyan-500/10">
          <Gem className="absolute inset-0 m-auto h-8 w-8 text-brand-400/60" />
          {r.image && <span className="absolute inset-0 overflow-hidden"><ZoomImg onError={hideBroken} src={shopifyImage(r.image, 600)} alt={r.name} loading="lazy" className="h-full w-full object-cover" /></span>}
          <span className="absolute bottom-1 left-1 rounded-full bg-black/60 px-1.5 py-px text-[9px] font-semibold text-white">{r.confidence}</span>
        </button>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-ink-900 dark:text-white" title={r.name}>{r.name}</p>
          <p className="truncate text-[11px] text-ink-500 dark:text-white/50">{r.sku || 'no SKU'} · {r.category}{r.collection && r.collection !== 'Unmapped' ? ` · ${r.collection}` : ''}</p>
          <SaleTag sku={r.sku} className="mt-0.5" />
          <p className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-ink-600 dark:text-white/70" title={`Vendor: ${r.vendor}`}>
            <Store className="h-3 w-3 shrink-0 text-brand-500" /><span className="text-ink-400 dark:text-white/45">Vendor:</span><b className="truncate font-semibold text-ink-800 dark:text-white/90">{r.vendor}</b>
          </p>
          <div className="mt-1.5 flex flex-wrap items-baseline gap-x-2" title={`Price now = ${r.priceFrom}`}>
            {kept ? (
              <span className="text-lg font-bold text-ink-900 dark:text-white">{inr(r.price)}</span>
            ) : drop ? (
              <>
                <span className="text-lg font-bold text-ink-400 line-through decoration-2 dark:text-white/40">{inr(r.price)}</span>
                <ArrowRight className="h-4 w-4 self-center text-ink-400" />
                <span className="text-xl font-extrabold" style={{ color: a }}>{inr(r.suggested)}</span>
                <span className="text-xs font-semibold" style={{ color: a }}>−{inr(-r.change)}</span>
              </>
            ) : (
              <>
                <span className="text-lg font-bold text-ink-900 dark:text-white">{inr(r.price)}</span>
                <span className="rounded-md px-1.5 py-px text-xs font-extrabold text-white" style={{ background: `linear-gradient(135deg, ${a}, ${b})` }}>{pct(r.pct)} OFF</span>
                <span className="text-sm font-bold" style={{ color: a }}>→ {inr(r.suggested)}</span>
              </>
            )}
          </div>
          <p className={`text-[10px] ${r.underFloor ? 'font-semibold text-rose-600 dark:text-rose-300' : 'text-ink-500 dark:text-white/45'}`}>{kept ? r.floorNote : drop ? 'New price — change it on the site and in store' : 'Keep the price, run it as an offer'}</p>
          {/* base price + what stays over it */}
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-lg bg-amber-500/10 px-2 py-1 text-[10px] text-amber-900 dark:text-amber-100"
            title={r.base !== null ? `Base price from: ${r.baseNote}. Lowest allowed price = base + ${inr(BASE_MARGIN)} = ${inr(r.floor!)}` : 'No base price'}>
            {r.base !== null ? (
              <>
                <span>Base <b>{r.baseFrom === 'avg' ? '≈ ' : ''}{inr(r.base)}</b>{r.baseFrom === 'avg' ? ' (avg)' : ''}</span>
                <span>· lowest allowed <b>{inr(r.floor!)}</b></span>
                <span className={(kept ? r.price : r.suggested) - r.base < BASE_MARGIN ? 'font-bold text-rose-600 dark:text-rose-300' : ''}>· {kept ? 'now' : 'after'} {inr((kept ? r.price : r.suggested) - r.base)} over base</span>
              </>
            ) : <span>No base price for this SKU or its category</span>}
          </div>
          <div className="mt-1 grid grid-cols-3 gap-1 text-[10px] text-ink-500 dark:text-white/50">
            <span><b className="text-ink-800 dark:text-white/90">{r.online}</b> online</span>
            <span><b className="text-ink-800 dark:text-white/90">{r.store}</b> store</span>
            <span><b className="text-ink-800 dark:text-white/90">{r.cartUnits}</b> in carts</span>
          </div>
          {hasConv && (
            <div className="mt-1 space-y-0.5">
              <Bar w={(convW / scale) * 100} color={a} label={`This ${pct(r.conv)}`} />
              <Bar w={(catW / scale) * 100} color="#94a3b8" label={`${plural(r.category)} ${pct(r.catConv)}`} />
            </div>
          )}
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1">
        {r.groups.map((g) => (
          <span key={g} className="rounded-full px-2 py-px text-[10px] font-semibold text-white" style={{ background: `linear-gradient(135deg, ${GROUP_COLOR[g][0]}, ${GROUP_COLOR[g][1]})` }}>{GROUP_LABEL[g]}</span>
        ))}
        {r.available !== null && (
          <span className="text-[10px] text-ink-500 dark:text-white/50">
            {r.available} pc in stock · {formatCurrency(r.stockValue, true)} · {r.stockLastSale ? `last sale ${nice(r.stockLastSale)}` : 'never sold'}
          </span>
        )}
      </div>
      {r.extraValue > 0 && <p className="mt-1.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-300">Possible: ≈ {r.extraUnits} more pc · {formatCurrency(r.extraValue, true)}</p>}
    </div>
  );
}

function Bar({ w, color, label }: { w: number; color: string; label: string }) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-ink-100 dark:bg-white/5"><span className="block h-full rounded-full" style={{ width: `${w}%`, background: color }} /></span>
      <span className="w-24 truncate text-[10px] text-ink-500 dark:text-white/50">{label}</span>
    </div>
  );
}


function HowItWorks() {
  const [open, setOpen] = useState(false);
  return (
    <div className="glass-card rounded-2xl p-4 text-xs text-ink-600 dark:text-white/65">
      <button onClick={() => setOpen((o) => !o)} className="flex items-center gap-2 font-semibold text-ink-800 dark:text-white"><PackageSearch className="h-4 w-4 text-brand-500" /> How the suggestions are worked out {open ? '▴' : '▾'}</button>
      {open && (
        <ul className="mt-3 list-disc space-y-1.5 pl-5 leading-relaxed">
          <li><b>Who is shown</b>: <b>Mostly abandoned</b> — more pieces left in abandoned carts than sold online in the period (at least 2), so it includes products that sell a bit, like 10 in carts and 3 sold; <b>Dead stock</b> — in stock now, no sale in the last 90 days or never sold; <b>Low selling</b> — in stock and selling, but the stock lasts more than {SLOW_DAYS} days at the last-90-days speed (worst selling), or {OVERSTOCK_PCS}+ pieces lasting more than {OVERSTOCK_DAYS} days (overstocked). Stock uses the stock files of both places.</li>
          <li><b>Titles</b>: Never sold · Stopped selling · In carts, never bought · Worst selling · Overstocked · Low conversion (sells, but most buyers leave it in the cart).</li>
          <li><b>Price drop</b> (a new price) for products that don't sell — dead stock, or in carts but never bought. Points: never sold +10 · no sale for 90+ days +8 (+2 over 120 days, +4 over 180) · pieces in stock +2 / +4 / +6 (3, 5, 10+) · ₹1L+ in stock +2 · left in 2+ carts and never bought +4 · price vs category (below). The points are the % lower, kept between {DROP_MIN}% and {DROP_MAX}%; the new price is rounded down to ₹50 (from ₹5,000) or ₹10 (from ₹1,000).</li>
          <li><b>Discount</b> (keep the price, run an offer) for products that sell, just not enough. Points: base +5 · converting under its category up to +6 · 10+ pieces in carts +2 · 180+ days of stock +3 (365+ days +5) · overstocked +2 · 10+ pieces +2 · price vs category (half). Rounded to 5%, between {DISC_MIN}% and {DISC_MAX}% — always smaller than a drop.</li>
          <li><b>Price vs category</b>: above the <b>top price that sells</b> (90% of the category's pieces sold at or under it; needs 10+ sold) +4 plus up to +12 by how far above · more than 15% above the middle price, up to +5 · already 10%+ under the middle price −2. With fewer than 5 of the category sold there is no price to compare and the card says so.</li>
          <li><b>Base price floor</b>: no suggested price — the new price after a drop, or the price after a discount — goes under the <b>base price + {inr(BASE_MARGIN)}</b>. The base price comes from the Base Price folder; a SKU without one uses the average base price of its category + collection (else of its category), marked "avg". A cut the floor would break is made smaller (a discount can then be under 5%); when there is no room at all the card says <b>Keep price</b>, and a price already under base + {inr(BASE_MARGIN)} is shown in red to check.</li>
          <li><b>Price now</b> = the latest website price seen in a cart; else the stock file MRP; else the last price it sold at. <b>Sells at</b> = middle price of the category's pieces sold online and in store in the period. <b>Conversion</b> = sold online ÷ (sold online + left in carts).</li>
          <li><b>Possible extra sales</b> (discounts on cart products converting under their category) = (sold online + in carts) × category conversion − sold online, at the offer price. An estimate, not a promise.</li>
          <li><b>Confidence</b>: High with 3+ strong reasons (+3 or more each), Medium with 2, else Low. Stock files have no arrival date, so <b>never sold</b> means no sale in the dashboard's sales data — a piece that arrived recently shows here too.</li>
        </ul>
      )}
    </div>
  );
}

function Empty({ text = 'Nothing in this period.' }: { text?: string }) {
  return <p className="py-10 text-center text-sm text-ink-500 dark:text-white/50">{text}</p>;
}
