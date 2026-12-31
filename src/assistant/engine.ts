/**
 * Runs a parsed question against the loaded dashboard data. Every number comes
 * from the real orders / product lines — nothing is estimated or invented.
 */
import type { Filters, Order, ProductLine } from '@/lib/types';
import { filterOrders, getAllOrders, getProductLines } from '@/lib/analytics';
import { canonState, normKey, titleCase } from '@/lib/geo';
import { inPriceBand } from '@/lib/priceBands';
import { formatCurrency } from '@/lib/format';
import { addDays, daysBetween, parseYmd, prettyDay, previousPeriod, shortDay, ymd, type Period } from './dates';
import { periodFromFilters } from './nlu';
import { displayValue, KEY_LABEL } from './vocab';
import type { Answer, DimKey, FilterKey, Kpi, MetricKey, Query, TableData, Viz } from './types';

// ---------------------------------------------------------------------------
//  Metric definitions
// ---------------------------------------------------------------------------

export const METRIC_LABEL: Record<MetricKey, string> = {
  orders: 'Orders', revenue: 'Revenue', aov: 'Avg order value', units: 'Units sold', customers: 'Customers',
  delivered: 'Delivered', rto: 'RTO', cancelled: 'Cancelled', returned: 'Returned', pending: 'Pending', in_transit: 'In transit',
  rto_rate: 'RTO rate', cancel_rate: 'Cancellation rate', delivery_rate: 'Delivery success', cod_share: 'COD share', delivery_days: 'Avg days to deliver',
};
const MONEY: MetricKey[] = ['revenue', 'aov'];
const PCT: MetricKey[] = ['rto_rate', 'cancel_rate', 'delivery_rate', 'cod_share'];
/** Counted on the delivered / RTO / cancellation date, like the Calendar page. */
const CLOSED_BASIS: MetricKey[] = ['delivered', 'rto', 'cancelled', 'returned', 'delivery_days'];
const LINE_DIMS: DimKey[] = ['category', 'collection', 'brand', 'vendor', 'gender', 'product'];

const isRevenueOrder = (o: Order) => o.status !== 'cancelled' && o.status !== 'rto' && o.status !== 'returned';
const isPending = (o: Order) => o.status === 'pending' || o.status === 'placed' || o.status === 'confirmed';

function day(s: string | null | undefined): string | null {
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : ymd(d);
}
const placedDay = (o: Order) => day(o.date);
const closedDay = (o: Order) => day(o.deliveredDate) ?? placedDay(o);

export function fmtValue(metric: MetricKey, v: number, compact = false): string {
  if (!Number.isFinite(v)) return '—';
  if (MONEY.includes(metric)) return formatCurrency(v, compact);
  if (PCT.includes(metric)) return `${v.toFixed(1)}%`;
  if (metric === 'delivery_days') return `${v.toFixed(1)} days`;
  return Math.round(v).toLocaleString('en-IN');
}

/** "₹4,82,500" -> "4 lakh 82 thousand 500 rupees" (so every voice reads it the Indian way). */
export function speakMoney(v: number): string {
  const n = Math.round(Math.abs(v));
  const sign = v < 0 ? 'minus ' : '';
  if (n >= 10_000_000) return `${sign}${(n / 10_000_000).toFixed(2).replace(/\.?0+$/, '')} crore rupees`;
  if (n >= 100_000) return `${sign}${(n / 100_000).toFixed(2).replace(/\.?0+$/, '')} lakh rupees`;
  if (n >= 1000) {
    const t = Math.floor(n / 1000), r = n % 1000;
    return `${sign}${t} thousand${r ? ` ${r}` : ''} rupees`;
  }
  return `${sign}${n} rupees`;
}
export function speakValue(metric: MetricKey, v: number): string {
  if (MONEY.includes(metric)) return speakMoney(v);
  if (PCT.includes(metric)) return `${v.toFixed(1)} percent`;
  if (metric === 'delivery_days') return `${v.toFixed(1)} days`;
  return String(Math.round(v));
}
/** Lower-case a label but keep short codes (RTO, COD, AOV). */
export const lc = (s: string) => s.replace(/\b([A-Z][a-z]+)\b/g, (w) => w.toLowerCase());
/** Period label inside a sentence: "Last month" -> "last month", "Aug 2026" stays. */
export const lp = (s: string) => s.replace(/^(Last|This|Previous|Yesterday|Today|Day|All)\b/, (w) => w.toLowerCase());
const pctChange = (a: number, b: number) => (b !== 0 ? ((a - b) / Math.abs(b)) * 100 : a === 0 ? 0 : Infinity);
const fmtPct = (p: number) => (!Number.isFinite(p) ? 'new' : `${p > 0 ? '+' : ''}${p.toFixed(1)}%`);

function custKey(o: Order): string {
  return (o.details?.phone || o.details?.email || o.customer || o.id).toString().replace(/\s+/g, '').toLowerCase();
}

/** Value of one metric over a set of orders (already in the right dates). */
function compute(metric: MetricKey, orders: Order[], explicitStatus: boolean, linesOf: (o: Order) => ProductLine[]): number {
  const paying = explicitStatus ? orders : orders.filter(isRevenueOrder);
  switch (metric) {
    // like the Overview "Total Orders" card: cancelled and RTO left out (unless a status is picked)
    case 'orders': return explicitStatus ? orders.length : orders.filter((o) => o.status !== 'cancelled' && o.status !== 'rto').length;
    case 'revenue': return paying.reduce((s, o) => s + o.value, 0);
    case 'aov': return paying.length ? paying.reduce((s, o) => s + o.value, 0) / paying.length : NaN;
    case 'units': return paying.reduce((s, o) => s + linesOf(o).reduce((t, l) => t + (l.qty || 0), 0), 0);
    case 'customers': return new Set(orders.map(custKey)).size;
    case 'delivered': return orders.filter((o) => o.status === 'delivered').length;
    case 'rto': return orders.filter((o) => o.status === 'rto').length;
    case 'cancelled': return orders.filter((o) => o.status === 'cancelled').length;
    case 'returned': return orders.filter((o) => o.status === 'returned').length;
    case 'pending': return orders.filter(isPending).length;
    case 'in_transit': return orders.filter((o) => o.status === 'in_transit').length;
    case 'rto_rate': {
      const d = orders.filter((o) => o.status === 'delivered').length, r = orders.filter((o) => o.status === 'rto').length;
      return d + r ? (r / (d + r)) * 100 : NaN;
    }
    case 'delivery_rate': {
      const d = orders.filter((o) => o.status === 'delivered').length, r = orders.filter((o) => o.status === 'rto').length;
      return d + r ? (d / (d + r)) * 100 : NaN;
    }
    case 'cancel_rate': return orders.length ? (orders.filter((o) => o.status === 'cancelled').length / orders.length) * 100 : NaN;
    case 'cod_share': {
      const live = orders.filter((o) => o.status !== 'cancelled');
      return live.length ? (live.filter((o) => o.paymentMode === 'COD').length / live.length) * 100 : NaN;
    }
    case 'delivery_days': {
      const ds = orders.filter((o) => o.status === 'delivered').map((o) => {
        const a = placedDay(o), b = day(o.deliveredDate);
        return a && b ? daysBetween(a, b) - 1 : null;
      }).filter((x): x is number => x !== null && x >= 0 && x < 180);
      return ds.length ? ds.reduce((s, x) => s + x, 0) / ds.length : NaN;
    }
  }
}

// ---------------------------------------------------------------------------
//  Scope (filters + dates)
// ---------------------------------------------------------------------------

interface Scope {
  filters: Filters;
  explicitStatus: boolean;
  excludeStatus?: string;
}

const lineIndexCache: { lines: unknown; map: Map<string, ProductLine[]> } = { lines: null, map: new Map() };
function linesByOrder(): Map<string, ProductLine[]> {
  const lines = getProductLines();
  if (lineIndexCache.lines !== lines) {
    const m = new Map<string, ProductLine[]>();
    for (const l of lines) { const a = m.get(l.orderId); if (a) a.push(l); else m.set(l.orderId, [l]); }
    lineIndexCache.lines = lines; lineIndexCache.map = m;
  }
  return lineIndexCache.map;
}

/** Product lines that pass the product filters (category, brand, vendor …). */
function lineFilter(f: Filters) {
  return (l: ProductLine) =>
    (f.category === 'All' || l.category === f.category) &&
    (f.collection === 'All' || l.collection === f.collection) &&
    (f.brand === 'All' || l.brand === f.brand) &&
    (!f.gender || f.gender === 'All' || l.gender === f.gender) &&
    (!f.vendor || f.vendor === 'All' || l.vendor === f.vendor) &&
    (!f.price || inPriceBand(l.qty > 0 ? l.amount / l.qty : l.amount, f.price));
}

/** Orders for a metric in a period: by order date, or by close date for delivered / RTO / cancelled. */
function ordersFor(metric: MetricKey, scope: Scope, period: Period | null): Order[] {
  const noDate: Filters = { ...scope.filters, dateRange: 'full', customStart: undefined, customEnd: undefined };
  let os = filterOrders(getAllOrders(), noDate);
  if (scope.excludeStatus) os = os.filter((o) => o.status !== scope.excludeStatus);
  if (!period || !period.start) return os;
  const basis = CLOSED_BASIS.includes(metric) ? closedDay : placedDay;
  return os.filter((o) => {
    const d = basis(o);
    return !!d && d >= period.start && d <= period.end;
  });
}

function valueOf(metric: MetricKey, scope: Scope, period: Period | null): { v: number; orders: Order[] } {
  const orders = ordersFor(metric, scope, period);
  const idx = linesByOrder();
  const lf = lineFilter(scope.filters);
  return { v: compute(metric, orders, scope.explicitStatus, (o) => (idx.get(o.id) ?? []).filter(lf)), orders };
}

// ---------------------------------------------------------------------------
//  Breakdowns
// ---------------------------------------------------------------------------

const WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
function orderDimValue(o: Order, dim: DimKey, metric: MetricKey): string {
  const d = (CLOSED_BASIS.includes(metric) ? closedDay(o) : placedDay(o)) ?? '';
  switch (dim) {
    case 'state': return canonState(o.state) ?? (o.state || 'Unknown');
    case 'city': return titleCase(o.city || 'Unknown');
    case 'channel': return o.channel || 'Unknown';
    case 'deliveryPartner': return o.deliveryPartner || 'Not assigned';
    case 'paymentMode': return o.paymentMode;
    case 'status': return displayValue('status', o.status);
    case 'day': return d;
    case 'week': { if (!d) return ''; const wd = (parseYmd(d).getDay() + 6) % 7; return addDays(d, -wd); }
    case 'month': return d.slice(0, 7);
    case 'weekday': return d ? WD[(parseYmd(d).getDay() + 6) % 7] : '';
    default: return (o as unknown as Record<string, string>)[dim] ?? 'Unknown';
  }
}

interface Row { key: string; label: string; v: number; orders: number }

function breakdown(metric: MetricKey, dim: DimKey, scope: Scope, period: Period | null): Row[] {
  const orders = ordersFor(metric, scope, period);
  const idx = linesByOrder();
  const lf = lineFilter(scope.filters);
  const linesOf = (o: Order) => (idx.get(o.id) ?? []).filter(lf);
  const groups = new Map<string, { label: string; orders: Order[]; amount: number; qty: number }>();
  const add = (key: string, label: string, o: Order | null, amount = 0, qty = 0) => {
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { label, orders: [], amount: 0, qty: 0 }));
    if (o && !g.orders.includes(o)) g.orders.push(o);
    g.amount += amount; g.qty += qty;
  };
  if (LINE_DIMS.includes(dim)) {
    const paying = (o: Order) => scope.explicitStatus || isRevenueOrder(o);
    for (const o of orders) {
      const ls = linesOf(o);
      if (!ls.length && dim !== 'product') {
        const v = (o as unknown as Record<string, string>)[dim];
        if (v) add(v, v, o, paying(o) ? o.value : 0, 0);
        continue;
      }
      for (const l of ls) {
        const key = dim === 'product' ? (l.sku || l.name) : ((l as unknown as Record<string, string>)[dim] || 'Unmapped');
        const label = dim === 'product' ? (l.name || l.sku) : key;
        add(key, label, o, paying(o) ? l.amount : 0, paying(o) ? l.qty : 0);
      }
    }
  } else {
    for (const o of orders) {
      const k = orderDimValue(o, dim, metric);
      if (!k) continue;
      const label = dim === 'city' ? titleCase(k) : k;
      add(dim === 'city' ? normKey(k) : k, label, o);
    }
  }
  const rows: Row[] = [];
  for (const [key, g] of groups) {
    let v: number;
    if (LINE_DIMS.includes(dim) && metric === 'revenue') v = g.amount;
    else if (LINE_DIMS.includes(dim) && metric === 'units') v = g.qty;
    else v = compute(metric, g.orders, scope.explicitStatus || dim === 'status', linesOf);
    rows.push({ key, label: g.label, v, orders: g.orders.length });
  }
  return rows.filter((r) => Number.isFinite(r.v));
}

function timeLabel(dim: DimKey, k: string): string {
  if (dim === 'day') return shortDay(k);
  if (dim === 'week') return `wk ${shortDay(k)}`;
  if (dim === 'month') { const d = parseYmd(`${k}-01`); return d.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' }); }
  return k;
}

/** Daily (or weekly / monthly) series over the whole period, gaps filled with 0. */
function series(metric: MetricKey, scope: Scope, period: Period): { labels: string[]; keys: string[]; values: number[]; dim: DimKey } {
  const days = daysBetween(period.start, period.end);
  const dim: DimKey = days <= 62 ? 'day' : days <= 210 ? 'week' : 'month';
  const rows = new Map(breakdown(metric, dim, scope, period).map((r) => [r.key, r.v]));
  const keys: string[] = [];
  if (dim === 'day') for (let d = period.start; d <= period.end; d = addDays(d, 1)) keys.push(d);
  else if (dim === 'week') { const wd = (parseYmd(period.start).getDay() + 6) % 7; for (let d = addDays(period.start, -wd); d <= period.end; d = addDays(d, 7)) keys.push(d); }
  else { let d = parseYmd(period.start); while (ymd(d) <= period.end) { keys.push(ymd(d).slice(0, 7)); d = new Date(d.getFullYear(), d.getMonth() + 1, 1); } }
  const zero = PCT.includes(metric) || metric === 'aov' || metric === 'delivery_days' ? NaN : 0;
  return { dim, keys, labels: keys.map((k) => timeLabel(dim, k)), values: keys.map((k) => rows.get(k) ?? zero).map((v) => (Number.isFinite(v) ? v : 0)) };
}

// ---------------------------------------------------------------------------
//  Main
// ---------------------------------------------------------------------------

function dataRange(): { min: string; max: string } | null {
  const ds = getAllOrders().map(placedDay).filter((d): d is string => !!d).sort();
  return ds.length ? { min: ds[0], max: ds[ds.length - 1] } : null;
}

function scopeText(f: Filters, period: Period | null, metric: MetricKey, excludeStatus?: string): string {
  const parts: string[] = [period ? period.label : 'All time'];
  const keys: FilterKey[] = ['state', 'city', 'category', 'collection', 'brand', 'vendor', 'gender', 'channel', 'deliveryPartner', 'paymentMode', 'status'];
  for (const k of keys) {
    const v = (f as unknown as Record<string, string | undefined>)[k];
    if (v && v !== 'All') parts.push(displayValue(k, v));
  }
  if ((metric === 'revenue' || metric === 'aov' || metric === 'units') && (!f.status || f.status === 'All')) parts.push('excl. cancelled, RTO & returns');
  if (excludeStatus) parts.push(`without ${displayValue('status', excludeStatus).toLowerCase()}`);
  if (CLOSED_BASIS.includes(metric)) parts.push('by close date');
  return parts.join(' · ');
}

const DIM_LABEL: Record<DimKey, string> = {
  category: 'Category', collection: 'Collection', brand: 'Brand', vendor: 'Vendor', gender: 'Gender', product: 'Product',
  state: 'State', city: 'City', channel: 'Channel', deliveryPartner: 'Courier', paymentMode: 'Payment', status: 'Status',
  day: 'Day', week: 'Week', month: 'Month', weekday: 'Day of week',
};
const DIM_TO_FILTER: Partial<Record<DimKey, FilterKey>> = {
  category: 'category', collection: 'collection', brand: 'brand', vendor: 'vendor', gender: 'gender', state: 'state', city: 'city',
  channel: 'channel', deliveryPartner: 'deliveryPartner', paymentMode: 'paymentMode',
};
const vizFormat = (m: MetricKey): 'currency' | 'number' | 'percent' | 'days' => (MONEY.includes(m) ? 'currency' : PCT.includes(m) ? 'percent' : m === 'delivery_days' ? 'days' : 'number');

export function run(q: Query, filters: Filters, question: string): Answer {
  const period = q.period ?? periodFromFilters(filters);
  const scope: Scope = { filters, explicitStatus: !!filters.status && filters.status !== 'All', excludeStatus: q.excludeStatus };
  const m = q.metric;
  const label = METRIC_LABEL[m];
  const base: Answer = { title: label, question, onPoint: '', onPointSpeech: '', detailed: [], detailedSpeech: '', kpis: [], scope: scopeText(filters, period, m, q.excludeStatus) };
  const range = dataRange();
  const emptyNote = range ? `Your online data runs from ${prettyDay(range.min)} to ${prettyDay(range.max)}.` : 'No online orders are loaded yet.';

  // ---------- compare a few values ("Mumbai vs Delhi") ----------
  if (q.compareValues) {
    const { key, values } = q.compareValues;
    const rows = values.map((v) => {
      const f = { ...filters, [key]: v } as Filters;
      const r = valueOf(m, { ...scope, filters: f }, period);
      return { label: displayValue(key, v), v: r.v, n: r.orders.length };
    });
    const best = [...rows].sort((a, b) => b.v - a.v)[0];
    base.title = `${label}: ${rows.map((r) => r.label).join(' vs ')}`;
    base.onPoint = rows.map((r) => `${r.label} ${fmtValue(m, r.v)}`).join(' · ');
    base.onPointSpeech = rows.map((r) => `${r.label}, ${speakValue(m, r.v)}`).join('. ');
    base.kpis = rows.map((r) => ({ label: r.label, value: fmtValue(m, r.v), sub: `${r.n.toLocaleString('en-IN')} orders` }));
    const a = rows[0], b = rows[1];
    const lines = [`${best.label} leads on ${lc(label)} with ${fmtValue(m, best.v)}.`];
    if (a && b && b.v) lines.push(`• ${a.label} is ${fmtPct(pctChange(a.v, b.v))} versus ${b.label}.`);
    for (const r of rows) lines.push(`• ${r.label}: ${fmtValue(m, r.v)} from ${r.n.toLocaleString('en-IN')} orders`);
    base.detailed = lines;
    base.detailedSpeech = lines[0];
    base.viz = { kind: 'bars', title: `${label} by ${KEY_LABEL[key]}`, data: rows.map((r) => ({ label: r.label, value: r.v })), format: vizFormat(m) };
    base.table = { columns: [KEY_LABEL[key][0].toUpperCase() + KEY_LABEL[key].slice(1), label, 'Orders'], rows: rows.map((r) => [r.label, fmtValue(m, r.v), r.n]), align: ['left', 'right', 'right'] };
    base.drillKey = key;
    base.empty = rows.every((r) => r.n === 0);
    if (base.empty) { base.onPoint = 'No data'; base.detailed = [`No orders found for ${values.join(' or ')} in ${period ? lp(period.label) : 'the data'}. ${emptyNote}`]; }
    return base;
  }

  // ---------- compare two periods / why ----------
  if (q.compare && period) {
    const cur = valueOf(m, scope, period);
    const prev = valueOf(m, scope, q.compare);
    const ch = pctChange(cur.v, prev.v);
    const tone = ch > 0 ? 'up' : ch < 0 ? 'down' : 'neutral';
    const goodWhenUp = !['rto', 'cancelled', 'returned', 'rto_rate', 'cancel_rate', 'pending', 'delivery_days'].includes(m);
    base.title = `${label}: ${period.label} vs ${q.compare.label}`;
    base.onPoint = `${fmtValue(m, cur.v)} vs ${fmtValue(m, prev.v)} (${fmtPct(ch)})`;
    base.onPointSpeech = `${speakValue(m, cur.v)} versus ${speakValue(m, prev.v)}. ${Number.isFinite(ch) ? `${ch >= 0 ? 'Up' : 'Down'} ${Math.abs(ch).toFixed(1)} percent` : ''}`;
    base.kpis = [
      { label: period.label, value: fmtValue(m, cur.v), sub: `${cur.orders.length.toLocaleString('en-IN')} orders` },
      { label: q.compare.label, value: fmtValue(m, prev.v), sub: `${prev.orders.length.toLocaleString('en-IN')} orders` },
      { label: 'Change', value: fmtPct(ch), sub: MONEY.includes(m) || !PCT.includes(m) ? `${cur.v - prev.v >= 0 ? '+' : '−'}${fmtValue(m, Math.abs(cur.v - prev.v))}` : `${(cur.v - prev.v).toFixed(1)} pts`, tone: tone === 'neutral' ? 'neutral' : (tone === 'up') === goodWhenUp ? 'up' : 'down' },
    ];
    if (period.start && q.compare.start && daysBetween(period.start, period.end) <= 62 && daysBetween(q.compare.start, q.compare.end) <= 62) {
      const s1 = series(m, scope, period), s2 = series(m, scope, q.compare);
      const n = Math.max(s1.values.length, s2.values.length);
      base.viz = {
        kind: 'compareLine', title: `${label} day by day`,
        labels: Array.from({ length: n }, (_, i) => s1.labels[i] ?? `Day ${i + 1}`),
        values: Array.from({ length: n }, (_, i) => s1.values[i] ?? 0),
        compare: Array.from({ length: n }, (_, i) => s2.values[i] ?? 0),
        valueLabel: period.label, compareLabel: q.compare.label, format: vizFormat(m),
      };
    }
    const lines: string[] = [];
    const dir = ch > 0 ? 'up' : ch < 0 ? 'down' : 'flat';
    lines.push(`${label}: ${dir === 'flat' ? 'unchanged' : `${dir} ${Number.isFinite(ch) ? `${Math.abs(ch).toFixed(1)}%` : '(new)'}`} — ${fmtValue(m, prev.v)} in ${lp(q.compare.label)} → ${fmtValue(m, cur.v)} in ${lp(period.label)}.`);
    if (period.running) lines.push(`• ${period.label} isn't over yet, so it's compared with the same number of days.`);
    // supporting numbers
    if (m === 'revenue' || q.why) {
      const o1 = valueOf('orders', scope, period).v, o2 = valueOf('orders', scope, q.compare).v;
      const a1 = valueOf('aov', scope, period).v, a2 = valueOf('aov', scope, q.compare).v;
      lines.push(`• Orders: ${o2.toLocaleString('en-IN')} → ${o1.toLocaleString('en-IN')} (${fmtPct(pctChange(o1, o2))})`);
      if (Number.isFinite(a1) && Number.isFinite(a2)) lines.push(`• Avg order value: ${formatCurrency(a2)} → ${formatCurrency(a1)} (${fmtPct(pctChange(a1, a2))})`);
      const r1 = valueOf('rto_rate', scope, period).v, r2 = valueOf('rto_rate', scope, q.compare).v;
      if (Number.isFinite(r1) && Number.isFinite(r2) && Math.abs(r1 - r2) >= 3) lines.push(`• RTO rate: ${r2.toFixed(1)}% → ${r1.toFixed(1)}%`);
      const c1 = valueOf('cancel_rate', scope, period).v, c2 = valueOf('cancel_rate', scope, q.compare).v;
      if (Number.isFinite(c1) && Number.isFinite(c2) && Math.abs(c1 - c2) >= 3) lines.push(`• Cancellation rate: ${c2.toFixed(1)}% → ${c1.toFixed(1)}%`);
    }
    // who moved the most
    const movers: { dim: DimKey; label: string; d: number; a: number; b: number }[] = [];
    const additive = !PCT.includes(m) && m !== 'aov' && m !== 'delivery_days';
    if (additive) {
      for (const dim of ['category', 'state', 'channel', ...(m === 'rto' || m === 'delivered' ? ['deliveryPartner' as DimKey] : [])] as DimKey[]) {
        const A = new Map(breakdown(m, dim, scope, period).map((r) => [r.key, r]));
        const B = new Map(breakdown(m, dim, scope, q.compare).map((r) => [r.key, r]));
        for (const k of new Set([...A.keys(), ...B.keys()])) {
          const a = A.get(k)?.v ?? 0, b = B.get(k)?.v ?? 0;
          movers.push({ dim, label: A.get(k)?.label ?? B.get(k)?.label ?? k, d: a - b, a, b });
        }
      }
      const total = cur.v - prev.v;
      const sorted = movers.filter((x) => x.d !== 0).sort((x, y) => (total < 0 ? x.d - y.d : y.d - x.d));
      const top = sorted.filter((x, i, arr) => arr.findIndex((y) => y.dim === x.dim) === i).slice(0, 3);
      if (top.length && total !== 0) {
        lines.push(`Here's what moved the most:`);
        for (const t of top) lines.push(`• ${DIM_LABEL[t.dim]} ${t.label}: ${fmtValue(m, t.b)} → ${fmtValue(m, t.a)} (${t.d >= 0 ? '+' : '−'}${fmtValue(m, Math.abs(t.d))})`);
        base.table = {
          columns: ['Where', q.compare.label, period.label, 'Change'],
          rows: sorted.slice(0, 10).map((t) => [`${DIM_LABEL[t.dim]}: ${t.label}`, fmtValue(m, t.b, true), fmtValue(m, t.a, true), `${t.d >= 0 ? '+' : '−'}${fmtValue(m, Math.abs(t.d), true)}`]),
          align: ['left', 'right', 'right', 'right'],
        };
        if (!base.viz) base.viz = { kind: 'bars', title: `Biggest changes in ${lc(label)}`, data: sorted.slice(0, 8).map((t) => ({ label: `${t.label}`, value: Math.abs(t.d) })), format: vizFormat(m) };
      }
    }
    if (q.why) {
      if (Math.abs(ch) < 5 && Number.isFinite(ch)) lines.push(`This is a small change — it may just be normal day-to-day ups and downs.`);
      else if (m === 'revenue' || m === 'orders') {
        const o1 = valueOf('orders', scope, period).v, o2 = valueOf('orders', scope, q.compare).v;
        const a1 = valueOf('aov', scope, period).v, a2 = valueOf('aov', scope, q.compare).v;
        const orderPart = pctChange(o1, o2), aovPart = pctChange(a1, a2);
        if (Number.isFinite(orderPart) && Number.isFinite(aovPart)) {
          lines.push(Math.abs(orderPart) >= Math.abs(aovPart)
            ? `From the data, the change in number of orders matters more than order size. These numbers show where it changed, not why — worth checking listings, ads or stock for the areas above.`
            : `From the data, order size (avg order value) changed more than the number of orders — check which price ranges or categories sold less. These figures show where it changed, not the cause.`);
        }
      } else {
        lines.push(`The table shows where the change happened. The data can't tell the cause on its own — use it as the starting point to check.`);
      }
    }
    base.detailed = lines;
    base.detailedSpeech = lines.filter((l) => !l.startsWith('•')).slice(0, 2).join(' ');
    base.empty = cur.orders.length === 0 && prev.orders.length === 0;
    if (base.empty) { base.onPoint = 'No data'; base.detailed = [`No orders in either period for this selection. ${emptyNote}`]; base.detailedSpeech = base.detailed[0]; }
    return base;
  }

  // ---------- breakdown / ranking ----------
  if (q.dim) {
    let rows = breakdown(m, q.dim, scope, period);
    const timeDim = q.dim === 'day' || q.dim === 'week' || q.dim === 'month';
    if (timeDim && period && period.start) {
      const s = series(m, scope, period);
      rows = s.keys.map((k, i) => ({ key: k, label: s.labels[i], v: s.values[i], orders: 0 }));
    } else if (timeDim) {
      rows = rows.sort((a, b) => a.key.localeCompare(b.key)).map((r) => ({ ...r, label: timeLabel(q.dim!, r.key) }));
    } else if (q.dim === 'weekday') {
      rows = WD.map((w) => rows.find((r) => r.key === w) ?? { key: w, label: w, v: 0, orders: 0 });
    } else {
      rows.sort((a, b) => (q.order === 'asc' ? a.v - b.v : b.v - a.v));
    }
    const all = rows;
    const total = all.reduce((s, r) => s + (Number.isFinite(r.v) ? r.v : 0), 0);
    const limit = q.topN ?? (timeDim || q.dim === 'weekday' ? rows.length : 10);
    rows = rows.slice(0, limit);
    const dimL = DIM_LABEL[q.dim];
    const plural = dimL === 'City' ? 'cities' : dimL === 'Category' ? 'categories' : `${dimL.toLowerCase()}s`;
    base.title = q.topN ? `${q.order === 'asc' ? 'Bottom' : 'Top'} ${q.topN} ${q.topN === 1 ? dimL.toLowerCase() : plural} by ${lc(label)}` : `${label} by ${dimL.toLowerCase()}`;
    base.empty = all.length === 0 || all.every((r) => !r.v);
    if (base.empty) {
      base.onPoint = 'No data';
      base.onPointSpeech = 'No data for that.';
      base.detailed = [`No ${lc(label)} for this selection. ${emptyNote}`];
      base.detailedSpeech = base.detailed[0];
      return base;
    }
    const additive = !PCT.includes(m) && m !== 'aov' && m !== 'delivery_days';
    base.onPoint = rows.slice(0, 5).map((r) => `${r.label} ${fmtValue(m, r.v)}`).join(' · ');
    base.onPointSpeech = rows.slice(0, 3).map((r) => `${r.label}, ${speakValue(m, r.v)}`).join('. ');
    const lead = rows[0];
    const lines: string[] = [];
    if (timeDim || q.dim === 'weekday') {
      const best = [...rows].sort((a, b) => b.v - a.v)[0];
      lines.push(`Best ${dimL.toLowerCase()}: ${best.label} with ${fmtValue(m, best.v)}.`);
      if (additive) lines.push(`• Total: ${fmtValue(m, total)} · average ${fmtValue(m, total / Math.max(1, rows.length))} per ${dimL.toLowerCase()}`);
    } else {
      lines.push(`${q.order === 'asc' ? 'Lowest' : 'Top'} ${dimL.toLowerCase()}: ${lead.label} with ${fmtValue(m, lead.v)}${additive && total ? ` (${((lead.v / total) * 100).toFixed(1)}% of all)` : ''}.`);
      if (additive && total && rows.length >= 3 && !q.topN) {
        const top3 = all.slice(0, 3).reduce((s, r) => s + r.v, 0);
        lines.push(`• The top 3 ${plural} make ${((top3 / total) * 100).toFixed(0)}% of ${lc(label)}.`);
      }
      for (const r of rows.slice(0, Math.min(5, rows.length))) lines.push(`• ${r.label}: ${fmtValue(m, r.v)}${additive && total ? ` · ${((r.v / total) * 100).toFixed(1)}%` : ''}`);
      if (all.length > rows.length) lines.push(`(${all.length} ${plural} in total)`);
    }
    base.detailed = lines;
    base.detailedSpeech = lines[0];
    base.kpis = [
      { label: q.order === 'asc' ? 'Lowest' : 'Top', value: lead.label, sub: fmtValue(m, lead.v) },
      ...(additive ? [{ label: `Total ${lc(label)}`, value: fmtValue(m, total, true) }] : []),
      { label: plural[0].toUpperCase() + plural.slice(1), value: all.length.toLocaleString('en-IN') },
    ];
    const vizData = rows.map((r) => ({ label: r.label, value: r.v }));
    base.viz = timeDim
      ? { kind: 'line', title: base.title, data: vizData, format: MONEY.includes(m) ? 'currency' : 'number' }
      : q.share && additive && rows.length <= 8
        ? { kind: 'donut', title: base.title, data: vizData, format: MONEY.includes(m) ? 'currency' : 'number' }
        : { kind: 'bars', title: base.title, data: vizData, format: vizFormat(m) };
    const table: TableData = {
      columns: ['#', dimL, label, ...(additive ? ['Share'] : []), ...(q.dim === 'product' || LINE_DIMS.includes(q.dim) || !timeDim ? ['Orders'] : [])],
      rows: rows.map((r, i) => [i + 1, r.label, fmtValue(m, r.v), ...(additive ? [total ? `${((r.v / total) * 100).toFixed(1)}%` : '—'] : []), ...(q.dim === 'product' || LINE_DIMS.includes(q.dim!) || !timeDim ? [r.orders] : [])]),
      align: ['right', 'left', 'right', 'right', 'right'],
    };
    if (!timeDim) base.table = table;
    base.drillKey = DIM_TO_FILTER[q.dim];
    return base;
  }

  // ---------- one number ----------
  const cur = valueOf(m, scope, period);
  base.title = `${label}${period ? ` · ${period.label}` : ''}`;
  base.empty = cur.orders.length === 0;
  if (base.empty) {
    base.onPoint = 'No data';
    base.onPointSpeech = 'There is no data for that.';
    base.detailed = [`I found no orders for this selection${period ? ` (${lp(period.label)})` : ''}. ${emptyNote}`];
    base.detailedSpeech = base.detailed[0];
    base.kpis = [{ label, value: m === 'orders' || m === 'revenue' || m === 'units' ? fmtValue(m, 0) : '—' }];
    return base;
  }
  base.onPoint = fmtValue(m, cur.v);
  base.onPointSpeech = speakValue(m, cur.v);
  let prevP = period ? previousPeriod(period) : null;
  // the data stops inside the period: compare the same number of days of the period before
  let lfl = '';
  if (period && period.start && prevP && prevP.start) {
    const L = latestDataDay();
    if (L && L < period.end && L >= period.start) {
      const days = daysBetween(period.start, L);
      if (days < daysBetween(prevP.start, prevP.end)) {
        const e = addDays(prevP.start, days - 1);
        prevP = { start: prevP.start, end: e, label: `${shortDay(prevP.start)} – ${shortDay(e)}` };
        lfl = ` — same ${days} days, since the data runs to ${shortDay(L)}`;
      }
    }
  }
  const prev = prevP ? valueOf(m, scope, prevP) : null;
  const ch = prev ? pctChange(cur.v, prev.v) : NaN;
  const kpis: Kpi[] = [{ label, value: fmtValue(m, cur.v), sub: prev && prevP ? `${fmtPct(ch)} vs ${lp(prevP.label)}` : undefined, tone: !prev || !Number.isFinite(ch) || ch === 0 ? 'neutral' : ch > 0 ? 'up' : 'down' }];
  // supporting figures from the same orders
  const ordersAll = valueOf('orders', scope, period);
  const rev = valueOf('revenue', scope, period).v;
  const aov = valueOf('aov', scope, period).v;
  const rtoN = valueOf('rto', scope, period).v;
  const canN = valueOf('cancelled', scope, period).v;
  const delN = valueOf('delivered', scope, period).v;
  if (m !== 'revenue') kpis.push({ label: 'Revenue', value: formatCurrency(rev, true) });
  if (m !== 'orders') kpis.push({ label: 'Orders', value: ordersAll.v.toLocaleString('en-IN') });
  if (m !== 'aov' && Number.isFinite(aov)) kpis.push({ label: 'Avg order', value: formatCurrency(aov, true) });
  if (m !== 'rto') kpis.push({ label: 'RTO', value: rtoN.toLocaleString('en-IN') });
  base.kpis = kpis.slice(0, 4);

  const sentence: Record<MetricKey, string> = {
    orders: `You received ${fmtValue(m, cur.v)} order${cur.v === 1 ? '' : 's'}${(() => { const x = cur.orders.length - cur.v; return x > 0 ? ` (plus ${x} cancelled or RTO)` : ''; })()}`,
    revenue: `Revenue was ${fmtValue(m, cur.v)}`,
    aov: `The average order value was ${fmtValue(m, cur.v)}`,
    units: `${fmtValue(m, cur.v)} pieces were sold`,
    customers: `${fmtValue(m, cur.v)} customers placed orders`,
    delivered: `${fmtValue(m, cur.v)} orders were delivered`,
    rto: `${fmtValue(m, cur.v)} orders went RTO`,
    cancelled: `${fmtValue(m, cur.v)} orders were cancelled`,
    returned: `${fmtValue(m, cur.v)} orders were returned`,
    pending: `${fmtValue(m, cur.v)} orders are still pending dispatch`,
    in_transit: `${fmtValue(m, cur.v)} orders are in transit`,
    rto_rate: `The RTO rate is ${fmtValue(m, cur.v)} of finished shipments`,
    cancel_rate: `${fmtValue(m, cur.v)} of orders were cancelled`,
    delivery_rate: `${fmtValue(m, cur.v)} of finished shipments were delivered`,
    cod_share: `${fmtValue(m, cur.v)} of orders are COD`,
    delivery_days: `Delivered orders took ${fmtValue(m, cur.v)} on average`,
  };
  const lines: string[] = [];
  lines.push(`${sentence[m]}${period ? ` — ${lp(period.label)}` : ' in all the data'}.`);
  if (prev && prevP && Number.isFinite(ch) && (prev.orders.length || prev.v)) {
    lines.push(`That's ${ch === 0 ? 'the same as' : `${Math.abs(ch).toFixed(1)}% ${ch > 0 ? 'more than' : 'less than'}`} ${lp(prevP.label)} (${fmtValue(m, prev.v)})${lfl}.`);
  }
  if (m === 'orders') lines.push(`• ${delN} delivered · ${rtoN} RTO · ${canN} cancelled · ${valueOf('in_transit', scope, period).v} in transit · ${valueOf('pending', scope, period).v} pending`);
  if (m === 'revenue' || m === 'orders') { const pn = ordersAll.orders.filter(isRevenueOrder).length; lines.push(`• Revenue ${formatCurrency(rev)} from ${pn} paying order${pn === 1 ? '' : 's'}${Number.isFinite(aov) ? ` · avg ${formatCurrency(aov)}` : ''}`); }
  if (m === 'rto' || m === 'rto_rate') {
    const byP = breakdown('rto', 'deliveryPartner', scope, period).sort((a, b) => b.v - a.v)[0];
    const byS = breakdown('rto', 'state', scope, period).sort((a, b) => b.v - a.v)[0];
    if (byP?.v) lines.push(`• Most RTO with courier ${byP.label} (${byP.v})`);
    if (byS?.v) lines.push(`• Most RTO from ${byS.label} (${byS.v})`);
    const cod = valueOf('rto_rate', { ...scope, filters: { ...filters, paymentMode: 'COD' } }, period).v;
    const pre = valueOf('rto_rate', { ...scope, filters: { ...filters, paymentMode: 'Prepaid' } }, period).v;
    if (Number.isFinite(cod) && Number.isFinite(pre)) lines.push(`• RTO rate COD ${cod.toFixed(1)}% vs prepaid ${pre.toFixed(1)}%`);
  }
  if (m === 'revenue' || m === 'units' || m === 'orders') {
    const cat = breakdown(m === 'orders' ? 'orders' : m, 'category', scope, period).sort((a, b) => b.v - a.v)[0];
    const st = breakdown(m, 'state', scope, period).sort((a, b) => b.v - a.v)[0];
    if (cat?.v) lines.push(`• Top category: ${cat.label} (${fmtValue(m, cat.v, true)})`);
    if (st?.v) lines.push(`• Top state: ${st.label} (${fmtValue(m, st.v, true)})`);
  }
  if (m === 'pending' || m === 'in_transit') {
    const old = cur.orders.filter((o) => (m === 'pending' ? isPending(o) : o.status === 'in_transit')).filter((o) => {
      const d = placedDay(o); return d ? daysBetween(d, ymd(new Date())) > 7 : false;
    }).length;
    if (old) lines.push(`• ${old} of them were placed more than 7 days ago — worth following up.`);
  }
  base.detailed = lines;
  base.detailedSpeech = lines.filter((l) => !l.startsWith('•')).join(' ');

  // chart: trend when the period is several days, else split by status / category
  if (period && period.start && daysBetween(period.start, period.end) > 2) {
    const s = series(m, scope, period);
    base.viz = { kind: 'line', title: `${label} ${s.dim === 'day' ? 'day by day' : s.dim === 'week' ? 'week by week' : 'month by month'}`, data: s.labels.map((l, i) => ({ label: l, value: s.values[i] })), format: MONEY.includes(m) ? 'currency' : 'number' };
  } else {
    const rows = breakdown(m === 'orders' || PCT.includes(m) ? 'orders' : m, m === 'orders' ? 'status' : 'category', scope, period).sort((a, b) => b.v - a.v).slice(0, 8);
    if (rows.length > 1) base.viz = { kind: 'bars', title: m === 'orders' ? 'Orders by status' : `${label} by category`, data: rows.map((r) => ({ label: r.label, value: r.v })), format: vizFormat(m === 'orders' || PCT.includes(m) ? 'orders' : m) };
  }
  return base;
}

/** First / last day with orders, for messages. */
export function latestDataDay(): string | null {
  return dataRange()?.max ?? null;
}

/** One metric for the given filters and dates (used by the daily insights). */
export function measure(metric: MetricKey, filters: Filters, period: Period | null): { v: number; n: number } {
  const scope: Scope = { filters, explicitStatus: !!filters.status && filters.status !== 'All' };
  const r = valueOf(metric, scope, period);
  return { v: r.v, n: r.orders.length };
}
/** Ranking by a dimension (biggest first). */
export function rank(metric: MetricKey, dim: DimKey, filters: Filters, period: Period | null): { label: string; v: number; orders: number }[] {
  const scope: Scope = { filters, explicitStatus: !!filters.status && filters.status !== 'All' };
  return breakdown(metric, dim, scope, period).sort((a, b) => b.v - a.v);
}
/** Open orders (pending / in transit) older than `days`. */
export function oldOpen(status: 'pending' | 'in_transit', days: number): number {
  const t = ymd(new Date());
  return getAllOrders().filter((o) => (status === 'pending' ? isPending(o) : o.status === 'in_transit')).filter((o) => {
    const d = placedDay(o); return d ? daysBetween(d, t) - 1 > days : false;
  }).length;
}
