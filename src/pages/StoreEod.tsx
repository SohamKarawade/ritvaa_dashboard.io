import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  FileCheck2, IndianRupee, CheckCircle2, Clock, AlertTriangle, Scale, Loader2, AlertCircle, RefreshCw, X, Calendar, User,
  Store as StoreIcon, Paperclip, FileText, Image as ImageIcon, File, Check, Package, ExternalLink, Receipt, Wallet, Landmark,
} from 'lucide-react';

import { KPICard } from '@/components/KPICard';
import { SkuGallery } from '@/components/SkuGallery';
import { formatCurrency, formatNumber } from '@/lib/format';
import { chartClickHandler } from '@/lib/clickIntent';
import { useExportTable, round } from '@/lib/excelExport';
import { buildStoreGallery, defaultStoreFilters, filterBills, storePeriod, type StoreFilters } from '@/lib/storeData';
import { PAYMENT_MODES, bankItems, expectedClosing, loadEod, reconSteps, totalCollection, type EodRow, type ReconStep } from '@/lib/storeDesk';

type Tab = 'all' | 'mis' | 'accounts' | 'verified' | 'correction';
const TABS: { key: Tab; label: string }[] = [
  { key: 'all', label: 'All' }, { key: 'mis', label: 'Waiting for MIS' }, { key: 'accounts', label: 'Waiting for Accounts' },
  { key: 'verified', label: 'Verified' }, { key: 'correction', label: 'Correction required' },
];
const tabOf = (r: EodRow): Tab => (r.eod_status === 'Verified' ? 'verified' : r.eod_status === 'Sales Reconciled' ? 'accounts'
  : r.eod_status === 'Correction Required' || r.eod_status === 'Rejected' ? 'correction' : 'mis');
const TONE = {
  good: { band: 'from-emerald-500 to-teal-400', chip: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' },
  info: { band: 'from-sky-500 to-cyan-400', chip: 'bg-sky-500/15 text-sky-700 dark:text-sky-300' },
  warn: { band: 'from-amber-500 to-orange-400', chip: 'bg-amber-500/15 text-amber-700 dark:text-amber-300' },
  bad: { band: 'from-rose-500 to-fuchsia-500', chip: 'bg-rose-500/15 text-rose-700 dark:text-rose-300' },
};
const inr = (v: number) => (v < 0 ? `−${formatCurrency(-v)}` : formatCurrency(v));
const dayLong = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const when = (t: string | null) => (t ? new Date(t).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
const size = (b: number) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

/** Store Dashboard → EOD Reports: StoreDesk's end-of-day reports as tiles. */
export function StoreEod({ filters, storeReady }: { filters: StoreFilters; storeReady: boolean }) {
  const [all, setAll] = useState<EodRow[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = (force = false) => {
    setBusy(true);
    loadEod(force)
      .then((d) => { setAll(d.reports ?? []); setError(d.ok ? '' : d.error || 'Could not read StoreDesk'); })
      .catch((e) => { setAll([]); setError(e instanceof Error ? e.message : String(e)); })
      .finally(() => setBusy(false));
  };
  useEffect(() => { load(); }, []);
  const [tab, setTab] = useState<Tab>('all');
  const [open, setOpen] = useState<EodRow | null>(null);
  const [gallery, setGallery] = useState<EodRow | null>(null);
  useEffect(() => { document.querySelector('main')?.scrollTo({ top: 0 }); }, [gallery]);

  const storeName = filters.store && filters.store !== 'All' ? filters.store : '';
  const inPeriod = useMemo(() => {
    if (!all) return [];
    const { start, end } = storePeriod(filters);
    return all.filter((r) => r.business_date >= start && r.business_date <= end && (!storeName || r.store_name.toLowerCase() === storeName.toLowerCase()));
  }, [all, filters, storeName]);
  const list = useMemo(() => (tab === 'all' ? inPeriod : inPeriod.filter((r) => tabOf(r) === tab)), [inPeriod, tab]);

  // Odoo (store data in the dashboard) sales per day — to compare with what the store reported
  const odoo = useMemo(() => {
    const m = new Map<string, { net: number; bills: number }>();
    if (!storeReady) return m;
    for (const b of filterBills({ ...defaultStoreFilters, store: storeName || 'All' })) {
      if (b.type === 'Return') continue;
      const e = m.get(b.date) ?? { net: 0, bills: 0 };
      e.net += b.net; e.bills += 1;
      m.set(b.date, e);
    }
    return m;
  }, [storeReady, storeName]);

  const k = useMemo(() => {
    const counts = Object.fromEntries(TABS.map((t) => [t.key, inPeriod.filter((r) => t.key === 'all' || tabOf(r) === t.key).length])) as Record<Tab, number>;
    return {
      counts,
      gross: inPeriod.reduce((s, r) => s + r.gross_sales, 0),
      diffs: inPeriod.filter((r) => Math.abs(r.collection_difference) > 0.5 || Math.abs(r.cash_difference) > 0.5).length,
    };
  }, [inPeriod]);

  useExportTable(inPeriod.map((r) => ({
    'EOD ID': r.id, Date: r.business_date, Store: r.store_name, Manager: r.manager_name ?? '', 'Gross sales (₹)': round(r.gross_sales), Transactions: r.transaction_count,
    ...Object.fromEntries(PAYMENT_MODES.map((m) => [`${m.label} (₹)`, round(Number(r[m.key]) || 0)])),
    'Total collection (₹)': round(totalCollection(r)), 'Collection difference (₹)': round(r.collection_difference), 'Collection difference reason': r.collection_difference_reason ?? '',
    'Opening cash (₹)': round(r.opening_cash), 'Cash expenses (₹)': round(r.approved_cash_expenses), 'Cash deposited (₹)': round(r.cash_deposited),
    'Expected closing (₹)': round(expectedClosing(r)), 'Actual closing (₹)': round(r.actual_closing_cash), 'Cash difference (₹)': round(r.cash_difference),
    'Cash difference reason': r.cash_difference_reason ?? '', Status: r.eod_status, Reconciliation: reconSteps(r).label,
    'Sales as per system (MIS) (₹)': r.mis_system_sales ?? '', 'Odoo sales in dashboard (₹)': odoo.has(r.business_date) ? round(odoo.get(r.business_date)!.net) : '',
    'MIS remark': r.mis_remark ?? '', 'Accounts remark': r.acc_remark ?? '', 'Correction note': r.correction_note ?? '', Attachments: r.documents.map((d) => d.name).join(' | '),
    'Submitted at': (r.submitted_at ?? '').replace('T', ' '),
  })), { title: 'EOD reports' });

  if (gallery) {
    const d = gallery.business_date;
    const g = buildStoreGallery({ ...defaultStoreFilters, dateRange: 'custom', customStart: d, customEnd: d, store: storeName || 'All' });
    return (
      <div className="px-3 py-4 sm:px-6 sm:py-6">
        <SkuGallery title="Sold on" value={dayLong(d)} note="store bills from the Odoo data (returns taken off)" gallery={g} periodLabel={dayLong(d)}
          onBack={() => setGallery(null)} backLabel="Back to EOD Reports" stockSource="store" />
        {!g.items.length && <p className="mt-4 text-center text-sm text-ink-500 dark:text-white/55">No store bills in the Odoo data for this day{storeReady ? '' : ' (store data still loading)'}.</p>}
      </div>
    );
  }

  if (all === null) {
    return <div className="flex flex-col items-center justify-center gap-3 py-24"><Loader2 className="h-9 w-9 animate-spin text-brand-500" /><p className="text-sm text-ink-500 dark:text-white/60">Reading StoreDesk…</p></div>;
  }
  if (error && !all.length) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 px-6 py-20 text-center">
        <AlertCircle className="h-10 w-10 text-rose-500" />
        <p className="font-semibold text-ink-900 dark:text-white">Couldn't read the StoreDesk EOD reports</p>
        <p className="max-w-lg text-sm text-ink-500 dark:text-white/60">{error}</p>
        <button onClick={() => load(true)} className="mt-2 rounded-lg bg-brand-500/20 px-4 py-2 text-sm font-medium text-brand-600 dark:text-brand-200">Retry</button>
      </div>
    );
  }
  const animateKey = JSON.stringify([filters, tab, all.length]);

  return (
    <div className="px-3 py-4 sm:px-6 sm:py-6 space-y-4 sm:space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3 animate-fade-in-up">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-ink-900 dark:text-white flex items-center gap-2">
            <FileCheck2 className="h-6 w-6 text-brand-500" /> EOD Reports
          </h1>
          <p className="text-xs sm:text-sm text-ink-500 dark:text-white/55 mt-0.5">
            End-of-day reports filled by the store on StoreDesk · click a tile for the full report, double-click for the products sold that day
          </p>
        </div>
        <button onClick={() => load(true)} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs text-ink-600 dark:text-white/65 hover:bg-ink-100 dark:hover:bg-white/10">
          <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>
      {error && <p className="flex items-center gap-2 rounded-xl bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200"><AlertCircle className="h-4 w-4 shrink-0" />{error}</p>}

      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3 sm:gap-4">
        <KPICard icon={FileCheck2} label="EOD reports" value={inPeriod.length} format="number" gradientFrom="#8b5cf6" gradientTo="#6366f1" sublabel="in this period" delay={0} animateKey={animateKey}
          onSelect={() => setTab('all')} active={tab === 'all'} />
        <KPICard icon={IndianRupee} label="Gross sales reported" value={k.gross} format="currency" compact gradientFrom="#10b981" gradientTo="#22d3ee" sublabel="by the store manager" delay={0.05} animateKey={animateKey} />
        <KPICard icon={CheckCircle2} label="Verified" value={k.counts.verified} format="number" gradientFrom="#22c55e" gradientTo="#10b981"
          sublabel={`${inPeriod.length ? Math.round((k.counts.verified / inPeriod.length) * 100) : 0}% fully reconciled`} delay={0.1} animateKey={animateKey} onSelect={() => setTab('verified')} active={tab === 'verified'} />
        <KPICard icon={Clock} label="Waiting" value={k.counts.mis + k.counts.accounts} format="number" gradientFrom="#f59e0b" gradientTo="#facc15"
          sublabel={`${k.counts.mis} with MIS · ${k.counts.accounts} with Accounts`} delay={0.15} animateKey={animateKey} onSelect={() => setTab(k.counts.mis ? 'mis' : 'accounts')} active={tab === 'mis' || tab === 'accounts'} />
        <KPICard icon={AlertTriangle} label="Correction required" value={k.counts.correction} format="number" gradientFrom="#f43f5e" gradientTo="#f97316" sublabel="sent back to the store" delay={0.2} animateKey={animateKey}
          onSelect={() => setTab('correction')} active={tab === 'correction'} />
        <KPICard icon={Scale} label="Days with a difference" value={k.diffs} format="number" gradientFrom="#ec4899" gradientTo="#8b5cf6" sublabel="collection or cash not matching" delay={0.25} animateKey={animateKey} />
      </div>

      <div className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button key={t.key} onClick={() => setTab(t.key)}
            className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition-all ${tab === t.key ? 'bg-gradient-to-r from-brand-500 to-accent-500 text-white shadow-glow' : 'bg-ink-100 text-ink-600 hover:text-ink-900 dark:bg-white/5 dark:text-white/60 dark:hover:text-white'}`}>
            {t.label} <span className="opacity-80">{k.counts[t.key]}</span>
          </button>
        ))}
      </div>

      {list.length === 0 ? (
        <p className="py-16 text-center text-sm text-ink-500 dark:text-white/50">{all.length ? 'No EOD report in this period / tab.' : 'No EOD report has been submitted in StoreDesk yet.'}</p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-3 sm:gap-4">
          {list.map((r, i) => <Tile key={r.id} r={r} i={i} odoo={odoo.get(r.business_date)} storeReady={storeReady} onOpen={() => setOpen(r)} onProducts={() => setGallery(r)} />)}
        </div>
      )}

      {open && <EodPanel r={open} odoo={odoo.get(open.business_date)} storeReady={storeReady} onClose={() => setOpen(null)} onProducts={() => { setGallery(open); setOpen(null); }} />}
    </div>
  );
}

function Steps({ r, small = false }: { r: EodRow; small?: boolean }) {
  const s = reconSteps(r);
  const dot = (st: ReconStep | 'done', n: number) => {
    const cls = st === 'done' ? 'bg-gradient-to-br from-emerald-500 to-teal-400 text-white' : st === 'active' ? 'bg-amber-500/20 text-amber-700 ring-2 ring-amber-400 dark:text-amber-300'
      : st === 'flag' ? 'bg-rose-500/20 text-rose-700 ring-2 ring-rose-400 dark:text-rose-300' : 'bg-ink-100 text-ink-400 dark:bg-white/10 dark:text-white/40';
    return <span className={`flex ${small ? 'h-5 w-5 text-[9px]' : 'h-8 w-8 text-xs'} shrink-0 items-center justify-center rounded-full font-bold ${cls}`}>{st === 'done' ? <Check className={small ? 'h-3 w-3' : 'h-4 w-4'} /> : st === 'flag' ? '!' : n}</span>;
  };
  const line = (ok: boolean) => <span className={`h-0.5 flex-1 rounded ${ok ? 'bg-emerald-400' : 'bg-ink-200 dark:bg-white/10'}`} />;
  if (small) return <div className="flex items-center gap-1">{dot('done', 1)}{line(s.mis === 'done')}{dot(s.mis, 2)}{line(s.acc === 'done')}{dot(s.acc, 3)}</div>;
  const label = (t: string, sub: string) => <div className="min-w-0 text-center"><p className="text-xs font-semibold text-ink-900 dark:text-white">{t}</p><p className="truncate text-[11px] text-ink-500 dark:text-white/50">{sub}</p></div>;
  return (
    <div className="rounded-2xl border border-ink-200/70 dark:border-white/10 bg-ink-50/60 dark:bg-white/[0.03] p-4">
      <div className="flex items-center gap-2">{dot('done', 1)}{line(s.mis === 'done')}{dot(s.mis, 2)}{line(s.acc === 'done')}{dot(s.acc, 3)}</div>
      <div className="mt-2 grid grid-cols-3 gap-2">
        {label('Submitted', when(r.submitted_at))}
        {label('Sales reconciled', s.mis === 'done' ? `MIS · ${r.mis_by || '—'}` : s.mis === 'flag' ? 'Sent back by MIS' : 'MIS check')}
        {label('Verified', s.acc === 'done' ? `Accounts · ${r.acc_by || '—'}` : s.acc === 'flag' ? 'Sent back by Accounts' : 'Bank check')}
      </div>
    </div>
  );
}

function Tile({ r, i, odoo, storeReady, onOpen, onProducts }: { r: EodRow; i: number; odoo?: { net: number; bills: number }; storeReady: boolean; onOpen: () => void; onProducts: () => void }) {
  const s = reconSteps(r);
  const t = TONE[s.tone];
  const diff = Math.abs(r.collection_difference) > 0.5 || Math.abs(r.cash_difference) > 0.5;
  const odooGap = odoo ? r.gross_sales - odoo.net : null;
  return (
    <button onClick={chartClickHandler(i, { onSelect: onOpen, onOpen: onProducts })} title="Click for the full report · double-click for the products sold that day"
      className="group relative overflow-hidden rounded-2xl border border-ink-200/60 dark:border-white/10 bg-white/70 dark:bg-white/[0.04] p-4 text-left shadow-sm transition-all hover:-translate-y-1 hover:shadow-glow animate-fade-in-up"
      style={{ animationDelay: `${Math.min(i, 16) * 0.03}s` }}>
      <span className={`absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r ${t.band}`} />
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-display text-lg font-bold leading-tight text-ink-900 dark:text-white">{new Date(`${r.business_date}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</p>
          <p className="text-[11px] text-ink-500 dark:text-white/50">{new Date(`${r.business_date}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long' })}, {r.business_date.slice(0, 4)}</p>
        </div>
        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${t.chip}`}>{s.label}</span>
      </div>
      <p className="mt-3 text-2xl font-black tabular-nums text-ink-900 dark:text-white">{inr(r.gross_sales)}</p>
      <p className="text-[11px] text-ink-500 dark:text-white/50">{formatNumber(r.transaction_count)} transaction{r.transaction_count === 1 ? '' : 's'} · {r.store_name} · {r.manager_name || '—'}</p>
      <div className="mt-3"><Steps r={r} small /></div>
      <div className="mt-3 flex flex-wrap gap-1.5 text-[10px] font-semibold">
        {diff ? <span className="rounded-full bg-rose-500/15 px-2 py-0.5 text-rose-700 dark:text-rose-300">Difference {inr(Math.abs(r.collection_difference) > 0.5 ? r.collection_difference : r.cash_difference)}</span>
          : <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-emerald-700 dark:text-emerald-300">Cash & collection match</span>}
        {odooGap !== null ? (
          Math.abs(odooGap) < 1 ? <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-emerald-700 dark:text-emerald-300">Odoo ✓ {inr(odoo!.net)}</span>
            : <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-amber-700 dark:text-amber-300">Odoo {inr(odoo!.net)} ({odooGap > 0 ? '+' : '−'}{inr(Math.abs(odooGap))})</span>
        ) : storeReady ? <span className="rounded-full bg-ink-100 px-2 py-0.5 text-ink-500 dark:bg-white/10 dark:text-white/50">No Odoo bills this day</span> : null}
        {r.documents.length > 0 && <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/15 px-2 py-0.5 text-sky-700 dark:text-sky-300"><Paperclip className="h-3 w-3" />{r.documents.length}</span>}
      </div>
      <span className="pointer-events-none absolute bottom-3 right-3 text-[10px] text-ink-400 opacity-0 transition-opacity group-hover:opacity-100 dark:text-white/40">
        <Package className="mr-0.5 inline h-3 w-3" />double-click: products
      </span>
    </button>
  );
}

function EodPanel({ r, odoo, storeReady, onClose, onProducts }: { r: EodRow; odoo?: { net: number; bills: number }; storeReady: boolean; onClose: () => void; onProducts: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  const s = reconSteps(r);
  const misDiff = r.mis_system_sales !== null ? r.mis_system_sales - r.gross_sales : null;
  const banks = bankItems(r);
  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-2 sm:p-6" role="dialog" aria-modal="true" aria-label={`EOD ${r.id}`}>
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm animate-fade-in" onClick={onClose} />
      <div className="relative flex h-full max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-3xl border border-ink-200 dark:border-white/10 bg-white dark:bg-slate-900 shadow-2xl animate-fade-in">
        <div className="relative overflow-hidden bg-gradient-to-br from-brand-600 via-violet-600 to-cyan-600 px-6 py-5 text-white">
          <span className="absolute -right-10 -top-10 h-40 w-40 rounded-full bg-white/10" />
          <div className="relative flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-sm font-bold text-amber-200">{r.id}</span>
                <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-bold">{r.eod_status}</span>
                <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-bold">{s.label}</span>
              </div>
              <h2 className="mt-1 font-display text-2xl font-bold">{dayLong(r.business_date)}</h2>
              <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-white/85">
                <span className="inline-flex items-center gap-1.5"><StoreIcon className="h-3.5 w-3.5" />{r.store_name}{r.region ? ` · ${r.region}` : ''}</span>
                <span className="inline-flex items-center gap-1.5"><User className="h-3.5 w-3.5" />{r.manager_name || '—'}</span>
                <span className="inline-flex items-center gap-1.5"><Calendar className="h-3.5 w-3.5" />Submitted {when(r.submitted_at)}</span>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button onClick={onProducts} className="inline-flex items-center gap-1.5 rounded-xl bg-white/20 px-3 py-2 text-xs font-semibold hover:bg-white/30"><Package className="h-4 w-4" /> Products sold that day</button>
              <button onClick={onClose} className="rounded-xl bg-white/15 p-2 hover:bg-white/25" aria-label="Close"><X className="h-5 w-5" /></button>
            </div>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-5 sm:p-6">
          <Steps r={r} />
          {r.eod_status === 'Correction Required' && r.correction_note && (
            <div className="mt-4 rounded-2xl bg-rose-500/10 p-4 ring-1 ring-rose-500/30">
              <p className="text-[11px] font-bold uppercase tracking-wide text-rose-700 dark:text-rose-300">
                Correction requested by {r.correction_stage === 'accounts' ? 'Accounts' : 'MIS'}{r.correction_by ? ` · ${r.correction_by}` : ''}{r.correction_at ? ` · ${when(r.correction_at)}` : ''}
              </p>
              <p className="mt-1 text-sm text-ink-800 dark:text-white/85">{r.correction_note}</p>
              <p className="mt-1 text-xs text-ink-500 dark:text-white/50">Waiting for the store manager to correct and resubmit.</p>
            </div>
          )}

          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
            <Section icon={Receipt} title="Daily sales">
              <Row label="Gross sales" value={inr(r.gross_sales)} bold />
              <Row label="Transactions" value={formatNumber(r.transaction_count)} />
              <Row label="Sales confirmed by manager" value={r.sales_confirmed ? 'Yes' : 'No'} tone={r.sales_confirmed ? 'good' : 'warn'} />
              <div className="my-1 border-t border-dashed border-ink-200 dark:border-white/10" />
              {odoo ? (
                <>
                  <Row label={`Odoo bills that day (${odoo.bills})`} value={inr(odoo.net)} />
                  <Row label="Store report − Odoo" value={inr(r.gross_sales - odoo.net)} tone={Math.abs(r.gross_sales - odoo.net) < 1 ? 'good' : 'warn'} bold />
                </>
              ) : <p className="text-xs text-ink-500 dark:text-white/50">{storeReady ? 'No bills for this day in the Odoo store data yet.' : 'Odoo store data still loading…'}</p>}
            </Section>

            <Section icon={Wallet} title="Collection by payment mode">
              {PAYMENT_MODES.map((m) => <Row key={m.key} label={m.label === 'Other' && r.collection_other_remark ? `Other (${r.collection_other_remark})` : m.label} value={inr(Number(r[m.key]) || 0)} dim={!(Number(r[m.key]) > 0)} />)}
              <div className="my-1 border-t border-dashed border-ink-200 dark:border-white/10" />
              <Row label="Total collection" value={inr(totalCollection(r))} bold />
              <Row label="Collection difference" value={inr(r.collection_difference)} tone={Math.abs(r.collection_difference) < 0.5 ? 'good' : 'warn'} bold />
              {r.collection_difference_reason && <Reason text={r.collection_difference_reason} />}
            </Section>

            <Section icon={IndianRupee} title="Cash reconciliation">
              <Row label="Opening cash" value={inr(r.opening_cash)} />
              <Row label="Cash sales" value={inr(r.collection_cash)} />
              <Row label="Approved cash expenses" value={inr(r.approved_cash_expenses)} />
              {r.cash_expense_remark && <p className="-mt-1 pl-1 text-[11px] text-ink-500 dark:text-white/50">{r.cash_expense_remark}</p>}
              <Row label="Cash deposited in bank" value={inr(r.cash_deposited)} />
              <Row label="Expected closing cash" value={inr(expectedClosing(r))} />
              <Row label="Actual closing cash" value={inr(r.actual_closing_cash)} />
              <div className="my-1 border-t border-dashed border-ink-200 dark:border-white/10" />
              <Row label="Cash difference" value={inr(r.cash_difference)} tone={Math.abs(r.cash_difference) < 0.5 ? 'good' : 'warn'} bold />
              {r.cash_difference_reason && <Reason text={r.cash_difference_reason} />}
            </Section>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
            <Section icon={Scale} title="Step 1 · MIS sales check">
              {r.mis_at || r.mis_system_sales !== null ? (
                <>
                  <Row label="Sales reported by store" value={inr(r.gross_sales)} />
                  <Row label="Sales as per system" value={r.mis_system_sales !== null ? inr(r.mis_system_sales) : '—'} />
                  {misDiff !== null && <Row label="Difference" value={inr(misDiff)} tone={Math.abs(misDiff) < 1 ? 'good' : 'warn'} bold />}
                  {r.mis_remark && <Reason text={r.mis_remark} label="Remark" />}
                  <p className="pt-1 text-[11px] text-ink-500 dark:text-white/50">{r.mis_by || '—'} · {when(r.mis_at)}</p>
                </>
              ) : <p className="text-xs text-ink-500 dark:text-white/50">{s.mis === 'flag' ? 'Sent back by MIS — see the correction above.' : 'Not done yet.'}</p>}
            </Section>

            <Section icon={Landmark} title="Step 2 · Accounts bank check">
              {banks.length === 0 && <p className="text-xs text-ink-500 dark:text-white/50">No UPI, card or cash deposit on this day.</p>}
              {banks.map((b) => <Row key={b.label} label={`${b.label} (${inr(b.amount)})`} value={b.ok ? 'In bank ✓' : '—'} tone={b.ok ? 'good' : undefined} />)}
              {r.acc_remark && <Reason text={r.acc_remark} label="Remark" />}
              <p className="pt-1 text-[11px] text-ink-500 dark:text-white/50">{r.acc_at ? `${r.acc_by || '—'} · ${when(r.acc_at)}` : s.acc === 'flag' ? 'Sent back by Accounts' : 'Not verified yet'}</p>
            </Section>

            <Section icon={Paperclip} title={`Attachments (${r.documents.length})`}>
              {r.documents.length === 0 && <p className="text-xs text-ink-500 dark:text-white/50">No document attached.</p>}
              {r.documents.map((d) => {
                const ext = d.name.split('.').pop()?.toLowerCase() ?? '';
                const Icon = ext === 'pdf' ? FileText : ['jpg', 'jpeg', 'png', 'webp', 'heic'].includes(ext) || d.type.startsWith('image/') ? ImageIcon : File;
                const href = d.link ?? (d.stored ? `/api/storeDesk/document/${encodeURIComponent(d.id)}` : null);
                return (
                  <div key={d.id} className="flex items-center gap-3 rounded-xl border border-ink-200/70 dark:border-white/10 px-3 py-2">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sky-500/15 text-sky-600 dark:text-sky-300"><Icon className="h-4.5 w-4.5" /></span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-ink-900 dark:text-white" title={d.name}>{d.name}</p>
                      <p className="text-[11px] text-ink-500 dark:text-white/50">{size(d.size)} · {d.type || ext.toUpperCase()}</p>
                    </div>
                    {href && <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-lg bg-brand-500/15 px-2 py-1 text-[11px] font-semibold text-brand-700 dark:text-brand-200">Open <ExternalLink className="h-3 w-3" /></a>}
                  </div>
                );
              })}
              {r.documents.some((d) => !d.link && !d.stored) && (
                <p className="text-[11px] text-ink-500 dark:text-white/50">StoreDesk keeps only the file name — the file itself goes out with the EOD e-mail, so open it from that mail.</p>
              )}
            </Section>
          </div>

          {r.additional_remarks && (
            <div className="mt-4"><Section icon={FileText} title="Manager's remarks"><p className="text-sm text-ink-700 dark:text-white/80">{r.additional_remarks}</p></Section></div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

function Section({ icon: Icon, title, children }: { icon: typeof Receipt; title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-ink-200/70 dark:border-white/10 bg-white/60 dark:bg-white/[0.03] p-4">
      <p className="mb-2 flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-ink-500 dark:text-white/55"><Icon className="h-4 w-4 text-brand-500" />{title}</p>
      <div className="space-y-1.5 text-sm">{children}</div>
    </div>
  );
}
function Row({ label, value, bold = false, tone, dim = false }: { label: string; value: string; bold?: boolean; tone?: 'good' | 'warn'; dim?: boolean }) {
  const c = tone === 'good' ? 'text-emerald-600 dark:text-emerald-300' : tone === 'warn' ? 'text-amber-600 dark:text-amber-300' : 'text-ink-900 dark:text-white';
  return (
    <div className={`flex items-center justify-between gap-3 ${dim ? 'opacity-50' : ''}`}>
      <span className="text-ink-600 dark:text-white/65">{label}</span>
      <span className={`tabular-nums ${bold ? 'font-bold' : 'font-medium'} ${c}`}>{value}</span>
    </div>
  );
}
function Reason({ text, label = 'Reason' }: { text: string; label?: string }) {
  return <p className="mt-1 rounded-lg bg-amber-500/10 p-2 text-xs text-ink-700 ring-1 ring-amber-500/20 dark:text-white/80"><b className="text-amber-700 dark:text-amber-300">{label}:</b> {text}</p>;
}
