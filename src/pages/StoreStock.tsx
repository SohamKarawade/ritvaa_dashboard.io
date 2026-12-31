import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeftRight, ArrowDownRight, ArrowUpRight, AlertTriangle, Loader2, AlertCircle, RefreshCw, ChevronDown, FileSpreadsheet, Receipt,
  ClipboardList, Image as ImageIcon, Clock, IndianRupee, PackagePlus, Boxes, Check as CheckIcon, X, PackageX, Save,
} from 'lucide-react';

import { KPICard } from '@/components/KPICard';
import { SkuGallery } from '@/components/SkuGallery';
import { ZoomImg } from '@/components/ZoomImg';
import { openSkuDetail } from '@/components/StockDetail';
import { formatCurrency, formatNumber } from '@/lib/format';
import { chartClickHandler } from '@/lib/clickIntent';
import { useExportTable, round } from '@/lib/excelExport';
import { getSkuImage, shopifyImage, type GalleryItem, type SkuGalleryData } from '@/lib/analytics';
import { storePeriod, type StoreFilters } from '@/lib/storeData';
import { loadEod, reconSteps, type EodRow, type ReconStep } from '@/lib/storeDesk';

// ---- data from /api/store/stock-changes (backend stock_recon.py): one row per date ----
type State = 'ok' | 'bad' | 'wait' | 'none';
interface SkuRow {
  sku: string; name: string; category: string; collection: string; vendor: string; price: number | null;
  eod: number; eod_mrp: number | null; mis_match: string | null; sold: number; returned: number; sold_value: number; bills: string[];
  eod_check: string; eod_ok: boolean | null;
  before: number | null; after: number | null; change: number | null; value_change: number | null; kind: string | null;
  w_sold: number; w_returned: number; expected: number | null; stock_check: string | null; stock_ok: boolean | null;
  missing: number; mark: Mark | null;
}
interface Mark { day: string; sku: string; qty: number; reason: string; note: string | null; marked_by: string | null; marked_at: string; times: number }
interface EodInfo { eod_id: string; store_name: string; eod_status: string; products_count: number | null; products_total: number | null; products_difference: number | null; products_difference_reason: string | null; mis_stock_remark: string | null }
interface StockPair {
  from_day: string; window: string[]; prev_file: string | null; prev_time: string | null; curr_file: string | null; curr_time: string | null;
  during_hours: boolean; pieces_before: number | null; pieces_after: number | null; new_skus: number;
}
interface Day {
  day: string; status: 'ok' | 'bad' | 'wait'; eod_state: State; eod_text: string; stock_state: State; stock_text: string;
  sold_pcs: number; sold_value: number; sold_source: 'report' | 'eod'; returned_pcs: number; eod_pcs: number; bill_pcs: number;
  restock_pcs: number | null; restock_value: number | null; out_pcs: number | null; out_value: number | null;
  short_pcs: number; short_value: number; open_missing_pcs: number; open_missing_value: number; stock: StockPair | null; report_in: boolean; eod_reports: EodInfo[]; skus: SkuRow[];
}
interface Snapshot { slot: 'today' | 'yesterday'; file_name: string | null; file_time: string | null; day: string; pieces: number | null; note: string | null }
interface StockChanges { days: Day[]; snapshots?: Snapshot[]; eod_ok?: boolean; eod_error?: string | null; eod_table?: boolean; report_last?: string | null; note?: string; missing_reasons?: string[] }

let cache: Promise<StockChanges> | null = null;
function loadStockChanges(force = false): Promise<StockChanges> {
  if (!cache || force) {
    cache = fetch('/api/store/stock-changes', { credentials: 'same-origin', cache: 'no-store' })
      .then(async (r) => { if (!r.ok) throw new Error((await r.json().catch(() => null))?.detail || `Server error ${r.status}`); return r.json(); });
    cache.catch(() => { cache = null; });
  }
  return cache;
}

// ---- helpers ----
const inr = (v: number) => (v < 0 ? `−${formatCurrency(-v)}` : formatCurrency(v));
const signed = (n: number) => (n > 0 ? `+${formatNumber(n)}` : n < 0 ? `−${formatNumber(-n)}` : '0');
const signedInr = (v: number) => (Math.round(v) > 0 ? `+${formatCurrency(v)}` : Math.round(v) < 0 ? `−${formatCurrency(-v)}` : '₹0');
const dt = (d: string) => new Date(`${d}T00:00:00`);
const dayShort = (d: string) => dt(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const dayLong = (d: string) => dt(d).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const when = (t: string | null) => (t ? new Date(t.includes('T') ? t : t.replace(' ', 'T')).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'time unknown');
const pcs = (n: number) => `${formatNumber(n)} ${Math.abs(n) === 1 ? 'pc' : 'pcs'}`;

const BORDER = { ok: 'border-emerald-500/70 dark:border-emerald-400/60', bad: 'border-rose-500/70 dark:border-rose-400/60', wait: 'border-amber-400/70 dark:border-amber-300/50' };
const BADGE = { ok: 'from-emerald-500 to-teal-400', bad: 'from-rose-500 to-fuchsia-500', wait: 'from-amber-500 to-orange-400' };
const WHY = { ok: 'Everything matches', bad: 'Something to correct — click to see', wait: 'Waiting for the store report or the stock file' };

// MIS reconciliation of a date's EOD report(s), as on the EOD Reports page
const MIS_RANK: Record<string, number> = { 'Correction Required': 0, Rejected: 0, Submitted: 1, 'Sales Reconciled': 2, Verified: 3 };
const misOf = (eods: EodRow[]): EodRow | null => (eods.length ? [...eods].sort((a, b) => (MIS_RANK[a.eod_status] ?? 1) - (MIS_RANK[b.eod_status] ?? 1))[0] : null);
const misDone = (eods: EodRow[]) => eods.length > 0 && eods.every((e) => e.eod_status === 'Sales Reconciled' || e.eod_status === 'Verified');
function misText(eods: EodRow[]): string {
  const e = misOf(eods);
  if (!e) return 'No EOD submitted';
  const done = misDone(eods);
  return `${done ? (e.eod_status === 'Verified' ? 'Reconciled · Verified' : 'Reconciled') : reconSteps(e).label}${done && e.mis_by ? ` · ${e.mis_by}` : ''}${eods.length > 1 ? ` (${eods.length} EODs)` : ''}`;
}

const isMistake = (r: SkuRow) => r.eod_ok === false || r.stock_ok === false;

/** Products of one date for the photo page: sold, entered in the EOD, or moved in stock. */
function dayGallery(d: Day): SkuGalleryData {
  const items: GalleryItem[] = d.skus.map((r) => {
    const img = getSkuImage(r.sku);
    const moved = r.sold || r.eod || Math.abs(r.change ?? 0) || r.returned || r.w_sold;
    return {
      sku: r.sku, name: r.name, vendor: r.vendor, gender: '', onlineTitle: img?.title || null, category: r.category, collection: r.collection,
      qty: moved, revenue: r.sold ? r.sold_value : Math.abs(r.value_change || moved * (r.price ?? 0)), orders: r.bills.length,
      lastSold: d.day, image: img?.image || null, productUrl: img?.url || null,
    };
  }).filter((i) => i.qty);
  return { items, totalQty: items.reduce((s, i) => s + i.qty, 0), totalRevenue: items.reduce((s, i) => s + i.revenue, 0), imagesFound: items.filter((i) => i.image).length };
}

/** Store Dashboard → Stock Changes: one row per date — EOD products = store report, then the stock files. */
export function StoreStock({ filters }: { filters: StoreFilters }) {
  const [data, setData] = useState<StockChanges | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = (force = false) => {
    setBusy(true);
    loadStockChanges(force)
      .then((d) => { setData(d); setError(''); })
      .catch((e) => { setData((p) => p ?? { days: [] }); setError(e instanceof Error ? e.message : String(e)); })
      .finally(() => setBusy(false));
  };
  useEffect(() => { load(); }, []);
  // StoreDesk EOD reports (same data as the EOD Reports page) for the MIS reconciliation status
  const [eods, setEods] = useState<EodRow[]>([]);
  const loadMis = (force = false) => { loadEod(force).then((d) => setEods(d.reports ?? [])).catch(() => setEods([])); };
  useEffect(() => { loadMis(); }, []);
  const storeName = filters.store && filters.store !== 'All' ? filters.store.toLowerCase() : '';
  const eodsOf = (d: Day) => eods.filter((e) => e.business_date === d.day && (!storeName || (e.store_name || '').toLowerCase() === storeName));

  const [open, setOpen] = useState<string | null>(null);
  const [gallery, setGallery] = useState<Day | null>(null);
  const [marking, setMarking] = useState<{ day: string; row: SkuRow } | null>(null);
  const [register, setRegister] = useState(false);
  const [monthKey, setMonthKey] = useState(0);
  const openDay = (day: string) => {
    setOpen(day);
    setTimeout(() => document.getElementById(`day-${day}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  };
  useEffect(() => { document.querySelector('main')?.scrollTo({ top: 0 }); }, [gallery]);

  const list = useMemo(() => {
    if (!data) return [];
    const { start, end } = storePeriod(filters);
    return data.days.filter((d) => d.day >= start && d.day <= end);
  }, [data, filters]);

  const k = useMemo(() => {
    const sum = (f: (d: Day) => number) => list.reduce((s, d) => s + f(d), 0);
    return {
      sold: sum((d) => d.sold_pcs), soldV: sum((d) => d.sold_value), restock: sum((d) => d.restock_pcs ?? 0), restockV: sum((d) => d.restock_value ?? 0),
      short: sum((d) => d.short_pcs), shortV: sum((d) => d.short_value), open: sum((d) => d.open_missing_pcs),
    };
  }, [list]);

  useExportTable(list.flatMap((d) => d.skus.map((r) => ({
    Date: d.day, 'Date status': d.status === 'ok' ? 'All matching' : d.status === 'bad' ? 'Mistake' : 'Waiting',
    SKU: r.sku, Product: r.name, Category: r.category, Collection: r.collection, Vendor: r.vendor, 'MRP (₹)': r.price != null ? round(r.price) : '',
    'EOD qty': r.eod, 'Report qty (sold)': r.sold, Returned: r.returned, 'Report value (₹)': round(r.sold_value), 'EOD = report': r.eod_check,
    'Stock before': r.before ?? '', 'Stock after': r.after ?? '', 'Stock change': r.change ?? '', 'Value change (₹)': r.value_change != null ? round(r.value_change) : '',
    'Stock check': r.stock_check ?? '', 'Missing pcs': r.missing || '', 'Missing reason': r.mark?.reason ?? '', 'Reason note': r.mark?.note ?? '',
    'Reason marked by': r.mark?.marked_by ?? '', 'Reason marked at': r.mark?.marked_at ?? '', 'MIS reconciliation': misText(eodsOf(d)), Bills: r.bills.join(', '),
  }))), { title: 'Stock changes' });

  if (gallery) {
    const g = dayGallery(gallery);
    return (
      <div className="px-3 py-4 sm:px-6 sm:py-6">
        <SkuGallery title="Products of" value={dayLong(gallery.day)} note="sold, entered in the EOD or moved in stock" gallery={g} periodLabel={dayLong(gallery.day)}
          onBack={() => setGallery(null)} backLabel="Back to Stock Changes" stockSource="store"
          words={{ units: 'Pieces', value: 'Value', most: 'Most pieces', tag: 'pcs', one: 'bill', many: 'bills', last: 'on', lastColumn: 'Date' }} />
        {!g.items.length && <p className="mt-4 text-center text-sm text-ink-500 dark:text-white/55">No product sold or moved on this date.</p>}
      </div>
    );
  }

  if (data === null) {
    return <div className="flex flex-col items-center justify-center gap-3 py-24"><Loader2 className="h-9 w-9 animate-spin text-brand-500" /><p className="text-sm text-ink-500 dark:text-white/60">Checking the EOD reports and stock files…</p></div>;
  }
  const animateKey = JSON.stringify([filters, data.days.length]);
  const today = data.snapshots?.find((s) => s.slot === 'today');
  const yest = data.snapshots?.find((s) => s.slot === 'yesterday');

  return (
    <div className="px-3 py-4 sm:px-6 sm:py-6 space-y-4 sm:space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3 animate-fade-in-up">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-ink-900 dark:text-white flex items-center gap-2">
            <ArrowLeftRight className="h-6 w-6 text-brand-500" /> Stock Changes
          </h1>
          <p className="text-xs sm:text-sm text-ink-500 dark:text-white/55 mt-0.5">
            EOD products → store report → stock files, date by date · click a date for the details, double-click for the photos
          </p>
        </div>
        <button onClick={() => { load(true); loadMis(true); setMonthKey((k) => k + 1); }} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs text-ink-600 dark:text-white/65 hover:bg-ink-100 dark:hover:bg-white/10">
          <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>
      {error && <p className="flex items-center gap-2 rounded-xl bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-200"><AlertCircle className="h-4 w-4 shrink-0" />{error}</p>}

      {/* where the numbers come from */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 animate-fade-in-up">
        <Source icon={FileSpreadsheet} title="Today's stock" tone="from-brand-500 to-accent-500"
          line={today ? `Closing of ${dayLong(today.day)}` : 'No Store stock file yet'}
          sub={today ? `${today.file_name ?? '—'} · saved ${when(today.file_time)} · ${pcs(today.pieces ?? 0)}` : 'Put the Store file in the Stock folder'} />
        <Source icon={Clock} title="Yesterday's stock" tone="from-sky-500 to-cyan-400"
          line={yest ? `Closing of ${dayLong(yest.day)}` : 'Waiting for the next day\'s file'}
          sub={yest ? `${yest.file_name ?? '—'} · saved ${when(yest.file_time)} · ${pcs(yest.pieces ?? 0)}` : 'Stock is checked once two days of stock files are loaded'} />
        <Source icon={Receipt} title="Checked against" tone="from-emerald-500 to-teal-400"
          line={`Store report ${data.report_last ? `up to ${dayShort(data.report_last)}` : '— none loaded'}`}
          sub={data.eod_ok === false ? `StoreDesk not reachable: ${data.eod_error ?? ''}` : data.eod_table === false ? 'StoreDesk EOD products not set up yet (run Start-StoreDesk once)' : 'StoreDesk EOD products: connected'}
          warn={data.eod_ok === false || data.eod_table === false} />
      </div>

      <MonthlyStock days={data.days} refreshKey={monthKey} onOpenDay={openDay} />

      <h2 className="font-display flex items-center gap-2 pt-1 text-base font-bold text-ink-900 dark:text-white sm:text-lg">
        <ArrowLeftRight className="h-5 w-5 text-brand-500" /> Date by date <span className="text-xs font-normal text-ink-500 dark:text-white/50">· for the dates picked at the top</span>
      </h2>
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
        <KPICard icon={ArrowDownRight} label="Pieces Sold" value={k.sold} format="number" gradientFrom="#f43f5e" gradientTo="#f97316" sublabel="as per the store report" delay={0} animateKey={animateKey} />
        <KPICard icon={IndianRupee} label="Sold Value" value={k.soldV} format="currency" gradientFrom="#8b5cf6" gradientTo="#6366f1" sublabel={`${pcs(k.sold)} sold`} delay={0.05} animateKey={animateKey} />
        <KPICard icon={ArrowUpRight} label="Pieces Restock" value={k.restock} format="number" gradientFrom="#10b981" gradientTo="#22d3ee" sublabel="came into the store stock" delay={0.1} animateKey={animateKey} />
        <KPICard icon={PackagePlus} label="Restock Value" value={k.restockV} format="currency" gradientFrom="#06b6d4" gradientTo="#3b82f6" sublabel="at MRP" delay={0.15} animateKey={animateKey} />
        <KPICard icon={AlertTriangle} label="Missing pieces" value={k.short} format="number" gradientFrom="#ef4444" gradientTo="#ec4899"
          sublabel={`${formatCurrency(k.shortV)} · ${k.open ? `${k.open} without a reason` : 'all reasons marked'}`} delay={0.2} animateKey={animateKey}
          onSelect={() => setRegister((r) => !r)} active={register} />
      </div>

      {register && <MissingRegister days={list} onMark={(day, row) => setMarking({ day, row })} onClose={() => setRegister(false)} />}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-ink-500 dark:text-white/50">
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />Green: EOD = store report and stock correct</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-rose-500" />Red: something to correct (or a missing product without a reason)</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-amber-400" />Amber: store report or stock file not loaded yet</span>
      </div>

      {list.length === 0 ? (
        <div className="py-16 text-center">
          <ArrowLeftRight className="mx-auto h-10 w-10 text-ink-300 dark:text-white/20" />
          <p className="mt-3 text-sm text-ink-500 dark:text-white/50">
            {!data.days.length ? (data.note || 'Nothing to show yet: no EOD product entries in StoreDesk and no two days of Store stock files.')
              : 'No date in this period — pick another date range (e.g. Full Period).'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {list.map((d, i) => (
            <DayRow key={d.day} d={d} i={i} open={open === d.day} eods={eodsOf(d)} onMark={(row) => setMarking({ day: d.day, row })}
              onClick={chartClickHandler(i, { onSelect: () => setOpen((o) => (o === d.day ? null : d.day)), onOpen: () => setGallery(d) })}
              onPhotos={() => setGallery(d)} />
          ))}
        </div>
      )}
      {marking && <MarkMissing day={marking.day} row={marking.row} reasons={data.missing_reasons ?? []} onClose={() => setMarking(null)}
        onSaved={() => { setMarking(null); load(true); }} />}
    </div>
  );
}

function Source({ icon: Icon, title, line, sub, tone, warn }: { icon: typeof Clock; title: string; line: string; sub: string; tone: string; warn?: boolean }) {
  return (
    <div className="glass-card flex items-start gap-3 rounded-2xl p-3.5">
      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br ${tone} text-white shadow-glow`}><Icon className="h-[18px] w-[18px]" /></span>
      <div className="min-w-0">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-400 dark:text-white/40">{title}</p>
        <p className="truncate text-sm font-semibold text-ink-900 dark:text-white">{line}</p>
        <p className={`truncate text-[11px] ${warn ? 'text-amber-600 dark:text-amber-300' : 'text-ink-500 dark:text-white/50'}`} title={sub}>{sub}</p>
      </div>
    </div>
  );
}

function Stat({ label, main, sub, tone }: { label: string; main: string; sub: string; tone: string }) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-400 dark:text-white/40">{label}</p>
      <p className={`text-lg font-bold tabular-nums leading-tight ${tone}`}>{main}</p>
      <p className="text-xs font-semibold tabular-nums text-ink-600 dark:text-white/65">{sub}</p>
    </div>
  );
}

function DayRow({ d, i, open, eods, onClick, onPhotos, onMark }: { d: Day; i: number; open: boolean; eods: EodRow[]; onClick: (e: React.MouseEvent) => void; onPhotos: () => void; onMark: (row: SkuRow) => void }) {
  const dd = dt(d.day);
  const restock = d.restock_pcs == null
    ? { main: '—', sub: d.stock_state === 'wait' ? 'stock file not loaded yet' : 'no stock file for this date' }
    : { main: pcs(d.restock_pcs), sub: formatCurrency(d.restock_value ?? 0) };
  return (
    <div id={`day-${d.day}`} className={`glass-card scroll-mt-4 overflow-hidden rounded-2xl border-2 ${BORDER[d.status]} animate-fade-in-up`} style={{ animationDelay: `${Math.min(i, 12) * 0.03}s` }}>
      <div role="button" tabIndex={0} onClick={onClick} onKeyDown={(e) => { if (e.key === 'Enter') onClick({ detail: 1, stopPropagation: () => undefined } as never); }}
        title={`${WHY[d.status]} · click for the details, double-click for the photos`}
        className="flex cursor-pointer select-none flex-wrap items-center gap-x-6 gap-y-3 p-3.5 sm:p-4 hover:bg-ink-50/60 dark:hover:bg-white/[0.03] transition-colors">
        <div className="flex min-w-[210px] items-center gap-3">
          <div className={`flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-2xl bg-gradient-to-br ${BADGE[d.status]} text-white shadow-glow`}>
            <span className="text-[10px] font-semibold uppercase leading-none opacity-90">{dd.toLocaleDateString('en-IN', { weekday: 'short' })}</span>
            <span className="text-xl font-bold leading-tight">{dd.getDate()}</span>
            <span className="text-[10px] font-semibold uppercase leading-none opacity-90">{dd.toLocaleDateString('en-IN', { month: 'short' })}</span>
          </div>
          <p className="font-display text-sm font-bold text-ink-900 dark:text-white">{dayLong(d.day)}</p>
        </div>
        <div className="grid flex-1 grid-cols-2 gap-4 sm:max-w-md">
          <Stat label="Stock sold" main={pcs(d.sold_pcs)} sub={`${formatCurrency(d.sold_value)}${d.sold_source === 'eod' ? ' (EOD)' : ''}`} tone="text-rose-600 dark:text-rose-300" />
          <Stat label="Restock" main={restock.main} sub={restock.sub} tone="text-emerald-600 dark:text-emerald-300" />
        </div>
        <div className="ml-auto flex items-center gap-1">
          <button onClick={(e) => { e.stopPropagation(); onPhotos(); }} title="Photos of the products" className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100 hover:text-brand-500 dark:text-white/40 dark:hover:bg-white/10"><ImageIcon className="h-4 w-4" /></button>
          <ChevronDown className={`h-4 w-4 text-ink-400 transition-transform dark:text-white/40 ${open ? 'rotate-180' : ''}`} />
        </div>
      </div>
      {open && <DayDetail d={d} eods={eods} onMark={onMark} />}
    </div>
  );
}

function StepCard({ n, title, state, text, children }: { n: number; title: string; state: State; text: string; children?: React.ReactNode }) {
  const cls = state === 'ok' ? 'bg-gradient-to-br from-emerald-500 to-teal-400 text-white' : state === 'bad' ? 'bg-rose-500/20 text-rose-700 ring-2 ring-rose-400 dark:text-rose-300'
    : state === 'wait' ? 'bg-amber-500/20 text-amber-700 ring-2 ring-amber-400 dark:text-amber-300' : 'bg-ink-100 text-ink-400 dark:bg-white/10 dark:text-white/40';
  return (
    <div className="flex min-w-0 gap-2.5 rounded-xl bg-white/70 p-3 ring-1 ring-ink-200 dark:bg-white/5 dark:ring-white/10">
      <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${cls}`}>{state === 'ok' ? '✓' : state === 'bad' ? '!' : n}</span>
      <div className="min-w-0">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-400 dark:text-white/40">{title}</p>
        <p className="text-xs font-semibold text-ink-900 dark:text-white">{text}</p>
        {children}
      </div>
    </div>
  );
}

function MisDots({ e }: { e: EodRow }) {
  const s = reconSteps(e);
  const dot = (st: ReconStep | 'done', n: number) => {
    const cls = st === 'done' ? 'bg-gradient-to-br from-emerald-500 to-teal-400 text-white' : st === 'active' ? 'bg-amber-500/20 text-amber-700 ring-2 ring-amber-400 dark:text-amber-300'
      : st === 'flag' ? 'bg-rose-500/20 text-rose-700 ring-2 ring-rose-400 dark:text-rose-300' : 'bg-ink-100 text-ink-400 dark:bg-white/10 dark:text-white/40';
    return <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[9px] font-bold ${cls}`}>{st === 'done' ? <CheckIcon className="h-3 w-3" /> : st === 'flag' ? '!' : n}</span>;
  };
  const line = (ok: boolean) => <span className={`h-0.5 w-3 rounded ${ok ? 'bg-emerald-400' : 'bg-ink-200 dark:bg-white/10'}`} />;
  return <span className="inline-flex items-center gap-0.5" title="Submitted → Sales reconciled (MIS) → Verified (Accounts)">{dot('done', 1)}{line(s.mis === 'done')}{dot(s.mis, 2)}{line(s.acc === 'done')}{dot(s.acc, 3)}</span>;
}

type SkuFilter = 'mistakes' | 'missing' | 'sold' | 'restock' | 'all';

function DayDetail({ d, eods, onMark }: { d: Day; eods: EodRow[]; onMark: (row: SkuRow) => void }) {
  const counts = {
    mistakes: d.skus.filter(isMistake).length, missing: d.skus.filter((r) => r.missing > 0).length, sold: d.skus.filter((r) => r.sold || r.eod || r.returned).length,
    restock: d.skus.filter((r) => (r.change ?? 0) > 0).length, all: d.skus.length,
  };
  const [f, setF] = useState<SkuFilter>(counts.mistakes ? 'mistakes' : 'all');
  const [broken, setBroken] = useState<Set<string>>(new Set());
  const rows = d.skus.filter((r) => (f === 'all' ? true : f === 'mistakes' ? isMistake(r) : f === 'missing' ? r.missing > 0 : f === 'sold' ? r.sold || r.eod || r.returned : (r.change ?? 0) > 0));
  const tabs: { key: SkuFilter; label: string }[] = [{ key: 'mistakes', label: 'Mistakes' }, { key: 'missing', label: 'Missing' }, { key: 'sold', label: 'Sold' }, { key: 'restock', label: 'Restocked' }, { key: 'all', label: 'All SKUs' }];
  const cell = 'px-2.5 py-2';
  const e = misOf(eods);
  const s = d.stock;
  const tone = (ok: boolean | null) => (ok === false ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300' : ok ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-ink-100 text-ink-500 dark:bg-white/10 dark:text-white/50');

  return (
    <div className="border-t border-ink-200/70 dark:border-white/10 bg-ink-50/40 dark:bg-white/[0.02] p-3 sm:p-4 space-y-3 animate-fade-in">
      {/* the three checks */}
      <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
        <StepCard n={1} title="EOD products = store report" state={d.eod_state} text={d.eod_text}>
          <p className="mt-0.5 text-[11px] text-ink-500 dark:text-white/50">EOD {pcs(d.eod_pcs)} · report {d.report_in ? `${pcs(d.bill_pcs)}${d.returned_pcs ? ` · ${d.returned_pcs} returned` : ''}` : 'not loaded yet'}</p>
        </StepCard>
        <StepCard n={2} title="Stock: yesterday → today" state={d.stock_state} text={d.stock_text}>
          {s && (
            <p className="mt-0.5 text-[11px] text-ink-500 dark:text-white/50">
              Closing {dayShort(s.from_day)} → {dayShort(d.day)} · {formatNumber(s.pieces_before ?? 0)} → {formatNumber(s.pieces_after ?? 0)} pcs ·
              {' '}{d.out_pcs ?? 0} out ({formatCurrency(d.out_value ?? 0)}) · {d.restock_pcs ?? 0} in ({formatCurrency(d.restock_value ?? 0)}){s.new_skus ? ` · ${s.new_skus} new SKUs` : ''}
            </p>
          )}
        </StepCard>
        <StepCard n={3} title="MIS reconciliation" state={!e ? 'none' : misDone(eods) ? 'ok' : reconSteps(e).tone === 'bad' ? 'bad' : 'wait'} text={misText(eods)}>
          {e && <div className="mt-1"><MisDots e={e} /></div>}
        </StepCard>
      </div>

      {/* EOD reports + stock files */}
      <div className="flex flex-wrap gap-2 text-[11px]">
        {eods.map((x) => (
          <span key={x.id} className="inline-flex flex-wrap items-center gap-x-1.5 rounded-lg bg-white/70 px-2.5 py-1.5 text-ink-600 ring-1 ring-ink-200 dark:bg-white/5 dark:text-white/65 dark:ring-white/10">
            <ClipboardList className="h-3 w-3 text-brand-500" /><b className="text-ink-900 dark:text-white">{x.id}</b> · {x.store_name} · {reconSteps(x).label}
            {x.mis_by && (x.eod_status === 'Sales Reconciled' || x.eod_status === 'Verified') && ` · MIS: ${x.mis_by}${x.mis_at ? `, ${when(x.mis_at)}` : ''}`}
            {x.mis_system_sales != null && ` · system sales ${formatCurrency(x.mis_system_sales)}`}
            {x.mis_remark && <span className="italic">“{x.mis_remark}”</span>}
            {x.acc_by && x.eod_status === 'Verified' && ` · Accounts: ${x.acc_by}`}
          </span>
        ))}
        {d.eod_reports.map((x) => (
          <span key={`p-${x.eod_id}`} className="inline-flex flex-wrap items-center gap-x-1.5 rounded-lg bg-white/70 px-2.5 py-1.5 text-ink-600 ring-1 ring-ink-200 dark:bg-white/5 dark:text-white/65 dark:ring-white/10">
            <Boxes className="h-3 w-3 text-brand-500" />{x.eod_id} products: {x.products_count != null ? `${x.products_count} listed` : 'not filled'}
            {x.products_total != null && ` · ${formatCurrency(x.products_total)}`}
            {x.products_difference ? ` · difference vs gross sales ${inr(x.products_difference)}` : ''}{x.products_difference_reason ? ` (${x.products_difference_reason})` : ''}
            {x.mis_stock_remark ? ` · MIS stock remark: ${x.mis_stock_remark}` : ''}
          </span>
        ))}
        {s && (
          <span className="inline-flex flex-wrap items-center gap-x-1.5 rounded-lg bg-white/70 px-2.5 py-1.5 text-ink-600 ring-1 ring-ink-200 dark:bg-white/5 dark:text-white/65 dark:ring-white/10">
            <FileSpreadsheet className="h-3 w-3 text-brand-500" />Stock {s.prev_file ?? '—'} ({when(s.prev_time)}) → {s.curr_file ?? '—'} ({when(s.curr_time)})
            {s.window.length > 1 && ` · covers the bills of ${dayShort(s.window[0])}–${dayShort(s.window[s.window.length - 1])}`}
            {s.during_hours && <span className="font-semibold text-amber-600 dark:text-amber-300"> · today's file was saved during store hours</span>}
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {tabs.map((t) => (
          <button key={t.key} onClick={() => setF(t.key)}
            className={`rounded-xl px-3 py-1 text-xs font-semibold transition-all ${f === t.key ? 'bg-gradient-to-r from-brand-500 to-accent-500 text-white shadow-glow' : 'bg-ink-100 text-ink-600 hover:text-ink-900 dark:bg-white/5 dark:text-white/60 dark:hover:text-white'}`}>
            {t.label} <span className="opacity-80">{counts[t.key]}</span>
          </button>
        ))}
      </div>
      {rows.length === 0 ? (
        <p className="py-6 text-center text-sm text-ink-500 dark:text-white/50">{f === 'mistakes' ? 'No mistakes on this date.' : 'No SKU in this list.'}</p>
      ) : (
        <div className="overflow-x-auto rounded-xl ring-1 ring-ink-200/70 dark:ring-white/10">
          <table className="w-full min-w-[1000px] text-xs">
            <thead className="bg-ink-100/80 text-left text-[11px] uppercase tracking-wide text-ink-500 dark:bg-white/5 dark:text-white/45">
              <tr>
                <th className={cell}>Product</th><th className={`${cell} text-right`}>EOD</th><th className={`${cell} text-right`}>Report</th><th className={cell}>EOD = report</th>
                <th className={`${cell} text-center`}>Stock</th><th className={`${cell} text-right`}>Change</th><th className={`${cell} text-right`}>Value</th><th className={cell}>Stock check</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-200/60 dark:divide-white/5">
              {rows.map((r) => {
                const img = getSkuImage(r.sku)?.image;
                const ch = r.change ?? 0;
                return (
                  <tr key={r.sku} className={`hover:bg-brand-500/5 ${isMistake(r) ? 'bg-rose-500/[0.04]' : 'bg-white/60 dark:bg-transparent'}`}>
                    <td className={cell}>
                      <div className="flex items-center gap-2.5">
                        <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-ink-100 dark:bg-white/10">
                          {img && !broken.has(r.sku)
                            ? <img src={shopifyImage(img, 120)} alt="" loading="lazy" className="h-full w-full object-cover" onError={() => setBroken((b) => new Set(b).add(r.sku))} />
                            : <ImageIcon className="m-auto mt-2.5 h-5 w-5 text-ink-300 dark:text-white/25" />}
                        </div>
                        <div className="min-w-0">
                          <p className="max-w-[240px] truncate font-semibold text-ink-900 dark:text-white" title={r.name}>{r.name}</p>
                          <p className="font-mono text-[10px] text-ink-500 dark:text-white/45">{r.sku}{r.price != null ? ` · ${formatCurrency(r.price)}` : ''}</p>
                          <p className="max-w-[240px] truncate text-[10px] text-ink-400 dark:text-white/40">{r.category} · {r.collection} · {r.vendor}</p>
                        </div>
                      </div>
                    </td>
                    <td className={`${cell} text-right tabular-nums text-ink-700 dark:text-white/75`}>
                      {r.eod || '—'}
                      {r.mis_match && <span className={`block text-[10px] ${r.mis_match === 'no' ? 'text-rose-600 dark:text-rose-300' : 'text-ink-400 dark:text-white/40'}`}>MIS: {r.mis_match === 'yes' ? 'stock ok' : r.mis_match === 'no' ? 'stock not ok' : r.mis_match}</span>}
                    </td>
                    <td className={`${cell} text-right tabular-nums text-ink-700 dark:text-white/75`} title={r.bills.join(', ')}>
                      {r.sold || '—'}{r.returned ? <span className="text-sky-600 dark:text-sky-300"> · {r.returned} ret</span> : null}
                      {r.sold_value ? <span className="block text-[10px] text-ink-400 dark:text-white/40">{formatCurrency(r.sold_value)}</span> : null}
                    </td>
                    <td className={cell}>{r.eod_check !== '—' ? <span className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${tone(r.eod_ok)}`}>{r.eod_check}</span> : <span className="text-ink-400 dark:text-white/40">—</span>}</td>
                    <td className={`${cell} text-center tabular-nums text-ink-700 dark:text-white/75`}>{r.before == null ? '—' : `${r.before} → ${r.after}`}</td>
                    <td className={`${cell} text-right font-bold tabular-nums ${ch < 0 ? 'text-rose-600 dark:text-rose-300' : ch > 0 ? 'text-emerald-600 dark:text-emerald-300' : 'text-ink-500 dark:text-white/50'}`}>{r.change == null ? '—' : signed(ch)}</td>
                    <td className={`${cell} text-right tabular-nums text-ink-600 dark:text-white/65`}>{r.value_change == null ? '—' : signedInr(r.value_change)}</td>
                    <td className={cell}>
                      {r.stock_check ? <span className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${r.missing && r.mark ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300' : tone(r.stock_ok)}`}>{r.stock_check}</span> : <span className="text-ink-400 dark:text-white/40">—</span>}
                      {r.missing > 0 && (
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] font-semibold text-rose-600 dark:text-rose-300">{pcs(r.missing)} missing</span>
                          {r.mark && <span className="text-[10px] text-ink-500 dark:text-white/50" title={r.mark.note ?? ''}>{r.mark.marked_by ?? '—'} · {when(r.mark.marked_at)}{r.mark.note ? ` · “${r.mark.note}”` : ''}</span>}
                          <button onClick={(e) => { e.stopPropagation(); onMark(r); }}
                            className="rounded-lg bg-brand-500/15 px-2 py-0.5 text-[10px] font-semibold text-brand-700 hover:bg-brand-500/25 dark:text-brand-200">
                            {r.mark ? 'Change reason' : 'Mark reason'}
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-[11px] text-ink-400 dark:text-white/40">
        1 · what the store entered in the EOD must equal the store report, SKU by SKU (the main check). 2 · every sold piece must have been in yesterday's stock and gone from today's;
        a piece refilled the same day is fine, stock lower than expected is missing — mark why it is missing. 3 · added / removed = yesterday's stock file vs today's. Report values are billed values; stock values at MRP.
      </p>
    </div>
  );
}

/** Pick why a missing product is missing; stored with the date for good (newest mark shown). */
function MarkMissing({ day, row, reasons, onClose, onSaved }: { day: string; row: SkuRow; reasons: string[]; onClose: () => void; onSaved: () => void }) {
  const [reason, setReason] = useState(row.mark?.reason ?? '');
  const [note, setNote] = useState(row.mark?.note ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [onClose]);
  const save = () => {
    if (!reason) { setErr('Pick a reason'); return; }
    setBusy(true); setErr('');
    fetch('/api/store/stock-missing', {
      method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ day, sku: row.sku, qty: row.missing, reason, note }),
    })
      .then(async (r) => { if (!r.ok) throw new Error((await r.json().catch(() => null))?.detail || `Server error ${r.status}`); onSaved(); })
      .catch((e) => setErr(e instanceof Error ? e.message : String(e)))
      .finally(() => setBusy(false));
  };
  const img = getSkuImage(row.sku)?.image;
  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm animate-fade-in" onMouseDown={onClose}>
      <div className="w-full max-w-lg rounded-2xl border border-ink-200 bg-white p-5 shadow-2xl dark:border-white/10 dark:bg-slate-900" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-start gap-3">
          <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-ink-100 dark:bg-white/10">
            {img ? <img src={shopifyImage(img, 160)} alt="" className="h-full w-full object-cover" /> : <PackageX className="m-auto mt-4 h-6 w-6 text-ink-300 dark:text-white/25" />}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-rose-600 dark:text-rose-300">{pcs(row.missing)} missing · {dayLong(day)}</p>
            <p className="truncate font-semibold text-ink-900 dark:text-white" title={row.name}>{row.name}</p>
            <p className="font-mono text-[11px] text-ink-500 dark:text-white/50">{row.sku}{row.price != null ? ` · ${formatCurrency(row.price)}` : ''} · stock {row.before ?? '—'} → {row.after ?? '—'}</p>
          </div>
          <button onClick={onClose} className="rounded-lg p-1 text-ink-400 hover:bg-ink-100 dark:text-white/50 dark:hover:bg-white/10"><X className="h-4 w-4" /></button>
        </div>
        <p className="mt-4 text-xs font-semibold text-ink-700 dark:text-white/75">Why is it missing?</p>
        <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {reasons.map((x) => (
            <button key={x} onClick={() => setReason(x)}
              className={`rounded-xl border px-3 py-2 text-left text-xs font-medium transition-all ${reason === x ? 'border-brand-400 bg-brand-500/15 text-ink-900 shadow-glow dark:text-white' : 'border-ink-200 text-ink-600 hover:border-brand-400/50 dark:border-white/10 dark:text-white/70'}`}>
              {x}
            </button>
          ))}
        </div>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} placeholder="Note (optional) — e.g. courier slip no., who took it, repair ticket"
          className="mt-3 w-full rounded-xl border border-ink-200 bg-ink-50 px-3 py-2 text-xs text-ink-900 focus:outline-none focus:ring-2 focus:ring-brand-400/60 dark:border-white/10 dark:bg-white/5 dark:text-white" />
        {row.mark && <p className="mt-1 text-[11px] text-ink-500 dark:text-white/50">Now: {row.mark.reason} · {row.mark.marked_by ?? '—'} · {when(row.mark.marked_at)}{row.mark.times > 1 ? ` · changed ${row.mark.times - 1}×` : ''}. Every mark is kept with its date.</p>}
        {err && <p className="mt-2 text-xs text-rose-600 dark:text-rose-300">{err}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button onClick={onClose} className="rounded-xl px-3 py-2 text-xs font-semibold text-ink-600 hover:bg-ink-100 dark:text-white/65 dark:hover:bg-white/10">Cancel</button>
          <button onClick={save} disabled={busy || !reason}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-brand-500 to-accent-500 px-4 py-2 text-xs font-semibold text-white shadow-glow disabled:opacity-50">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />} Save reason
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Every missing product in the period, with the reason marked (Missing pieces card). */
function MissingRegister({ days, onMark, onClose }: { days: Day[]; onMark: (day: string, row: SkuRow) => void; onClose: () => void }) {
  const items = days.flatMap((d) => d.skus.filter((r) => r.missing > 0).map((r) => ({ d, r })));
  const cell = 'px-2.5 py-2';
  return (
    <div className="glass-card rounded-2xl p-3 sm:p-4 animate-fade-in">
      <div className="mb-3 flex items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-bold text-ink-900 dark:text-white"><PackageX className="h-4 w-4 text-rose-500" /> Missing products · {items.length}</p>
        <button onClick={onClose} className="rounded-lg p-1 text-ink-400 hover:bg-ink-100 dark:text-white/50 dark:hover:bg-white/10"><X className="h-4 w-4" /></button>
      </div>
      {items.length === 0 ? <p className="py-4 text-center text-sm text-ink-500 dark:text-white/50">No product missing in this period.</p> : (
        <div className="overflow-x-auto rounded-xl ring-1 ring-ink-200/70 dark:ring-white/10">
          <table className="w-full min-w-[820px] text-xs">
            <thead className="bg-ink-100/80 text-left text-[11px] uppercase tracking-wide text-ink-500 dark:bg-white/5 dark:text-white/45">
              <tr><th className={cell}>Date</th><th className={cell}>Product</th><th className={`${cell} text-right`}>Missing</th><th className={`${cell} text-right`}>Value</th><th className={cell}>Reason</th><th className={cell} /></tr>
            </thead>
            <tbody className="divide-y divide-ink-200/60 dark:divide-white/5">
              {items.map(({ d, r }) => (
                <tr key={`${d.day}-${r.sku}`} className={r.mark ? 'bg-white/60 dark:bg-transparent' : 'bg-rose-500/[0.05]'}>
                  <td className={`${cell} whitespace-nowrap text-ink-700 dark:text-white/75`}>{dayShort(d.day)}</td>
                  <td className={cell}>
                    <p className="max-w-[260px] truncate font-semibold text-ink-900 dark:text-white" title={r.name}>{r.name}</p>
                    <p className="font-mono text-[10px] text-ink-500 dark:text-white/45">{r.sku} · stock {r.before ?? '—'} → {r.after ?? '—'}</p>
                  </td>
                  <td className={`${cell} text-right font-bold tabular-nums text-rose-600 dark:text-rose-300`}>{r.missing}</td>
                  <td className={`${cell} text-right tabular-nums text-ink-700 dark:text-white/75`}>{formatCurrency(r.missing * (r.price ?? 0))}</td>
                  <td className={cell}>
                    {r.mark ? (
                      <>
                        <span className="inline-block rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">{r.mark.reason}</span>
                        <span className="block text-[10px] text-ink-500 dark:text-white/50">{r.mark.marked_by ?? '—'} · {when(r.mark.marked_at)}{r.mark.note ? ` · “${r.mark.note}”` : ''}</span>
                      </>
                    ) : <span className="inline-block rounded-full bg-rose-500/15 px-2 py-0.5 text-[10px] font-semibold text-rose-700 dark:text-rose-300">No reason yet</span>}
                  </td>
                  <td className={`${cell} text-right`}>
                    <button onClick={() => onMark(d.day, r)} className="rounded-lg bg-brand-500/15 px-2 py-1 text-[10px] font-semibold text-brand-700 hover:bg-brand-500/25 dark:text-brand-200">{r.mark ? 'Change' : 'Mark reason'}</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ---- Monthly stock (/api/store/stock-months, backend stock_recon.build_months) ----
interface MonthSku { sku: string; name?: string; category?: string; collection?: string; open: number; in: number; out: number; close: number; in_value: number; out_value: number }
interface MonthDay { day: string; from_day: string; in_pcs: number; in_value: number; out_pcs: number; out_value: number; pieces_after: number | null; new_skus: number; gone_skus: number; file: string | null }
interface Month {
  month: string; current: boolean;
  open: { day: string; exact: boolean; note: string | null; skus: number; pieces: number; value: number; cost_value: number; saved_at: string | null };
  close: { day: string; skus: number; pieces: number; value: number; cost_value: number };
  moves: { in_pcs: number; in_value: number; out_pcs: number; out_value: number; skus_changed: number; new_skus: number; gone_skus: number };
  days: MonthDay[]; skus: MonthSku[];
}

let monthsCache: Promise<{ months: Month[]; note?: string }> | null = null;
function loadMonths(force = false) {
  if (!monthsCache || force) {
    monthsCache = fetch('/api/store/stock-months', { credentials: 'same-origin', cache: 'no-store' })
      .then(async (r) => { if (!r.ok) throw new Error((await r.json().catch(() => null))?.detail || `Server error ${r.status}`); return r.json(); });
    monthsCache.catch(() => { monthsCache = null; });
  }
  return monthsCache;
}

const monthName = (m: string) => dt(m).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
const nextMonth = (m: string) => { const d = dt(m); d.setMonth(d.getMonth() + 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`; };

/** Monthly view: stock on the 1st (saved for good) → what came in / went out → stock now (or at the month's end). */
function MonthlyStock({ days, refreshKey, onOpenDay }: { days: Day[]; refreshKey: number; onOpenDay: (day: string) => void }) {
  const [res, setRes] = useState<{ months: Month[]; note?: string } | null>(null);
  const [err, setErr] = useState('');
  const [pick, setPick] = useState<string | null>(null);
  const [showSkus, setShowSkus] = useState(false);
  const [q, setQ] = useState('');
  const [all, setAll] = useState(false);
  const [photos, setPhotos] = useState(false);
  useEffect(() => {
    loadMonths(refreshKey > 0).then((r) => { setRes(r); setErr(''); }).catch((e) => setErr(e instanceof Error ? e.message : String(e)));
  }, [refreshKey]);
  const months = res?.months ?? [];
  const m = months.find((x) => x.month === pick) ?? months[0];

  // sold + missing: from the date rows below (store report, EOD until the report is in), after the opening stock's day
  const extra = useMemo(() => {
    if (!m) return null;
    const end = nextMonth(m.month);
    const ds = days.filter((d) => d.day > m.open.day && d.day < end);
    const sum = (f: (d: Day) => number) => ds.reduce((s, d) => s + f(d), 0);
    const soldBy = new Map<string, number>();
    for (const d of ds) for (const r of d.skus) if (r.sold || r.eod) soldBy.set(r.sku, (soldBy.get(r.sku) ?? 0) + (d.sold_source === 'report' ? r.sold : r.eod));
    const byDay = new Map(ds.map((d) => [d.day, d]));
    const last = ds.length ? ds.map((d) => d.day).sort().slice(-1)[0] : null;
    return { sold: sum((d) => d.sold_pcs), soldV: sum((d) => d.sold_value), returned: sum((d) => d.returned_pcs), short: sum((d) => d.short_pcs),
      shortV: sum((d) => d.short_value), open: sum((d) => d.open_missing_pcs), soldBy, byDay, last };
  }, [m, days]);

  const skuRows = useMemo(() => {
    if (!m) return [];
    const t = q.trim().toLowerCase();
    return m.skus.filter((r) => !t || r.sku.toLowerCase().includes(t) || (r.name ?? '').toLowerCase().includes(t));
  }, [m, q]);

  useExportTable(m ? m.skus.map((r) => ({
    Month: monthName(m.month), SKU: r.sku, Product: r.name ?? r.sku, Category: r.category ?? '', Collection: r.collection ?? '',
    [`Stock on ${dayShort(m.open.day)}`]: r.open, 'Came in (pcs)': r.in, 'Went out (pcs)': r.out, [`Stock on ${dayShort(m.close.day)}`]: r.close,
    'Came in value (₹)': round(r.in_value), 'Went out value (₹)': round(r.out_value), 'Sold (store bills)': extra?.soldBy.get(r.sku) ?? 0,
  })) : null, { title: m ? `Monthly stock — ${monthName(m.month)}` : undefined });

  if (err) return <p className="flex items-center gap-2 rounded-xl bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-200"><AlertCircle className="h-4 w-4 shrink-0" />Monthly stock: {err}</p>;
  if (!res) return <div className="glass-card flex items-center gap-2 rounded-2xl p-4 text-sm text-ink-500 dark:text-white/55"><Loader2 className="h-4 w-4 animate-spin" /> Loading monthly stock…</div>;
  if (!m) return <div className="glass-card rounded-2xl p-4 text-sm text-ink-500 dark:text-white/55">{res.note || 'Monthly stock starts once two days of Store stock files are loaded.'}</div>;

  const openLabel = `Stock on ${dayShort(m.open.day)}`;
  const closeLabel = m.current ? `Stock now (${dayShort(m.close.day)})` : `Stock on ${dayShort(m.close.day)}`;
  const net = m.close.pieces - m.open.pieces;
  const card = (label: string, main: string, sub: string, foot: string, tone: string, Icon: typeof Clock) => (
    <div className="glass-card min-w-0 rounded-2xl p-3.5">
      <div className="flex items-center gap-2">
        <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br ${tone} text-white`}><Icon className="h-3.5 w-3.5" /></span>
        <p className="truncate text-[11px] font-semibold uppercase tracking-wide text-ink-400 dark:text-white/40">{label}</p>
      </div>
      <p className="mt-2 text-xl font-bold tabular-nums text-ink-900 dark:text-white">{main}</p>
      <p className="text-xs font-semibold tabular-nums text-ink-600 dark:text-white/70">{sub}</p>
      <p className="mt-0.5 truncate text-[11px] text-ink-500 dark:text-white/45" title={foot}>{foot}</p>
    </div>
  );

  return (
    <section className="space-y-3 animate-fade-in-up">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display flex items-center gap-2 text-base font-bold text-ink-900 dark:text-white sm:text-lg">
          <Boxes className="h-5 w-5 text-brand-500" /> Monthly stock
        </h2>
        <div className="flex flex-wrap items-center gap-1.5">
          <button onClick={() => setPhotos((v) => !v)} title="Every product that came in or went out this month, with its photo"
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition-colors ${photos ? 'bg-emerald-500 text-white shadow-glow' : 'bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300'}`}>
            <ImageIcon className="h-3.5 w-3.5" /> {photos ? 'Hide products in & out' : 'Products in & out'}
          </button>
          {months.map((x) => (
            <button key={x.month} onClick={() => { setPick(x.month); setAll(false); }}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${x.month === m.month ? 'bg-brand-500 text-white shadow-glow' : 'bg-ink-100 text-ink-600 hover:bg-ink-200 dark:bg-white/10 dark:text-white/70 dark:hover:bg-white/15'}`}>
              {monthName(x.month)}{x.current ? ' · now' : ''}
            </button>
          ))}
        </div>
      </div>
      <p className={`rounded-xl px-3 py-2 text-xs ${m.open.exact && !m.open.note ? 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-200' : 'bg-amber-500/10 text-amber-800 dark:text-amber-200'}`}>
        <b>{monthName(m.month)} opening stock</b> = closing stock of <b>{dayLong(m.open.day)}</b>
        {m.open.note ? ` — ${m.open.note}.` : ' (the stock file of the 1st — the file you load on the morning of the 2nd).'} The month’s changes start with the next file.
        {' '}Saved for good{m.open.saved_at ? ` on ${when(m.open.saved_at)}` : ''}; each new month gets its own opening stock automatically.
      </p>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {card(openLabel, formatCurrency(m.open.value), `${formatNumber(m.open.skus)} SKUs · ${pcs(m.open.pieces)}`, `cost ${formatCurrency(m.open.cost_value)} · opening of ${monthName(m.month)}`, 'from-sky-500 to-cyan-400', Boxes)}
        {card('Sold', formatCurrency(extra?.soldV ?? 0), pcs(extra?.sold ?? 0), extra?.last ? `store bills ${dayShort(nextDay(m.open.day))}–${dayShort(extra.last)}${extra.returned ? ` · ${extra.returned} returned` : ''}` : 'no sales yet', 'from-rose-500 to-orange-400', ArrowDownRight)}
        {card('Came in · stock up', formatCurrency(m.moves.in_value), pcs(m.moves.in_pcs), `${m.moves.new_skus} new SKUs · at MRP`, 'from-emerald-500 to-teal-400', ArrowUpRight)}
        {card('Went out', formatCurrency(m.moves.out_value), pcs(m.moves.out_pcs), extra?.short ? `${pcs(extra.short)} missing${extra.open ? ` (${extra.open} without reason)` : ''}` : `${m.moves.gone_skus} SKUs sold out`, 'from-violet-500 to-fuchsia-500', PackageX)}
        {card(closeLabel, formatCurrency(m.close.value), `${formatNumber(m.close.skus)} SKUs · ${pcs(m.close.pieces)}`, `${net >= 0 ? '+' : '−'}${pcs(Math.abs(net))} vs the 1st · cost ${formatCurrency(m.close.cost_value)}`, 'from-brand-500 to-accent-500', FileSpreadsheet)}
      </div>

      {photos && <InOutGrid m={m} soldBy={extra?.soldBy ?? new Map()} />}

      {/* date-wise */}
      <div className="glass-card overflow-x-auto rounded-2xl">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="border-b border-ink-100 text-left text-[11px] font-semibold uppercase tracking-wide text-ink-400 dark:border-white/10 dark:text-white/40">
              <th className="px-4 py-2.5">Date</th><th className="px-3 py-2.5 text-right">Came in</th><th className="px-3 py-2.5 text-right">Went out</th>
              <th className="px-3 py-2.5 text-right">Sold (bills)</th><th className="px-3 py-2.5 text-right">Missing</th><th className="px-4 py-2.5 text-right">Stock after</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-ink-100 bg-sky-500/5 dark:border-white/5">
              <td className="px-4 py-2 font-semibold text-ink-900 dark:text-white">{dayShort(m.open.day)} <span className="text-[11px] font-normal text-ink-500 dark:text-white/50">opening stock</span></td>
              <td colSpan={4} className="px-3 py-2 text-right text-[11px] text-ink-500 dark:text-white/45">{m.open.exact && !m.open.note ? 'stock file of the 1st' : 'first stock file of the month'}</td>
              <td className="px-4 py-2 text-right font-semibold tabular-nums text-ink-900 dark:text-white">{pcs(m.open.pieces)}</td>
            </tr>
            {m.days.map((d) => {
              const x = extra?.byDay.get(d.day);
              return (
                <tr key={d.day} onClick={() => onOpenDay(d.day)} title="Open this date below"
                  className="cursor-pointer border-b border-ink-100 last:border-0 hover:bg-ink-50/70 dark:border-white/5 dark:hover:bg-white/[0.03]">
                  <td className="px-4 py-2 font-semibold text-ink-900 dark:text-white">{dayShort(d.day)}{d.from_day !== m.open.day && dt(d.day).getTime() - dt(d.from_day).getTime() > 86400000 ? <span className="ml-1 text-[11px] font-normal text-ink-500 dark:text-white/45">(since {dayShort(d.from_day)})</span> : null}</td>
                  <td className="px-3 py-2 text-right tabular-nums"><span className="font-semibold text-emerald-600 dark:text-emerald-300">{d.in_pcs ? `+${d.in_pcs}` : '0'}</span> <span className="text-[11px] text-ink-500 dark:text-white/45">{d.in_value ? formatCurrency(d.in_value) : ''}</span></td>
                  <td className="px-3 py-2 text-right tabular-nums"><span className="font-semibold text-rose-600 dark:text-rose-300">{d.out_pcs ? `−${d.out_pcs}` : '0'}</span> <span className="text-[11px] text-ink-500 dark:text-white/45">{d.out_value ? formatCurrency(d.out_value) : ''}</span></td>
                  <td className="px-3 py-2 text-right tabular-nums text-ink-700 dark:text-white/75">{x ? `${x.sold_pcs} · ${formatCurrency(x.sold_value)}` : '—'}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{x?.short_pcs ? <span className={x.open_missing_pcs ? 'font-semibold text-rose-600 dark:text-rose-300' : 'text-ink-600 dark:text-white/65'}>{x.short_pcs}{x.open_missing_pcs ? ' !' : ''}</span> : <span className="text-ink-400 dark:text-white/30">0</span>}</td>
                  <td className="px-4 py-2 text-right font-semibold tabular-nums text-ink-900 dark:text-white">{d.pieces_after != null ? pcs(d.pieces_after) : '—'}</td>
                </tr>
              );
            })}
            {!m.days.length && <tr><td colSpan={6} className="px-4 py-4 text-center text-xs text-ink-500 dark:text-white/50">No stock file after the opening stock yet — the changes start with the next file.</td></tr>}
          </tbody>
          {m.days.length > 0 && (
            <tfoot>
              <tr className="border-t border-ink-200 text-sm font-bold dark:border-white/10">
                <td className="px-4 py-2.5 text-ink-900 dark:text-white">{monthName(m.month)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums text-emerald-600 dark:text-emerald-300">+{m.moves.in_pcs} <span className="text-[11px] font-semibold">{formatCurrency(m.moves.in_value)}</span></td>
                <td className="px-3 py-2.5 text-right tabular-nums text-rose-600 dark:text-rose-300">−{m.moves.out_pcs} <span className="text-[11px] font-semibold">{formatCurrency(m.moves.out_value)}</span></td>
                <td className="px-3 py-2.5 text-right tabular-nums text-ink-800 dark:text-white/85">{extra?.sold ?? 0} · {formatCurrency(extra?.soldV ?? 0)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums text-ink-800 dark:text-white/85">{extra?.short ?? 0}</td>
                <td className="px-4 py-2.5 text-right tabular-nums text-ink-900 dark:text-white">{pcs(m.close.pieces)}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {/* SKU-wise */}
      <div className="glass-card rounded-2xl">
        <button onClick={() => setShowSkus((s) => !s)} className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left">
          <span className="text-sm font-semibold text-ink-900 dark:text-white">SKU-wise changes in {monthName(m.month)} <span className="font-normal text-ink-500 dark:text-white/50">· {formatNumber(m.moves.skus_changed)} SKUs moved</span></span>
          <ChevronDown className={`h-4 w-4 text-ink-400 transition-transform ${showSkus ? 'rotate-180' : ''}`} />
        </button>
        {showSkus && (
          <div className="border-t border-ink-100 px-4 pb-3 dark:border-white/10">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search SKU or product…"
              className="my-3 w-full max-w-xs rounded-lg border border-ink-200 bg-white px-3 py-1.5 text-sm dark:border-white/10 dark:bg-white/5 dark:text-white" />
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <thead>
                  <tr className="text-left text-[11px] font-semibold uppercase tracking-wide text-ink-400 dark:text-white/40">
                    <th className="py-2 pr-3">SKU · product</th><th className="px-2 py-2">Category</th><th className="px-2 py-2 text-right">{openLabel}</th>
                    <th className="px-2 py-2 text-right">Came in</th><th className="px-2 py-2 text-right">Went out</th><th className="px-2 py-2 text-right">Sold</th><th className="py-2 pl-2 text-right">{m.current ? 'Now' : `Stock on ${dayShort(m.close.day)}`}</th>
                  </tr>
                </thead>
                <tbody>
                  {(all ? skuRows : skuRows.slice(0, 40)).map((r) => (
                    <tr key={r.sku} className="border-t border-ink-100 dark:border-white/5">
                      <td className="py-1.5 pr-3"><p className="font-mono text-xs font-semibold text-ink-900 dark:text-white">{r.sku}</p><p className="max-w-[260px] truncate text-[11px] text-ink-500 dark:text-white/50">{r.name}</p></td>
                      <td className="px-2 py-1.5 text-xs text-ink-600 dark:text-white/65">{r.category}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums">{r.open}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums text-emerald-600 dark:text-emerald-300">{r.in ? `+${r.in}` : '—'}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums text-rose-600 dark:text-rose-300">{r.out ? `−${r.out}` : '—'}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums text-ink-600 dark:text-white/65">{extra?.soldBy.get(r.sku) || '—'}</td>
                      <td className="py-1.5 pl-2 text-right font-semibold tabular-nums text-ink-900 dark:text-white">{r.close}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {skuRows.length > 40 && !all && <button onClick={() => setAll(true)} className="mt-2 text-xs font-semibold text-brand-600 dark:text-brand-300">Show all {formatNumber(skuRows.length)} SKUs</button>}
            {!skuRows.length && <p className="py-3 text-center text-xs text-ink-500 dark:text-white/50">No SKU moved{q ? ' for this search' : ''}.</p>}
          </div>
        )}
      </div>
    </section>
  );
}

const nextDay = (d: string) => { const x = dt(d); x.setDate(x.getDate() + 1); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };

/** Products in & out (Monthly stock): one card per product — photo, pieces that came in and went out (combined), sold, stock. */
function InOutGrid({ m, soldBy }: { m: Month; soldBy: Map<string, number> }) {
  type Show = 'all' | 'in' | 'out' | 'both';
  const [show, setShow] = useState<Show>('all');
  const [q, setQ] = useState('');
  const [more, setMore] = useState(60);
  const counts = useMemo(() => ({
    all: m.skus.length, in: m.skus.filter((r) => r.in > 0).length, out: m.skus.filter((r) => r.out > 0).length,
    both: m.skus.filter((r) => r.in > 0 && r.out > 0).length,
  }), [m]);
  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return m.skus
      .filter((r) => show === 'all' || (show === 'in' ? r.in > 0 : show === 'out' ? r.out > 0 : r.in > 0 && r.out > 0))
      .filter((r) => !t || r.sku.toLowerCase().includes(t) || (r.name ?? '').toLowerCase().includes(t) || (getSkuImage(r.sku)?.title ?? '').toLowerCase().includes(t));
  }, [m, show, q]);
  const skus = rows.map((r) => r.sku);
  const tabs: [Show, string][] = [['all', 'All'], ['in', 'Came in'], ['out', 'Went out'], ['both', 'Both']];
  return (
    <div className="glass-card space-y-3 rounded-2xl p-3.5 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-ink-900 dark:text-white">
          Products in & out · {monthName(m.month)}
          <span className="ml-1 font-normal text-ink-500 dark:text-white/50">· {dayShort(m.open.day)} → {dayShort(m.close.day)} · +{formatNumber(m.moves.in_pcs)} in · −{formatNumber(m.moves.out_pcs)} out</span>
        </p>
        <input value={q} onChange={(e) => { setQ(e.target.value); setMore(60); }} placeholder="Search SKU or product…"
          className="w-full max-w-[220px] rounded-lg border border-ink-200 bg-white px-3 py-1.5 text-sm dark:border-white/10 dark:bg-white/5 dark:text-white" />
      </div>
      <div className="flex flex-wrap gap-1.5">
        {tabs.map(([k, label]) => (
          <button key={k} onClick={() => { setShow(k); setMore(60); }}
            className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${show === k ? 'bg-ink-900 text-white dark:bg-white dark:text-ink-900' : 'bg-ink-100 text-ink-600 hover:bg-ink-200 dark:bg-white/10 dark:text-white/70 dark:hover:bg-white/15'}`}>
            {label} <span className="opacity-70">{counts[k]}</span>
          </button>
        ))}
      </div>
      {rows.length === 0 ? (
        <p className="py-8 text-center text-sm text-ink-500 dark:text-white/50">{m.skus.length ? 'No product for this choice.' : 'No product came in or went out yet this month.'}</p>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
          {rows.slice(0, more).map((r) => <InOutCard key={r.sku} r={r} sold={soldBy.get(r.sku) ?? 0} openDay={dayShort(m.open.day)} current={m.current} onOpen={() => openSkuDetail(r.sku, skus)} />)}
        </div>
      )}
      {rows.length > more && (
        <button onClick={() => setMore((n) => n + 60)} className="w-full rounded-xl bg-ink-100 py-2 text-xs font-semibold text-ink-700 hover:bg-ink-200 dark:bg-white/10 dark:text-white/75 dark:hover:bg-white/15">
          Show more ({formatNumber(rows.length - more)} left)
        </button>
      )}
    </div>
  );
}

function InOutCard({ r, sold, openDay, current, onOpen }: { r: MonthSku; sold: number; openDay: string; current: boolean; onOpen: () => void }) {
  const [broken, setBroken] = useState(false);
  const img = getSkuImage(r.sku);
  const name = img?.title || r.name || r.sku;
  return (
    <div role="button" tabIndex={0} onClick={onOpen} onKeyDown={(e) => { if (e.key === 'Enter') onOpen(); }} title="Click for stock and where it sold"
      className="flex cursor-pointer select-none flex-col overflow-hidden rounded-2xl border border-ink-100 bg-white transition-all duration-300 hover:-translate-y-0.5 hover:shadow-glow dark:border-white/10 dark:bg-white/[0.03]">
      <div className="relative aspect-square overflow-hidden bg-white">
        {img?.image && !broken ? (
          <ZoomImg src={shopifyImage(img.image, 500)} alt={name} loading="lazy" onError={() => setBroken(true)} className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-ink-50 text-ink-300 dark:bg-white/5 dark:text-white/30"><ImageIcon className="h-6 w-6" /><span className="text-[11px]">No photo</span></div>
        )}
        <div className="pointer-events-none absolute inset-x-2 bottom-2 flex gap-1.5">
          {r.in > 0 && <span className="rounded-lg bg-emerald-600/90 px-2 py-0.5 text-xs font-bold text-white shadow">In +{r.in}</span>}
          {r.out > 0 && <span className="rounded-lg bg-rose-600/90 px-2 py-0.5 text-xs font-bold text-white shadow">Out −{r.out}</span>}
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-0.5 p-2.5">
        <p className="font-mono text-[11px] font-semibold text-ink-900 dark:text-white">{r.sku}</p>
        <p className="line-clamp-2 text-[11px] leading-snug text-ink-500 dark:text-white/55" title={name}>{name}</p>
        <div className="mt-auto flex items-end justify-between gap-1 pt-1.5 text-[11px] tabular-nums">
          <span className="text-ink-500 dark:text-white/50">{openDay}: <b className="text-ink-800 dark:text-white/85">{r.open}</b> → {current ? 'now' : 'end'}: <b className="text-ink-900 dark:text-white">{r.close}</b></span>
          {sold > 0 && <span className="rounded-md bg-violet-500/15 px-1.5 py-0.5 font-semibold text-violet-700 dark:text-violet-300">Sold {sold}</span>}
        </div>
      </div>
    </div>
  );
}
