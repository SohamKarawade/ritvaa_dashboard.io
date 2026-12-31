import { useDeferredValue, useMemo, useState } from 'react';
import { FileDown, Layers, Loader2, PackageSearch, Search, X } from 'lucide-react';
import { downloadSkuPdf } from '@/lib/skuPdf';
import { formatNumber } from '@/lib/format';
import { getSkuImage, shopifyImage } from '@/lib/analytics';
import type { StockItem } from '@/lib/stock';
import { StockHeader, useStockPage } from '@/components/StockBits';
import { openSkuDetail, SkuDetail } from '@/components/StockDetail';
import { SaleTag } from '@/components/SaleTag';
import { ZoomImg } from '@/components/ZoomImg';

/**
 * Stock → SKU Search: every product as a card (picture, name, SKU), grouped by
 * collection and, inside each collection, by category. Typing filters the
 * cards straight away — part of a SKU ("RVD"), a product name or a vendor.
 * Click a card for all its stock figures. Each card (and the search result as a whole)
 * downloads as a PDF: photo, name, vendor, price, sold and available stock.
 */

/** Runs a PDF download, showing its progress; one at a time. */
function usePdf() {
  const [busy, setBusy] = useState<string | null>(null);
  const [step, setStep] = useState('');
  const [err, setErr] = useState('');
  const run = (key: string, skus: string[]) => {
    if (busy) return;
    setBusy(key); setStep(''); setErr('');
    downloadSkuPdf(skus, setStep).catch((e) => setErr(e instanceof Error ? e.message : String(e))).finally(() => setBusy(null));
  };
  return { busy, step, err, run };
}

interface Group { collection: string; count: number; categories: { category: string; items: StockItem[] }[] }

const isUnmapped = (v: string) => !v || v === 'Unmapped' || v === 'Not specified';

/** Every word typed must appear in the SKU, name, vendor, category or collection. */
function matcher(q: string) {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return null;
  return (i: StockItem) => {
    const hay = `${i.sku} ${i.name} ${i.vendor} ${i.skuDesc ?? ''} ${i.storeName ?? ''} ${i.category} ${i.collection}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  };
}

function groupItems(items: StockItem[]): Group[] {
  const byCol = new Map<string, Map<string, StockItem[]>>();
  for (const i of items) {
    const col = byCol.get(i.collection) ?? new Map<string, StockItem[]>();
    const list = col.get(i.category) ?? [];
    list.push(i);
    col.set(i.category, list);
    byCol.set(i.collection, col);
  }
  const bigFirst = <T,>(a: [string, T], b: [string, T], size: (x: T) => number) =>
    Number(isUnmapped(a[0])) - Number(isUnmapped(b[0])) || size(b[1]) - size(a[1]) || a[0].localeCompare(b[0]);
  return [...byCol.entries()]
    .map(([collection, cats]) => {
      const categories = [...cats.entries()]
        .sort((a, b) => bigFirst(a, b, (x) => x.length))
        .map(([category, list]) => ({ category, items: list.sort((a, b) => a.sku.localeCompare(b.sku)) }));
      return { collection, count: categories.reduce((s, c) => s + c.items.length, 0), categories };
    })
    .sort((a, b) => Number(isUnmapped(a.collection)) - Number(isUnmapped(b.collection)) || b.count - a.count || a.collection.localeCompare(b.collection));
}

const sectionId = (c: string) => `sku-col-${c.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`;

export function StockSearch({ sku, onPick }: { sku: string | null; onPick: (sku: string | null) => void }) {
  const { data, state, reload } = useStockPage();
  const [q, setQ] = useState('');
  const pdfJob = usePdf();
  const dq = useDeferredValue(q);
  const item = sku && data ? data.bySku.get(sku) ?? null : null;

  const shown = useMemo(() => {
    if (!data) return [];
    const m = matcher(dq);
    return m ? data.items.filter(m) : data.items;
  }, [data, dq]);
  const groups = useMemo(() => groupItems(shown), [shown]);
  // Card order on the page — the SKU pop-up steps through it with ← →
  const order = useMemo(() => groups.flatMap((g) => g.categories.flatMap((c) => c.items.map((i) => i.sku))), [groups]);

  if (state || !data) return <>{state}</>;

  const open = (s: string) => { if (!openSkuDetail(s, order)) onPick(s); };
  const withPhoto = shown.filter((i) => getSkuImage(i.sku)?.image).length;

  return (
    <div className="space-y-4 px-3 py-4 sm:space-y-6 sm:px-6 sm:py-6">
      <StockHeader title="SKU Search" icon={PackageSearch} note="Every product with its picture · type part of a SKU, a product name or a vendor to filter instantly" data={data} onReload={reload} />

      {/* Search (stays on top while scrolling) */}
      <div className="glass-card sticky top-2 z-30 rounded-2xl p-3 sm:p-4">
        <div className="relative">
          <Search className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-400" />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && order[0]) open(order[0]); if (e.key === 'Escape') setQ(''); }}
            placeholder="Type a SKU (e.g. RVD), product name or vendor…"
            className="w-full rounded-2xl border border-ink-200 bg-white/80 py-3.5 pl-12 pr-10 text-base text-ink-900 placeholder-ink-400 focus:outline-none focus:ring-2 focus:ring-brand-400/60 dark:border-white/10 dark:bg-white/[0.05] dark:text-white dark:placeholder-white/40" />
          {q && <button onClick={() => setQ('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-400 hover:text-ink-700 dark:hover:text-white" aria-label="Clear"><X className="h-5 w-5" /></button>}
        </div>
        {q.trim() && shown.length > 0 && (
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <button onClick={() => pdfJob.run('all', order.slice(0, 100))} disabled={!!pdfJob.busy}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-brand-500 to-accent-500 px-3.5 py-2 text-xs font-semibold text-white shadow-glow disabled:opacity-60">
              {pdfJob.busy === 'all' ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}
              {pdfJob.busy === 'all' ? pdfJob.step || 'Making PDF…' : shown.length === 1 ? 'Download PDF' : `Download PDF · ${Math.min(shown.length, 100)} products`}
            </button>
            {shown.length > 100 && <span className="text-[11px] text-ink-500 dark:text-white/50">first 100 of the results — type more to narrow it down</span>}
          </div>
        )}
        {pdfJob.busy && pdfJob.busy !== 'all' && <p className="mt-2 flex items-center gap-1.5 text-xs text-ink-500 dark:text-white/50"><Loader2 className="h-3.5 w-3.5 animate-spin" /> {pdfJob.busy}: {pdfJob.step || 'Making PDF…'}</p>}
        {pdfJob.err && <p className="mt-2 text-xs text-rose-600 dark:text-rose-300">PDF not made: {pdfJob.err}</p>}
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-xs">
          <span className="mr-1 text-ink-500 dark:text-white/50">
            <b className="text-ink-900 dark:text-white">{formatNumber(shown.length)}</b> {q.trim() ? `of ${formatNumber(data.items.length)} ` : ''}products · {formatNumber(withPhoto)} with a picture
          </span>
          {groups.map((g) => (
            <button key={g.collection} onClick={() => document.getElementById(sectionId(g.collection))?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
              className="rounded-full border border-ink-200 px-2.5 py-1 font-medium text-ink-600 transition-colors hover:border-brand-400/60 hover:text-brand-600 dark:border-white/10 dark:text-white/70 dark:hover:text-white">
              {g.collection} · {formatNumber(g.count)}
            </button>
          ))}
        </div>
      </div>

      {item && <SkuDetail key={item.sku} data={data} sku={item.sku} onClose={() => onPick(null)} />}

      {shown.length === 0 && (
        <p className="glass-card rounded-2xl p-8 text-center text-sm text-ink-500 dark:text-white/50">No SKU, product name or vendor matches “{q}”.</p>
      )}

      {groups.map((g, gi) => (
        <section key={g.collection} id={sectionId(g.collection)} className="glass-card scroll-mt-40 rounded-2xl p-4 sm:p-5 animate-fade-in-up" style={{ animationDelay: `${Math.min(gi, 6) * 0.04}s` }}>
          <h2 className="flex items-center gap-2 text-base font-bold text-ink-900 dark:text-white">
            <Layers className="h-4 w-4 text-brand-500" /> {g.collection}
            <span className="text-xs font-medium text-ink-500 dark:text-white/50">{formatNumber(g.count)} products</span>
          </h2>
          {g.categories.map((c) => (
            <div key={c.category} className="mt-4 [contain-intrinsic-size:auto_600px] [content-visibility:auto]">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink-500 dark:text-white/50">
                {c.category} <span className="font-medium normal-case tracking-normal">· {formatNumber(c.items.length)}</span>
              </p>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-7">
                {c.items.map((i) => <ProductCard key={i.sku} item={i} onOpen={() => open(i.sku)} busy={pdfJob.busy === i.sku} onPdf={() => pdfJob.run(i.sku, [i.sku])} />)}
              </div>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}

function ProductCard({ item, onOpen, onPdf, busy }: { item: StockItem; onOpen: () => void; onPdf: () => void; busy: boolean }) {
  const [broken, setBroken] = useState(false);
  const img = getSkuImage(item.sku)?.image;
  const letters = (item.name.replace(/^ritvaa\s+/i, '').match(/[A-Za-z0-9]+/g) ?? ['?']).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
  return (
    <div role="button" tabIndex={0} onClick={onOpen} onKeyDown={(e) => { if (e.key === 'Enter') onOpen(); }} title={`${item.name} · ${item.sku} — click for stock details`}
      className="group relative flex cursor-pointer flex-col overflow-hidden rounded-xl border border-ink-200/70 bg-white/60 text-left transition-all duration-300 hover:-translate-y-1 hover:border-brand-400/60 hover:shadow-glow dark:border-white/10 dark:bg-white/[0.03]">
      <span className="relative flex aspect-square w-full items-center justify-center bg-gradient-to-br from-brand-500/15 to-accent-500/15 text-2xl font-bold text-brand-600 dark:text-brand-200">
        {letters}
        {img && !broken && (
          <span className="absolute inset-0 overflow-hidden">
            <ZoomImg src={shopifyImage(img, 700)} alt={item.name} loading="lazy" decoding="async" onError={() => setBroken(true)}
              className="h-full w-full bg-white object-contain" />
          </span>
        )}
      </span>
      <span className="block p-2.5">
        <span className="line-clamp-2 text-sm font-semibold leading-snug text-ink-900 dark:text-white">{item.name}</span>
        <span className="mt-1 block font-mono text-[11px] text-ink-500 dark:text-white/50">{item.sku}</span>
        <SaleTag sku={item.sku} className="mt-1 font-sans" showOff={false} />
        {!isUnmapped(item.vendor) && <span className="mt-0.5 block truncate text-[11px] text-ink-400 dark:text-white/40">{item.vendor}</span>}
        {!item.loc.ho.tracked && !item.loc.store.tracked && !item.loc.central.tracked && (
          <span className="mt-1.5 inline-block rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">Not in any stock file</span>
        )}
        <button onClick={(e) => { e.stopPropagation(); onPdf(); }} disabled={busy} title="Download this product as a PDF"
          className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-brand-400/40 py-1.5 text-[11px] font-semibold text-brand-600 transition-colors hover:bg-brand-500/10 disabled:opacity-60 dark:text-brand-300">
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileDown className="h-3.5 w-3.5" />} {busy ? 'Making PDF…' : 'PDF'}
        </button>
      </span>
    </div>
  );
}
