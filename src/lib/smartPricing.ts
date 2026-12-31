// ---------------------------------------------------------------------------
//  Smart Pricing — a price suggestion for every product that needs one.
//
//  Who is shown (a product can be in more than one group):
//   • Mostly abandoned — in the period, more pieces left in abandoned carts
//                        than sold online (and at least 2 cart pieces); this
//                        includes products that sell a bit (e.g. 10 in
//                        carts, 3 sold);
//   • Dead stock       — in stock now, no sale in the last 90 days (stopped
//                        selling or never sold) — as on Slow & Dead Stock;
//   • Low selling      — in stock and selling, but slowly: the stock lasts
//                        more than 180 days at the last-90-days speed
//                        ("worst selling"), or 5+ pieces lasting more than
//                        90 days ("overstocked").
//
//  What is suggested:
//   • Price drop  — products that do NOT sell (dead stock, or never bought):
//                   a new, permanent price, 10% to 35% lower;
//   • Discount    — products that DO sell a bit: keep the price, give an
//                   offer of 5% to 15% (rounded to 5%).
//  The size comes from points ("factors"), each shown with the suggestion:
//   price vs what the category sells at (middle price, and the top price
//   90% of its pieces sell under), how long since the last sale, pieces and
//   money in stock, carts without a purchase, conversion vs the category,
//   days of stock left.
//  Profit floor: no suggested price (new price, or the price after a
//  discount) goes under the BASE PRICE + ₹1,000 (Base Price folder; a SKU
//  without one uses the average base price of its category + collection,
//  else of its category). A cut the floor would break is made smaller; when
//  there is no room at all the card says "Keep price".
//
//  Numbers (all from lib/demand.ts, for the dashboard's period and filters):
//   • price now     = latest price seen in a website cart (what customers see),
//                     else the stock file MRP, else the last price it sold at;
//   • selling price = middle (median) price of the pieces of that category
//                     sold online + in store; online pieces at their price
//                     now, store pieces at the store bill price;
//   • conversion    = pieces sold online ÷ (sold online + left in carts).
//   • possible extra sales (discounts on cart products converting under
//     their category) = (sold online + in carts) × category conversion −
//     sold online, at the offer price. An estimate, not a promise.
// ---------------------------------------------------------------------------

import type { DemandEvent } from './demand';
import { productLook } from './demand';
import { PRICE_BANDS, bandIndex } from './priceBands';
import type { StockItem } from './stock';

/** Why a product is on the page */
export type PriceGroup = 'carts' | 'dead' | 'slow';
export const GROUPS: PriceGroup[] = ['carts', 'dead', 'slow'];
export const GROUP_LABEL: Record<PriceGroup, string> = { carts: 'Mostly abandoned', dead: 'Dead stock', slow: 'Low selling' };
export const GROUP_COLOR: Record<PriceGroup, [string, string]> = {
  carts: ['#f59e0b', '#f43f5e'], dead: ['#64748b', '#475569'], slow: ['#8b5cf6', '#6366f1'],
};
export const SLOW_DAYS = 180;
export const OVERSTOCK_PCS = 5;
export const OVERSTOCK_DAYS = 90;

/** Dead stock / low selling (worst selling or overstocked) */
export function stockGroup(i: StockItem): 'dead' | 'slow' | null {
  if (!(i.available > 0)) return null;
  if (i.sold90 <= 0) return 'dead';
  if ((i.daysLeft ?? 0) > SLOW_DAYS) return 'slow';
  if (i.available >= OVERSTOCK_PCS && (i.daysLeft ?? 0) > OVERSTOCK_DAYS) return 'slow';
  return null;
}

/** The title on each product */
export type PriceStatus = 'never' | 'stopped' | 'notbought' | 'worst' | 'overstock' | 'lowconv';
export const STATUSES: PriceStatus[] = ['never', 'stopped', 'notbought', 'worst', 'overstock', 'lowconv'];
export const STATUS_LABEL: Record<PriceStatus, string> = {
  never: 'Never sold', stopped: 'Stopped selling', notbought: 'In carts, never bought', worst: 'Worst selling', overstock: 'Overstocked', lowconv: 'Low conversion',
};
export const STATUS_COLOR: Record<PriceStatus, [string, string]> = {
  never: ['#475569', '#64748b'], stopped: ['#78716c', '#a8a29e'], notbought: ['#e11d48', '#f43f5e'],
  worst: ['#7c3aed', '#a855f7'], overstock: ['#2563eb', '#06b6d4'], lowconv: ['#f59e0b', '#f97316'],
};

export type PriceAction = 'drop' | 'discount';
export const ACTIONS: PriceAction[] = ['drop', 'discount'];
export const ACTION_LABEL: Record<PriceAction, string> = { drop: 'Price drop', discount: 'Discount' };
export const ACTION_COLOR: Record<PriceAction, [string, string]> = { drop: ['#f43f5e', '#f97316'], discount: ['#10b981', '#22d3ee'] };
export const DROP_MIN = 10, DROP_MAX = 35, DISC_MIN = 5, DISC_MAX = 15;
/** Every suggested price stays at least this much above the base price */
export const BASE_MARGIN = 1000;

/** Base price of a product: from the Base Price file, or an average */
export interface BaseInfo { base: number; from: 'file' | 'avg'; note: string }
export type BaseLookup = (sku: string, category: string, collection: string) => BaseInfo | null;

export interface Factor { label: string; pts: number }

export interface PriceRow {
  key: string; sku: string; name: string; category: string; collection: string; brand: string; vendor: string;
  image: string | null; url: string | null;
  price: number; priceFrom: string;
  online: number; store: number; sold: number; salesValue: number;
  carts: number; cartUnits: number; cartValue: number; lastCart: string; lastSale: string;
  conv: number | null;
  catSell: number | null; catHigh: number | null; catConv: number | null;
  status: PriceStatus; action: PriceAction;
  /** Drop: the new price · Discount: the price after the offer */
  suggested: number; change: number; pct: number;
  factors: Factor[]; floorNote: string;
  /** Base price (file or average) and the floor = base + ₹1,000 */
  base: number | null; baseFrom: 'file' | 'avg' | ''; baseNote: string; floor: number | null;
  /** No cut possible: the price is within ₹1,000 of the base (or under it) */
  held: boolean; underFloor: boolean;
  extraUnits: number; extraValue: number; confidence: 'High' | 'Medium' | 'Low';
  reason: string;
  groups: PriceGroup[];
  /** From the stock file (null when the SKU is not in it) */
  available: number | null; stockValue: number; sold90: number | null; daysLeft: number | null; stockLastSale: string | null; everSold: boolean;
  /** Money at stake: stock value + cart value at price now */
  atStake: number;
}

export interface CategoryPrice {
  category: string; sellPrice: number | null; avgPaid: number | null; cartPrice: number | null;
  /** 90% of the category's pieces sold at or under this price */
  sellHigh: number | null;
  soldUnits: number; onlineUnits: number; storeUnits: number; cartUnits: number; carts: number;
  conv: number | null; products: number;
}

export interface BandRow { key: string; label: string; online: number; store: number; cartUnits: number; conv: number | null; products: number }

export interface PricingResult { rows: PriceRow[]; cats: CategoryPrice[]; overallConv: number | null }

const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
const pct = (v: number) => `${Math.round(v * 100)}%`;
export const plural = (c: string) => (/s$/i.test(c) ? c : `${c}s`);
const one = (c: string) => c.replace(/s$/i, '');
const up = (s: string) => (s || '').trim().toUpperCase();
/** One name per vendor: the stock files write "01 · CENTRAL …", the order sheets "CENTRAL …" */
export function vendorLabel(v: string | null | undefined): string {
  const t = (v || '').replace(/\s+/g, ' ').trim();   // "SHREE  SAYANI" = "SHREE SAYANI"
  const name = t.includes(' · ') ? t.slice(t.indexOf(' · ') + 3).trim() : t;
  return !name || /^not specified$/i.test(name) ? 'Not specified' : name;
}
const dayMs = 86_400_000;
const daysBetween = (a: string, b: string) => Math.round((new Date(`${b}T00:00:00`).getTime() - new Date(`${a}T00:00:00`).getTime()) / dayMs);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Weighted quantile: the value the piece at that share sits at (0.5 = median). */
function wQuantile(pairs: [number, number][], q: number): number | null {
  const p = pairs.filter(([v, w]) => v > 0 && w > 0).sort((a, b) => a[0] - b[0]);
  const tot = p.reduce((a, [, w]) => a + w, 0);
  if (!tot) return null;
  let acc = 0;
  for (const [v, w] of p) { acc += w; if (acc >= tot * q) return v; }
  return p[p.length - 1][0];
}

/**
 * Price now of each product: latest cart price (website) → stock MRP → latest
 * sale price. `history` = demand lines of all dates (not just the period).
 */
export function currentPrices(history: DemandEvent[], mrpOf: (sku: string) => number | undefined): Map<string, { price: number; from: string }> {
  const lastCart = new Map<string, DemandEvent>();
  const lastSale = new Map<string, DemandEvent>();
  for (const e of history) {
    const m = e.kind === 'cart' ? lastCart : lastSale;
    const p = m.get(e.key);
    if (!p || e.date >= p.date) m.set(e.key, e);
  }
  const out = new Map<string, { price: number; from: string }>();
  const keys = new Set([...lastCart.keys(), ...lastSale.keys()]);
  for (const k of keys) {
    const c = lastCart.get(k);
    const sku = k.startsWith('name:') ? '' : k;
    const mrp = sku ? mrpOf(sku) : undefined;
    if (c && c.unit > 0) out.set(k, { price: c.unit, from: `website price in a cart on ${c.date}` });
    else if (mrp && mrp > 0) out.set(k, { price: mrp, from: 'stock file MRP' });
    else { const s = lastSale.get(k); if (s) out.set(k, { price: s.unit, from: `last sold ${s.kind === 'store' ? 'in store' : 'online'} on ${s.date}` }); }
  }
  return out;
}

/**
 * `stock` = stock items of the same filters (all stock), `asOf` = the date the
 * stock sales are counted to. Only products in a group are returned in rows;
 * the category numbers still use every sale and cart of the period.
 */
export function smartPricing(events: DemandEvent[], prices: Map<string, { price: number; from: string }>, stock: StockItem[] = [], asOf = '', baseOf: BaseLookup = () => null): PricingResult {
  const stockBy = new Map<string, StockItem>();
  for (const i of stock) if (i.sku) stockBy.set(up(i.sku), i);
  // vendor from the stock file when a sale / cart line has none
  const stockVendor = new Map<string, string>();
  for (const i of stock) if (i.sku) stockVendor.set(up(i.sku), i.vendor);
  const si0 = (sku: string) => (sku ? stockVendor.get(sku) ?? '' : '');

  // ---- per product ----
  interface Acc { e: DemandEvent; online: number; store: number; salesValue: number; cartUnits: number; cartIds: Set<string>; lastCart: string; lastSale: string; image: string }
  const by = new Map<string, Acc>();
  for (const e of events) {
    let a = by.get(e.key);
    if (!a) { a = { e, online: 0, store: 0, salesValue: 0, cartUnits: 0, cartIds: new Set(), lastCart: '', lastSale: '', image: '' }; by.set(e.key, a); }
    if (e.kind === 'cart') {
      a.cartUnits += e.qty; a.cartIds.add(e.ref);
      if (e.date > a.lastCart) a.lastCart = e.date;
      if (!a.image && e.image) a.image = e.image;
    } else {
      if (e.kind === 'online') a.online += e.qty; else a.store += e.qty;
      a.salesValue += e.value;
      if (e.date > a.lastSale) a.lastSale = e.date;
    }
    // Prefer the online / cart naming over store naming
    if (a.e.kind === 'store' && e.kind !== 'store') a.e = e;
  }
  const priceOf = (k: string, fallback: number) => prices.get(k)?.price ?? fallback;

  // ---- per category ----
  const catAcc = new Map<string, { sell: [number, number][]; cart: [number, number][]; paid: number; soldUnits: number; online: number; store: number; cartUnits: number; carts: Set<string>; products: Set<string> }>();
  let allOnline = 0, allCart = 0;
  for (const e of events) {
    let c = catAcc.get(e.category);
    if (!c) { c = { sell: [], cart: [], paid: 0, soldUnits: 0, online: 0, store: 0, cartUnits: 0, carts: new Set(), products: new Set() }; catAcc.set(e.category, c); }
    c.products.add(e.key);
    if (e.kind === 'cart') { c.cart.push([priceOf(e.key, e.unit), e.qty]); c.cartUnits += e.qty; c.carts.add(e.ref); allCart += e.qty; }
    else {
      c.sell.push([e.kind === 'online' ? priceOf(e.key, e.unit) : e.unit, e.qty]);
      c.paid += e.value; c.soldUnits += e.qty;
      if (e.kind === 'online') { c.online += e.qty; allOnline += e.qty; } else c.store += e.qty;
    }
  }
  const overallConv = allOnline + allCart ? allOnline / (allOnline + allCart) : null;
  const cats = new Map<string, CategoryPrice>();
  for (const [name, c] of catAcc) {
    cats.set(name, {
      category: name, sellPrice: wQuantile(c.sell, 0.5), sellHigh: wQuantile(c.sell, 0.9), avgPaid: c.soldUnits ? c.paid / c.soldUnits : null, cartPrice: wQuantile(c.cart, 0.5),
      soldUnits: c.soldUnits, onlineUnits: c.online, storeUnits: c.store, cartUnits: c.cartUnits, carts: c.carts.size,
      conv: c.online + c.cartUnits ? c.online / (c.online + c.cartUnits) : null, products: c.products.size,
    });
  }
  const catOf = (name: string): CategoryPrice => {
    let c = cats.get(name);
    if (!c) {
      c = { category: name, sellPrice: null, sellHigh: null, avgPaid: null, cartPrice: null, soldUnits: 0, onlineUnits: 0, storeUnits: 0, cartUnits: 0, carts: 0, conv: null, products: 0 };
      cats.set(name, c);
    }
    return c;
  };

  const rows: PriceRow[] = [];
  const blank = (key: string, sku: string, cat: CategoryPrice) => ({
    key, sku, category: cat.category, catSell: cat.sellPrice, catHigh: cat.sellHigh, catConv: cat.conv,
    status: 'never' as PriceStatus, action: 'drop' as PriceAction, suggested: 0, change: 0, pct: 0, factors: [] as Factor[], floorNote: '',
    base: null, baseFrom: '' as const, baseNote: '', floor: null, held: false, underFloor: false,
    extraUnits: 0, extraValue: 0, confidence: 'Low' as const, reason: '',
    groups: [] as PriceGroup[], available: null, stockValue: 0, sold90: null, daysLeft: null, stockLastSale: null, everSold: false, atStake: 0,
  });

  // ---- products with sales or carts in the period ----
  for (const [key, a] of by) {
    const e = a.e;
    const look = productLook(e.sku, a.image);
    const p = prices.get(key);
    const price = p?.price ?? e.unit;
    const cat = catOf(e.category);
    const sold = a.online + a.store;
    const row: PriceRow = {
      ...blank(key, e.sku, cat),
      name: look.title || e.name, collection: e.collection, brand: e.brand, vendor: vendorLabel(e.vendor || si0(e.sku)),
      image: look.image, url: look.url, price, priceFrom: p?.from ?? 'price on its lines',
      online: a.online, store: a.store, sold, salesValue: a.salesValue,
      carts: a.cartIds.size, cartUnits: a.cartUnits, cartValue: a.cartUnits * price, lastCart: a.lastCart, lastSale: a.lastSale,
      conv: a.online + a.cartUnits ? a.online / (a.online + a.cartUnits) : null,
    };
    const si = e.sku ? stockBy.get(e.sku) : undefined;
    if (si) stockBy.delete(e.sku);
    if (a.cartUnits >= 2 && a.cartUnits > a.online) row.groups.push('carts');
    addStock(row, si);
    if (!row.groups.length || !(price > 0)) continue;
    setBase(row, baseOf, si);
    suggest(row, cat, overallConv, asOf);
    rows.push(row);
  }

  // ---- dead / low-selling stock with no sale or cart in the period ----
  for (const [sku, si] of stockBy) {
    if (!stockGroup(si)) continue;
    const look = productLook(sku);
    const p = prices.get(sku);
    const price = p?.price ?? si.mrp;
    if (!(price > 0)) continue; // no price known: nothing to suggest from
    const cat = catOf(si.category);
    const row: PriceRow = {
      ...blank(sku, sku, cat),
      name: look.title || si.name || sku, collection: si.collection, brand: si.brand, vendor: vendorLabel(si.vendor),
      image: look.image, url: look.url, price, priceFrom: p?.from ?? 'stock file MRP',
      online: 0, store: 0, sold: 0, salesValue: 0, carts: 0, cartUnits: 0, cartValue: 0, lastCart: '', lastSale: '', conv: null,
    };
    addStock(row, si);
    setBase(row, baseOf, si);
    suggest(row, cat, overallConv, asOf);
    rows.push(row);
  }

  rows.sort((x, y) => y.atStake - x.atStake || y.pct - x.pct || y.cartUnits - x.cartUnits);
  return { rows, cats: [...cats.values()].filter((c) => c.products > 0).sort((a, b) => b.soldUnits + b.cartUnits - (a.soldUnits + a.cartUnits)), overallConv };
}

/** Base price and floor; the stock file's category + collection are used for the average when known */
function setBase(row: PriceRow, baseOf: BaseLookup, si: StockItem | undefined) {
  const b = baseOf(row.sku, si?.category ?? row.category, si?.collection ?? row.collection);
  if (!b || !(b.base > 0)) return;
  row.base = b.base; row.baseFrom = b.from; row.baseNote = b.note; row.floor = b.base + BASE_MARGIN;
}

function addStock(row: PriceRow, si: StockItem | undefined) {
  if (!si) return;
  row.available = si.available; row.sold90 = si.sold90; row.daysLeft = si.daysLeft; row.stockLastSale = si.lastSale; row.everSold = si.soldAll > 0;
  row.stockValue = si.available > 0 ? si.available * row.price : 0;
  const g = stockGroup(si);
  if (g) row.groups.push(g);
}

// ---------------------------------------------------------------------------
//  The suggestion: status → price drop or discount → size from the factors
// ---------------------------------------------------------------------------
function suggest(row: PriceRow, cat: CategoryPrice, overallConv: number | null, asOf: string) {
  const C = plural(row.category);
  const dead = row.groups.includes('dead');
  // Sells = sold in the period, or (stock) sold in the last 90 days — unless the stock says dead now
  const sells = !dead && (row.sold > 0 || (row.sold90 ?? 0) > 0);
  row.atStake = row.stockValue + row.cartValue;

  // ---- title ----
  if (dead) row.status = row.everSold ? 'stopped' : 'never';
  else if (!sells) row.status = 'notbought';
  else if (row.groups.includes('slow')) row.status = (row.daysLeft ?? 0) > SLOW_DAYS ? 'worst' : 'overstock';
  else row.status = 'lowconv';

  const f: Factor[] = [];
  const add = (label: string, pts: number) => { if (pts) f.push({ label, pts }); };

  // ---- price vs the category (both kinds) ----
  const sell = cat.sellPrice, high = cat.sellHigh;
  let pricePts = 0, priceLabel = '';
  if (cat.soldUnits >= 5 && sell) {
    if (high && cat.soldUnits >= 10 && row.price > high * 1.05) {
      pricePts = 4 + Math.min(12, Math.round((row.price / high - 1) * 40));
      priceLabel = `${pct(row.price / high - 1)} above the top price ${C} sell at (90% sold at ${inr(high)} or less)`;
    } else if (row.price > sell * 1.15) {
      pricePts = Math.min(5, Math.round((row.price / sell - 1) * 15));
      priceLabel = `${pct(row.price / sell - 1)} above the ${inr(sell)} most ${C} sell at`;
    } else if (row.price < sell * 0.9) {
      pricePts = -2;
      priceLabel = `already under the ${inr(sell)} most ${C} sell at`;
    }
  }

  if (!sells) {
    // ================= PRICE DROP — it doesn't sell =================
    row.action = 'drop';
    if (row.status === 'never') add('Never sold', 10);
    else if (row.status === 'stopped') {
      const since = row.stockLastSale && asOf ? daysBetween(row.stockLastSale, asOf) : null;
      add(since !== null ? `No sale for ${since} days` : 'No sale in 90 days', 8 + (since !== null && since > 180 ? 4 : since !== null && since > 120 ? 2 : 0));
    } else add('Never bought in this period', 8);
    const pcs = row.available ?? 0;
    if (pcs >= 10) add(`${pcs} pc in stock`, 6); else if (pcs >= 5) add(`${pcs} pc in stock`, 4); else if (pcs >= 3) add(`${pcs} pc in stock`, 2);
    if (row.stockValue >= 100000) add(`${inr(row.stockValue)} locked in stock`, 2);
    if (row.cartUnits >= 2) add(`Left in ${row.cartUnits} carts, never bought — price is the likely block`, 4);
    else if (row.cartUnits === 1) add('Left in 1 cart, not bought', 1);
    if (priceLabel) add(priceLabel[0].toUpperCase() + priceLabel.slice(1), pricePts);
    const p = clamp(sum(f), DROP_MIN, DROP_MAX);
    // a round price, never less of a drop than the points say: ₹50 steps from ₹5,000, ₹10 from ₹1,000
    const step = row.price >= 5000 ? 50 : row.price >= 1000 ? 10 : 1;
    let target = Math.floor((row.price * (1 - p / 100)) / step) * step;
    // profit floor: never under base + ₹1,000
    const floor = row.floor;
    if (floor !== null && target < floor) {
      target = Math.ceil(floor / step) * step;
      row.floorNote = `limited to base ${inr(row.base!)} + ${inr(BASE_MARGIN)}`;
      if (row.price - target < Math.max(100, row.price * 0.02)) {
        target = row.price; // no real room to drop (under ₹100 / 2% left)
        row.held = true;
      }
    }
    row.suggested = target; row.change = target - row.price; row.pct = (row.price - target) / row.price;
  } else {
    // ================= DISCOUNT — it sells, just not enough =================
    row.action = 'discount';
    add(row.status === 'lowconv' ? 'Sells, but most buyers leave it in the cart' : 'Sells, but slowly', 5);
    if (row.groups.includes('carts')) {
      const cc = cat.conv ?? overallConv;
      if (cc && row.conv !== null) {
        const gap = 1 - row.conv / cc;
        if (gap > 0) add(`Converts ${pct(row.conv)} vs ${pct(cc)} for ${cat.conv !== null ? C : 'all products'}`, Math.min(6, Math.round(gap * 6)));
      }
      if (row.cartUnits >= 10) add(`${row.cartUnits} pc left in carts`, 2);
    }
    const dl = row.daysLeft ?? 0;
    if (dl > 365) add(`About ${Math.round(dl)} days of stock at this speed`, 5);
    else if (dl > SLOW_DAYS) add(`About ${Math.round(dl)} days of stock at this speed`, 3);
    else if (row.groups.includes('slow')) add(`${row.available} pc, about ${Math.round(dl)} days of stock`, 2);
    if ((row.available ?? 0) >= 10) add(`${row.available} pc in stock`, 2);
    if (priceLabel) add(priceLabel[0].toUpperCase() + priceLabel.slice(1), pricePts > 0 ? Math.min(5, Math.round(pricePts / 2)) : pricePts);
    let p = clamp(Math.round(sum(f) / 5) * 5, DISC_MIN, DISC_MAX);
    let offer = Math.round(row.price * (1 - p / 100));
    // profit floor: the price after the discount stays at base + ₹1,000 or more
    const floor = row.floor;
    if (floor !== null && offer < floor) {
      const room = Math.floor(((row.price - floor) / row.price) * 100); // most whole % that keeps the floor
      p = room >= DISC_MIN ? Math.floor(room / 5) * 5 : room;
      if (p >= 1) {
        offer = Math.max(Math.round(row.price * (1 - p / 100)), Math.ceil(floor));
        row.floorNote = `limited to base ${inr(row.base!)} + ${inr(BASE_MARGIN)}`;
      } else {
        p = 0; offer = row.price; row.held = true;
      }
    }
    row.suggested = offer;
    row.change = row.suggested - row.price; row.pct = p / 100;
    // possible extra sales: cart products converting under their category
    const cc = cat.conv;
    if (row.groups.includes('carts') && cc && row.conv !== null && row.conv < cc) {
      row.extraUnits = Math.max(0, Math.round((row.online + row.cartUnits) * cc - row.online));
      row.extraValue = row.extraUnits * row.suggested;
    }
  }

  if (cat.soldUnits < 5) f.push({ label: `Only ${cat.soldUnits} ${C} sold in this period — no category price to compare with`, pts: 0 });
  if (row.floor !== null && row.price < row.floor) {
    row.underFloor = true;
    row.held = true; row.suggested = row.price; row.change = 0; row.pct = 0;
    row.floorNote = row.price < row.base!
      ? `the price now is ${inr(row.base! - row.price)} UNDER the base price ${inr(row.base!)} — check this price`
      : `the price now is only ${inr(row.price - row.base!)} over the base price ${inr(row.base!)} (under base + ${inr(BASE_MARGIN)}) — check this price`;
  } else if (row.held) {
    row.floorNote = `no room — the price is within ${inr(BASE_MARGIN)} of the base price ${inr(row.base!)}`;
  }
  if (row.base === null) f.push({ label: 'No base price for this SKU or its category — no profit floor applied', pts: 0 });
  row.factors = f;
  const strong = f.filter((x) => x.pts >= 3).length;
  row.confidence = strong >= 3 ? 'High' : strong >= 2 ? 'Medium' : 'Low';
  const what = row.held
    ? `Keep the price: ${row.floorNote}.`
    : row.action === 'drop'
    ? `Drop the price ${inr(row.price - row.suggested)} to ${inr(row.suggested)} (${pct(row.pct)} less)${row.floorNote ? ` — ${row.floorNote}` : ''}.`
    : `Give ${pct(row.pct)} off (${inr(row.price - row.suggested)}) → ${inr(row.suggested)}, keep the price${row.floorNote ? ` — ${row.floorNote}` : ''}.`;
  const baseTxt = row.base !== null ? ` Base ${inr(row.base)}${row.baseFrom === 'avg' ? ` (${row.baseNote})` : ''}; ${row.held ? 'price now' : 'suggested price'} is ${inr((row.held ? row.price : row.suggested) - row.base)} over base.` : '';
  row.reason = `${STATUS_LABEL[row.status]}. ${what}${baseTxt} Why: ${f.map((x) => (x.pts ? `${x.label} (${x.pts > 0 ? '+' : ''}${x.pts})` : x.label)).join(' · ')}.`;
}

const sum = (f: Factor[]) => f.reduce((a, x) => a + x.pts, 0);

/** Conversion per price band (price now), for one category or all. */
export function bandConversion(events: DemandEvent[], prices: Map<string, { price: number; from: string }>, category?: string): BandRow[] {
  const rows = PRICE_BANDS.slice(1).map((b) => ({ key: b.key, label: b.label, online: 0, store: 0, cartUnits: 0, conv: null as number | null, products: new Set<string>() }));
  for (const e of events) {
    if (category && e.category !== category) continue;
    const price = prices.get(e.key)?.price ?? e.unit;
    const i = bandIndex(price) - 1;
    if (i < 0) continue;
    const r = rows[i];
    r.products.add(e.key);
    if (e.kind === 'cart') r.cartUnits += e.qty; else if (e.kind === 'online') r.online += e.qty; else r.store += e.qty;
  }
  return rows
    .map((r) => ({ ...r, conv: r.online + r.cartUnits ? r.online / (r.online + r.cartUnits) : null, products: r.products.size }))
    .filter((r) => r.online + r.store + r.cartUnits > 0);
}
