// ---------------------------------------------------------------------------
//  Abandoned Cart page — data from /api/abandoned (files\load_abandoned.py
//  loads the cleaned Excel from the "Abandoned Cart" folder).
//
//  What is counted:
//   • a cart = one row of the "Order Wise" sheet; test / internal entries are
//     always left out;
//   • abandoned = status "open" (not recovered); recovered carts are shown
//     separately ("Recovered");
//   • cart value = the sheet's "Cart Value (INR)";
//   • products (units, value per product / category / collection) = the
//     "Product Wise" lines, free / zero-price gift items left out; value =
//     the line's MRP value (what the cart value is made of);
//   • "Unique carts" leaves out repeat carts (the same customer leaving the
//     same products again).
//  Dates follow the dashboard's date filter (cart created date). Category /
//  collection / brand filters keep the carts holding a matching product.
// ---------------------------------------------------------------------------

import type { Filters } from './types';
import { getAllOrders, getProductLines, getSkuImage, periodRange, type GalleryItem, type SkuGalleryData } from './analytics';
import { WEEKDAYS, type DayHourCell } from './storeData';

export interface Cart {
  id: string;
  checkoutId: string;
  at: string;          // 2026-10-04T13:20:05
  date: string;        // 2026-10-04
  hour: number | null;
  weekday: string;
  type: string;
  stage: string;
  recovered: boolean;
  name: string;
  email: string;
  phone: string;
  source: string;      // Channel column: Facebook / Instagram / Google …
  medium: string;
  campaign: string;
  whatsapp: boolean | null;
  products: number;
  qty: number;
  value: number;
  mrp: number;
  offer: number;
  hasProducts: boolean;
  repeat: boolean;
}

export interface CartItem {
  cartId: string;
  line: number;
  name: string;
  sku: string;
  collection: string;
  category: string;
  brand: string;
  vendor: string;
  qty: number;
  value: number;       // line MRP value
  offer: number;
  free: boolean;
  image: string;
}

export interface AbandonedData { carts: Cart[]; items: CartItem[]; byCart: Map<string, CartItem[]>; loaded: { files: string; loaded_at: string } | null; tests: number }

// ---- names shown like the rest of the dashboard ----
const COLLECTION_FIX: Record<string, string> = { khoobsoorat: 'Khoobsurat' };
const titleCase = (s: string) => s.toLowerCase().replace(/(^|[\s(/-])([a-z])/g, (_m, a, b) => a + b.toUpperCase());
const fixCollection = (s: string) => COLLECTION_FIX[s.toLowerCase().replace(/[^a-z]/g, '')] ?? (s || 'Unknown');
const fixBrand = (s: string) => (s ? titleCase(s) : 'Unknown');

export const STAGE_ORDER = ['browse', 'cart', 'contact', 'address', 'payment', 'checkout_summary'];
export const STAGE_LABEL: Record<string, string> = {
  browse: 'Browsing', cart: 'Cart', contact: 'Contact details', address: 'Address', payment: 'Payment', checkout_summary: 'Order summary',
};
export const stageLabel = (s: string) => STAGE_LABEL[s] ?? (s ? titleCase(s.replace(/_/g, ' ')) : 'Not known');
export const TYPE_LABEL: Record<string, string> = { checkout: 'Checkout', session: 'Browsing session', cart: 'Cart' };

export const VALUE_BANDS: { label: string; lo: number; hi: number }[] = [
  { label: 'Under ₹5K', lo: 0, hi: 4999.99 },
  { label: '₹5K – 10K', lo: 5000, hi: 9999.99 },
  { label: '₹10K – 20K', lo: 10000, hi: 19999.99 },
  { label: '₹20K – 50K', lo: 20000, hi: 49999.99 },
  { label: '₹50K+', lo: 50000, hi: Infinity },
];

// ---- loading ----
let cache: Promise<AbandonedData> | null = null;
const n = (v: unknown) => (typeof v === 'number' ? v : Number(v) || 0);
const t = (v: unknown) => (v == null ? '' : String(v)).trim();

export function loadAbandoned(force = false): Promise<AbandonedData> {
  if (cache && !force) return cache;
  cache = (async () => {
    const res = await fetch('/api/abandoned', { credentials: 'same-origin' });
    if (!res.ok) throw new Error(`Abandoned carts: HTTP ${res.status}`);
    const d = await res.json();
    let tests = 0;
    const carts: Cart[] = [];
    for (const r of d.carts ?? []) {
      if (r.is_test) { tests++; continue; }
      const at = t(r.created_at);
      const date = at.slice(0, 10);
      const hh = at.length >= 13 ? Number(at.slice(11, 13)) : NaN;
      const hasTime = at.length >= 19 && at.slice(11, 19) !== '00:00:00';
      const wd = date ? WEEKDAYS[(new Date(date + 'T00:00:00').getDay() + 6) % 7] : '';
      carts.push({
        id: t(r.cart_id), checkoutId: t(r.checkout_id), at, date,
        hour: hasTime && Number.isFinite(hh) ? hh : null, weekday: wd,
        type: t(r.cart_type), stage: t(r.drop_stage), recovered: !!r.recovered || /^converted/i.test(t(r.status)),
        name: t(r.customer_name), email: t(r.email), phone: t(r.phone),
        source: t(r.channel) || 'Not Tracked', medium: t(r.utm_medium), campaign: t(r.utm_campaign),
        whatsapp: r.whatsapp_consent == null ? null : !!r.whatsapp_consent,
        products: n(r.products_count), qty: n(r.total_qty), value: n(r.cart_value), mrp: n(r.mrp_total), offer: n(r.offer_total),
        hasProducts: !!r.has_products, repeat: !!r.repeat_cart,
      });
    }
    const ids = new Set(carts.map((c) => c.id));
    const items: CartItem[] = [];
    const byCart = new Map<string, CartItem[]>();
    for (const r of d.items ?? []) {
      if (r.is_test || !ids.has(t(r.cart_id))) continue;
      const it: CartItem = {
        cartId: t(r.cart_id), line: n(r.line_no), name: t(r.product_name) || t(r.name_in_cart) || 'Unknown product',
        sku: t(r.sku).toUpperCase(), collection: fixCollection(t(r.collection)), category: t(r.category) || 'Unknown',
        brand: fixBrand(t(r.brand)), vendor: t(r.vendor) || 'Other', qty: n(r.quantity) || 1,
        value: n(r.line_mrp), offer: n(r.line_offer), free: !!r.is_free, image: t(r.image_url),
      };
      items.push(it);
      const a = byCart.get(it.cartId);
      if (a) a.push(it); else byCart.set(it.cartId, [it]);
    }
    return { carts, items, byCart, loaded: d.loaded ?? null, tests };
  })();
  cache.catch(() => { cache = null; });
  return cache;
}

// ---- filters ----
/** The page's own click filters (on top of the dashboard's date / category / collection / brand). */
export interface CartFilters {
  source?: string;
  stage?: string;
  type?: string;
  campaign?: string;
  band?: string;
  sku?: string;
  weekday?: string;
  hour?: string;
  vendor?: string;
  date?: string;
  outcome?: 'abandoned' | 'recovered';
}
export const CART_FILTER_NAMES: Record<keyof CartFilters, string> = {
  source: 'Source', stage: 'Left at', type: 'Type', campaign: 'Campaign', band: 'Cart value', sku: 'Product',
  weekday: 'Day', hour: 'Hour', vendor: 'Vendor', date: 'Date', outcome: 'Outcome',
};

export interface Scope {
  /** Carts in scope (abandoned + recovered) */
  carts: Cart[];
  /** Product lines of those carts that match the product filters (free items left out) */
  items: CartItem[];
  /** Carts / lines before the page's own clicks on that dimension (so a clicked chart still shows all its bars) */
}

const productFilterOn = (f: Filters) => f.category !== 'All' || f.collection !== 'All' || f.brand !== 'All' || (f.vendor && f.vendor !== 'All');
function itemMatches(i: CartItem, f: Filters, c: CartFilters): boolean {
  if (f.category !== 'All' && i.category !== f.category) return false;
  if (f.collection !== 'All' && i.collection !== f.collection) return false;
  if (f.brand !== 'All' && i.brand.toLowerCase() !== f.brand.toLowerCase()) return false;
  if (f.vendor && f.vendor !== 'All' && i.vendor !== f.vendor) return false;
  if (c.vendor && i.vendor !== c.vendor) return false;
  if (c.sku && i.sku !== c.sku) return false;
  return true;
}

export function bandOf(v: number): string {
  return (VALUE_BANDS.find((b) => v >= b.lo && v <= b.hi) ?? VALUE_BANDS[0]).label;
}

/**
 * Carts + product lines for the page. `skip` leaves out the page's own
 * click filter on one dimension (so that chart keeps all its bars and just
 * highlights the clicked one).
 */
export function scope(data: AbandonedData, f: Filters, c: CartFilters, unique: boolean, skip?: keyof CartFilters): Scope {
  const cc: CartFilters = skip ? { ...c, [skip]: undefined } : c;
  const { start, end } = periodRange(f);
  const s = ymd(start), e = ymd(end);
  const prodOn = productFilterOn(f) || !!cc.sku || !!cc.vendor;
  const carts: Cart[] = [];
  const items: CartItem[] = [];
  for (const cart of data.carts) {
    if (!cart.date || cart.date < s || cart.date > e) continue;
    if (unique && cart.repeat) continue;
    if (cc.source && cart.source !== cc.source) continue;
    if (cc.stage && cart.stage !== cc.stage) continue;
    if (cc.type && cart.type !== cc.type) continue;
    if (cc.campaign && (cart.campaign || 'Not tracked') !== cc.campaign) continue;
    if (cc.band && bandOf(cart.value) !== cc.band) continue;
    if (cc.weekday && cart.weekday !== cc.weekday) continue;
    if (cc.hour && String(cart.hour ?? '') !== cc.hour) continue;
    if (cc.date && cart.date !== cc.date) continue;
    if (cc.outcome === 'abandoned' && cart.recovered) continue;
    if (cc.outcome === 'recovered' && !cart.recovered) continue;
    const lines = (data.byCart.get(cart.id) ?? []).filter((i) => !i.free && itemMatches(i, f, cc));
    if (prodOn && !lines.length) continue;
    carts.push(cart);
    items.push(...lines);
  }
  return { carts, items };
}

function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// ---- numbers ----
export interface CartKpis {
  carts: number; value: number; avg: number; customers: number; units: number; skus: number;
  recovered: number; recoveredValue: number; recoveryRate: number;
  paymentStage: number; paymentValue: number;
  repeats: number; uniqueValue: number;
  noProducts: number; noProductsValue: number;
  whatsappYes: number; whatsappAsked: number; repeatCustomers: number;
}

const custKey = (c: Cart) => {
  const p = c.phone.replace(/\D/g, '');
  return p.length >= 10 ? `p${p.slice(-10)}` : c.email ? `e${c.email.toLowerCase()}` : c.name ? `n${c.name.toLowerCase()}` : `c${c.id}`;
};

export function kpis(s: Scope): CartKpis {
  const open = s.carts.filter((c) => !c.recovered);
  const rec = s.carts.filter((c) => c.recovered);
  const openIds = new Set(open.map((c) => c.id));
  const openItems = s.items.filter((i) => openIds.has(i.cartId));
  const sum = (cs: Cart[]) => cs.reduce((a, c) => a + c.value, 0);
  const custs = new Map<string, number>();
  for (const c of open) custs.set(custKey(c), (custs.get(custKey(c)) ?? 0) + 1);
  const pay = open.filter((c) => c.stage === 'payment' || c.stage === 'checkout_summary');
  const noP = open.filter((c) => !c.hasProducts);
  return {
    carts: open.length, value: sum(open), avg: open.length ? sum(open) / open.length : 0,
    customers: custs.size, units: openItems.reduce((a, i) => a + i.qty, 0), skus: new Set(openItems.map((i) => i.sku || i.name)).size,
    recovered: rec.length, recoveredValue: sum(rec), recoveryRate: s.carts.length ? (rec.length / s.carts.length) * 100 : 0,
    paymentStage: pay.length, paymentValue: sum(pay),
    repeats: open.filter((c) => c.repeat).length, uniqueValue: sum(open.filter((c) => !c.repeat)),
    noProducts: noP.length, noProductsValue: sum(noP),
    whatsappYes: open.filter((c) => c.phone && c.whatsapp === true).length,
    whatsappAsked: open.filter((c) => c.whatsapp !== null).length,
    repeatCustomers: [...custs.values()].filter((v) => v > 1).length,
  };
}

/** Abandoned carts per day (value + count). */
export function series(s: Scope): { label: string; date: string; value: number; carts: number }[] {
  const m = new Map<string, { value: number; carts: number }>();
  for (const c of s.carts) {
    if (c.recovered) continue;
    const e = m.get(c.date) ?? { value: 0, carts: 0 };
    e.value += c.value; e.carts += 1;
    m.set(c.date, e);
  }
  if (!m.size) return [];
  const days = [...m.keys()].sort();
  const out: { label: string; date: string; value: number; carts: number }[] = [];
  const d = new Date(days[0] + 'T00:00:00'), last = new Date(days[days.length - 1] + 'T00:00:00');
  while (d <= last) {
    const k = ymd(d);
    const e = m.get(k) ?? { value: 0, carts: 0 };
    out.push({ label: d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }), date: k, ...e });
    d.setDate(d.getDate() + 1);
  }
  return out;
}

export interface Bucket { name: string; carts: number; value: number; units: number }

/** Group abandoned carts by a cart field. */
export function byCart(s: Scope, key: (c: Cart) => string, order?: string[]): Bucket[] {
  const m = new Map<string, Bucket>();
  for (const c of s.carts) {
    if (c.recovered) continue;
    const k = key(c);
    const b = m.get(k) ?? { name: k, carts: 0, value: 0, units: 0 };
    b.carts += 1; b.value += c.value; b.units += c.qty;
    m.set(k, b);
  }
  const out = [...m.values()];
  if (order) return order.map((o) => m.get(o)).filter((b): b is Bucket => !!b).concat(out.filter((b) => !order.includes(b.name)));
  return out.sort((a, b) => b.value - a.value);
}

/** Group abandoned product lines (units, value, carts holding it). */
export function byItem(s: Scope, key: (i: CartItem) => string): Bucket[] {
  const open = new Set(s.carts.filter((c) => !c.recovered).map((c) => c.id));
  const m = new Map<string, Bucket & { ids: Set<string> }>();
  for (const i of s.items) {
    if (!open.has(i.cartId)) continue;
    const k = key(i);
    const b = m.get(k) ?? { name: k, carts: 0, value: 0, units: 0, ids: new Set<string>() };
    b.units += i.qty; b.value += i.value; b.ids.add(i.cartId);
    m.set(k, b);
  }
  return [...m.values()].map(({ ids, ...b }) => ({ ...b, carts: ids.size })).sort((a, b) => b.units - a.units || b.value - a.value);
}

export function dayHour(s: Scope): { cells: DayHourCell[]; noTime: number } {
  const m = new Map<string, DayHourCell>();
  let noTime = 0;
  for (const c of s.carts) {
    if (c.recovered) continue;
    if (c.hour === null) { noTime++; continue; }
    const k = `${c.weekday}|${c.hour}`;
    const e = m.get(k) ?? { weekday: c.weekday, hour: c.hour, revenue: 0, orders: 0 };
    e.revenue += c.value; e.orders += 1;
    m.set(k, e);
  }
  return { cells: [...m.values()], noTime };
}

// ---- products ----
export interface TopProduct {
  sku: string; name: string; category: string; collection: string; brand: string; vendor: string;
  units: number; value: number; carts: number; last: string; image: string | null; url: string | null;
  /** Units SOLD online in the same period (Product_Detail, cancelled / RTO left out) */
  sold: number;
}

/** Units sold online per SKU in the dashboard's period (for "left in carts vs sold"). */
function soldBySku(f: Filters): Map<string, number> {
  const { start, end } = periodRange(f);
  const ok = new Map<string, boolean>();
  for (const o of getAllOrders()) {
    const d = new Date(o.date);
    ok.set(o.id, d >= start && d <= end && o.status !== 'cancelled' && o.status !== 'rto' && o.status !== 'returned');
  }
  const m = new Map<string, number>();
  for (const l of getProductLines()) {
    if (!ok.get(l.orderId)) continue;
    const k = (l.sku || '').trim().toUpperCase();
    if (k) m.set(k, (m.get(k) ?? 0) + l.qty);
  }
  return m;
}

export function imageOf(sku: string, fallback: string): string | null {
  const img = sku ? getSkuImage(sku)?.image : null;
  return img || fallback || null;
}

export function topProducts(s: Scope, f: Filters): TopProduct[] {
  const open = new Map(s.carts.filter((c) => !c.recovered).map((c) => [c.id, c]));
  const sold = soldBySku(f);
  const m = new Map<string, TopProduct & { ids: Set<string> }>();
  for (const i of s.items) {
    const cart = open.get(i.cartId);
    if (!cart) continue;
    const k = i.sku || `name:${i.name}`;
    let p = m.get(k);
    if (!p) {
      const web = i.sku ? getSkuImage(i.sku) : undefined;
      p = {
        sku: i.sku, name: web?.title || i.name, category: i.category, collection: i.collection, brand: i.brand, vendor: i.vendor,
        units: 0, value: 0, carts: 0, last: '', image: imageOf(i.sku, i.image), url: web?.url ?? null,
        sold: i.sku ? sold.get(i.sku) ?? 0 : 0, ids: new Set(),
      };
      m.set(k, p);
    }
    p.units += i.qty; p.value += i.value; p.ids.add(i.cartId);
    if (cart.date > p.last) p.last = cart.date;
  }
  return [...m.values()].map(({ ids, ...p }) => ({ ...p, carts: ids.size })).sort((a, b) => b.units - a.units || b.value - a.value);
}

/** Product page (double-click): the abandoned products of the clicked slice. */
export function gallery(s: Scope, f: Filters): SkuGalleryData {
  const items: GalleryItem[] = topProducts(s, f).map((p) => ({
    sku: p.sku || p.name, name: p.name, vendor: p.vendor, gender: '', onlineTitle: p.name, category: p.category, collection: p.collection,
    qty: p.units, revenue: p.value, orders: p.carts, lastSold: p.last, image: p.image, productUrl: p.url,
  }));
  return {
    items,
    totalQty: items.reduce((a, i) => a + i.qty, 0),
    totalRevenue: items.reduce((a, i) => a + i.revenue, 0),
    imagesFound: items.filter((i) => !!i.image).length,
  };
}

// ---- carts to follow up ----
export function followUps(s: Scope): (Cart & { lines: CartItem[]; carts: number })[] {
  const open = s.carts.filter((c) => !c.recovered && c.phone);
  // one row per customer: their latest cart, with how many carts they left
  const best = new Map<string, Cart & { carts: number }>();
  for (const c of open) {
    const k = custKey(c);
    const b = best.get(k);
    if (!b) best.set(k, { ...c, carts: 1 });
    else { b.carts += 1; if (c.at > b.at) best.set(k, { ...c, carts: b.carts }); }
  }
  const lines = new Map<string, CartItem[]>();
  for (const i of s.items) { const a = lines.get(i.cartId); if (a) a.push(i); else lines.set(i.cartId, [i]); }
  return [...best.values()]
    .map((c) => ({ ...c, lines: lines.get(c.id) ?? [] }))
    .sort((a, b) => (b.at > a.at ? 1 : b.at < a.at ? -1 : 0) || b.value - a.value);
}
