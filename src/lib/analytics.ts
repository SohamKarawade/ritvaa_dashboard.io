import type { Order, Filters, OrderStatus, ProductLine, SkuImage } from './types';
import { canonState, normKey, sameCity, sameState, titleCase } from './geo';
import { transitDirection } from './transit';
import { inPriceBand } from './priceBands';
import type { HeatItem } from '@/components/charts/PriceHeatmap';

// The live order set. Starts empty and is filled once the API responds
// (see setOrders, called from App). Kept module-level so the existing
// getFilteredOrders() signature doesn't have to change.
let liveOrders: Order[] = [];
let ordersById = new Map<string, Order>();

export function setOrders(orders: Order[]): void {
  liveOrders = orders;
  ordersById = new Map(orders.map((o) => [o.id, o]));
}

export function getAllOrders(): Order[] {
  return liveOrders;
}

/** Start / end of the selected date range (order dates). */
export function periodRange(filters: Filters): { start: Date; end: Date } {
  const now = new Date();
  now.setHours(23, 59, 59, 999);
  let rangeStart = new Date(0);
  let rangeEnd = now;

  switch (filters.dateRange) {
    case 'today': {
      rangeStart = new Date(now);
      rangeStart.setHours(0, 0, 0, 0);
      rangeEnd = new Date(now);
      rangeEnd.setHours(23, 59, 59, 999);
      break;
    }
    case 'yesterday': {
      rangeStart = new Date(now);
      rangeStart.setDate(rangeStart.getDate() - 1);
      rangeStart.setHours(0, 0, 0, 0);
      rangeEnd = new Date(rangeStart);
      rangeEnd.setHours(23, 59, 59, 999);
      break;
    }
    case 'this_month': {
      rangeStart = new Date(now.getFullYear(), now.getMonth(), 1);
      rangeEnd = now;
      break;
    }
    case 'last_month': {
      rangeStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      rangeEnd = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59);
      break;
    }
    case 'custom': {
      rangeStart = filters.customStart ? new Date(filters.customStart + 'T00:00:00') : new Date(0);
      rangeEnd = filters.customEnd ? new Date(filters.customEnd + 'T23:59:59') : now;
      break;
    }
    case 'full':
    default:
      rangeStart = new Date(0);
      rangeEnd = now;
      break;
  }

  return { start: rangeStart, end: rangeEnd };
}

export function filterOrders(orders: Order[], filters: Filters): Order[] {
  const { start: rangeStart, end: rangeEnd } = periodRange(filters);
  return orders.filter((o) => {
    const d = new Date(o.date);
    if (d < rangeStart || d > rangeEnd) return false;
    if (filters.channel !== 'All' && o.channel !== filters.channel) return false;
    if (filters.category !== 'All' && o.category !== filters.category) return false;
    if (filters.collection !== 'All' && o.collection !== filters.collection) return false;
    if (filters.brand !== 'All' && !orderHasBrand(o, filters.brand)) return false;
    if (filters.paymentMode !== 'All' && o.paymentMode !== filters.paymentMode) return false;
    if (filters.deliveryPartner !== 'All' && o.deliveryPartner !== filters.deliveryPartner) return false;
    if (filters.transit) { if (transitDirection(o) !== filters.transit) return false; }
    else if (filters.status !== 'All' && o.status !== filters.status) return false;
    if (filters.state && !sameState(o.state, filters.state)) return false;
    if (filters.city && !sameCity(o.city, filters.city)) return false;
    if (filters.orderId && o.id !== filters.orderId) return false;
    if (filters.gender && filters.gender !== 'All' && !orderHas(orderGenders, o.id, filters.gender)) return false;
    if (filters.vendor && filters.vendor !== 'All' && !orderHas(orderVendors, o.id, filters.vendor)) return false;
    if (filters.price && !orderHasPrice(o.id, filters.price)) return false;
    if (!passesDeliveryFilters(o, filters)) return false;
    return true;
  });
}

// ---- Delivery click filters (Delivery / Delivery Partners pages) ----
const DAY_MS = 86_400_000;
function dayStart(s: string): number {
  const d = new Date(s.length <= 10 ? `${s}T00:00:00` : s);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}
function inRangeText(v: number | null, range: string): boolean {
  if (v === null) return false;
  const [lo, hi] = range.split('-').map(Number);
  return v >= lo && v <= (Number.isFinite(hi) ? hi : Infinity);
}
/** Whole days from order date to delivered / RTO / cancel date (null when not closed). */
export function closedAfterDays(o: Order): number | null {
  if (!o.deliveredDate) return null;
  const d = Math.round((dayStart(o.deliveredDate) - dayStart(o.date)) / DAY_MS);
  return d >= 0 && d < 180 ? d : null;
}
/** Days since the order was placed. */
export function orderAgeDays(o: Order): number {
  const now = new Date();
  return Math.max(0, Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - dayStart(o.date)) / DAY_MS));
}
function passesDeliveryFilters(o: Order, f: Filters): boolean {
  if (f.deliveryDays && !inRangeText(closedAfterDays(o), f.deliveryDays)) return false;
  if (f.ageDays && !inRangeText(orderAgeDays(o), f.ageDays)) return false;
  if (f.deliveredStart || f.deliveredEnd) {
    if (!o.deliveredDate) return false;
    const d = o.deliveredDate.slice(0, 10);
    if (f.deliveredStart && d < f.deliveredStart) return false;
    if (f.deliveredEnd && d > f.deliveredEnd) return false;
  }
  return true;
}

export function getFilteredOrders(filters: Filters): Order[] {
  return filterOrders(liveOrders, filters);
}

/**
 * Orders that were DELIVERED inside the selected period — judged by their
 * delivered date, not their order date. Status filter is ignored (these are
 * all delivered by definition); every other filter still applies.
 */
export function getDeliveredInPeriod(filters: Filters): Order[] {
  const f = { ...filters };
  return liveOrders.filter((o) => {
    if (o.status !== 'delivered' || !o.deliveredDate) return false;
    const byDeliveredDate = { ...o, date: o.deliveredDate };
    const inRange =
      filterOrders([byDeliveredDate], {
        ...f,
        channel: 'All',
        category: 'All',
        collection: 'All',
        brand: 'All',
        paymentMode: 'All',
        deliveryPartner: 'All',
        status: 'All',
        deliveryDays: undefined,
        ageDays: undefined,
        deliveredStart: undefined,
        deliveredEnd: undefined,
      }).length > 0;
    if (!inRange) return false;
    if (filters.channel !== 'All' && o.channel !== filters.channel) return false;
    if (filters.category !== 'All' && o.category !== filters.category) return false;
    if (filters.collection !== 'All' && o.collection !== filters.collection) return false;
    if (filters.brand !== 'All' && !orderHasBrand(o, filters.brand)) return false;
    if (filters.paymentMode !== 'All' && o.paymentMode !== filters.paymentMode) return false;
    if (filters.deliveryPartner !== 'All' && o.deliveryPartner !== filters.deliveryPartner) return false;
    if (filters.state && !sameState(o.state, filters.state)) return false;
    if (filters.city && !sameCity(o.city, filters.city)) return false;
    if (filters.orderId && o.id !== filters.orderId) return false;
    if (filters.gender && filters.gender !== 'All' && !orderHas(orderGenders, o.id, filters.gender)) return false;
    if (filters.vendor && filters.vendor !== 'All' && !orderHas(orderVendors, o.id, filters.vendor)) return false;
    if (filters.price && !orderHasPrice(o.id, filters.price)) return false;
    if (!passesDeliveryFilters(o, filters)) return false;
    return true;
  });
}

export interface KPIData {
  totalRevenue: number;
  totalOrders: number;
  /** Orders delivered within the period (by delivered date). */
  deliveredOrders: number;
  /** Orders placed in the period that are now delivered (by order date). */
  deliveredByOrderDate: number;
  deliveredValue: number;
  deliveryRate: number;
  avgOrderValue: number;
  repeatRate: number;
  avgDeliveryTime: number;
  rtoOrders: number;
  cancelledOrders: number;
  cancelledValue: number;
  totalReturns: number;
  rtoValue: number;
  returnsValue: number;
}

// Orders that represent realised or in-flight revenue — everything except
// the ones that fell through (cancelled / returned to origin). Used for the
// revenue KPI and the revenue time series so "Shipped complete" and
// in-transit orders are counted, not just the few already marked Delivered.
function isRevenueOrder(o: Order): boolean {
  return o.status !== 'cancelled' && o.status !== 'rto' && o.status !== 'returned';
}

/**
 * @param orders          orders used for the main KPIs (cancelled/RTO removed)
 * @param allOrders       every order in the period — used for RTO/cancel/return counts
 * @param deliveredOrders orders delivered in the period (by delivered date)
 */
export function computeKPIs(orders: Order[], allOrders?: Order[], deliveredOrders?: Order[]): KPIData {
  const all = allOrders ?? orders;
  const deliveredInPeriod = deliveredOrders ?? orders.filter((o) => o.status === 'delivered');

  const totalRevenue = orders.filter(isRevenueOrder).reduce((s, o) => s + o.value, 0);
  const totalOrders = orders.length;
  const deliveredCount = deliveredInPeriod.length;
  const deliveredValue = deliveredInPeriod.reduce((s, o) => s + o.value, 0);
  const deliveredByOrderDate = orders.filter((o) => o.status === 'delivered').length;
  const deliveryRate = totalOrders > 0 ? (deliveredByOrderDate / totalOrders) * 100 : 0;
  const paidOrders = orders.filter((o) => o.status === 'delivered' || o.status === 'in_transit' || o.status === 'confirmed');
  const avgOrderValue = paidOrders.length > 0 ? paidOrders.reduce((s, o) => s + o.value, 0) / paidOrders.length : 0;
  const repeatCustomers = orders.filter((o) => o.isRepeatCustomer).length;
  const repeatRate = totalOrders > 0 ? (repeatCustomers / totalOrders) * 100 : 0;
  const deliveredWithTime = orders.filter((o) => o.status === 'delivered' && o.deliveryDays > 0);
  const avgDeliveryTime = deliveredWithTime.length > 0
    ? deliveredWithTime.reduce((s, o) => s + o.deliveryDays, 0) / deliveredWithTime.length
    : 0;
  const rtoOrders = all.filter((o) => o.status === 'rto').length;
  const cancelledOrders = all.filter((o) => o.status === 'cancelled').length;
  const cancelledValue = all.filter((o) => o.status === 'cancelled').reduce((s, o) => s + o.value, 0);
  const totalReturns = all.filter((o) => o.status === 'returned').length;
  const rtoValue = all.filter((o) => o.status === 'rto').reduce((s, o) => s + o.value, 0);
  const returnsValue = all.filter((o) => o.status === 'returned').reduce((s, o) => s + o.value, 0);

  return {
    totalRevenue, totalOrders,
    deliveredOrders: deliveredCount, deliveredByOrderDate, deliveredValue, deliveryRate,
    avgOrderValue, repeatRate, avgDeliveryTime,
    rtoOrders, cancelledOrders, cancelledValue, totalReturns, rtoValue, returnsValue,
  };
}

export interface TimeSeriesPoint {
  label: string;
  revenue: number;
  orders: number;
  /** YYYY-MM-DD for daily points (used when a point is clicked); absent for hourly points. */
  date?: string;
}

function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function computeTimeSeries(orders: Order[], filters: Filters): TimeSeriesPoint[] {
  const filtered = filterOrders(orders, filters);
  const isShortRange = filters.dateRange === 'today' || filters.dateRange === 'yesterday';
  const monthView = filters.dateRange === 'this_month' || filters.dateRange === 'last_month';
  const buckets = new Map<string, { label: string; date?: string; revenue: number; orders: number }>();

  for (const o of filtered) {
    const d = new Date(o.date);
    let key: string;
    let label: string;
    let date: string | undefined;
    if (isShortRange) {
      key = String(d.getHours()).padStart(2, '0');
      label = `${key}:00`;
    } else {
      key = ymd(d);
      date = key;
      label = monthView ? `${d.getDate()}` : `${d.toLocaleString('en-US', { month: 'short' })} ${d.getDate()}`;
    }
    const existing = buckets.get(key) ?? { label, date, revenue: 0, orders: 0 };
    if (isRevenueOrder(o)) existing.revenue += o.value;
    existing.orders += 1;
    buckets.set(key, existing);
  }

  return Array.from(buckets.entries())
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([, v]) => ({ label: v.label, revenue: v.revenue, orders: v.orders, date: v.date }));
}

export interface StatusPipelineData {
  status: OrderStatus;
  count: number;
}

export function computeStatusPipeline(orders: Order[]): StatusPipelineData[] {
  const statuses: OrderStatus[] = ['pending', 'confirmed', 'in_transit', 'delivered', 'rto', 'cancelled'];
  return statuses.map((status) => ({
    status,
    count: orders.filter((o) => o.status === status).length,
  }));
}

export interface PartnerPerformance {
  partner: string;
  orders: number;
  delivered: number;
  deliveryRate: number;
  avgDays: number;
}

export function computePartnerPerformance(orders: Order[]): PartnerPerformance[] {
  const partners = Array.from(new Set(orders.map((o) => o.deliveryPartner)));
  return partners.map((partner) => {
    const partnerOrders = orders.filter((o) => o.deliveryPartner === partner);
    const delivered = partnerOrders.filter((o) => o.status === 'delivered');
    const deliveryRate = partnerOrders.length > 0 ? (delivered.length / partnerOrders.length) * 100 : 0;
    const avgDays = delivered.length > 0 ? delivered.reduce((s, o) => s + o.deliveryDays, 0) / delivered.length : 0;
    return { partner, orders: partnerOrders.length, delivered: delivered.length, deliveryRate, avgDays };
  }).sort((a, b) => b.orders - a.orders);
}

export interface PaymentSplit {
  mode: string;
  count: number;
  value: number;
}

export function computePaymentSplit(orders: Order[]): PaymentSplit[] {
  const cod = orders.filter((o) => o.paymentMode === 'COD');
  const prepaid = orders.filter((o) => o.paymentMode === 'Prepaid');
  return [
    { mode: 'COD', count: cod.length, value: cod.reduce((s, o) => s + o.value, 0) },
    { mode: 'Prepaid', count: prepaid.length, value: prepaid.reduce((s, o) => s + o.value, 0) },
  ];
}

export interface GeoData {
  name: string;
  orders: number;
  revenue: number;
}

export function computeGeoByState(orders: Order[]): GeoData[] {
  const map = new Map<string, { orders: number; revenue: number }>();
  for (const o of orders) {
    const st = canonState(o.state) ?? o.state; // "MAHARASHTRA" = "Maharashtra"
    const existing = map.get(st) ?? { orders: 0, revenue: 0 };
    existing.orders += 1;
    if (o.status === 'delivered') existing.revenue += o.value;
    map.set(st, existing);
  }
  return Array.from(map.entries())
    .map(([name, v]) => ({ name, ...v }))
    .sort((a, b) => b.orders - a.orders)
    .slice(0, 8);
}

export function computeGeoByCity(orders: Order[]): GeoData[] {
  // "MUMBAI" and "Mumbai" are one city.
  const map = new Map<string, { name: string; orders: number; revenue: number }>();
  for (const o of orders) {
    const key = normKey(o.city) || o.city;
    const existing = map.get(key) ?? { name: titleCase(o.city || 'Unknown'), orders: 0, revenue: 0 };
    existing.orders += 1;
    if (o.status === 'delivered') existing.revenue += o.value;
    map.set(key, existing);
  }
  return Array.from(map.values())
    .sort((a, b) => b.orders - a.orders)
    .slice(0, 8);
}

export interface BreakdownData {
  name: string;
  orders: number;
  revenue: number;
}

export function computeBreakdown(orders: Order[], key: 'category' | 'collection' | 'brand'): BreakdownData[] {
  const map = new Map<string, { orders: number; revenue: number }>();
  for (const o of orders) {
    const k = o[key];
    const existing = map.get(k) ?? { orders: 0, revenue: 0 };
    existing.orders += 1;
    if (isRevenueOrder(o)) existing.revenue += o.value;
    map.set(k, existing);
  }
  return Array.from(map.entries())
    .map(([name, v]) => ({ name, ...v }))
    .sort((a, b) => b.revenue - a.revenue);
}

export function computeChannelBreakdown(orders: Order[]): BreakdownData[] {
  const map = new Map<string, { orders: number; revenue: number }>();
  for (const o of orders) {
    const existing = map.get(o.channel) ?? { orders: 0, revenue: 0 };
    existing.orders += 1;
    if (isRevenueOrder(o)) existing.revenue += o.value;
    map.set(o.channel, existing);
  }
  return Array.from(map.entries())
    .map(([name, v]) => ({ name, ...v }))
    .sort((a, b) => b.revenue - a.revenue);
}


// ---------------------------------------------------------------------------
// Product lines: "Units Sold by Category / Collection" + product gallery
// ---------------------------------------------------------------------------
// Product lines come from Product_Detail and are linked to their order by
// Order ID. Order-level filters (date, channel, payment, courier, status) are
// applied through the order; product filters (category, collection, brand)
// are applied to each line, so an order holding a chain AND a bangle counts
// each item under its own category.

let productLines: ProductLine[] = [];
let skuImages: Record<string, SkuImage> = {};
// Which genders / vendors each order contains (for the Gender / Vendor filters on order-level charts).
let orderGenders = new Map<string, Set<string>>();
let orderVendors = new Map<string, Set<string>>();
let orderBrands = new Map<string, Set<string>>();

/** Brand filter on an order: any of its product lines has that brand (Product_Detail's
 *  Brand column); orders without product lines use the order's own brand. */
function orderHasBrand(o: Order, brand: string): boolean {
  const set = orderBrands.get(o.id);
  return set ? set.has(brand) : o.brand === brand;
}

function orderHas(index: Map<string, Set<string>>, orderId: string, value: string): boolean {
  return index.get(orderId)?.has(value) ?? false;
}

export function setProductLines(lines: ProductLine[]): void {
  productLines = lines;
  orderGenders = new Map();
  orderVendors = new Map();
  orderBrands = new Map();
  for (const l of lines) {
    if (!orderBrands.has(l.orderId)) orderBrands.set(l.orderId, new Set());
    orderBrands.get(l.orderId)!.add(l.brand);
    if (!orderGenders.has(l.orderId)) orderGenders.set(l.orderId, new Set());
    if (!orderVendors.has(l.orderId)) orderVendors.set(l.orderId, new Set());
    orderGenders.get(l.orderId)!.add(l.gender);
    orderVendors.get(l.orderId)!.add(l.vendor);
  }
}

/** Gender / Vendor / Brand values for the filter panel. */
export function getProductFilterOptions(): { genders: string[]; vendors: string[]; brands: string[] } {
  const uniq = (xs: string[]) => ['All', ...Array.from(new Set(xs)).sort((a, b) => a.localeCompare(b))];
  return {
    genders: uniq(productLines.map((l) => l.gender)),
    vendors: uniq(productLines.map((l) => l.vendor)),
    brands: uniq(productLines.map((l) => l.brand)),
  };
}

// ---------------------------------------------------------------------------
// Physical stores (Odoo) for "By Stores" on the Overview page
// ---------------------------------------------------------------------------
export interface StoreBill { id: string; date: string; store: string; net: number; confirmed: boolean }
let storeBills: StoreBill[] = [];
export function setStoreBills(bills: StoreBill[]): void {
  storeBills = bills;
}
export function getStoreBills(): StoreBill[] {
  return storeBills;
}
export interface StoreStat { name: string; orders: number; revenue: number }
/** Orders and revenue per store in the selected dates — confirmed bills only
 *  (no returns, same rule as the Store Dashboard). */
export function computeStoreStats(filters: Filters): StoreStat[] {
  const { start, end } = periodRange(filters);
  const s = ymdLocal(start);
  const e = ymdLocal(end);
  const m = new Map<string, StoreStat>();
  for (const b of storeBills) {
    if (!b.confirmed || !b.date || b.date < s || b.date > e) continue;
    const st = m.get(b.store) ?? { name: b.store, orders: 0, revenue: 0 };
    st.orders += 1;
    st.revenue += b.net;
    m.set(b.store, st);
  }
  return [...m.values()].sort((a, b) => b.revenue - a.revenue);
}
function ymdLocal(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function getProductLines(): ProductLine[] {
  return productLines;
}

export function setSkuImages(map: Record<string, SkuImage>): void {
  skuImages = map;
}

/** the website match (image, product page) for one SKU, if any. */
/** Every SKU that has a website / Drive picture. */
export function skusWithImage(): string[] {
  return Object.keys(skuImages);
}

export function getSkuImage(sku: string): SkuImage | undefined {
  return skuImages[(sku || '').trim().toUpperCase()];
}

export type UnitsDimension = 'category' | 'collection' | 'gender' | 'vendor' | 'brand';

/** Orders counted as sold: in the filtered period, not cancelled / RTO / returned. */
function soldOrders(filters: Filters): Map<string, Order> {
  // Product filters are applied to each product line below, not to the whole order.
  const orderFilters: Filters = { ...filters, category: 'All', collection: 'All', brand: 'All', gender: 'All', vendor: 'All' };
  const map = new Map<string, Order>();
  const explicitStatus = filters.status !== 'All' || !!filters.orderId;
  for (const o of filterOrders(liveOrders, orderFilters)) {
    // Normally only real sales count; if a status was picked on purpose
    // (e.g. clicking "RTO" in the pipeline), show exactly those orders.
    if (!explicitStatus && (o.status === 'cancelled' || o.status === 'rto' || o.status === 'returned')) continue;
    map.set(o.id, o);
  }
  return map;
}

function soldLines(filters: Filters): { lines: ProductLine[]; orders: Map<string, Order> } {
  const orders = soldOrders(filters);
  const lines = productLines.filter(
    (l) =>
      orders.has(l.orderId) &&
      (filters.category === 'All' || l.category === filters.category) &&
      (filters.collection === 'All' || l.collection === filters.collection) &&
      (filters.brand === 'All' || l.brand === filters.brand) &&
      (!filters.gender || filters.gender === 'All' || l.gender === filters.gender) &&
      (!filters.vendor || filters.vendor === 'All' || l.vendor === filters.vendor) &&
      (!filters.price || inPriceBand(unitPrice(l), filters.price))
  );
  return { lines, orders };
}

/** Price of one piece of a product line. */
function unitPrice(l: ProductLine): number {
  return l.qty > 0 ? l.amount / l.qty : l.amount;
}

// Unit prices per order, for the price filter (rebuilt when product lines change).
let orderPrices: Map<string, number[]> | null = null;
let orderPricesFor: unknown = null;
function orderHasPrice(orderId: string, band: string): boolean {
  if (!orderPrices || orderPricesFor !== productLines) {
    orderPrices = new Map();
    for (const l of productLines) {
      const a = orderPrices.get(l.orderId);
      if (a) a.push(unitPrice(l)); else orderPrices.set(l.orderId, [unitPrice(l)]);
    }
    orderPricesFor = productLines;
  }
  return (orderPrices.get(orderId) ?? []).some((p) => inPriceBand(p, band));
}

/**
 * Price heatmap: one item per product line in the filtered orders (every
 * filter except price). v = [pieces sold, revenue, RTO pieces, cancelled pieces];
 * base = all pieces ordered. Sold = not cancelled / RTO / returned.
 */
export function computePriceHeatItems(filters: Filters): HeatItem[] {
  const orderFilters: Filters = { ...filters, price: undefined, category: 'All', collection: 'All', brand: 'All', gender: 'All', vendor: 'All' };
  const orders = new Map(filterOrders(liveOrders, orderFilters).map((o) => [o.id, o]));
  const explicit = filters.status !== 'All' || !!filters.orderId;
  const out: HeatItem[] = [];
  for (const l of productLines) {
    const o = orders.get(l.orderId);
    if (!o) continue;
    if (filters.category !== 'All' && l.category !== filters.category) continue;
    if (filters.collection !== 'All' && l.collection !== filters.collection) continue;
    if (filters.brand !== 'All' && l.brand !== filters.brand) continue;
    if (filters.gender && filters.gender !== 'All' && l.gender !== filters.gender) continue;
    if (filters.vendor && filters.vendor !== 'All' && l.vendor !== filters.vendor) continue;
    const qty = l.qty || 0;
    if (qty <= 0) continue;
    const sold = explicit || (o.status !== 'cancelled' && o.status !== 'rto' && o.status !== 'returned');
    out.push({
      dims: { category: l.category, collection: l.collection, brand: l.brand, channel: o.channel, vendor: l.vendor },
      price: unitPrice(l),
      v: [sold ? qty : 0, sold ? l.amount : 0, o.status === 'rto' ? qty : 0, o.status === 'cancelled' ? qty : 0],
      base: qty,
    });
  }
  return out;
}

export interface UnitsDatum {
  name: string;
  units: number;
  revenue: number;
  orders: number;
}

export function computeUnitsBy(filters: Filters, dim: UnitsDimension): UnitsDatum[] {
  const { lines } = soldLines(filters);
  const map = new Map<string, { units: number; revenue: number; orders: Set<string> }>();
  for (const l of lines) {
    const key = l[dim] || 'Unmapped';
    let e = map.get(key);
    if (!e) {
      e = { units: 0, revenue: 0, orders: new Set() };
      map.set(key, e);
    }
    e.units += l.qty;
    e.revenue += l.amount;
    e.orders.add(l.orderId);
  }
  return Array.from(map.entries())
    .map(([name, e]) => ({ name, units: e.units, revenue: e.revenue, orders: e.orders.size }))
    .sort((a, b) => b.units - a.units || b.revenue - a.revenue);
}

export interface GalleryItem {
  sku: string;
  name: string;
  vendor: string;
  gender: string;
  onlineTitle: string | null;
  category: string;
  collection: string;
  qty: number;
  revenue: number;
  orders: number;
  lastSold: string;
  image: string | null;
  productUrl: string | null;
}

export interface SkuGalleryData {
  items: GalleryItem[];
  totalQty: number;
  totalRevenue: number;
  imagesFound: number;
}

/** Products sold under the given filters (the clicked item is already in them). */
export function buildSkuGallery(filters: Filters): SkuGalleryData {
  const { lines, orders } = soldLines(filters);
  return galleryFromLines(lines, orders);
}

/**
 * Products of exactly these orders (any status — e.g. the cancelled orders of
 * one day on the Calendar page). Product filters still narrow the lines.
 */
export function buildSkuGalleryForOrders(orderIds: string[], filters: Filters): SkuGalleryData {
  const ids = new Set(orderIds);
  const orders = new Map(liveOrders.filter((o) => ids.has(o.id)).map((o) => [o.id, o]));
  const lines = productLines.filter(
    (l) =>
      ids.has(l.orderId) &&
      (filters.category === 'All' || l.category === filters.category) &&
      (filters.collection === 'All' || l.collection === filters.collection) &&
      (filters.brand === 'All' || l.brand === filters.brand) &&
      (!filters.gender || filters.gender === 'All' || l.gender === filters.gender) &&
      (!filters.vendor || filters.vendor === 'All' || l.vendor === filters.vendor) &&
      (!filters.price || inPriceBand(unitPrice(l), filters.price))
  );
  return galleryFromLines(lines, orders);
}

function galleryFromLines(lines: ProductLine[], orders: Map<string, Order>): SkuGalleryData {
  const map = new Map<string, { name: string; category: string; collection: string; qty: number; revenue: number; orders: Set<string>; last: string; vendors: Map<string, number>; genders: Map<string, number> }>();
  for (const l of lines) {
    if (!l.sku) continue;
    const date = (orders.get(l.orderId)?.date ?? '').slice(0, 10);
    let e = map.get(l.sku);
    if (!e) {
      e = { name: l.name, category: l.category, collection: l.collection, qty: 0, revenue: 0, orders: new Set(), last: date, vendors: new Map(), genders: new Map() };
      map.set(l.sku, e);
    }
    e.vendors.set(l.vendor, (e.vendors.get(l.vendor) ?? 0) + l.qty);
    e.genders.set(l.gender, (e.genders.get(l.gender) ?? 0) + l.qty);
    e.qty += l.qty;
    e.revenue += l.amount;
    e.orders.add(l.orderId);
    if (date > e.last) e.last = date;
  }
  const items: GalleryItem[] = Array.from(map.entries())
    .map(([sku, e]) => {
      const img = skuImages[sku];
      // A SKU normally has one vendor; if the sheet has several, use the one with the most units.
      const top = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'Not specified';
      return {
        sku,
        name: e.name,
        vendor: top(e.vendors),
        gender: top(e.genders),
        onlineTitle: img?.title || null,
        category: e.category,
        collection: e.collection,
        qty: e.qty,
        revenue: e.revenue,
        orders: e.orders.size,
        lastSold: e.last,
        image: img?.image || null,
        productUrl: img?.url || null,
      };
    })
    .sort((a, b) => b.qty - a.qty || b.revenue - a.revenue);
  return {
    items,
    totalQty: items.reduce((s, i) => s + i.qty, 0),
    totalRevenue: items.reduce((s, i) => s + i.revenue, 0),
    imagesFound: items.filter((i) => i.image).length,
  };
}

export function ritvaaSearchUrl(sku: string): string {
  return `./?product=${encodeURIComponent(sku)}`;
}

/** Ask Shopify's CDN for a smaller image (faster gallery). */
export function shopifyImage(url: string, width: number): string {
  try {
    const u = new URL(url.startsWith('//') ? `https:${url}` : url);
    u.searchParams.set('width', String(width));
    return u.toString();
  } catch {
    return url;
  }
}


// ---------------------------------------------------------------------------
// Order search (top bar) + order details panel
// ---------------------------------------------------------------------------

export interface OrderMatch {
  order: Order;
  /** Which field matched, e.g. "Order ID" or "AWB". */
  matchedOn: string;
}

/** Orders whose Order ID, AWB or Replaced Order ID contains the text (exact matches first). */
export function searchOrders(query: string, limit = 8): OrderMatch[] {
  const q = query.trim().replace(/^#/, '').toLowerCase();
  if (!q) return [];
  const hits: { m: OrderMatch; rank: number }[] = [];
  for (const o of liveOrders) {
    const fields: [string, string][] = [
      ['Order ID', o.id],
      ['AWB', o.details?.awb ?? ''],
      ['Replaced Order ID', o.details?.replacedOrderId ?? ''],
    ];
    for (const [label, value] of fields) {
      const v = value.toLowerCase();
      if (!v || !v.includes(q)) continue;
      const rank = v === q ? 0 : v.startsWith(q) ? 1 : 2;
      hits.push({ m: { order: o, matchedOn: label }, rank });
      break;
    }
  }
  hits.sort((a, b) => a.rank - b.rank || (a.m.order.date < b.m.order.date ? 1 : -1));
  return hits.slice(0, limit).map((h) => h.m);
}

export function getOrderById(id: string): Order | undefined {
  return ordersById.get(id) ?? liveOrders.find((o) => o.id === id);
}

export interface OrderProduct {
  sku: string;
  name: string;
  onlineTitle: string | null;
  category: string;
  collection: string;
  brand: string;
  qty: number;
  amount: number;
  amountInExcel: number;
  lineStatus: string;
  finalStatus: string;
  gender: string;
  vendor: string;
  image: string | null;
  productUrl: string | null;
}

/** Every product line of one order (test lines excluded), with its the website photo. */
export function getOrderProducts(orderId: string): OrderProduct[] {
  return productLines
    .filter((l) => l.orderId === orderId)
    .map((l) => {
      const img = skuImages[l.sku];
      return {
        sku: l.sku,
        name: l.name,
        onlineTitle: img?.title || null,
        category: l.category,
        collection: l.collection,
        brand: l.brand,
        qty: l.qty,
        amount: l.amount,
        amountInExcel: l.amountInExcel,
        lineStatus: l.lineStatus,
        finalStatus: l.finalStatus,
        gender: l.gender,
        vendor: l.vendor,
        image: img?.image || null,
        productUrl: img?.url || null,
      };
    });
}


// ---------------------------------------------------------------------------
// Vendor tiles: orders received, revenue, units and products per vendor
// ---------------------------------------------------------------------------
export interface VendorStat {
  name: string;
  orders: number;
  revenue: number;
  units: number;
  products: number;
}

export function computeVendorStats(filters: Filters): VendorStat[] {
  const { lines } = soldLines(filters);
  const map = new Map<string, { orders: Set<string>; revenue: number; units: number; skus: Set<string> }>();
  for (const l of lines) {
    let e = map.get(l.vendor);
    if (!e) {
      e = { orders: new Set(), revenue: 0, units: 0, skus: new Set() };
      map.set(l.vendor, e);
    }
    e.orders.add(l.orderId);
    e.revenue += l.amount;
    e.units += l.qty;
    if (l.sku) e.skus.add(l.sku);
  }
  return [...map.entries()]
    .map(([name, e]) => ({ name, orders: e.orders.size, revenue: e.revenue, units: e.units, products: e.skus.size }))
    .sort((a, b) => b.revenue - a.revenue || b.orders - a.orders);
}

/** Orders with at least one sold product line (each order counted once). */
/** Months (YYYY-MM) each SKU sold in online, for these filters (same lines as the product gallery). */
export function skuSaleMonths(filters: Filters): Map<string, Set<string>> {
  const { lines, orders } = soldLines(filters);
  const out = new Map<string, Set<string>>();
  for (const l of lines) {
    const ym = (orders.get(l.orderId)?.date ?? '').slice(0, 7);
    if (!l.sku || !ym || l.qty <= 0) continue;
    const k = l.sku.trim().toUpperCase();
    const m = out.get(k);
    if (m) m.add(ym); else out.set(k, new Set([ym]));
  }
  return out;
}

export function countSoldLineOrders(filters: Filters): number {
  const { lines } = soldLines(filters);
  return new Set(lines.map((l) => l.orderId)).size;
}


// ---------------------------------------------------------------------------
// Overview: customer gaps and sales by weekday for online orders (store has its own)
// ---------------------------------------------------------------------------
const custKey = (o: Order) => {
  const ph = (o.details?.phone || '').replace(/\D/g, '').slice(-10);
  if (ph.length >= 10) return `p${ph}`;
  const em = (o.details?.email || '').trim().toLowerCase();
  if (em) return `e${em}`;
  const n = (o.customer || '').trim().toLowerCase();
  return n && n !== 'guest' ? `n${n}` : '';
};
const dayMs = 86400000;

/**
 * Avg Customer Visit Again: for customers who ordered again, the average days from one
 * order to their next (the next order in the picked dates; any earlier order counts as
 * the one before). Time Between 2 Purchases: the picked dates' paid orders (no
 * cancelled / RTO) spread over the time from the first to the last one, in hours.
 * Online orders have dates only (no time of day), so both work in whole days.
 */
export function computeCustomerGaps(filters: Filters): { visitAgainHours: number; visitGaps: number; purchaseGapHours: number } {
  const { start, end } = periodRange(filters);
  const s = start.getTime(), e = end.getTime();
  const hist = getFilteredOrders({ ...filters, dateRange: 'full', customStart: undefined, customEnd: undefined });
  const by = new Map<string, number[]>();
  for (const o of hist) {
    const k = custKey(o);
    const t = new Date(o.date).getTime();
    if (!k || t > e) continue;
    const a = by.get(k); if (a) a.push(t); else by.set(k, [t]);
  }
  let sum = 0, n = 0;
  for (const ts of by.values()) {
    if (ts.length < 2) continue;
    ts.sort((a, b) => a - b);
    for (let i = 1; i < ts.length; i++) {
      if (ts[i] < s) continue;
      const g = ts[i] - ts[i - 1];
      if (g <= 0) continue;                // same-day second order is not a visit back
      sum += g; n++;
    }
  }
  const paid = getFilteredOrders(filters).filter((o) => o.status !== 'cancelled' && o.status !== 'rto')
    .map((o) => new Date(o.date).getTime()).sort((a, b) => a - b);
  const span = paid.length > 1 ? (paid[paid.length - 1] - paid[0] + dayMs) / dayMs : 0;   // days covered
  return {
    visitAgainHours: n ? (sum / n) / 3600000 : 0, visitGaps: n,
    purchaseGapHours: paid.length > 1 ? (span * 24) / paid.length : 0,
  };
}

/** Online orders (no cancelled / RTO) by day of the week: revenue and orders. */
export function computeOnlineSalesByDay(orders: Order[]): { label: string; key: string; revenue: number; orders: number }[] {
  const names = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const out = names.map((d) => ({ label: d, key: d, revenue: 0, orders: 0 }));
  for (const o of orders) {
    if (o.status === 'cancelled' || o.status === 'rto') continue;
    const d = new Date(o.date);
    const e = out[(d.getDay() + 6) % 7];
    e.orders += 1;
    if (isRevenueOrder(o)) e.revenue += o.value;
  }
  return out;
}

/** Online orders (no cancelled / RTO) by hour of the day, from the order time; orders without a time are counted apart. */
export function computeOnlineSalesByTime(orders: Order[]): { hours: { label: string; key: string; revenue: number; orders: number }[]; noTime: number } {
  const lbl = (h: number) => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'am' : 'pm'}`;
  const m = new Map<number, { label: string; key: string; revenue: number; orders: number }>();
  let noTime = 0;
  for (const o of orders) {
    if (o.status === 'cancelled' || o.status === 'rto') continue;
    const h = o.time ? Number(o.time.split(':')[0]) : NaN;
    if (!Number.isFinite(h)) { noTime++; continue; }
    const e = m.get(h) ?? { label: lbl(h), key: String(h), revenue: 0, orders: 0 };
    e.orders += 1;
    if (isRevenueOrder(o)) e.revenue += o.value;
    m.set(h, e);
  }
  const hs = [...m.keys()].sort((a, b) => a - b);
  const hours: { label: string; key: string; revenue: number; orders: number }[] = [];
  if (hs.length) for (let h = hs[0]; h <= hs[hs.length - 1]; h++) hours.push(m.get(h) ?? { label: lbl(h), key: String(h), revenue: 0, orders: 0 });
  return { hours, noTime };
}
