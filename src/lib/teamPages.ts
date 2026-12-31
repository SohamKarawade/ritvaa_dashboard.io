/**
 * Numbers for the four team pages (Ecommerce, CRM, Inventory, Marketplace),
 * worked out from the MailDesk mails plus our online orders.
 *
 * Queues follow MailDesk's own rule: a team's queue holds the orders the
 * previous team has SENT a mail for (last 45 days), and an order leaves the
 * queue only once this team has SENT its own mail. A draft sitting in Gmail
 * keeps the order in the queue, marked "draft waiting".
 */
import type { Filters, Order } from '@/lib/types';
import { getAllOrders, getFilteredOrders, getOrderById, periodRange } from '@/lib/analytics';
import { coreNumber, crmOutcome, dayKey, normNo, titleCase, type Mail, type MailKind, type MarketOrder } from '@/lib/mailDesk';

export type TeamKey = 'ecommerce' | 'crm' | 'inventory' | 'marketplace';
export type Grain = 'day' | 'week' | 'month';

const DAY = 86_400_000;
export const QUEUE_DAYS = 45;

/** A chart slice; `orders` = the online order numbers behind it (click = list, double-click = products). */
export interface Pair { label: string; value: number; orders?: string[] }
export interface PersonRow { employee: string; period: number; sent: number; drafts: number; perDay: number; today: number; last: Date | null }
export interface Trend { labels: string[]; keys: string[]; values: number[]; avg: number[]; window: number; extended: boolean; perDay: number; orders: string[][] }
export interface QueueRow {
  key: string; orderNo: string | null; ref: string; customer: string | null;
  since: Date; ageDays: number; by: string; payment: string | null; value: number | null;
  ourStatus: string | null; draft: Mail | null; previous: Mail;
  /** The order already moved on in the online data (shipped, delivered, RTO, cancelled) — only the mail is missing. */
  movedOn: boolean;
  /** Where it came from: a CRM confirmation, a marketplace order (skips CRM) … */
  via: MailKind;
  platform: string | null;
}
const MOVED = new Set(['in_transit', 'delivered', 'rto', 'returned', 'cancelled']);
/** Our order status in words (RTO in capitals). */
export const statusWord = (s: string | null | undefined) => (!s ? 'not in online data' : s === 'rto' ? 'RTO' : s === 'in_transit' ? 'In transit' : s.charAt(0).toUpperCase() + s.slice(1));

// ---------------------------------------------------------------------------
//  small helpers
// ---------------------------------------------------------------------------

const inc = (m: Map<string, number>, k: string, by = 1) => m.set(k, (m.get(k) ?? 0) + by);
export const pairs = (m: Map<string, number>): Pair[] => [...m.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
/** Counts per label that also remember the order numbers behind each label. */
type Tally = Map<string, { n: number; orders: Set<string> }>;
const tally = (t: Tally, k: string, orderNo: string | null | undefined, by = 1) => {
  const e = t.get(k) ?? { n: 0, orders: new Set<string>() };
  e.n += by;
  if (orderNo) e.orders.add(orderNo);
  t.set(k, e);
};
const tpairs = (t: Tally): Pair[] => [...t.entries()].map(([label, e]) => ({ label, value: e.n, orders: [...e.orders] })).sort((a, b) => b.value - a.value);
const avgOf = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
export const median = (xs: number[]) => {
  if (!xs.length) return null;
  const a = [...xs].sort((p, q) => p - q);
  const h = Math.floor(a.length / 2);
  return a.length % 2 ? a[h] : (a[h - 1] + a[h]) / 2;
};
const dayStartMs = (ymd: string) => new Date(ymd.slice(0, 10) + 'T00:00:00').getTime();
/** Whole days from day a to day b (null if missing / negative / silly). */
export function daysFrom(a: string | null | undefined, b: string | null | undefined): number | null {
  if (!a || !b) return null;
  const d = Math.round((dayStartMs(b) - dayStartMs(a)) / DAY);
  return Number.isFinite(d) && d >= 0 && d <= 120 ? d : null;
}
export const todayKey = () => dayKey(new Date());
/** One key per real order - the loader gives every team's mail of an order the same group
 *  (Shopify number first: "#1234" and "1234" are one order). */
export const orderKeyOf = (m: Mail) => m.orderGroup ?? (m.orderNo ? normNo(m.orderNo) : null) ?? coreNumber(m.shopify) ?? coreNumber(m.orderRef) ?? normNo(m.orderRef);
const fresh = (m: Mail, now: number) => now - m.at.getTime() <= QUEUE_DAYS * DAY;
const orderDay = (o: Order | undefined) => (o ? dayKey(new Date(o.date)) : null);

export function bucketOf(day: string, grain: Grain): string {
  if (grain === 'day') return day;
  if (grain === 'month') return day.slice(0, 7);
  const d = new Date(day + 'T00:00:00');
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // Monday
  return dayKey(d);
}
export function bucketLabel(key: string, grain: Grain): string {
  if (grain === 'month') return new Date(key + '-01T00:00:00').toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
  const t = new Date(key + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  return grain === 'week' ? `Wk ${t}` : t;
}

/** Group every mail by order (oldest first inside each order). */
export function byOrder(mails: Mail[]): Map<string, Mail[]> {
  const m = new Map<string, Mail[]>();
  for (const x of mails) {
    const k = orderKeyOf(x);
    if (!k) continue;
    const l = m.get(k) ?? [];
    l.push(x);
    m.set(k, l);
  }
  for (const l of m.values()) l.sort((a, b) => a.at.getTime() - b.at.getTime());
  return m;
}
const lastOf = (list: Mail[], kind: MailKind, pred: (m: Mail) => boolean = () => true) => {
  for (let i = list.length - 1; i >= 0; i--) if (list[i].kind === kind && pred(list[i])) return list[i];
  return undefined;
};
const firstOf = (list: Mail[], kind: MailKind, pred: (m: Mail) => boolean = () => true) => list.find((m) => m.kind === kind && pred(m));
export const isSent = (m: Mail) => m.status === 'sent';

// ---------------------------------------------------------------------------
//  pieces every team page has
// ---------------------------------------------------------------------------

export interface Common {
  /** Mails of this team (done = sent or drafted) in the selected period. */
  period: Mail[];
  today: { done: number; sent: number; drafts: number; problems: number };
  periodCounts: { done: number; sent: number; drafts: number; problems: number; activeDays: number };
  trend: Trend;
  people: PersonRow[];
  /** Average minutes from "draft created" to "sent" for mails that were drafted first. */
  draftToSendMin: number | null;
  start: Date;
  end: Date;
}

/**
 * Mails per day / week / month, plus a moving average (7 days, 4 weeks or
 * 3 months). A range shorter than two weeks is widened to the last 30 days so
 * the line means something.
 */
export function trendOf(mails: Mail[], filters: Filters, grain: Grain): Trend {
  const { start, end } = periodRange(filters);
  const now = new Date();
  let to = end.getTime() > now.getTime() ? now : end;
  const days = mails.map((m) => m.day).filter(Boolean).sort();
  let from = filters.dateRange === 'full' ? (days[0] ? new Date(days[0] + 'T00:00:00') : start) : start;
  if (filters.dateRange === 'full' && days.length && dayStartMs(days[days.length - 1]) < to.getTime() - 60 * DAY) to = new Date(days[days.length - 1] + 'T12:00:00');
  let extended = false;
  if ((to.getTime() - from.getTime()) / DAY < 14 && grain === 'day') {
    from = new Date(to.getTime() - 29 * DAY);
    extended = true;
  }
  const counts = new Map<string, number>();
  const ords = new Map<string, Set<string>>();
  for (const m of mails) {
    if (!(m.at >= from && m.at <= new Date(to.getTime() + DAY))) continue;
    const b = bucketOf(m.day, grain);
    inc(counts, b);
    if (m.orderNo) { const set = ords.get(b) ?? new Set<string>(); set.add(m.orderNo); ords.set(b, set); }
  }
  const keys: string[] = [];
  const cur = new Date(dayKey(from) + 'T00:00:00');
  const stop = new Date(dayKey(to) + 'T00:00:00');
  let guard = 0;
  while (cur <= stop && guard++ < 1500) {
    const k = bucketOf(dayKey(cur), grain);
    if (keys[keys.length - 1] !== k) keys.push(k);
    cur.setDate(cur.getDate() + 1);
  }
  const values = keys.map((k) => counts.get(k) ?? 0);
  const window = grain === 'day' ? 7 : grain === 'week' ? 4 : 3;
  // trailing average (the first points average over what is there so far)
  const avg = values.map((_, i) => {
    const s = values.slice(Math.max(0, i - window + 1), i + 1);
    return s.reduce((a, b) => a + b, 0) / s.length;
  });
  const active = values.filter((v) => v > 0).length;
  return { keys, labels: keys.map((k) => bucketLabel(k, grain)), values, avg, window, extended, perDay: active ? values.reduce((a, b) => a + b, 0) / active : 0, orders: keys.map((k) => [...(ords.get(k) ?? [])]) };
}

export function commonOf(all: Mail[], filters: Filters, grain: Grain, pick: (m: Mail) => boolean): Common {
  const { start, end } = periodRange(filters);
  const tk = todayKey();
  const mine = all.filter(pick);
  const inP = (m: Mail) => m.at >= start && m.at <= end;
  const period = mine.filter((m) => m.done && inP(m));
  const count = (list: Mail[]) => ({
    done: list.filter((m) => m.done).length,
    sent: list.filter((m) => m.status === 'sent').length,
    drafts: list.filter((m) => m.status === 'drafted').length,
    problems: list.filter((m) => m.status === 'not_found' || m.status === 'failed').length,
  });
  const todayList = mine.filter((m) => m.day === tk);
  const periodAll = mine.filter(inP);

  // people
  const pm = new Map<string, PersonRow>();
  const pdays = new Map<string, Set<string>>();
  for (const m of mine) {
    if (!m.done) continue;
    const r = pm.get(m.employee) ?? { employee: m.employee, period: 0, sent: 0, drafts: 0, perDay: 0, today: 0, last: null };
    pm.set(m.employee, r);
    if (!r.last || m.at > r.last) r.last = m.at;
    if (m.day === tk) r.today += 1;
    if (!inP(m)) continue;
    r.period += 1;
    if (m.status === 'sent') r.sent += 1; else r.drafts += 1;
    const s = pdays.get(m.employee) ?? new Set();
    s.add(m.day);
    pdays.set(m.employee, s);
  }
  const people = [...pm.values()].map((r) => ({ ...r, perDay: r.period / Math.max(1, pdays.get(r.employee)?.size ?? 1) }))
    .filter((r) => r.period > 0 || r.today > 0).sort((a, b) => b.period - a.period);

  // drafted first, sent later
  const gaps: number[] = [];
  for (const m of period) {
    if (m.status !== 'sent' || !m.sentAt || !m.createdAt) continue;
    const g = (m.sentAt.getTime() - m.createdAt.getTime()) / 60000;
    if (g >= 1 && g <= 14 * 24 * 60) gaps.push(g);
  }
  return {
    period, start, end, people,
    today: count(todayList),
    periodCounts: { ...count(periodAll), activeDays: new Set(period.map((m) => m.day)).size },
    trend: trendOf(mine.filter((m) => m.done), filters, grain),
    draftToSendMin: avgOf(gaps),
  };
}

/** MailDesk-style queue: previous team SENT (last 45 days), this team hasn't SENT yet. */
export function queueOf(groups: Map<string, Mail[]>, from: MailKind[], done: MailKind, qualifies: (m: Mail) => boolean = () => true): QueueRow[] {
  const now = Date.now();
  const out: QueueRow[] = [];
  for (const [key, list] of groups) {
    let prev: Mail | undefined;
    for (let i = list.length - 1; i >= 0; i--) if (from.includes(list[i].kind) && isSent(list[i])) { prev = list[i]; break; }
    if (!prev || !fresh(prev, now) || !qualifies(prev)) continue;
    if (list.some((m) => m.kind === done && isSent(m))) continue;
    const draft = lastOf(list, done, (m) => m.status === 'drafted') ?? null;
    const o = prev.orderNo ? getOrderById(prev.orderNo) : undefined;
    out.push({
      key, orderNo: prev.orderNo, ref: prev.orderRef, customer: prev.customer ?? o?.customer ?? null,
      since: prev.at, ageDays: Math.max(0, Math.floor((now - prev.at.getTime()) / DAY)), by: prev.employee,
      payment: paymentOf(list) ?? o?.paymentMode ?? null, value: o?.value ?? null, ourStatus: o?.status ?? null, draft, previous: prev,
      movedOn: !!o && MOVED.has(o.status),
      via: prev.kind, platform: prev.marketplace ?? list.find((m) => m.marketplace)?.marketplace ?? null,
    });
  }
  return out.sort((a, b) => b.ageDays - a.ageDays || a.since.getTime() - b.since.getTime());
}
const paymentOf = (list: Mail[]) => list.find((m) => m.paymentType)?.paymentType ?? null;

/** Tile numbers for a queue: only orders still open in the online data count as waiting. */
function queueCounts(queue: QueueRow[]) {
  const open = queue.filter((q) => !q.movedOn);
  return {
    waiting: open.filter((q) => !q.draft).length,
    draftsWaiting: open.filter((q) => q.draft).length,
    stuck: open.filter((q) => q.ageDays >= 2).length,
    movedOn: queue.length - open.length,
    ages: ageBuckets(open),
  };
}

/** "today", "1 d" … buckets for how long orders have been waiting. */
export function ageBuckets(rows: { ageDays: number; orderNo?: string | null }[]): Pair[] {
  const b = [
    { label: 'Today', test: (d: number) => d === 0 },
    { label: '1 day', test: (d: number) => d === 1 },
    { label: '2 days', test: (d: number) => d === 2 },
    { label: '3–5 days', test: (d: number) => d >= 3 && d <= 5 },
    { label: '6+ days', test: (d: number) => d >= 6 },
  ];
  return b.map((x) => {
    const hit = rows.filter((r) => x.test(r.ageDays));
    return { label: x.label, value: hit.length, orders: hit.map((r) => r.orderNo).filter((o): o is string => !!o) };
  });
}
/** 0 / 1 / 2 / 3+ day delay buckets. */
export function delayBuckets(xs: number[], word = 'Same day', ids: (string | null | undefined)[] = []): Pair[] {
  const b: [string, (x: number) => boolean][] = [[word, (x) => x === 0], ['Next day', (x) => x === 1], ['2 days', (x) => x === 2], ['3+ days', (x) => x >= 3]];
  return b.map(([label, test]) => ({
    label,
    value: xs.filter(test).length,
    orders: xs.map((x, i) => (test(x) ? ids[i] : null)).filter((o): o is string => !!o),
  }));
}

// ---------------------------------------------------------------------------
//  1. Ecommerce — new order mails
// ---------------------------------------------------------------------------

export interface NotMailedRow { order: Order; ageDays: number; draft: Mail | null; movedOn: boolean }
export interface EcomRow { mail: Mail; order: Order | undefined; orderDay: string | null; delay: number | null }

export interface EcommerceAnalysis extends Common {
  ordersToday: number;
  mailedToday: number;
  /** Average time of day today's orders got their mail (minutes after midnight). */
  todayMailMinute: number | null;
  todayDraftMinute: number | null;
  avgDelayDays: number | null;
  sameDayPct: number | null;
  delays: Pair[];
  payment: Pair[];
  notMailed: NotMailedRow[];
  notMailedOpen: number;
  notMailedDraft: number;
  rows: EcomRow[];
}

// ---------------------------------------------------------------------------
//  The dashboard's other filters on the team pages
//
//  The team pages pick their own dates (mail dates), but every other filter —
//  status, category, channel, courier, state / city, a chart click — narrows
//  them to the mails of the orders that pass it, like on every other page.
// ---------------------------------------------------------------------------

const ALL_KEYS = ['channel', 'category', 'collection', 'brand', 'paymentMode', 'deliveryPartner', 'status', 'gender', 'vendor'] as const;
const SET_KEYS = ['state', 'city', 'orderId', 'deliveryDays', 'ageDays', 'deliveredStart', 'deliveredEnd', 'price'] as const;

/** Any filter besides the dates? */
export function orderFiltersOn(f: Filters): boolean {
  return ALL_KEYS.some((k) => f[k] && f[k] !== 'All') || SET_KEYS.some((k) => !!f[k]);
}

/** The orders that pass the filters (dates left to the team page). */
function scopeOrders(f: Filters) {
  return orderFiltersOn(f) ? getFilteredOrders({ ...f, dateRange: 'full', customStart: undefined, customEnd: undefined }) : getAllOrders();
}

/** Mails of the orders that pass the filters (all mails when only dates are set). */
export function mailsInFilters(all: Mail[], f: Filters): Mail[] {
  if (!orderFiltersOn(f)) return all;
  const ids = new Set(scopeOrders(f).map((o) => o.id));
  return all.filter((m) => !!m.orderNo && ids.has(m.orderNo));
}

export function analyseEcommerce(all: Mail[], filters: Filters, grain: Grain): EcommerceAnalysis {
  all = mailsInFilters(all, filters);
  const c = commonOf(all, filters, grain, (m) => m.kind === 'ecommerce');
  const groups = byOrder(all.filter((m) => m.kind === 'ecommerce'));
  const tk = todayKey();
  const now = Date.now();

  // the first done new-order mail per order, in the period
  const rows: EcomRow[] = [];
  const seen = new Set<string>();
  for (const m of [...c.period].sort((a, b) => a.at.getTime() - b.at.getTime())) {
    const k = orderKeyOf(m);
    if (seen.has(k)) continue;
    seen.add(k);
    const o = m.orderNo ? getOrderById(m.orderNo) : undefined;
    const od = orderDay(o) ?? m.orderDate;
    rows.push({ mail: m, order: o, orderDay: od, delay: daysFrom(od, m.day) });
  }
  const withDelay = rows.filter((r) => r.delay !== null);
  const delays = withDelay.map((r) => r.delay as number);
  const delayIds = withDelay.map((r) => r.order?.id ?? r.mail.orderNo);

  // today
  const orders = scopeOrders(filters);
  const placedToday = orders.filter((o) => orderDay(o) === tk);
  const mins: number[] = [], dmins: number[] = [];
  let mailedToday = 0;
  for (const o of placedToday) {
    const list = mailsFor(groups, o.id);
    const first = list.find((m) => m.done && m.day === tk);
    if (!first) continue;
    mailedToday += 1;
    mins.push(first.at.getHours() * 60 + first.at.getMinutes());
    const cr = first.createdAt ?? first.at;
    if (dayKey(cr) === tk) dmins.push(cr.getHours() * 60 + cr.getMinutes());
  }

  // placed (last 45 days, not cancelled) but no new-order mail SENT yet
  const notMailed: NotMailedRow[] = [];
  for (const o of orders) {
    const od = orderDay(o);
    if (!od || od > tk || o.status === 'cancelled' || isMarketOrder(o)) continue;
    const age = Math.round((dayStartMs(tk) - dayStartMs(od)) / DAY);
    if (age > QUEUE_DAYS) continue;
    const list = mailsFor(groups, o.id);
    if (list.some(isSent)) continue;
    notMailed.push({ order: o, ageDays: age, draft: list.find((m) => m.status === 'drafted') ?? null, movedOn: MOVED.has(o.status) });
  }
  notMailed.sort((a, b) => b.ageDays - a.ageDays);

  const pay: Tally = new Map();
  // what the Ecommerce team wrote in the mail first, our order's payment mode if the mail has none
  for (const r of rows) tally(pay, normPay(r.mail.paymentType ?? r.order?.paymentMode), r.order?.id ?? r.mail.orderNo);
  void now;
  return {
    ...c, rows: rows.reverse(),
    ordersToday: placedToday.length, mailedToday,
    todayMailMinute: avgOf(mins), todayDraftMinute: avgOf(dmins),
    avgDelayDays: avgOf(delays), sameDayPct: delays.length ? (delays.filter((d) => d === 0).length / delays.length) * 100 : null,
    delays: delayBuckets(delays, 'Same day', delayIds), payment: tpairs(pay).filter((p) => p.label !== '—'),
    notMailed, notMailedOpen: notMailed.filter((r) => !r.movedOn).length, notMailedDraft: notMailed.filter((r) => r.draft && !r.movedOn).length,
  };
}
/** Orders from these channels are mailed by the Marketplace team, not Ecommerce. */
export const MARKET_CHANNEL = /amazon|flipkart|myntra|meesho|ajio|nykaa|jiomart|snapdeal|tata ?cliq|marketplace/i;
/** Marketplace order: by channel, or by the order ID (Flipkart "OD…", Amazon "402-1234567-1234567"). */
export const isMarketOrder = (o: Order) => MARKET_CHANNEL.test(String(o.channel)) || /^OD\d{6,}/i.test(o.id) || /^\d{3}-\d{7}-\d{7}$/.test(o.id);
const mailsFor = (groups: Map<string, Mail[]>, orderId: string) => groups.get(orderId) ?? groups.get(coreNumber(orderId) ?? '') ?? [];
export function normPay(v: string | null | undefined): string {
  const s = String(v ?? '').trim().toLowerCase();
  if (!s) return '—';
  if (s.includes('partial')) return 'Partial payment';
  if (s.includes('cod') || s.includes('cash')) return 'COD';
  if (s.includes('prepaid') || s.includes('online') || s.includes('paid')) return 'Prepaid';
  return titleCase(s);
}

// ---------------------------------------------------------------------------
//  2. CRM — confirmations, cancellations, the CRM queue
// ---------------------------------------------------------------------------

export interface CrmRow { mail: Mail; outcome: 'confirmed' | 'cancelled' | 'replacement' | 'pending'; order: Order | undefined; delay: number | null }
export interface CrmAnalysis extends Common {
  confirmationsToday: number;
  queue: QueueRow[];
  waiting: number;
  draftsWaiting: number;
  stuck: number;
  movedOn: number;
  ages: Pair[];
  outcomes: { confirmed: number; cancelled: number; replacement: number };
  outcomeOrders: Record<string, string[]>;
  cancelReasons: Pair[];
  replaceReasons: Pair[];
  cancelledValue: number;
  cancelRate: number | null;
  cancelByPayment: { label: string; value: number; of: number }[];
  gender: Pair[];
  avgDays: number | null;
  medianDays: number | null;
  delays: Pair[];
  rows: CrmRow[];
}

export function analyseCrm(all: Mail[], filters: Filters, grain: Grain): CrmAnalysis {
  all = mailsInFilters(all, filters);
  const c = commonOf(all, filters, grain, (m) => m.team === 'CRM' || m.kind === 'crm');
  const groups = byOrder(all);
  const tk = todayKey();
  const queue = queueOf(groups, ['ecommerce'], 'crm');

  // latest CRM mail per order in the period = that order's outcome
  const latest = new Map<string, Mail>();
  for (const m of c.period) if (m.kind === 'crm') latest.set(orderKeyOf(m), m);
  const rows: CrmRow[] = [];
  const outcomes = { confirmed: 0, cancelled: 0, replacement: 0 };
  const orderLists: Record<string, string[]> = {};
  const cr: Tally = new Map(), rr: Tally = new Map(), gender: Tally = new Map();
  const payAll = new Map<string, number>(), payCan = new Map<string, number>();
  let cancelledValue = 0;
  const delaysX: number[] = [], delayIds: (string | null)[] = [];
  for (const [k, m] of latest) {
    const oc = crmOutcome(m);
    const o = m.orderNo ? getOrderById(m.orderNo) : undefined;
    const eco = firstOf(groups.get(k) ?? [], 'ecommerce', (x) => x.done);
    const delay = eco ? daysFrom(eco.day, m.day) : null;
    if (delay !== null) { delaysX.push(delay); delayIds.push(m.orderNo); }
    rows.push({ mail: m, outcome: oc, order: o, delay });
    if (oc === 'pending') continue;
    outcomes[oc] += 1;
    const label = oc === 'confirmed' ? 'Confirmed' : oc === 'cancelled' ? 'Cancelled' : 'Replacement';
    if (m.orderNo) (orderLists[label] ??= []).push(m.orderNo);
    if (oc === 'cancelled') { tally(cr, m.reason || 'No reason given', m.orderNo); cancelledValue += o?.value ?? 0; }
    if (oc === 'replacement') tally(rr, m.reason || 'No reason given', m.orderNo);
    if (m.gender) tally(gender, titleCase(m.gender), m.orderNo);
    const pay = normPay(o?.paymentMode ?? paymentOf(groups.get(k) ?? []));
    if (pay !== '—') { inc(payAll, pay); if (oc === 'cancelled') inc(payCan, pay); }
  }
  const decided = outcomes.confirmed + outcomes.cancelled + outcomes.replacement;
  rows.sort((a, b) => b.mail.at.getTime() - a.mail.at.getTime());
  return {
    ...c, queue, rows,
    confirmationsToday: all.filter((m) => m.kind === 'crm' && m.done && m.day === tk).length,
    ...queueCounts(queue),
    outcomes, outcomeOrders: orderLists,
    cancelReasons: tpairs(cr), replaceReasons: tpairs(rr), cancelledValue,
    cancelRate: decided ? (outcomes.cancelled / decided) * 100 : null,
    cancelByPayment: pairs(payAll).map((p) => ({ label: p.label, of: p.value, value: p.value ? ((payCan.get(p.label) ?? 0) / p.value) * 100 : 0 })),
    gender: tpairs(gender),
    avgDays: avgOf(delaysX), medianDays: median(delaysX), delays: delayBuckets(delaysX, 'Same day', delayIds),
  };
}

// ---------------------------------------------------------------------------
//  3. Inventory — QC & dispatch
// ---------------------------------------------------------------------------

export interface DispatchRow {
  key: string; mail: Mail; order: Order | undefined; dispatchDate: string | null; sinceDispatch: number | null;
  now: string; delivery: Mail | undefined;
}
export interface InventoryAnalysis extends Common {
  qcToday: number;
  queue: QueueRow[];
  waiting: number;
  draftsWaiting: number;
  stuck: number;
  movedOn: number;
  ages: Pair[];
  passed: number;
  failed: number;
  failReasons: Pair[];
  dispatchStatus: Pair[];
  mailboxes: Pair[];
  dispatched: DispatchRow[];
  afterDispatch: Pair[];
  outcomeOrders: Record<string, string[]>;
  avgDays: number | null;
  medianDays: number | null;
  orderToDispatch: number | null;
  delays: Pair[];
}

export function analyseInventory(all: Mail[], filters: Filters, grain: Grain): InventoryAnalysis {
  all = mailsInFilters(all, filters);
  const c = commonOf(all, filters, grain, (m) => m.team === 'Inventory' || m.kind === 'inventory');
  const groups = byOrder(all);
  const tk = todayKey();
  // CRM-confirmed orders, and marketplace orders straight from the marketplace mail (MailDesk 3.4: they skip CRM)
  const queue = queueOf(groups, ['crm', 'marketplace'], 'inventory', (m) => m.kind === 'marketplace' || crmOutcome(m) === 'confirmed');

  const latest = new Map<string, Mail>();
  for (const m of c.period) if (m.kind === 'inventory') latest.set(orderKeyOf(m), m);
  let passed = 0, failed = 0;
  const fr: Tally = new Map(), ds: Tally = new Map(), mb: Tally = new Map(), after: Tally = new Map();
  const orderLists: Record<string, string[]> = {};
  const add = (label: string, m: Mail) => { if (m.orderNo) (orderLists[label] ??= []).push(m.orderNo); };
  const dispatched: DispatchRow[] = [];
  const crmToInv: number[] = [], orderToDisp: number[] = [], delayIds: (string | null)[] = [];
  const now = Date.now();
  for (const [k, m] of latest) {
    const list = groups.get(k) ?? [];
    const crm = lastOf(list, 'crm', isSent) ?? lastOf(list, 'marketplace', isSent);
    if (crm) { const d = daysFrom(crm.day, m.day); if (d !== null) { crmToInv.push(d); delayIds.push(m.orderNo); } }
    const o = m.orderNo ? getOrderById(m.orderNo) : undefined;
    if ((m.qc ?? '').startsWith('FAIL')) { failed += 1; add('QC failed', m); tally(fr, m.reason || 'No reason given', m.orderNo); continue; }
    passed += 1; add('QC passed', m);
    if (m.dispatchStatus) { tally(ds, titleCase(m.dispatchStatus), m.orderNo); add(titleCase(m.dispatchStatus), m); }
    tally(mb, mailboxName(m), m.orderNo);
    const dd = m.dispatchDate;
    const od = orderDay(o) ?? list.find((x) => x.orderDate)?.orderDate ?? null;
    const odd = daysFrom(od, dd);
    if (odd !== null) orderToDisp.push(odd);
    const delivery = lastOf(list, 'delivered', (x) => x.done);
    const st = nowStatus(o, delivery);
    tally(after, st, m.orderNo);
    add(st, m);
    dispatched.push({ key: k, mail: m, order: o, dispatchDate: dd, sinceDispatch: dd ? Math.max(0, Math.round((now - dayStartMs(dd)) / DAY)) : null, now: st, delivery });
  }
  dispatched.sort((a, b) => (b.dispatchDate ?? '').localeCompare(a.dispatchDate ?? '') || b.mail.at.getTime() - a.mail.at.getTime());
  return {
    ...c, queue, dispatched,
    qcToday: all.filter((m) => m.kind === 'inventory' && m.done && m.day === tk).length,
    ...queueCounts(queue),
    passed, failed, failReasons: tpairs(fr), dispatchStatus: tpairs(ds), mailboxes: tpairs(mb),
    afterDispatch: AFTER_ORDER.map((l) => ({ label: l, value: after.get(l)?.n ?? 0, orders: [...(after.get(l)?.orders ?? [])] })).filter((p) => p.value > 0),
    outcomeOrders: orderLists,
    avgDays: avgOf(crmToInv), medianDays: median(crmToInv), orderToDispatch: avgOf(orderToDisp), delays: delayBuckets(crmToInv, 'Same day', delayIds),
  };
}
const AFTER_ORDER = ['Delivered', 'In transit', 'RTO', 'Returned', 'Waiting to ship', 'Cancelled', 'Not in online data'];
/** Where a dispatched order is now: our order status first, the delivery mail if we don't have it. */
export function nowStatus(o: Order | undefined, delivery: Mail | undefined): string {
  if (o) {
    if (o.status === 'delivered') return 'Delivered';
    if (o.status === 'in_transit') return 'In transit';
    if (o.status === 'rto') return 'RTO';
    if (o.status === 'returned') return 'Returned';
    if (o.status === 'cancelled') return 'Cancelled';
    return 'Waiting to ship';
  }
  if (delivery) return (delivery.deliveryStatus ?? '').startsWith('NOT') ? 'RTO' : 'Delivered';
  return 'Not in online data';
}
const mailboxName = (m: Mail) => {
  const v = (m.mailFrom ?? m.mailbox ?? '').toLowerCase();
  if (v.includes('inventory2') || v.includes('inventory-1') || v.includes('inventory 2')) return 'Inventory 2';
  if (v.includes('inventory')) return 'Inventory';
  return m.mailFrom ? titleCase(m.mailFrom) : 'Inventory';
};

// ---------------------------------------------------------------------------
//  4. Marketplace — orders from Amazon / Flipkart / … mailed to Inventory
// ---------------------------------------------------------------------------

export type MarketStage = 'Waiting for Inventory' | 'QC failed' | 'Dispatched' | 'Delivered' | 'Not delivered';
export interface MarketRow {
  key: string; mail: Mail; platform: string; orderId: string; delay: number | null;
  due: string | null; dueIn: number | null; delivery: Mail | undefined; inventory: Mail | undefined;
  state: 'Delivered' | 'Not delivered' | 'No update yet';
  /** Where the order is: waiting for Inventory's QC & dispatch mail, dispatched, delivered … */
  stage: MarketStage;
}
export interface MarketplaceAnalysis extends Common {
  platforms: Pair[];
  rows: MarketRow[];
  orders: number;
  dueToday: number;
  overdue: number;
  dueTomorrow: number;
  /** Mailed to Inventory, no QC & dispatch mail sent yet (last 45 days). */
  atInventory: number;
  dispatched: number;
  delivered: number;
  notDelivered: number;
  noUpdate: number;
  stages: Pair[];
  /** Orders MailDesk read from the marketplace sheet that have no marketplace mail sent yet. */
  notMailed: MarketOrder[];
  avgDelayDays: number | null;
  sameDayPct: number | null;
  invDays: number | null;
  payment: Pair[];
  products: Pair[];
  states: Pair[];
  units: number;
  delays: Pair[];
}

export function analyseMarketplace(all: Mail[], market: MarketOrder[], filters: Filters, grain: Grain, platform = 'All'): MarketplaceAnalysis {
  all = mailsInFilters(all, filters);
  if (orderFiltersOn(filters)) {
    const ids = new Set(scopeOrders(filters).map((o) => o.id));
    market = market.filter((x) => !!x.orderNo && ids.has(x.orderNo));
  }
  const isMk = (m: Mail) => m.kind === 'marketplace';
  const matchP = (m: Mail) => platform === 'All' || (m.marketplace ?? 'Other') === platform;
  const c = commonOf(all, filters, grain, (m) => isMk(m) && matchP(m));
  const groups = byOrder(all);
  const tk = todayKey();
  // platforms over the whole period (ignores the platform pick, so the chips stay)
  const { start, end } = periodRange(filters);
  const plat: Tally = new Map();
  const seenP = new Set<string>();
  for (const m of all) {
    if (!isMk(m) || !m.done || m.at < start || m.at > end) continue;
    const k = orderKeyOf(m);
    if (seenP.has(k)) continue;
    seenP.add(k);
    tally(plat, m.marketplace ?? 'Other', m.orderNo);
  }
  const stageOf = (list: Mail[]): { stage: MarketStage; inventory?: Mail; delivery?: Mail } => {
    const delivery = lastOf(list, 'delivered', (x) => x.done);
    const inventory = lastOf(list, 'inventory', isSent) ?? lastOf(list, 'inventory', (x) => x.done);
    if (delivery) return { stage: (delivery.deliveryStatus ?? '').startsWith('NOT') ? 'Not delivered' : 'Delivered', inventory, delivery };
    if (inventory && isSent(inventory)) return { stage: (inventory.qc ?? '').startsWith('FAIL') ? 'QC failed' : 'Dispatched', inventory };
    return { stage: 'Waiting for Inventory', inventory };
  };

  const rows: MarketRow[] = [];
  const seen = new Set<string>();
  const pay: Tally = new Map(), prod: Tally = new Map(), st: Tally = new Map(), stg: Tally = new Map();
  const delays: number[] = [], invDays: number[] = [], delayIds: (string | null)[] = [];
  let units = 0;
  for (const m of [...c.period].sort((a, b) => b.at.getTime() - a.at.getTime())) {
    const k = orderKeyOf(m);
    if (seen.has(k)) continue;
    seen.add(k);
    const list = groups.get(k) ?? [];
    const { stage, inventory, delivery } = stageOf(list);
    const state: MarketRow['state'] = !delivery ? 'No update yet' : (delivery.deliveryStatus ?? '').startsWith('NOT') ? 'Not delivered' : 'Delivered';
    const delay = daysFrom(m.orderDate, m.day);
    if (delay !== null) { delays.push(delay); delayIds.push(m.orderNo); }
    if (inventory && isSent(inventory)) { const d = daysFrom(m.day, inventory.day); if (d !== null) invDays.push(d); }
    rows.push({
      key: k, mail: m, platform: m.marketplace ?? 'Other', orderId: m.orderRef, delay, delivery, inventory, state, stage,
      due: m.dispatchDue, dueIn: m.dispatchDue ? Math.round((dayStartMs(m.dispatchDue) - dayStartMs(tk)) / DAY) : null,
    });
    tally(stg, stage, m.orderNo);
    tally(pay, normPay(m.paymentType), m.orderNo);
    if (m.productName) tally(prod, m.productName, m.orderNo, m.qty ?? 1);
    units += m.qty ?? 1;
    const loc = (m.location ?? '').split(',').map((x) => x.trim()).filter(Boolean);
    if (loc.length) tally(st, titleCase(loc[loc.length >= 2 && /^\d{5,6}$/.test(loc[loc.length - 1]) ? loc.length - 2 : loc.length - 1]), m.orderNo);
  }
  // waiting at Inventory: the same queue (and the same "still open" rule) as the Inventory page
  const invQueue = queueOf(groups, ['crm', 'marketplace'], 'inventory', (m) => m.kind === 'marketplace' || crmOutcome(m) === 'confirmed')
    .filter((q) => q.via === 'marketplace' && !q.movedOn && (platform === 'All' || (q.platform ?? 'Other') === platform));
  let dueToday = 0, overdue = 0, dueTomorrow = 0;
  const atInventory = invQueue.length;
  for (const q of invQueue) {
    const m = q.previous;
    if (!m.dispatchDue) continue;
    const d = Math.round((dayStartMs(m.dispatchDue) - dayStartMs(tk)) / DAY);
    if (d === 0) dueToday += 1; else if (d === 1) dueTomorrow += 1; else if (d < 0 && d >= -10) overdue += 1;
  }
  // in the sheet, but the marketplace mail is not sent yet
  const mailed = new Set(all.filter((m) => isMk(m) && isSent(m)).map((m) => normNo(m.orderRef)));
  const notMailed = market
    .filter((o) => (platform === 'All' || (o.marketplace ?? 'Other') === platform) && !mailed.has(normNo(o.orderId)) && (o.mailStatus ?? 'N') !== 'Y')
    .sort((a, b) => (a.dispatchDue ?? '9').localeCompare(b.dispatchDue ?? '9'));
  return {
    ...c, rows, platforms: tpairs(plat), orders: rows.length,
    dueToday, overdue, dueTomorrow, atInventory, notMailed,
    dispatched: rows.filter((r) => r.stage === 'Dispatched').length,
    delivered: rows.filter((r) => r.state === 'Delivered').length,
    notDelivered: rows.filter((r) => r.state === 'Not delivered').length,
    noUpdate: rows.filter((r) => r.state === 'No update yet').length,
    stages: (['Waiting for Inventory', 'Dispatched', 'Delivered', 'Not delivered', 'QC failed'] as MarketStage[]).map((l) => ({ label: l, value: stg.get(l)?.n ?? 0, orders: [...(stg.get(l)?.orders ?? [])] })).filter((p) => p.value > 0),
    avgDelayDays: avgOf(delays), sameDayPct: delays.length ? (delays.filter((d) => d === 0).length / delays.length) * 100 : null,
    invDays: avgOf(invDays),
    payment: tpairs(pay).filter((p) => p.label !== '—'), products: tpairs(prod), states: tpairs(st), units,
    delays: delayBuckets(delays, 'Same day', delayIds),
  };
}

/** "11:40 am" from minutes after midnight. */
export function clock(min: number | null): string {
  if (min === null) return '—';
  const h = Math.floor(min / 60), m = Math.round(min % 60);
  const d = new Date(2000, 0, 1, h, m);
  return d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
}
/** "45 min", "3.2 h", "1.5 days". */
export function duration(min: number | null): string {
  if (min === null) return '—';
  if (min < 90) return `${Math.round(min)} min`;
  if (min < 48 * 60) return `${(min / 60).toFixed(1)} h`;
  return `${(min / 1440).toFixed(1)} days`;
}
