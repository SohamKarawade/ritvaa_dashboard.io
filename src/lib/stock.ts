/**
 * Stock data for the Stock pages and the product pages.
 *
 * Comes from /api/stock (files/load_stock.py loads the Stock folder):
 *   Ritvaa HO file  available pieces in the online warehouse (OMS export)
 *   Store file      available pieces in the store (Odoo export)
 *   Central Factory  the Ritvaa HO file's rows with Site Location = Central Factory
 *                   (factory stock: no sales or online orders of its own)
 * Only the AVAILABLE quantity is taken from the files. From the order reports:
 *   committed   online orders still pending / confirmed (not shipped yet)
 *   in transit  online orders on the way to the customer
 *   delivered   online orders delivered
 *   sold        online (cancelled / RTO left out) and store (returns taken off)
 * Total = available + committed + in transit.
 *
 * Every page can look at All stock, Ritvaa HO, Store or Central Factory. Each
 * place is matched with its own sales: Ritvaa HO with online orders, Store with
 * store bills, Central Factory with none, All (all three places) with both.
 *
 * Rules (change them here):
 *   Sales speed   units sold in the last 90 days ÷ 90 (a SKU that started
 *                 selling less than 90 days ago: ÷ its selling days, at least 30).
 *                 All = online speed + store speed.
 *   Days of stock available pieces ÷ sales speed
 *   No stock record  never in that place's stock file
 *   Out of stock  0 available
 *   Needs restock has sold before and 1 piece left, or runs out within 15 days
 *   Running low   has sold before and 2–3 pieces left, or runs out within 30 days
 *   Healthy       everything else (a piece that has never sold doesn't need restock)
 *   Fast seller   top 20 % of SKUs by units sold in 90 days (at least 2 units)
 */
import { useEffect, useState } from 'react';

const API_BASE = import.meta.env.VITE_API_BASE ?? '';

export const RESTOCK_DAYS = 15;
export const LOW_DAYS = 30;

export type StockStatus = 'out' | 'restock' | 'low' | 'healthy' | 'untracked';
export const STATUS_LABEL: Record<StockStatus, string> = {
  out: 'Out of stock', restock: 'Needs restock', low: 'Running low', healthy: 'Healthy', untracked: 'No stock record',
};
export const STATUS_COLOR: Record<StockStatus, string> = {
  out: '#e11d48', restock: '#f97316', low: '#f59e0b', healthy: '#10b981', untracked: '#64748b',
};

export type StockSource = 'all' | 'ho' | 'store' | 'central';
export const SOURCES: StockSource[] = ['all', 'ho', 'store', 'central'];
export const SOURCE_LABEL: Record<StockSource, string> = { all: 'All stock', ho: 'Ritvaa HO', store: 'Store', central: 'Central Factory' };
export const SOURCE_NOTE: Record<StockSource, string> = {
  all: 'Ritvaa HO + Store + Central Factory, with online and store sales',
  ho: 'Online warehouse, with online orders',
  store: 'Store, with store bills',
  central: 'Factory stock (Central Factory rows of the Ritvaa HO file), no sales of its own',
};
/** The stock_loc_meta location name of each place. */
export const LOCATION_NAME = { ho: 'Ritvaa HO', store: 'Store', central: 'Central Factory' } as const;
export type Place = keyof typeof LOCATION_NAME;
export const PLACES: Place[] = ['ho', 'store', 'central'];

interface RawStock {
  sku: string; name: string; name_source: string | null; sku_desc: string | null; store_name: string | null; hierarchy_code: string | null;
  category: string; collection: string; brand: string; size: string | null; vendor: string | null; vendor_desc: string | null;
  mrp: number | null; mrp_source: string | null; ho_mrp?: number | null; store_mrp?: number | null; avg_cost: number | null; base_cost?: number | null; first_seen: string | null;
  ho_available: number; ho_in_latest: boolean; ho_first_in_file: string | null; ho_last_in_file: string | null;
  store_available: number; store_in_latest: boolean; store_first_in_file: string | null; store_last_in_file: string | null;
  central_available?: number; central_in_latest?: boolean; central_first_in_file?: string | null; central_last_in_file?: string | null;
  committed: number; in_transit: number; delivered: number;
  online_all: number; online_30: number; online_60: number; online_90: number; online_value: number; online_orders: number; online_first: string | null; online_last: string | null;
  store_all: number; store_30: number; store_60: number; store_90: number; store_value: number; store_orders: number; store_first: string | null; store_last: string | null;
}

export interface LocStock {
  /** Ever in this place's stock file (false = "no stock record" there). */
  tracked: boolean;
  available: number;
  /** In the newest file of this place (not = it dropped out, counted as 0). */
  inLatest: boolean;
  firstInFile: string | null;
  lastInFile: string | null;
}

export interface Sales { all: number; d30: number; d60: number; d90: number; value: number; orders: number; first: string | null; last: string | null; speed: number }

export interface StockItem {
  sku: string;
  name: string;
  /** Where the name came from: online / store order sheets, or a stock file. */
  nameSource: string | null;
  skuDesc: string | null;
  storeName: string | null;
  category: string;
  collection: string;
  brand: string;
  size: string | null;
  vendor: string;
  /** MRP of one piece for the place being looked at (Store view: the Store file's Sales Price first) */
  mrp: number;
  mrpSource: string | null;
  /** MRP in the Ritvaa HO file / Sales Price in the Store file (null when that file has none) */
  hoMrp: number | null;
  storeMrp: number | null;
  avgCost: number | null;
  /** Base price from the Base Price folder (null when the file has none) */
  baseCost: number | null;
  firstSeen: string | null;
  /** Stock per place, from the files (Central Factory = Central rows of the Ritvaa HO file). */
  loc: { ho: LocStock; store: LocStock; central: LocStock };
  /** Online orders (from the reports): not shipped yet / on the way / delivered. */
  orders: { committed: number; transit: number; delivered: number };
  online: Sales;
  store: Sales;

  // ---- for the place being looked at (All / Ritvaa HO / Store / Central Factory) ----
  source: StockSource;
  tracked: boolean;
  inLatest: boolean;
  available: number;
  /** Committed + in transit of the view (the store has none). */
  committed: number;
  transit: number;
  /** Available + committed + in transit. */
  total: number;
  sold30: number;
  sold60: number;
  sold90: number;
  soldAll: number;
  salesValue: number;
  firstSale: string | null;
  lastSale: string | null;
  /** Units a day (last 90 days). */
  speed: number;
  /** Days the available pieces last at that speed (null = not selling). */
  daysLeft: number | null;
  status: StockStatus;
  fast: boolean;
  /** Available pieces × MRP (0 when the MRP isn't known). */
  value: number;
}

export interface StockLocMeta {
  location: string; file_name: string; stock_date: string; skus_in_file: number; pieces: number; left_out: string | null; loaded_at: string;
  /** SKUs of the file with pieces > 0 (files loaded before this was saved: null) */
  skus_with_stock?: number | null;
  /** Full path of the file loaded (on the computer running the dashboard) */
  file_path?: string | null;
  /** What the database holds for this place now */
  db_skus?: number; db_skus_with_stock?: number; db_pieces?: number;
}
export interface StockMeta {
  sales_as_of?: string; online_as_of?: string; store_as_of?: string; skus_known?: number;
  /** The SG (semi-finished goods) file loaded last */
}

export interface StockView { source: StockSource; items: StockItem[]; bySku: Map<string, StockItem>; fastMin: number }

export interface StockData {
  meta: StockMeta | null;
  locations: StockLocMeta[];
  /** All stock view (all three places). */
  items: StockItem[];
  bySku: Map<string, StockItem>;
  fastMin: number;
  views: Record<StockSource, StockView>;
}

const dayMs = 86_400_000;
const toDay = (s: string) => new Date(`${s}T00:00:00`).getTime();
const n = (v: unknown) => (typeof v === 'number' ? v : Number(v) || 0);

function sales(all: number, d30: number, d60: number, d90: number, value: number, orders: number, first: string | null, last: string | null, asOf: number): Sales {
  const sinceFirst = first ? Math.floor((asOf - toDay(first)) / dayMs) + 1 : 90;
  const sold90 = Math.max(0, d90);
  return { all: Math.max(0, all), d30: Math.max(0, d30), d60: Math.max(0, d60), d90: sold90, value, orders, first, last, speed: sold90 / Math.max(30, Math.min(90, sinceFirst)) };
}

type Base = Omit<StockItem, 'source' | 'tracked' | 'inLatest' | 'available' | 'committed' | 'transit' | 'total' | 'sold30' | 'sold60' | 'sold90' | 'soldAll' | 'salesValue' | 'firstSale' | 'lastSale' | 'speed' | 'daysLeft' | 'status' | 'fast' | 'value'>;

const minDate = (a: string | null, b: string | null) => (!a ? b : !b ? a : a < b ? a : b);
const maxDate = (a: string | null, b: string | null) => (!a ? b : !b ? a : a > b ? a : b);

/**
 * MRP of one piece at a place: that place's own file first (HO: MRP, Store:
 * Sales Price), else the other file's, else the fallback (store bills / old
 * Store files' Average Cost).
 */
export function priceAt(i: Pick<StockItem, 'hoMrp' | 'storeMrp' | 'mrp'>, place: Place): number {
  // Central Factory rows come from the Ritvaa HO file, so they carry its MRP
  return (place === 'store' ? i.storeMrp || i.hoMrp : i.hoMrp || i.storeMrp) || i.mrp || 0;
}
const sourceAt = (b: Base, place: Place): string | null =>
  (place === 'store' ? (b.storeMrp ? 'store sales price' : b.hoMrp ? 'stock file' : null) : (b.hoMrp ? 'stock file' : b.storeMrp ? 'store sales price' : null)) ?? b.mrpSource;

function viewItem(b: Base, src: StockSource, places?: Record<Place, boolean>): StockItem {
  const useHo = places ? places.ho : src === 'all' || src === 'ho';
  const useStore = places ? places.store : src === 'all' || src === 'store';
  const useCentral = places ? places.central : src === 'all' || src === 'central';
  const tracked = (useHo && b.loc.ho.tracked) || (useStore && b.loc.store.tracked) || (useCentral && b.loc.central.tracked);
  const available = (useHo ? b.loc.ho.available : 0) + (useStore ? b.loc.store.available : 0) + (useCentral ? b.loc.central.available : 0);
  const committed = useHo ? b.orders.committed : 0;
  const transit = useHo ? b.orders.transit : 0;
  const on = useHo ? b.online : null;
  const st = useStore ? b.store : null;
  const sold30 = (on?.d30 ?? 0) + (st?.d30 ?? 0);
  const sold60 = (on?.d60 ?? 0) + (st?.d60 ?? 0);
  const sold90 = (on?.d90 ?? 0) + (st?.d90 ?? 0);
  const soldAll = (on?.all ?? 0) + (st?.all ?? 0);
  const speed = (on?.speed ?? 0) + (st?.speed ?? 0);
  const daysLeft = speed > 0 ? available / speed : null;
  const hasSold = soldAll > 0;
  let status: StockStatus = 'healthy';
  if (!tracked) status = 'untracked';
  else if (available <= 0) status = 'out';
  else if ((hasSold && available <= 1) || (daysLeft !== null && daysLeft < RESTOCK_DAYS)) status = 'restock';
  else if ((hasSold && available <= 3) || (daysLeft !== null && daysLeft < LOW_DAYS)) status = 'low';
  return {
    ...b,
    source: src,
    tracked,
    inLatest: (useHo && b.loc.ho.inLatest) || (useStore && b.loc.store.inLatest) || (useCentral && b.loc.central.inLatest),
    available,
    committed,
    transit,
    total: available + committed + transit,
    sold30, sold60, sold90, soldAll,
    salesValue: (on?.value ?? 0) + (st?.value ?? 0),
    firstSale: minDate(on?.first ?? null, st?.first ?? null),
    lastSale: maxDate(on?.last ?? null, st?.last ?? null),
    speed, daysLeft, status,
    fast: false,
    // MRP shown for the view; value = each place's pieces at that place's own MRP
    mrp: priceAt(b, src === 'store' ? 'store' : 'ho'),
    mrpSource: sourceAt(b, src === 'store' ? 'store' : 'ho'),
    value: (useHo ? b.loc.ho.available * priceAt(b, 'ho') : 0) + (useStore ? b.loc.store.available * priceAt(b, 'store') : 0)
      + (useCentral ? b.loc.central.available * priceAt(b, 'central') : 0),
  };
}

function makeView(base: Base[], src: StockSource, places?: Record<Place, boolean>): StockView {
  const items = base.map((b) => viewItem(b, src, places));
  // Fast sellers: top 20 % by units sold in 90 days, at least 2 units
  const sold = items.map((i) => i.sold90).filter((v) => v > 0).sort((a, b) => b - a);
  const fastMin = Math.max(2, sold.length ? sold[Math.max(0, Math.ceil(sold.length * 0.2) - 1)] : 2);
  for (const i of items) i.fast = i.sold90 >= fastMin;
  return { source: src, items, bySku: new Map(items.map((i) => [i.sku, i])), fastMin };
}

function build(raw: { meta: StockMeta | null; locations?: StockLocMeta[]; items: RawStock[] }): StockData {
  const today = Date.now();
  const onAsOf = raw.meta?.online_as_of ? toDay(raw.meta.online_as_of) : today;
  const stAsOf = raw.meta?.store_as_of ? toDay(raw.meta.store_as_of) : today;
  const base: Base[] = raw.items.map((r) => ({
    sku: r.sku,
    name: r.name || r.sku,
    nameSource: r.name_source,
    skuDesc: r.sku_desc,
    storeName: r.store_name,
    category: r.category || 'Unmapped',
    collection: r.collection || 'Unmapped',
    brand: r.brand || 'Unmapped',
    size: r.size,
    vendor: [r.vendor, r.vendor_desc].filter(Boolean).join(' · ') || 'Not specified',
    mrp: n(r.mrp),
    mrpSource: r.mrp_source,
    hoMrp: r.ho_mrp ? n(r.ho_mrp) : null,
    storeMrp: r.store_mrp ? n(r.store_mrp) : null,
    avgCost: r.avg_cost === null ? null : n(r.avg_cost),
    baseCost: r.base_cost ? n(r.base_cost) : null,
    firstSeen: r.first_seen,
    loc: {
      ho: { tracked: !!r.ho_last_in_file, available: Math.max(0, n(r.ho_available)), inLatest: !!r.ho_in_latest, firstInFile: r.ho_first_in_file, lastInFile: r.ho_last_in_file },
      store: { tracked: !!r.store_last_in_file, available: Math.max(0, n(r.store_available)), inLatest: !!r.store_in_latest, firstInFile: r.store_first_in_file, lastInFile: r.store_last_in_file },
      central: { tracked: !!r.central_last_in_file, available: Math.max(0, n(r.central_available)), inLatest: !!r.central_in_latest, firstInFile: r.central_first_in_file ?? null, lastInFile: r.central_last_in_file ?? null },
    },
    orders: { committed: Math.max(0, n(r.committed)), transit: Math.max(0, n(r.in_transit)), delivered: Math.max(0, n(r.delivered)) },
    online: sales(n(r.online_all), n(r.online_30), n(r.online_60), n(r.online_90), n(r.online_value), n(r.online_orders), r.online_first, r.online_last, onAsOf),
    store: sales(n(r.store_all), n(r.store_30), n(r.store_60), n(r.store_90), n(r.store_value), n(r.store_orders), r.store_first, r.store_last, stAsOf),
  }));
  const views = { all: makeView(base, 'all'), ho: makeView(base, 'ho'), store: makeView(base, 'store'), central: makeView(base, 'central') };
  return { meta: raw.meta, locations: raw.locations ?? [], items: views.all.items, bySku: views.all.bySku, fastMin: views.all.fastMin, views };
}

const hoCentralViews = new WeakMap<StockData, StockView>();
/**
 * Ritvaa HO + Central Factory together, with online sales (Products page "Ritvaa HO":
 * the stock online orders are served from). Same rules as the other views.
 */
export function hoCentralView(data: StockData): StockView {
  let v = hoCentralViews.get(data);
  if (!v) {
    v = makeView(data.views.all.items as unknown as Base[], 'ho', { ho: true, store: false, central: true });
    hoCentralViews.set(data, v);
  }
  return v;
}

/** Pieces to order so the SKU lasts `days` days at its current speed. */
export function stockUp(i: StockItem, days: number): number {
  const need = Math.ceil(i.speed * days) - i.available;
  if (need > 0) return need;
  return i.available <= 0 && i.sold90 > 0 ? 1 : 0;
}

let cache: StockData | null = null;
let cachedAt = 0;
/** Stock data older than this is fetched again when a Stock page opens or the tab comes back. */
const FRESH_MS = 30_000;
let pending: Promise<StockData> | null = null;
const listeners = new Set<(d: StockData) => void>();

export async function loadStock(force = false): Promise<StockData> {
  if (cache && !force) return cache;
  if (pending && !force) return pending;
  pending = (async () => {
    const res = await fetch(`${API_BASE}/api/stock`, { credentials: 'same-origin' });
    if (!res.ok) throw new Error(`Stock data: ${res.status}`);
    const data = build(await res.json());
    cache = data;
    cachedAt = Date.now();
    listeners.forEach((l) => l(data));
    return data;
  })();
  try {
    return await pending;
  } finally {
    pending = null;
  }
}

/** Stock data in a component (loads once, shared by every page). */
export function useStock(): { data: StockData | null; error: string | null; reload: () => void } {
  const [data, setData] = useState<StockData | null>(cache);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const l = (d: StockData) => setData(d);
    listeners.add(l);
    // Shown at once from memory, then fetched again if older than 30 s - so a new stock or
    // SG file shows up without pressing refresh or reloading the browser.
    const refresh = (force: boolean) => loadStock(force).then(setData).catch((e) => setError(e instanceof Error ? e.message : String(e)));
    if (!cache) refresh(false);
    else if (Date.now() - cachedAt > FRESH_MS) refresh(true);
    const onFocus = () => { if (document.visibilityState === 'visible' && Date.now() - cachedAt > FRESH_MS) refresh(true); };
    document.addEventListener('visibilitychange', onFocus);
    window.addEventListener('focus', onFocus);
    return () => {
      listeners.delete(l);
      document.removeEventListener('visibilitychange', onFocus);
      window.removeEventListener('focus', onFocus);
    };
  }, []);
  return { data, error, reload: () => { setError(null); loadStock(true).catch((e) => setError(String(e))); } };
}

// ---- which place the Stock pages look at (shared by the pages, remembered) ----
let source: StockSource = (() => {
  try {
    const v = localStorage.getItem('ritvaa-stock-source');
    return v === 'ho' || v === 'store' || v === 'central' || v === 'all' ? v : 'all';
  } catch { return 'all'; }
})();
const sourceListeners = new Set<(s: StockSource) => void>();

export function useStockSource(): [StockSource, (s: StockSource) => void] {
  const [s, setS] = useState<StockSource>(source);
  useEffect(() => {
    sourceListeners.add(setS);
    return () => { sourceListeners.delete(setS); };
  }, []);
  const set = (v: StockSource) => {
    source = v;
    try { localStorage.setItem('ritvaa-stock-source', v); } catch { /* private window */ }
    sourceListeners.forEach((l) => l(v));
  };
  return [s, set];
}

export interface StockHistoryDay { day: string; ho: number | null; store: number | null; central?: number | null }
export async function fetchStockHistory(sku: string): Promise<StockHistoryDay[]> {
  const res = await fetch(`${API_BASE}/api/stock/history?sku=${encodeURIComponent(sku)}`, { credentials: 'same-origin' });
  return res.ok ? res.json() : [];
}

export function daysText(d: number | null): string {
  if (d === null) return 'Not selling';
  if (d < 1) return 'Under a day';
  if (d > 365) return '1 year +';
  return `${Math.round(d)} days`;
}

/** The file of one place, e.g. for "Ritvaa HO stock as of …". */
export function locMeta(data: StockData, loc: 'Ritvaa HO' | 'Store' | 'Central Factory'): StockLocMeta | undefined {
  return data.locations.find((l) => l.location === loc);
}
