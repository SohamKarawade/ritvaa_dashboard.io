// ---------------------------------------------------------------------------
//  Order alerts — pending orders that may end in RTO / cancellation.
//
//  Checked for every order not yet dispatched (Placed / Pending / Confirmed):
//
//   RED    — the same CUSTOMER had an RTO or a cancellation before (any time).
//            "Same customer" = at least 2 of: name, phone, PIN code match an
//            earlier RTO / cancelled order (the email counts like the phone).
//   YELLOW — the order's PIN CODE had 2 or more RTO / cancelled orders in the
//            90 days up to this order.
//
//  Not counted against an order: orders it replaced (Replaced Order ID) and
//  cancellations marked as test / duplicate / internal.
//  The main number is the RTO + CANCELLATION % — of the customer's finished
//  earlier orders (red) or of the PIN code's orders in the 90 days (yellow):
//  (RTO + cancelled) ÷ (delivered + RTO + cancelled). A customer with 3
//  delivered and 2 cancelled = 40%. The score (1–100) that sorts the list
//  follows this %, plus a little for RTO and for COD.
//
//  What the team did (called and confirmed, asked for prepaid, cancel, hold)
//  is saved on the server, so a checked order stops ringing the bell for
//  everyone.
// ---------------------------------------------------------------------------

import { useEffect, useState } from 'react';
import type { Order } from './types';
import { getAllOrders } from './analytics';

export type AlertLevel = 'red' | 'yellow';
export type ReviewAction = 'confirmed' | 'prepaid' | 'cancel' | 'hold';

export interface PastProblem {
  order: Order;
  /** What matched for a customer alert: "name", "phone", "PIN", "email" */
  matched: string[];
}

/** Delivered / RTO / cancelled counts and the RTO + cancellation % (of finished orders). */
export interface History {
  delivered: number;
  rto: number;
  cancelled: number;
  /** In transit / not yet dispatched (not finished, so not in the %) */
  open: number;
  /** delivered + RTO + cancelled */
  finished: number;
  /** (RTO + cancelled) ÷ finished, 0–100; null when nothing finished yet */
  rate: number | null;
}

export interface OrderAlert {
  order: Order;
  level: AlertLevel;
  score: number;
  /** THE main number: the customer's RTO + cancellation % (red), or the PIN code's in the last 90 days (yellow) */
  rate: number | null;
  /** Every earlier order of the same customer (any result) */
  customerHistory: History;
  /** Earlier orders of the same customer, newest first (delivered too) */
  customerOrders: PastProblem[];
  /** Orders of the PIN code in the 90 days up to this order */
  pinHistory: History;
  /** Earlier RTO / cancelled orders of the same customer (red) */
  customer: PastProblem[];
  /** RTO / cancelled orders of the same PIN code in the 90 days up to this order */
  pin: Order[];
  /** One-line reason */
  headline: string;
  /** Days since the order was placed */
  waitingDays: number;
  review?: AlertReview;
}

export interface AlertReview {
  order_no: string;
  action: ReviewAction;
  note: string | null;
  level: string | null;
  reviewed_by: string | null;
  reviewed_at: string;
}

export const PIN_WINDOW_DAYS = 90;
/** Rate bands for the colour of the big %: high ≥ 60, medium ≥ 30, else low */
export const RATE_HIGH = 60;
export const RATE_MEDIUM = 30;
export function rateBand(rate: number | null): 'high' | 'medium' | 'low' | 'none' {
  if (rate === null) return 'none';
  return rate >= RATE_HIGH ? 'high' : rate >= RATE_MEDIUM ? 'medium' : 'low';
}
function history(orders: Order[]): History {
  let delivered = 0, rto = 0, cancelled = 0, open = 0;
  for (const o of orders) {
    if (o.status === 'delivered') delivered++;
    else if (o.status === 'rto' || o.status === 'returned') rto++;
    else if (o.status === 'cancelled') cancelled++;
    else open++;
  }
  const finished = delivered + rto + cancelled;
  return { delivered, rto, cancelled, open, finished, rate: finished ? ((rto + cancelled) / finished) * 100 : null };
}
export const PIN_MIN_PROBLEMS = 2;
const OPEN = new Set(['placed', 'pending', 'confirmed']);
const PROBLEM = new Set(['rto', 'cancelled']);
const DAY = 86_400_000;

export const ACTION_LABEL: Record<ReviewAction, string> = {
  confirmed: 'Called – confirmed, ship it',
  prepaid: 'Asked for prepaid',
  cancel: 'Cancel this order',
  hold: 'On hold – call again',
};

// ---- matching keys ----
/** "Shomi  Ray" / "ray shomi." -> "rayshomi" (letters only, words sorted) */
export function nameKey(s: string | undefined): string {
  const words = (s ?? '').toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter((w) => w.length > 0);
  const k = words.sort().join('');
  return k.length >= 3 && k !== 'guest' ? k : '';
}
export function phoneKey(s: string | undefined): string {
  const d = (s ?? '').replace(/\D/g, '');
  const k = d.length >= 10 ? d.slice(-10) : '';
  // placeholders typed when the real number isn't known
  if (!k || /^(\d)\1{9}$/.test(k) || k === '1234567890' || k === '0123456789' || k === '9876543210') return '';
  return k;
}
export function pinKey(s: string | undefined): string {
  const d = (s ?? '').replace(/\D/g, '');
  return /^[1-9]\d{5}$/.test(d) ? d : '';
}
function emailKey(s: string | undefined): string {
  const e = (s ?? '').trim().toLowerCase();
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) ? e : '';
}
const day = (iso: string) => new Date(iso.slice(0, 10) + 'T00:00:00').getTime();

/** Cancellations that say nothing about the customer (test / duplicate / internal). */
function ignoredProblem(o: Order): boolean {
  const t = `${o.details?.reason ?? ''} ${o.details?.remark ?? ''}`.toLowerCase();
  return /\b(test|duplicate|internal)\b/.test(t);
}

/** Marketplace orders (Amazon, Flipkart, Myntra) are handled by the marketplace: never an alert. */
const MARKETPLACE = /(amazon|flipkart|myntra)/i;
export function isMarketplace(o: Order): boolean {
  return MARKETPLACE.test(`${o.channel ?? ''} ${o.details?.orderType ?? ''}`);
}

// ---- the check ----
export function computeAlerts(orders: Order[] = getAllOrders(), reviews: Map<string, AlertReview> = new Map()): OrderAlert[] {
  // Every order except ignored cancellations (test / duplicate / internal)
  const counted = orders.filter((o) => !(PROBLEM.has(o.status) && ignoredProblem(o)));
  // indexes for quick look-ups
  const byPin = new Map<string, Order[]>();
  const byName = new Map<string, Order[]>();
  const byPhone = new Map<string, Order[]>();
  const byEmail = new Map<string, Order[]>();
  const add = (m: Map<string, Order[]>, k: string, o: Order) => { if (k) { const a = m.get(k); if (a) a.push(o); else m.set(k, [o]); } };
  for (const o of counted) {
    add(byPin, pinKey(o.details?.pincode), o);
    add(byName, nameKey(o.customer), o);
    add(byPhone, phoneKey(o.details?.phone), o);
    add(byEmail, emailKey(o.details?.email), o);
  }
  // A phone / email used by 4+ different names is a shared or placeholder one: not a match
  const shared = (m: Map<string, Order[]>) => {
    for (const [k, list] of m) if (new Set(list.map((x) => nameKey(x.customer))).size >= 4) m.delete(k);
  };
  shared(byPhone);
  shared(byEmail);
  const today = new Date(); today.setHours(0, 0, 0, 0);

  const out: OrderAlert[] = [];
  for (const o of orders) {
    if (!OPEN.has(o.status)) continue;
    if (isMarketplace(o)) continue;       // Amazon / Flipkart / Myntra orders: no alert
    const pin = pinKey(o.details?.pincode), name = nameKey(o.customer);
    const phone = byPhone.has(phoneKey(o.details?.phone)) ? phoneKey(o.details?.phone) : '';
    const email = byEmail.has(emailKey(o.details?.email)) ? emailKey(o.details?.email) : '';
    const replaced = (o.details?.replacedOrderId ?? '').trim();
    const skip = (p: Order) => p.id === o.id || (!!replaced && p.id === replaced) || (p.details?.replacedOrderId ?? '').trim() === o.id;

    // Red: same customer (2 of name / phone / PIN; email counts like the phone), any time
    const cand = new Set<Order>([...(byName.get(name) ?? []), ...(byPhone.get(phone) ?? []), ...(byPin.get(pin) ?? []), ...(byEmail.get(email) ?? [])]);
    const sameCustomer: PastProblem[] = [];
    for (const p of cand) {
      if (skip(p)) continue;
      const matched: string[] = [];
      if (name && nameKey(p.customer) === name) matched.push('name');
      if (phone && phoneKey(p.details?.phone) === phone) matched.push('phone');
      if (pin && pinKey(p.details?.pincode) === pin) matched.push('PIN');
      const sameEmail = !!email && emailKey(p.details?.email) === email;
      if (sameEmail) matched.push('email');
      const strong = matched.filter((m) => m !== 'email').length + (sameEmail && !matched.includes('phone') ? 1 : 0);
      if (strong >= 2) sameCustomer.push({ order: p, matched });
    }
    sameCustomer.sort((a, b) => day(b.order.date) - day(a.order.date));
    const customer = sameCustomer.filter((c) => PROBLEM.has(c.order.status));
    const customerHistory = history(sameCustomer.map((c) => c.order));

    // Yellow: PIN code with 2+ RTO / cancellations in the 90 days up to this order
    const t0 = day(o.date);
    const pinOrders = pin ? (byPin.get(pin) ?? []).filter((p) => !skip(p) && t0 - day(p.date) >= 0 && t0 - day(p.date) <= PIN_WINDOW_DAYS * DAY) : [];
    const pinHits = pinOrders.filter((p) => PROBLEM.has(p.status));
    const pinHistory = history(pinOrders);

    const level: AlertLevel | null = customer.length ? 'red' : pinHits.length >= PIN_MIN_PROBLEMS ? 'yellow' : null;
    if (!level) continue;

    // The score follows the RTO + cancellation %: a customer who mostly receives
    // their orders (e.g. 3 delivered, 2 cancelled = 40%) ranks below one who
    // mostly doesn't. RTO counts a bit more than a cancellation; COD adds risk.
    const h = level === 'red' ? customerHistory : pinHistory;
    const rate = h.rate;
    const cod = o.paymentMode === 'COD';
    const score = Math.max(1, Math.min(100, Math.round(level === 'red'
      ? 30 + 0.55 * (rate ?? 100) + (h.rto ? 5 : 0) + (cod ? 10 : 0)
      : 15 + 0.45 * (rate ?? 0) + (h.rto ? 5 : 0) + (cod ? 10 : 0))));
    const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
    const parts = (x: History) => [x.delivered ? `${x.delivered} delivered` : '', x.rto ? plural(x.rto, 'RTO') : '', x.cancelled ? `${x.cancelled} cancelled` : ''].filter(Boolean).join(' · ');
    const headline = level === 'red'
      ? `Same customer's earlier orders: ${parts(customerHistory)}`
      : `PIN ${pin}, last ${PIN_WINDOW_DAYS} days: ${parts(pinHistory)}`;
    out.push({
      order: o, level, score, rate, customerHistory, customerOrders: sameCustomer, pinHistory, customer, pin: pinHits, headline,
      waitingDays: Math.max(0, Math.round((today.getTime() - t0) / DAY)),
      review: reviews.get(o.id),
    });
  }
  // Riskiest first (the score follows the RTO + cancellation %)
  out.sort((a, b) => b.score - a.score || (a.level === b.level ? 0 : a.level === 'red' ? -1 : 1) || day(b.order.date) - day(a.order.date));
  return out;
}

// ---- reviews (saved on the server) ----
let reviewCache: Map<string, AlertReview> = new Map();
let reviewsLoaded = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((f) => f());

export async function loadReviews(): Promise<void> {
  try {
    const res = await fetch('/api/alerts/reviews', { credentials: 'same-origin' });
    if (!res.ok) return;
    const d = await res.json();
    reviewCache = new Map((d.items ?? []).map((r: AlertReview) => [r.order_no, r]));
    reviewsLoaded = true;
    notify();
  } catch { /* the alerts still show, just without who checked them */ }
}

export async function saveReview(orderNo: string, action: ReviewAction | 'clear', level: AlertLevel, note = ''): Promise<string | null> {
  try {
    const res = await fetch('/api/alerts/review', {
      method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ order_no: orderNo, action, level, note }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return d.detail || `Could not save (${res.status})`;
    reviewCache = new Map((d.items ?? []).map((r: AlertReview) => [r.order_no, r]));
    notify();
    return null;
  } catch {
    return 'Could not reach the server';
  }
}

/** Alerts + reviews, kept fresh for the bell, the sidebar and the Alerts page. */
export function useAlerts(dataVersion: number): { alerts: OrderAlert[]; open: OrderAlert[]; red: number; yellow: number; ready: boolean } {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const f = () => setTick((t) => t + 1);
    listeners.add(f);
    if (!reviewsLoaded) loadReviews();
    const id = setInterval(loadReviews, 60_000); // other team members' checks
    return () => { listeners.delete(f); clearInterval(id); };
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const alerts = useAlertsMemo(dataVersion, tick);
  const open = alerts.filter((a) => !a.review || a.review.action === 'hold');
  return {
    alerts, open,
    red: open.filter((a) => a.level === 'red').length,
    yellow: open.filter((a) => a.level === 'yellow').length,
    ready: reviewsLoaded,
  };
}

let memoKey = '';
let memoVal: OrderAlert[] = [];
function useAlertsMemo(dataVersion: number, tick: number): OrderAlert[] {
  const key = `${dataVersion}|${tick}|${getAllOrders().length}`;
  if (key !== memoKey) {
    memoKey = key;
    memoVal = computeAlerts(getAllOrders(), reviewCache);
  }
  return memoVal;
}
