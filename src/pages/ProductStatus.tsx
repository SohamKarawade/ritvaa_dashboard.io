import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle, CheckCircle2, ChevronDown, Clock3, Crown, ExternalLink, Gem, Loader2, PackageOpen, RotateCcw, Search, SlidersHorizontal, X, XCircle,
} from 'lucide-react';

import { ExportButton } from '@/components/ExportButton';
import { ZoomImg } from '@/components/ZoomImg';
import { isOnlineOnly } from '@/lib/access';
import { thumb } from '@/lib/competitor';
import { exportDataSheets, useExportOverride, type Row } from '@/lib/excelExport';
import { formatCurrency, formatNumber } from '@/lib/format';
import { vendorOf } from '@/lib/picksReport';
import { LOCATION_NAME, loadStock, priceAt } from '@/lib/stock';
import { getSkuImage } from '@/lib/analytics';

// ---------------------------------------------------------------------------
//  Product Status — every the website product by the Status column of the Excel in
//  the "Product Status" folder (files\load_product_status.py). A product without a
//  status is under Pending and says "Not marked yet".
//  Sold  = pieces sold in the dashboard's data, online (cancelled / RTO left out) +
//          store (returns taken off), all sizes. Stock = Ritvaa HO + Central, all sizes.
//  Hero Product = the products of the hero Excel in the same folder. They are shown only
//          there, whatever their status in the all-products Excel is.
// ---------------------------------------------------------------------------
type Status = 'Hero Product' | 'Selected' | 'Removed' | 'Pending';
interface Pieces { ho: number; central: number; store: number }
interface Product {
  key: string; status: Status; raw: string | null; name: string; skus: string[]; category: string; collection: string | null; brand: string | null;
  price: number | null; price_max: number | null; mrp: number | null; stock_status: string | null; sizes: string | null; sizes_in_stock: string | null;
  material: string | null; stone: string | null; weight: string | null; photos: number | null; listed_on: string | null; image: string | null; url: string | null; hero: boolean; own_photo: string | null;
  vendor: string; marked: boolean; sold: number | null; stock: number | null; pieces: Pieces | null; text: string;
}
interface FileInfo { file: string; read_on: string | null; loaded_at: string; notes: { no_column?: string[]; blank?: number; unknown?: Record<string, number>; conflict?: number; hero?: { file: string; products: number } } }

const SECTIONS: { key: Status; icon: typeof Clock3; grad: string; dot: string; badge: string; about: string }[] = [
  { key: 'Hero Product', icon: Crown, grad: 'linear-gradient(90deg,#6d28d9,#8b5cf6)', dot: '#8b5cf6', badge: 'bg-violet-600', about: 'the hero products' },
  { key: 'Selected', icon: CheckCircle2, grad: 'linear-gradient(90deg,#059669,#10b981)', dot: '#10b981', badge: 'bg-emerald-500', about: 'stay on the website' },
  { key: 'Removed', icon: XCircle, grad: 'linear-gradient(90deg,#e11d48,#f43f5e)', dot: '#f43f5e', badge: 'bg-rose-500', about: 'taken off the website' },
  { key: 'Pending', icon: Clock3, grad: 'linear-gradient(90deg,#d97706,#f59e0b)', dot: '#f59e0b', badge: 'bg-amber-500', about: 'still to be decided' },
];
const PRICES: [string, number, number][] = [
  ['Under ₹3,000', 0, 3000], ['₹3,000 – 5,000', 3000, 5000], ['₹5,000 – 7,500', 5000, 7500], ['₹7,500 – 10,000', 7500, 10000],
  ['₹10,000 – 15,000', 10000, 15000], ['₹15,000 – 25,000', 15000, 25000], ['₹25,000 and more', 25000, Infinity],
];
const NO_PRICE = 'No price';
const OFF_SITE = 'Not on website';
const priceBand = (v: number | null) => v === null ? NO_PRICE : PRICES.find(([, a, b]) => v >= a && v < b)?.[0] ?? PRICES[0][0];

interface Filter { category: string; collection: string; brand: string; vendor: string; price: string; web: string; sold: string; mark: string; q: string }
const NONE: Filter = { category: '', collection: '', brand: '', vendor: '', price: '', web: '', sold: '', mark: '', q: '' };
const TEST: { [K in keyof Filter]: (p: Product, v: string) => boolean } = {
  category: (p, v) => p.category === v, collection: (p, v) => (p.collection ?? 'Not given') === v, brand: (p, v) => p.brand === v, vendor: (p, v) => p.vendor === v,
  price: (p, v) => priceBand(p.price) === v, web: (p, v) => p.stock_status === v, sold: (p, v) => (v === 'Sold' ? (p.sold ?? 0) > 0 : p.sold !== null && p.sold <= 0),
  mark: (p, v) => (v === 'Not marked yet') !== p.marked,
  q: (p, v) => v.toLowerCase().split(/\s+/).filter(Boolean).every((w) => p.text.includes(w)),
};
const matches = (p: Product, f: Filter, skip?: keyof Filter) => (Object.keys(f) as (keyof Filter)[]).every((k) => k === skip || !f[k] || TEST[k](p, f[k]));

const SORTS: [string, string][] = [['new', 'Newest first'], ['sold', 'Most sold'], ['low', 'Price: low to high'], ['high', 'Price: high to low'], ['name', 'Name A to Z']];
const PAGE = 48;
const day = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

async function load(): Promise<{ products: Product[]; file: FileInfo | null }> {
  const res = await fetch('/api/product-status', { credentials: 'same-origin', cache: 'no-store' });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.detail || `Server error ${res.status}`);
  const d = await res.json();
  const products = (d.products as Product[]).map((p) => {
    const vendor = p.skus.length ? vendorOf(p.skus[0]) : 'No SKU';
    return {
      ...p, status: p.hero ? 'Hero Product' as Status : p.status, price: p.price === null || Number(p.price) <= 0 ? null : Number(p.price), price_max: p.price_max === null ? null : Number(p.price_max), mrp: p.mrp === null ? null : Number(p.mrp), vendor,
      marked: p.hero || /^(select(ed)?|removed?|pending)$/i.test((p.raw ?? '').replace(/[^a-z]/gi, '')), sold: null, stock: null, pieces: null,
      text: `${p.name} ${p.skus.join(' ')} ${p.category} ${p.collection ?? ''} ${p.stone ?? ''}`.toLowerCase(),
    };
  });
  return { products, file: d.file };
}

interface Numbers { sold: Map<string, number> | null; stock: Map<string, Pieces> | null; price: Map<string, number> | null; dates: string }
/** Pieces sold and stock per SKU. Extra information: the page works without it. */
async function loadNumbers(): Promise<Numbers> {
  const [sold, stock] = await Promise.all([
    fetch('/api/reports/monthly-sold', { credentials: 'same-origin', cache: 'no-store' }).then(async (r) => {
      if (!r.ok) return null;
      const d = await r.json(), m = new Map<string, number>();
      for (const side of [d.online, d.store] as Record<string, Record<string, number>>[]) {
        for (const [sku, per] of Object.entries(side ?? {})) m.set(sku.toUpperCase(), (m.get(sku.toUpperCase()) ?? 0) + Object.values(per).reduce((a, b) => a + (b || 0), 0));
      }
      return m;
    }).catch(() => null),
    loadStock().catch(() => null),
  ]);
  const items = stock && [...stock.views.all.bySku];
  const of = (l: { available: number }) => Math.max(0, l.available ?? 0);
  return {
    sold,
    // only SKUs that are (or were) in a stock file; the others have no known stock
    stock: items && new Map(items.filter(([, k]) => k.loc.ho.tracked || k.loc.central.tracked || k.loc.store.tracked)
      .map(([sku, k]) => [sku.toUpperCase(), { ho: of(k.loc.ho), central: of(k.loc.central), store: of(k.loc.store) }])),
    price: items && new Map(items.map(([sku, k]) => [sku.toUpperCase(), priceAt(k, 'ho')])),   // for products without a price in the Excel
    dates: (['ho', 'central', 'store'] as const).map((l) => { const x = stock?.locations.find((m) => m.location === LOCATION_NAME[l]); return x?.stock_date ? `${PLACE[l]} ${day(x.stock_date)}` : ''; }).filter(Boolean).join(', '),
  };
}
const PLACE = { ho: 'Ritvaa HO', central: 'Central', store: 'Store' };

function withNumbers(p: Product, nums: Numbers): Product {
  const inFile = p.skus.map((sku) => nums.stock?.get(sku)).filter((x): x is Pieces => !!x);
  const pieces = inFile.length ? inFile.reduce((a, x) => ({ ho: a.ho + x.ho, central: a.central + x.central, store: a.store + x.store })) : null;
  return {
    ...p, price: p.price ?? (p.skus.map((s) => nums.price?.get(s) ?? 0).find((v) => v > 0) ?? null),
    sold: nums.sold && p.skus.length ? p.skus.reduce((a, s) => a + (nums.sold!.get(s) ?? 0), 0) : null, pieces, stock: pieces && pieces.ho + pieces.central,
  };
}

export function ProductStatus() {
  const [data, setData] = useState<{ products: Product[]; file: FileInfo | null } | null>(null);
  const [nums, setNums] = useState<Numbers | null>(null);
  const [error, setError] = useState('');
  const at = useRef(0);
  const refresh = useCallback(() => {
    at.current = Date.now(); setError('');
    load().then(setData).catch((e) => setError(String(e?.message ?? e)));
  }, []);
  useEffect(() => {
    refresh(); loadNumbers().then(setNums);
    // a new Excel was loaded meanwhile: seen when coming back to the window
    const back = () => { if (document.visibilityState === 'visible' && Date.now() - at.current > 60_000) refresh(); };
    document.addEventListener('visibilitychange', back); window.addEventListener('focus', back);
    return () => { document.removeEventListener('visibilitychange', back); window.removeEventListener('focus', back); };
  }, [refresh]);

  const products = useMemo(() => {
    if (!data) return [];
    if (!nums) return data.products;
    return data.products.map((p) => withNumbers(p, nums));
  }, [data, nums]);

  if (!data) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
        {error ? (
          <>
            <AlertCircle className="h-10 w-10 text-rose-500" />
            <p className="font-semibold text-ink-900 dark:text-white">Couldn't load the products</p>
            <p className="max-w-md text-sm text-ink-500 dark:text-white/60">{error}</p>
            <button onClick={refresh} className="mt-1 rounded-lg bg-brand-500/20 px-4 py-2 text-sm font-medium text-brand-600 hover:bg-brand-500/30 dark:text-brand-200">Try again</button>
          </>
        ) : (
          <><Loader2 className="h-10 w-10 animate-spin text-brand-500" /><p className="text-ink-600 dark:text-white/70">Loading the website products…</p></>
        )}
      </div>
    );
  }
  if (!products.length) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
        <PackageOpen className="h-10 w-10 text-brand-500" />
        <p className="font-semibold text-ink-900 dark:text-white">No products loaded yet</p>
        <p className="max-w-md text-sm text-ink-500 dark:text-white/60">Put the product Excel with the Status column in the "Product Status" folder of the project. It loads by itself within a minute.</p>
      </div>
    );
  }
  return <Board products={products} file={data.file} />;
}

function Board({ products, file }: { products: Product[]; file: FileInfo | null }) {
  const onlineOnly = isOnlineOnly();
  // open on the first section that has products
  const [section, setSection] = useState<Status>(() => SECTIONS.find((s) => products.some((p) => p.status === s.key))?.key ?? 'Pending');
  const [dir, setDir] = useState(1);
  const [f, setF] = useState<Filter>(NONE);
  const [q, setQ] = useState('');
  const [sort, setSort] = useState('new');
  const [more, setMore] = useState(false);   // filters on a phone
  const [n, setN] = useState(PAGE);
  useEffect(() => { const t = window.setTimeout(() => setF((x) => (x.q === q ? x : { ...x, q })), 200); return () => window.clearTimeout(t); }, [q]);
  useEffect(() => { setN(PAGE); }, [section, f, sort]);

  const at = SECTIONS.findIndex((s) => s.key === section);
  const go = (i: number) => {
    if (i < 0 || i >= SECTIONS.length || i === at) return;
    setDir(i > at ? 1 : -1); setSection(SECTIONS[i].key);
    if (window.scrollY > 300) window.scrollTo({ top: 0 });   // the new section starts at its first product
    if (SECTIONS[i].key !== 'Pending') setF((x) => ({ ...x, mark: '' }));   // "not marked" exists only under Pending
  };
  // the slider is scrolled away: a small one floats at the top
  const tabs = useRef<HTMLDivElement>(null);
  const [away, setAway] = useState(false);
  useEffect(() => {
    if (!tabs.current) return;
    const io = new IntersectionObserver((e) => setAway(!e[0].isIntersecting && e[0].boundingClientRect.top < 0));
    io.observe(tabs.current);
    return () => io.disconnect();
  }, []);
  // swipe on a phone
  const touch = useRef<{ x: number; y: number } | null>(null);

  const shown = useMemo(() => products.filter((p) => matches(p, f)), [products, f]);
  const count = useMemo(() => { const c: Record<Status, number> = { 'Hero Product': 0, Selected: 0, Removed: 0, Pending: 0 }; for (const p of shown) c[p.status] += 1; return c; }, [shown]);
  const here = useMemo(() => products.filter((p) => p.status === section), [products, section]);
  const list = useMemo(() => {
    const l = shown.filter((p) => p.status === section);
    const by: Record<string, (a: Product, b: Product) => number> = {
      new: (a, b) => (b.listed_on ?? '').localeCompare(a.listed_on ?? ''), sold: (a, b) => (b.sold ?? -1) - (a.sold ?? -1),
      low: (a, b) => (a.price ?? Infinity) - (b.price ?? Infinity) || 0, high: (a, b) => (b.price ?? -1) - (a.price ?? -1), name: (a, b) => a.name.localeCompare(b.name),
    };
    return l.sort((a, b) => by[sort](a, b) || a.name.localeCompare(b.name));
  }, [shown, section, sort]);

  /** Choices of one filter in this section, with how many products each would give. */
  const options = (k: keyof Filter, val: (p: Product) => string | null, order?: string[]): [string, number][] => {
    const m = new Map<string, number>();
    for (const p of here) { const v = val(p); if (v && matches(p, f, k)) m.set(v, (m.get(v) ?? 0) + 1); }
    if (f[k] && !m.has(f[k])) m.set(f[k], 0);
    const l = [...m];
    return order ? l.sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])) : l.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  };
  const set = (k: keyof Filter, v: string) => setF((x) => ({ ...x, [k]: v }));
  const cats = options('category', (p) => p.category);
  const catTotal = here.filter((p) => matches(p, f, 'category')).length;
  const active = (Object.keys(f) as (keyof Filter)[]).filter((k) => f[k]);
  const reset = () => { setF(NONE); setQ(''); };
  const total = shown.length || 1;

  // products on the way in while scrolling
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = end.current;
    if (!el || n >= list.length) return;
    const io = new IntersectionObserver((e) => { if (e[0].isIntersecting) setN((v) => v + PAGE); }, { rootMargin: '600px' });
    io.observe(el);
    return () => io.disconnect();
  }, [n, list, section]);

  const S = SECTIONS[at];
  // Export Excel: the products of this section and its filters, with every detail and the stock per place
  useExportOverride((pageName) => { void exportProducts(pageName, list, active.map((k) => `${({ q: 'Search', web: 'Website stock', sold: 'Sales', mark: 'Marked' } as Record<string, string>)[k] ?? k[0].toUpperCase() + k.slice(1)}: ${f[k]}`)); });
  const blank = file?.notes.blank ?? 0;
  const unknown = Object.entries(file?.notes.unknown ?? {});
  const noCol = file?.notes.no_column ?? [];
  const select = (k: keyof Filter, label: string, opts: [string, number][]) => (
    <Pick label={label} value={f[k]} onChange={(v) => set(k, v)} options={opts} />
  );

  return (
    <div className="space-y-4 px-3 py-4 sm:space-y-5 sm:px-6 sm:py-6">
      {/* the sections */}
      <div ref={tabs} role="tablist" aria-label="Product status" className="glass-card relative mx-auto grid w-full max-w-4xl grid-cols-4 rounded-2xl p-1.5 animate-fade-in-up">
        <span aria-hidden className="absolute bottom-1.5 top-1.5 rounded-xl shadow-glow transition-all duration-500 ease-out"
          style={{ width: 'calc((100% - 12px) / 4)', left: `calc(6px + (100% - 12px) / 4 * ${at})`, background: S.grad }} />
        {SECTIONS.map((s, i) => {
          const on = i === at;
          return (
            <button key={s.key} role="tab" aria-selected={on} onClick={() => go(i)}
              className={`relative z-10 flex min-w-0 items-center justify-center gap-2.5 rounded-xl px-0.5 py-2.5 transition-colors duration-300 sm:px-3 ${on ? 'text-white' : 'text-ink-600 hover:text-ink-900 dark:text-white/60 dark:hover:text-white'}`}>
              <s.icon className="hidden h-6 w-6 shrink-0 sm:block" style={on ? undefined : { color: s.dot }} />
              <span className="min-w-0 text-center leading-tight sm:text-left">
                <span className="block whitespace-nowrap text-xs font-bold sm:text-base">{s.key}</span>
                <span className={`block text-xs tabular-nums ${on ? 'text-white/90' : 'text-ink-500 dark:text-white/50'}`}>{formatNumber(count[s.key])}<span className="hidden sm:inline"> {count[s.key] === 1 ? 'product' : 'products'}</span></span>
              </span>
            </button>
          );
        })}
      </div>

      {away && createPortal(
        <div className="pointer-events-none fixed inset-x-0 top-2 z-40 flex justify-center px-3 lg:left-64">
          <div className="pointer-events-auto relative grid w-full max-w-lg grid-cols-4 rounded-xl border border-ink-200 bg-white p-1 shadow-xl animate-fade-in dark:border-white/15 dark:bg-[#0d1730]">
            <span aria-hidden className="absolute bottom-1 top-1 rounded-lg transition-all duration-500 ease-out" style={{ width: 'calc((100% - 8px) / 4)', left: `calc(4px + (100% - 8px) / 4 * ${at})`, background: S.grad }} />
            {SECTIONS.map((s, i) => (
              <button key={s.key} onClick={() => go(i)} aria-pressed={i === at} className={`relative z-10 rounded-lg px-1 py-1.5 text-[11px] font-bold leading-tight sm:text-xs ${i === at ? 'text-white' : 'text-ink-600 dark:text-white/65'}`}>
                {s.key} <span className="block font-medium tabular-nums opacity-80 sm:inline">{formatNumber(count[s.key])}</span>
              </button>
            ))}
          </div>
        </div>, document.body)}

      {/* how far the marking is */}
      <div className="mx-auto max-w-3xl space-y-1.5">
        <div className="flex h-2 gap-0.5 overflow-hidden rounded-full bg-ink-100 dark:bg-white/5" role="img"
          aria-label={SECTIONS.map((s) => `${s.key} ${count[s.key]}`).join(', ')}>
          {SECTIONS.map((s) => count[s.key] > 0 && <span key={s.key} className="h-full transition-all duration-500" title={`${s.key}: ${formatNumber(count[s.key])}`} style={{ width: `${(count[s.key] / total) * 100}%`, background: s.dot }} />)}
        </div>
        <p className="text-center text-xs text-ink-500 dark:text-white/50">
          {SECTIONS.map((s) => `${s.key} ${((count[s.key] / total) * 100).toFixed(count[s.key] && count[s.key] / total < 0.01 ? 1 : 0)}%`).join(' · ')} of {formatNumber(shown.length)} products{active.length ? ' in this filter' : ''}
          {file && <>. From {file.file}{file.read_on ? `, website read on ${day(file.read_on)}` : ''}{file.notes.hero && ` and ${file.notes.hero.file}`}</>}
        </p>
      </div>

      {(blank > 0 || unknown.length > 0) && (
        <p className="mx-auto max-w-3xl rounded-xl bg-amber-500/10 px-4 py-2.5 text-center text-xs leading-relaxed text-amber-800 dark:text-amber-200">
          {blank > 0 && <>{formatNumber(blank)} products have no status in the Excel yet, so they are under Pending.{noCol.length > 0 && ` No Status column in: ${noCol.join(', ')}.`} </>}
          {unknown.length > 0 && <>Not understood, also under Pending: {unknown.map(([w, c]) => `"${w}" (${formatNumber(c)})`).join(', ')}.</>}
        </p>
      )}

      {/* filters */}
      <div className="glass-card space-y-3 rounded-2xl p-3 sm:p-4">
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex min-w-0 flex-1 items-center gap-2 rounded-xl bg-ink-100 px-3 py-2 dark:bg-white/5 sm:w-60 sm:flex-none">
            <Search className="h-4 w-4 shrink-0 text-ink-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Product name or SKU" aria-label="Search products"
              className="w-full min-w-0 bg-transparent text-sm text-ink-900 outline-none placeholder:text-ink-400 dark:text-white" />
            {q && <button onClick={() => setQ('')} aria-label="Clear search"><X className="h-4 w-4 text-ink-400" /></button>}
          </label>
          <button onClick={() => setMore(!more)} aria-expanded={more} className="flex items-center gap-2 rounded-xl bg-ink-100 px-3 py-2 text-sm font-medium text-ink-700 dark:bg-white/5 dark:text-white/80 sm:hidden">
            <SlidersHorizontal className="h-4 w-4" /> Filters{active.filter((k) => k !== 'q').length > 0 && ` (${active.filter((k) => k !== 'q').length})`}
          </button>
          <div className={`${more ? 'grid' : 'hidden'} w-full grid-cols-2 gap-2 sm:contents`}>
            {select('collection', 'Collection', options('collection', (p) => p.collection ?? 'Not given'))}
            {select('brand', 'Brand', options('brand', (p) => p.brand))}
            {!onlineOnly && select('vendor', 'Vendor', options('vendor', (p) => p.vendor))}
            {select('price', 'Price', options('price', (p) => priceBand(p.price), [...PRICES.map((x) => x[0]), NO_PRICE]))}
            {select('web', 'Website stock', options('web', (p) => p.stock_status, ['In Stock', 'Some sizes', 'Out of Stock', OFF_SITE]))}
            {here.some((p) => p.sold !== null) && select('sold', 'Sales', options('sold', (p) => (p.sold === null ? null : p.sold > 0 ? 'Sold' : 'Not sold'), ['Sold', 'Not sold']))}
            {section === 'Pending' && here.some((p) => !p.marked) && select('mark', 'Marked', options('mark', (p) => (p.marked ? 'Marked Pending' : 'Not marked yet')))}
          </div>
          <div className="flex w-full flex-wrap items-center gap-2 sm:ml-auto sm:w-auto">
            {active.length > 0 && <button onClick={reset} className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold text-ink-600 hover:text-ink-900 dark:text-white/60 dark:hover:text-white"><RotateCcw className="h-4 w-4" /> Reset</button>}
            <Pick label="" value={sort} onChange={setSort} options={SORTS.map(([k]) => [k, 0])} names={Object.fromEntries(SORTS)} title="Sort" />
            <ExportButton pageName={`Product Status - ${section}`} />
          </div>
        </div>
        <div className="flex gap-1.5 overflow-x-auto pb-0.5 scrollbar-thin sm:flex-wrap sm:overflow-visible">
          {[['', catTotal] as [string, number], ...cats].map(([c, k]) => (
            <button key={c || 'all'} onClick={() => set('category', f.category === c ? '' : c)} aria-pressed={f.category === c}
              className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${f.category === c ? 'text-white' : 'bg-ink-100 text-ink-700 hover:bg-ink-200/70 dark:bg-white/5 dark:text-white/75 dark:hover:bg-white/10'}`}
              style={f.category === c ? { background: S.grad } : undefined}>
              {c || 'All categories'} <span className={`tabular-nums ${f.category === c ? 'text-white/80' : 'text-ink-400 dark:text-white/40'}`}>{formatNumber(k)}</span>
            </button>
          ))}
        </div>
      </div>

      {/* cards: slide in from the side of the chosen section */}
      <div className="overflow-x-clip"
        onTouchStart={(e) => { touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }}
        onTouchEnd={(e) => {
          const s = touch.current; touch.current = null;
          if (!s) return;
          const dx = e.changedTouches[0].clientX - s.x, dy = e.changedTouches[0].clientY - s.y;
          if (Math.abs(dx) > 80 && Math.abs(dx) > Math.abs(dy) * 2) go(at + (dx < 0 ? 1 : -1));
        }}>
        <style>{'@keyframes ps-slide{from{opacity:0;transform:translateX(var(--from))}to{opacity:1;transform:none}}.ps-slide{animation:ps-slide .45s cubic-bezier(.22,1,.36,1)}@media (prefers-reduced-motion:reduce){.ps-slide{animation:none}}'}</style>
        <div key={section} className="ps-slide" style={{ ['--from' as string]: `${dir * 90}px` }}>
          {list.length ? (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 xl:grid-cols-6">
                {list.slice(0, n).map((p) => <Card key={p.key} p={p} badge={S.badge} />)}
              </div>
              <div ref={end} className="py-5 text-center text-xs text-ink-500 dark:text-white/45">
                {n < list.length ? `Showing ${formatNumber(n)} of ${formatNumber(list.length)}…` : `${formatNumber(list.length)} product${list.length === 1 ? '' : 's'}`}
              </div>
            </>
          ) : (
            <div className="glass-card flex flex-col items-center gap-2 rounded-2xl px-6 py-14 text-center">
              <S.icon className="h-9 w-9" style={{ color: S.dot }} />
              <p className="font-semibold text-ink-900 dark:text-white">{here.length ? 'No product matches these filters' : `No ${section.toLowerCase()} products yet`}</p>
              <p className="max-w-sm text-sm text-ink-500 dark:text-white/55">{here.length ? 'Remove a filter to see more.' : section === 'Hero Product' ? 'Put the hero products Excel (with "Hero" in its name) in the "Product Status" folder of the project.' : `Write ${section} in the Status column of the Excel for products that ${section === 'Selected' ? 'stay on the website' : section === 'Removed' ? 'are taken off the website' : 'are still to be decided'}.`}</p>
              {active.length > 0 && <button onClick={reset} className="mt-1 text-sm font-semibold text-brand-600 dark:text-brand-300">Reset filters</button>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** Other columns of the all-products Excel, in this order; anything new in the Excel comes after them. */
const DETAILS = ['Website Collections', 'Dimensions', 'Height (cm)', 'Width (cm)', 'Length (inch)', 'Weight (grams)', 'Base Material', 'Outer Layer', 'Base Metal', 'Plating',
  'Stone Colour', 'Buyback', 'Service Warranty', 'Other Specifications', 'Discount %', 'Tags', 'All Variants', 'Description'];

async function exportProducts(pageName: string, shown: Product[], filters: string[]) {
  // read again here, so an early click doesn't give a file without stock
  const [nums, details] = await Promise.all([
    loadNumbers(),
    fetch('/api/product-status/details', { credentials: 'same-origin', cache: 'no-store' }).then(async (r) => (r.ok ? (await r.json()).details as Record<string, Record<string, string | number>> : null)).catch(() => null),
  ]);
  const extra = [...DETAILS, ...[...new Set(shown.flatMap((p) => Object.keys(details?.[p.key] ?? {})))].filter((k) => !DETAILS.includes(k)).sort()];
  const rows = shown.map((o): Row => {
    const p = withNumbers(o, nums), n = p.pieces, d = details?.[p.key] ?? {};
    return {
      Status: p.marked ? p.status : `${p.status} (${p.raw ? `Excel says "${p.raw}"` : 'not marked'})`, 'Product Name': p.name, SKU: p.skus.join(', '), Category: p.category,
      Collection: p.collection ?? '', Brand: p.brand ?? '', ...(isOnlineOnly() ? {} : { Vendor: p.vendor }),
      'Ritvaa HO Stock': n?.ho ?? '', 'Central Stock': n?.central ?? '', 'Store Stock': n?.store ?? '', 'Total Stock': n ? n.ho + n.central + n.store : '', 'Sold (pieces)': p.sold ?? '',
      'Selling Price (₹)': p.price ?? '', 'Highest Price (sizes) (₹)': p.price_max || (p.price ?? ''), 'MRP (₹)': p.mrp ?? '', 'Website Stock Status': p.stock_status ?? '', Sizes: p.sizes ?? '', 'Sizes In Stock (website)': p.sizes_in_stock ?? '',
      'Weight (as listed)': p.weight ?? '', 'Stone Type': p.stone ?? '',
      ...Object.fromEntries(extra.map((k) => [k, d[k] ?? ''])),
      'Number of Photos': p.photos ?? '', 'Listed On': p.listed_on ?? '', 'Product Link': p.url ?? '', 'Photo Link': p.image ?? '',
    };
  });
  exportDataSheets(`Ritvaa ${pageName}`, [{
    name: pageName.replace(/^.* - /, ''), title: `Ritvaa · ${pageName}`, rows, empty: 'No products in this section with these filters.',
    lines: [
      `${formatNumber(rows.length)} products. Exported ${new Date().toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}`,
      ...filters,
      nums.stock ? `Stock = pieces available, all sizes of the product together${nums.dates ? ` (${nums.dates})` : ''}. Empty = SKU is not in any stock file.` : 'The stock could not be read. Please export again.',
      ...(details ? [] : ['The product details could not be read. Please export again.']),
    ],
  }], '6D2140');
}

function Pick({ label, value, onChange, options, names, title }: { label: string; value: string; onChange: (v: string) => void; options: [string, number][]; names?: Record<string, string>; title?: string }) {
  return (
    <span className="relative inline-flex min-w-0">
      <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label || title} title={label || title}
        className={`w-full min-w-0 cursor-pointer appearance-none truncate rounded-xl py-2 pl-3 pr-8 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-brand-400 sm:max-w-[190px] [&>option]:bg-white [&>option]:text-ink-900 dark:[&>option]:bg-ink-900 dark:[&>option]:text-white
          ${value && label ? 'bg-brand-500/15 text-brand-700 dark:text-brand-200' : 'bg-ink-100 text-ink-700 dark:bg-white/5 dark:text-white/80'}`}>
        {label && <option value="">{label}: all</option>}
        {options.map(([o, k]) => <option key={o} value={o}>{names?.[o] ?? `${o} (${formatNumber(k)})`}</option>)}
      </select>
      <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
    </span>
  );
}

function Card({ p, badge }: { p: Product; badge: string }) {
  const [bad, setBad] = useState(false);
  const web = p.stock_status;
  // a product that is not on the website has no website photo: the dashboard's own one
  const photo = p.image || p.skus.map((s) => getSkuImage(s)?.image).find(Boolean) || p.own_photo || '';
  return (
    <article className="flex flex-col overflow-hidden rounded-xl border border-ink-200/70 bg-white/60 transition-shadow hover:shadow-card dark:border-white/10 dark:bg-white/5" style={{ contentVisibility: 'auto', containIntrinsicSize: '240px 380px' }}>
      <div className="relative">
        <div className="aspect-square w-full overflow-hidden bg-ink-100 dark:bg-white/5">
          {photo && !bad ? <ZoomImg src={thumb(photo, 400)} alt={p.name} loading="lazy" onError={() => setBad(true)} className="h-full w-full object-cover" />
            : <div className="flex h-full w-full items-center justify-center"><Gem className="h-7 w-7 text-ink-300 dark:text-white/20" /></div>}
        </div>
        <span className={`absolute left-2 top-2 rounded-md px-2 py-0.5 text-[11px] font-bold text-white ${p.marked ? badge : 'bg-ink-700'}`} title={!p.marked && p.raw ? `The Excel says "${p.raw}"` : undefined}>{p.marked ? p.status : 'Not marked yet'}</span>
        {web && web !== 'In Stock' && <span className="absolute bottom-2 left-2 rounded-md bg-ink-900/80 px-1.5 py-0.5 text-[11px] font-semibold text-white">{web === 'Out of Stock' ? 'Out of stock' : web}</span>}
      </div>
      <div className="flex flex-1 flex-col p-3">
        <p className="line-clamp-2 min-h-[2.5em] text-[13px] font-semibold leading-tight text-ink-900 dark:text-white" title={p.name}>{p.name}</p>
        <p className="mt-1 truncate text-[11px] text-ink-400 dark:text-white/40" title={p.skus.join(', ')}>{p.skus.length ? `${p.skus[0]}${p.skus.length > 1 ? ` +${p.skus.length - 1}` : ''}` : 'No SKU on the website'}</p>
        <p className="mt-0.5 truncate text-[11px] text-ink-500 dark:text-white/55">{[p.category, p.collection].filter(Boolean).join(' · ')}</p>
        <div className="mt-2 flex items-center justify-between gap-2">
          <p className="min-w-0 text-[15px] font-bold tabular-nums text-ink-900 dark:text-white">{p.price === null ? <span className="text-xs font-medium text-ink-400 dark:text-white/40">No price yet</span> : formatCurrency(p.price)}
            {p.mrp !== null && p.price !== null && p.mrp > p.price && <span className="ml-1.5 text-[11px] font-normal text-ink-400 line-through dark:text-white/40">{formatCurrency(p.mrp)}</span>}</p>
          {p.url && <a href={p.url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${p.name} on the website`} title="Open on the website"
            className="shrink-0 rounded-lg p-1.5 text-ink-400 hover:bg-ink-100 hover:text-brand-600 dark:hover:bg-white/10 dark:hover:text-brand-300"><ExternalLink className="h-4 w-4" /></a>}
        </div>
        {(p.sold !== null || p.stock !== null) && (
          <p className="mt-auto flex gap-3 border-t border-ink-100 pt-2 text-[11px] text-ink-500 dark:border-white/5 dark:text-white/55" title="Sold: pieces sold in the dashboard's data. Stock: Ritvaa HO + Central, all sizes.">
            {p.sold !== null && <span>Sold <b className="tabular-nums text-ink-900 dark:text-white">{formatNumber(Math.max(0, p.sold))}</b></span>}
            {p.stock !== null && <span>Stock <b className={`tabular-nums ${p.stock ? 'text-ink-900 dark:text-white' : 'text-rose-500'}`}>{formatNumber(p.stock)}</b></span>}
          </p>
        )}
      </div>
    </article>
  );
}
