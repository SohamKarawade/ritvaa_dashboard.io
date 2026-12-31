/**
 * The robot's analysis toolkit: splits a change into its causes, finds the
 * biggest movers, spots unusual days, measures trends and concentration, and
 * turns all of it into ranked findings. Pure maths on the loaded data.
 */
import type { Filters, Order } from '@/lib/types';
import { computeKPIs, getDeliveredInPeriod, getFilteredOrders } from '@/lib/analytics';
import { addDays, daysBetween, parseYmd, prettyDay, shortDay, todayYmd, type Period } from './dates';
import { rank, latestDataDay } from './engine';
import { withPeriod, moneyC, num, pct1, plural, daily, BASE } from './skills';
import type { DimKey, MetricKey } from './types';

export interface Stats {
  orders: number;       // Overview "Total Orders" (no cancelled / RTO)
  placed: number;       // every order placed
  revenue: number;      // Overview revenue (no cancelled / RTO / returns)
  payingOrders: number; // orders counted in revenue
  avg: number;          // revenue ÷ paying orders
  aov: number;          // Overview AOV (confirmed / in transit / delivered)
  delivered: number;    // by delivered date
  deliveredValue: number;
  rto: number;
  cancelled: number;
  cancelledValue: number;
  rtoRate: number;      // RTO ÷ (delivered + RTO) of orders placed
  cancelRate: number;   // cancelled ÷ placed
  codShare: number;
  repeatRate: number;
  all: Order[];
}

const isRev = (o: Order) => o.status !== 'cancelled' && o.status !== 'rto' && o.status !== 'returned';

export function stats(f: Filters, p: Period | null): Stats {
  const F = withPeriod(f, p);
  const all = getFilteredOrders(F);
  const live = all.filter((o) => o.status !== 'cancelled' && o.status !== 'rto');
  const k = computeKPIs(live, all, getDeliveredInPeriod(F));
  const rev = all.filter(isRev);
  const del = all.filter((o) => o.status === 'delivered').length;
  return {
    orders: k.totalOrders, placed: all.length, revenue: k.totalRevenue, payingOrders: rev.length,
    avg: rev.length ? k.totalRevenue / rev.length : 0, aov: k.avgOrderValue,
    delivered: k.deliveredOrders, deliveredValue: k.deliveredValue, rto: k.rtoOrders, cancelled: k.cancelledOrders, cancelledValue: k.cancelledValue,
    rtoRate: del + k.rtoOrders ? (k.rtoOrders / (del + k.rtoOrders)) * 100 : NaN,
    cancelRate: all.length ? (k.cancelledOrders / all.length) * 100 : NaN,
    codShare: live.length ? (live.filter((o) => o.paymentMode === 'COD').length / live.length) * 100 : NaN,
    repeatRate: k.repeatRate, all,
  };
}

/** Revenue change = (more/fewer orders × old order size) + (bigger/smaller orders × new count). */
export function decompose(cur: Stats, prev: Stats): { ordersEffect: number; sizeEffect: number; total: number } {
  const ordersEffect = (cur.payingOrders - prev.payingOrders) * prev.avg;
  const sizeEffect = (cur.avg - prev.avg) * cur.payingOrders;
  return { ordersEffect, sizeEffect, total: cur.revenue - prev.revenue };
}

export interface Mover { label: string; cur: number; prev: number; delta: number }
/** Who moved the metric the most between two periods (biggest change first). */
export function movers(metric: MetricKey, dim: DimKey, f: Filters, p: Period | null, q: Period | null): Mover[] {
  const A = new Map(rank(metric, dim, f, p).map((r) => [r.label, r.v]));
  const B = new Map(rank(metric, dim, f, q).map((r) => [r.label, r.v]));
  const out: Mover[] = [];
  for (const k of new Set([...A.keys(), ...B.keys()])) {
    if (!k || k === 'Unknown' || k === 'Unmapped') continue;
    const cur = A.get(k) ?? 0, prev = B.get(k) ?? 0;
    if (cur !== prev) out.push({ label: k, cur, prev, delta: cur - prev });
  }
  return out.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
}

export interface Trend { slopePerDay: number; weeklyPct: number; firstHalf: number; secondHalf: number; mean: number; best: { day: string; v: number }; worst: { day: string; v: number }; volatility: number }
/** Straight-line trend through a daily series. */
export function trend(days: string[], values: number[]): Trend {
  const n = values.length;
  const mean = values.reduce((s, v) => s + v, 0) / Math.max(1, n);
  const xm = (n - 1) / 2;
  let num_ = 0, den = 0;
  values.forEach((v, i) => { num_ += (i - xm) * (v - mean); den += (i - xm) ** 2; });
  const slope = den ? num_ / den : 0;
  const half = Math.floor(n / 2);
  const firstHalf = values.slice(0, half).reduce((s, v) => s + v, 0);
  const secondHalf = values.slice(n - half).reduce((s, v) => s + v, 0);
  let bi = 0, wi = 0;
  values.forEach((v, i) => { if (v > values[bi]) bi = i; if (v < values[wi]) wi = i; });
  const sd = Math.sqrt(values.reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(1, n));
  return { slopePerDay: slope, weeklyPct: mean ? (slope * 7 / mean) * 100 : 0, firstHalf, secondHalf, mean, best: { day: days[bi], v: values[bi] }, worst: { day: days[wi], v: values[wi] }, volatility: mean ? sd / mean : 0 };
}

/**
 * The latest loaded day, when it looks only partly loaded: far fewer orders
 * than the usual (median of the 14 days before). Checked on all orders, since
 * loading isn't per filter.
 */
export function partialDay(): { day: string; orders: number; usual: number } | null {
  const L = latestDataDay();
  if (!L) return null;
  const s = daily(L, 15, BASE);
  const hist = s.orders.slice(0, 14).filter((v) => v > 0).sort((a, b) => a - b);
  if (hist.length < 7) return null;
  const usual = hist[Math.floor(hist.length / 2)];
  const n = s.orders[14];
  return usual >= 3 && n <= usual * 0.35 ? { day: L, orders: n, usual } : null;
}

/**
 * When the data stops inside the period (e.g. "last month" but orders only run
 * to the 11th), the fair comparison is the same number of days of the period
 * before — not the whole of it.
 */
export function likeForLike(P: Period | null, Q: Period | null): { prev: Period; days: number; total: number; dataEnd: string } | null {
  if (!P || !P.start || !Q || !Q.start) return null;
  const L = latestDataDay();
  if (!L) return null;
  const end = [P.end, L, todayYmd()].sort()[0];
  if (end >= P.end || end < P.start) return null;
  const days = daysBetween(P.start, end);
  if (days >= daysBetween(Q.start, Q.end)) return null;
  return { prev: { start: Q.start, end: addDays(Q.start, days - 1), label: '' }, days, total: daysBetween(P.start, P.end), dataEnd: end };
}

/**
 * Revenue that hasn't settled yet: orders still in transit count as revenue
 * today, but some will come back as RTO. Estimated with the usual RTO rate of
 * the 90 days before the period. Older periods have already had their RTOs
 * taken out, so recent periods always look better at first.
 */
export function openRisk(cur: Stats, f: Filters, p: Period): { n: number; value: number; rate: number; atRisk: number } | null {
  if (!p.start) return null;
  const open = cur.all.filter((o) => o.status === 'in_transit');
  if (!open.length) return null;
  const base = stats(f, { start: addDays(p.start, -90), end: addDays(p.start, -1), label: '' });
  if (!Number.isFinite(base.rtoRate) || base.rto + base.delivered < 10) return null;
  const value = open.reduce((s, o) => s + (o.value || 0), 0);
  return { n: open.length, value, rate: base.rtoRate, atRisk: value * (base.rtoRate / 100) };
}

/** How unusual a day is compared with the 28 days before it (z-score). */
export function unusual(day: string, f: Filters): { z: number; v: number; mean: number } | null {
  const s = daily(day, 29, f);
  const hist = s.revenue.slice(0, 28).filter((_, i) => true);
  const mean = hist.reduce((a, b) => a + b, 0) / hist.length;
  const sd = Math.sqrt(hist.reduce((a, b) => a + (b - mean) ** 2, 0) / hist.length);
  const v = s.revenue[28];
  if (!mean || !sd) return null;
  return { z: (v - mean) / sd, v, mean };
}

/** Unusual days inside a range (|z| ≥ 2 against the trailing 28 days). */
export function unusualDays(p: Period, f: Filters): { day: string; v: number; mean: number; z: number }[] {
  const out: { day: string; v: number; mean: number; z: number }[] = [];
  const len = Math.min(120, daysBetween(p.start, p.end));
  for (let i = 0; i < len; i++) {
    const d = addDays(p.end, -i);
    if (d < p.start) break;
    const u = unusual(d, f);
    if (u && Math.abs(u.z) >= 2) out.push({ day: d, ...u });
  }
  return out.sort((a, b) => Math.abs(b.z) - Math.abs(a.z));
}

/** Share of the total from the top 20% of items. */
export function concentration(values: number[]): { top20: number; top3: number; n: number } {
  const v = values.filter((x) => x > 0).sort((a, b) => b - a);
  const tot = v.reduce((s, x) => s + x, 0) || 1;
  const k = Math.max(1, Math.round(v.length * 0.2));
  return { top20: (v.slice(0, k).reduce((s, x) => s + x, 0) / tot) * 100, top3: (v.slice(0, 3).reduce((s, x) => s + x, 0) / tot) * 100, n: v.length };
}

/** Reasons written on cancelled orders, most common first. */
export function cancelReasons(all: Order[]): { label: string; value: number }[] {
  const m = new Map<string, number>();
  for (const o of all) {
    if (o.status !== 'cancelled') continue;
    const r = (o.details?.reason || '').trim();
    const key = r && r !== '-' ? r.charAt(0).toUpperCase() + r.slice(1).toLowerCase() : 'No reason written';
    m.set(key, (m.get(key) ?? 0) + 1);
  }
  return [...m.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
}

// ---------------------------------------------------------------------------
//  Findings
// ---------------------------------------------------------------------------

export interface Finding { text: string; tone: 'good' | 'bad' | 'info'; score: number; ask?: string }

const pctCh = (a: number, b: number) => (b ? ((a - b) / Math.abs(b)) * 100 : NaN);

/** The most important things about a period, ranked by how much they matter. */
export function findings(f: Filters, p0: Period, q: Period | null, cur: Stats, prev: Stats | null, vs: string): Finding[] {
  const out: Finding[] = [];
  // never judge days that have no data loaded yet
  const L = latestDataDay();
  const p: Period = L && p0.end > L && L >= p0.start ? { ...p0, end: L } : p0;
  const R = Math.max(1, cur.revenue, prev?.revenue ?? 0);
  // 1. what explains the revenue change
  if (prev && prev.revenue && Math.abs(cur.revenue - prev.revenue) / prev.revenue >= 0.05) {
    const d = decompose(cur, prev);
    const main = Math.abs(d.ordersEffect) >= Math.abs(d.sizeEffect) ? 'orders' : 'size';
    const up = d.total > 0;
    out.push({
      tone: up ? 'good' : 'bad', score: Math.abs(d.total) / R * 100 + 20,
      text: main === 'orders'
        ? `Revenue ${up ? 'rose' : 'fell'} ${moneyC(Math.abs(d.total))} mainly because of ${d.ordersEffect > 0 ? 'more' : 'fewer'} orders (${d.ordersEffect > 0 ? '+' : '−'}${moneyC(Math.abs(d.ordersEffect))}); order size moved it ${d.sizeEffect >= 0 ? '+' : '−'}${moneyC(Math.abs(d.sizeEffect))}.`
        : `Revenue ${up ? 'rose' : 'fell'} ${moneyC(Math.abs(d.total))} mainly because orders were ${d.sizeEffect > 0 ? 'bigger' : 'smaller'} (avg ${moneyC(prev.avg)} → ${moneyC(cur.avg)}), worth ${d.sizeEffect > 0 ? '+' : '−'}${moneyC(Math.abs(d.sizeEffect))}.`,
      ask: 'why did revenue change',
    });
  }
  // 2. biggest category / state movers
  if (q) {
    for (const [dim, word] of [['category', 'category'], ['state', 'state']] as [DimKey, string][]) {
      const m = movers('revenue', dim, f, p, q)[0];
      if (m && Math.abs(m.delta) >= R * 0.08) {
        out.push({
          tone: m.delta > 0 ? 'good' : 'bad', score: Math.abs(m.delta) / R * 100,
          text: `${m.label} ${m.delta > 0 ? 'added' : 'lost'} ${moneyC(Math.abs(m.delta))} versus ${vs} (${moneyC(m.prev)} → ${moneyC(m.cur)}) — the biggest ${word} move.`,
          ask: `revenue by ${word} compared with ${vs}`,
        });
      }
    }
  }
  // 3. RTO / cancellation against the usual (last 90 days before the period)
  const base: Period = { start: addDays(p.start, -90), end: addDays(p.start, -1), label: 'the 90 days before' };
  const b = stats(f, base);
  const openShip = cur.all.filter((o) => o.status === 'in_transit').length;
  if (Number.isFinite(cur.rtoRate) && Number.isFinite(b.rtoRate) && cur.rto + cur.delivered >= 5 && Math.abs(cur.rtoRate - b.rtoRate) >= 8) {
    out.push({ tone: cur.rtoRate > b.rtoRate ? 'bad' : 'good', score: Math.abs(cur.rtoRate - b.rtoRate), text: `RTO rate is ${pct1(cur.rtoRate)}, ${cur.rtoRate > b.rtoRate ? 'above' : 'below'} the usual ${pct1(b.rtoRate)}${openShip >= Math.max(3, (cur.rto + cur.delivered) * 0.5) ? ` — but ${plural(openShip, 'order')} ${openShip === 1 ? 'is' : 'are'} still in transit, so this can still move` : ''}.`, ask: 'rto by courier' });
  }
  if (Number.isFinite(cur.cancelRate) && Number.isFinite(b.cancelRate) && cur.placed >= 8 && Math.abs(cur.cancelRate - b.cancelRate) >= 8) {
    const why = cancelReasons(cur.all)[0];
    out.push({ tone: cur.cancelRate > b.cancelRate ? 'bad' : 'good', score: Math.abs(cur.cancelRate - b.cancelRate), text: `${pct1(cur.cancelRate)} of orders were cancelled vs a usual ${pct1(b.cancelRate)}${why && why.label !== 'No reason written' ? ` — top reason: "${why.label}"` : ''}.`, ask: 'cancelled orders by city' });
  }
  // 3b. revenue not settled yet (in transit, some will turn RTO)
  const risk = openRisk(cur, f, p);
  if (risk && risk.atRisk >= R * 0.05) {
    out.push({ tone: 'bad', score: (risk.atRisk / R) * 100 + 10, text: `${plural(risk.n, 'order')} worth ${moneyC(risk.value)} ${risk.n === 1 ? 'is' : 'are'} still in transit. At the usual ${pct1(risk.rate)} RTO rate, about ${moneyC(risk.atRisk)} of this revenue may still come back.`, ask: 'how are deliveries' });
  }
  // 4. order size and COD shift
  if (prev && prev.aov && cur.aov && Math.abs(pctCh(cur.aov, prev.aov)) >= 15) {
    out.push({ tone: cur.aov > prev.aov ? 'good' : 'bad', score: Math.abs(pctCh(cur.aov, prev.aov)) / 2, text: `Average order value ${cur.aov > prev.aov ? 'jumped' : 'dropped'} to ${moneyC(cur.aov)} from ${moneyC(prev.aov)}.` });
  }
  if (prev && Number.isFinite(cur.codShare) && Number.isFinite(prev.codShare) && Math.abs(cur.codShare - prev.codShare) >= 10 && cur.orders >= 8) {
    out.push({ tone: cur.codShare > prev.codShare ? 'bad' : 'good', score: Math.abs(cur.codShare - prev.codShare) / 2, text: `COD share moved to ${pct1(cur.codShare)} from ${pct1(prev.codShare)} — ${cur.codShare > prev.codShare ? 'more COD usually means more RTO' : 'more prepaid is good for RTO'}.`, ask: 'cod vs prepaid' });
  }
  // 5. single day: unusual?
  if (p.start === p.end) {
    const u = unusual(p.start, f);
    if (u && Math.abs(u.z) >= 1.5) out.push({ tone: u.z > 0 ? 'good' : 'bad', score: Math.abs(u.z) * 8, text: `${prettyDay(p.start)} was ${u.z > 0 ? 'unusually strong' : 'unusually weak'}: ${moneyC(u.v)} vs a typical ${moneyC(u.mean)} a day (${Math.abs(u.z).toFixed(1)}× the normal swing).` });
  } else if (daysBetween(p.start, p.end) >= 7) {
    // a half-loaded last day would fake a drop: judge the trend without it
    const pd = partialDay();
    const pe = pd && pd.day === p.end ? addDays(p.end, -1) : p.end;
    const s = daily(pe, daysBetween(p.start, pe), f);
    const t = trend(s.days, s.revenue);
    if (Math.abs(t.weeklyPct) >= 5) out.push({ tone: t.weeklyPct > 0 ? 'good' : 'bad', score: Math.min(40, Math.abs(t.weeklyPct)), text: `Daily revenue is trending ${t.weeklyPct > 0 ? 'up' : 'down'} about ${Math.abs(t.weeklyPct).toFixed(0)}% a week across the period${pe !== p.end ? ` (leaving out ${shortDay(p.end)}, which looks partly loaded)` : ''}.`, ask: 'revenue trend' });
    const ud = unusualDays({ ...p, end: pe }, f)[0];
    if (ud) out.push({ tone: ud.z > 0 ? 'good' : 'bad', score: Math.abs(ud.z) * 5, text: `Stand-out day: ${shortDay(ud.day)} at ${moneyC(ud.v)} vs a typical ${moneyC(ud.mean)}.`, ask: `how was the business on ${shortDay(ud.day)}` });
  }
  // 6. concentration
  const prods = rank('revenue', 'product', f, p);
  const c = concentration(prods.map((x) => x.v));
  if (c.n >= 10 && c.top3 >= 30) out.push({ tone: 'info', score: c.top3 / 4, text: `Top 3 products made ${c.top3.toFixed(0)}% of product revenue — led by ${prods[0].label}.`, ask: "what's selling" });
  const states = rank('revenue', 'state', f, p);
  const st = concentration(states.map((x) => x.v));
  if (states.length >= 3 && states[0] && states[0].v / Math.max(1, states.reduce((s, x) => s + x.v, 0)) >= 0.35) out.push({ tone: 'info', score: 10, text: `${states[0].label} alone brought ${(states[0].v / states.reduce((s, x) => s + x.v, 0) * 100).toFixed(0)}% of revenue — a big dependency on one state.`, ask: 'where do orders come from' });
  void st; void num; void parseYmd;
  return out.sort((a, b) => b.score - a.score);
}
