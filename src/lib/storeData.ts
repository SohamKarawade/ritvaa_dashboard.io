/**
 * Store (Odoo) data for the Store Overview and Store Products pages.
 *
 * Same data the old store dashboard used (/api/store/data): one row per bill
 * (Order Details) and one per product line (Product Details). Every number on
 * the store pages is worked out here; the pages only draw them, with the same
 * components as the online Overview.
 *
 * Bill types (Order Type column): Sale, Sale + Return (exchange), Return.
 *   Revenue / Orders   = Sale + Sale + Return bills (pure Return bills left out)
 *   Repeat customers   = by customer name, Sale bills only, a 2nd purchase on a
 *                        different day (several bills on one day = one visit)
 */
import type { DateRangeKey } from './types';
import { periodRange, getSkuImage, type GalleryItem, type SkuGalleryData, type VendorStat, type UnitsDatum, type TimeSeriesPoint } from './analytics';
import { inPriceBand } from './priceBands';
import { loadDetail, resolveState, titleCase } from './geo';
import type { HeatItem } from '@/components/charts/PriceHeatmap';
import type { MapRow } from '@/components/charts/IndiaMap';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type BillType = 'Sale' | 'Sale + Return' | 'Return';
export const BILL_TYPES: BillType[] = ['Sale', 'Sale + Return', 'Return'];
/**
 * Stage of a bill for the pipeline and the "Bill type" filter. Same as the
 * type, except a bill with a return whose customer bought something on the
 * return day is "Partial Return + Replace" (the store never gives a full
 * refund: a return + same-day purchase is an exchange). Totals still use the type.
 */
export type BillStage = BillType | 'Partial Return + Replace';
export const BILL_STAGES: BillStage[] = ['Sale', 'Sale + Return', 'Partial Return + Replace', 'Return'];
export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export interface StoreFilters {
  dateRange: DateRangeKey;
  customStart?: string;
  customEnd?: string;
  store: string;
  category: string;
  collection: string;
  brand: string;
  gender: string;
  vendor: string;
  /** Sale / Sale + Return / Return */
  billType: string;
  salesperson: string;
  /** New / Repeat */
  customerType: string;
  /** Set by clicking charts */
  state?: string;
  city?: string;
  orderId?: string;
  price?: string;
  /** Mon … Sun, and hour "0".."23" (Sales by Day / Time) */
  weekday?: string;
  hour?: string;
}

export const defaultStoreFilters: StoreFilters = {
  dateRange: 'full', store: 'All', category: 'All', collection: 'All', brand: 'All', gender: 'All', vendor: 'All',
  billType: 'All', salesperson: 'All', customerType: 'All',
};

/** Dropdowns of the store filter panel (key, label). */
export const STORE_FILTER_FIELDS: { key: keyof StoreFilters; label: string }[] = [
  { key: 'store', label: 'Store' },
  { key: 'category', label: 'Category' },
  { key: 'collection', label: 'Collection' },
  { key: 'brand', label: 'Brand' },
  { key: 'billType', label: 'Bill type' },
  { key: 'salesperson', label: 'Salesperson' },
  { key: 'customerType', label: 'Customer' },
  { key: 'gender', label: 'Gender' },
  { key: 'vendor', label: 'Vendor' },
];

export interface StoreBill {
  id: string;
  date: string;              // YYYY-MM-DD
  type: BillType;
  /** Pipeline / filter stage (see BillStage) */
  stage: BillStage;
  /** Replacement bills: same customer, bought on a return day of this bill */
  replacedBy: string[];
  customer: string;
  custKey: string;
  salesperson: string;
  /** Pieces sold / returned (both positive) */
  saleQty: number;
  returnQty: number;
  /** Sale amount and return amount (both positive), net = sale − return */
  saleAmt: number;
  returnAmt: number;
  net: number;
  store: string;
  city: string;
  state: string;
  pincode: string;
  /** Customer email / phone ('+91 98765 43210'); '' when not known */
  email: string;
  phone: string;
  /** Hour the bill was rung up (0-23), null when the sheet has no bill time */
  hour: number | null;
}

export interface StoreLine {
  billId: string;
  date: string;
  custKey: string;
  isReturn: boolean;
  sku: string;
  name: string;
  brand: string;
  collection: string;
  category: string;
  /** Pieces (positive for sale and return lines) */
  qty: number;
  /** Amount (positive for sale and return lines) */
  amount: number;
  /** Price of one piece */
  price: number;
  gender: string;
  vendor: string;
  store: string;
}

interface RawBill {
  id: string; date: string; type: string | null; customer: string | null; custKey: string | null; salesperson: string | null;
  saleQty: number | null; returnQty: number | null; saleNet: number | null; returnAmt: number | null; net: number | null;
  store: string | null; city: string | null; state: string | null; pincode: string | null; billHour?: number | null;
  email?: string | null; phone?: string | null;
}
interface RawLine {
  orderId: string; date: string; custKey: string | null; lineType: string | null; sku: string | null; name: string | null;
  brand: string | null; collection: string | null; category: string | null; qty: number | null; unitPrice: number | null;
  net: number | null; gender: string | null; vendor: string | null; store: string | null;
}

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------

let bills: StoreBill[] = [];
let lines: StoreLine[] = [];
let billById = new Map<string, StoreBill>();
let linesByBill = new Map<string, StoreLine[]>();
/** Customers who visited and did NOT buy, per day — from StoreDesk customer feedback. */
let visitorsDaily: Record<string, number> = {};
export interface VisitorsInfo { ok: boolean; first: string | null; last: string | null; error: string | null }
let visitorsInfo: VisitorsInfo = { ok: false, first: null, last: null, error: null };
let dataMin = '';
let loadedAt: string | null = null;
let files = '';
/** Changes each time data is loaded or visitors are saved (pages re-compute). */
export let storeVersion = 0;

const num = (v: unknown) => (typeof v === 'number' ? v : Number(v) || 0);
const txt = (v: unknown) => (v == null ? '' : String(v)).trim();

function billTypeOf(r: RawBill): BillType {
  const t = txt(r.type);
  if (t === 'Sale' || t === 'Sale + Return' || t === 'Return') return t;
  const sold = Math.abs(num(r.saleQty)) > 0 || Math.abs(num(r.saleNet)) > 0;
  const ret = Math.abs(num(r.returnQty)) > 0 || Math.abs(num(r.returnAmt)) > 0;
  return sold && ret ? 'Sale + Return' : ret ? 'Return' : 'Sale';
}

export async function loadStoreData(): Promise<void> {
  // The India map's town list is needed to place a bill by its store's town
  // (e.g. "Pune" -> Maharashtra); load it together with the store data.
  const detail = loadDetail().catch(() => null);
  const res = await fetch('/api/store/data', { cache: 'no-store' });
  await detail;
  locCache.clear();
  if (res.status === 404) {
    bills = []; lines = []; billById = new Map(); linesByBill = new Map(); visitorsDaily = {}; storeVersion++;
    throw new Error('No store data loaded yet — put the cleaned Odoo Excel in the Store Report folder.');
  }
  if (!res.ok) throw new Error(`Store data: HTTP ${res.status}`);
  const d = await res.json();
  const rawBills: RawBill[] = d.orders ?? [];
  const rawLines: RawLine[] = d.lines ?? [];
  // Store of a bill: the bill's own store, else its first product line's store
  const lineStore = new Map<string, string>();
  for (const l of rawLines) if (txt(l.store) && txt(l.store) !== 'Store' && !lineStore.has(l.orderId)) lineStore.set(l.orderId, txt(l.store));
  bills = rawBills.map((r) => ({
    id: txt(r.id),
    date: txt(r.date).slice(0, 10),
    type: billTypeOf(r),
    stage: billTypeOf(r) as BillStage,
    replacedBy: [] as string[],
    customer: txt(r.customer) || 'Walk-in',
    custKey: txt(r.custKey),
    salesperson: txt(r.salesperson) || 'Not specified',
    saleQty: Math.abs(num(r.saleQty)),
    returnQty: Math.abs(num(r.returnQty)),
    saleAmt: Math.abs(num(r.saleNet)),
    returnAmt: Math.abs(num(r.returnAmt)),
    net: num(r.net),
    store: (txt(r.store) && txt(r.store) !== 'Store' ? txt(r.store) : lineStore.get(txt(r.id))) || 'Store',
    city: txt(r.city), state: txt(r.state), pincode: txt(r.pincode),
    email: txt(r.email), phone: txt(r.phone),
    hour: r.billHour == null ? null : num(r.billHour),
  }));
  billById = new Map(bills.map((b) => [b.id, b]));
  lines = rawLines.map((r) => {
    const qty = Math.abs(num(r.qty));
    const amount = Math.abs(num(r.net));
    const isReturn = /return/i.test(txt(r.lineType)) || num(r.qty) < 0;
    return {
      billId: txt(r.orderId),
      date: txt(r.date).slice(0, 10),
      custKey: txt(r.custKey),
      isReturn,
      sku: txt(r.sku).toUpperCase(),
      name: txt(r.name) || txt(r.sku),
      brand: txt(r.brand) || 'Unmapped',
      collection: txt(r.collection) || 'Unmapped',
      category: txt(r.category) || 'Unmapped',
      qty,
      amount,
      price: num(r.unitPrice) > 0 ? num(r.unitPrice) : qty ? amount / qty : 0,
      gender: txt(r.gender) || 'Not specified',
      vendor: txt(r.vendor) || 'Not specified',
      store: billById.get(txt(r.orderId))?.store ?? (txt(r.store) || 'Store'),
    };
  });
  linesByBill = new Map();
  for (const l of lines) {
    const a = linesByBill.get(l.billId);
    if (a) a.push(l); else linesByBill.set(l.billId, [l]);
  }
  markReplacements(rawBills);
  visitorsDaily = d.visitorsDaily ?? {};
  visitorsInfo = { ok: false, first: null, last: null, error: null, ...(d.visitorsInfo ?? {}) };
  dataMin = d.meta?.minDate ?? (bills.length ? bills.reduce((m, b) => (b.date < m ? b.date : m), bills[0].date) : '');
  loadedAt = d.meta?.loadedAt ?? null;
  files = d.meta?.files ?? '';
  historyCache = null;
  visitCache = null;
  storeVersion++;
}

/**
 * Partial Return + Replace: a bill with a return, and the same customer has
 * another bill with pieces sold on a day something of this bill came back.
 * A Return Status that already says "replace" / "exchange" counts too.
 */
function markReplacements(raw: RawBill[]) {
  const sales = new Map<string, StoreBill[]>();   // customer|date -> bills with pieces sold
  for (const b of bills) {
    if (!b.custKey || b.saleQty <= 0) continue;
    const k = `${b.custKey}|${b.date}`;
    const a = sales.get(k); if (a) a.push(b); else sales.set(k, [b]);
  }
  const said = new Set(raw.filter((r) => /replace|exchange/i.test(txt(r.type))).map((r) => txt(r.id)));
  for (const b of bills) {
    if (b.type === 'Sale') continue;
    const days = new Set((linesByBill.get(b.id) ?? []).filter((l) => l.isReturn).map((l) => l.date));
    const by = new Set<string>();
    for (const d of days) for (const o of sales.get(`${b.custKey}|${d}`) ?? []) if (o.id !== b.id) by.add(o.id);
    if (by.size || said.has(b.id)) { b.stage = 'Partial Return + Replace'; b.replacedBy = [...by]; }
  }
}

export function storeMeta() {
  const dates = bills.map((b) => b.date).sort();
  return { first: dates[0] ?? null, last: dates[dates.length - 1] ?? null, bills: bills.length, loadedAt, files };
}

// ---------------------------------------------------------------------------
// Filters
// ---------------------------------------------------------------------------

const on = (v?: string) => !!v && v !== 'All';
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export function weekdayOf(date: string): string {
  return WEEKDAYS[(new Date(`${date}T00:00:00`).getDay() + 6) % 7];
}

/** The period as YYYY-MM-DD (start, end). */
export function storePeriod(f: StoreFilters): { start: string; end: string } {
  const { start, end } = periodRange({ dateRange: f.dateRange, customStart: f.customStart, customEnd: f.customEnd } as never);
  return { start: f.dateRange === 'full' ? '0000-00-00' : ymd(start), end: ymd(end) };
}

// Purchase days per customer (Sale bills only), for repeat customers.
let historyCache: Map<string, string[]> | null = null;
/** Time of a bill in hours since 1970 (date + the hour it was rung up; midday when unknown). */
function billHours(date: string, hour: number | null): number {
  return new Date(`${date}T00:00:00`).getTime() / 3_600_000 + (hour ?? 12);
}
// Visits per customer (Sale bills; several bills on one day = one visit, at its first bill time)
let visitCache: Map<string, { date: string; t: number }[]> | null = null;
function customerVisits(): Map<string, { date: string; t: number }[]> {
  if (visitCache) return visitCache;
  const m = new Map<string, Map<string, number>>();
  for (const b of bills) {
    if (b.type !== 'Sale' || !b.custKey) continue;
    const days = m.get(b.custKey) ?? new Map<string, number>();
    const t = billHours(b.date, b.hour);
    days.set(b.date, Math.min(days.get(b.date) ?? Infinity, t));
    m.set(b.custKey, days);
  }
  visitCache = new Map([...m].map(([k, days]) => [k, [...days].map(([date, t]) => ({ date, t })).sort((a, b) => a.t - b.t)]));
  return visitCache;
}

function purchaseDays(): Map<string, string[]> {
  if (historyCache) return historyCache;
  const m = new Map<string, Set<string>>();
  for (const b of bills) {
    if (b.type !== 'Sale' || !b.custKey) continue;
    if (!m.has(b.custKey)) m.set(b.custKey, new Set());
    m.get(b.custKey)!.add(b.date);
  }
  historyCache = new Map([...m].map(([k, s]) => [k, [...s].sort()]));
  return historyCache;
}
/** Repeat = bought (Sale bill) on at least 2 different days up to `end`. */
export function isRepeat(custKey: string, end: string): boolean {
  const days = purchaseDays().get(custKey);
  if (!days) return false;
  let n = 0;
  for (const d of days) { if (d <= end) n++; if (n >= 2) return true; }
  return false;
}

/** Product filters on one line (category … price). */
function lineMatches(l: StoreLine, f: StoreFilters, skipPrice = false): boolean {
  return (!on(f.category) || l.category === f.category)
    && (!on(f.collection) || l.collection === f.collection)
    && (!on(f.brand) || l.brand === f.brand)
    && (!on(f.gender) || l.gender === f.gender)
    && (!on(f.vendor) || l.vendor === f.vendor)
    && (skipPrice || !f.price || inPriceBand(l.price, f.price));
}
const productFilterOn = (f: StoreFilters, skipPrice = false) =>
  on(f.category) || on(f.collection) || on(f.brand) || on(f.gender) || on(f.vendor) || (!skipPrice && !!f.price);

/**
 * Bills in the period that pass every filter. A product filter keeps the bills
 * that have at least one matching product line. `skip` leaves filters out
 * (e.g. the map ignores its own state / city).
 */
export function filterBills(f: StoreFilters, skip: (keyof StoreFilters)[] = []): StoreBill[] {
  const g = { ...f } as StoreFilters;
  for (const k of skip) (g as unknown as Record<string, unknown>)[k] = k === 'dateRange' ? 'full' : undefined;
  const { start, end } = storePeriod(g);
  const skipPrice = skip.includes('price');
  return bills.filter((b) => {
    if (b.date < start || b.date > end) return false;
    if (on(g.store) && b.store !== g.store) return false;
    if (on(g.salesperson) && b.salesperson !== g.salesperson) return false;
    if (on(g.billType) && b.stage !== g.billType) return false;
    if (on(g.customerType) && (isRepeat(b.custKey, b.date) ? 'Repeat' : 'New') !== g.customerType) return false;
    if (g.orderId && b.id !== g.orderId) return false;
    if (g.weekday && weekdayOf(b.date) !== g.weekday) return false;
    if (g.hour && String(b.hour ?? '') !== g.hour) return false;
    if (g.state || g.city) {
      const loc = billLocation(b);
      if (g.state && loc.state !== g.state) return false;
      if (g.city && loc.city !== g.city) return false;
    }
    if (productFilterOn(g, skipPrice) && !(linesByBill.get(b.id) ?? []).some((l) => lineMatches(l, g, skipPrice))) return false;
    return true;
  });
}

/** Bills counted as sales: Sale and Sale + Return (all of them if a bill type was picked on purpose). */
function revenueBills(f: StoreFilters, all: StoreBill[]): StoreBill[] {
  return on(f.billType) || f.orderId ? all : all.filter((b) => b.type !== 'Return');
}

/**
 * Product lines behind the product charts: SOLD pieces of the counted bills
 * (returned pieces when "Return" bills were picked on purpose).
 */
export function soldLines(f: StoreFilters, skip: (keyof StoreFilters)[] = []): StoreLine[] {
  const ids = new Set(revenueBills(f, filterBills(f, skip)).map((b) => b.id));
  const skipPrice = skip.includes('price');
  if (f.billType === 'Return') return lines.filter((l) => ids.has(l.billId) && l.isReturn && lineMatches(l, f, skipPrice));
  // Pieces returned later (Partly Returned bills) come off the pieces sold on that bill
  const back = new Map<string, number>();
  for (const l of lines) {
    if (!l.isReturn || !ids.has(l.billId)) continue;
    const k = `${l.billId}|${l.sku}`;
    back.set(k, (back.get(k) ?? 0) + l.qty);
  }
  const out: StoreLine[] = [];
  for (const l of lines) {
    if (l.isReturn || !ids.has(l.billId) || !lineMatches(l, f, skipPrice)) continue;
    const k = `${l.billId}|${l.sku}`;
    const r = back.get(k) ?? 0;
    if (!r) { out.push(l); continue; }
    const take = Math.min(r, l.qty);
    back.set(k, r - take);
    const qty = l.qty - take;
    if (qty > 0) out.push({ ...l, qty, amount: l.qty ? (l.amount * qty) / l.qty : 0 });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Where a bill is from (India map): customer address, else the store's town
// ---------------------------------------------------------------------------

const locCache = new Map<string, { state: string; city: string; pincode: string; byCustomer: boolean }>();
export function billLocation(b: StoreBill) {
  const hit = locCache.get(b.id);
  if (hit && hit.pincode === b.pincode) return hit;
  let out;
  if (b.city || b.state || b.pincode) {
    out = { state: resolveState(b.state, b.city, b.pincode) ?? '', city: titleCase(b.city), pincode: b.pincode, byCustomer: true };
  } else {
    out = { state: b.store !== 'Store' ? resolveState('', b.store) ?? '' : '', city: b.store !== 'Store' ? titleCase(b.store) : '', pincode: '', byCustomer: false };
  }
  locCache.set(b.id, out);
  return out;
}

// ---------------------------------------------------------------------------
// Visiting customers who did not buy — straight from StoreDesk: every customer
// feedback form with "Did the customer make a purchase?" = No, on its day.
// (Replaces the old numbers typed in by hand per month.)
// ---------------------------------------------------------------------------

const todayYmd = () => ymd(new Date());
const niceDay = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
/**
 * Non-buyers in the period, and a note when StoreDesk doesn't cover all of it.
 * Only days the Odoo store data also covers count (up to its last bill), so a
 * newer StoreDesk day without its bills loaded yet can't make conversion drop.
 */
function visitorsBetween(start: string, end: string): { count: number; note: string } {
  if (!visitorsInfo.ok) return { count: 0, note: visitorsInfo.error ? `StoreDesk not reachable — ${visitorsInfo.error}` : 'StoreDesk not reachable' };
  const lastBill = bills.reduce((m, b) => (b.date > m ? b.date : m), '');
  const upTo = lastBill && lastBill < end ? lastBill : end;
  let count = 0, later = 0;
  for (const [day, n] of Object.entries(visitorsDaily)) {
    if (day < start || day > end) continue;
    if (day <= upTo) count += n; else later += n;
  }
  const from = start === '0000-00-00' ? dataMin || start : start;
  const note = visitorsInfo.first && from < visitorsInfo.first && from <= (end < todayYmd() ? end : todayYmd())
    ? `StoreDesk feedback starts ${niceDay(visitorsInfo.first)} — before that only customers with a bill count`
    : '';
  const tail = later ? `${later} later StoreDesk non-buyers wait for the Odoo bills after ${niceDay(lastBill)}` : '';
  return { count, note: [note, tail].filter(Boolean).join(' · ') };
}
export function getVisitorsInfo(): VisitorsInfo { return { ...visitorsInfo }; }

// ---------------------------------------------------------------------------
// KPIs
// ---------------------------------------------------------------------------

export interface StoreKpis {
  revenue: number;
  orders: number;
  allBills: number;
  visiting: number;
  visitors: number;
  withBill: number;
  visitorsApplied: boolean;
  /** Why the non-buyer number may be short (StoreDesk starts later / not reachable) */
  visitorsNote: string;
  purchasers: number;
  conversion: number;
  aov: number;
  repeatRate: number;
  repeatCustomers: number;
  saleBuyers: number;
  /** Average hours until a repeat customer comes back (between two of their visits) */
  visitAgainHours: number;
  visitGaps: number;
  /** Average hours between two purchases in the store (one sale bill to the next) */
  purchaseGapHours: number;
  exchange: { bills: number; pieces: number; soldPieces: number; returnedPieces: number; value: number; sold: number; returned: number };
  returns: { bills: number; pieces: number; value: number };
}

export function computeStoreKpis(f: StoreFilters): StoreKpis {
  const all = filterBills(f);
  const counted = revenueBills(f, all);
  const revenue = counted.reduce((s, b) => s + b.net, 0);
  const orders = counted.length;
  const { start, end } = storePeriod(f);

  // Visiting customers = customers who came in and did not buy (StoreDesk feedback)
  // + every customer with a bill. Non-buyers can't be split by product / bill /
  // customer, so they are added only when the date is the only filter.
  const onlyDates = !STORE_FILTER_FIELDS.some((x) => on(f[x.key] as string))
    && !f.state && !f.city && !f.orderId && !f.price && !f.weekday && !f.hour;
  const vis = onlyDates ? visitorsBetween(start, end) : { count: 0, note: '' };
  const withBill = new Set(all.filter((b) => b.custKey).map((b) => b.custKey)).size;
  const purchasers = new Set(counted.filter((b) => b.custKey && b.type !== 'Return').map((b) => b.custKey)).size;
  const visiting = vis.count + withBill;

  // Repeat customers: Sale bills only, by name, purchases on different days (up to the period end)
  const saleBuyers = [...new Set(all.filter((b) => b.type === 'Sale' && b.custKey).map((b) => b.custKey))];
  const visits = customerVisits();
  let repeatCustomers = 0, gapSum = 0, gaps = 0;
  for (const k of saleBuyers) {
    const v = (visits.get(k) ?? []).filter((x) => x.date <= end);
    if (v.length < 2) continue;
    repeatCustomers++;
    for (let i = 1; i < v.length; i++) {
      if (v[i].date < start) continue;   // the visit back must be in the period
      gapSum += v[i].t - v[i - 1].t;
      gaps++;
    }
  }
  // Time between two purchases: from one sale bill to the next (any customer)
  const times = counted.filter((b) => b.type !== 'Return').map((b) => billHours(b.date, b.hour)).sort((a, b) => a - b);
  const purchaseGapHours = times.length > 1 ? (times[times.length - 1] - times[0]) / (times.length - 1) : 0;

  const ex = all.filter((b) => b.type === 'Sale + Return');
  const rt = all.filter((b) => b.type === 'Return');
  return {
    revenue, orders, allBills: all.length,
    visiting, visitors: vis.count, withBill, visitorsApplied: onlyDates, visitorsNote: vis.note,
    purchasers, conversion: visiting > 0 ? (purchasers / visiting) * 100 : 0,
    aov: orders > 0 ? revenue / orders : 0,
    repeatRate: saleBuyers.length ? (repeatCustomers / saleBuyers.length) * 100 : 0,
    repeatCustomers, saleBuyers: saleBuyers.length,
    visitAgainHours: gaps ? gapSum / gaps : 0, visitGaps: gaps,
    purchaseGapHours,
    exchange: {
      bills: ex.length,
      soldPieces: ex.reduce((s, b) => s + b.saleQty, 0),
      returnedPieces: ex.reduce((s, b) => s + b.returnQty, 0),
      pieces: ex.reduce((s, b) => s + b.saleQty + b.returnQty, 0),
      value: ex.reduce((s, b) => s + b.net, 0),
      sold: ex.reduce((s, b) => s + b.saleAmt, 0),
      returned: ex.reduce((s, b) => s + b.returnAmt, 0),
    },
    returns: { bills: rt.length, pieces: rt.reduce((s, b) => s + b.returnQty, 0), value: rt.reduce((s, b) => s + b.returnAmt, 0) },
  };
}

// ---------------------------------------------------------------------------
// Charts
// ---------------------------------------------------------------------------

/** Revenue / bills per day (per hour for Today / Yesterday). Return bills left out. */
export function computeStoreTimeSeries(f: StoreFilters): TimeSeriesPoint[] {
  const counted = revenueBills(f, filterBills(f));
  const short = f.dateRange === 'today' || f.dateRange === 'yesterday';
  const monthView = f.dateRange === 'this_month' || f.dateRange === 'last_month';
  const m = new Map<string, TimeSeriesPoint>();
  for (const b of counted) {
    let key: string, label: string, date: string | undefined;
    if (short) {
      key = String(b.hour ?? 0).padStart(2, '0');
      label = `${key}:00`;
    } else {
      key = b.date;
      date = b.date;
      const d = new Date(`${b.date}T00:00:00`);
      label = monthView ? `${d.getDate()}` : `${d.toLocaleString('en-US', { month: 'short' })} ${d.getDate()}`;
    }
    const e = m.get(key) ?? { label, date, revenue: 0, orders: 0 };
    e.revenue += b.net;
    e.orders += 1;
    m.set(key, e);
  }
  return [...m.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([, v]) => v);
}

/** Bills per type (pipeline). */
export function computeBillPipeline(f: StoreFilters): { status: BillStage; count: number }[] {
  const all = filterBills(f);
  return BILL_STAGES.map((t) => ({ status: t, count: all.filter((b) => b.stage === t).length }));
}

export type StoreDim = 'category' | 'collection' | 'brand' | 'gender' | 'vendor' | 'store';

/** Units / revenue / bills per value of a product field (sold lines). */
export function computeStoreUnitsBy(f: StoreFilters, dim: StoreDim): UnitsDatum[] {
  const m = new Map<string, { units: number; revenue: number; orders: Set<string> }>();
  for (const l of soldLines(f)) {
    const k = l[dim] || 'Unmapped';
    let e = m.get(k);
    if (!e) { e = { units: 0, revenue: 0, orders: new Set() }; m.set(k, e); }
    e.units += l.qty;
    e.revenue += l.amount;
    e.orders.add(l.billId);
  }
  return [...m.entries()]
    .map(([name, e]) => ({ name, units: e.units, revenue: e.revenue, orders: e.orders.size }))
    .sort((a, b) => b.units - a.units || b.revenue - a.revenue);
}

/** Revenue per product field, biggest first (By Category / By Collection). */
export function computeStoreRevenueBy(f: StoreFilters, dim: StoreDim): { name: string; revenue: number; orders: number }[] {
  return computeStoreUnitsBy(f, dim).map((u) => ({ name: u.name, revenue: u.revenue, orders: u.orders }))
    .sort((a, b) => b.revenue - a.revenue);
}

/** Bills and revenue per store (Return bills left out). */
export function computeStoreStoreStats(f: StoreFilters): { name: string; orders: number; revenue: number }[] {
  const m = new Map<string, { orders: number; revenue: number }>();
  for (const b of revenueBills(f, filterBills(f))) {
    const e = m.get(b.store) ?? { orders: 0, revenue: 0 };
    e.orders += 1;
    e.revenue += b.net;
    m.set(b.store, e);
  }
  return [...m.entries()].map(([name, e]) => ({ name, ...e })).sort((a, b) => b.revenue - a.revenue);
}

/** Bills with a product line, each counted once. */
export function countStoreLineBills(f: StoreFilters): number {
  return new Set(soldLines(f).map((l) => l.billId)).size;
}

export function computeStoreVendorStats(f: StoreFilters): VendorStat[] {
  const m = new Map<string, { orders: Set<string>; revenue: number; units: number; skus: Set<string> }>();
  for (const l of soldLines(f)) {
    let e = m.get(l.vendor);
    if (!e) { e = { orders: new Set(), revenue: 0, units: 0, skus: new Set() }; m.set(l.vendor, e); }
    e.orders.add(l.billId);
    e.revenue += l.amount;
    e.units += l.qty;
    if (l.sku) e.skus.add(l.sku);
  }
  return [...m.entries()]
    .map(([name, e]) => ({ name, orders: e.orders.size, revenue: e.revenue, units: e.units, products: e.skus.size }))
    .sort((a, b) => b.revenue - a.revenue || b.orders - a.orders);
}

/** Sales per weekday and per hour of the bill (Return bills left out). Each chart ignores its own click. */
export interface DayOrHour { label: string; key: string; revenue: number; orders: number }
export function computeSalesByDay(f: StoreFilters): DayOrHour[] {
  const m = new Map(WEEKDAYS.map((d) => [d, { label: d, key: d, revenue: 0, orders: 0 }]));
  for (const b of revenueBills(f, filterBills(f, ['weekday']))) {
    const e = m.get(weekdayOf(b.date))!;
    e.revenue += b.net;
    e.orders += 1;
  }
  return [...m.values()];
}
export function computeSalesByTime(f: StoreFilters): { hours: DayOrHour[]; noTime: number } {
  const m = new Map<number, DayOrHour>();
  let noTime = 0;
  for (const b of revenueBills(f, filterBills(f, ['hour']))) {
    if (b.hour == null) { noTime++; continue; }
    const h = b.hour;
    const e = m.get(h) ?? { label: `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'am' : 'pm'}`, key: String(h), revenue: 0, orders: 0 };
    e.revenue += b.net;
    e.orders += 1;
    m.set(h, e);
  }
  const hs = [...m.keys()].sort((a, b) => a - b);
  const out: DayOrHour[] = [];
  if (hs.length) for (let h = hs[0]; h <= hs[hs.length - 1]; h++) {
    out.push(m.get(h) ?? { label: `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'am' : 'pm'}`, key: String(h), revenue: 0, orders: 0 });
  }
  return { hours: out, noTime };
}

/** Sales by weekday × hour (Return bills left out). */
export interface DayHourCell { weekday: string; hour: number; revenue: number; orders: number }
export function computeDayHour(f: StoreFilters): { cells: DayHourCell[]; noTime: number } {
  // Its own clicks (weekday / hour) don't hide the rest of the grid
  const counted = revenueBills(f, filterBills(f, ['weekday', 'hour']));
  const m = new Map<string, DayHourCell>();
  let noTime = 0;
  for (const b of counted) {
    if (b.hour == null) { noTime++; continue; }
    const wd = weekdayOf(b.date);
    const k = `${wd}|${b.hour}`;
    const e = m.get(k) ?? { weekday: wd, hour: b.hour, revenue: 0, orders: 0 };
    e.revenue += b.net;
    e.orders += 1;
    m.set(k, e);
  }
  return { cells: [...m.values()], noTime };
}

/**
 * Price heatmap: one item per product line of the filtered bills (every filter
 * except price). v = [pieces sold, revenue, pieces returned]; base = pieces sold.
 */
export function computeStorePriceHeat(f: StoreFilters): HeatItem[] {
  const all = filterBills(f, ['price']);
  const counted = new Set(revenueBills(f, all).map((b) => b.id));
  const ids = new Set(all.map((b) => b.id));
  const out: HeatItem[] = [];
  for (const l of lines) {
    if (!ids.has(l.billId) || !lineMatches(l, f, true) || l.qty <= 0) continue;
    const dims = { category: l.category, collection: l.collection, brand: l.brand, store: l.store, vendor: l.vendor };
    if (!l.isReturn) {
      const ok = counted.has(l.billId);
      out.push({ dims, price: l.price, v: [ok ? l.qty : 0, ok ? l.amount : 0, 0], base: l.qty });
    } else {
      out.push({ dims, price: l.price, v: [0, 0, l.qty], base: 0 });
    }
  }
  return out;
}

/** India map: one row per bill (all filters except state / city). v = [bills, revenue, pieces, bills with a return]. */
export function computeStoreMapRows(f: StoreFilters): { rows: MapRow[]; byStore: boolean } {
  const all = filterBills(f, ['state', 'city']);
  let byStore = false;
  const rows = all.map((b) => {
    const loc = billLocation(b);
    if (!loc.byCustomer) byStore = true;
    const counted = b.type !== 'Return' || on(f.billType);
    return {
      state: loc.state, city: loc.city, pincode: loc.pincode,
      v: [counted ? 1 : 0, counted ? b.net : 0, counted ? b.saleQty : 0, b.type !== 'Sale' ? 1 : 0],
      base: 1,
    };
  });
  return { rows, byStore };
}

/** Every bill for these filters (all types) and every product line on them (sale + return), for Export Excel. */
export function storeExportData(f: StoreFilters): { bills: StoreBill[]; lines: StoreLine[] } {
  const bs = recentBills(f);
  const out: StoreLine[] = [];
  for (const b of bs) out.push(...(linesByBill.get(b.id) ?? []));
  return { bills: bs, lines: out };
}

/** Bills by salesperson (Sales Person Performance), fully returned bills left out. */
export function computeSalespersonStats(f: StoreFilters): { name: string; orders: number; revenue: number }[] {
  const m = new Map<string, { name: string; orders: number; revenue: number }>();
  for (const b of revenueBills(f, filterBills(f, ['salesperson']))) {
    const e = m.get(b.salesperson) ?? { name: b.salesperson, orders: 0, revenue: 0 };
    e.orders += 1; e.revenue += b.net;
    m.set(b.salesperson, e);
  }
  return [...m.values()].sort((a, b) => b.orders - a.orders || b.revenue - a.revenue);
}

/** Bills by customer state / city (Orders by State / City), fully returned bills left out. */
export function computeStoreGeo(f: StoreFilters, dim: 'state' | 'city'): { name: string; orders: number; revenue: number }[] {
  const m = new Map<string, { name: string; orders: number; revenue: number }>();
  for (const b of revenueBills(f, filterBills(f, [dim]))) {
    const loc = billLocation(b);
    const k = (dim === 'state' ? loc.state : loc.city) || 'Unknown';
    const e = m.get(k) ?? { name: k, orders: 0, revenue: 0 };
    e.orders += 1; e.revenue += b.net;
    m.set(k, e);
  }
  return [...m.values()].sort((a, b) => b.orders - a.orders).slice(0, 8);
}

/** Bills for the Recent Orders table (every bill type), newest first. */
export function recentBills(f: StoreFilters): StoreBill[] {
  return [...filterBills(f)].sort((a, b) => (a.date === b.date ? (b.hour ?? 0) - (a.hour ?? 0) : a.date < b.date ? 1 : -1));
}

// ---------------------------------------------------------------------------
// Product (picture) page and product list
// ---------------------------------------------------------------------------

export function buildStoreGallery(f: StoreFilters): SkuGalleryData {
  const m = new Map<string, { name: string; category: string; collection: string; qty: number; revenue: number; orders: Set<string>; last: string; vendor: string; gender: string }>();
  for (const l of soldLines(f)) {
    if (!l.sku) continue;
    let e = m.get(l.sku);
    if (!e) {
      e = { name: l.name, category: l.category, collection: l.collection, qty: 0, revenue: 0, orders: new Set(), last: l.date, vendor: l.vendor, gender: l.gender };
      m.set(l.sku, e);
    }
    e.qty += l.qty;
    e.revenue += l.amount;
    e.orders.add(l.billId);
    if (l.date > e.last) e.last = l.date;
  }
  const items: GalleryItem[] = [...m.entries()].map(([sku, e]) => {
    const img = getSkuImage(sku);
    return {
      sku, name: e.name, vendor: e.vendor, gender: e.gender, onlineTitle: img?.title || null,
      category: e.category, collection: e.collection, qty: e.qty, revenue: e.revenue, orders: e.orders.size,
      lastSold: e.last, image: img?.image || null, productUrl: img?.url || null,
    };
  }).sort((a, b) => b.qty - a.qty || b.revenue - a.revenue);
  return {
    items,
    totalQty: items.reduce((s, i) => s + i.qty, 0),
    totalRevenue: items.reduce((s, i) => s + i.revenue, 0),
    imagesFound: items.filter((i) => i.image).length,
  };
}

/** Months (YYYY-MM) each SKU sold in the store, and the bills, for these filters (same lines as the gallery). */
export function storeSaleMonths(f: StoreFilters): { months: Map<string, Set<string>>; bills: number } {
  const months = new Map<string, Set<string>>();
  const ids = new Set<string>();
  for (const l of soldLines(f)) {
    if (!l.sku) continue;
    ids.add(l.billId);
    const ym = (l.date || '').slice(0, 7);
    if (!ym || l.isReturn || l.qty <= 0) continue;
    const k = l.sku.trim().toUpperCase();
    const m = months.get(k);
    if (m) m.add(ym); else months.set(k, new Set([ym]));
  }
  return { months, bills: ids.size };
}

/** Options for the filter panel / tiles (from the loaded data). */
export function storeFilterOptions(): Record<string, string[]> {
  const u = (xs: string[]) => ['All', ...[...new Set(xs.filter(Boolean))].sort((a, b) => a.localeCompare(b))];
  return {
    store: u(bills.map((b) => b.store)),
    category: u(lines.map((l) => l.category)),
    collection: u(lines.map((l) => l.collection)),
    brand: u(lines.map((l) => l.brand)),
    gender: u(lines.map((l) => l.gender)),
    vendor: u(lines.map((l) => l.vendor)),
    billType: ['All', ...BILL_STAGES],
    salesperson: u(bills.map((b) => b.salesperson)),
    customerType: ['All', 'New', 'Repeat'],
  };
}

/** Search box: bills whose ID or customer name contains the text. */
export function searchStoreBills(query: string, limit = 8): { bill: StoreBill; matchedOn: string }[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  // digits of a phone number typed with or without +91 / spaces
  const qd = /^[\d\s+()-]+$/.test(q) ? q.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '') : '';
  const hits: { bill: StoreBill; matchedOn: string; rank: number }[] = [];
  for (const b of bills) {
    const id = b.id.toLowerCase(), cust = b.customer.toLowerCase();
    if (id.includes(q)) hits.push({ bill: b, matchedOn: 'Bill ID', rank: id === q ? 0 : id.startsWith(q) ? 1 : 2 });
    else if (cust.includes(q)) hits.push({ bill: b, matchedOn: 'Customer', rank: cust.startsWith(q) ? 3 : 4 });
    else if (qd.length >= 5 && b.phone.replace(/\D/g, '').includes(qd)) hits.push({ bill: b, matchedOn: 'Phone', rank: 5 });
    else if (q.length >= 3 && b.email.includes(q)) hits.push({ bill: b, matchedOn: 'Email', rank: 5 });
  }
  hits.sort((a, b) => a.rank - b.rank || (a.bill.date < b.bill.date ? 1 : -1));
  return hits.slice(0, limit);
}

export function getStoreBill(id: string): StoreBill | undefined {
  return billById.get(id);
}

/** Every product line of one store bill (sale and return lines). */
export function getStoreBillLines(id: string): StoreLine[] {
  return linesByBill.get(id) ?? [];
}
/** Every store bill (for the universal search and the calendar). */
export function getAllStoreBills(): StoreBill[] {
  return bills;
}
/** Every store product line (for the universal search). */
export function getAllStoreLines(): StoreLine[] {
  return lines;
}
