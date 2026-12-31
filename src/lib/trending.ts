// ---------------------------------------------------------------------------
//  Trending — what customers want most right now, from online sales, store
//  sales and abandoned carts together (lines from lib/demand.ts).
//
//  • Window: the dashboard's period, compared with the same number of days
//    just before it. "Full Period" = the last 30 days that have both online
//    orders and carts, vs the 30 days before (a trend needs a "before").
//  • Demand of a product = pieces sold online + pieces sold in store +
//    ½ × pieces left in carts ("Combined": a cart shows interest, a sale
//    proves it). "Sales only" / "Carts only" switch the mix.
//  • Trend score = demand × (1 + ½ × growth), growth = (now − before) ÷
//    before, kept between −60% and +200% so one tiny product can't jump the
//    list. Rising = growth ≥ 25% with demand ≥ 3; New = nothing before.
// ---------------------------------------------------------------------------

import type { Filters } from './types';
import { periodRange } from './analytics';
import { addDays, daysBetween, productLook, ymdOf, type DemandEvent, type DemandKind } from './demand';

export type Mix = 'combined' | 'sales' | 'carts';
export const MIX_WEIGHT: Record<Mix, Record<DemandKind, number>> = {
  combined: { online: 1, store: 1, cart: 0.5 },
  sales: { online: 1, store: 1, cart: 0 },
  carts: { online: 0, store: 0, cart: 1 },
};

export interface Window { start: string; end: string; prevStart: string; prevEnd: string; days: number; label: string }

const short = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

/**
 * `dataEnd` = the latest day both online orders and carts have
 * (lib/demand.ts commonEnd), so a source that stops earlier doesn't look like
 * a crash. A picked period ends at today.
 */
export function trendWindow(f: Filters, dataEnd: string): Window {
  let start: string, end: string;
  if (f.dateRange === 'full') {
    end = dataEnd;
    start = addDays(end, -29);
  } else {
    const r = periodRange(f);
    start = ymdOf(r.start);
    end = ymdOf(r.end);
    const today = ymdOf(new Date());
    if (end > today) end = today;
    if (end < start) end = start;
  }
  const days = daysBetween(start, end) + 1;
  const prevEnd = addDays(start, -1);
  const prevStart = addDays(start, -days);
  return { start, end, prevStart, prevEnd, days, label: `${short(start)} – ${short(end)} vs ${short(prevStart)} – ${short(prevEnd)}` };
}

export interface TrendItem {
  key: string; sku: string; name: string; category: string; collection: string; brand: string; vendor: string;
  image: string | null; url: string | null;
  online: number; store: number; cartUnits: number; carts: number; salesValue: number; cartValue: number;
  demand: number; prevDemand: number; growth: number | null; score: number;
  isNew: boolean; rising: boolean; last: string;
  /** Demand per week of the window (oldest first), for the sparkline */
  weeks: number[];
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
export const growthOf = (now: number, before: number): number | null => (before > 0 ? (now - before) / before : now > 0 ? null : 0);

/** Products ranked by trend score. `cur` / `prev` = demand lines of each window. */
export function trendItems(cur: DemandEvent[], prev: DemandEvent[], w: Window, mix: Mix): TrendItem[] {
  const wt = MIX_WEIGHT[mix];
  const weeks = Math.max(1, Math.ceil(w.days / 7));
  const m = new Map<string, TrendItem & { cartIds: Set<string>; img: string; e: DemandEvent }>();
  for (const e of cur) {
    let t = m.get(e.key);
    if (!t) {
      t = {
        key: e.key, sku: e.sku, name: e.name, category: e.category, collection: e.collection, brand: e.brand, vendor: e.vendor,
        image: null, url: null, online: 0, store: 0, cartUnits: 0, carts: 0, salesValue: 0, cartValue: 0,
        demand: 0, prevDemand: 0, growth: 0, score: 0, isNew: false, rising: false, last: '', weeks: Array(weeks).fill(0),
        cartIds: new Set(), img: '', e,
      };
      m.set(e.key, t);
    }
    if (e.kind === 'cart') { t.cartUnits += e.qty; t.cartValue += e.value; t.cartIds.add(e.ref); if (!t.img && e.image) t.img = e.image; }
    else { if (e.kind === 'online') t.online += e.qty; else t.store += e.qty; t.salesValue += e.value; }
    if (t.e.kind === 'store' && e.kind !== 'store') { t.e = e; t.name = e.name; t.category = e.category; t.collection = e.collection; t.brand = e.brand; t.vendor = e.vendor; }
    const d = e.qty * wt[e.kind];
    t.demand += d;
    const wk = Math.min(weeks - 1, Math.floor(daysBetween(w.start, e.date) / 7));
    if (wk >= 0) t.weeks[wk] += d;
    if (d > 0 && e.date > t.last) t.last = e.date;
  }
  const before = new Map<string, number>();
  for (const e of prev) before.set(e.key, (before.get(e.key) ?? 0) + e.qty * wt[e.kind]);
  const out: TrendItem[] = [];
  for (const t of m.values()) {
    if (t.demand <= 0) continue;
    const look = productLook(t.sku, t.img);
    const pd = before.get(t.key) ?? 0;
    const g = growthOf(t.demand, pd);
    const gScore = g === null ? 1 : clamp(g, -0.6, 2);
    const { cartIds, img: _img, e: _e, ...rest } = t;
    out.push({
      ...rest, name: look.title || t.name, image: look.image, url: look.url, carts: cartIds.size,
      prevDemand: pd, growth: g, score: t.demand * (1 + 0.5 * gScore),
      isNew: pd === 0 && t.demand >= 2, rising: g !== null && g >= 0.25 && t.demand >= 3,
    });
  }
  return out.sort((a, b) => b.score - a.score || b.demand - a.demand || a.name.localeCompare(b.name));
}

export interface TrendGroup { name: string; demand: number; prev: number; growth: number | null; online: number; store: number; cartUnits: number; value: number }

/** Demand per category / collection / state / city, now vs before. */
export function trendGroups(cur: DemandEvent[], prev: DemandEvent[], key: (e: DemandEvent) => string, mix: Mix): TrendGroup[] {
  const wt = MIX_WEIGHT[mix];
  const m = new Map<string, TrendGroup>();
  const get = (k: string) => {
    let g = m.get(k);
    if (!g) { g = { name: k, demand: 0, prev: 0, growth: 0, online: 0, store: 0, cartUnits: 0, value: 0 }; m.set(k, g); }
    return g;
  };
  for (const e of cur) {
    const k = key(e); if (!k) continue;
    const g = get(k);
    g.demand += e.qty * wt[e.kind];
    if (e.kind === 'online') g.online += e.qty; else if (e.kind === 'store') g.store += e.qty; else g.cartUnits += e.qty;
    if (e.kind !== 'cart') g.value += e.value;
  }
  for (const e of prev) { const k = key(e); if (k && m.has(k)) m.get(k)!.prev += e.qty * wt[e.kind]; }
  return [...m.values()].filter((g) => g.demand > 0).map((g) => ({ ...g, growth: growthOf(g.demand, g.prev) })).sort((a, b) => b.demand - a.demand);
}

/** Places by pieces SOLD (online + store bills with a customer address). */
export function trendPlaces(cur: DemandEvent[], prev: DemandEvent[], by: 'state' | 'city'): TrendGroup[] {
  const sold = (es: DemandEvent[]) => es.filter((e) => e.kind !== 'cart' && e[by]);
  return trendGroups(sold(cur), sold(prev), (e) => e[by], 'sales');
}

export interface TopCustomer {
  key: string; name: string; channel: string; city: string; state: string;
  orders: number; units: number; spend: number; products: { key: string; sku: string; name: string; image: string | null; qty: number }[];
}

/** Best customers of the window by money spent (online by phone, store by customer). */
export function topCustomers(cur: DemandEvent[], n = 3): TopCustomer[] {
  const m = new Map<string, TopCustomer & { refs: Set<string>; prods: Map<string, { key: string; sku: string; name: string; image: string | null; qty: number }> }>();
  for (const e of cur) {
    if (e.kind === 'cart') continue;
    let c = m.get(e.cust);
    if (!c) {
      c = { key: e.cust, name: e.custName || 'Walk-in customer', channel: e.kind === 'online' ? 'Online' : 'Store', city: e.city, state: e.state, orders: 0, units: 0, spend: 0, products: [], refs: new Set(), prods: new Map() };
      m.set(e.cust, c);
    }
    c.refs.add(e.ref); c.units += e.qty; c.spend += e.value;
    if (!c.city && e.city) { c.city = e.city; c.state = e.state; }
    const p = c.prods.get(e.key);
    if (p) p.qty += e.qty;
    else { const look = productLook(e.sku, e.image); c.prods.set(e.key, { key: e.key, sku: e.sku, name: look.title || e.name, image: look.image, qty: e.qty }); }
  }
  return [...m.values()]
    .filter((c) => !/^walk[\s-]?in/i.test(c.name.trim()) && c.name.trim() !== '')
    .map(({ refs, prods, ...c }) => ({ ...c, orders: refs.size, products: [...prods.values()].sort((a, b) => b.qty - a.qty) }))
    .sort((a, b) => b.spend - a.spend)
    .slice(0, n);
}
