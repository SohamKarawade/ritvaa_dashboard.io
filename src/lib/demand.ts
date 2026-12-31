// ---------------------------------------------------------------------------
//  Demand events — one row per product line from the three places a product
//  shows demand, used by the Smart Pricing and Trending pages:
//
//   • online  — Product_Detail lines of online orders that count as a sale
//               (cancelled / RTO / returned orders left out);
//   • store   — store bill lines sold (returns taken off, like Store pages);
//   • cart    — abandoned-cart lines still open (recovered carts became orders
//               and are already in "online"), repeat carts of the same
//               customer leaving the same products again left out, free gift
//               lines left out.
//
//  Dashboard filters: the date range picks the days; category / collection /
//  brand / gender / vendor apply to every line (a cart line's gender comes from
//  the same SKU in the order sheets); channel / payment / delivery partner
//  only exist for online orders; state / city keep online orders and store bills
//  with that customer address — carts have no address, so they are left out
//  while a place is picked.
// ---------------------------------------------------------------------------

import type { Filters } from './types';
import { filterOrders, getAllOrders, getProductLines, getSkuImage } from './analytics';
import { canonState, sameCity, sameState, titleCase } from './geo';
import { billLocation, defaultStoreFilters, filterBills, soldLines, type StoreBill, type StoreFilters } from './storeData';
import type { AbandonedData } from './abandoned';

export type DemandKind = 'online' | 'store' | 'cart';

export interface DemandEvent {
  kind: DemandKind;
  sku: string;          // upper-case; '' when the line has none
  key: string;          // sku, or "name:<name>" when there is no SKU
  name: string;
  category: string;
  collection: string;
  brand: string;
  vendor: string;
  date: string;         // YYYY-MM-DD
  qty: number;
  /** Line amount: paid (online / store) or cart offer value */
  value: number;
  /** Price of one piece on this line */
  unit: number;
  state: string;
  city: string;
  /** Customer: phone (online), store customer key, or cart id */
  cust: string;
  custName: string;
  /** Order / bill / cart id */
  ref: string;
  image: string;
}

const up = (s: string) => (s || '').trim().toUpperCase();
const on = (v: string | undefined) => !!v && v !== 'All';
export const ymdOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const addDays = (ymd: string, n: number) => {
  const d = new Date(`${ymd}T00:00:00`);
  d.setDate(d.getDate() + n);
  return ymdOf(d);
};
export const daysBetween = (a: string, b: string) =>
  Math.round((new Date(`${b}T00:00:00`).getTime() - new Date(`${a}T00:00:00`).getTime()) / 86_400_000);

/** SKU → gender from the online and store order lines (cart lines have no gender). */
let genderCache: { lines: unknown; map: Map<string, string> } | null = null;
function genderOf(sku: string, storeReady: boolean): string {
  const lines = getProductLines();
  if (!genderCache || genderCache.lines !== lines) {
    const map = new Map<string, string>();
    for (const l of lines) if (l.sku && l.gender) map.set(up(l.sku), l.gender);
    if (storeReady) for (const l of soldLines({ ...defaultStoreFilters })) if (l.sku && l.gender && !map.has(up(l.sku))) map.set(up(l.sku), l.gender);
    genderCache = { lines, map };
  }
  return genderCache.map.get(sku) ?? '';
}

export interface CollectOptions {
  abandoned: AbandonedData | null;
  storeReady: boolean;
}

/** Every demand line between start and end (YYYY-MM-DD, both included). */
export function collectDemand(f: Filters, start: string, end: string, o: CollectOptions): DemandEvent[] {
  const out: DemandEvent[] = [];
  const placeOn = !!f.state || !!f.city;
  const prodOk = (x: { category: string; collection: string; brand: string; vendor: string; gender?: string }) =>
    (!on(f.category) || x.category === f.category)
    && (!on(f.collection) || x.collection === f.collection)
    && (!on(f.brand) || (x.brand || '').toLowerCase() === f.brand.toLowerCase())
    && (!on(f.vendor) || x.vendor === f.vendor)
    && (!on(f.gender) || x.gender === f.gender);

  // ---- online ----
  const orderFilters: Filters = {
    ...f, dateRange: 'custom', customStart: start, customEnd: end, status: 'All', orderId: undefined, price: undefined,
    category: 'All', collection: 'All', brand: 'All', gender: 'All', vendor: 'All',
  };
  const orders = new Map(
    filterOrders(getAllOrders(), orderFilters)
      .filter((x) => x.status !== 'cancelled' && x.status !== 'rto' && x.status !== 'returned')
      .map((x) => [x.id, x]),
  );
  for (const l of getProductLines()) {
    const ord = orders.get(l.orderId);
    if (!ord || !(l.qty > 0) || !prodOk(l)) continue;
    const unit = l.amount / l.qty;
    if (unit < 10) continue; // free gift lines
    const sku = up(l.sku);
    const phone = (ord.details?.phone || '').replace(/\D/g, '').slice(-10);
    out.push({
      kind: 'online', sku, key: sku || `name:${l.name}`, name: l.name, category: l.category, collection: l.collection, brand: l.brand, vendor: l.vendor,
      date: ord.date.slice(0, 10), qty: l.qty, value: l.amount, unit,
      state: canonState(ord.state) ?? titleCase(ord.state || ''), city: titleCase(ord.city || ''),
      cust: phone.length === 10 && !/^(\d)\1{9}$/.test(phone) ? `p${phone}` : `n${(ord.customer || '').trim().toLowerCase()}`,
      custName: titleCase(ord.customer || ''), ref: ord.id, image: '',
    });
  }

  // ---- store ----
  if (o.storeReady) {
    const sf: StoreFilters = {
      ...defaultStoreFilters, dateRange: 'custom', customStart: start, customEnd: end,
      category: f.category, collection: f.collection, brand: 'All', gender: f.gender || 'All', vendor: f.vendor || 'All',
    };
    const bills = new Map<string, StoreBill>(filterBills(sf).map((b) => [b.id, b]));
    for (const l of soldLines(sf)) {
      if (l.isReturn || !(l.qty > 0) || !prodOk(l)) continue;
      if (l.price < 10 && l.amount / l.qty < 10) continue;
      const b = bills.get(l.billId);
      const loc = b ? billLocation(b) : null;
      const state = loc?.byCustomer ? loc.state : '';
      const city = loc?.byCustomer ? loc.city : '';
      if (placeOn && (!state || (f.state && !sameState(state, f.state)) || (f.city && !sameCity(city, f.city)))) continue;
      const sku = up(l.sku);
      out.push({
        kind: 'store', sku, key: sku || `name:${l.name}`, name: l.name, category: l.category, collection: l.collection, brand: l.brand, vendor: l.vendor,
        date: l.date, qty: l.qty, value: l.amount, unit: l.amount / l.qty || l.price,
        state, city, cust: `s${l.custKey || l.billId}`, custName: titleCase(b?.customer || ''), ref: l.billId, image: '',
      });
    }
  }

  // ---- abandoned carts ----
  if (o.abandoned && !placeOn) {
    for (const c of o.abandoned.carts) {
      if (c.recovered || c.repeat || !c.date || c.date < start || c.date > end) continue;
      for (const i of o.abandoned.byCart.get(c.id) ?? []) {
        if (i.free || !(i.qty > 0)) continue;
        const sku = up(i.sku);
        const g = on(f.gender) ? genderOf(sku, o.storeReady) : '';
        if (!prodOk({ ...i, gender: g })) continue;
        const value = i.offer || i.value;
        out.push({
          kind: 'cart', sku, key: sku || `name:${i.name}`, name: i.name, category: i.category, collection: i.collection, brand: i.brand, vendor: i.vendor,
          date: c.date, qty: i.qty, value, unit: value / i.qty,
          state: '', city: '', cust: `c${c.id}`, custName: c.name, ref: c.id, image: i.image,
        });
      }
    }
  }
  return out;
}

export interface Span { start: string; end: string }
export interface SourceSpans { online: Span | null; store: Span | null; cart: Span | null }

/** First and last day each source has data for (never after today). */
export function sourceSpans(o: CollectOptions): SourceSpans {
  const today = ymdOf(new Date());
  const span = (dates: Iterable<string>): Span | null => {
    let a = '', b = '';
    for (const d of dates) { if (!d) continue; if (!a || d < a) a = d; if (!b || d > b) b = d; }
    return a ? { start: a, end: b > today ? today : b } : null;
  };
  return {
    online: span(getAllOrders().map((x) => x.date.slice(0, 10))),
    store: o.storeReady ? span(filterBills({ ...defaultStoreFilters }).map((b) => b.date)) : null,
    cart: o.abandoned ? span(o.abandoned.carts.map((c) => c.date)) : null,
  };
}

/** The latest day both online orders and carts have (online alone when there are no carts). */
export function commonEnd(sp: SourceSpans): string {
  const ends = [sp.online?.end, sp.cart?.end].filter(Boolean) as string[];
  if (!ends.length) return sp.store?.end ?? ymdOf(new Date());
  return ends.sort()[0];
}

const SOURCE_NAME: Record<keyof SourceSpans, string> = { online: 'Online orders', store: 'Store bills', cart: 'Abandoned carts' };
const nice = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
/** "Store bills go up to 29 Sept 2026" notes for the sources that don't cover from–to. */
export function coverageNotes(sp: SourceSpans, from: string, to: string): string[] {
  const out: string[] = [];
  for (const k of ['online', 'store', 'cart'] as (keyof SourceSpans)[]) {
    const s = sp[k];
    if (!s) continue;
    if (s.end < from || s.start > to) out.push(`${SOURCE_NAME[k]}: no data in these days (they cover ${nice(s.start)} – ${nice(s.end)})`);
    else {
      if (s.start > from) out.push(`${SOURCE_NAME[k]} start ${nice(s.start)}`);
      if (s.end < to) out.push(`${SOURCE_NAME[k]} go up to ${nice(s.end)}`);
    }
  }
  return out;
}

/** Photo + website title of a SKU (the website), else the cart photo. */
export function productLook(sku: string, fallbackImage = ''): { image: string | null; title: string | null; url: string | null } {
  const w = sku ? getSkuImage(sku) : undefined;
  return { image: w?.image || fallbackImage || null, title: w?.title || null, url: w?.url || null };
}
