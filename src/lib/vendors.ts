// ---------------------------------------------------------------------------
//  Vendors — online orders and store bills together, per vendor.
//
//  What is counted (same rules as the rest of the dashboard):
//   • Online: Product_Detail lines of orders in the period. Sold = the order is
//     not cancelled / RTO / returned. Revenue = the line amount. Vendor = the
//     line's Vendor column.
//   • Store: sold pieces of the store bills (returned pieces taken off, Return
//     bills left out), like the Store pages. Vendor = the store sheet's Vendor;
//     when blank, the stock file's vendor for that SKU; when still blank, the
//     vendor code inside the SKU (see backend /api/store/data).
//   • Orders of a vendor = online orders + store bills holding at least one of
//     its pieces (an order with pieces from two vendors counts for both, once
//     in the totals).
//   • RTO + cancelled % = online pieces of this vendor in RTO / cancelled
//     orders ÷ all its online pieces (sold + RTO + cancelled).
//   • Filters: dates, category, collection, brand, gender apply to both.
//     Channel / payment / courier / status only exist online, so the store is
//     left out while one is picked. State / city keep store bills with that
//     customer address. The price filter (price of one piece) works on both.
//     The vendor filter picks the vendor for the KPIs; the
//     vendor charts keep every vendor (the picked one highlighted).
// ---------------------------------------------------------------------------

import type { Filters, Order } from './types';
import { filterOrders, getAllOrders, getProductLines, getSkuImage, type GalleryItem, type SkuGalleryData } from './analytics';
import { sameCity, sameState } from './geo';
import { bandIndex, inPriceBand, PRICE_BANDS } from './priceBands';
import { billLocation, defaultStoreFilters, filterBills, soldLines, type StoreBill, type StoreFilters } from './storeData';

export interface VendorRow {
  name: string;
  orders: number; onlineOrders: number; storeBills: number;
  pieces: number; onlinePieces: number; storePieces: number;
  revenue: number; onlineRevenue: number; storeRevenue: number;
  products: number;
  avgPiece: number;
  rtoPieces: number; cancelledPieces: number; badRate: number | null;
  topCategory: string;
  categories: Map<string, number>;
  /** Pieces / revenue per price range (price of one piece) */
  prices: Map<string, { pieces: number; revenue: number }>;
  lastSale: string;
  share: number;
}

/** Sales of one category / collection (picked vendor, or every vendor) */
export interface VendorGroup { name: string; revenue: number; onlineRevenue: number; storeRevenue: number; pieces: number; orders: number }

export interface VendorResult {
  vendors: VendorRow[];
  totals: { orders: number; onlineOrders: number; storeBills: number; revenue: number; onlineRevenue: number; storeRevenue: number; pieces: number; products: number };
  months: { month: string; label: string; online: number; store: number }[];
  byCategory: VendorGroup[];
  byCollection: VendorGroup[];
  storeIncluded: boolean;
  notes: string[];
}

const on = (v: string | undefined) => !!v && v !== 'All';
const monthLabel = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
const NONE = 'Not specified';
export const vendorName = (v: string | null | undefined) => (v && v.trim() ? v.trim() : NONE);

interface Line {
  kind: 'online' | 'store'; vendor: string; ref: string; sku: string; name: string; category: string; collection: string;
  qty: number; amount: number; date: string; status: 'sold' | 'rto' | 'cancelled' | 'returned'; gender: string;
}

/** Every product line of the period that passes the filters (vendor filter NOT applied). */
function linesFor(f: Filters, storeReady: boolean): { lines: Line[]; storeIncluded: boolean } {
  const out: Line[] = [];
  const prodOk = (x: { category: string; collection: string; brand: string; gender?: string }) =>
    (!on(f.category) || x.category === f.category)
    && (!on(f.collection) || x.collection === f.collection)
    && (!on(f.brand) || (x.brand || '').toLowerCase() === f.brand.toLowerCase())
    && (!on(f.gender) || x.gender === f.gender);

  // ---- online ----
  const orderFilters: Filters = { ...f, status: 'All', price: undefined, category: 'All', collection: 'All', brand: 'All', gender: 'All', vendor: 'All' };
  const orders = new Map<string, Order>(filterOrders(getAllOrders(), orderFilters).map((o) => [o.id, o]));
  const explicitStatus = on(f.status);
  for (const l of getProductLines()) {
    const o = orders.get(l.orderId);
    if (!o || !prodOk(l)) continue;
    if (f.price && !inPriceBand(l.qty > 0 ? l.amount / l.qty : l.amount, f.price)) continue;
    if (explicitStatus && o.status !== f.status) continue;
    // A status picked on purpose (e.g. RTO): exactly those orders count, as on the other pages
    const status = explicitStatus ? 'sold' : o.status === 'rto' ? 'rto' : o.status === 'cancelled' ? 'cancelled' : o.status === 'returned' ? 'returned' : 'sold';
    out.push({
      kind: 'online', vendor: vendorName(l.vendor), ref: o.id, sku: (l.sku || '').trim().toUpperCase(), name: l.name,
      category: l.category, collection: l.collection, qty: l.qty, amount: l.amount, date: o.date.slice(0, 10), status, gender: l.gender,
    });
  }

  // ---- store (only when no online-only filter is picked) ----
  const onlineOnly = on(f.channel) || on(f.paymentMode) || on(f.deliveryPartner) || on(f.status) || !!f.orderId;
  const storeIncluded = storeReady && !onlineOnly;
  if (storeIncluded) {
    const sf: StoreFilters = {
      ...defaultStoreFilters, dateRange: f.dateRange, customStart: f.customStart, customEnd: f.customEnd,
      category: f.category, collection: f.collection, gender: f.gender || 'All',
    };
    const placeOn = !!f.state || !!f.city;
    const bills = new Map<string, StoreBill>(filterBills(sf).map((b) => [b.id, b]));
    for (const l of soldLines(sf)) {
      if (l.isReturn || !prodOk(l)) continue;
      if (f.price && !inPriceBand(l.qty > 0 ? l.amount / l.qty : l.price, f.price)) continue;
      if (placeOn) {
        const b = bills.get(l.billId);
        const loc = b ? billLocation(b) : null;
        if (!loc?.byCustomer) continue;
        if (f.state && !sameState(loc.state, f.state)) continue;
        if (f.city && !sameCity(loc.city, f.city)) continue;
      }
      out.push({
        kind: 'store', vendor: vendorName(l.vendor), ref: l.billId, sku: (l.sku || '').trim().toUpperCase(), name: l.name,
        category: l.category, collection: l.collection, qty: l.qty, amount: l.amount, date: l.date, status: 'sold', gender: l.gender,
      });
    }
  }
  return { lines: out, storeIncluded };
}

export function vendorAnalysis(f: Filters, storeReady: boolean): VendorResult {
  const { lines, storeIncluded } = linesFor(f, storeReady);
  interface Acc { on: Set<string>; st: Set<string>; onP: number; stP: number; onR: number; stR: number; skus: Set<string>; rto: number; can: number; cats: Map<string, number>; prices: Map<string, { pieces: number; revenue: number }>; last: string }
  const m = new Map<string, Acc>();
  const allOn = new Set<string>(), allSt = new Set<string>(), allSkus = new Set<string>();
  const months = new Map<string, { online: number; store: number }>();
  type G = { revenue: number; onlineRevenue: number; storeRevenue: number; pieces: number; refs: Set<string> };
  const cats = new Map<string, G>(), colls = new Map<string, G>();
  const addG = (m: Map<string, G>, k: string, l: Line) => {
    const g = m.get(k) ?? { revenue: 0, onlineRevenue: 0, storeRevenue: 0, pieces: 0, refs: new Set<string>() };
    g.revenue += l.amount; g.pieces += l.qty; g.refs.add(`${l.kind}:${l.ref}`);
    if (l.kind === 'online') g.onlineRevenue += l.amount; else g.storeRevenue += l.amount;
    m.set(k, g);
  };
  const pickedVendor = on(f.vendor) ? f.vendor : '';
  for (const l of lines) {
    let a = m.get(l.vendor);
    if (!a) { a = { on: new Set(), st: new Set(), onP: 0, stP: 0, onR: 0, stR: 0, skus: new Set(), rto: 0, can: 0, cats: new Map(), prices: new Map(), last: '' }; m.set(l.vendor, a); }
    if (l.status === 'rto') { a.rto += l.qty; continue; }
    if (l.status === 'cancelled') { a.can += l.qty; continue; }
    if (l.status === 'returned') continue;
    if (l.kind === 'online') { a.on.add(l.ref); a.onP += l.qty; a.onR += l.amount; }
    else { a.st.add(l.ref); a.stP += l.qty; a.stR += l.amount; }
    if (l.sku) a.skus.add(l.sku);
    a.cats.set(l.category, (a.cats.get(l.category) ?? 0) + l.amount);
    const band = PRICE_BANDS[bandIndex(l.qty > 0 ? l.amount / l.qty : l.amount)].key;
    const pb = a.prices.get(band) ?? { pieces: 0, revenue: 0 };
    pb.pieces += l.qty; pb.revenue += l.amount;
    a.prices.set(band, pb);
    if (l.date > a.last) a.last = l.date;
    if (!pickedVendor || l.vendor === pickedVendor) {
      (l.kind === 'online' ? allOn : allSt).add(l.ref);
      if (l.sku) allSkus.add(l.sku);
      const mk = l.date.slice(0, 7);
      const mm = months.get(mk) ?? { online: 0, store: 0 };
      if (l.kind === 'online') mm.online += l.amount; else mm.store += l.amount;
      months.set(mk, mm);
      addG(cats, l.category || 'Unknown', l);
      addG(colls, l.collection || 'Unknown', l);
    }
  }
  const rows: VendorRow[] = [...m.entries()].map(([name, a]) => {
    const pieces = a.onP + a.stP;
    const revenue = a.onR + a.stR;
    const onAll = a.onP + a.rto + a.can;
    const top = [...a.cats.entries()].sort((x, y) => y[1] - x[1])[0];
    return {
      name, orders: a.on.size + a.st.size, onlineOrders: a.on.size, storeBills: a.st.size,
      pieces, onlinePieces: a.onP, storePieces: a.stP, revenue, onlineRevenue: a.onR, storeRevenue: a.stR,
      products: a.skus.size, avgPiece: pieces ? revenue / pieces : 0,
      rtoPieces: a.rto, cancelledPieces: a.can, badRate: onAll ? ((a.rto + a.can) / onAll) * 100 : null,
      topCategory: top?.[0] ?? '', categories: a.cats, prices: a.prices, lastSale: a.last, share: 0,
    };
  }).filter((r) => r.pieces > 0 || r.rtoPieces > 0 || r.cancelledPieces > 0);
  const totRev = rows.reduce((s, r) => s + r.revenue, 0);
  for (const r of rows) r.share = totRev ? (r.revenue / totRev) * 100 : 0;
  rows.sort((a, b) => b.revenue - a.revenue || b.orders - a.orders || a.name.localeCompare(b.name));

  const sel = pickedVendor ? rows.filter((r) => r.name === pickedVendor) : rows;
  const notes: string[] = [];
  if (!storeReady) notes.push('Store bills are still loading — only online orders are counted for now.');
  else if (!storeIncluded) notes.push('A channel / payment / courier / status filter is picked — those only exist online, so store bills are left out.');
  if (f.state || f.city) notes.push('A place is picked: store bills without a customer address are left out.');
  return {
    vendors: rows,
    totals: {
      orders: allOn.size + allSt.size, onlineOrders: allOn.size, storeBills: allSt.size,
      revenue: sel.reduce((s, r) => s + r.revenue, 0), onlineRevenue: sel.reduce((s, r) => s + r.onlineRevenue, 0), storeRevenue: sel.reduce((s, r) => s + r.storeRevenue, 0),
      pieces: sel.reduce((s, r) => s + r.pieces, 0), products: allSkus.size,
    },
    months: [...months.entries()].sort().map(([month, v]) => ({ month, label: monthLabel(month), ...v })),
    byCategory: groupList(cats),
    byCollection: groupList(colls),
    storeIncluded,
    notes,
  };
}

function groupList(m: Map<string, { revenue: number; onlineRevenue: number; storeRevenue: number; pieces: number; refs: Set<string> }>): VendorGroup[] {
  return [...m.entries()]
    .map(([name, g]) => ({ name, revenue: g.revenue, onlineRevenue: g.onlineRevenue, storeRevenue: g.storeRevenue, pieces: g.pieces, orders: g.refs.size }))
    .filter((g) => g.pieces > 0)
    .sort((a, b) => b.revenue - a.revenue || b.pieces - a.pieces);
}

/** Product (photo) page: the products sold of one vendor (or every vendor), online + store. */
export function vendorGallery(f: Filters, storeReady: boolean, vendor?: string, category?: string, price?: string): SkuGalleryData {
  const { lines } = linesFor(f, storeReady);
  const m = new Map<string, GalleryItem & { refs: Set<string> }>();
  for (const l of lines) {
    if (l.status !== 'sold') continue;
    if (vendor && l.vendor !== vendor) continue;
    if (category && l.category !== category) continue;
    if (price && !inPriceBand(l.qty > 0 ? l.amount / l.qty : l.amount, price)) continue;
    const k = l.sku || `name:${l.name}`;
    let g = m.get(k);
    if (!g) {
      const img = l.sku ? getSkuImage(l.sku) : undefined;
      g = {
        sku: l.sku || l.name, name: l.name, vendor: l.vendor, gender: l.gender, onlineTitle: img?.title ?? null, category: l.category, collection: l.collection,
        qty: 0, revenue: 0, orders: 0, lastSold: '', image: img?.image ?? null, productUrl: img?.url ?? null, refs: new Set(),
      };
      m.set(k, g);
    }
    g.qty += l.qty; g.revenue += l.amount; g.refs.add(`${l.kind}:${l.ref}`);
    if (l.date > g.lastSold) g.lastSold = l.date;
  }
  const items: GalleryItem[] = [...m.values()].map(({ refs, ...g }) => ({ ...g, orders: refs.size }));
  return {
    items,
    totalQty: items.reduce((s, i) => s + i.qty, 0),
    totalRevenue: items.reduce((s, i) => s + i.revenue, 0),
    imagesFound: items.filter((i) => !!i.image).length,
  };
}
