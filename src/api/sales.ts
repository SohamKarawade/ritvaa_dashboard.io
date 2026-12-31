/** Online orders and store bills, May - December 2026. */
import { products, type Product } from './catalog';
import { DAY, TODAY, at, between, daysOf, plus } from './clock';
import { person, type Person } from './people';
import { rng } from './random';

const START = '2026-05-01';
export const SALE = { start: '2026-11-27', end: '2026-11-30' };
export const saleOff = new Map<string, number>();
{ const r = rng(77); for (const p of products) if (r.chance(0.42)) saleOff.set(p.sku, r.pick([0.2, 0.25, 0.3, 0.35, 0.4])); }

/** How busy a day is: growth over the months, weekends, festivals and the sale. */
function demand(day: string): number {
  const n = between(START, day), wd = at(day).getDay();
  let v = 2.75 + (n / 244) * 2.5;
  v *= wd === 0 ? 1.28 : wd === 6 ? 1.18 : wd === 2 ? 0.86 : 1;
  const m = (a: string, b: string, k: number) => { if (day >= a && day <= b) v *= k; };
  m('2026-08-20', '2026-08-27', 1.45); m('2026-09-10', '2026-09-14', 1.3); m('2026-10-11', '2026-10-20', 1.4); m('2026-10-30', '2026-11-08', 2.1); m('2026-11-09', '2026-11-20', 0.8); m(SALE.start, SALE.end, 3); m('2026-12-01', '2026-12-09', 1.45); m('2026-12-10', '2026-12-30', 1.75);
  return v;
}
const HOURS = [2, 1, 0.5, 0.3, 0.3, 0.6, 1.2, 2, 3.2, 4.4, 5.6, 6.4, 6.6, 6.2, 5.6, 5.4, 5.6, 6, 6.8, 8, 9.2, 9.6, 7.4, 4.4];
function pickProduct(r: ReturnType<typeof rng>, day: string, inStore = false): Product {
  const m = between(START, day) / 244;
  return r.weighted(products, (p) => (p.listed > day || (!p.onSite && !inStore) ? 0 : p.pull * Math.pow(p.trend, m * 4 - 2) * (inStore && (p.category === 'Bangles' || p.category === 'Kada') ? 1.8 : 1) * (day >= SALE.start && day <= SALE.end && saleOff.has(p.sku) ? 2.2 : 1)));
}

export interface OLine { p: Product; qty: number; amount: number }
export interface OnlineOrder {
  id: string; day: string; time: string; who: Person; channel: string; cod: boolean; lines: OLine[]; value: number; discount: number; ship: number;
  status: 'Delivered' | 'RTO' | 'Cancelled' | 'In Transit' | 'Confirmed' | 'Pending' | 'Returned'; back: boolean; courier: string; awb: string;
  dispatched: string; delivered: string; rto: string; reason: string; repeat: boolean; replaced: string;
}
const COURIERS = [{ n: 'SwiftShip', w: 30, d: 3.4, rto: 0.075 }, { n: 'BlueWing Express', w: 24, d: 2.6, rto: 0.055 }, { n: 'ParcelPro', w: 20, d: 4.4, rto: 0.12 }, { n: 'NorthStar Logistics', w: 14, d: 5.2, rto: 0.15 }, { n: 'CityDash', w: 8, d: 1.8, rto: 0.04 }, { n: 'In House', w: 4, d: 1.4, rto: 0.02 }];
const WHY = ['Customer ordered by mistake', 'Customer not answering confirmation calls', 'Address incomplete', 'Found a different design', 'Delivery taking too long', 'Wants to order again with prepaid'];

export const orders: OnlineOrder[] = [];
{
  const r = rng(99), known: Person[] = [], trouble: Person[] = [], good: Person[] = [];
  let no = 1001;
  for (const day of daysOf(START, TODAY)) {
    const age = between(day, TODAY);
    for (let k = r.poisson(demand(day)); k > 0; k--) {
      const again = known.length > 30 && r.chance(0.2), risky = age <= 3 && trouble.length > 0 && r.chance(0.3);
      const who = risky ? r.pick(trouble.slice(-60)) : again ? r.pick(good.length && r.chance(0.8) ? good : known) : person(r);
      if (!again && !risky) known.push(who);
      const channel = r.weighted(['Ritvaa_HO', 'Flipkart', 'Amazon', 'Myntra'], (c) => ({ Ritvaa_HO: 88, Flipkart: 5, Amazon: 4, Myntra: 3 })[c] ?? 1);
      const sale = day >= SALE.start && day <= SALE.end, lines: OLine[] = [];
      for (let n = r.weighted([1, 2, 3], (x) => [0, 74, 21, 5][x]); n > 0; n--) {
        const p = pickProduct(r, day);
        if (lines.some((l) => l.p.sku === p.sku)) continue;
        const qty = r.chance(0.03) ? 2 : 1, off = sale ? saleOff.get(p.sku) ?? 0 : 0;
        lines.push({ p, qty, amount: Math.round(p.price * (1 - off)) * qty });
      }
      const gross = lines.reduce((t, l) => t + l.amount, 0), discount = r.chance(0.3) ? Math.round((gross * r.pick([0.05, 0.1])) / 10) * 10 : 0;
      if (discount) { let left = discount; lines.forEach((l, i) => { const d = i === lines.length - 1 ? left : Math.round((discount * l.amount) / gross); l.amount -= d; left -= d; }); }
      const ship = gross < 2000 ? 99 : 0, cod = channel === 'Ritvaa_HO' ? r.chance(0.54) : r.chance(0.35);
      const c = r.weighted(COURIERS, (x) => x.w), wait = r.weighted([0, 1, 2, 3], (x) => [2, 6, 3, 1][x]), road = Math.max(1, Math.round(c.d + (r.next() + r.next() - 1) * 2.6));
      const out = plus(day, wait), done = plus(out, road), hour = r.weighted(HOURS.map((_, h) => h), (h) => HOURS[h]);
      const past = trouble.includes(who);
      const cancel = r.chance(cod ? 0.095 : 0.03), rto = !cancel && r.chance(c.rto * (cod ? 2 : 0.6) * (past ? 2.5 : 1));
      let status: OnlineOrder['status'];
      if (cancel && age > 1) status = 'Cancelled';
      else if (out > TODAY || (out === TODAY && r.chance(0.6)) || (age === 0)) status = r.chance(0.45) ? 'Pending' : 'Confirmed';
      else if (done >= TODAY) status = 'In Transit';
      else status = rto ? (plus(done, road + 2) >= TODAY ? 'In Transit' : 'RTO') : r.chance(0.012) ? 'Returned' : 'Delivered';
      const sent = !['Cancelled', 'Pending', 'Confirmed'].includes(status);
      orders.push({
        id: String(no++), day, time: `${String(age === 0 ? Math.min(hour, 18) : hour).padStart(2, '0')}:${String(r.int(0, age === 0 ? 38 : 59)).padStart(2, '0')}`, who, channel, cod, lines, value: gross - discount + ship, discount, ship, status, back: status === 'In Transit' && rto && done < TODAY,
        courier: status === 'Cancelled' && r.chance(0.7) ? '' : status === 'Pending' ? '' : c.n, awb: sent ? `${r.int(100000, 999999)}${r.int(100000, 999999)}` : '', dispatched: sent ? out : '',
        delivered: status === 'Delivered' || status === 'Returned' ? done : '', rto: status === 'RTO' ? plus(done, road + 2) : '',
        reason: status === 'Cancelled' ? r.pick(WHY) : status === 'RTO' ? r.pick(['Customer refused the parcel', 'Customer not available', 'Address not found']) : '', repeat: again || risky, replaced: '',
      });
      if (status === 'RTO' || status === 'Cancelled') trouble.push(who); else if (status === 'Delivered') good.push(who);
    }
  }
}
export const sold = (o: OnlineOrder) => o.status !== 'Cancelled' && o.status !== 'RTO';

// ---------------------------------------------------------------- store ----
export const STORES = [{ name: 'Pune', city: 'Pune', w: 1 }];
export const SALESPEOPLE = [
  { code: 'EMP101', name: 'Aarti Shelar', store: 'Pune', skill: 1.25 }, { code: 'EMP102', name: 'Rohit Bansode', store: 'Pune', skill: 1 }, { code: 'EMP103', name: 'Mansi Oak', store: 'Pune', skill: 0.8 },
  { code: 'EMP104', name: 'Kunal Wagh', store: 'Pune', skill: 1.1 }, { code: 'EMP105', name: 'Trupti Sonar', store: 'Pune', skill: 0.9 },
];
export const STORE_FROM = '2026-08-24';
export interface BLine { p: Product; qty: number; net: number; ret: boolean }
export interface Bill { id: string; day: string; hour: number; who: Person; store: string; staff: string; lines: BLine[] }
export const bills: Bill[] = [];
{
  const r = rng(4242), known: Bill[] = [];
  let no = 1;
  for (const day of daysOf(STORE_FROM, TODAY)) {
    const wd = at(day).getDay();
    for (const s of STORES) {
      for (let k = r.poisson(s.w * (demand(day) / 4.6) * (wd === 0 || wd === 6 ? 5.2 : 3.4)); k > 0; k--) {
        const old = known.length > 20 && r.chance(0.16) ? r.pick(known.filter((b) => b.store === s.name).slice(-80)) : undefined;
        const who = old?.who ?? person(r, [s.city, '']);
        const lines: BLine[] = [];
        if (old && r.chance(0.35)) { const l = old.lines.find((x) => !x.ret); if (l && between(old.day, day) <= 30) lines.push({ p: l.p, qty: 1, net: Math.round(l.net / l.qty), ret: true }); }
        if (!lines.length || r.chance(0.7)) for (let n = r.weighted([1, 2, 3], (x) => [0, 62, 28, 10][x]); n > 0; n--) { const p = pickProduct(r, day, true); if (!lines.some((l) => l.p.sku === p.sku)) lines.push({ p, qty: 1, net: Math.round(p.price * r.pick([1, 1, 1, 0.95, 0.9])), ret: false }); }
        const staff = r.weighted(SALESPEOPLE.filter((x) => x.store === s.name), (x) => x.skill).name;
        const b: Bill = { id: `ST-${String(no++).padStart(4, '0')}`, day, hour: r.weighted([11, 12, 13, 14, 15, 16, 17, 18, 19, 20], (h) => ({ 11: 3, 12: 5, 13: 5, 14: 3, 15: 4, 16: 6, 17: 8, 18: 10, 19: 9, 20: 5 })[h] ?? 1), who, store: s.name, staff, lines };
        bills.push(b); known.push(b);
      }
    }
  }
}
export const lastDays = (day: string, n: number) => (at(TODAY).getTime() - at(day).getTime()) / DAY < n;
