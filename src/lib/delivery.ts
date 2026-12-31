// ---------------------------------------------------------------------------
//  Delivery & Delivery Partners pages — numbers computed from the live orders.
//
//  Dates in Order_Detail: "Order Date" (placed), "Dispatched_Date",
//  "Delivered_Date" and "RTO_Date". The closed date (o.deliveredDate) is the
//  delivered date for delivered orders and the RTO date for RTO orders. So:
//    • a delivery is COMPLETED on its delivered date (any order date);
//    • days to deliver = delivered date − order date;
//    • a partner's success rate = delivered ÷ (delivered + RTO) for shipments
//      placed in the period (in-transit ones aren't decided yet);
//    • an RTO is "on the way back" while OMS's status doesn't say it has
//      been returned yet ("Shipped & Returned" / "Delivered Return" = back).
// ---------------------------------------------------------------------------

import type { Filters, Order } from './types';
import { getDeliveredInPeriod, getFilteredOrders, getProductLines, periodRange } from './analytics';
import { transitDirection } from './transit';

export const NOT_ASSIGNED: string = 'Not assigned';
/** "Test Order" typed in the Delivery Partner column isn't a courier. */
const isTestPartner = (name: string) => /^test/i.test(name.trim());
const DAY = 86_400_000;

function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}
function parseDay(s: string): Date {
  return startOfDay(new Date(s.length <= 10 ? `${s}T00:00:00` : s));
}

/** Whole days from order date to delivered/RTO/cancel date (null when not closed). */
export function daysToClose(o: Order): number | null {
  if (!o.deliveredDate) return null;
  const d = Math.round((parseDay(o.deliveredDate).getTime() - parseDay(o.date).getTime()) / DAY);
  return d >= 0 && d < 180 ? d : null;
}

/** Days since the order was placed (for shipments still open). */
export function ageDays(o: Order): number {
  return Math.max(0, Math.round((startOfDay(new Date()).getTime() - parseDay(o.date).getTime()) / DAY));
}

/** RTO still travelling back to the warehouse (not yet marked returned). */
/** RTO out of the office, coming back to us (see lib/transit.ts). */
export function isRtoOnTheWay(o: Order): boolean {
  return transitDirection(o) === 'rto';
}

const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

// ---------------------------------------------------------------------------
//  Delivery Partners
// ---------------------------------------------------------------------------

export interface PartnerStat {
  name: string;
  /** Orders placed in the period with this courier assigned (cancelled left out). */
  shipments: number;
  delivered: number;
  rto: number;
  inTransit: number;
  /** Not dispatched yet (pending / confirmed with courier assigned). */
  waiting: number;
  /** delivered ÷ (delivered + RTO), 0–100. */
  successRate: number;
  /** Deliveries completed in the period (by delivered date, any order date). */
  completed: number;
  completedValue: number;
  avgDays: number;
  medianDays: number;
  codShare: number;
}

export interface PartnerKpis {
  completed: number;
  completedValue: number;
  /** Of the orders placed in the period, how many are delivered. */
  completedFromPeriod: number;
  perDay: number;
  days: number;
  avgDays: number;
  medianDays: number;
  fastestDays: number;
  activePartners: number;
  top: PartnerStat | null;
  best: PartnerStat | null;
  worst: PartnerStat | null;
  /** Partners with enough closed shipments to be ranked. */
  minClosed: number;
  rtoRate: number;
  rtoCount: number;
  closed: number;
  inTransit: number;
}

export interface DailyDelivery {
  date: string;
  label: string;
  delivered: number;
  /** 7-day rolling average. */
  rolling: number;
}

export interface PartnerPageData {
  kpis: PartnerKpis;
  partners: PartnerStat[];
  daily: DailyDelivery[];
  overallAvg: number;
  timeBuckets: { label: string; value: number; range: string }[];
  byState: { label: string; value: number }[];
  payment: { mode: string; delivered: number; rto: number; rate: number }[];
}

export function computePartnerPage(filters: Filters): PartnerPageData {
  const placed = getFilteredOrders(filters);
  const deliveredIn = getDeliveredInPeriod(filters);
  const { start, end } = periodRange(filters);

  // ---- per partner ----
  const m = new Map<string, PartnerStat & { days: number[]; cod: number }>();
  const get = (name: string) => {
    let e = m.get(name);
    if (!e) {
      e = {
        name, shipments: 0, delivered: 0, rto: 0, inTransit: 0, waiting: 0, successRate: 0,
        completed: 0, completedValue: 0, avgDays: 0, medianDays: 0, codShare: 0, days: [], cod: 0,
      };
      m.set(name, e);
    }
    return e;
  };
  for (const o of placed) {
    if (o.deliveryPartner === NOT_ASSIGNED || o.status === 'cancelled' || isTestPartner(o.deliveryPartner)) continue;
    const e = get(o.deliveryPartner);
    e.shipments++;
    if (o.paymentMode === 'COD') e.cod++;
    if (o.status === 'delivered') e.delivered++;
    else if (o.status === 'rto' || o.status === 'returned') e.rto++;
    else if (o.status === 'in_transit') e.inTransit++;
    else e.waiting++;
  }
  for (const o of deliveredIn) {
    if (o.deliveryPartner === NOT_ASSIGNED || isTestPartner(o.deliveryPartner)) continue;
    const e = get(o.deliveryPartner);
    e.completed++;
    e.completedValue += o.value;
    const d = daysToClose(o);
    if (d !== null) e.days.push(d);
  }
  const partners: PartnerStat[] = [...m.values()]
    .map(({ days, cod, ...e }) => ({
      ...e,
      successRate: e.delivered + e.rto > 0 ? (e.delivered / (e.delivered + e.rto)) * 100 : 0,
      avgDays: mean(days),
      medianDays: median(days),
      codShare: e.shipments > 0 ? (cod / e.shipments) * 100 : 0,
    }))
    .sort((a, b) => b.completed - a.completed || b.shipments - a.shipments);

  // ---- KPIs ----
  const allDays = deliveredIn.map(daysToClose).filter((d): d is number => d !== null);
  const today = startOfDay(new Date());
  let from = startOfDay(start);
  const to = startOfDay(end) > today ? today : startOfDay(end);
  // The trend chart always shows the whole period (a clicked day/week is just highlighted).
  const clickedDelivered = !!(filters.deliveredStart || filters.deliveredEnd);
  const trendSource = clickedDelivered
    ? getDeliveredInPeriod({ ...filters, deliveredStart: undefined, deliveredEnd: undefined })
    : deliveredIn;
  if (filters.dateRange === 'full') {
    const first = trendSource.reduce<Date | null>((min, o) => {
      const d = parseDay(o.deliveredDate!);
      return !min || d < min ? d : min;
    }, null);
    from = first ?? today;
  }
  const days = clickedDelivered && filters.deliveredStart && filters.deliveredEnd
    ? Math.round((parseDay(filters.deliveredEnd).getTime() - parseDay(filters.deliveredStart).getTime()) / DAY) + 1
    : Math.max(1, Math.round((to.getTime() - from.getTime()) / DAY) + 1);

  const closedTotal = partners.reduce((s, p) => s + p.delivered + p.rto, 0);
  // Rank only partners with a fair number of finished shipments.
  const minClosed = Math.max(5, Math.round(closedTotal * 0.03));
  const rankable = partners.filter((p) => p.delivered + p.rto >= minClosed);
  const best = [...rankable].sort((a, b) => b.successRate - a.successRate || a.avgDays - b.avgDays)[0] ?? null;
  const worst = rankable.length > 1
    ? [...rankable].sort((a, b) => a.successRate - b.successRate || b.avgDays - a.avgDays)[0]
    : null;
  const rtoCount = partners.reduce((s, p) => s + p.rto, 0);

  const kpis: PartnerKpis = {
    completed: deliveredIn.length,
    completedValue: deliveredIn.reduce((s, o) => s + o.value, 0),
    completedFromPeriod: placed.filter((o) => o.status === 'delivered').length,
    perDay: deliveredIn.length / days,
    days,
    avgDays: mean(allDays),
    medianDays: median(allDays),
    fastestDays: allDays.length ? Math.min(...allDays) : 0,
    activePartners: partners.filter((p) => p.shipments > 0 || p.completed > 0).length,
    top: [...partners].sort((a, b) => b.completed - a.completed)[0] ?? null,
    best,
    worst: worst && best && worst.name !== best.name ? worst : null,
    minClosed,
    rtoRate: closedTotal > 0 ? (rtoCount / closedTotal) * 100 : 0,
    rtoCount,
    closed: closedTotal,
    inTransit: partners.reduce((s, p) => s + p.inTransit, 0),
  };

  // ---- deliveries per day + 7-day average ----
  const perDay = new Map<string, number>();
  for (const o of trendSource) {
    const k = ymd(parseDay(o.deliveredDate!));
    perDay.set(k, (perDay.get(k) ?? 0) + 1);
  }
  const daily: DailyDelivery[] = [];
  for (let d = new Date(from); d <= to; d = new Date(d.getTime() + DAY)) {
    const k = ymd(d);
    daily.push({
      date: k,
      label: d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }),
      delivered: perDay.get(k) ?? 0,
      rolling: 0,
    });
  }
  daily.forEach((p, i) => {
    const win = daily.slice(Math.max(0, i - 6), i + 1);
    p.rolling = win.reduce((s, x) => s + x.delivered, 0) / win.length;
  });

  // ---- how long deliveries took ----
  const BUCKETS: [string, number, number][] = [
    ['0–2 days', 0, 2], ['3–4 days', 3, 4], ['5–7 days', 5, 7], ['8–10 days', 8, 10], ['11–15 days', 11, 15], ['16+ days', 16, 999],
  ];
  const timeBuckets = BUCKETS.map(([label, lo, hi]) => ({ label, value: allDays.filter((d) => d >= lo && d <= hi).length, range: `${lo}-${hi}` }));

  // ---- deliveries by state ----
  const st = new Map<string, number>();
  for (const o of deliveredIn) st.set(o.state, (st.get(o.state) ?? 0) + 1);
  const byState = [...st.entries()]
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 8);

  // ---- COD vs prepaid success ----
  const payment = (['COD', 'Prepaid'] as const).map((mode) => {
    const os = placed.filter((o) => o.paymentMode === mode && o.deliveryPartner !== NOT_ASSIGNED);
    const delivered = os.filter((o) => o.status === 'delivered').length;
    const rto = os.filter((o) => o.status === 'rto' || o.status === 'returned').length;
    return { mode, delivered, rto, rate: delivered + rto > 0 ? (delivered / (delivered + rto)) * 100 : 0 };
  });

  return { kpis, partners, daily, overallAvg: daily.length ? trendSource.length / daily.length : 0, timeBuckets, byState, payment };
}

// ---------------------------------------------------------------------------
//  Delivery (live tracking)
// ---------------------------------------------------------------------------

export interface LiveDeliveryData {
  inTransit: Order[];
  awaiting: Order[];
  rtoOnWay: Order[];
  /** Deliveries completed in the selected period (by delivered date). */
  deliveredInPeriod: number;
  inTransitValue: number;
  awaitingValue: number;
  rtoValue: number;
  avgAge: number;
  oldest: Order | null;
  /** In-transit orders by product category (from Product_Detail). */
  categories: { name: string; units: number; amount: number; orders: number }[];
  byPartner: { label: string; value: number }[];
  aging: { label: string; value: number; range: string }[];
  byState: { label: string; value: number }[];
}

/** What's open right now, among orders placed in the selected period
 *  (Full Period = everything still on the road). Every filter applies. */
export function computeLiveDeliveries(filters: Filters): LiveDeliveryData {
  const orders = getFilteredOrders(filters);
  const byAge = (a: Order, b: Order) => ageDays(b) - ageDays(a);
  // On the road = Final Status "In Transit"; direction from Delivery/RTO Status
  const inTransit = orders.filter((o) => transitDirection(o) === 'to_customer').sort(byAge);
  const awaiting = orders.filter((o) => (o.status === 'pending' || o.status === 'placed' || o.status === 'confirmed') && !transitDirection(o)).sort(byAge);
  const rtoOnWay = orders.filter((o) => transitDirection(o) === 'rto').sort(byAge);
  const sum = (os: Order[]) => os.reduce((s, o) => s + o.value, 0);

  const deliveredInPeriod = getDeliveredInPeriod(filters).length;

  // Categories of the products on the road
  const ids = new Set(inTransit.map((o) => o.id));
  const cat = new Map<string, { units: number; amount: number; orders: Set<string> }>();
  for (const l of getProductLines()) {
    if (!ids.has(l.orderId)) continue;
    if (filters.category !== 'All' && l.category !== filters.category) continue;
    let e = cat.get(l.category);
    if (!e) { e = { units: 0, amount: 0, orders: new Set() }; cat.set(l.category, e); }
    e.units += l.qty;
    e.amount += l.amount;
    e.orders.add(l.orderId);
  }
  const categories = [...cat.entries()]
    .map(([name, e]) => ({ name, units: e.units, amount: e.amount, orders: e.orders.size }))
    .sort((a, b) => b.units - a.units || b.amount - a.amount);

  const count = (os: Order[], key: (o: Order) => string, top = 99) => {
    const mm = new Map<string, number>();
    for (const o of os) mm.set(key(o), (mm.get(key(o)) ?? 0) + 1);
    return [...mm.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value).slice(0, top);
  };

  const AGES: [string, number, number][] = [['0–2 days', 0, 2], ['3–5 days', 3, 5], ['6–10 days', 6, 10], ['11–20 days', 11, 20], ['20+ days', 21, 999]];
  const ages = inTransit.map(ageDays);

  return {
    inTransit, awaiting, rtoOnWay, deliveredInPeriod,
    inTransitValue: sum(inTransit), awaitingValue: sum(awaiting), rtoValue: sum(rtoOnWay),
    avgAge: mean(ages),
    oldest: inTransit[0] ?? null,
    categories,
    byPartner: count(inTransit, (o) => o.deliveryPartner),
    aging: AGES.map(([label, lo, hi]) => ({ label, value: ages.filter((a) => a >= lo && a <= hi).length, range: `${lo}-${hi}` })),
    byState: count(inTransit, (o) => o.state, 8),
  };
}

/** Steps of the tracking line and where an order is on it. */
export const TRACK_STEPS = ['Pending', 'Confirmed', 'In Transit', 'Delivered'] as const;

export function trackStage(o: Order): { step: number; failed: boolean; failLabel: string } {
  const dir = transitDirection(o);
  if (dir === 'rto') return { step: 3, failed: true, failLabel: 'RTO · on the way back' };
  if (dir === 'to_customer') return { step: 2, failed: false, failLabel: '' };
  switch (o.status) {
    case 'delivered': return { step: 3, failed: false, failLabel: '' };
    case 'in_transit': return { step: 2, failed: false, failLabel: '' };
    case 'confirmed': return { step: 1, failed: false, failLabel: '' };
    case 'rto': return { step: 3, failed: true, failLabel: isRtoOnTheWay(o) ? 'RTO · on the way back' : 'RTO · returned to origin' };
    case 'returned': return { step: 3, failed: true, failLabel: 'Returned' };
    case 'cancelled': return { step: 3, failed: true, failLabel: 'Cancelled' };
    default: return { step: 0, failed: false, failLabel: '' };
  }
}
