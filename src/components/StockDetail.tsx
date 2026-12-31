import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, ExternalLink, History, ImageOff, Loader2, Store, X, ZoomIn } from 'lucide-react';
import { getSkuImage, shopifyImage } from '@/lib/analytics';
import { formatCurrency, formatNumber } from '@/lib/format';
import {
  daysText, fetchStockHistory, LOW_DAYS, RESTOCK_DAYS, STATUS_COLOR, STATUS_LABEL, stockUp, useStock,
  type StockData, type StockHistoryDay, type StockItem,
} from '@/lib/stock';
import { ChartCard } from '@/components/ChartCard';
import { DonutChart } from '@/components/charts/DonutChart';
import { LineCompareChart } from '@/components/charts/LineCompareChart';
import { round, useExportTable } from '@/lib/excelExport';
import { SaleTag } from '@/components/SaleTag';
import { ZoomImg } from '@/components/ZoomImg';

/**
 * Everything about one SKU: picture, stock at Ritvaa HO and in the Store,
 * committed / in transit / delivered (from the order reports), sales, how long
 * the stock lasts, details and stock history. Used on SKU Search and in the
 * pop-up that opens when a product is clicked on any product (picture) page.
 */

const niceDay = (d?: string | null) =>
  d ? new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';

function Tile({ label, value, sub, color }: { label: string; value: string; sub?: string; color?: string }) {
  return (
    <div className="rounded-xl border border-ink-200/70 bg-white/60 p-3.5 transition-all duration-300 hover:-translate-y-0.5 dark:border-white/10 dark:bg-white/[0.03]">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-500 dark:text-white/50">{label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums" style={{ color: color ?? undefined }}>
        <span className={color ? '' : 'text-ink-900 dark:text-white'}>{value}</span>
      </p>
      {sub && <p className="mt-0.5 text-[11px] leading-snug text-ink-500 dark:text-white/45">{sub}</p>}
    </div>
  );
}

function Pill({ status, prefix }: { status: StockItem['status']; prefix?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold"
      style={{ background: `${STATUS_COLOR[status]}1f`, color: STATUS_COLOR[status] }}>
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: STATUS_COLOR[status] }} />
      {prefix ? `${prefix}: ` : ''}{STATUS_LABEL[status]}
    </span>
  );
}

const locNote = (l: StockItem['loc']['ho']) =>
  !l.tracked ? 'Never in this stock file' : l.inLatest ? `In the latest file` : `Not in the latest file — counted as 0 (last ${niceDay(l.lastInFile)})`;

export function SkuDetail({ data, sku, onClose, compact = false }: { data: StockData; sku: string; onClose?: () => void; compact?: boolean }) {
  const i = data.views.all.bySku.get(sku);
  const ho = data.views.ho.bySku.get(sku);
  const st = data.views.store.bySku.get(sku);
  const mf = data.views.central.bySku.get(sku);
  const img = getSkuImage(sku);
  const [broken, setBroken] = useState(false);
  const [zoom, setZoom] = useState(false);
  const [history, setHistory] = useState<StockHistoryDay[]>([]);
  useEffect(() => { setBroken(false); setZoom(false); fetchStockHistory(sku).then(setHistory).catch(() => setHistory([])); }, [sku]);

  const rootRef = useRef<HTMLDivElement>(null);
  const up60 = i ? stockUp(i, 60) : 0;
  const rows: [string, string][] = i ? [
    ['SKU', i.sku],
    ['Category', i.category],
    ['Collection', i.collection],
    ['Brand', i.brand],
    ['Vendor', i.vendor],
    ['Size', i.size || '—'],
    ['MRP', i.mrp ? `${formatCurrency(i.mrp)}${i.mrpSource === 'store bills' ? ' (from store bills)' : i.mrpSource === 'store sales price' ? ' (Store sales price)' : i.mrpSource === 'store avg price' ? ' (Store average cost — no MRP known)' : ''}` : 'Not known'],
    ['MRP in Ritvaa HO file', i.hoMrp ? formatCurrency(i.hoMrp) : '—'],
    ['Sales price in Store file', i.storeMrp ? formatCurrency(i.storeMrp) : '—'],
    ['Average cost (store file)', i.avgCost ? formatCurrency(i.avgCost) : '—'],
    ['Name from', i.nameSource === 'online' ? 'Online orders' : i.nameSource === 'store' ? 'Store bills' : i.nameSource === 'stock' ? 'Ritvaa HO file (SKU Desc)' : i.nameSource === 'store stock' ? 'Store file' : '—'],
    ['Ritvaa HO file text', i.skuDesc || '—'],
    ['Store file name', i.storeName || '—'],
    ['First seen', niceDay(i.firstSeen)],
    ['Ritvaa HO file', i.loc.ho.tracked ? `${niceDay(i.loc.ho.firstInFile)} → ${niceDay(i.loc.ho.lastInFile)}` : 'Never'],
    ['Store file', i.loc.store.tracked ? `${niceDay(i.loc.store.firstInFile)} → ${niceDay(i.loc.store.lastInFile)}` : 'Never'],
    ['Central Factory (Ritvaa HO file)', i.loc.central.tracked ? `${niceDay(i.loc.central.firstInFile)} → ${niceDay(i.loc.central.lastInFile)}` : 'Never'],
  ] : [];

  // Excel export: every figure of this SKU on one sheet
  useExportTable(i ? [
    { Field: 'Product', Value: img?.title || i.name },
    ...rows.map(([k, v]) => ({ Field: k, Value: k === 'MRP' ? i.mrp || '' : k === 'MRP in Ritvaa HO file' ? i.hoMrp ?? '' : k === 'Sales price in Store file' ? i.storeMrp ?? '' : k.startsWith('Average cost') ? i.avgCost ?? '' : v })),
    { Field: 'Status (all stock)', Value: STATUS_LABEL[i.status] },
    { Field: 'Status Ritvaa HO', Value: ho ? STATUS_LABEL[ho.status] : '' },
    { Field: 'Status Store', Value: st ? STATUS_LABEL[st.status] : '' },
    { Field: 'Status Central Factory', Value: mf ? STATUS_LABEL[mf.status] : '' },
    { Field: 'Available Ritvaa HO', Value: i.loc.ho.available }, { Field: 'Available Store', Value: i.loc.store.available },
    { Field: 'Available Central Factory', Value: i.loc.central.available },
    { Field: 'Committed (online orders not shipped)', Value: i.orders.committed }, { Field: 'In transit (online orders)', Value: i.orders.transit },
    { Field: 'Total (available + committed + in transit)', Value: i.total }, { Field: 'Delivered (online)', Value: i.orders.delivered },
    { Field: 'Stock value at MRP (₹)', Value: round(i.value) },
    { Field: 'Sold 30 days', Value: i.sold30 }, { Field: 'Sold 90 days', Value: i.sold90 }, { Field: 'Sold overall', Value: i.soldAll },
    { Field: 'Online units (overall)', Value: i.online.all }, { Field: 'Store units (overall)', Value: i.store.all },
    { Field: 'Online revenue (₹)', Value: round(i.online.value) }, { Field: 'Store revenue (₹)', Value: round(i.store.value) },
    { Field: 'Per week', Value: round(i.speed * 7, 1) },
    { Field: 'Stock lasts (days)', Value: i.available <= 0 ? 'Out' : i.daysLeft === null ? 'Not selling' : Math.round(i.daysLeft) },
    { Field: 'Order for 60 days', Value: up60 },
    { Field: 'First sale', Value: i.firstSale ?? '' }, { Field: 'Last sale', Value: i.lastSale ?? '' },
    { Field: 'Website', Value: img?.url ?? '' },
  ] : null, { title: `SKU ${sku}`, ref: rootRef });

  if (!i) {
    return (
      <div className="glass-card rounded-2xl p-6 text-center text-sm text-ink-500 dark:text-white/60">
        {sku} isn't in the stock list yet — it appears once it is in a stock file or an order sheet.
      </div>
    );
  }

  const soldSplit = [
    { label: 'Online', value: i.online.all, color: '#3987e5' },
    { label: 'Store', value: i.store.all, color: '#d95926' },
  ].filter((x) => x.value > 0);
  const stockSplit = [
    { label: 'Ritvaa HO', value: i.loc.ho.available, color: '#8b5cf6' },
    { label: 'Store', value: i.loc.store.available, color: '#14b8a6' },
    { label: 'Central Factory', value: i.loc.central.available, color: '#f59e0b' },
  ].filter((x) => x.value > 0);

  return (
    <div ref={rootRef} className={`grid gap-4 sm:gap-6 ${compact ? 'lg:grid-cols-[minmax(0,340px)_1fr]' : 'xl:grid-cols-[minmax(0,380px)_1fr]'} animate-fade-in-up`}>
      {/* Picture */}
      <div className="glass-card h-fit overflow-hidden rounded-2xl">
        <div className="relative aspect-square bg-white">
          {img?.image && !broken ? (
            <button onClick={() => setZoom(true)} className="group block h-full w-full" title="Click to enlarge">
              <span className="absolute inset-0 overflow-hidden"><ZoomImg src={shopifyImage(img.image, 1200)} alt={i.name} onError={() => setBroken(true)} className="h-full w-full object-contain" /></span>
              <span className="absolute bottom-3 right-3 flex h-8 w-8 items-center justify-center rounded-full bg-black/50 text-white opacity-0 transition-opacity group-hover:opacity-100"><ZoomIn className="h-4 w-4" /></span>
            </button>
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-ink-300"><ImageOff className="h-10 w-10" /><span className="text-xs">No picture found on the website</span></div>
          )}
          <span className="absolute left-3 top-3"><Pill status={i.status} /></span>
          {onClose && <button onClick={onClose} className="absolute right-3 top-3 rounded-full bg-black/50 p-1.5 text-white hover:bg-black/70" aria-label="Close"><X className="h-4 w-4" /></button>}
        </div>
        <div className="space-y-2 p-4">
          <h3 className="font-display text-lg font-bold leading-snug text-ink-900 dark:text-white">{img?.title || i.name}</h3>
          {img?.title && img.title.toLowerCase() !== i.name.toLowerCase() && <p className="text-xs text-ink-500 dark:text-white/45">Order sheets: {i.name}</p>}
          <p className="font-mono text-xs text-ink-500 dark:text-white/50 select-all">{i.sku} <SaleTag sku={i.sku} className="ml-1 font-sans" /></p>
          <div className="flex flex-wrap gap-1.5">
            {ho && <Pill status={ho.status} prefix="Ritvaa HO" />}
            {st && <Pill status={st.status} prefix="Store" />}
          </div>
          <a href={img?.url || `./?product=${encodeURIComponent(i.sku)}`} target="_blank" rel="noopener noreferrer"
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-brand-500 to-accent-500 px-3 py-2 text-sm font-semibold text-white hover:opacity-90">
            <ExternalLink className="h-4 w-4" /> {img?.url ? 'View on website' : 'Search on website'}
          </a>
        </div>
      </div>

      <div className="min-w-0 space-y-4 sm:space-y-6">
        {/* Stock figures */}
        <div className="glass-card rounded-2xl p-5">
          <p className="mb-3 text-sm font-semibold text-ink-900 dark:text-white">Stock</p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Tile label="Available · Ritvaa HO" value={i.loc.ho.tracked ? formatNumber(i.loc.ho.available) : '—'} color={ho ? STATUS_COLOR[ho.status] : undefined} sub={locNote(i.loc.ho)} />
            <Tile label="Available · Store" value={i.loc.store.tracked ? formatNumber(i.loc.store.available) : '—'} color={st ? STATUS_COLOR[st.status] : undefined} sub={locNote(i.loc.store)} />
            <Tile label="Available · Central Factory" value={i.loc.central.tracked ? formatNumber(i.loc.central.available) : '—'} color={mf ? STATUS_COLOR[mf.status] : undefined} sub={i.loc.central.tracked ? locNote(i.loc.central).replace('file', 'Ritvaa HO file') : 'Never at Central Factory'} />
            <Tile label="Available · all places" value={formatNumber(i.available)} color={STATUS_COLOR[i.status]} sub="Ritvaa HO + Store + Central Factory" />
            <Tile label="Committed" value={formatNumber(i.orders.committed)} sub="Online orders pending / confirmed, not shipped (reports)" />
            <Tile label="In transit" value={formatNumber(i.orders.transit)} sub="Online orders on the way to the customer (reports)" />
            <Tile label="Total" value={formatNumber(i.total)} sub="Available + committed + in transit" />
            <Tile label="Delivered" value={formatNumber(i.orders.delivered)} sub="Online orders delivered (reports)" />
            <Tile label="Stock value" value={i.mrp ? formatCurrency(i.value, true) : '—'} sub={i.mrp ? 'Available × MRP' : 'MRP not known'} />
            <Tile label="Order for 60 days" value={up60 > 0 ? formatNumber(up60) : '—'} sub={up60 > 0 ? 'pieces to stock up (all places)' : 'enough stock'} />
          </div>
        </div>

        {/* Sales and outlook */}
        <div className="glass-card rounded-2xl p-5">
          <p className="mb-3 text-sm font-semibold text-ink-900 dark:text-white">Sales &amp; outlook {i.fast && <span className="ml-2 rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-bold text-amber-700 dark:text-amber-300">FAST SELLER (top 20 %, {data.fastMin}+ in 90 days)</span>}</p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Tile label="Sold 30 days" value={formatNumber(i.sold30)} sub={`online ${formatNumber(i.online.d30)} · store ${formatNumber(i.store.d30)}`} />
            <Tile label="Sold 90 days" value={formatNumber(i.sold90)} sub={`online ${formatNumber(i.online.d90)} · store ${formatNumber(i.store.d90)}`} />
            <Tile label="Sold overall" value={formatNumber(i.soldAll)} sub={`${formatNumber(i.online.orders + i.store.orders)} orders / bills`} />
            <Tile label="Per week" value={i.speed > 0 ? (i.speed * 7).toFixed(1) : '0'} sub={`online ${(i.online.speed * 7).toFixed(1)} · store ${(i.store.speed * 7).toFixed(1)}`} />
            <Tile label="Stock lasts" value={i.available <= 0 ? 'Out' : daysText(i.daysLeft)} color={STATUS_COLOR[i.status]} sub={`restock under ${RESTOCK_DAYS} d · low under ${LOW_DAYS} d`} />
            <Tile label="Revenue" value={formatCurrency(i.salesValue, true)} sub={`online ${formatCurrency(i.online.value, true)} · store ${formatCurrency(i.store.value, true)}`} />
          </div>
          <p className="mt-3 text-xs text-ink-500 dark:text-white/50">
            First sale {niceDay(i.firstSale)} · last sale {niceDay(i.lastSale)}
            {ho && ho.daysLeft !== null && ` · Ritvaa HO lasts ${ho.available <= 0 ? 'out' : daysText(ho.daysLeft)} at online speed`}
            {st && st.daysLeft !== null && ` · Store lasts ${st.available <= 0 ? 'out' : daysText(st.daysLeft)} at store speed`}
          </p>
        </div>

        {/* Details + splits */}
        <div className="grid gap-4 sm:gap-6 lg:grid-cols-2">
          <div className="glass-card rounded-2xl p-5">
            <p className="mb-3 text-sm font-semibold text-ink-900 dark:text-white">Details</p>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
              {rows.map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-ink-500 dark:text-white/50">{k}</dt>
                  <dd className="truncate font-medium text-ink-900 dark:text-white" title={v}>{v}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="space-y-4 sm:space-y-6">
            <ChartCard title="Where the stock is" subtitle="Available pieces by place" icon={<Store className="h-4 w-4 text-teal-500" />}>
              {stockSplit.length ? <DonutChart key={`ss-${sku}`} data={stockSplit} centerLabel="Pieces" centerValue={i.available} size={150} thickness={22} animateKey={sku} />
                : <p className="py-6 text-center text-sm text-ink-500 dark:text-white/50">No stock in either place.</p>}
            </ChartCard>
            <ChartCard title="Where it sold" subtitle="Units sold overall · online orders vs store bills (returns taken off)" icon={<Store className="h-4 w-4 text-amber-500" />}>
              {soldSplit.length ? <DonutChart key={`sd-${sku}`} data={soldSplit} centerLabel="Units" centerValue={soldSplit.reduce((s, x) => s + x.value, 0)} size={150} thickness={22} animateKey={sku} />
                : <p className="py-6 text-center text-sm text-ink-500 dark:text-white/50">Not sold yet.</p>}
            </ChartCard>
          </div>
        </div>

        <ChartCard title="Available pieces by stock file date" subtitle="Ritvaa HO and Store, one point per file loaded · Central Factory below" icon={<History className="h-4 w-4 text-brand-500" />}>
          {history.length === 0 ? <p className="text-sm text-ink-500 dark:text-white/50">No history yet — it builds up as new stock files are loaded.</p>
            : history.length === 1 ? (
              <p className="text-sm text-ink-600 dark:text-white/70">{niceDay(history[0].day)}: Ritvaa HO <b className="text-ink-900 dark:text-white">{history[0].ho ?? '—'}</b> · Store <b className="text-ink-900 dark:text-white">{history[0].store ?? '—'}</b> · Central Factory <b className="text-ink-900 dark:text-white">{history[0].central ?? '—'}</b> — the line builds up as more stock files are loaded.</p>
            ) : (
              <LineCompareChart key={`h-${sku}`} labels={history.slice(-60).map((h) => `${h.day.slice(8)}/${h.day.slice(5, 7)}`)}
                values={history.slice(-60).map((h) => h.ho ?? 0)} compare={history.slice(-60).map((h) => h.store ?? 0)}
                valueLabel="Ritvaa HO" compareLabel="Store" color="#8b5cf6" compareColor="#14b8a6" height={220} decimals={0} />
            )}
          {history.some((h) => h.central != null) && (
            <p className="mt-2 text-xs text-ink-600 dark:text-white/65">Central Factory: {history.filter((h) => h.central != null).slice(-8).map((h) => (
              <span key={h.day} className="mr-2 whitespace-nowrap">{niceDay(h.day)} <b className="text-ink-900 dark:text-white">{h.central}</b></span>
            ))}</p>
          )}
        </ChartCard>
      </div>

      {zoom && img?.image && createPortal(
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/85 p-4 animate-fade-in" onClick={() => setZoom(false)}>
          <img src={shopifyImage(img.image, 1600)} alt={i.name} className="max-h-[92vh] max-w-[92vw] rounded-2xl bg-white object-contain shadow-2xl" />
          <button className="absolute right-5 top-5 rounded-full bg-white/15 p-2 text-white hover:bg-white/25" aria-label="Close"><X className="h-5 w-5" /></button>
        </div>,
        document.body,
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Pop-up: opened from any product (picture) page, or from the store dashboard
// ---------------------------------------------------------------------------

let opener: ((sku: string, list?: string[]) => void) | null = null;

/** Open the SKU pop-up (list = the products to step through with ← →). */
export function openSkuDetail(sku: string, list?: string[]): boolean {
  if (!opener) return false;
  opener(sku, list);
  return true;
}

/** Mounted once (App): shows the pop-up when openSkuDetail() is called. */
export function SkuDetailHost() {
  const [st, setSt] = useState<{ sku: string; list: string[] } | null>(null);
  const { data, error } = useStock();
  useEffect(() => {
    opener = (sku, list) => setSt({ sku, list: list && list.length ? list : [sku] });
    return () => { opener = null; };
  }, []);
  const idx = st ? Math.max(0, st.list.indexOf(st.sku)) : 0;
  const step = (d: number) => st && st.list.length > 1 && setSt({ ...st, sku: st.list[(idx + d + st.list.length) % st.list.length] });
  useEffect(() => {
    if (!st) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSt(null);
      if (e.key === 'ArrowLeft') step(-1);
      if (e.key === 'ArrowRight') step(1);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  if (!st) return null;
  return createPortal(
    <div className="fixed inset-0 z-[70] flex justify-center overflow-y-auto bg-black/60 p-3 backdrop-blur-sm animate-fade-in sm:p-6" onClick={() => setSt(null)}>
      <div className="relative my-auto w-full max-w-6xl rounded-3xl bg-white/95 p-4 shadow-2xl dark:bg-slate-900/95 sm:p-6" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between gap-3">
          <p className="text-sm font-semibold text-ink-700 dark:text-white/80">
            Product details{st.list.length > 1 && <span className="ml-2 font-normal text-ink-500 dark:text-white/50">{idx + 1} of {st.list.length} · ← → to step</span>}
          </p>
          <div className="flex items-center gap-2">
            {st.list.length > 1 && <>
              <button onClick={() => step(-1)} className="rounded-full border border-ink-200 p-2 text-ink-600 hover:border-brand-400 hover:text-brand-600 dark:border-white/15 dark:text-white/70" aria-label="Previous product"><ChevronLeft className="h-4 w-4" /></button>
              <button onClick={() => step(1)} className="rounded-full border border-ink-200 p-2 text-ink-600 hover:border-brand-400 hover:text-brand-600 dark:border-white/15 dark:text-white/70" aria-label="Next product"><ChevronRight className="h-4 w-4" /></button>
            </>}
            <button onClick={() => setSt(null)} className="rounded-full bg-ink-100 p-2 text-ink-700 hover:bg-ink-200 dark:bg-white/10 dark:text-white dark:hover:bg-white/20" aria-label="Close"><X className="h-4 w-4" /></button>
          </div>
        </div>
        {data ? <SkuDetail key={st.sku} data={data} sku={st.sku} compact />
          : error ? <p className="py-16 text-center text-sm text-rose-500">Couldn't load the stock data: {error}</p>
            : <div className="flex items-center justify-center gap-2 py-20 text-ink-500 dark:text-white/60"><Loader2 className="h-6 w-6 animate-spin text-brand-500" /> Loading stock…</div>}
      </div>
    </div>,
    document.body,
  );
}

