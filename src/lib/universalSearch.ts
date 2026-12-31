import type { Order } from '@/lib/types';
import { getAllOrders, getProductLines, getSkuImage } from '@/lib/analytics';
import { getAllStoreBills, getAllStoreLines, getStoreBillLines, type StoreBill } from '@/lib/storeData';

// ---------------------------------------------------------------------------
//  One search box for everything: online orders (order ID, AWB, replaced
//  order, phone, customer, email, pincode, city, SKU, product name) and store
//  bills (bill ID, customer, salesperson, SKU, product name).
// ---------------------------------------------------------------------------

export type HitKind = 'online' | 'store';
export interface SearchHit {
  kind: HitKind;
  id: string;
  date: string;          // YYYY-MM-DD
  time: string | null;   // HH:MM when known
  customer: string;
  value: number;
  status: string;        // online status key, or the store bill type
  channel: string;       // Shopify / Amazon … or the store name
  units: number;
  skus: string[];
  matchedOn: string;
  rank: number;
}

const norm = (s: string | null | undefined) => (s ?? '').toString().trim().toLowerCase();
const digits = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '');

let onlineIdx: { o: Order; skus: string[]; names: string; units: number }[] | null = null;
let onlineFor: Order[] | null = null;
function onlineIndex() {
  const all = getAllOrders();
  if (onlineIdx && onlineFor === all) return onlineIdx;
  const byOrder = new Map<string, { skus: string[]; names: string[]; units: number }>();
  for (const l of getProductLines()) {
    const e = byOrder.get(l.orderId) ?? { skus: [], names: [], units: 0 };
    if (l.sku && !e.skus.includes(l.sku)) e.skus.push(l.sku);
    if (l.name) e.names.push(l.name);
    e.units += l.qty;
    byOrder.set(l.orderId, e);
  }
  onlineIdx = all.map((o) => {
    const e = byOrder.get(o.id);
    return { o, skus: e?.skus ?? [], names: (e?.names ?? []).join(' | ').toLowerCase(), units: e?.units || o.details?.quantity || 0 };
  });
  onlineFor = all;
  return onlineIdx;
}

let storeIdx: { b: StoreBill; skus: string[]; names: string }[] | null = null;
let storeFor: StoreBill[] | null = null;
function storeIndex() {
  const all = getAllStoreBills();
  if (storeIdx && storeFor === all) return storeIdx;
  const byBill = new Map<string, { skus: string[]; names: string[] }>();
  for (const l of getAllStoreLines()) {
    const e = byBill.get(l.billId) ?? { skus: [], names: [] };
    if (l.sku && !e.skus.includes(l.sku)) e.skus.push(l.sku);
    if (l.name) e.names.push(l.name);
    byBill.set(l.billId, e);
  }
  storeIdx = all.map((b) => ({ b, skus: byBill.get(b.id)?.skus ?? [], names: (byBill.get(b.id)?.names ?? []).join(' | ').toLowerCase() }));
  storeFor = all;
  return storeIdx;
}

/** Rank of a text match: 0 exact, 1 starts with, 2 contains, -1 none. */
function score(value: string, q: string): number {
  const v = norm(value);
  if (!v) return -1;
  return v === q ? 0 : v.startsWith(q) ? 1 : v.includes(q) ? 2 : -1;
}

export function universalSearch(query: string, limit = 120): { hits: SearchHit[]; total: number; skus: string[] } {
  const q = norm(query).replace(/^#/, '');
  if (q.length < 2) return { hits: [], total: 0, skus: [] };
  const qd = digits(q);
  const phoneLike = qd.length >= 6 && qd.length === q.replace(/[\s+-]/g, '').length;
  const hits: SearchHit[] = [];
  const skuSet = new Set<string>();

  for (const { o, skus, names, units } of onlineIndex()) {
    const d = o.details;
    const tries: [string, string, number][] = [
      ['Order ID', o.id, 0], ['AWB', d?.awb ?? '', 0], ['Replaced order', d?.replacedOrderId ?? '', 1],
      ['Customer', o.customer, 3], ['Email', d?.email ?? '', 3], ['Pincode', d?.pincode ?? '', 5], ['City', o.city, 6],
    ];
    let best: [string, number] | null = null;
    for (const [label, val, base] of tries) {
      const s = score(val, q);
      if (s >= 0 && (!best || base * 3 + s < best[1])) best = [label, base * 3 + s];
    }
    if (phoneLike && d?.phone && digits(d.phone).includes(qd)) best = best && best[1] < 6 ? best : ['Phone', 6];
    const skuHit = skus.find((s) => norm(s).includes(q));
    if (skuHit) { skuSet.add(skuHit); if (!best || best[1] > 12) best = ['SKU', 12 + score(skuHit, q)]; }
    if (!best && q.length >= 3 && names.includes(q)) best = ['Product name', 20];
    if (!best) continue;
    hits.push({
      kind: 'online', id: o.id, date: o.date.slice(0, 10), time: o.time ?? null, customer: o.customer, value: o.value,
      status: o.status, channel: String(o.channel), units, skus, matchedOn: best[0], rank: best[1],
    });
  }

  for (const { b, skus, names } of storeIndex()) {
    const tries: [string, string, number][] = [['Bill ID', b.id, 0], ['Customer', b.customer, 3], ['Email', b.email, 3], ['Salesperson', b.salesperson, 7]];
    let best: [string, number] | null = null;
    for (const [label, val, base] of tries) {
      const s = score(val, q);
      if (s >= 0 && (!best || base * 3 + s < best[1])) best = [label, base * 3 + s];
    }
    if (phoneLike && b.phone && digits(b.phone).includes(qd)) best = best && best[1] < 6 ? best : ['Phone', 6];
    const skuHit = skus.find((s) => norm(s).includes(q));
    if (skuHit) { skuSet.add(skuHit); if (!best || best[1] > 12) best = ['SKU', 12 + score(skuHit, q)]; }
    if (!best && q.length >= 3 && names.includes(q)) best = ['Product name', 20];
    if (!best) continue;
    hits.push({
      kind: 'store', id: b.id, date: b.date, time: b.hour == null ? null : `${String(b.hour).padStart(2, '0')}:00`, customer: b.customer,
      value: b.net, status: b.type, channel: b.store || 'Store', units: b.saleQty || b.returnQty, skus, matchedOn: best[0], rank: best[1],
    });
  }

  hits.sort((a, b) => a.rank - b.rank || (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  // SKUs that match the text (for the product strip): exact first
  const skus = [...skuSet].sort((a, b) => score(a, q) - score(b, q) || a.localeCompare(b)).slice(0, 12);
  return { hits: hits.slice(0, limit), total: hits.length, skus };
}

/** First product photo of an order / bill (null when no SKU has one). */
export function firstImage(skus: string[]): string | null {
  for (const s of skus) {
    const img = getSkuImage(s)?.image;
    if (img) return img;
  }
  return null;
}

export { getStoreBillLines };
