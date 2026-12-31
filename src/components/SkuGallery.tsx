import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { round, useExportTable } from '@/lib/excelExport';
import { createPortal } from 'react-dom';
import { ArrowLeft, ExternalLink, X, ChevronLeft, ChevronRight, Search, ImageOff, ZoomIn } from 'lucide-react';
import { MultiSelect } from './MultiSelect';
import { STATUS_COLOR, STATUS_LABEL, useStock, type StockItem, type StockSource } from '@/lib/stock';
import { openSkuDetail } from '@/components/StockDetail';
import {
  ritvaaSearchUrl, shopifyImage,
  type SkuGalleryData, type GalleryItem,
} from '@/lib/analytics';
import { SaleTag } from '@/components/SaleTag';
import { ZoomImg } from '@/components/ZoomImg';

/**
 * Product gallery for one category / collection — opened by clicking a bar in
 * "Units Sold by Category / Collection". Same behaviour as the store
 * dashboard's gallery: product photo from the website by SKU, units, revenue,
 * orders, search, sort, and a full-size viewer.
 */

interface SkuGalleryProps {
  /** What was double-clicked, e.g. "Category" / "Chain". */
  title: string;
  value: string;
  /** Which orders are included, shown next to the period. */
  note: string;
  gallery: SkuGalleryData;
  /** Text describing the current date filter, e.g. "Full Period". */
  periodLabel: string;
  onBack: () => void;
  /** Text of the back button (default "Back to Overview"). */
  backLabel?: string;
  /** Whose stock the badges show: Ritvaa HO (online dashboard, default), Store, or both. */
  stockSource?: StockSource;
  /** Wording (default: sales — "Units sold", "Revenue", "orders"). The Abandoned Cart page passes cart wording. */
  words?: Partial<GalleryWords>;
}

export interface GalleryWords {
  /** "Units sold" (summary tile + Excel) */
  units: string;
  /** "Revenue" (summary tile + sort button + Excel) */
  value: string;
  /** "Most sold" sort button */
  most: string;
  /** "sold" on each product's photo: "3 sold" */
  tag: string;
  /** "order" / "orders" */
  one: string;
  many: string;
  /** "last" date: "last 4 Nov" (Excel: "Last sold") */
  last: string;
  lastColumn: string;
}
const SALES_WORDS: GalleryWords = { units: 'Units sold', value: 'Revenue', most: 'Most sold', tag: 'sold', one: 'order', many: 'orders', last: 'last', lastColumn: 'Last sold' };

type SortKey = 'qty' | 'revenue' | 'name';

const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;

interface CategoryGroup {
  name: string;
  items: GalleryItem[];
  qty: number;
  revenue: number;
}

/**
 * Products grouped by category (Bangles, Chain, Mangalsutra, Ring …). Inside a
 * group the products keep the chosen sort; the groups themselves are ordered
 * the same way (most units / most revenue / A–Z).
 */
function groupByCategory(items: GalleryItem[], sort: SortKey): CategoryGroup[] {
  return groupBy(items, sort, (i) => (i.category && i.category !== 'Unmapped' ? i.category : 'Other'), 'Other');
}

/** Same grouping by vendor (used inside each category when "Group by vendor" is ticked). */
function groupByVendor(items: GalleryItem[], sort: SortKey): CategoryGroup[] {
  return groupBy(items, sort, (i) => i.vendor || 'Not specified', 'Not specified');
}

function groupBy(items: GalleryItem[], sort: SortKey, keyOf: (i: GalleryItem) => string, last: string): CategoryGroup[] {
  const map = new Map<string, CategoryGroup>();
  for (const item of items) {
    const name = keyOf(item);
    let g = map.get(name);
    if (!g) {
      g = { name, items: [], qty: 0, revenue: 0 };
      map.set(name, g);
    }
    g.items.push(item);
    g.qty += item.qty;
    g.revenue += item.revenue;
  }
  const groups = [...map.values()];
  if (sort === 'name') groups.sort((a, b) => a.name.localeCompare(b.name));
  else if (sort === 'revenue') groups.sort((a, b) => b.revenue - a.revenue || a.name.localeCompare(b.name));
  else groups.sort((a, b) => b.qty - a.qty || b.revenue - a.revenue || a.name.localeCompare(b.name));
  // "Other" / "Not specified" always last
  return [...groups.filter((g) => g.name !== last), ...groups.filter((g) => g.name === last)];
}
const niceDate = (d: string) =>
  d ? new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';

export function SkuGallery({ title, value, note, gallery, periodLabel, onBack, backLabel = 'Back to Overview', stockSource = 'ho', words: wordsIn }: SkuGalleryProps) {
  const words: GalleryWords = { ...SALES_WORDS, ...wordsIn };
  // Remaining stock per SKU (Stock folder), shown on every product: Ritvaa HO on the online pages
  const { data: stockData } = useStock();
  const stock = stockData ? stockData.views[stockSource] : null;
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortKey>('qty');
  const [broken, setBroken] = useState<Set<string>>(new Set());

  const markBroken = useCallback((sku: string) => {
    setBroken((prev) => (prev.has(sku) ? prev : new Set(prev).add(sku)));
  }, []);

  const hasImage = useCallback((i: GalleryItem) => !!i.image && !broken.has(i.sku), [broken]);

  // Categories / vendors hidden with the dropdowns (empty = show everything).
  const catOf = (i: GalleryItem) => (i.category && i.category !== 'Unmapped' ? i.category : 'Other');
  const [hiddenCats, setHiddenCats] = useState<Set<string>>(new Set());
  const [hiddenVendors, setHiddenVendors] = useState<Set<string>>(new Set());
  const countBy = (keyOf: (i: GalleryItem) => string) => {
    const m = new Map<string, number>();
    for (const i of gallery.items) m.set(keyOf(i), (m.get(keyOf(i)) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([value, count]) => ({ value, count }));
  };
  const catOptions = useMemo(() => countBy(catOf), [gallery.items]);
  const vendorOptions = useMemo(() => countBy((i) => i.vendor || 'Not specified'), [gallery.items]);
  const visible = (opts: { value: string }[], hidden: Set<string>) => new Set(opts.map((o) => o.value).filter((v) => !hidden.has(v)));
  const hide = (opts: { value: string }[], shown: Set<string>) => new Set(opts.map((o) => o.value).filter((v) => !shown.has(v)));

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = gallery.items.filter(
      (i) => !hiddenCats.has(catOf(i)) && !hiddenVendors.has(i.vendor || 'Not specified'),
    ).filter(
      (i) => !q || i.name.toLowerCase().includes(q) || i.sku.toLowerCase().includes(q) || (i.onlineTitle || '').toLowerCase().includes(q),
    );
    const sorted = [...list];
    if (sort === 'revenue') sorted.sort((a, b) => b.revenue - a.revenue);
    else if (sort === 'name') sorted.sort((a, b) => (a.onlineTitle || a.name).localeCompare(b.onlineTitle || b.name));
    else sorted.sort((a, b) => b.qty - a.qty || b.revenue - a.revenue);
    return sorted;
  }, [gallery.items, query, sort, hiddenCats, hiddenVendors]);

  const [byVendor, setByVendor] = useState(false);
  const groups = useMemo(
    () => groupByCategory(items, sort).map((g) => ({ ...g, vendors: byVendor ? groupByVendor(g.items, sort) : null })),
    [items, sort, byVendor]
  );

  // Excel export: every product listed (search / dropdowns applied), with its stock
  const galleryRef = useRef<HTMLDivElement>(null);
  useExportTable(items.map((i) => {
    const st = stock?.bySku.get(i.sku);
    return {
      SKU: i.sku, Product: i.onlineTitle || i.name, Category: i.category, Collection: i.collection, Vendor: i.vendor, Gender: i.gender,
      [words.units]: i.qty, [`${words.value} (₹)`]: round(i.revenue), [words.many[0].toUpperCase() + words.many.slice(1)]: i.orders, [words.lastColumn]: i.lastSold,
      'In stock': st && st.status !== 'untracked' ? st.available : 'No stock record', Website: i.productUrl ?? '',
    };
  }), { title: `Products · ${title}`, subtitle: `${value}${note ? ` · ${note}` : ''}`, ref: galleryRef });
  // Click a product: everything about it (stock at Ritvaa HO and Store, sales, details), ← → steps in page order
  const ordered = useMemo(() => groups.flatMap((g) => (g.vendors ? g.vendors.flatMap((v) => v.items) : g.items)).map((i) => i.sku), [groups]);


  return (
    <div ref={galleryRef} className="space-y-5 animate-fade-in-up">
      {/* Back + period */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <button
          onClick={onBack}
          className="flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium glass-card text-ink-700 dark:text-white/80 hover:border-brand-400/50 transition-colors"
        >
          <ArrowLeft className="h-4 w-4" />
          {backLabel}
        </button>
        <div className="text-xs text-ink-500 dark:text-white/50">
          {periodLabel} · {note}
        </div>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Stat label={title} value={value} />
        <Stat label={words.units} value={gallery.totalQty.toLocaleString('en-IN')} />
        <Stat label="Products (SKUs)" value={gallery.items.length.toLocaleString('en-IN')} />
        <Stat label={words.value} value={inr(gallery.totalRevenue)} />
      </div>

      {/* Toolbar */}
      <div className="glass-card rounded-2xl p-4 flex items-center gap-3 flex-wrap">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-400 dark:text-white/40" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by product name or SKU"
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-ink-50 dark:bg-white/5 text-sm text-ink-900 dark:text-white border border-ink-200 dark:border-white/10 outline-none focus:border-brand-400"
          />
        </div>
        <div className="flex items-center gap-1 rounded-xl bg-ink-100/70 dark:bg-white/5 p-1">
          {([
            { value: 'qty', label: words.most },
            { value: 'revenue', label: words.value },
            { value: 'name', label: 'Name' },
          ] as { value: SortKey; label: string }[]).map((o) => (
            <button
              key={o.value}
              onClick={() => setSort(o.value)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-all ${
                sort === o.value
                  ? 'bg-gradient-to-r from-brand-500 to-accent-500 text-white shadow-glow'
                  : 'text-ink-500 dark:text-white/60 hover:text-ink-900 dark:hover:text-white'
              }`}
            >
              {o.label}
            </button>
          ))}
        </div>
        <MultiSelect
          label="Category"
          options={catOptions}
          selected={visible(catOptions, hiddenCats)}
          onChange={(shown) => setHiddenCats(hide(catOptions, shown))}
        />
        <MultiSelect
          label="Vendor"
          options={vendorOptions}
          selected={visible(vendorOptions, hiddenVendors)}
          onChange={(shown) => setHiddenVendors(hide(vendorOptions, shown))}
        />
        {/* On / off switch */}
        <button
          role="switch"
          aria-checked={byVendor}
          onClick={() => setByVendor((v) => !v)}
          className={`flex items-center gap-2.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
            byVendor
              ? 'border-brand-400/60 bg-brand-500/10 text-ink-900 dark:text-white'
              : 'border-ink-200 dark:border-white/10 bg-ink-50 dark:bg-white/5 text-ink-700 dark:text-white/80'
          }`}
        >
          <span
            className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors duration-200 ${
              byVendor ? 'bg-gradient-to-r from-brand-500 to-accent-500' : 'bg-ink-300 dark:bg-white/20'
            }`}
          >
            <span
              className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform duration-200 ${
                byVendor ? 'translate-x-[18px]' : 'translate-x-0.5'
              }`}
            />
          </span>
          Group by vendor
        </button>
        <span className="text-xs text-ink-500 dark:text-white/50">
          {items.length !== gallery.items.length && <>Showing {items.length} of {gallery.items.length} · </>}
          Images found for {gallery.imagesFound} of {gallery.items.length}
        </span>
      </div>

      {/* Grid */}
      {items.length === 0 ? (
        <div className="glass-card rounded-2xl p-12 text-center text-sm text-ink-500 dark:text-white/50">
          {gallery.items.length === 0
            ? 'No product lines for this selection and period.'
            : 'No products match — check the search box and the Category / Vendor dropdowns.'}
        </div>
      ) : (
        <div className="space-y-8">
          {groups.map((g) => (
            <section key={g.name} className="space-y-3">
              <div className="flex items-end justify-between gap-3 flex-wrap border-b border-ink-200/60 dark:border-white/10 pb-2">
                <h3 className="text-base font-semibold text-ink-900 dark:text-white">
                  {g.name}
                  <span className="ml-2 text-xs font-medium text-ink-500 dark:text-white/50">
                    {g.items.length} {g.items.length === 1 ? 'product' : 'products'}
                  </span>
                </h3>
                <span className="text-xs text-ink-500 dark:text-white/50 tabular-nums">
                  {g.qty.toLocaleString('en-IN')} {g.qty === 1 ? 'unit' : 'units'} · {inr(g.revenue)}
                </span>
              </div>
              {(g.vendors ?? [{ name: '', items: g.items, qty: g.qty, revenue: g.revenue }]).map((v) => (
                <div key={v.name || 'all'} className={v.name ? 'space-y-2 pl-3 border-l-2 border-brand-400/40' : ''}>
                  {v.name && (
                    <div className="flex items-baseline justify-between gap-3 flex-wrap pt-1">
                      <h4 className="text-sm font-semibold text-ink-800 dark:text-white/90">
                        {v.name}
                        <span className="ml-2 text-[11px] font-medium text-ink-500 dark:text-white/50">
                          {v.items.length} {v.items.length === 1 ? 'product' : 'products'}
                        </span>
                      </h4>
                      <span className="text-[11px] text-ink-500 dark:text-white/50 tabular-nums">
                        {v.qty.toLocaleString('en-IN')} {v.qty === 1 ? 'unit' : 'units'} · {inr(v.revenue)}
                      </span>
                    </div>
                  )}
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-4">
                    {v.items.map((item) => (
                      <ProductCard
                        key={item.sku}
                        item={item}
                        stock={stock ? stock.bySku.get(item.sku) ?? null : undefined}
                        showImage={hasImage(item)}
                        onImageError={() => markBroken(item.sku)}
                        onOpen={() => { if (!openSkuDetail(item.sku, ordered)) window.open(item.productUrl || ritvaaSearchUrl(item.sku), '_blank', 'noopener'); }}
                        words={words}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </section>
          ))}
        </div>
      )}

    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="glass-card rounded-2xl p-5">
      <div className="text-xs font-medium text-ink-600 dark:text-white/60 uppercase tracking-wider">{label}</div>
      <div className="text-xl font-bold tabular-nums text-ink-900 dark:text-white mt-2 truncate" title={value}>{value}</div>
    </div>
  );
}

/** "3 in stock" — coloured by stock status (undefined = stock not loaded yet, null = SKU not in the stock list). */
function StockBadge({ stock, className = '' }: { stock: StockItem | null | undefined; className?: string }) {
  if (stock === undefined) return null;
  const n = stock?.available ?? 0;
  const color = stock ? STATUS_COLOR[stock.status] : STATUS_COLOR.untracked;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums shadow-sm ${className}`}
      style={{ background: `${color}22`, color }} title={stock ? `${STATUS_LABEL[stock.status]} · ${stock.total} total · ${stock.committed} committed` : 'Not in the stock list'}>
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: color }} />
      {stock && stock.status !== 'untracked' ? (n > 0 ? `${n.toLocaleString('en-IN')} in stock` : 'Out of stock') : 'No stock record'}
    </span>
  );
}

function ProductCard({
  item, stock, showImage, onImageError, onOpen, words = SALES_WORDS,
}: { item: GalleryItem; stock?: StockItem | null; showImage: boolean; onImageError: () => void; onOpen: () => void; words?: GalleryWords }) {
  const title = item.onlineTitle || item.name;

  return (
    <div onClick={onOpen} title="Click for stock, sales and all details"
      className="glass-card rounded-2xl overflow-hidden flex flex-col cursor-pointer transition-all duration-300 hover:-translate-y-1 hover:shadow-glow animate-fade-in-up">
      <div className="relative aspect-square bg-ink-50 dark:bg-white/5">
        {showImage ? (
          <button onClick={(e) => { e.stopPropagation(); onOpen(); }} className="group block w-full h-full" title="Click for stock, sales and all details">
            <ZoomImg
              src={shopifyImage(item.image!, 800)}
              alt={title}
              loading="lazy"
              onError={onImageError}
              className="w-full h-full object-cover"
            />
            <span className="absolute bottom-2 right-2 w-8 h-8 rounded-full bg-black/50 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
              <ZoomIn className="h-4 w-4" />
            </span>
          </button>
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-ink-300 dark:text-white/30 p-4 text-center">
            <ImageOff className="h-7 w-7" />
            <span className="text-[11px]">No image found on the website</span>
          </div>
        )}
        <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full text-[11px] font-semibold tabular-nums shadow-sm bg-white/90 dark:bg-slate-900/90 text-ink-900 dark:text-white">
          {item.qty.toLocaleString('en-IN')} {words.tag}
        </span>
        <StockBadge stock={stock} className="absolute top-2 right-2 bg-white/95 dark:bg-slate-900/95" />
      </div>

      <div className="p-3.5 flex flex-col gap-1.5 flex-1">
        <div className="text-sm font-semibold text-ink-900 dark:text-white leading-snug line-clamp-2" title={title}>
          {title}
        </div>
        {item.onlineTitle && item.onlineTitle.toLowerCase() !== item.name.toLowerCase() && (
          <div className="text-[11px] text-ink-500 dark:text-white/40 truncate" title={item.name}>OMS: {item.name}</div>
        )}
        <div className="font-mono text-[11px] text-ink-500 dark:text-white/50 select-all">{item.sku}</div>
        <SaleTag sku={item.sku} className="mt-0.5 font-sans" />
        <div className="text-[11px] text-ink-500 dark:text-white/50 truncate" title={[item.vendor, item.gender].filter(Boolean).join(' · ')}>
          {[item.vendor, item.gender].filter(Boolean).join(' · ')}
        </div>
        <div className="text-[11px] text-ink-500 dark:text-white/50">
          {inr(item.revenue)} · {item.orders} {item.orders === 1 ? words.one : words.many} · {words.last} {niceDate(item.lastSold)}
        </div>
        <a
          href={item.productUrl || ritvaaSearchUrl(item.sku)}
          onClick={(e) => e.stopPropagation()}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-auto pt-2 inline-flex items-center justify-center gap-1.5 w-full px-3 py-2 rounded-xl text-xs font-medium bg-gradient-to-r from-brand-500 to-accent-500 text-white hover:opacity-90 transition-opacity"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          {item.productUrl ? 'View on Ritvaa' : 'Search on Ritvaa'}
        </a>
      </div>
    </div>
  );
}
