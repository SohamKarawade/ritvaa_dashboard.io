import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AlertCircle, Boxes, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, ExternalLink, Layers, Loader2, PackageOpen, RefreshCw, Search, Tag, Factory, X, Gem, CheckCircle2, FileSpreadsheet } from 'lucide-react';
import { getSkuImage, shopifyImage, type SkuGalleryData } from '@/lib/analytics';
import { formatCurrency, formatNumber } from '@/lib/format';
import {
  daysText, LOCATION_NAME, locMeta, PLACES, SOURCE_LABEL, SOURCE_NOTE, SOURCES, STATUS_COLOR, STATUS_LABEL, useStock,
  type StockData, type StockItem, type StockSource, type StockStatus, type StockView,
} from '@/lib/stock';
import { FilterTile } from '@/pages/Calendar';
import { ExportButton } from '@/components/ExportButton';
import { ChartCard } from '@/components/ChartCard';
import { PieChart } from '@/components/charts/PieChart';
import { SkuGallery } from '@/components/SkuGallery';
import { openSkuDetail } from '@/components/StockDetail';
import { round, useExportTable, type Row } from '@/lib/excelExport';
import { CAT_GRADIENTS, OTHER_GRADIENT } from '@/lib/gradient';
import { SaleTag } from '@/components/SaleTag';

/** Shared pieces of the Stock pages. */

export function useStockPage(): { data: StockData | null; state: ReactNode | null; reload: () => void } {
  const { data, error, reload } = useStock();
  if (error) {
    return {
      data: null, reload,
      state: (
        <div className="mx-auto flex max-w-lg flex-col items-center gap-3 px-6 py-24 text-center">
          <AlertCircle className="h-10 w-10 text-rose-500" />
          <p className="font-semibold text-ink-900 dark:text-white">Couldn't load the stock data</p>
          <p className="text-sm text-ink-500 dark:text-white/60">{error}</p>
          <button onClick={reload} className="rounded-lg bg-brand-500/20 px-4 py-2 text-sm font-medium text-brand-600 hover:bg-brand-500/30 dark:text-brand-200">Retry</button>
        </div>
      ),
    };
  }
  if (!data) {
    return {
      data: null, reload,
      state: (
        <div className="flex flex-col items-center justify-center gap-3 py-24 text-ink-500 dark:text-white/60">
          <Loader2 className="h-8 w-8 animate-spin text-brand-500" /> Loading stock…
        </div>
      ),
    };
  }
  if (!data.items.length) {
    return {
      data: null, reload,
      state: (
        <div className="mx-auto flex max-w-lg flex-col items-center gap-3 px-6 py-24 text-center">
          <PackageOpen className="h-10 w-10 text-brand-400" />
          <p className="font-semibold text-ink-900 dark:text-white">No stock file loaded yet</p>
          <p className="text-sm text-ink-500 dark:text-white/60">
            Put the two stock files in the <b>Stock</b> folder next to Reports: <b>Ritvaa HO</b> (OMS export) and <b>Store</b> (Odoo export).
            They load by themselves within a few seconds.
          </p>
        </div>
      ),
    };
  }
  return { data, state: null, reload };
}

const niceDay = (d?: string | null) =>
  d ? new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
export { niceDay };

export function StockHeader({ title, icon: Icon, note, data, onReload }: { title: string; icon: typeof Boxes; note: string; data: StockData; onReload: () => void }) {
  const ho = locMeta(data, 'Ritvaa HO');
  const st = locMeta(data, 'Store');
  const mf = locMeta(data, 'Central Factory');
  const m = data.meta;
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 animate-fade-in-up">
      <div className="flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-accent-500 text-white shadow-glow">
          <Icon className="h-5 w-5" />
        </div>
        <div>
          <h2 className="font-display text-xl font-bold text-ink-900 dark:text-white sm:text-2xl">{title}</h2>
          <p className="text-sm text-ink-500 dark:text-white/55">{note}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs text-ink-500 dark:text-white/50">
        <span title={`${ho?.file_name ?? 'no file'} · ${st?.file_name ?? 'no file'}`}>
          Ritvaa HO <b className="text-ink-700 dark:text-white/80">{ho ? niceDay(ho.stock_date) : 'no file'}</b>
          {' · '}Store <b className="text-ink-700 dark:text-white/80">{st ? niceDay(st.stock_date) : 'no file'}</b>
          {' · '}Central Factory <b className="text-ink-700 dark:text-white/80">{mf ? niceDay(mf.stock_date) : 'not loaded'}</b>
          {' · '}sales up to <b className="text-ink-700 dark:text-white/80">{niceDay(m?.online_as_of)}</b> online, <b className="text-ink-700 dark:text-white/80">{niceDay(m?.store_as_of)}</b> store
          {' · '}{formatNumber(data.items.length)} SKUs kept
        </span>
        <button onClick={onReload} className="rounded-lg p-1.5 hover:bg-ink-100 dark:hover:bg-white/10" title="Reload stock">
          <RefreshCw className="h-3.5 w-3.5" />
        </button>
        <ExportButton pageName={title} notes={[
          `Ritvaa HO stock: ${ho ? `${ho.file_name} (${niceDay(ho.stock_date)})` : 'no file'} · Store stock: ${st ? `${st.file_name} (${niceDay(st.stock_date)})` : 'no file'} · Central Factory stock: ${mf ? `${mf.file_name}, Central Factory rows (${niceDay(mf.stock_date)})` : 'not loaded'}`,
          `Sales up to ${niceDay(m?.online_as_of)} online, ${niceDay(m?.store_as_of)} store`,
        ]} />
      </div>
    </div>
  );
}

/**
 * Stock check: each stock file next to what the dashboard counts from it, so the
 * numbers can be checked against the files at a glance.
 *   File      = what the loader read from the newest file (SKUs listed, SKUs with pieces, pieces)
 *   Dashboard = what the Stock pages count for that place now (no filters)
 * Committed / in transit come from the online orders, not from the files, and are
 * only added in "Total pieces".
 */
export function StockCheck({ data }: { data: StockData }) {
  const [open, setOpen] = useState(false);
  const places = PLACES.map((src) => {
    const meta = locMeta(data, LOCATION_NAME[src]);
    const items = data.views[src].items.filter((i) => i.available > 0);
    const pcs = items.reduce((t, i) => t + i.available, 0);
    // Central Factory not loaded yet (older Ritvaa HO file): nothing to check, as long as nothing is counted
    const ok = meta ? meta.pieces === pcs && (meta.skus_with_stock == null || meta.skus_with_stock === items.length) : src === 'central' && pcs === 0;
    return { src, label: SOURCE_LABEL[src], meta, skus: items.length, pcs, ok };
  });
  const all = data.views.all.items.filter((i) => i.available > 0);
  const both = all.filter((i) => PLACES.filter((p) => i.loc[p].available > 0).length > 1).length;
  const allPcs = all.reduce((t, i) => t + i.available, 0);
  const allOk = places.every((p) => p.ok);
  const n = (v: number | null | undefined) => (v == null ? '—' : formatNumber(v));
  return (
    <div className="glass-card rounded-2xl px-4 py-3 animate-fade-in-up">
      <button onClick={() => setOpen(!open)} className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 text-left text-xs text-ink-600 dark:text-white/70">
        <span className={`flex items-center gap-1.5 font-bold ${allOk ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
          {allOk ? <CheckCircle2 className="h-4 w-4" /> : <AlertCircle className="h-4 w-4" />}
          {allOk ? 'Stock matches the files' : 'Stock does not match the files'}
        </span>
        {places.map((p) => (
          <span key={p.src} title={p.meta?.file_path ?? undefined}>{p.label}: <b className="text-ink-800 dark:text-white">{n(p.skus)}</b> SKUs · <b className="text-ink-800 dark:text-white">{n(p.pcs)}</b> pcs
            <span className="text-ink-400 dark:text-white/40"> (file {p.meta?.file_name ?? '—'}, {n(p.meta?.skus_in_file)} rows)</span></span>
        ))}
        <span>All stock: <b className="text-ink-800 dark:text-white">{n(all.length)}</b> SKUs · <b className="text-ink-800 dark:text-white">{n(allPcs)}</b> pcs
          <span className="text-ink-400 dark:text-white/40"> ({n(both)} SKUs are in more than one place, counted once)</span></span>
        <span className="ml-auto text-ink-400 dark:text-white/40">{open ? 'Hide' : 'How it is counted'}</span>
      </button>
      {open && (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[640px] text-xs">
            <thead className="text-left text-ink-500 dark:text-white/50">
              <tr><th className="py-1 pr-3">Place</th><th className="pr-3">File loaded</th><th className="pr-3 text-right">Rows (SKUs) in file</th><th className="pr-3 text-right">SKUs with pieces</th><th className="pr-3 text-right">Pieces in file</th><th className="pr-3 text-right">Dashboard SKUs</th><th className="pr-3 text-right">Dashboard pieces</th><th>Check</th></tr>
            </thead>
            <tbody className="text-ink-700 dark:text-white/80">
              {places.map((p) => (
                <tr key={p.src} className="border-t border-ink-100 dark:border-white/10">
                  <td className="py-1.5 pr-3 font-semibold">{p.label}</td>
                  <td className="pr-3"><span className="inline-flex items-center gap-1"><FileSpreadsheet className="h-3.5 w-3.5" />{p.meta ? `${p.meta.file_name} · ${niceDay(p.meta.stock_date)}` : 'no file'}</span>
                    {p.meta?.file_path && <div className="break-all text-[11px] text-ink-400 dark:text-white/40">{p.meta.file_path}</div>}
                    {p.meta?.left_out && <div className="text-[11px] text-amber-600 dark:text-amber-400">Not counted: {p.meta.left_out}</div>}</td>
                  <td className="pr-3 text-right tabular-nums">{n(p.meta?.skus_in_file)}</td>
                  <td className="pr-3 text-right tabular-nums">{n(p.meta?.skus_with_stock)}</td>
                  <td className="pr-3 text-right tabular-nums">{n(p.meta?.pieces)}</td>
                  <td className="pr-3 text-right tabular-nums">{n(p.skus)}</td>
                  <td className="pr-3 text-right tabular-nums">{n(p.pcs)}</td>
                  <td className={p.ok ? 'font-semibold text-emerald-600 dark:text-emerald-400' : 'font-semibold text-rose-600 dark:text-rose-400'}>{p.ok ? 'Matches' : 'Different'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <ul className="mt-2 list-disc space-y-0.5 pl-5 text-[11px] text-ink-500 dark:text-white/50">
            <li>Pieces = Ritvaa HO "Available Quantity" (good bucket, Ritvaa HO site rows), Central Factory "Available Quantity" (good bucket, Central Factory site rows of the same Ritvaa HO file) and Store "Free To Use Quantity". Rows with 0 pieces are listed in the file but are not "in stock".</li>
            <li>All stock = Ritvaa HO + Store + Central Factory. A SKU in more than one place is one SKU; its pieces are added.</li>
            <li>"Total pieces" on Stock Analysis also adds online orders still committed / in transit (from the order reports) — those are not in the stock files.</li>
          </ul>
        </div>
      )}
    </div>
  );
}

/** All stock / Ritvaa HO / Store / Central Factory switch. */
export function SourceTabs({ data, value, onChange }: { data: StockData; value: StockSource; onChange: (s: StockSource) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex items-center gap-1 rounded-xl bg-ink-100/70 p-1 dark:bg-white/5">
        {SOURCES.map((s) => {
          const pieces = data.views[s].items.reduce((t, i) => t + i.available, 0);
          return (
            <button key={s} onClick={() => onChange(s)} title={SOURCE_NOTE[s]}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all duration-300 ${value === s ? 'bg-gradient-to-r from-brand-500 to-accent-500 text-white shadow-glow' : 'text-ink-500 hover:text-ink-900 dark:text-white/60 dark:hover:text-white'}`}>
              {SOURCE_LABEL[s]} <span className={`ml-1 font-medium tabular-nums ${value === s ? 'text-white/85' : 'text-ink-400 dark:text-white/40'}`}>{formatNumber(pieces)}</span>
            </button>
          );
        })}
      </div>
      <span className="text-[11px] text-ink-500 dark:text-white/45">{SOURCE_NOTE[value]}</span>
    </div>
  );
}

export function StockThumb({ sku, name, size = 48 }: { sku: string; name: string; size?: number }) {
  const [broken, setBroken] = useState(false);
  const img = getSkuImage(sku)?.image;
  const letters = (name.replace(/^ritvaa\s+/i, '').match(/[A-Za-z0-9]+/g) ?? ['?']).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
  return (
    <span data-export-ignore className="relative flex shrink-0 items-center justify-center overflow-hidden rounded-xl border border-ink-200/70 bg-gradient-to-br from-brand-500/15 to-accent-500/15 text-xs font-bold text-brand-600 dark:border-white/10 dark:text-brand-200"
      style={{ width: size, height: size }}>
      {letters}
      {img && !broken && <img src={shopifyImage(img, size * 3)} alt="" loading="lazy" onError={() => setBroken(true)} className="absolute inset-0 h-full w-full bg-white object-contain" />}
    </span>
  );
}

export function StatusPill({ status }: { status: StockStatus }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold"
      style={{ background: `${STATUS_COLOR[status]}1f`, color: STATUS_COLOR[status] }}>
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: STATUS_COLOR[status] }} />
      {STATUS_LABEL[status]}
    </span>
  );
}

export function SiteLink({ sku }: { sku: string }) {
  const url = getSkuImage(sku)?.url;
  return url ? (
    <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-semibold text-brand-600 hover:underline dark:text-brand-300">
      View <ExternalLink className="h-3 w-3" />
    </a>
  ) : <span className="text-xs text-ink-400 dark:text-white/35">—</span>;
}

// ---- buckets used by the charts (and their click filters) ----

export const MRP_BANDS: [string, number, number][] = [
  ['Under ₹3K', 0, 3000], ['₹3K–5K', 3000, 5000], ['₹5K–7.5K', 5000, 7500], ['₹7.5K–10K', 7500, 10000],
  ['₹10K–15K', 10000, 15000], ['₹15K–25K', 15000, 25000], ['₹25K+', 25000, Infinity],
];
export const bandOf = (i: StockItem) => (i.mrp > 0 ? MRP_BANDS.find(([, lo, hi]) => i.mrp >= lo && i.mrp < hi)?.[0] ?? '' : 'MRP not known');

/** How long the stock lasts (selling SKUs). */
export const LASTS: [string, number, number][] = [
  ['Sold out', -1, 0], ['Under 7 d', 0, 7], ['7–15 d', 7, 15], ['15–30 d', 15, 30], ['1–3 months', 30, 90], ['3–6 months', 90, 180], ['6 months +', 180, Infinity],
];
export function lastsOf(i: StockItem): string {
  if (i.sold90 <= 0 || !i.tracked) return '';
  if (i.available <= 0) return 'Sold out';
  const d = i.daysLeft ?? Infinity;
  return LASTS.find(([, lo, hi]) => lo >= 0 && d >= lo && d < hi)?.[0] ?? '';
}

/** Time since the last sale (pieces in stock). */
export const AGES: [string, number, number][] = [['Under 30 d', 0, 30], ['30–90 d', 30, 90], ['3–6 months', 90, 180], ['6–12 months', 180, 365], ['Over 1 year', 365, Infinity]];
export function ageOf(i: StockItem, data: StockData): string {
  if (!i.lastSale) return 'Never sold';
  const asOf = i.source === 'ho' ? data.meta?.online_as_of : i.source === 'store' ? data.meta?.store_as_of : data.meta?.sales_as_of;
  const ref = asOf ? new Date(`${asOf}T00:00:00`).getTime() : Date.now();
  const d = (ref - new Date(`${i.lastSale}T00:00:00`).getTime()) / 86_400_000;
  return AGES.find(([, lo, hi]) => d >= lo && d < hi)?.[0] ?? 'Under 30 d';
}

// ---- filters: search + category / collection / vendor tiles, and chart clicks ----

export interface StockFilter {
  q: string; category: string; collection: string; vendor: string; brand: string; status: string; band: string; lasts: string; age: string;
  /** Click on a KPI card: only the SKUs behind that number. */
  only: { label: string; skus: Set<string> } | null;
  /** Click on an "Other (n)" donut slice: everything except the named slices. */
  other: { key: 'category' | 'collection' | 'vendor' | 'brand'; label: string; exclude: string[] } | null;
}
export const noStockFilter: StockFilter = { q: '', category: 'All', collection: 'All', vendor: 'All', brand: 'All', status: 'All', band: 'All', lasts: 'All', age: 'All', only: null, other: null };

// ---- one filter for every Stock page: set it on one page, the others show the same ----
let sharedFilter: StockFilter = noStockFilter;
const filterListeners = new Set<(f: StockFilter) => void>();
export function useStockFilter(): [StockFilter, (f: StockFilter) => void] {
  const [f, setF] = useState<StockFilter>(sharedFilter);
  useEffect(() => {
    filterListeners.add(setF);
    return () => { filterListeners.delete(setF); };
  }, []);
  return [f, (next: StockFilter) => { sharedFilter = next; filterListeners.forEach((l) => l(next)); }];
}

/** Short text key of a filter (for animation keys) — the SKU sets aren't spelled out. */
export function stockFilterKey(f: StockFilter): string {
  return JSON.stringify({ ...f, only: f.only?.label ?? null, other: f.other ? `${f.other.key}:${f.other.label}` : null });
}

/** Click handlers for a KPI card on a Stock page: single click = only its SKUs
 *  (click again to clear), double click = their pictures. Nothing behind it = not clickable. */
export function kpiClick(label: string, list: StockItem[], f: StockFilter, setF: (f: StockFilter) => void,
  open: (title: string, items: StockItem[]) => void) {
  if (!list.length && f.only?.label !== label) return {};
  return { onSelect: () => setF(toggleOnly(f, label, list)), onOpen: () => open(label, list), active: f.only?.label === label };
}

/** Click on a KPI card: filter to its SKUs (click again to clear). */
export function toggleOnly(f: StockFilter, label: string, items: StockItem[]): StockFilter {
  return { ...f, only: f.only?.label === label ? null : { label, skus: new Set(items.map((i) => i.sku)) } };
}
type ChipKey = 'status' | 'band' | 'lasts' | 'age';
const CHIP_LABEL: Record<ChipKey, string> = { status: 'Status', band: 'Price', lasts: 'Stock lasts', age: 'Last sale' };

export function applyStockFilter(items: StockItem[], f: StockFilter, data?: StockData): StockItem[] {
  const q = f.q.trim().toLowerCase();
  return items.filter((i) =>
    (f.category === 'All' || i.category === f.category)
    && (f.collection === 'All' || i.collection === f.collection)
    && (f.vendor === 'All' || i.vendor === f.vendor)
    && (f.brand === 'All' || i.brand === f.brand)
    && (f.status === 'All' || STATUS_LABEL[i.status] === f.status)
    && (f.band === 'All' || bandOf(i) === f.band)
    && (f.lasts === 'All' || lastsOf(i) === f.lasts)
    && (f.age === 'All' || !data || ageOf(i, data) === f.age)
    && (!f.only || f.only.skus.has(i.sku))
    && (!f.other || !f.other.exclude.includes(i[f.other.key]))
    && (!q || i.sku.toLowerCase().includes(q) || i.name.toLowerCase().includes(q)));
}

/** Click on a chart slice: filter by it (click again to clear). */
export function toggle(f: StockFilter, key: keyof StockFilter, value: string): StockFilter {
  return { ...f, [key]: f[key] === value ? 'All' : value };
}

export function StockFilters({ items, f, onChange, extra, source }: {
  items: StockItem[]; f: StockFilter; onChange: (f: StockFilter) => void; extra?: ReactNode;
  source?: { data: StockData; value: StockSource; onChange: (s: StockSource) => void };
}) {
  const opts = useMemo(() => {
    const u = (vals: string[]) => ['All', ...[...new Set(vals)].sort((a, b) => a.localeCompare(b))];
    return { category: u(items.map((i) => i.category)), collection: u(items.map((i) => i.collection)), vendor: u(items.map((i) => i.vendor)), brand: u(items.map((i) => i.brand)) };
  }, [items]);
  const on = (Object.keys(noStockFilter) as (keyof StockFilter)[]).some((k) => f[k] !== noStockFilter[k]);
  const chips = (Object.keys(CHIP_LABEL) as ChipKey[]).filter((k) => f[k] !== 'All');
  return (
    <div className="glass-card relative z-20 space-y-2 rounded-2xl p-3 animate-fade-in-up" style={{ animationDelay: '0.05s' }}>
      {source && <SourceTabs data={source.data} value={source.value} onChange={source.onChange} />}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5 xl:grid-cols-6">
        <div className="relative col-span-2 sm:col-span-1 xl:col-span-2">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
          <input value={f.q} onChange={(e) => onChange({ ...f, q: e.target.value })} placeholder="Search SKU or product name…"
            className="h-full min-h-[44px] w-full rounded-xl border border-ink-200 bg-white/70 py-2 pl-9 pr-8 text-sm text-ink-900 placeholder-ink-400 focus:outline-none focus:ring-2 focus:ring-brand-400/60 dark:border-white/10 dark:bg-white/[0.04] dark:text-white dark:placeholder-white/40" />
          {f.q && (
            <button onClick={() => onChange({ ...f, q: '' })} className="absolute right-2 top-1/2 -translate-y-1/2 text-ink-400 hover:text-ink-700 dark:hover:text-white" aria-label="Clear search">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        <FilterTile label="Category" value={f.category} options={opts.category} onChange={(v) => onChange({ ...f, category: v, other: f.other?.key === 'category' ? null : f.other })} />
        <FilterTile label="Collection" value={f.collection} options={opts.collection} onChange={(v) => onChange({ ...f, collection: v, other: f.other?.key === 'collection' ? null : f.other })} />
        <FilterTile label="Vendor" value={f.vendor} options={opts.vendor} onChange={(v) => onChange({ ...f, vendor: v, other: f.other?.key === 'vendor' ? null : f.other })} />
        <FilterTile label="Brand" value={f.brand} options={opts.brand} onChange={(v) => onChange({ ...f, brand: v, other: f.other?.key === 'brand' ? null : f.other })} />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {extra}
        {f.only && (
          <button onClick={() => onChange({ ...f, only: null })}
            className="mt-2 inline-flex items-center gap-1 rounded-full bg-brand-500/15 px-2.5 py-1 text-xs font-semibold text-brand-700 animate-fade-in hover:bg-brand-500/25 dark:text-brand-200">
            Showing: {f.only.label} <X className="h-3 w-3" />
          </button>
        )}
        {f.other && (
          <button onClick={() => onChange({ ...f, other: null })}
            className="mt-2 inline-flex items-center gap-1 rounded-full bg-brand-500/15 px-2.5 py-1 text-xs font-semibold text-brand-700 animate-fade-in hover:bg-brand-500/25 dark:text-brand-200">
            {f.other.key === 'category' ? 'Category' : f.other.key === 'collection' ? 'Collection' : f.other.key === 'brand' ? 'Brand' : 'Vendor'}: {f.other.label} <X className="h-3 w-3" />
          </button>
        )}
        {chips.map((k) => (
          <button key={k} onClick={() => onChange({ ...f, [k]: 'All' })}
            className="mt-2 inline-flex items-center gap-1 rounded-full bg-brand-500/15 px-2.5 py-1 text-xs font-semibold text-brand-700 animate-fade-in hover:bg-brand-500/25 dark:text-brand-200">
            {CHIP_LABEL[k]}: {f[k]} <X className="h-3 w-3" />
          </button>
        ))}
        {on && (
          <button onClick={() => onChange(noStockFilter)} className="mt-2 text-xs font-semibold text-rose-500 hover:text-rose-600">Clear filters</button>
        )}
      </div>
    </div>
  );
}

// ---- pie slices: biggest 7 in fixed colours, the rest as "Other" ----

/** Categorical colours: gradient pairs from lib/gradient.ts, always in this order. */
export const CAT_COLORS = CAT_GRADIENTS.map(([c]) => c);
export const OTHER_COLOR = OTHER_GRADIENT[0];

export function pieSlices<T extends { label: string; value: number }>(data: T[], n = 7): (T & { color: string; color2: string; other?: boolean })[] {
  const sorted = [...data].filter((d) => d.value > 0).sort((a, b) => b.value - a.value);
  const top = sorted.slice(0, n).map((d, i) => {
    const [color, color2] = CAT_GRADIENTS[i % CAT_GRADIENTS.length];
    return { ...d, color, color2 };
  });
  const rest = sorted.slice(n);
  if (!rest.length) return top;
  const other = { ...rest[0], label: `Other (${rest.length})`, value: rest.reduce((s, d) => s + d.value, 0), color: OTHER_GRADIENT[0], color2: OTHER_GRADIENT[1], other: true };
  return [...top, other];
}

export type PieKey = 'category' | 'collection' | 'vendor' | 'brand';
const PIE_DIMS: { key: PieKey; name: string; icon: typeof Tag; color: string }[] = [
  { key: 'category', name: 'Category', icon: Tag, color: 'text-violet-500' },
  { key: 'collection', name: 'Collection', icon: Layers, color: 'text-teal-500' },
  { key: 'vendor', name: 'Vendor', icon: Factory, color: 'text-amber-500' },
  { key: 'brand', name: 'Brand', icon: Gem, color: 'text-rose-500' },
];

/**
 * Category / collection / vendor pies (top of every Stock page). Click a slice
 * to filter the page, double-click to see its products with pictures.
 */
export function StockPies({ items, measure, label, format = 'number', f, onFilter, onOpen, animKey, note, dims = ['category', 'collection', 'vendor'] }: {
  items: StockItem[]; measure: (i: StockItem) => number; label: string; format?: 'number' | 'currency';
  f: StockFilter; onFilter: (f: StockFilter) => void; onOpen: (title: string, items: StockItem[]) => void; animKey: string; note?: string;
  /** Which donuts (default category, collection, vendor). */
  dims?: PieKey[];
}) {
  const fmt = (v: number) => (format === 'currency' ? formatCurrency(v, true) : formatNumber(v));
  return (
    <div className={`grid gap-4 sm:gap-6 ${dims.length === 4 ? 'md:grid-cols-2 2xl:grid-cols-4' : 'lg:grid-cols-3'}`}>
      {PIE_DIMS.filter((d) => dims.includes(d.key)).map((dim, k) => {
        const groups = new Map<string, { value: number; skus: number }>();
        for (const i of items) {
          const v = measure(i);
          if (v <= 0) continue;
          const g = groups.get(i[dim.key]) ?? { value: 0, skus: 0 };
          g.value += v; g.skus += 1;
          groups.set(i[dim.key], g);
        }
        const list = [...groups.entries()].map(([lbl, g]) => ({ label: lbl, value: g.value, skus: g.skus }));
        const slices = pieSlices(list);
        const topSet = new Set(slices.filter((s) => !s.other).map((s) => s.label));
        const itemsOf = (idx: number) => {
          const s = slices[idx];
          return items.filter((i) => measure(i) > 0 && (s.other ? !topSet.has(i[dim.key]) : i[dim.key] === s.label));
        };
        const data = slices.map((s) => {
          const skus = s.other ? list.filter((x) => !topSet.has(x.label)).reduce((t, x) => t + x.skus, 0) : s.skus;
          return { ...s, stats: [{ label, value: fmt(s.value) }, { label: 'SKUs', value: formatNumber(skus) }], exportExtra: { SKUs: skus } };
        });
        return (
          <ChartCard key={dim.key} title={`By ${dim.name.toLowerCase()} · ${label.toLowerCase()}`}
            subtitle={note ?? 'Click a slice to filter · double-click for its products'} icon={<dim.icon className={`h-4 w-4 ${dim.color}`} />} delay={0.1 + k * 0.05}>
            {data.length ? (
              <PieChart key={`${dim.key}-${animKey}`} data={data} compactLegend size={180} valueFormat={format} animateKey={animKey}
                onSelect={(idx) => {
                  const s = data[idx];
                  if (!s.other) { onFilter(toggle({ ...f, other: f.other?.key === dim.key ? null : f.other }, dim.key, s.label)); return; }
                  // "Other (n)": everything outside the named slices (click again to clear)
                  const same = f.other?.key === dim.key;
                  onFilter({ ...f, [dim.key]: 'All', other: same ? null : { key: dim.key, label: s.label, exclude: [...topSet] } });
                }}
                onOpen={(idx) => onOpen(`${dim.name} · ${data[idx].label}`, itemsOf(idx))}
                activeLabel={f[dim.key] !== 'All' ? f[dim.key] : f.other?.key === dim.key ? f.other.label : undefined} />
            ) : <p className="py-10 text-center text-sm text-ink-500 dark:text-white/50">Nothing to show for these filters.</p>}
          </ChartCard>
        );
      })}
    </div>
  );
}

// ---- product (picture) page for a chart slice ----

export function toGallery(items: StockItem[]): SkuGalleryData {
  const list = items.map((i) => {
    const img = getSkuImage(i.sku);
    return {
      sku: i.sku, name: i.name, vendor: i.vendor, gender: '', onlineTitle: img?.title ?? null,
      category: i.category, collection: i.collection,
      qty: i.soldAll, revenue: i.salesValue,
      orders: (i.source === 'all' || i.source === 'ho' ? i.online.orders : 0) + (i.source === 'all' || i.source === 'store' ? i.store.orders : 0),
      lastSold: i.lastSale ?? '', image: img?.image ?? null, productUrl: img?.url ?? null,
    };
  });
  return { items: list, totalQty: list.reduce((s, x) => s + x.qty, 0), totalRevenue: list.reduce((s, x) => s + x.revenue, 0), imagesFound: list.filter((x) => x.image).length };
}

/** Double-click on any Stock chart: the products behind it, with pictures (same page as the other dashboards). */
export function useStockGallery(data: StockData | null, src: StockSource) {
  const [g, setG] = useState<{ title: string; items: StockItem[] } | null>(null);
  useEffect(() => { document.querySelector('main')?.scrollTo({ top: 0 }); }, [g]);
  const open = (title: string, items: StockItem[]) => { if (items.length) setG({ title, items }); };
  const ho = data ? locMeta(data, 'Ritvaa HO') : undefined;
  const st = data ? locMeta(data, 'Store') : undefined;
  const mf = data ? locMeta(data, 'Central Factory') : undefined;
  const node = g ? (
    <div className="px-3 py-4 sm:px-6 sm:py-6">
      <SkuGallery title={g.title} value={`${formatNumber(g.items.length)} products`}
        note={`${SOURCE_LABEL[src]} · ${formatNumber(g.items.reduce((s, i) => s + i.available, 0))} pieces available · units / revenue = all sales so far`}
        gallery={toGallery(g.items)}
        periodLabel={`Stock as of ${src === 'store' ? niceDay(st?.stock_date) : src === 'ho' ? niceDay(ho?.stock_date) : src === 'central' ? niceDay(mf?.stock_date) : `${niceDay(ho?.stock_date)} (HO) / ${niceDay(st?.stock_date)} (Store) / ${niceDay(mf?.stock_date)} (Central)`}`}
        onBack={() => setG(null)} backLabel="Back to the Stock page" stockSource={src} />
    </div>
  ) : null;
  return { open, node };
}

// ---- product table (10 rows a page, arrows + 10 / 20 / 50 / 100) ----

export type StockCol = 'status' | 'location' | 'available' | 'total' | 'sold30' | 'sold90' | 'speed' | 'days' | 'lastSale' | 'mrp' | 'value' | 'stockUp';

const COL_LABEL: Record<StockCol, string> = {
  status: 'Status', location: 'HO / Store / Central', available: 'Available', total: 'Total', sold30: 'Sold 30 d', sold90: 'Sold 90 d', speed: 'Per week',
  days: 'Stock lasts', lastSale: 'Last sale', mrp: 'MRP', value: 'Stock value', stockUp: 'Order now',
};
const PAGE_SIZES = [10, 20, 50, 100];

export function StockTable({ rows, cols, stockUpOf, empty = 'No products here.' }: {
  rows: StockItem[]; cols: StockCol[]; stockUpOf?: (i: StockItem) => number; empty?: string;
}) {
  const [size, setSize] = useState(10);
  const [page, setPage] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { setPage(0); }, [rows]);
  const both = rows[0]?.source === 'all';
  const showCols = cols.filter((c) => c !== 'location' || both);
  // Excel export: every row (not only this page), with the raw numbers
  const exportRows = useMemo(() => rows.map((i) => {
    const r: Row = { SKU: i.sku, Product: i.name, Category: i.category, Collection: i.collection, Vendor: i.vendor, 'Fast seller': i.fast ? 'Yes' : '' };
    for (const c of showCols) {
      switch (c) {
        case 'status': r.Status = STATUS_LABEL[i.status]; break;
        case 'location': r['Ritvaa HO'] = i.loc.ho.available; r.Store = i.loc.store.available; r['Central Factory'] = i.loc.central.available; break;
        case 'available': r.Available = i.available; break;
        case 'total': r['Total (avail + committed + transit)'] = i.total; break;
        case 'sold30': r['Sold 30 d'] = i.sold30; break;
        case 'sold90': r['Sold 90 d'] = i.sold90; break;
        case 'speed': r['Per week'] = round(i.speed * 7, 1); break;
        case 'days': r['Stock lasts (days)'] = i.available <= 0 ? 'Out' : i.daysLeft === null ? 'Not selling' : Math.round(i.daysLeft); break;
        case 'lastSale': r['Last sale'] = i.lastSale ?? ''; break;
        case 'mrp': r['MRP (₹)'] = i.mrp || ''; break;
        case 'value': r['Stock value (₹)'] = round(i.value); break;
        case 'stockUp': r['Order now'] = stockUpOf ? stockUpOf(i) : 0; break;
      }
    }
    r.Website = getSkuImage(i.sku)?.url ?? '';
    return r;
  }), [rows, cols, stockUpOf]); // eslint-disable-line react-hooks/exhaustive-deps
  useExportTable(exportRows, { fallbackTitle: 'Products', ref });

  if (!rows.length) return <div ref={ref} className="flex h-[140px] items-center justify-center text-sm text-ink-500 dark:text-white/50">{empty}</div>;
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const cur = Math.min(page, pages - 1);
  const list = rows.slice(cur * size, cur * size + size);
  const skus = rows.map((r) => r.sku);
  const th = 'px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-ink-500 dark:text-white/50';
  const num = 'px-3 py-2.5 text-right tabular-nums';
  const cell = (i: StockItem, c: StockCol) => {
    switch (c) {
      case 'status': return <td key={c} className="px-3 py-2.5"><StatusPill status={i.status} /></td>;
      case 'location': return <td key={c} className={`${num} whitespace-nowrap text-ink-700 dark:text-white/80`}><span title="Ritvaa HO">{i.loc.ho.tracked ? formatNumber(i.loc.ho.available) : '—'}</span><span className="mx-1 text-ink-300 dark:text-white/25">/</span><span title="Store">{i.loc.store.tracked ? formatNumber(i.loc.store.available) : '—'}</span><span className="mx-1 text-ink-300 dark:text-white/25">/</span><span title="Central Factory">{i.loc.central.tracked ? formatNumber(i.loc.central.available) : '—'}</span></td>;
      case 'available': return <td key={c} className={`${num} font-bold text-ink-900 dark:text-white`}>{formatNumber(i.available)}</td>;
      case 'total': return <td key={c} className={`${num} text-ink-700 dark:text-white/80`} title={`${i.available} available + ${i.committed} committed + ${i.transit} in transit`}>{formatNumber(i.total)}</td>;
      case 'sold30': return <td key={c} className={`${num} text-ink-700 dark:text-white/80`}>{formatNumber(i.sold30)}</td>;
      case 'sold90': return <td key={c} className={`${num} text-ink-700 dark:text-white/80`}>{formatNumber(i.sold90)}</td>;
      case 'speed': return <td key={c} className={`${num} text-ink-700 dark:text-white/80`}>{i.speed > 0 ? (i.speed * 7).toFixed(1) : '—'}</td>;
      case 'days': return <td key={c} className={`${num} font-semibold`} style={{ color: STATUS_COLOR[i.status] }}>{i.available <= 0 ? 'Out' : daysText(i.daysLeft)}</td>;
      case 'lastSale': return <td key={c} className="whitespace-nowrap px-3 py-2.5 text-ink-600 dark:text-white/65">{niceDay(i.lastSale)}</td>;
      case 'mrp': return <td key={c} className={`${num} text-ink-700 dark:text-white/80`}>{i.mrp ? formatCurrency(i.mrp) : '—'}</td>;
      case 'value': return <td key={c} className={`${num} text-ink-800 dark:text-white/85`}>{i.mrp ? formatCurrency(i.value, true) : '—'}</td>;
      case 'stockUp': {
        const n = stockUpOf ? stockUpOf(i) : 0;
        return <td key={c} className={`${num}`}>
          {n > 0 ? <span className="rounded-lg bg-gradient-to-r from-brand-500 to-accent-500 px-2.5 py-1 text-sm font-bold text-white">{formatNumber(n)}</span> : <span className="text-ink-400">—</span>}
        </td>;
      }
    }
  };
  const btn = 'rounded-lg border border-ink-200 p-1.5 text-ink-600 transition-colors hover:border-brand-400 hover:text-brand-600 disabled:opacity-30 disabled:hover:border-ink-200 disabled:hover:text-ink-600 dark:border-white/15 dark:text-white/70';
  return (
    <div ref={ref}>
      <div className="-mx-1 overflow-x-auto scrollbar-thin">
        <table data-export-skip className="w-full min-w-[880px] text-sm">
          <thead>
            <tr className="border-b border-ink-200 dark:border-white/10">
              <th className={th}>Product</th>
              <th className={th}>Category</th>
              {showCols.map((c) => <th key={c} className={`${th} ${c === 'status' || c === 'lastSale' ? '' : 'text-right'}`}>{COL_LABEL[c]}</th>)}
              <th className={th}>Website</th>
            </tr>
          </thead>
          <tbody key={`${cur}-${size}-${rows.length}`} className="animate-fade-in">
            {list.map((i) => (
              <tr key={i.sku} onClick={() => openSkuDetail(i.sku, skus)}
                className="cursor-pointer border-b border-ink-100 transition-colors hover:bg-ink-50/70 dark:border-white/5 dark:hover:bg-white/[0.03]"
                title="Click for everything about this SKU">
                <td className="px-3 py-2.5">
                  <div className="flex items-center gap-3">
                    <StockThumb sku={i.sku} name={i.name} />
                    <div className="min-w-0">
                      <p className="max-w-[260px] truncate font-semibold text-ink-900 dark:text-white" title={i.name}>{i.name}</p>
                      <p className="text-xs text-ink-500 dark:text-white/45">{i.sku}{i.fast && <span className="ml-1.5 rounded bg-amber-500/15 px-1 py-px text-[10px] font-bold text-amber-700 dark:text-amber-300">FAST</span>}<SaleTag sku={i.sku} className="ml-1.5" showOff={false} /></p>
                    </div>
                  </div>
                </td>
                <td className="px-3 py-2.5">
                  <p className="whitespace-nowrap text-ink-700 dark:text-white/80">{i.category}</p>
                  <p className="text-xs text-ink-500 dark:text-white/45">{i.collection}</p>
                </td>
                {showCols.map((c) => cell(i, c))}
                <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}><SiteLink sku={i.sku} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs text-ink-500 dark:text-white/50 sm:pr-20">
        <span className="tabular-nums">{formatNumber(cur * size + 1)}–{formatNumber(cur * size + list.length)} of {formatNumber(rows.length)}</span>
        <div className="flex items-center gap-1.5">
          <button className={btn} disabled={cur === 0} onClick={() => setPage(0)} aria-label="First page"><ChevronsLeft className="h-4 w-4" /></button>
          <button className={btn} disabled={cur === 0} onClick={() => setPage(cur - 1)} aria-label="Previous page"><ChevronLeft className="h-4 w-4" /></button>
          <span className="px-2 tabular-nums">Page {cur + 1} of {pages}</span>
          <button className={btn} disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)} aria-label="Next page"><ChevronRight className="h-4 w-4" /></button>
          <button className={btn} disabled={cur >= pages - 1} onClick={() => setPage(pages - 1)} aria-label="Last page"><ChevronsRight className="h-4 w-4" /></button>
        </div>
        <div className="flex items-center gap-1">
          <span className="mr-1">Rows</span>
          {PAGE_SIZES.map((s) => (
            <button key={s} onClick={() => { setSize(s); setPage(0); }}
              className={`rounded-lg px-2.5 py-1 font-semibold transition-all ${size === s ? 'bg-gradient-to-r from-brand-500 to-accent-500 text-white shadow-glow' : 'text-ink-500 hover:text-ink-900 dark:text-white/60 dark:hover:text-white'}`}>
              {s}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/** The view (All / Ritvaa HO / Store) of the stock data. */
export const viewOf = (data: StockData, src: StockSource): StockView => data.views[src];
