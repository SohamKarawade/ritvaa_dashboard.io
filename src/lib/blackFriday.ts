/**
 * Black Friday Sale numbers — STRICT: only the SKUs of the sale file, only orders
 * placed on the sale days (both days included). Everything is worked out per
 * product line, so an order with sale and non-sale products counts only its
 * sale products.
 *
 *   Sold        order not cancelled / RTO / returned (as everywhere on the dashboard)
 *   Revenue     what the customer paid for the line (Product_Detail amount)
 *   Gross profit revenue − base cost × pieces (Base Cost of the sale file)
 *   Discount    1 − paid ÷ (Current MRP × pieces), grouped in 5 % steps
 *   Abandoned   lines of carts left on the sale days and not recovered
 *   Usual       average orders of the same products on the same weekday over the
 *               8 weeks before the sale (only days that have order data)
 */
import { getAllOrders, getProductLines, getSkuImage, type GalleryItem, type SkuGalleryData } from './analytics';
import type { AbandonedData } from './abandoned';
import type { SaleInfo, SaleProduct } from './sale';

export type Dim = 'day' | 'category' | 'collection' | 'brand' | 'vendor' | 'channel' | 'state' | 'city' | 'payment' | 'band' | 'sku';
export type BFFilters = Partial<Record<Dim, string>>;
export const DIM_LABEL: Record<Dim, string> = {
  day: 'Day', category: 'Category', collection: 'Collection', brand: 'Brand', vendor: 'Vendor', channel: 'Channel',
  state: 'State', city: 'City', payment: 'Payment', band: 'Discount', sku: 'Product',
};
export type LineStatus = 'sold' | 'cancelled' | 'rto' | 'returned';

export interface Rec {
  orderId: string; day: string; sku: string; name: string; qty: number; amount: number; status: LineStatus;
  channel: string; state: string; city: string; payment: string;
  category: string; collection: string; brand: string; vendor: string;
  base: number; mrpValue: number; profit: number; discount: number; band: string;
}
export interface CartRec { cartId: string; day: string; sku: string; name: string; qty: number; value: number; category: string; collection: string; brand: string; vendor: string }

export const BANDS = ['0–5%', '5–10%', '10–15%', '15–20%', '20–25%', '25–30%', '30–35%', '35–40%', '40% +'];
export function bandOf(pct: number): string {
  const p = Math.max(0, pct * 100);
  if (p >= 39.5) return '40% +';                 // the sale's 40 % (rounded MRPs land at 39.9x %)
  return BANDS[Math.min(7, Math.floor(p / 5))];
}

const COLLECTION_FIX: Record<string, string> = { khoobsoorat: 'Khoobsurat' };
const title = (s: string) => s.toLowerCase().replace(/(^|[\s(/-])([a-z])/g, (_m, a, b) => a + b.toUpperCase());
export const collectionOf = (p: SaleProduct) => (p.collection ? COLLECTION_FIX[p.collection.toLowerCase().replace(/[^a-z]/g, '')] ?? p.collection : 'Other');
export const brandOf = (p: SaleProduct) => (p.brand ? title(p.brand) : 'Other');

export const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const addDays = (day: string, n: number) => { const d = new Date(`${day}T00:00:00`); d.setDate(d.getDate() + n); return ymd(d); };
export function daysBetween(start: string, end: string): string[] {
  const out: string[] = [];
  for (let d = start; d <= end && out.length < 400; d = addDays(d, 1)) out.push(d);
  return out;
}
export const weekday = (day: string) => new Date(`${day}T00:00:00`).getDay();

const statusOf = (s: string): LineStatus => (s === 'cancelled' ? 'cancelled' : s === 'rto' ? 'rto' : s === 'returned' ? 'returned' : 'sold');

/** Sale product lines ordered between start and end (YYYY-MM-DD, both included). */
export function buildRecs(sale: SaleInfo, start: string, end: string): Rec[] {
  const orders = new Map<string, { day: string; status: LineStatus; channel: string; state: string; city: string; payment: string }>();
  for (const o of getAllOrders()) {
    const day = ymd(new Date(o.date));
    if (day < start || day > end) continue;
    orders.set(o.id, { day, status: statusOf(o.status), channel: o.channel || 'Not known', state: o.state || 'Not known', city: o.city || 'Not known', payment: o.paymentMode || 'Not known' });
  }
  const out: Rec[] = [];
  for (const l of getProductLines()) {
    const o = orders.get(l.orderId);
    if (!o) continue;
    const sku = (l.sku || '').trim().toUpperCase();
    const p = sale.bySku.get(sku);
    if (!p) continue;                                    // strict: only the sale file's SKUs
    const qty = l.qty || 0;
    const amount = l.amount || 0;
    const base = (p.base_cost ?? 0) * qty;
    const mrpValue = (p.mrp ?? 0) * qty;
    const discount = mrpValue > 0 ? 1 - amount / mrpValue : 0;
    out.push({
      orderId: l.orderId, day: o.day, sku, name: getSkuImage(sku)?.title || l.name || sku, qty, amount, status: o.status,
      channel: o.channel, state: o.state, city: o.city, payment: o.payment,
      category: p.category || 'Other', collection: collectionOf(p), brand: brandOf(p), vendor: p.vendor || 'Not specified',
      base, mrpValue, profit: amount - base, discount, band: bandOf(discount),
    });
  }
  return out;
}

/** Sale products left in carts (not recovered) on the given days. */
export function buildCartRecs(sale: SaleInfo, data: AbandonedData | null, start: string, end: string): CartRec[] {
  if (!data) return [];
  const out: CartRec[] = [];
  for (const c of data.carts) {
    if (!c.date || c.date < start || c.date > end || c.recovered) continue;
    for (const i of data.byCart.get(c.id) ?? []) {
      if (i.free) continue;
      const sku = (i.sku || '').trim().toUpperCase();
      const p = sale.bySku.get(sku);
      if (!p) continue;
      out.push({ cartId: c.id, day: c.date, sku, name: getSkuImage(sku)?.title || i.name || sku, qty: i.qty || 1, value: i.value || 0,
        category: p.category || 'Other', collection: collectionOf(p), brand: brandOf(p), vendor: p.vendor || 'Not specified' });
    }
  }
  return out;
}

const keyOf = (r: Rec | CartRec, d: Dim): string | undefined => (r as unknown as Record<string, string>)[d];

/** Records matching the clicked filters (`skip` leaves one dimension out, so its own chart keeps all its bars). */
export function pass<T extends Rec | CartRec>(rows: T[], f: BFFilters, skip?: Dim): T[] {
  const on = (Object.entries(f) as [Dim, string][]).filter(([d, v]) => v && d !== skip);
  if (!on.length) return rows;
  return rows.filter((r) => on.every(([d, v]) => { const k = keyOf(r, d); return k === undefined || k === v; }));
}
/** Cart records only have product dims + day: other filters (channel, state …) can't apply to carts. */
export function passCarts(rows: CartRec[], f: BFFilters, skip?: Dim): CartRec[] {
  const ok: Dim[] = ['day', 'category', 'collection', 'brand', 'vendor', 'sku'];
  const g: BFFilters = {};
  for (const d of ok) if (f[d]) g[d] = f[d];
  return pass(rows, g, skip);
}

export interface Totals { orders: number; pieces: number; revenue: number; base: number; profit: number; mrpValue: number; lines: number }
export function totals(rows: Rec[]): Totals {
  const ids = new Set<string>();
  const t: Totals = { orders: 0, pieces: 0, revenue: 0, base: 0, profit: 0, mrpValue: 0, lines: 0 };
  for (const r of rows) {
    ids.add(r.orderId); t.pieces += r.qty; t.revenue += r.amount; t.base += r.base; t.profit += r.profit; t.mrpValue += r.mrpValue; t.lines += 1;
  }
  t.orders = ids.size;
  return t;
}
export const sold = (rows: Rec[]) => rows.filter((r) => r.status === 'sold');

export interface Group extends Totals { label: string; carts: number; cartPieces: number; cartValue: number }
/** Totals per value of a dimension (sold lines), with abandoned carts when the dimension applies to carts. */
export function groupBy(rows: Rec[], dim: Dim, carts: CartRec[] = []): Group[] {
  const m = new Map<string, Rec[]>();
  for (const r of rows) { const k = keyOf(r, dim) ?? 'Not known'; (m.get(k) ?? m.set(k, []).get(k)!).push(r); }
  const cm = new Map<string, { carts: Set<string>; pcs: number; val: number }>();
  for (const c of carts) {
    const k = keyOf(c, dim);
    if (k === undefined) continue;
    const e = cm.get(k) ?? { carts: new Set(), pcs: 0, val: 0 };
    e.carts.add(`${c.cartId}|${c.sku}`); e.pcs += c.qty; e.val += c.value; cm.set(k, e);
  }
  const labels = new Set([...m.keys(), ...cm.keys()]);
  return [...labels].map((label) => {
    const c = cm.get(label);
    return { label, ...totals(m.get(label) ?? []), carts: c?.carts.size ?? 0, cartPieces: c?.pcs ?? 0, cartValue: c?.val ?? 0 };
  });
}

/** Average orders per weekday (0 = Sunday) of the sale products in the 8 weeks before `start`, per group of `dim` ('all' = everything). */
export function usual(sale: SaleInfo, start: string, f: BFFilters, dim: 'all' | Dim = 'all'): Map<string, number[]> {
  const firstData = getAllOrders().reduce((m, o) => { const d = ymd(new Date(o.date)); return !m || d < m ? d : m; }, '');
  const from = [addDays(start, -56), firstData].filter(Boolean).sort().pop()!;
  const to = addDays(start, -1);
  const days = from <= to ? daysBetween(from, to) : [];
  const perWd = [0, 0, 0, 0, 0, 0, 0];
  for (const d of days) perWd[weekday(d)] += 1;
  // the day filter never applies to past days; in a category / collection view that dimension's own filter doesn't either
  const g: BFFilters = { ...f, day: undefined };
  if (dim !== 'all') g[dim] = undefined;
  const recs = sold(pass(buildRecs(sale, from, to), g));
  const orders = new Map<string, Set<string>[]>();        // group -> weekday -> order ids
  for (const r of recs) {
    const g = dim === 'all' ? 'all' : keyOf(r, dim) ?? 'Not known';
    const arr = orders.get(g) ?? Array.from({ length: 7 }, () => new Set<string>());
    arr[weekday(r.day)].add(`${r.orderId}`);
    orders.set(g, arr);
  }
  const out = new Map<string, number[]>();
  for (const [g, arr] of orders) out.set(g, arr.map((s, wd) => (perWd[wd] ? s.size / perWd[wd] : 0)));
  out.set('__days', perWd);
  return out;
}

/** Products of a slice, for the photo page (double-click). */
export function galleryOf(rows: Rec[], carts: CartRec[] = []): SkuGalleryData {
  const m = new Map<string, GalleryItem & { ids: Set<string> }>();
  for (const r of rows) {
    let g = m.get(r.sku);
    if (!g) {
      const img = getSkuImage(r.sku);
      g = { sku: r.sku, name: r.name, vendor: r.vendor, gender: '', onlineTitle: img?.title || null, category: r.category, collection: r.collection,
        qty: 0, revenue: 0, orders: 0, lastSold: r.day, image: img?.image || null, productUrl: img?.url || null, ids: new Set() };
      m.set(r.sku, g);
    }
    g.qty += r.qty; g.revenue += r.amount; g.ids.add(r.orderId);
    if (r.day > g.lastSold) g.lastSold = r.day;
  }
  if (!rows.length) {
    for (const c of carts) {                     // a slice with only abandoned carts: show those products
      let g = m.get(c.sku);
      if (!g) {
        const img = getSkuImage(c.sku);
        g = { sku: c.sku, name: c.name, vendor: c.vendor, gender: '', onlineTitle: img?.title || null, category: c.category, collection: c.collection,
          qty: 0, revenue: 0, orders: 0, lastSold: c.day, image: img?.image || null, productUrl: img?.url || null, ids: new Set() };
        m.set(c.sku, g);
      }
      g.qty += c.qty; g.revenue += c.value; g.ids.add(c.cartId);
    }
  }
  const items = [...m.values()].map(({ ids, ...g }) => ({ ...g, orders: ids.size })).sort((a, b) => b.qty - a.qty || b.revenue - a.revenue);
  return { items, totalQty: items.reduce((s, i) => s + i.qty, 0), totalRevenue: items.reduce((s, i) => s + i.revenue, 0), imagesFound: items.filter((i) => i.image).length };
}
