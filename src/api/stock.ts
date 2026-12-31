/** Stock today per place, and the store's stock file of every day in November and December. */
import { products } from './catalog';
import { TODAY, daysOf } from './clock';
import { bills, lastDays, orders, sold } from './sales';
import { rng } from './random';

interface Tot { all: number; d30: number; d60: number; d90: number; value: number; refs: Set<string>; first: string | null; last: string | null }
const zero = (): Tot => ({ all: 0, d30: 0, d60: 0, d90: 0, value: 0, refs: new Set(), first: null, last: null });
const add = (m: Map<string, Tot>, sku: string, day: string, q: number, v: number, ref: string) => {
  const t = m.get(sku) ?? zero(); m.set(sku, t);
  t.all += q; t.value += v; t.refs.add(ref);
  if (lastDays(day, 30)) t.d30 += q; if (lastDays(day, 60)) t.d60 += q; if (lastDays(day, 90)) t.d90 += q;
  if (!t.first || day < t.first) t.first = day; if (!t.last || day > t.last) t.last = day;
};
const online = new Map<string, Tot>(), store = new Map<string, Tot>(), open = new Map<string, [number, number, number]>();
for (const o of orders) for (const l of o.lines) {
  if (sold(o)) add(online, l.p.sku, o.day, l.qty, l.amount, o.id);
  const x = open.get(l.p.sku) ?? [0, 0, 0]; open.set(l.p.sku, x);
  if (o.status === 'Pending' || o.status === 'Confirmed') x[0] += l.qty; else if (o.status === 'In Transit') x[1] += l.qty; else if (o.status === 'Delivered') x[2] += l.qty;
}
for (const b of bills) for (const l of b.lines) add(store, l.p.sku, b.day, l.ret ? -l.qty : l.qty, l.ret ? -l.net : l.net, b.id);

const r = rng(515);
export interface Level { ho: number; store: number; central: number }
export const level = new Map<string, Level>();
for (const p of products) {
  const pace = ((online.get(p.sku)?.d90 ?? 0) + (store.get(p.sku)?.d90 ?? 0)) / 3, k = r.next();
  const cover = k < 0.07 ? 0 : k < 0.24 ? 0.35 : k < 0.72 ? 1.5 : 3.4;
  level.set(p.sku, { ho: cover ? Math.round(pace * cover + r.int(0, 3)) : 0, store: r.chance(0.72) ? Math.round(pace * cover * 0.4) + r.int(0, 2) : 0, central: r.chance(0.35) ? r.int(1, 8) : 0 });
}

const T = (t: Tot | undefined, k: string) => ({ [`${k}_all`]: t?.all ?? 0, [`${k}_30`]: t?.d30 ?? 0, [`${k}_60`]: t?.d60 ?? 0, [`${k}_90`]: t?.d90 ?? 0, [`${k}_value`]: t?.value ?? 0, [`${k}_orders`]: t?.refs.size ?? 0, [`${k}_first`]: t?.first ?? null, [`${k}_last`]: t?.last ?? null });
export function stockAnswer() {
  const items = products.map((p) => {
    const l = level.get(p.sku)!, o = open.get(p.sku) ?? [0, 0, 0], seen = p.listed > '2026-09-01' ? p.listed : '2026-09-01', inStore = l.store > 0 || store.has(p.sku), inCentral = l.central > 0;
    return {
      sku: p.sku, name: p.name, name_source: 'online', sku_desc: p.name.toUpperCase(), store_name: p.name, hierarchy_code: null, category: p.category, collection: p.collection, brand: p.brand, size: p.size, vendor: p.vendor, vendor_desc: null,
      ho_mrp: p.price, store_mrp: inStore ? p.price : null, mrp: p.price, mrp_source: 'stock', avg_cost: p.cost, base_cost: p.cost, first_seen: seen,
      ho_available: l.ho, ho_in_latest: true, ho_first_in_file: seen, ho_last_in_file: TODAY,
      store_available: l.store, store_in_latest: inStore, store_first_in_file: inStore ? seen : null, store_last_in_file: inStore ? TODAY : null,
      central_available: l.central, central_in_latest: inCentral, central_first_in_file: inCentral ? seen : null, central_last_in_file: inCentral ? TODAY : null,
      committed: o[0], in_transit: o[1], delivered: o[2], ...T(online.get(p.sku), 'online'), ...T(store.get(p.sku), 'store'),
    };
  });
  const loc = (location: string, file_name: string, k: keyof Level) => {
    const v = [...level.values()].map((x) => x[k]), pieces = v.reduce((a, b) => a + b, 0), n = v.filter(Boolean).length;
    return { location, file_name, stock_date: TODAY, skus_in_file: products.length, pieces, skus_with_stock: n, file_path: file_name, left_out: null, loaded_at: `${TODAY}T09:12:00`, db_skus: products.length, db_skus_with_stock: n, db_pieces: pieces };
  };
  return { meta: { sales_as_of: TODAY, online_as_of: TODAY, store_as_of: TODAY, skus_known: products.length }, locations: [loc('Ritvaa HO', 'Ritvaa HO.csv', 'ho'), loc('Store', 'Store.xlsx', 'store'), loc('Central Factory', 'Ritvaa HO.csv', 'central')], items };
}

// ---- the store, day by day (walked back from today) ----
export interface Move { sku: string; before: number; after: number; change: number; missing: number; refill: number }
export interface StoreDay { day: string; moves: Map<string, Move>; before: number; after: number }
export const storeDays: StoreDay[] = [];
const FIRST_DAY = '2026-11-01';
export const openings = new Map<string, Map<string, number>>();
{
  const q = rng(88), cur = new Map([...level].map(([k, v]) => [k, v.store]));
  const perDay = new Map<string, Map<string, number>>();
  for (const b of bills) for (const l of b.lines) { const m = perDay.get(b.day) ?? new Map<string, number>(); perDay.set(b.day, m); m.set(l.p.sku, (m.get(l.p.sku) ?? 0) + (l.ret ? -l.qty : l.qty)); }
  const total = () => [...cur.values()].reduce((a, b) => a + b, 0);
  for (const day of daysOf(FIRST_DAY, TODAY).reverse()) {
    if (day.endsWith('-01')) openings.set(day.slice(0, 7), new Map(cur));
    const moves = new Map<string, Move>(), after = total(), sales = perDay.get(day) ?? new Map<string, number>();
    const refill = q.chance(0.3) ? new Set([...cur].filter(([, v]) => v > 1).sort(() => q.next() - 0.5).slice(0, q.int(9, 24)).map(([k]) => k)) : new Set<string>();
    for (const sku of new Set([...sales.keys(), ...refill])) {
      const s = sales.get(sku) ?? 0, a = cur.get(sku) ?? 0, got = refill.has(sku) ? q.int(1, Math.min(3, a)) : 0, lost = !got && s > 0 && q.chance(0.035) ? 1 : 0;
      const change = got - s - lost, before = a - change;
      if (before < 0) continue;
      moves.set(sku, { sku, before, after: a, change, missing: lost, refill: got }); cur.set(sku, before);
    }
    storeDays.push({ day, moves, before: total(), after });
  }
}
