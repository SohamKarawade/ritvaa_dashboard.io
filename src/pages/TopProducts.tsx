import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, BadgeIndianRupee, CalendarCheck2, Check, FileSpreadsheet, FileText, Flame, Gem, Globe, ImageOff, IndianRupee,
  Layers, Loader2, Package, PackageX, PauseCircle, Rocket, ShoppingBag, ShoppingBasket, Store, Tag, TrendingUp, Truck, Users,
} from 'lucide-react';
import type { Filters } from '@/lib/types';
import { buildSkuGallery, countSoldLineOrders, getProductFilterOptions, getSkuImage, shopifyImage, skuSaleMonths, type GalleryItem } from '@/lib/analytics';
import { isOnlineOnly } from '@/lib/access';
import { buildStoreGallery, defaultStoreFilters, storeSaleMonths, storeVersion, type StoreFilters } from '@/lib/storeData';
import { loadAbandoned, scope, topProducts, type AbandonedData } from '@/lib/abandoned';
import { filterOptions } from '@/lib/filterOptions';
import { hoCentralView, priceAt, RESTOCK_DAYS, stockUp, useStock, type StockItem, type StockView } from '@/lib/stock';
import { PRICE_BANDS, bandIndex } from '@/lib/priceBands';
import { formatCurrency, formatNumber } from '@/lib/format';
import { chartClickHandler } from '@/lib/clickIntent';
import { useExportTable, round } from '@/lib/excelExport';
import { exportProductsExcel, exportProductsPdf, type ProductOut } from '@/lib/productsExport';
import { vendorOf } from '@/lib/picksReport';
import { openSkuDetail } from '@/components/StockDetail';
import { SkuGallery } from '@/components/SkuGallery';
import { SaleTag } from '@/components/SaleTag';
import { ZoomImg } from '@/components/ZoomImg';
import { KPICard } from '@/components/KPICard';
import { ChartCard } from '@/components/ChartCard';
import { PieChart } from '@/components/charts/PieChart';
import { pieSlices } from '@/components/StockBits';
import { FilterTile } from '@/pages/Calendar';
import { periodLabel } from '@/pages/Overview';

/**
 * Products — the one products page. Pick the places (Ritvaa HO = online orders with
 * Ritvaa HO + Central stock, Store = store bills with store stock) and a list:
 *
 *   Top sellers      most pieces sold in the period
 *   Top consistent   sold in the most months of the period, then most pieces
 *   Rising demand    selling at least 1.5x faster in the last 30 days than over 90 days, 2+ in 30 days
 *   Trending         pieces sold + abandoned carts in the period
 *   Most abandoned   most abandoned carts (not recovered) in the period (online only)
 *   Needs restock    sells a lot (fast seller: top 20 % in 90 days) or sold this month, still in
 *                    stock but runs out within 15 days at its sales speed (Stock Intelligence's rule;
 *                    not just "1 piece left")
 *   Running low      sells a lot or sold this month, 2 - 3 pieces left
 *   Out of stock     has sold, 0 pieces left (most sold in 90 days first)
 *   Stop selling     sold before, nothing in the last 90 days, still in stock
 *
 * Sales lists use the dashboard's dates; stock lists (rising, restock, low, out, stop) use the
 * last 30 / 90 days and today's stock. Then KPIs, donuts (category, collection, vendor, price
 * range of the products in the list), the product cards and the exports (Excel: every detail,
 * PDF: one page per product).
 */

type ListKey = 'sellers' | 'consistent' | 'rising' | 'trending' | 'abandoned' | 'restock' | 'low' | 'out' | 'stop';
type TileKey = 'category' | 'collection' | 'brand' | 'vendor' | 'gender' | 'channel' | 'paymentMode' | 'deliveryPartner';

const LISTS: { key: ListKey; label: string; sub: string; icon: typeof Flame; color: string; stock?: boolean }[] = [
  { key: 'sellers', label: 'Top Sellers', sub: 'Most pieces sold', icon: Flame, color: '#f97316' },
  { key: 'consistent', label: 'Top Consistent', sub: 'Sold in the most months', icon: CalendarCheck2, color: '#10b981' },
  { key: 'rising', label: 'Rising Demand', sub: 'Selling faster lately', icon: Rocket, color: '#8b5cf6', stock: true },
  { key: 'trending', label: 'Trending', sub: 'Sales + abandoned carts', icon: TrendingUp, color: '#ec4899' },
  { key: 'abandoned', label: 'Most Abandoned', sub: 'Left in carts', icon: ShoppingBasket, color: '#06b6d4' },
  { key: 'restock', label: 'Needs Restock', sub: 'Sells a lot, runs out soon', icon: AlertTriangle, color: '#f43f5e', stock: true },
  { key: 'low', label: 'Running Low', sub: 'Sells a lot, 2–3 left', icon: Package, color: '#f59e0b', stock: true },
  { key: 'out', label: 'Out of Stock', sub: 'Sells, but 0 left', icon: PackageX, color: '#e11d48', stock: true },
  { key: 'stop', label: 'Stop Selling', sub: 'Nothing sold in 90 days', icon: PauseCircle, color: '#64748b', stock: true },
];

const on = (v: string | undefined) => !!v && v !== 'All';
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ymLabel = (ym: string) => `${MONTH[Number(ym.slice(5, 7)) - 1]} ${ym.slice(2, 4)}`;
const known = (v: string | undefined | null) => (v && v !== 'Unmapped' && v !== 'Unknown' && v !== 'Not specified' ? v : '');
const vendorName = (sku: string, ...fallbacks: (string | undefined | null)[]) => {
  const v = vendorOf(sku);
  if (v !== 'Other') return v;
  for (const f of fallbacks) { const k = known(f); if (k) return k.includes(' · ') ? k.split(' · ').slice(1).join(' · ') : k; }
  return 'Other';
};

interface Row {
  sku: string; name: string; image: string | null; url: string | null; category: string; collection: string; vendor: string; brand: string;
  price: number; sold: number; online: number; store: number; value: number; orders: number; months: number; carts: number; lastSold: string;
  stock: number; stockHo: number; stockCentral: number; stockStore: number;
  sold30: number; sold90: number; soldAll: number; daysLeft: number | null; status: string; fast: boolean; up60: number;
}

export function TopProducts({ filters, onFiltersChange, storeReady }: { filters: Filters; onFiltersChange: (f: Filters) => void; storeReady: boolean }) {
  const { data: stockData } = useStock();
  const [places, setPlaces] = useState(() => ({ ho: true, store: !isOnlineOnly() }));
  const [list, setList] = useState<ListKey>('sellers');
  const [count, setCount] = useState(20);
  const [photo, setPhoto] = useState<Row | null>(null);
  const [busy, setBusy] = useState<'' | 'xlsx' | 'pdf'>('');
  const [step, setStep] = useState('');
  const [error, setError] = useState('');
  const [ab, setAb] = useState<AbandonedData | null>(null);
  useEffect(() => { loadAbandoned().then(setAb).catch(() => setAb(null)); }, []);

  // the store has no channel / payment / courier / status: with one of those picked, only online counts
  const onlineOnly = on(filters.channel) || on(filters.paymentMode) || on(filters.deliveryPartner) || on(filters.status) || !!filters.orderId || !!filters.state || !!filters.city;
  const useHo = places.ho;
  const useStore = places.store && storeReady && !onlineOnly;
  const key = JSON.stringify(filters) + useHo + useStore;
  const placeLabel = useHo && places.store ? 'Ritvaa HO + Store' : useHo ? 'Ritvaa HO' : 'Store';
  const stockLabel = useHo && places.store ? 'Ritvaa HO + Central + Store' : useHo ? 'Ritvaa HO + Central' : 'Store';

  // ---- sales in the period (online and / or store) ----
  const sales = useMemo(() => {
    const m = new Map<string, GalleryItem & { online: number; store: number; months: Set<string> }>();
    const add = (i: GalleryItem, where: 'online' | 'store') => {
      const k = (i.sku || '').trim().toUpperCase();
      if (!k) return;
      const r = m.get(k) ?? { ...i, sku: k, qty: 0, revenue: 0, orders: 0, online: 0, store: 0, months: new Set<string>() };
      r.qty += i.qty; r.revenue += i.revenue; r.orders += i.orders;
      if (where === 'online') r.online += i.qty; else r.store += i.qty;
      if (i.lastSold > r.lastSold) r.lastSold = i.lastSold;
      if (!r.image && i.image) r.image = i.image;
      m.set(k, r);
    };
    const allMonths = new Set<string>();
    const addMonths = (src: Map<string, Set<string>>) => {
      for (const [sku, set] of src) { const r = m.get(sku); if (r) set.forEach((x) => { r.months.add(x); allMonths.add(x); }); }
    };
    let orders = 0;
    if (useHo) {
      for (const i of buildSkuGallery(filters).items) add(i, 'online');
      addMonths(skuSaleMonths(filters));
      orders += countSoldLineOrders(filters);
    }
    if (useStore) {
      const sf: StoreFilters = {
        ...defaultStoreFilters, dateRange: filters.dateRange, customStart: filters.customStart, customEnd: filters.customEnd,
        category: filters.category, collection: filters.collection, brand: filters.brand, gender: filters.gender || 'All', vendor: filters.vendor || 'All',
      };
      for (const i of buildStoreGallery(sf).items) add(i, 'store');
      const sm = storeSaleMonths(sf);
      addMonths(sm.months);
      orders += sm.bills;
    }
    const rows = [...m.values()].filter((r) => r.qty > 0);
    return { bySku: new Map(rows.map((r) => [r.sku, r])), rows, orders, units: rows.reduce((s, r) => s + r.qty, 0), value: rows.reduce((s, r) => s + r.revenue, 0), months: [...allMonths].sort() };
  }, [filters, useHo, useStore, storeVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- abandoned carts in the period (online) ----
  const carts = useMemo(() => {
    const m = new Map<string, { carts: number; name: string; category: string; collection: string; vendor: string; image: string | null }>();
    if (!ab || !useHo) return m;
    for (const p of topProducts(scope(ab, filters, {}, false), filters)) {
      const k = (p.sku || '').trim().toUpperCase();
      if (!k) continue;
      const e = m.get(k);
      if (e) e.carts += p.carts;
      else m.set(k, { carts: p.carts, name: p.name, category: p.category, collection: p.collection, vendor: p.vendor, image: p.image });
    }
    return m;
  }, [ab, filters, useHo]);

  // ---- stock view of the picked places ----
  const view: StockView | null = useMemo(() => {
    if (!stockData) return null;
    if (useHo && places.store) return stockData.views.all;
    return useHo ? hoCentralView(stockData) : stockData.views.store;
  }, [stockData, useHo, places.store]);
  const monthStart = useMemo(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`; }, []);

  const rowOf = (sku: string): Row => {
    const s = sales.bySku.get(sku), c = carts.get(sku), k = view?.bySku.get(sku), all = stockData?.views.all.bySku.get(sku);
    const img = getSkuImage(sku);
    const ho = Math.max(0, all?.loc.ho.available ?? 0), mid = Math.max(0, all?.loc.central.available ?? 0), st = Math.max(0, all?.loc.store.available ?? 0);
    return {
      sku, name: img?.title || s?.onlineTitle || s?.name || (k && k.name !== sku ? k.name : '') || c?.name || sku,
      image: img?.image || s?.image || c?.image || null, url: img?.url || s?.productUrl || null,
      category: s?.category || known(k?.category) || c?.category || '', collection: s?.collection || known(k?.collection) || c?.collection || '',
      vendor: vendorName(sku, s?.vendor, k?.vendor, c?.vendor), brand: known(k?.brand),
      price: (all ? priceAt(all, useHo ? 'ho' : 'store') : 0) || (s && s.qty ? s.revenue / s.qty : 0),
      sold: s?.qty ?? 0, online: s?.online ?? 0, store: s?.store ?? 0, value: s?.revenue ?? 0, orders: s?.orders ?? 0, months: s?.months.size ?? 0,
      carts: c?.carts ?? 0, lastSold: s?.lastSold || k?.lastSale || '',
      stock: Math.max(0, k?.available ?? 0), stockHo: ho, stockCentral: mid, stockStore: st,
      sold30: k?.sold30 ?? 0, sold90: k?.sold90 ?? 0, soldAll: k?.soldAll ?? 0, daysLeft: k?.daysLeft ?? null, status: k?.status ?? '', fast: !!k?.fast,
      up60: k ? stockUp(k, 60) : 0,
    };
  };

  // product filters for the stock lists (they don't come from order lines)
  const stockItemMatches = (i: StockItem) =>
    (filters.category === 'All' || i.category === filters.category) &&
    (filters.collection === 'All' || i.collection === filters.collection) &&
    (filters.brand === 'All' || i.brand === filters.brand) &&
    (!on(filters.vendor) || i.vendor === filters.vendor || i.vendor.split(' · ').slice(1).join(' · ') === filters.vendor || vendorOf(i.sku) === filters.vendor);

  // ---- every list (counts for the tiles; the picked one is shown) ----
  const lists = useMemo(() => {
    const out = {} as Record<ListKey, Row[]>;
    const salesSkus = sales.rows.map((r) => r.sku);
    const bySales = salesSkus.map(rowOf);
    out.sellers = [...bySales].sort((a, b) => b.sold - a.sold || b.value - a.value || a.sku.localeCompare(b.sku));
    out.consistent = [...bySales].sort((a, b) => b.months - a.months || b.sold - a.sold || b.value - a.value || a.sku.localeCompare(b.sku));
    const tr = new Set([...salesSkus, ...carts.keys()]);
    out.trending = [...tr].map(rowOf).filter((r) => r.sold + r.carts > 0)
      .sort((a, b) => b.sold + b.carts - (a.sold + a.carts) || b.sold - a.sold || a.sku.localeCompare(b.sku));
    out.abandoned = [...carts.keys()].map(rowOf).filter((r) => r.carts > 0).sort((a, b) => b.carts - a.carts || b.sold - a.sold || a.sku.localeCompare(b.sku));
    const items = (view?.items ?? []).filter(stockItemMatches);
    const sellsALot = (i: StockItem) => i.fast || (!!i.lastSale && i.lastSale >= monthStart);
    const pick = (f: (i: StockItem) => boolean, sort: (a: StockItem, b: StockItem) => number) => items.filter(f).sort(sort).map((i) => rowOf(i.sku));
    out.rising = pick((i) => i.tracked && i.sold30 >= 2 && i.sold30 / 30 >= 1.5 * (i.sold90 / 90), (a, b) => b.sold30 - a.sold30 || (a.daysLeft ?? 1e9) - (b.daysLeft ?? 1e9));
    out.restock = pick((i) => i.tracked && i.available > 0 && i.daysLeft !== null && i.daysLeft < RESTOCK_DAYS && sellsALot(i), (a, b) => (a.daysLeft ?? 1e9) - (b.daysLeft ?? 1e9) || b.speed - a.speed);
    out.low = pick((i) => i.tracked && i.available >= 2 && i.available <= 3 && sellsALot(i), (a, b) => a.available - b.available || b.speed - a.speed);
    out.out = pick((i) => i.tracked && i.available <= 0 && i.soldAll > 0, (a, b) => b.sold90 - a.sold90 || b.soldAll - a.soldAll);
    out.stop = pick((i) => i.soldAll > 0 && i.sold90 === 0 && i.available > 0, (a, b) => b.soldAll - a.soldAll || b.available - a.available);
    return out;
  }, [sales, carts, view, filters, stockData, monthStart]); // eslint-disable-line react-hooks/exhaustive-deps

  const meta = LISTS.find((l) => l.key === list)!;
  const full = lists[list];
  const top = count ? full.slice(0, count) : full;
  const skus = top.map((r) => r.sku);
  const nMonths = sales.months.length;
  const span = nMonths ? `${ymLabel(sales.months[0])} - ${ymLabel(sales.months[nMonths - 1])}` : '';
  const title = `${meta.label} - ${placeLabel}`;

  const metric = (r: Row): [string, string, string?] => {
    switch (list) {
      case 'consistent': return ['Months sold', `${r.months}${nMonths ? `/${nMonths}` : ''}`, `${formatNumber(r.sold)} pieces`];
      case 'rising': return ['Sold 30 days', formatNumber(r.sold30), `${formatNumber(r.sold90)} in 90 days`];
      case 'trending': return ['Sold + carts', formatNumber(r.sold + r.carts), `sold ${formatNumber(r.sold)} · carts ${formatNumber(r.carts)}`];
      case 'abandoned': return ['Abandoned', formatNumber(r.carts), `sold ${formatNumber(r.sold)}`];
      case 'restock': return ['Stock left', formatNumber(r.stock), `${r.daysLeft != null ? `lasts ${Math.max(0, Math.round(r.daysLeft))} d · ` : ''}order ${formatNumber(r.up60)} for 60 d`];
      case 'low': return ['Stock left', formatNumber(r.stock), `${formatNumber(r.sold90)} sold in 90 days`];
      case 'out': return ['Sold 90 days', formatNumber(r.sold90), `${formatNumber(r.soldAll)} sold overall · 0 left`];
      case 'stop': return ['Stock left', formatNumber(r.stock), r.lastSold ? `last sold ${r.lastSold}` : 'no sale in 90 days'];
      default: return ['Times sold', formatNumber(r.sold), useStore && useHo ? `online ${formatNumber(r.online)} · store ${formatNumber(r.store)}` : undefined];
    }
  };

  // ---- donuts: products in the list by category, collection, vendor, price range ----
  const donuts = useMemo(() => {
    const dims: { key: 'category' | 'collection' | 'vendor' | 'price'; name: string; icon: typeof Tag; color: string }[] = [
      { key: 'category', name: 'Category', icon: Tag, color: 'text-violet-500' },
      { key: 'collection', name: 'Collection', icon: Layers, color: 'text-emerald-500' },
      { key: 'vendor', name: 'Vendor', icon: Users, color: 'text-amber-500' },
      { key: 'price', name: 'Price range', icon: BadgeIndianRupee, color: 'text-rose-500' },
    ];
    return dims.map((d) => {
      const g = new Map<string, number>();
      for (const r of full) {
        const lbl = d.key === 'price' ? (r.price > 0 ? PRICE_BANDS[bandIndex(r.price)].label : 'Price not known') : (r[d.key] || 'Not specified');
        g.set(lbl, (g.get(lbl) ?? 0) + 1);
      }
      const slices = pieSlices([...g.entries()].map(([label, value]) => ({ label, value })), 7)
        .map((s) => ({ ...s, stats: [{ label: 'Products', value: formatNumber(s.value) }] }));
      return { ...d, slices };
    });
  }, [full]);
  const pickDonut = (dim: 'category' | 'collection' | 'vendor' | 'price', label: string) => {
    if (label.startsWith('Other (')) return;
    if (dim === 'price') {
      const band = PRICE_BANDS.find((b) => b.label === label);
      if (band) onFiltersChange({ ...filters, price: filters.price === band.key ? undefined : band.key } as Filters);
      return;
    }
    if (dim === 'vendor' && !getProductFilterOptions().vendors.includes(label)) return;
    const cur = (filters[dim] as string) ?? 'All';
    onFiltersChange({ ...filters, [dim]: cur === label ? 'All' : label } as Filters);
  };

  // ---- exports ----
  const out = (): ProductOut[] => top.map((r, i) => ({
    rank: i + 1, sku: r.sku, name: r.name, category: r.category, collection: r.collection, brand: r.brand, vendor: r.vendor, price: r.price,
    sold: r.sold, online: r.online, store: r.store, value: round(r.value), orders: r.orders,
    monthsSold: nMonths ? `${r.months} of ${nMonths}` : String(r.months), lastSold: r.lastSold, carts: r.carts,
    sold30: r.sold30, sold90: r.sold90, daysLeft: r.daysLeft != null ? Math.round(r.daysLeft) : null, status: r.status, up60: r.up60,
    stockHo: r.stockHo, stockCentral: r.stockCentral, stockStore: r.stockStore, stock: r.stock, image: r.image,
  }));
  const run = async (kind: 'xlsx' | 'pdf') => {
    if (busy || !top.length) return;
    setBusy(kind); setError(''); setStep('');
    try {
      const when = meta.stock ? 'last 30 / 90 days and today\'s stock' : periodLabel(filters);
      const sub = `${meta.sub} · ${placeLabel} · ${when} · available stock = ${stockLabel}`;
      if (kind === 'xlsx') await exportProductsExcel(title, sub, out(), stockLabel);
      else await exportProductsPdf(title, out(), setStep, stockLabel);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally { setBusy(''); setStep(''); }
  };

  useExportTable(top.map((r, i) => ({
    Rank: i + 1, SKU: r.sku, Product: r.name, Category: r.category, Collection: r.collection, Vendor: r.vendor, 'Price (₹)': round(r.price),
    'Pieces sold': r.sold, 'Abandoned carts': r.carts, 'Sold 30 days': r.sold30, 'Sold 90 days': r.sold90, 'Available stock': r.stock,
  })), { title });

  // ---- filter tiles (same as the Calendar) ----
  const po = getProductFilterOptions();
  const tiles: { key: TileKey; label: string; options: string[] }[] = [
    { key: 'category', label: 'Category', options: filterOptions.categories },
    { key: 'collection', label: 'Collection', options: filterOptions.collections },
    { key: 'brand', label: 'Brand', options: po.brands.length > 1 ? po.brands : filterOptions.brands },
    { key: 'vendor', label: 'Vendor', options: po.vendors },
    { key: 'gender', label: 'Gender', options: po.genders },
    { key: 'channel', label: 'Channel', options: filterOptions.channels },
    { key: 'paymentMode', label: 'Payment', options: filterOptions.paymentModes },
    { key: 'deliveryPartner', label: 'Courier', options: filterOptions.deliveryPartners },
  ];
  const anyTile = tiles.some((t) => (filters[t.key] ?? 'All') !== 'All') || !!filters.price;

  if (photo) {
    return (
      <div className="px-3 py-4 sm:px-6 sm:py-6">
        <SkuGallery title="Product" value={photo.name} note={useHo && useStore ? 'online orders + store bills' : useHo ? 'online orders' : 'store bills'}
          gallery={{ items: [{ sku: photo.sku, name: photo.name, vendor: photo.vendor, gender: '', onlineTitle: photo.name, category: photo.category, collection: photo.collection, qty: photo.sold, revenue: photo.value, orders: photo.orders, lastSold: photo.lastSold, image: photo.image, productUrl: photo.url }], totalQty: photo.sold, totalRevenue: photo.value, imagesFound: photo.image ? 1 : 0 }}
          periodLabel={periodLabel(filters)} onBack={() => setPhoto(null)} backLabel="Back to Products" stockSource="all" />
      </div>
    );
  }

  const btn = 'inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-all disabled:cursor-not-allowed disabled:opacity-50';
  const placeTile = (k: 'ho' | 'store', label: string, sub: string, Icon: typeof Globe) => {
    const active = places[k];
    return (
      <button key={k} onClick={() => setPlaces((p) => { const next = { ...p, [k]: !p[k] }; return next.ho || next.store ? next : p; })}
        className={`relative flex items-center gap-3 rounded-2xl border p-3 text-left transition-all duration-300 sm:p-4 ${active
          ? 'border-brand-400/50 bg-gradient-to-r from-brand-500/15 to-accent-500/10 shadow-glow'
          : 'border-ink-200/70 bg-white/40 opacity-70 hover:opacity-100 dark:border-white/10 dark:bg-white/[0.02]'}`}>
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${active ? 'bg-gradient-to-br from-brand-500 to-accent-500 text-white' : 'bg-ink-100 text-ink-400 dark:bg-white/5 dark:text-white/40'}`}><Icon className="h-5 w-5" /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-bold text-ink-900 dark:text-white sm:text-base">{label}</span>
          <span className="block text-[11px] text-ink-500 dark:text-white/45">{sub}</span>
        </span>
        <span className={`flex h-5 w-5 items-center justify-center rounded-full border ${active ? 'border-transparent bg-brand-500 text-white' : 'border-ink-300 dark:border-white/20'}`}>{active && <Check className="h-3 w-3" />}</span>
      </button>
    );
  };

  return (
    <div className="space-y-4 px-3 py-4 sm:space-y-5 sm:px-6 sm:py-6">
      <div className="animate-fade-in-up">
        <h1 className="font-display flex items-center gap-2 text-xl font-bold text-ink-900 dark:text-white sm:text-2xl"><Gem className="h-6 w-6 text-brand-500" /> Products</h1>
        <p className="mt-0.5 text-xs text-ink-500 dark:text-white/55 sm:text-sm">
          {placeLabel} · {meta.stock ? 'last 30 / 90 days and today\'s stock' : `${periodLabel(filters)}${span ? ` (${span})` : ''}`} · click a product for stock and where it sold, double-click for its photo
          {places.store && !storeReady && !onlineOnly && <span className="ml-1 inline-flex items-center gap-1 text-amber-600 dark:text-amber-300"><Loader2 className="h-3 w-3 animate-spin" /> store data loading…</span>}
          {places.store && onlineOnly && <span className="ml-1 text-amber-600 dark:text-amber-300">(store left out — a filter the store doesn't have is picked)</span>}
        </p>
      </div>

      {/* places */}
      {!isOnlineOnly() && (
        <div className="grid grid-cols-2 gap-3 animate-fade-in-up">
          {placeTile('ho', 'Ritvaa HO', 'Online orders · stock Ritvaa HO + Central', Globe)}
          {placeTile('store', 'Store', 'Store bills · store stock', Store)}
        </div>
      )}

      {/* lists */}
      <div className="grid grid-cols-3 gap-2 sm:gap-3 md:grid-cols-5 xl:grid-cols-9">
        {LISTS.map((l) => {
          const active = list === l.key;
          const n = lists[l.key].length;
          const off = l.key === 'abandoned' && !useHo;
          return (
            <button key={l.key} onClick={() => setList(l.key)} disabled={off} title={off ? 'Abandoned carts are online only - pick Ritvaa HO' : l.sub}
              className={`group relative flex flex-col items-start gap-1.5 overflow-hidden rounded-2xl border p-3 text-left transition-all duration-300 disabled:opacity-40 ${active
                ? 'border-transparent text-white shadow-lg -translate-y-0.5'
                : 'glass-card border-ink-200/60 hover:-translate-y-0.5 dark:border-white/10'}`}
              style={active ? { background: `linear-gradient(135deg, ${l.color}, ${l.color}cc)` } : undefined}>
              <span className="flex w-full items-center justify-between">
                <l.icon className="h-5 w-5" style={active ? undefined : { color: l.color }} />
                <span className={`rounded-full px-1.5 text-[10px] font-bold tabular-nums ${active ? 'bg-white/25' : 'bg-ink-100 text-ink-600 dark:bg-white/10 dark:text-white/70'}`}>{formatNumber(n)}</span>
              </span>
              <span className={`text-xs font-bold leading-tight sm:text-sm ${active ? '' : 'text-ink-900 dark:text-white'}`}>{l.label}</span>
              <span className={`hidden text-[10px] leading-tight sm:block ${active ? 'text-white/85' : 'text-ink-500 dark:text-white/45'}`}>{l.sub}</span>
            </button>
          );
        })}
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5">
        <KPICard icon={ShoppingBag} label="Orders" value={sales.orders} format="number" gradientFrom="#3b82f6" gradientTo="#6366f1" delay={0.05} animateKey={key} sublabel={useHo && useStore ? 'Online orders + store bills' : useHo ? 'Online orders with these products' : 'Store bills'} />
        <KPICard icon={Package} label="Units sold" value={sales.units} format="number" gradientFrom="#10b981" gradientTo="#14b8a6" delay={0.1} animateKey={key} sublabel="Pieces sold" />
        <KPICard icon={IndianRupee} label="Value" value={sales.value} format="currency" compact gradientFrom="#8b5cf6" gradientTo="#06b6d4" delay={0.15} animateKey={key} sublabel="Revenue of the pieces sold" />
        <KPICard icon={Layers} label="Products sold" value={sales.rows.length} format="number" gradientFrom="#f59e0b" gradientTo="#f97316" delay={0.2} animateKey={key} sublabel="Different products (SKUs)" />
        <KPICard icon={Tag} label="Avg value of a product" value={sales.units ? sales.value / sales.units : 0} format="currency" gradientFrom="#ec4899" gradientTo="#8b5cf6" delay={0.25} animateKey={key} sublabel="Value ÷ units sold" />
      </div>

      {/* filter tiles */}
      <div className="glass-card rounded-2xl p-3">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-8">
          {tiles.map((t) => (
            <FilterTile key={t.key} label={t.label} value={(filters[t.key] as string) ?? 'All'} options={t.options}
              onChange={(v) => onFiltersChange({ ...filters, [t.key]: v })} />
          ))}
        </div>
        {anyTile && (
          <button onClick={() => onFiltersChange({ ...filters, price: undefined, ...Object.fromEntries(tiles.map((t) => [t.key, 'All'])) } as Filters)}
            className="mt-2 text-xs font-semibold text-rose-500 hover:text-rose-600">Clear these filters</button>
        )}
      </div>

      {/* donuts */}
      {full.length > 0 && (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {donuts.map((d, k) => (
            <ChartCard key={d.key} title={`By ${d.name.toLowerCase()}`} subtitle={`${formatNumber(full.length)} products in "${meta.label}" · click a slice to filter`}
              icon={<d.icon className={`h-4 w-4 ${d.color}`} />} delay={0.05 + k * 0.05}>
              <PieChart key={`${d.key}-${list}-${key}`} data={d.slices} compactLegend size={170} valueFormat="number" animateKey={`${list}-${key}`}
                onSelect={(i) => pickDonut(d.key, d.slices[i].label)} />
            </ChartCard>
          ))}
        </div>
      )}

      {/* list header: count + exports */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-ink-900 dark:text-white sm:text-lg"><meta.icon className="h-5 w-5" style={{ color: meta.color }} /> {meta.label}</h2>
          <p className="text-xs text-ink-500 dark:text-white/50">{formatNumber(full.length)} products · showing {formatNumber(top.length)} · {meta.sub.toLowerCase()} · available stock = {stockLabel}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-xl bg-ink-100/70 p-1 dark:bg-white/5">
            {[20, 50, 100, 0].map((n) => (
              <button key={n} onClick={() => setCount(n)}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-all ${count === n ? 'bg-gradient-to-r from-brand-500 to-accent-500 text-white shadow-glow' : 'text-ink-500 hover:text-ink-900 dark:text-white/60 dark:hover:text-white'}`}>
                {n ? `Top ${n}` : 'All'}
              </button>
            ))}
          </div>
          <button onClick={() => run('xlsx')} disabled={!!busy || !top.length} title="Excel: every detail of the products shown, with photos"
            className={`${btn} border-emerald-500/30 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300`}>
            {busy === 'xlsx' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileSpreadsheet className="h-3.5 w-3.5" />} Excel
          </button>
          <button onClick={() => run('pdf')} disabled={!!busy || !top.length} title="PDF: one page per product - photo, SKU, name, vendor, price, available stock"
            className={`${btn} border-rose-500/30 bg-rose-500/10 text-rose-600 hover:bg-rose-500/20 dark:text-rose-300`}>
            {busy === 'pdf' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileText className="h-3.5 w-3.5" />} PDF
          </button>
        </div>
      </div>
      {(step || error) && <p className={`text-xs ${error ? 'text-rose-500' : 'text-ink-500 dark:text-white/50'}`}>{error || step}</p>}

      {top.length === 0 ? (
        <p className="py-20 text-center text-sm text-ink-500 dark:text-white/50">
          {list === 'abandoned' && !useHo ? 'Abandoned carts are online only — pick Ritvaa HO.' : !stockData && meta.stock ? 'Stock data loading…' : 'No products in this list for these filters.'}
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 2xl:grid-cols-5">
          {top.map((r, i) => <Card key={`${list}-${r.sku}`} r={r} i={i} metric={metric(r)} color={meta.color}
            onClick={chartClickHandler(i, { onSelect: () => openSkuDetail(r.sku, skus), onOpen: () => setPhoto(r) })} />)}
        </div>
      )}
      <p className="flex items-center gap-1.5 text-[11px] text-ink-400 dark:text-white/40"><Truck className="h-3.5 w-3.5" />
        Sales lists use the dates picked above; Rising demand, Needs restock, Running low, Out of stock and Stop selling use the last 30 / 90 days and today's stock.
      </p>
    </div>
  );
}

function Card({ r, i, metric, color, onClick }: { r: Row; i: number; metric: [string, string, string?]; color: string; onClick: (e: React.MouseEvent) => void }) {
  const [broken, setBroken] = useState(false);
  return (
    <div role="button" tabIndex={0} onClick={onClick} onKeyDown={(e) => { if (e.key === 'Enter') onClick({ detail: 1, stopPropagation: () => undefined } as never); }}
      title="Click for stock and where it sold · double-click for its photo"
      className="glass-card flex cursor-pointer select-none flex-col overflow-hidden rounded-2xl transition-all duration-300 hover:-translate-y-1 hover:shadow-glow animate-fade-in-up"
      style={{ animationDelay: `${Math.min(i, 12) * 0.03}s` }}>
      <div className="relative aspect-square overflow-hidden bg-white">
        {r.image && !broken ? (
          <ZoomImg src={shopifyImage(r.image, 800)} alt={r.name} loading="lazy" onError={() => setBroken(true)} className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-ink-50 text-ink-300 dark:bg-white/5 dark:text-white/30"><ImageOff className="h-7 w-7" /><span className="text-[11px]">No photo</span></div>
        )}
        <span className="pointer-events-none absolute left-2 top-2 rounded-full bg-gradient-to-r from-brand-500 to-accent-500 px-2 py-0.5 text-[11px] font-bold text-white shadow">#{i + 1}</span>
        <span className="pointer-events-none absolute right-2 top-2 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-bold text-ink-700 shadow">{r.stock > 0 ? `${formatNumber(r.stock)} in stock` : 'Out of stock'}</span>
      </div>
      <div className="flex flex-1 flex-col gap-1 p-3">
        <p className="line-clamp-2 text-sm font-semibold leading-snug text-ink-900 dark:text-white" title={r.name}>{r.name}</p>
        <p className="font-mono text-[11px] text-ink-500 dark:text-white/50">{r.sku}</p>
        <div className="flex flex-wrap items-center gap-1"><SaleTag sku={r.sku} showOff={false} /></div>
        <div className="mt-auto flex items-end justify-between gap-2 pt-2">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wide text-ink-400 dark:text-white/40">Price</p>
            <p className="text-sm font-bold tabular-nums text-ink-900 dark:text-white">{r.price ? formatCurrency(r.price) : '—'}</p>
          </div>
          <div className="text-right">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-ink-400 dark:text-white/40">{metric[0]}</p>
            <p className="text-lg font-black tabular-nums leading-none" style={{ color }}>{metric[1]}</p>
          </div>
        </div>
        {metric[2] && <p className="text-right text-[10px] text-ink-500 dark:text-white/45">{metric[2]}</p>}
      </div>
    </div>
  );
}
