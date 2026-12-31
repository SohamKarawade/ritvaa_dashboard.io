/**
 * MailDesk team mails (Ecommerce / CRM / Inventory / Delivery updates).
 *
 * The backend copies MailDesk's mailDesk.db into Postgres (files/load_mailDesk.py)
 * and links every mail to our order number ("1234", "#1234", "OMS_1234"
 * are the same order). /api/mailDesk returns them; everything here works on
 * that list in the browser.
 */
import { useEffect, useState } from 'react';
import type { Filters } from './types';
import { getOrderById, periodRange } from './analytics';

export type MailKind = 'ecommerce' | 'crm' | 'inventory' | 'delivered' | 'marketplace' | 'custom';
export type MailStatus = 'sent' | 'drafted' | 'discarded' | 'not_found' | 'failed' | string;

export interface Mail {
  id: number;
  team: string;
  kind: MailKind;
  kindLabel: string;
  status: MailStatus;
  /** Sent or draft created (real work done). */
  done: boolean;
  orderRef: string;
  orderNo: string | null;
  oms: string | null;
  shopify: string | null;
  customer: string | null;
  employee: string;
  mailbox: string | null;
  at: Date;
  /** Local day of the mail, YYYY-MM-DD. */
  day: string;
  crmStatus: string | null;
  reason: string | null;
  gender: string | null;
  paymentType: string | null;
  qc: string | null;
  dispatchStatus: string | null;
  dispatchDate: string | null;
  deliveryStatus: string | null;
  deliveredDate: string | null;
  rtoStatus: string | null;
  orderDate: string | null;
  mailFrom: string | null;
  remark: string | null;
  attempts: number;
  /** When the mail was first created in MailDesk (a draft is created before it is sent). */
  createdAt: Date | null;
  /** When it was sent (null = not sent yet). */
  sentAt: Date | null;
  // marketplace mails (from the marketplace order sheet)
  marketplace: string | null;
  productName: string | null;
  sku: string | null;
  qty: number | null;
  dispatchDue: string | null;
  location: string | null;
  /** One key per real order, the same for every team's mail (from the loader). */
  orderGroup: string | null;
  /** 'marketplace' for marketplace orders (they skip CRM), else 'website'. */
  source: string | null;
  /** How the mail was linked: shopify / exact / oms / number. */
  matchType: string | null;
}

export interface MailDeskMeta {
  source: string | null; mails: number; matched: number; loaded_at: string | null;
  /** When the dashboard last looked at MailDesk (every 10 s while the watcher runs). */
  checked_at?: string | null;
  last_mail_at?: string | null;
  error?: string | null;
  method?: string | null;
  version?: string | null;
  marketplace_orders?: number | null;
}
/** A marketplace order MailDesk read from the marketplace sheet (mailed or still waiting). */
export interface MarketOrder {
  orderId: string; marketplace: string | null; payment: string | null; customer: string | null; location: string | null;
  productName: string | null; sku: string | null; qty: number | null; orderDate: string | null; dispatchDue: string | null;
  mailStatus: string | null; firstSeen: Date | null; mailedAt: Date | null; orderNo: string | null;
}
export interface MailDeskData { meta: MailDeskMeta | null; mails: Mail[]; marketOrders: MarketOrder[] }

const KIND_OF: Record<string, MailKind> = {
  'new order': 'ecommerce', 'crm verification': 'crm', 'qc & dispatch': 'inventory',
  'delivery update': 'delivered', 'marketplace order': 'marketplace', 'custom mail': 'custom',
};
export const KIND_LABEL: Record<MailKind, string> = {
  ecommerce: 'New order mail', crm: 'CRM confirmation', inventory: 'QC & dispatch',
  delivered: 'Delivery update', marketplace: 'Marketplace order', custom: 'Custom mail',
};

export const TEAM_COLORS: Record<string, string> = {
  Ecommerce: '#8b5cf6', CRM: '#06b6d4', Inventory: '#f59e0b', Marketplace: '#ec4899', Custom: '#64748b',
};
export const teamColor = (t: string) => TEAM_COLORS[t] ?? '#94a3b8';
export const TEAM_ORDER = ['Ecommerce', 'CRM', 'Inventory', 'Marketplace', 'Custom'];

export const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** "1234", "#1234", "# 1234", "1234-2", "OMS_1234" -> "1234". */
export function coreNumber(v: string | null | undefined): string | null {
  let s = String(v ?? '').trim().replace(/^#/, '').replace(/\s+/g, '').toLowerCase();
  s = s.replace(/^(oms|order|ord|shopify)[_\-:]*/, '');
  const m = /^(\d{3,6})(?:[-_/]\d{1,2})?$/.exec(s);
  return m ? m[1] : null;
}

type Raw = Record<string, string | number | null>;
const s = (v: unknown) => (v === null || v === undefined || v === '' ? null : String(v));

function dateOrNull(v: unknown): Date | null {
  if (v === null || v === undefined || v === '') return null;
  const d = new Date(String(v));
  return isNaN(d.getTime()) ? null : d;
}

function mapMail(r: Raw): Mail {
  const at = new Date(String(r.mail_at ?? r.created_at ?? ''));
  const kind = KIND_OF[String(r.mail_type ?? '').toLowerCase()] ?? 'custom';
  const status = String(r.status ?? '');
  return {
    id: Number(r.id),
    team: String(r.team || 'Other'),
    kind,
    kindLabel: KIND_LABEL[kind],
    status,
    done: status === 'sent' || status === 'drafted',
    orderRef: String(r.order_ref ?? ''),
    orderNo: s(r.order_no),
    oms: s(r.oms_number),
    shopify: s(r.shopify_number),
    customer: s(r.customer_name),
    employee: String(r.employee || '').trim() || 'Not named',
    mailbox: s(r.mailbox),
    at,
    day: isNaN(at.getTime()) ? '' : dayKey(at),
    crmStatus: s(r.crm_status),
    reason: s(r.reason),
    gender: s(r.gender),
    paymentType: s(r.payment_type),
    qc: s(r.quality_status),
    dispatchStatus: s(r.dispatch_status),
    dispatchDate: s(r.dispatch_date),
    deliveryStatus: s(r.delivery_status),
    deliveredDate: s(r.delivered_date),
    rtoStatus: s(r.rto_status),
    orderDate: s(r.order_date),
    mailFrom: s(r.mail_from),
    remark: s(r.remark),
    attempts: Number(r.attempts ?? 1) || 1,
    createdAt: dateOrNull(r.created_at),
    sentAt: dateOrNull(r.sent_at),
    marketplace: s(r.marketplace),
    productName: s(r.product_name),
    sku: s(r.sku),
    qty: r.qty === null || r.qty === undefined || r.qty === '' ? null : Number(r.qty) || null,
    dispatchDue: s(r.dispatch_due_date),
    location: s(r.delivery_location),
    orderGroup: s(r.order_group),
    source: s(r.source),
    matchType: s(r.match_type),
  };
}

function mapMarket(r: Raw): MarketOrder {
  return {
    orderId: String(r.order_id ?? ''), marketplace: s(r.marketplace), payment: s(r.payment_mode), customer: s(r.customer_name),
    location: s(r.delivery_location), productName: s(r.product_name), sku: s(r.sku),
    qty: r.qty === null || r.qty === undefined || r.qty === '' ? null : Number(r.qty) || null,
    orderDate: s(r.order_date), dispatchDue: s(r.dispatch_due_date), mailStatus: s(r.mail_status),
    firstSeen: dateOrNull(r.first_seen), mailedAt: dateOrNull(r.mailed_at), orderNo: s(r.order_no),
  };
}

// ---- loading (then kept fresh: see watchMailDesk) ------------------------------

let cache: Promise<MailDeskData> | null = null;
let current: MailDeskData | null = null;
const listeners = new Set<() => void>();
let byOrder = new Map<string, Mail[]>();
let byGroup = new Map<string, Mail[]>();
let byCore = new Map<string, Mail[]>();
/** "#1234" / "# 1234" / "1234" -> "1234" (same as the loader). */
export const normNo = (v: string | null | undefined) => String(v ?? '').trim().replace(/^#/, '').replace(/\s+/g, '').toLowerCase();

function index(data: MailDeskData) {
  byOrder = new Map();
  byGroup = new Map();
  byCore = new Map();
  const add = (m: Map<string, Mail[]>, k: string, x: Mail) => { const l = m.get(k) ?? []; l.push(x); m.set(k, l); };
  for (const m of data.mails) {
    if (m.orderNo) add(byOrder, m.orderNo, m);
    if (m.orderGroup) add(byGroup, m.orderGroup, m);
    // number fallback only for mails the loader could not link to any order
    if (!m.orderNo) {
      const c = coreNumber(m.shopify) ?? coreNumber(m.orderRef);
      if (c) add(byCore, c, m);
    }
  }
}

export function loadMailDesk(force = false): Promise<MailDeskData> {
  if (cache && !force) return cache;
  cache = fetch('/api/mailDesk', { credentials: 'same-origin' })
    .then((r) => {
      if (!r.ok) throw new Error(`MailDesk data: ${r.status}`);
      return r.json();
    })
    .then((j: { meta: MailDeskMeta | null; mails: Raw[]; marketplace_orders?: Raw[] }) => {
      const data: MailDeskData = {
        meta: j.meta,
        mails: (j.mails ?? []).map(mapMail).filter((m) => !isNaN(m.at.getTime())),
        marketOrders: (j.marketplace_orders ?? []).map(mapMarket).filter((o) => o.orderId),
      };
      current = data;
      index(data);
      listeners.forEach((l) => l());
      return data;
    })
    .catch((e) => {
      cache = null;
      throw e;
    });
  return cache;
}

/** Already-loaded MailDesk data (null until loadMailDesk() has finished). */
export function getMailDeskNow(): MailDeskData | null {
  return current;
}

/**
 * Keeps an open dashboard up to date: every 15 s (and when the tab is shown
 * again) it asks the server for MailDesk's version - a few bytes - and reloads
 * the mails only when MailDesk has changed.
 */
let watching = false;
let checking = false;
export let lastCheck: { at: Date | null; meta: Partial<MailDeskMeta> | null } = { at: null, meta: null };
async function checkMailDesk() {
  if (checking || (typeof document !== 'undefined' && document.visibilityState === 'hidden')) return;
  checking = true;
  try {
    const r = await fetch('/api/mailDesk/version', { credentials: 'same-origin', cache: 'no-store' });
    if (!r.ok) return;
    const v: Partial<MailDeskMeta> = await r.json();
    lastCheck = { at: new Date(), meta: v };
    if (current && v.version && v.version !== current.meta?.version) {
      await loadMailDesk(true);
    } else if (current?.meta) {
      // same mails: just refresh the "checked" time shown on the pages
      current = { ...current, meta: { ...current.meta, checked_at: v.checked_at ?? current.meta.checked_at, error: v.error ?? null, source: v.source ?? current.meta.source } };
      listeners.forEach((l) => l());
    }
  } catch {
    /* offline for a moment - try again next time */
  } finally {
    checking = false;
  }
}
export function watchMailDesk() {
  if (watching || typeof window === 'undefined') return;
  watching = true;
  window.setInterval(checkMailDesk, 15_000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkMailDesk(); });
  window.addEventListener('focus', () => checkMailDesk());
}
/** Reload the MailDesk data now (the refresh button). */
export function refreshMailDesk() {
  return loadMailDesk(true);
}

/** MailDesk data for a component (loads on first use, then stays fresh). */
export function useMailDesk(): { data: MailDeskData | null; error: string | null } {
  const [data, setData] = useState<MailDeskData | null>(current);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    const on = () => alive && setData(current);
    listeners.add(on);
    watchMailDesk();
    loadMailDesk().then((d) => alive && setData(d)).catch((e) => alive && setError(String(e.message ?? e)));
    return () => { alive = false; listeners.delete(on); };
  }, []);
  return { data, error };
}

/** Every MailDesk mail for one of our orders, oldest first ("#1234" and "1234" are the same order). */
export function mailsForOrder(orderId: string): Mail[] {
  let list = byOrder.get(orderId);
  if (!list?.length) list = byGroup.get(normNo(orderId));
  if (!list?.length) {
    const c = coreNumber(orderId);
    list = c && normNo(orderId) === c ? byCore.get(c) : undefined;   // "1161" only, never "1161-2"
  }
  return [...(list ?? [])].sort((a, b) => a.at.getTime() - b.at.getTime());
}

// ---- one order's journey ----------------------------------------------------

export interface Journey {
  ecommerce?: Mail;
  crm?: Mail;
  inventory?: Mail;
  delivered?: Mail;
  marketplace?: Mail;
  /** Mails still only drafts / not found (latest per type). */
  open: Mail[];
}

/**
 * What a CRM mail says. The CRM mail is the confirmation: a sent CRM mail with
 * no status written counts as confirmed; Cancelled / Replacement when written.
 */
export type CrmOutcome = 'confirmed' | 'cancelled' | 'replacement' | 'pending';
export function crmOutcome(m: Mail | undefined | null): CrmOutcome {
  if (!m) return 'pending';
  const st = (m.crmStatus ?? '').toUpperCase();
  if (st.startsWith('CANCEL')) return 'cancelled';
  if (st.startsWith('REPLACE')) return 'replacement';
  if (st.startsWith('CONFIRM')) return 'confirmed';
  return m.status === 'sent' ? 'confirmed' : 'pending';
}
export const CRM_OUTCOME_LABEL: Record<CrmOutcome, string> = { confirmed: 'Confirmed', cancelled: 'Cancelled', replacement: 'Replacement', pending: 'Not sent yet' };
/** The latest CRM mail that was actually sent (its date = the CRM confirmation date). */
export function crmSentMail(mails: Mail[]): Mail | undefined {
  let out: Mail | undefined;
  for (const m of mails) if (m.kind === 'crm' && m.status === 'sent' && (!out || m.at.getTime() >= out.at.getTime())) out = m;
  return out;
}

/** First new-order mail, and the latest CRM / Inventory / Delivery mail that was done. */
export function journeyOf(mails: Mail[]): Journey {
  const j: Journey = { open: [] };
  for (const m of mails) {
    if (!m.done) continue;
    if (m.kind === 'ecommerce') { if (!j.ecommerce) j.ecommerce = m; }
    else if (m.kind === 'crm' || m.kind === 'inventory' || m.kind === 'delivered' || m.kind === 'marketplace') j[m.kind] = m;
  }
  const lastByKind = new Map<MailKind, Mail>();
  for (const m of mails) lastByKind.set(m.kind, m);
  j.open = [...lastByKind.values()].filter((m) => m.status === 'drafted' || m.status === 'not_found' || m.status === 'failed');
  return j;
}

// ---- analysis ---------------------------------------------------------------

const DAY = 86_400_000;
export const daysBetween = (a: string | null | undefined, b: string | null | undefined): number | null => {
  if (!a || !b) return null;
  const x = new Date(a.slice(0, 10) + 'T00:00:00').getTime();
  const y = new Date(b.slice(0, 10) + 'T00:00:00').getTime();
  if (isNaN(x) || isNaN(y)) return null;
  const d = Math.round((y - x) / DAY);
  return d >= 0 && d <= 120 ? d : null;
};

const orderDateOf = (orderNo: string | null, mails: Mail[]): string | null => {
  const o = orderNo ? getOrderById(orderNo) : undefined;
  if (o) return dayKey(new Date(o.date));
  return mails.find((m) => m.orderDate)?.orderDate ?? null;
};

export type Grain = 'day' | 'week' | 'month';

function bucketOf(day: string, grain: Grain): string {
  if (grain === 'day') return day;
  if (grain === 'month') return day.slice(0, 7);
  const d = new Date(day + 'T00:00:00');
  const mon = new Date(d);
  mon.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // Monday
  return dayKey(mon);
}

export function bucketLabel(key: string, grain: Grain): string {
  if (grain === 'month') {
    const d = new Date(key + '-01T00:00:00');
    return d.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
  }
  const d = new Date(key + 'T00:00:00');
  const t = d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  return grain === 'week' ? `Wk ${t}` : t;
}

export interface TeamRow { team: string; tillDate: number; period: number; today: number; sent: number; drafts: number; problems: number; employees: number }
export interface EmployeeRow { employee: string; teams: string[]; period: number; sent: number; drafts: number; tillDate: number; perDay: number; last: Date | null; byKind: Record<string, number> }
export interface GapStat { key: string; label: string; avg: number | null; median: number | null; count: number }
export interface QueueItem { orderNo: string | null; ref: string; customer: string | null; since: Date; ageDays: number; previous: Mail; ourStatus: string | null }

export interface TeamAnalysis {
  teams: TeamRow[];
  series: { keys: string[]; labels: string[]; teams: string[]; values: Record<string, number[]> };
  employees: EmployeeRow[];
  crm: { confirmed: number; cancelled: number; replacement: number; other: number; reasons: { label: string; value: number }[]; orders: Record<string, string[]> };
  inventory: { passed: number; failed: number; dispatch: { label: string; value: number }[]; failReasons: { label: string; value: number }[]; orders: Record<string, string[]> };
  delivery: { delivered: number; notDelivered: number; rto: { label: string; value: number }[]; reasons: { label: string; value: number }[]; orders: Record<string, string[]> };
  gaps: GapStat[];
  queues: { crm: QueueItem[]; inventory: QueueItem[]; delivery: QueueItem[] };
  periodMails: Mail[];
  unlinked: number;
  activeDays: number;
}

const inc = (m: Map<string, number>, k: string, by = 1) => m.set(k, (m.get(k) ?? 0) + by);
const sortedPairs = (m: Map<string, number>) => [...m.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
const median = (xs: number[]) => {
  if (!xs.length) return null;
  const a = [...xs].sort((p, q) => p - q);
  const h = Math.floor(a.length / 2);
  return a.length % 2 ? a[h] : (a[h - 1] + a[h]) / 2;
};

/**
 * Everything the Team Performance page shows. `team` narrows it to one team
 * ('All' = everyone). The date range is the dashboard's date filter, applied
 * to the day each mail was done.
 */
export function analyseTeams(all: Mail[], filters: Filters, grain: Grain, team = 'All'): TeamAnalysis {
  const { start, end } = periodRange(filters);
  const today = dayKey(new Date());
  const inPeriod = (m: Mail) => m.at >= start && m.at <= end;
  const pick = (m: Mail) => team === 'All' || m.team === team;

  // ---- per team
  const teamMap = new Map<string, TeamRow>();
  const teamEmps = new Map<string, Set<string>>();
  for (const m of all) {
    const row = teamMap.get(m.team) ?? { team: m.team, tillDate: 0, period: 0, today: 0, sent: 0, drafts: 0, problems: 0, employees: 0 };
    teamMap.set(m.team, row);
    if (m.done) {
      row.tillDate += 1;
      if (m.day === today) row.today += 1;
    }
    if (!inPeriod(m)) continue;
    if (m.done) {
      row.period += 1;
      const e = teamEmps.get(m.team) ?? new Set();
      e.add(m.employee);
      teamEmps.set(m.team, e);
    }
    if (m.status === 'sent') row.sent += 1;
    else if (m.status === 'drafted') row.drafts += 1;
    else if (m.status === 'not_found' || m.status === 'failed') row.problems += 1;
  }
  for (const [t, e] of teamEmps) teamMap.get(t)!.employees = e.size;
  const teams = [...teamMap.values()].sort((a, b) => {
    const ia = TEAM_ORDER.indexOf(a.team), ib = TEAM_ORDER.indexOf(b.team);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || b.tillDate - a.tillDate;
  });

  const periodMails = all.filter((m) => m.done && inPeriod(m) && pick(m));

  // ---- over time (continuous buckets from first to last mail in range)
  const seriesTeams = team === 'All' ? teams.map((t) => t.team) : [team];
  const counts = new Map<string, Map<string, number>>();
  for (const m of periodMails) {
    const k = bucketOf(m.day, grain);
    const c = counts.get(k) ?? new Map();
    inc(c, m.team);
    counts.set(k, c);
  }
  const keys: string[] = [];
  if (counts.size) {
    const sortedDays = periodMails.map((m) => m.day).sort();
    const first = filters.dateRange === 'full' ? sortedDays[0] : dayKey(start);
    const lastDay = filters.dateRange === 'full' || end.getTime() > Date.now() ? sortedDays[sortedDays.length - 1] : dayKey(end);
    const cur = new Date(first + 'T00:00:00');
    const stop = new Date(lastDay + 'T00:00:00');
    let guard = 0;
    while (cur <= stop && guard++ < 1200) {
      const k = bucketOf(dayKey(cur), grain);
      if (keys[keys.length - 1] !== k) keys.push(k);
      cur.setDate(cur.getDate() + 1);
    }
  }
  const values: Record<string, number[]> = {};
  for (const t of seriesTeams) values[t] = keys.map((k) => counts.get(k)?.get(t) ?? 0);

  // ---- employees
  const empMap = new Map<string, EmployeeRow>();
  const empDays = new Map<string, Set<string>>();
  for (const m of all) {
    if (!pick(m)) continue;
    const r = empMap.get(m.employee) ?? { employee: m.employee, teams: [], period: 0, sent: 0, drafts: 0, tillDate: 0, perDay: 0, last: null, byKind: {} };
    empMap.set(m.employee, r);
    if (!m.done) continue;
    r.tillDate += 1;
    if (!r.teams.includes(m.team)) r.teams.push(m.team);
    if (!r.last || m.at > r.last) r.last = m.at;
    if (!inPeriod(m)) continue;
    r.period += 1;
    if (m.status === 'sent') r.sent += 1; else r.drafts += 1;
    r.byKind[m.kind] = (r.byKind[m.kind] ?? 0) + 1;
    const d = empDays.get(m.employee) ?? new Set();
    d.add(m.day);
    empDays.set(m.employee, d);
  }
  const employees = [...empMap.values()].filter((r) => r.tillDate > 0)
    .map((r) => ({ ...r, perDay: r.period / Math.max(1, empDays.get(r.employee)?.size ?? 1) }))
    .sort((a, b) => b.period - a.period || b.tillDate - a.tillDate);

  // ---- latest result per order (in period) for CRM / Inventory / Delivery
  const latest = (kind: MailKind) => {
    const map = new Map<string, Mail>();
    for (const m of periodMails) if (m.kind === kind) map.set(m.orderGroup ?? m.orderNo ?? `ref:${m.orderRef}`, m);
    return [...map.values()];
  };
  const crmReasons = new Map<string, number>();
  const crm = { confirmed: 0, cancelled: 0, replacement: 0, other: 0, reasons: [] as { label: string; value: number }[], orders: {} as Record<string, string[]> };
  const addOrder = (bag: Record<string, string[]>, k: string, m: Mail) => { if (m.orderNo) (bag[k] ??= []).push(m.orderNo); };
  for (const m of latest('crm')) {
    const oc = crmOutcome(m);
    if (oc === 'confirmed') { crm.confirmed += 1; addOrder(crm.orders, 'Confirmed', m); }
    else if (oc === 'cancelled') { crm.cancelled += 1; addOrder(crm.orders, 'Cancelled', m); inc(crmReasons, m.reason || 'No reason given'); }
    else if (oc === 'replacement') { crm.replacement += 1; addOrder(crm.orders, 'Replacement', m); inc(crmReasons, m.reason || 'No reason given'); }
    else crm.other += 1;
  }
  crm.reasons = sortedPairs(crmReasons);

  const disp = new Map<string, number>();
  const qcReasons = new Map<string, number>();
  const inventory = { passed: 0, failed: 0, dispatch: [] as { label: string; value: number }[], failReasons: [] as { label: string; value: number }[], orders: {} as Record<string, string[]> };
  for (const m of latest('inventory')) {
    if ((m.qc ?? '').startsWith('FAIL')) { inventory.failed += 1; addOrder(inventory.orders, 'QC failed', m); inc(qcReasons, m.reason || 'No reason given'); }
    else { inventory.passed += 1; addOrder(inventory.orders, 'QC passed', m); }
    if (m.dispatchStatus) { inc(disp, titleCase(m.dispatchStatus)); addOrder(inventory.orders, titleCase(m.dispatchStatus), m); }
  }
  inventory.dispatch = sortedPairs(disp);
  inventory.failReasons = sortedPairs(qcReasons);

  const rto = new Map<string, number>();
  const dReasons = new Map<string, number>();
  const delivery = { delivered: 0, notDelivered: 0, rto: [] as { label: string; value: number }[], reasons: [] as { label: string; value: number }[], orders: {} as Record<string, string[]> };
  for (const m of latest('delivered')) {
    if ((m.deliveryStatus ?? '').startsWith('NOT')) {
      delivery.notDelivered += 1;
      addOrder(delivery.orders, 'Not delivered', m);
      inc(dReasons, m.reason || 'No reason given');
      if (m.rtoStatus) { inc(rto, m.rtoStatus); addOrder(delivery.orders, m.rtoStatus, m); }
    } else { delivery.delivered += 1; addOrder(delivery.orders, 'Delivered', m); }
  }
  delivery.rto = sortedPairs(rto);
  delivery.reasons = sortedPairs(dReasons);

  // ---- average days between steps (all done mails, grouped by order)
  const perOrder = new Map<string, Mail[]>();
  for (const m of all) {
    if (!m.done) continue;
    const k = m.orderGroup ?? m.orderNo ?? `ref:${coreNumber(m.orderRef) ?? m.orderRef}`;
    const list = perOrder.get(k) ?? [];
    list.push(m);
    perOrder.set(k, list);
  }
  const gapDefs: { key: string; label: string; xs: number[] }[] = [
    { key: 'order_ecom', label: 'Order → New order mail', xs: [] },
    { key: 'ecom_crm', label: 'New order mail → CRM confirmation', xs: [] },
    { key: 'crm_inv', label: 'CRM confirmed → QC & dispatch mail', xs: [] },
    { key: 'order_dispatch', label: 'Order → Dispatch date', xs: [] },
    { key: 'dispatch_delivered', label: 'Dispatch → Delivered', xs: [] },
    { key: 'order_delivered', label: 'Order → Delivered (total)', xs: [] },
  ];
  const G = Object.fromEntries(gapDefs.map((g) => [g.key, g.xs]));
  const queues = { crm: [] as QueueItem[], inventory: [] as QueueItem[], delivery: [] as QueueItem[] };
  const now = Date.now();
  const QUEUE_DAYS = 45;
  for (const [, list] of perOrder) {
    list.sort((a, b) => a.at.getTime() - b.at.getTime());
    const j = journeyOf(list);
    const od = orderDateOf(list[0].orderNo, list);
    const within = (m?: Mail) => !!m && inPeriod(m) && pick(m);
    if (j.ecommerce && within(j.ecommerce)) push(G.order_ecom, daysBetween(od, j.ecommerce.day));
    if (j.ecommerce && j.crm && within(j.crm)) push(G.ecom_crm, daysBetween(j.ecommerce.day, j.crm.day));
    if (j.crm && j.inventory && within(j.inventory) && crmOutcome(j.crm) === 'confirmed') push(G.crm_inv, daysBetween(j.crm.day, j.inventory.day));
    if (j.inventory?.dispatchDate && within(j.inventory)) push(G.order_dispatch, daysBetween(od, j.inventory.dispatchDate));
    const deliv = j.delivered && !(j.delivered.deliveryStatus ?? '').startsWith('NOT') ? j.delivered : undefined;
    if (deliv && within(deliv)) {
      const dd = deliv.deliveredDate ?? deliv.day;
      push(G.dispatch_delivered, daysBetween(j.inventory?.dispatchDate, dd));
      push(G.order_delivered, daysBetween(od, dd));
    }

    // ---- waiting queues (what each team still has to mail)
    const orderNo = list[0].orderNo;
    const our = orderNo ? getOrderById(orderNo) : undefined;
    const ourStatus = our?.status ?? null;
    const item = (prev: Mail): QueueItem => ({
      orderNo, ref: prev.orderRef, customer: prev.customer ?? our?.customer ?? null, since: prev.at,
      ageDays: Math.floor((now - prev.at.getTime()) / DAY), previous: prev, ourStatus,
    });
    const fresh = (m: Mail) => now - m.at.getTime() <= QUEUE_DAYS * DAY;
    if (j.ecommerce && !j.crm && fresh(j.ecommerce) && ourStatus !== 'cancelled') queues.crm.push(item(j.ecommerce));
    // Inventory gets CRM-confirmed orders, and marketplace orders straight away (they skip CRM)
    const toInv = j.crm && crmOutcome(j.crm) === 'confirmed' ? j.crm : j.marketplace && j.marketplace.status === 'sent' ? j.marketplace : undefined;
    if (toInv && !j.inventory && fresh(toInv) && ourStatus !== 'cancelled') queues.inventory.push(item(toInv));
    if (j.inventory && !(j.inventory.qc ?? '').startsWith('FAIL') && !j.delivered && fresh(j.inventory)) queues.delivery.push(item(j.inventory));
  }
  for (const q of Object.values(queues)) q.sort((a, b) => b.ageDays - a.ageDays);
  const gaps: GapStat[] = gapDefs.map((g) => ({
    key: g.key, label: g.label, count: g.xs.length,
    avg: g.xs.length ? g.xs.reduce((s2, x) => s2 + x, 0) / g.xs.length : null,
    median: median(g.xs),
  }));

  return {
    teams, employees, crm, inventory, delivery, gaps, queues, periodMails,
    series: { keys, labels: keys.map((k) => bucketLabel(k, grain)), teams: seriesTeams, values },
    unlinked: periodMails.filter((m) => !m.orderNo).length,
    activeDays: new Set(periodMails.map((m) => m.day)).size,
  };
}

function push(xs: number[], v: number | null) {
  if (v !== null) xs.push(v);
}

export function titleCase(v: string): string {
  return v.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}
