/**
 * Numbers for the Online Sales page — the page the "sales" login sees.
 *
 * Same figures as the "Online sales" page of Ritvaa Insights, but from our own
 * data (Reports folder → database): every product line of Product_Detail,
 * joined to its order in Order_Detail for the date, state, city, channel and
 * status. All order statuses count unless the Order status filter says
 * otherwise (same as Ritvaa Insights).
 */
import type { Order, OrderStatus, ProductLine } from './types';
import { getAllOrders, getProductLines, getSkuImage } from './analytics';
import { canonState, normKey, titleCase } from './geo';
import { isMarketOrder } from './teamPages';

export type SalesMetric = 'units' | 'value';
export type SalesChannel = '' | 'Website' | 'Marketplace';

export interface SalesFilters {
  /** 'YYYY-MM' or '' for all months. */
  month: string;
  category: string;
  state: string;
  city: string;
  channel: SalesChannel;
  /** '' = all, NET = without cancelled & RTO, or one status label. */
  status: string;
  /** Rank products and categories by units sold or by revenue. */
  metric: SalesMetric;
}

export const NET = '__net';
export const emptySalesFilters: SalesFilters = { month: '', category: '', state: '', city: '', channel: '', status: '', metric: 'units' };

const STATUS_LABEL: Record<OrderStatus, string> = {
  placed: 'Placed', pending: 'Pending', confirmed: 'Confirmed', in_transit: 'In transit',
  delivered: 'Delivered', rto: 'RTO', cancelled: 'Cancelled', returned: 'Returned',
};

interface Row {
  orderId: string;
  month: string;
  sku: string;
  product: string;
  category: string;
  collection: string;
  qty: number;
  amount: number;
  state: string;
  city: string;
  cityKey: string;
  channel: 'Website' | 'Marketplace';
  status: string;
  rawStatus: OrderStatus;
}

export interface SalesProduct {
  key: string;
  sku: string;
  product: string;
  category: string;
  collection: string;
  units: number;
  value: number;
  orders: number;
  image: string | null;
  url: string | null;
}

export interface SalesView {
  kpis: { revenue: number; orders: number; units: number; aov: number; deliveredShare: number };
  /** Every month in the data (the month filter is ignored so the picked month shows in context). */
  trend: { month: string; label: string; value: number; orders: number; units: number }[];
  /** Every category (the category filter is ignored so the picked one shows in context). */
  categories: { category: string; value: number; units: number }[];
  top: SalesProduct[];
  /** Every product in view, ranked (for the Excel export) */
  all: SalesProduct[];
  /**
   * Every state / city with a sale, best first. States ignore the state and
   * city filters, cities ignore the city filter (so the picked one shows in
   * context); cities stay inside the picked state.
   */
  states: Place[];
  cities: Place[];
  byCategory: { category: string; total: number; products: number; items: SalesProduct[] }[];
  productCount: number;
  /** Totals of the rows in view, for the % next to each bar. */
  totalUnits: number;
  totalValue: number;
  options: { months: { value: string; label: string }[]; categories: string[]; states: string[]; cities: string[]; statuses: string[] };
}

export interface Place { name: string; value: number; units: number; orders: number }

function places(rs: Row[], key: (r: Row) => string, label: (r: Row) => string, metric: SalesMetric): Place[] {
  const m = new Map<string, { name: string; value: number; units: number; orders: Set<string> }>();
  for (const r of rs) {
    const k = key(r);
    if (!k) continue;
    let e = m.get(k);
    if (!e) { e = { name: label(r), value: 0, units: 0, orders: new Set() }; m.set(k, e); }
    e.value += r.amount;
    e.units += r.qty;
    e.orders.add(r.orderId);
  }
  return [...m.values()]
    .map((e) => ({ name: e.name, value: e.value, units: e.units, orders: e.orders.size }))
    .filter((p) => (metric === 'value' ? p.value : p.units) > 0)
    .sort((a, b) => (metric === 'value' ? b.value - a.value || b.units - a.units : b.units - a.units || b.value - a.value) || a.name.localeCompare(b.name));
}

let rows: Row[] = [];
let rowsFor: [Order[], ProductLine[]] | null = null;

function allRows(): Row[] {
  const orders = getAllOrders();
  const lines = getProductLines();
  if (rowsFor && rowsFor[0] === orders && rowsFor[1] === lines) return rows;
  const byId = new Map(orders.map((o) => [o.id, o]));
  rows = [];
  for (const l of lines) {
    const o = byId.get(l.orderId);
    if (!o) continue;
    const month = o.date.slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(month)) continue;
    const state = o.state && o.state !== 'Unknown' ? canonState(o.state) ?? titleCase(o.state) : '';
    const city = o.city && o.city !== 'Unknown' ? titleCase(o.city) : '';
    rows.push({
      orderId: o.id,
      month,
      sku: l.sku,
      product: l.name,
      category: l.category || 'Uncategorised',
      collection: l.collection || '',
      qty: l.qty || 0,
      amount: l.amount || 0,
      state,
      city,
      cityKey: normKey(city),
      channel: isMarketOrder(o) ? 'Marketplace' : 'Website',
      status: STATUS_LABEL[o.status] ?? String(o.status),
      rawStatus: o.status,
    });
  }
  rowsFor = [orders, lines];
  return rows;
}

type Skip = 'month' | 'category' | 'state' | 'city' | null;

function pass(r: Row, f: SalesFilters, skip: Skip): boolean {
  if (skip !== 'month' && f.month && r.month !== f.month) return false;
  if (skip !== 'category' && f.category && r.category !== f.category) return false;
  // 'state' skips the state and city filters, 'city' only the city filter.
  if (skip !== 'state' && f.state && r.state !== f.state) return false;
  if (skip !== 'state' && skip !== 'city' && f.city && r.cityKey !== normKey(f.city)) return false;
  if (f.channel && r.channel !== f.channel) return false;
  if (f.status === NET) {
    if (r.rawStatus === 'cancelled' || r.rawStatus === 'rto') return false;
  } else if (f.status && r.status !== f.status) return false;
  return true;
}

export function monthLabel(m: string): string {
  const [y, mo] = m.split('-').map(Number);
  return new Date(y, mo - 1, 1).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
}

function rank(rs: Row[], metric: SalesMetric): SalesProduct[] {
  const groups = new Map<string, Row[]>();
  for (const r of rs) {
    const key = r.sku || `name:${r.product.toLowerCase()}`;
    const g = groups.get(key);
    if (g) g.push(r); else groups.set(key, [r]);
  }
  const items: SalesProduct[] = [];
  for (const [key, g] of groups) {
    // Most common name for the SKU
    const names = new Map<string, number>();
    for (const r of g) names.set(r.product, (names.get(r.product) ?? 0) + 1);
    const product = [...names.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const img = g[0].sku ? getSkuImage(g[0].sku) : undefined;
    items.push({
      key,
      sku: g[0].sku,
      product,
      category: g[0].category,
      collection: g[0].collection,
      units: g.reduce((s, r) => s + r.qty, 0),
      value: g.reduce((s, r) => s + r.amount, 0),
      orders: new Set(g.map((r) => r.orderId)).size,
      image: img?.image || null,
      url: img?.url || null,
    });
  }
  items.sort((a, b) => (metric === 'value'
    ? b.value - a.value || b.units - a.units
    : b.units - a.units || b.value - a.value) || a.product.localeCompare(b.product));
  return items;
}

/** Every product sold under these filters (for the product picture page). */
export function salesProducts(f: SalesFilters): SalesProduct[] {
  return rank(allRows().filter((r) => pass(r, f, null)), f.metric);
}

export function buildSalesView(f: SalesFilters): SalesView {
  const data = allRows();
  const inView = data.filter((r) => pass(r, f, null));

  const orders = new Set(inView.map((r) => r.orderId));
  const delivered = new Set(inView.filter((r) => r.rawStatus === 'delivered').map((r) => r.orderId));
  const revenue = inView.reduce((s, r) => s + r.amount, 0);
  const units = inView.reduce((s, r) => s + r.qty, 0);

  const months = [...new Set(data.map((r) => r.month))].sort();
  const tr = new Map<string, { value: number; units: number; orders: Set<string> }>(
    months.map((m) => [m, { value: 0, units: 0, orders: new Set<string>() }]),
  );
  for (const r of data) {
    if (!pass(r, f, 'month')) continue;
    const t = tr.get(r.month)!;
    t.value += r.amount;
    t.units += r.qty;
    t.orders.add(r.orderId);
  }

  const cs = new Map<string, { value: number; units: number }>();
  for (const r of data) {
    if (!pass(r, f, 'category')) continue;
    const c = cs.get(r.category) ?? { value: 0, units: 0 };
    c.value += r.amount;
    c.units += r.qty;
    cs.set(r.category, c);
  }
  const categories = [...cs.entries()]
    .map(([category, c]) => ({ category, ...c }))
    .filter((c) => c.units !== 0 || c.value !== 0)
    .sort((a, b) => (f.metric === 'value' ? b.value - a.value : b.units - a.units || b.value - a.value));

  const ranked = rank(inView, f.metric);
  const perCat = new Map<string, Row[]>();
  for (const r of inView) {
    const g = perCat.get(r.category);
    if (g) g.push(r); else perCat.set(r.category, [r]);
  }
  const byCategory = [...perCat.entries()]
    .map(([category, rs]) => {
      const items = rank(rs, f.metric);
      return { category, total: items.reduce((s, x) => s + x.units, 0), products: items.length, items: items.slice(0, 15) };
    })
    .sort((a, b) => b.total - a.total || a.category.localeCompare(b.category));

  const cityList = new Map<string, string>();
  for (const r of data) if (r.city && (!f.state || r.state === f.state)) if (!cityList.has(r.cityKey)) cityList.set(r.cityKey, r.city);

  return {
    kpis: {
      revenue,
      orders: orders.size,
      units,
      aov: orders.size ? revenue / orders.size : 0,
      deliveredShare: orders.size ? (delivered.size / orders.size) * 100 : 0,
    },
    trend: months.map((m) => {
      const t = tr.get(m)!;
      return { month: m, label: monthLabel(m), value: t.value, orders: t.orders.size, units: t.units };
    }),
    categories,
    top: ranked.slice(0, 15),
    all: ranked,
    states: places(data.filter((r) => pass(r, f, 'state')), (r) => r.state, (r) => r.state, f.metric),
    cities: places(data.filter((r) => pass(r, f, 'city')), (r) => r.cityKey, (r) => r.city, f.metric),
    byCategory,
    productCount: ranked.length,
    totalUnits: units,
    totalValue: revenue,
    options: {
      months: months.map((m) => ({ value: m, label: monthLabel(m) })),
      categories: [...new Set(data.map((r) => r.category))].sort((a, b) => a.localeCompare(b)),
      states: [...new Set(data.map((r) => r.state).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
      cities: [...cityList.values()].sort((a, b) => a.localeCompare(b)),
      statuses: [...new Set(data.map((r) => r.status))].sort((a, b) => a.localeCompare(b)),
    },
  };
}
