import { useEffect, useMemo, useRef, useState } from 'react';
import { isOnlineOnly } from '@/lib/access';
import { Search as SearchIcon, X, ImageOff, Store, Globe, Package, Loader2 } from 'lucide-react';
import { getSkuImage, shopifyImage } from '@/lib/analytics';
import { universalSearch, firstImage, type SearchHit } from '@/lib/universalSearch';
import { openSkuDetail } from '@/components/StockDetail';
import { RecordPage, type RecordRef } from '@/components/RecordPage';
import { STATUS, inr, niceDate } from '@/components/OrderDrawer';
import { formatNumber } from '@/lib/format';

// ---------------------------------------------------------------------------
//  Universal search: online orders + store bills as tiles; a tile opens the
//  full page (status on top, products with photos, order, customer).
//  Replaces the old Delivery and SKU Search pages.
// ---------------------------------------------------------------------------

type Side = 'all' | 'online' | 'store';

function Thumb({ skus }: { skus: string[] }) {
  const [broken, setBroken] = useState(false);
  const img = firstImage(skus);
  return (
    <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-ink-50 dark:bg-white/5">
      {img && !broken
        ? <img src={shopifyImage(img, 300)} alt="" loading="lazy" onError={() => setBroken(true)} className="h-full w-full object-cover" />
        : <div className="flex h-full w-full items-center justify-center"><ImageOff className="h-6 w-6 text-ink-300 dark:text-white/30" /></div>}
      {skus.length > 1 && <span className="absolute bottom-1 right-1 rounded-md bg-black/60 px-1.5 py-0.5 text-[10px] font-bold text-white">+{skus.length - 1}</span>}
    </div>
  );
}

function Tile({ h, onOpen, i }: { h: SearchHit; onOpen: () => void; i: number }) {
  const online = h.kind === 'online';
  const st = online
    ? STATUS[h.status] ?? STATUS.pending
    : { label: h.status, cls: h.status === 'Return' ? STATUS.cancelled.cls : h.status === 'Sale' ? STATUS.delivered.cls : STATUS.rto.cls };
  return (
    <button onClick={onOpen}
      className="glass-card group flex gap-3 rounded-2xl p-3 text-left transition-all hover:-translate-y-0.5 hover:shadow-lg animate-fade-in-up"
      style={{ animationDelay: `${Math.min(i * 25, 400)}ms` }}>
      <Thumb skus={h.skus} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${online ? 'bg-violet-500/15 text-violet-600 dark:text-violet-300' : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'}`}>
            {online ? <Globe className="h-3 w-3" /> : <Store className="h-3 w-3" />}{online ? 'Ritvaa HO' : 'Store'}
          </span>
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${st.cls}`}>{st.label}</span>
        </div>
        <p className="mt-1.5 truncate font-mono text-sm font-bold text-ink-900 dark:text-white">{online ? '#' : ''}{h.id}</p>
        <p className="truncate text-xs text-ink-600 dark:text-white/70">{h.customer || '—'} · {h.channel}</p>
        <div className="mt-1.5 flex items-end justify-between gap-2">
          <span className="text-[11px] text-ink-500 dark:text-white/50">{niceDate(h.date)}{h.time ? ` · ${h.time}` : ''} · {h.units} pc</span>
          <span className="text-sm font-bold tabular-nums text-ink-900 dark:text-white">{inr(h.value)}</span>
        </div>
        <p className="mt-1 text-[10px] text-ink-400 dark:text-white/40">Matched on {h.matchedOn}</p>
      </div>
    </button>
  );
}

export function SearchPage({ storeReady, storeLoading, target, onTargetChange }: {
  storeReady: boolean;
  storeLoading: boolean;
  /** Order / bill shown full page (kept in the app, so other pages can open one here). */
  target: RecordRef | null;
  onTargetChange: (r: RecordRef | null) => void;
}) {
  const [query, setQuery] = useState('');
  const [q, setQ] = useState('');
  const [side, setSide] = useState<Side>('all');
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollY = useRef(0);
  useEffect(() => { const t = setTimeout(() => setQ(query), 180); return () => clearTimeout(t); }, [query]);
  useEffect(() => { if (!target) inputRef.current?.focus(); }, [target]);

  const res = useMemo(() => universalSearch(q, 300), [q, storeReady]); // eslint-disable-line react-hooks/exhaustive-deps
  const nOnline = res.hits.filter((h) => h.kind === 'online').length;
  const nStore = res.hits.length - nOnline;
  const shown = side === 'all' ? res.hits : res.hits.filter((h) => h.kind === side);

  const main = () => document.querySelector('main');
  const open = (r: RecordRef) => { scrollY.current = main()?.scrollTop ?? 0; onTargetChange(r); main()?.scrollTo({ top: 0 }); };
  const back = () => { onTargetChange(null); setTimeout(() => main()?.scrollTo({ top: scrollY.current }), 30); };

  if (target) return <RecordPage rec={target} onBack={back} onOpen={open} backLabel={q ? 'Back to results' : 'Back to search'} />;

  return (
    <div className="space-y-4 px-3 py-4 sm:space-y-5 sm:px-6 sm:py-6">
      <div className="glass-card rounded-2xl p-4 sm:p-6 animate-fade-in-up">
        <h2 className="font-display text-xl font-bold text-ink-900 dark:text-white sm:text-2xl">Search everything</h2>
        <p className="mt-1 text-xs text-ink-500 dark:text-white/50">{isOnlineOnly() ? 'Order ID · AWB · phone · customer name · email · pincode · SKU · product name' : 'Order ID · AWB · phone · customer name · email · pincode · SKU · product name · store bill · salesperson (phone and email work for store bills too)'}</p>
        <div className="relative mt-4">
          <SearchIcon className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-400 dark:text-white/40" />
          <input ref={inputRef} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Type at least 2 letters…" aria-label="Search orders, bills and products"
            className="w-full rounded-2xl border border-ink-200 bg-white/80 py-3.5 pl-12 pr-11 text-base text-ink-900 placeholder-ink-400 focus:outline-none focus:ring-2 focus:ring-brand-400/60 dark:border-white/10 dark:bg-white/5 dark:text-white dark:placeholder-white/40" />
          {query && (
            <button onClick={() => { setQuery(''); inputRef.current?.focus(); }} className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-1 text-ink-400 hover:text-ink-700 dark:text-white/40 dark:hover:text-white" aria-label="Clear">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        {storeLoading && <p className="mt-2 flex items-center gap-1.5 text-[11px] text-ink-500 dark:text-white/50"><Loader2 className="h-3 w-3 animate-spin" /> Loading store bills…</p>}
        {q.trim().length >= 2 && (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {([['all', `All ${formatNumber(res.hits.length)}`], ['online', `Ritvaa HO ${formatNumber(nOnline)}`], ['store', `Store ${formatNumber(nStore)}`]] as [Side, string][]).map(([k, label]) => (
              <button key={k} onClick={() => setSide(k)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${side === k ? 'bg-gradient-to-r from-brand-500 to-accent-500 text-white shadow-glow' : 'border border-ink-200 text-ink-600 hover:border-brand-400 dark:border-white/10 dark:text-white/70'}`}>
                {label}
              </button>
            ))}
            {res.total > res.hits.length && <span className="text-[11px] text-ink-500 dark:text-white/50">Showing the best {res.hits.length} of {formatNumber(res.total)} — type more to narrow it down</span>}
          </div>
        )}
      </div>

      {res.skus.length > 0 && (
        <div className="space-y-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-ink-900 dark:text-white"><Package className="h-4 w-4 text-brand-500" /> Products</h3>
          <div className="flex gap-3 overflow-x-auto pb-2 scrollbar-thin">
            {res.skus.map((sku) => {
              const img = getSkuImage(sku);
              return (
                <button key={sku} onClick={() => openSkuDetail(sku)} title="Stock and sales of this product"
                  className="glass-card w-36 shrink-0 rounded-2xl p-2 text-left transition-all hover:-translate-y-0.5 hover:shadow-lg">
                  <div className="flex h-28 items-center justify-center overflow-hidden rounded-xl bg-ink-50 dark:bg-white/5">
                    {img?.image ? <img src={shopifyImage(img.image, 300)} alt="" loading="lazy" className="h-full w-full object-cover" /> : <ImageOff className="h-6 w-6 text-ink-300 dark:text-white/30" />}
                  </div>
                  <p className="mt-1.5 truncate font-mono text-[11px] font-bold text-ink-900 dark:text-white">{sku}</p>
                  <p className="truncate text-[10px] text-ink-500 dark:text-white/50">{img?.title || 'Stock & sales'}</p>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {q.trim().length >= 2 && shown.length === 0 && (
        <p className="glass-card rounded-2xl p-10 text-center text-sm text-ink-500 dark:text-white/50">Nothing matches “{q.trim()}”.</p>
      )}
      {shown.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {shown.map((h, i) => <Tile key={`${h.kind}-${h.id}`} h={h} i={i} onOpen={() => open({ kind: h.kind, id: h.id })} />)}
        </div>
      )}
    </div>
  );
}
