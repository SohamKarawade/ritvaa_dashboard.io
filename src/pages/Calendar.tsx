import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { round, useExportTable } from '@/lib/excelExport';
import {
  CalendarDays, ChevronDown, Check, Search, X, Images, Loader2,
  ShoppingBag, BadgeCheck, Send, PackageCheck, XCircle, Undo2, Warehouse, Users, Receipt, IndianRupee, ArrowLeftRight,
} from 'lucide-react';
import type { Filters, Order } from '@/lib/types';
import { getFilteredOrders, getProductFilterOptions, buildSkuGalleryForOrders } from '@/lib/analytics';
import { filterOptions } from '@/lib/filterOptions';
import { isRtoOnTheWay } from '@/lib/delivery';
import { chartClickHandler } from '@/lib/clickIntent';
import { formatCurrency, formatNumber } from '@/lib/format';
import { OrdersTable } from '@/components/OrdersTable';
import { SkuGallery } from '@/components/SkuGallery';
import { RecordPage, type RecordRef } from '@/components/RecordPage';
import { filterBills, storeFilterOptions, STORE_FILTER_FIELDS, type StoreBill, type StoreFilters } from '@/lib/storeData';

// ---------------------------------------------------------------------------
//  One Calendar for Ritvaa HO (online orders) and Store (bills), picked with
//  the slider at the top. Months run down the page like an archive: scroll up
//  for earlier months, down for later ones. One tile per day with the count of
//  the chosen event. Click a day for its orders, double-click (online) for the
//  product images.
// ---------------------------------------------------------------------------

type EventKey = 'received' | 'confirmed' | 'dispatched' | 'delivered' | 'cancelled' | 'rto' | 'rto_back';

const RAMPS = {
  violet: ['#f5f3ff', '#ede9fe', '#ddd6fe', '#c4b5fd', '#a78bfa', '#8b5cf6', '#7c3aed', '#6d28d9', '#4c1d95'],
  sky: ['#f0f9ff', '#e0f2fe', '#bae6fd', '#7dd3fc', '#38bdf8', '#0ea5e9', '#0284c7', '#0369a1', '#0c4a6e'],
  indigo: ['#eef2ff', '#e0e7ff', '#c7d2fe', '#a5b4fc', '#818cf8', '#6366f1', '#4f46e5', '#4338ca', '#312e81'],
  emerald: ['#ecfdf5', '#d1fae5', '#a7f3d0', '#6ee7b7', '#34d399', '#10b981', '#059669', '#047857', '#064e3b'],
  amber: ['#fffbeb', '#fef3c7', '#fde68a', '#fcd34d', '#fbbf24', '#f59e0b', '#d97706', '#b45309', '#78350f'],
  rose: ['#fff1f2', '#ffe4e6', '#fecdd3', '#fda4af', '#fb7185', '#f43f5e', '#e11d48', '#be123c', '#881337'],
  pink: ['#fdf2f8', '#fce7f3', '#fbcfe8', '#f9a8d4', '#f472b6', '#ec4899', '#db2777', '#be185d', '#831843'],
};
type RampKey = keyof typeof RAMPS;

const EVENTS: { key: EventKey; label: string; short: string; ramp: RampKey; icon: typeof ShoppingBag; note: string }[] = [
  { key: 'received', label: 'Orders received', short: 'orders', ramp: 'violet', icon: ShoppingBag, note: 'every order, on its order date' },
  { key: 'confirmed', label: 'Confirmed', short: 'confirmed', ramp: 'sky', icon: BadgeCheck, note: 'orders that were confirmed (not pending / cancelled), on the order date' },
  { key: 'dispatched', label: 'Dispatched', short: 'dispatched', ramp: 'indigo', icon: Send, note: 'orders handed to a courier (in transit, delivered or RTO), on the dispatched date (order date if blank)' },
  { key: 'delivered', label: 'Delivered', short: 'delivered', ramp: 'emerald', icon: PackageCheck, note: 'on the delivered date' },
  { key: 'cancelled', label: 'Cancelled', short: 'cancelled', ramp: 'amber', icon: XCircle, note: 'on the order date' },
  { key: 'rto', label: 'RTO', short: 'RTO', ramp: 'rose', icon: Undo2, note: 'all RTO orders, on the RTO date (order date if blank)' },
  { key: 'rto_back', label: 'RTO delivered', short: 'back at warehouse', ramp: 'pink', icon: Warehouse, note: 'RTO orders already returned to the warehouse, on the RTO date' },
];

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
/** "2026-10-09…" or any date text -> "2026-10-09" (null if unreadable). */
function toYmd(s: string | null | undefined): string | null {
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : ymd(d);
}

const CONFIRMED = new Set(['confirmed', 'in_transit', 'delivered', 'rto', 'returned']);
const SHIPPED = new Set(['in_transit', 'delivered', 'rto', 'returned']);

/** The day an order counts on for an event (null = not part of that event). */
function eventDay(o: Order, ev: EventKey): string | null {
  const placed = toYmd(o.date);
  const closed = toYmd(o.deliveredDate) ?? placed;
  switch (ev) {
    case 'received': return placed;
    case 'confirmed': return CONFIRMED.has(o.status) ? placed : null;
    case 'dispatched': return SHIPPED.has(o.status) ? toYmd(o.details?.dispatchedDate) ?? placed : null;
    case 'delivered': return o.status === 'delivered' ? closed : null;
    case 'cancelled': return o.status === 'cancelled' ? closed : null;
    case 'rto': return o.status === 'rto' ? closed : null;
    case 'rto_back': return o.status === 'rto' && !isRtoOnTheWay(o) ? closed : null;
  }
}

function rampColor(stops: string[], t: number): [number, number, number] {
  const x = Math.max(0, Math.min(1, t)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  const f = x - i;
  const a = parseInt(stops[i].slice(1), 16), b = parseInt(stops[i + 1].slice(1), 16);
  const ca = [(a >> 16) & 255, (a >> 8) & 255, a & 255], cb = [(b >> 16) & 255, (b >> 8) & 255, b & 255];
  return ca.map((v, j) => Math.round(v + (cb[j] - v) * f)) as [number, number, number];
}
function isDark([r, g, b]: [number, number, number]): boolean {
  const lin = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b) < 0.33;
}

// ---- filter tiles ----------------------------------------------------------

type TileKey = 'category' | 'collection' | 'brand' | 'vendor' | 'gender' | 'channel' | 'paymentMode' | 'deliveryPartner';

export function FilterTile({ label, value, options, onChange }: { label: string; value: string; options: string[]; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  const on = value && value !== 'All';
  const shown = options.filter((o) => !q || o.toLowerCase().includes(q.toLowerCase()));
  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => { setOpen((v) => !v); setQ(''); }}
        className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-all ${
          on
            ? 'border-transparent bg-gradient-to-r from-brand-500 to-accent-500 text-white shadow-glow'
            : 'border-ink-200 bg-white/70 hover:border-brand-400/60 dark:border-white/10 dark:bg-white/[0.04]'
        }`}
      >
        <span className="min-w-0">
          <span className={`block text-[10px] font-semibold uppercase tracking-wider ${on ? 'text-white/80' : 'text-ink-400 dark:text-white/40'}`}>{label}</span>
          <span className={`block truncate text-xs font-semibold ${on ? 'text-white' : 'text-ink-800 dark:text-white/85'}`}>{value || 'All'}</span>
        </span>
        {on ? (
          <X className="h-3.5 w-3.5 shrink-0 text-white/90" onClick={(e) => { e.stopPropagation(); onChange('All'); setOpen(false); }} />
        ) : (
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-ink-400 dark:text-white/40" />
        )}
      </button>
      {open && (
        <div className="absolute left-0 top-full z-40 mt-1.5 w-60 rounded-xl border border-ink-200 bg-white p-1.5 shadow-2xl animate-fade-in dark:border-white/10 dark:bg-slate-900">
          {options.length > 8 && (
            <div className="relative mb-1">
              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
              <input
                autoFocus
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={`Search ${label.toLowerCase()}…`}
                className="w-full rounded-lg border border-ink-200 bg-ink-50 py-1.5 pl-8 pr-2 text-xs text-ink-900 focus:outline-none focus:ring-2 focus:ring-brand-400/60 dark:border-white/10 dark:bg-white/5 dark:text-white"
              />
            </div>
          )}
          <div className="max-h-64 overflow-y-auto scrollbar-thin">
            {shown.map((o) => (
              <button
                key={o}
                onClick={() => { onChange(o); setOpen(false); }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs text-ink-700 hover:bg-ink-100 dark:text-white/80 dark:hover:bg-white/10"
              >
                <span className="truncate">{o}</span>
                {o === (value || 'All') && <Check className="h-3.5 w-3.5 shrink-0 text-brand-500" />}
              </button>
            ))}
            {shown.length === 0 && <p className="px-2.5 py-2 text-xs text-ink-400">No match</p>}
          </div>
        </div>
      )}
    </div>
  );
}

// ---- store events ----------------------------------------------------------

type StoreEventKey = 'customers' | 'orders' | 'revenue' | 'replace' | 'return';
interface CalEvent { key: string; label: string; short: string; ramp: RampKey; icon: typeof ShoppingBag; note: string }
const STORE_EVENTS: (CalEvent & { key: StoreEventKey })[] = [
  { key: 'customers', label: 'Purchasing customers', short: 'customers', ramp: 'emerald', icon: Users, note: 'different customers who bought something that day (month: different customers in the month)' },
  { key: 'orders', label: 'Total bills', short: 'bills', ramp: 'violet', icon: Receipt, note: 'every bill, on its bill date' },
  { key: 'revenue', label: 'Net revenue', short: 'net', ramp: 'sky', icon: IndianRupee, note: 'sale minus return amount of the bills of that day' },
  { key: 'replace', label: 'Replace (Sale + Return)', short: 'replace', ramp: 'amber', icon: ArrowLeftRight, note: 'Sale + Return bills, on the bill date' },
  { key: 'return', label: 'Return', short: 'returns', ramp: 'rose', icon: Undo2, note: 'Return bills, on the bill date' },
];
function storeEventDay(b: StoreBill, ev: StoreEventKey): string | null {
  switch (ev) {
    case 'customers': return b.type !== 'Return' && b.custKey ? b.date : null;
    case 'orders': case 'revenue': return b.date;
    case 'replace': return b.type === 'Sale + Return' ? b.date : null;
    case 'return': return b.type === 'Return' ? b.date : null;
  }
}

type Item = Order | StoreBill;
const sum = (xs: number[]) => xs.reduce((s, v) => s + v, 0);
const addMonth = (m: string, n: number) => { const d = new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1 + n, 1); return ymd(d).slice(0, 7); };
const monthName = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
const prettyDate = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

// ---------------------------------------------------------------------------

interface CalendarProps {
  /** Ritvaa HO (online orders) or Store (bills) — the slider above the page. */
  side: 'ho' | 'store';
  filters: Filters;
  /** Changes the dashboard's filters (the tiles at the top are the same filters as the Filters panel). */
  onFiltersChange: (f: Filters) => void;
  storeFilters: StoreFilters;
  onStoreFiltersChange: (f: StoreFilters) => void;
  storeReady: boolean;
  storeLoading: boolean;
}

export function Calendar(props: CalendarProps) {
  if (props.side === 'store' && !props.storeReady) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-24 text-sm text-ink-500 dark:text-white/50">
        {props.storeLoading ? <><Loader2 className="h-7 w-7 animate-spin text-brand-500" /> Loading store bills…</> : 'Store data is not available right now.'}
      </div>
    );
  }
  return <CalendarBody key={props.side} {...props} />;
}

function CalendarBody({ side, filters, onFiltersChange, storeFilters, onStoreFiltersChange }: CalendarProps) {
  const online = side === 'ho';
  const events: CalEvent[] = online ? EVENTS : STORE_EVENTS;
  const [event, setEvent] = useState<string>(events[0].key);
  const [selected, setSelected] = useState<string | null>(null);
  const [gallery, setGallery] = useState<{ ids: string[]; title: string; value: string; note: string } | null>(null);
  const [record, setRecord] = useState<RecordRef | null>(null);
  const ev = events.find((e) => e.key === event) ?? events[0];
  const stops = RAMPS[ev.ramp];
  const today = ymd(new Date());
  const thisMonth = today.slice(0, 7);

  // Every order / bill matching the filters, any date (the calendar picks the dates).
  const onlinePool = useMemo(() => (online ? getFilteredOrders({
    ...filters, dateRange: 'full', customStart: undefined, customEnd: undefined,
    orderId: undefined, deliveryDays: undefined, ageDays: undefined, deliveredStart: undefined, deliveredEnd: undefined,
  }) : []), [online, filters]);
  const storePool = useMemo(() => (online ? [] : filterBills(storeFilters, ['dateRange'])), [online, storeFilters]);

  // Items per day for every event (all dates)
  const byEvent = useMemo(() => {
    const out: Record<string, Map<string, Item[]>> = {};
    for (const e of events) out[e.key] = new Map();
    const add = (k: string, d: string, it: Item) => { const l = out[k].get(d); if (l) l.push(it); else out[k].set(d, [it]); };
    if (online) for (const o of onlinePool) for (const e of EVENTS) { const d = eventDay(o, e.key); if (d) add(e.key, d, o); }
    else for (const b of storePool) for (const e of STORE_EVENTS) { const d = storeEventDay(b, e.key); if (d) add(e.key, d, b); }
    return out;
  }, [online, onlinePool, storePool]); // eslint-disable-line react-hooks/exhaustive-deps

  const measure = (key: string, items: Item[]): number => {
    if (online) return items.length;
    const bs = items as StoreBill[];
    if (key === 'customers') return new Set(bs.map((b) => b.custKey)).size;
    if (key === 'revenue') return sum(bs.map((b) => b.net));
    return bs.length;
  };
  const valueOf = (key: string, items: Item[]): number => {
    if (online) return sum((items as Order[]).map((o) => o.value));
    const bs = items as StoreBill[];
    if (key === 'customers') return sum(bs.map((b) => b.saleAmt));
    if (key === 'return') return sum(bs.map((b) => b.returnAmt));
    return sum(bs.map((b) => b.net));
  };
  const money = (key: string) => !online && key === 'revenue';
  const fmt = (key: string, n: number) => (money(key) ? formatCurrency(n, true) : formatNumber(n));
  const itemsInMonth = (key: string, m: string) => [...byEvent[key].entries()].filter(([d]) => d.startsWith(m)).flatMap(([, l]) => l);

  // ---- months shown (archive scroll) ----
  const dataMonths = useMemo(() => {
    const ms = new Set<string>();
    for (const map of Object.values(byEvent)) for (const d of map.keys()) ms.add(d.slice(0, 7));
    return [...ms].filter((m) => m <= thisMonth).sort();
  }, [byEvent, thisMonth]);
  const minMonth = dataMonths[0] ?? thisMonth;
  const anchor = dataMonths.includes(thisMonth) || !dataMonths.length ? thisMonth : dataMonths[dataMonths.length - 1];
  const [months, setMonths] = useState<string[]>(() => (addMonth(anchor, -1) >= minMonth ? [addMonth(anchor, -1), anchor] : [anchor]));
  const [viewMonth, setViewMonth] = useState(anchor);

  const boxRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const adjust = useRef<{ h: number; t: number } | null>(null);
  const armed = useRef(false);
  const savedTop = useRef<number | null>(null);
  const [boxH, setBoxH] = useState(620);

  // The month area fills the rest of the screen (its own scroll, like an archive)
  useLayoutEffect(() => {
    const fit = () => {
      const b = boxRef.current;
      if (!b) return;
      const top = b.getBoundingClientRect().top + (document.querySelector('main')?.scrollTop ?? 0);
      setBoxH(Math.max(460, window.innerHeight - top - 12));
    };
    fit();
    window.addEventListener('resize', fit);
    const ro = topRef.current ? new ResizeObserver(fit) : null;
    if (ro && topRef.current) ro.observe(topRef.current);
    return () => { window.removeEventListener('resize', fit); ro?.disconnect(); };
  }, [record, gallery]);

  const scrollToMonth = (m: string, smooth = false) => {
    const b = boxRef.current, sec = document.getElementById(`cal-${side}-${m}`);
    if (b && sec) b.scrollTo({ top: b.scrollTop + sec.getBoundingClientRect().top - b.getBoundingClientRect().top, behavior: smooth ? 'smooth' : 'auto' });
  };
  // Start on the latest month
  useLayoutEffect(() => {
    scrollToMonth(anchor);
    const t = setTimeout(() => { armed.current = true; }, 250);
    return () => clearTimeout(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Earlier month added on top: keep the same months where they were on screen
  useLayoutEffect(() => {
    const b = boxRef.current;
    if (b && adjust.current) { b.scrollTop = adjust.current.t + (b.scrollHeight - adjust.current.h); adjust.current = null; }
  }, [months]);
  // Back from an order / the images: same place as before
  useLayoutEffect(() => {
    if (!record && !gallery && savedTop.current != null && boxRef.current) { boxRef.current.scrollTop = savedTop.current; savedTop.current = null; }
  }, [record, gallery]);

  const onScroll = () => {
    const b = boxRef.current;
    if (!b) return;
    // Month in view: the last one whose top has passed the top of the box
    const top = b.getBoundingClientRect().top + 60;
    let inView = months[0];
    for (const m of months) { const sec = document.getElementById(`cal-${side}-${m}`); if (sec && sec.getBoundingClientRect().top <= top) inView = m; }
    if (inView !== viewMonth) setViewMonth(inView);
    if (!armed.current) return;
    if (b.scrollTop < 240 && months[0] > minMonth) {
      adjust.current = { h: b.scrollHeight, t: b.scrollTop };
      setMonths((ms) => (ms[0] > minMonth ? [addMonth(ms[0], -1), ...ms] : ms));
    } else if (b.scrollHeight - b.scrollTop - b.clientHeight < 240 && months[months.length - 1] < thisMonth) {
      setMonths((ms) => (ms[ms.length - 1] < thisMonth ? [...ms, addMonth(ms[ms.length - 1], 1)] : ms));
    }
  };
  const goThisMonth = () => {
    setSelected(null);
    if (months.includes(thisMonth)) { scrollToMonth(thisMonth, true); return; }
    armed.current = false;
    setMonths([addMonth(thisMonth, -1), thisMonth].filter((m) => m >= minMonth || m === thisMonth));
    setTimeout(() => { scrollToMonth(thisMonth); armed.current = true; }, 60);
  };

  const monthDays = (m: string) => {
    const y = Number(m.slice(0, 4)), mo = Number(m.slice(5, 7)) - 1;
    const n = new Date(y, mo + 1, 0).getDate();
    return Array.from({ length: n }, (_, i) => {
      const date = `${m}-${String(i + 1).padStart(2, '0')}`;
      const items = byEvent[ev.key].get(date) ?? [];
      return { date, day: i + 1, wd: (new Date(y, mo, i + 1).getDay() + 6) % 7, items, count: measure(ev.key, items), value: valueOf(ev.key, items) };
    });
  };
  // One colour scale for every month on screen (the same number = the same colour)
  const max = useMemo(() => Math.max(0, ...months.flatMap((m) => monthDays(m).map((d) => d.count))), [months, byEvent, ev.key]); // eslint-disable-line react-hooks/exhaustive-deps
  const viewTotals = events.map((e) => measure(e.key, itemsInMonth(e.key, viewMonth)));

  // Excel export: the month in view, one row per day, every event
  const calRef = useRef<HTMLDivElement>(null);
  useExportTable(monthDays(viewMonth).map((d) => ({
    Date: d.date,
    Day: WEEKDAYS[d.wd],
    ...Object.fromEntries(events.map((e) => [e.label, round(measure(e.key, byEvent[e.key].get(d.date) ?? []))])),
    [`${ev.label} value (₹)`]: round(d.value),
  })), { chart: true, title: `Calendar ${online ? 'Ritvaa HO' : 'Store'} ${monthName(viewMonth)}`, ref: calRef });

  const keep = () => { savedTop.current = boxRef.current?.scrollTop ?? null; };
  const openDay = (d: { date: string; items: Item[] }) => {
    if (!online || !d.items.length) return;
    keep();
    setGallery({ ids: (d.items as Order[]).map((o) => o.id), title: `${ev.label} · ${prettyDate(d.date)}`, value: `${d.items.length} orders`, note: `${ev.label.toLowerCase()} on ${prettyDate(d.date)}` });
  };
  const openRecord = (r: RecordRef) => { keep(); setRecord(r); document.querySelector('main')?.scrollTo({ top: 0 }); };

  // ---- filter tiles ----
  const po = getProductFilterOptions();
  const onlineTiles: { key: TileKey; label: string; options: string[] }[] = [
    { key: 'category', label: 'Category', options: filterOptions.categories },
    { key: 'collection', label: 'Collection', options: filterOptions.collections },
    { key: 'brand', label: 'Brand', options: po.brands.length > 1 ? po.brands : filterOptions.brands },
    { key: 'vendor', label: 'Vendor', options: po.vendors },
    { key: 'gender', label: 'Gender', options: po.genders },
    { key: 'channel', label: 'Channel', options: filterOptions.channels },
    { key: 'paymentMode', label: 'Payment', options: filterOptions.paymentModes },
    { key: 'deliveryPartner', label: 'Courier', options: filterOptions.deliveryPartners },
  ];
  const so = useMemo(() => (online ? {} : storeFilterOptions()), [online]);
  const tiles = online
    ? onlineTiles.map((t) => ({ key: t.key as string, label: t.label, options: t.options, value: (filters[t.key] as string) ?? 'All' }))
    : STORE_FILTER_FIELDS.map((f) => ({ key: f.key as string, label: f.label, options: so[f.key as string] ?? ['All'], value: (storeFilters[f.key] as string) ?? 'All' }));
  const setTile = (key: string, v: string) => {
    setSelected(null);
    if (online) onFiltersChange({ ...filters, [key]: v } as Filters);
    else onStoreFiltersChange({ ...storeFilters, [key]: v } as StoreFilters);
  };
  const anyTile = tiles.some((t) => t.value !== 'All');
  const clearTiles = () => {
    const blank = Object.fromEntries(tiles.map((t) => [t.key, 'All']));
    if (online) onFiltersChange({ ...filters, ...blank } as Filters);
    else onStoreFiltersChange({ ...storeFilters, ...blank } as StoreFilters);
  };

  // ---- pages over the calendar ----
  const galleryData = useMemo(() => (gallery ? buildSkuGalleryForOrders(gallery.ids, filters) : null), [gallery, filters]);
  if (record) return <RecordPage rec={record} onBack={() => setRecord(null)} onOpen={setRecord} backLabel="Back to Calendar" />;
  if (gallery && galleryData) {
    return (
      <div className="px-3 py-4 sm:px-6 sm:py-6">
        <SkuGallery title={gallery.title} value={gallery.value} note={gallery.note} gallery={galleryData}
          periodLabel={monthName(viewMonth)} onBack={() => setGallery(null)} backLabel="Back to Calendar" />
      </div>
    );
  }

  return (
    <div ref={calRef} className="px-3 pb-2 sm:px-6">
      <div ref={topRef} className="space-y-3 pb-3">
        {/* ===== Filter tiles ===== */}
        <div className="glass-card rounded-2xl p-3 animate-fade-in-up">
          <div className={`grid grid-cols-2 gap-2 sm:grid-cols-4 ${online ? 'xl:grid-cols-8' : 'xl:grid-cols-9'}`}>
            {tiles.map((t) => <FilterTile key={t.key} label={t.label} value={t.value} options={t.options} onChange={(v) => setTile(t.key, v)} />)}
          </div>
          {anyTile && <button onClick={clearTiles} className="mt-2 text-xs font-semibold text-rose-500 hover:text-rose-600">Clear these filters</button>}
        </div>

        {/* ===== What to count (totals of the month in view) ===== */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl text-white shadow-md" style={{ background: `linear-gradient(135deg, ${stops[5]}, ${stops[7]})` }}>
              <CalendarDays className="h-4.5 w-4.5" />
            </div>
            <div>
              <p className="font-display text-lg font-bold leading-tight text-ink-900 dark:text-white">{monthName(viewMonth)}</p>
              <p className="text-[11px] text-ink-500 dark:text-white/50">Scroll up for earlier months, down for later ones</p>
            </div>
          </div>
          {viewMonth !== thisMonth && (
            <button onClick={goThisMonth} className="rounded-lg border border-ink-200 px-3 py-1.5 text-xs font-semibold text-ink-600 hover:border-brand-400 dark:border-white/15 dark:text-white/70">This month</button>
          )}
        </div>
        <div className={`grid grid-cols-2 gap-2 sm:grid-cols-3 ${online ? 'lg:grid-cols-4 xl:grid-cols-7' : 'lg:grid-cols-5'}`}>
          {events.map((e, i) => {
            const on = e.key === ev.key;
            const r = RAMPS[e.ramp];
            return (
              <button key={e.key} onClick={() => setEvent(e.key)} title={`Counts ${e.note}`}
                className={`group relative overflow-hidden rounded-2xl border px-3.5 py-3 text-left transition-all ${on ? 'border-transparent text-white shadow-lg' : 'border-ink-200 bg-white/70 hover:-translate-y-0.5 dark:border-white/10 dark:bg-white/[0.04]'}`}
                style={on ? { background: `linear-gradient(135deg, ${r[5]}, ${r[7]})`, boxShadow: `0 10px 24px -12px ${r[6]}` } : undefined}>
                <div className="flex items-center gap-1.5">
                  <e.icon className="h-4 w-4 shrink-0" style={{ color: on ? '#fff' : r[6] }} />
                  <span className={`truncate text-xs font-semibold ${on ? 'text-white/90' : 'text-ink-600 dark:text-white/70'}`}>{e.label}</span>
                </div>
                <p className={`mt-1 text-[26px] font-bold leading-tight tabular-nums ${on ? 'text-white' : 'text-ink-900 dark:text-white'}`}>{fmt(e.key, viewTotals[i])}</p>
                {!on && <span className="absolute bottom-0 left-0 h-0.5 w-full" style={{ background: r[5] }} />}
              </button>
            );
          })}
        </div>
      </div>

      {/* ===== Months (archive scroll) ===== */}
      <div ref={boxRef} onScroll={onScroll} className="glass-card overflow-y-auto overscroll-contain rounded-2xl scrollbar-thin" style={{ height: boxH }}>
        {months[0] > minMonth && <p className="py-3 text-center text-[11px] text-ink-400 dark:text-white/40">Scroll up for {monthName(addMonth(months[0], -1))}</p>}
        {months.map((m) => {
          const days = monthDays(m);
          const total = online ? sum(days.map((d) => d.count)) : measure(ev.key, days.flatMap((d) => d.items));
          const value = sum(days.map((d) => d.value));
          const past = days.filter((d) => d.date <= today).length || days.length;
          const best = [...days].sort((a, b) => b.count - a.count || b.value - a.value)[0];
          const lead = days[0]?.wd ?? 0;
          const sel = selected?.startsWith(m) ? days.find((d) => d.date === selected) ?? null : null;
          return (
            <section key={m} id={`cal-${side}-${m}`} className="px-3 pb-6 sm:px-4">
              {/* Month header stays on top while its days scroll */}
              <div className="sticky top-0 z-10 -mx-3 mb-3 border-b border-ink-200/70 bg-white/90 px-3 py-3 backdrop-blur-md dark:border-white/10 dark:bg-slate-900/90 sm:-mx-4 sm:px-4">
                <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1.5">
                  <h2 className="font-display text-xl font-bold text-ink-900 dark:text-white">{monthName(m)}</h2>
                  <div className="flex flex-wrap gap-x-6 gap-y-1">
                    {[
                      { k: `Total ${ev.short}`, v: fmt(ev.key, total) },
                      { k: 'Per day', v: money(ev.key) ? formatCurrency(total / past, true) : (total / past).toFixed(1) },
                      { k: 'Best day', v: best && best.count > 0 ? `${best.day} ${MONTHS[Number(m.slice(5, 7)) - 1].slice(0, 3)} · ${fmt(ev.key, best.count)}` : '—' },
                      ...(money(ev.key) ? [] : [{ k: 'Value', v: formatCurrency(value, true) }]),
                    ].map((s) => (
                      <div key={s.k} className="flex items-baseline gap-1.5">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-400 dark:text-white/40">{s.k}</span>
                        <span className="text-base font-bold tabular-nums text-ink-900 dark:text-white">{s.v}</span>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="mt-2 hidden grid-cols-7 gap-2 lg:grid">
                  {WEEKDAYS.map((w, i) => (
                    <p key={w} className={`px-1 text-center text-[11px] font-bold uppercase tracking-widest ${i >= 5 ? 'text-brand-500 dark:text-brand-400' : 'text-ink-400 dark:text-white/40'}`}>{w}</p>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
                {Array.from({ length: lead }, (_, i) => <div key={`b${i}`} className="hidden lg:block" />)}
                {days.map((d) => {
                  const has = d.count > 0;
                  const rgb = has && max > 0 ? rampColor(stops, 0.12 + 0.88 * Math.sqrt(Math.max(0, d.count) / max)) : null;
                  const darkText = rgb ? !isDark(rgb) : true;
                  const isSel = selected === d.date;
                  const future = d.date > today;
                  const click = chartClickHandler(0, {
                    onSelect: () => setSelected((s) => (s === d.date ? null : d.date)),
                    onOpen: has && online ? () => openDay(d) : undefined,
                  });
                  const txt = rgb ? (darkText ? 'text-ink-900' : 'text-white') : 'text-ink-800 dark:text-white/85';
                  const sub = rgb ? (darkText ? 'text-ink-600' : 'text-white/75') : 'text-ink-400 dark:text-white/40';
                  return (
                    <div key={d.date} role="button" tabIndex={0} onClick={click}
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); click({ detail: 0 }); } }}
                      title={`${prettyDate(d.date)} — click for the ${online ? 'orders' : 'bills'}${online ? ', double-click for the products' : ''}`}
                      className={`cal-tile relative flex h-[118px] cursor-pointer flex-col justify-between overflow-hidden rounded-xl border p-3 outline-none transition-all duration-150 hover:-translate-y-0.5 hover:shadow-lg focus-visible:ring-2 focus-visible:ring-brand-400 ${rgb ? 'border-transparent' : 'border-ink-200/80 bg-white/60 dark:border-white/[0.07] dark:bg-white/[0.025]'} ${future ? 'opacity-50' : ''}`}
                      style={{ background: rgb ? `rgb(${rgb.join(',')})` : undefined, boxShadow: isSel ? `0 0 0 2.5px ${stops[7]}, 0 10px 24px -10px ${stops[6]}` : undefined }}>
                      <div className="flex items-center justify-between">
                        <span className={`text-[11px] font-semibold tabular-nums tracking-wide ${sub}`}>{d.day} {MONTHS[Number(m.slice(5, 7)) - 1].slice(0, 3)} · {WEEKDAYS[d.wd]}</span>
                        {d.date === today && <span className="rounded-full bg-ink-900 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-white dark:bg-white dark:text-ink-900">Today</span>}
                      </div>
                      <div className="flex items-baseline gap-1.5">
                        <span className={`${money(ev.key) ? 'text-[28px]' : 'text-[40px]'} font-black leading-none tabular-nums tracking-tight ${has ? txt : 'text-ink-300 dark:text-white/20'}`}>{money(ev.key) ? (has ? formatCurrency(d.count, true) : '0') : d.count}</span>
                        {!money(ev.key) && <span className={`truncate text-[11px] font-medium ${sub}`}>{ev.short}</span>}
                      </div>
                      <div className={`h-4 text-[12px] font-bold tabular-nums ${sub}`}>{has && !money(ev.key) ? formatCurrency(d.value, true) : has ? `${d.items.length} bills` : ''}</div>
                    </div>
                  );
                })}
              </div>

              {/* ===== Orders / bills of the picked day ===== */}
              {sel && (
                <div className="mt-4 rounded-2xl border border-ink-200 bg-white/70 p-4 animate-fade-in-up dark:border-white/10 dark:bg-white/[0.03]">
                  <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: stops[6] }}>{ev.label}</p>
                      <h3 className="font-display text-lg font-bold text-ink-900 dark:text-white">
                        {prettyDate(sel.date)} · {sel.items.length} {online ? (sel.items.length === 1 ? 'order' : 'orders') : (sel.items.length === 1 ? 'bill' : 'bills')} · {formatCurrency(online ? sel.value : sum((sel.items as StoreBill[]).map((b) => b.net)))}
                      </h3>
                    </div>
                    <div className="flex items-center gap-2">
                      {online && (
                        <button disabled={sel.items.length === 0} onClick={() => openDay(sel)}
                          className="flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-brand-500 to-accent-500 px-3.5 py-2 text-xs font-semibold text-white shadow-glow disabled:opacity-40">
                          <Images className="h-4 w-4" /> Product images
                        </button>
                      )}
                      <button onClick={() => setSelected(null)} className="rounded-lg p-2 text-ink-400 hover:bg-ink-100 dark:hover:bg-white/10" aria-label="Close"><X className="h-4 w-4" /></button>
                    </div>
                  </div>
                  <div className="mb-3 flex flex-wrap gap-2">
                    {events.map((e) => (
                      <button key={e.key} onClick={() => setEvent(e.key)}
                        className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${e.key === ev.key ? 'border-transparent text-white' : 'border-ink-200 text-ink-600 hover:border-ink-300 dark:border-white/10 dark:text-white/70'}`}
                        style={e.key === ev.key ? { background: RAMPS[e.ramp][6] } : undefined}>
                        <span className="h-1.5 w-1.5 rounded-full" style={{ background: e.key === ev.key ? '#fff' : RAMPS[e.ramp][5] }} />
                        {e.label} <span className="tabular-nums">{fmt(e.key, measure(e.key, byEvent[e.key].get(sel.date) ?? []))}</span>
                      </button>
                    ))}
                  </div>
                  {sel.items.length === 0 ? (
                    <p className="py-8 text-center text-sm text-ink-500 dark:text-white/50">Nothing for {ev.label.toLowerCase()} on this day.</p>
                  ) : online ? (
                    <OrdersTable key={`${sel.date}-${ev.key}`} orders={sel.items as Order[]} animateKey={`${sel.date}-${ev.key}`}
                      onSelectCell={(field, value) => { if (field !== 'status') onFiltersChange({ ...filters, [field]: value } as Filters); }}
                      onOpenOrder={(o) => openRecord({ kind: 'online', id: o.id })} />
                  ) : (
                    <BillsTable bills={sel.items as StoreBill[]} onOpen={(id) => openRecord({ kind: 'store', id })} />
                  )}
                  {online && sel.items.length > 0 && <p className="mt-2 text-[11px] text-ink-400 dark:text-white/40">Double-click an order for its full page</p>}
                </div>
              )}
            </section>
          );
        })}
        <div className="flex items-center justify-between gap-2 border-t border-ink-200/70 px-4 py-3 text-[11px] text-ink-500 dark:border-white/10 dark:text-white/50">
          <span className="flex items-center gap-2">
            Fewer
            <span className="h-2 w-28 rounded-full" style={{ background: `linear-gradient(90deg, ${[0.12, 0.4, 0.7, 1].map((t) => `rgb(${rampColor(stops, t).join(',')})`).join(',')})` }} />
            More · {ev.label}: {ev.note}
          </span>
          <span>Click a day for its {online ? 'orders · double-click for the product images' : 'bills'}</span>
        </div>
      </div>
    </div>
  );
}

function BillsTable({ bills, onOpen }: { bills: StoreBill[]; onOpen: (id: string) => void }) {
  const rows = [...bills].sort((a, b) => (a.hour ?? 99) - (b.hour ?? 99) || a.id.localeCompare(b.id));
  const typeCls = (t: string) => (t === 'Return' ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300' : t === 'Sale' ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300' : 'bg-amber-500/15 text-amber-600 dark:text-amber-300');
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-ink-200 text-left text-[11px] font-semibold uppercase tracking-wider text-ink-400 dark:border-white/10 dark:text-white/40">
            {['Bill', 'Time', 'Customer', 'Salesperson', 'Store', 'Type', 'Pieces', 'Net'].map((h) => <th key={h} className={`px-2 py-2 ${h === 'Pieces' || h === 'Net' ? 'text-right' : ''}`}>{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((b) => (
            <tr key={b.id} onClick={() => onOpen(b.id)} className="cursor-pointer border-b border-ink-100 hover:bg-brand-500/5 dark:border-white/5" title="Open the full bill">
              <td className="px-2 py-2 font-mono text-xs font-semibold text-brand-600 dark:text-brand-300">{b.id}</td>
              <td className="px-2 py-2 tabular-nums text-ink-600 dark:text-white/70">{b.hour == null ? '—' : `${String(b.hour).padStart(2, '0')}:00`}</td>
              <td className="px-2 py-2 text-ink-800 dark:text-white/85">{b.customer || '—'}</td>
              <td className="px-2 py-2 text-ink-600 dark:text-white/70">{b.salesperson || '—'}</td>
              <td className="px-2 py-2 text-ink-600 dark:text-white/70">{b.store}</td>
              <td className="px-2 py-2"><span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${typeCls(b.type)}`}>{b.type}</span></td>
              <td className="px-2 py-2 text-right tabular-nums">{b.saleQty || b.returnQty}</td>
              <td className="px-2 py-2 text-right font-semibold tabular-nums text-ink-900 dark:text-white">{formatCurrency(b.net)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
