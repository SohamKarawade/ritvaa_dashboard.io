import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  AlertCircle, ArrowDown, ArrowUp, ArrowUpDown, BadgePercent, Boxes, CalendarPlus, ChevronLeft, ChevronRight, CircleDollarSign, ExternalLink, Gem, Images,
  IndianRupee, Layers, Lightbulb, Loader2, PackageCheck, PieChart, RotateCcw, Ruler, Scale, Search, Sparkles, Star, Table2, Tag, TicketPercent, Trophy, Users, X,
} from 'lucide-react';

import { ChartCard } from '@/components/ChartCard';
import { KPICard } from '@/components/KPICard';
import { StatTile } from '@/components/StatTile';
import { SegmentedToggle } from '@/components/SegmentedToggle';
import { ExportButton } from '@/components/ExportButton';
import { ZoomImg } from '@/components/ZoomImg';
import { InfoDonut } from '@/components/charts/InfoDonut';
import { HBarChart } from '@/components/charts/HBarChart';
import { BarChart } from '@/components/charts/BarChart';
import { clickableProps } from '@/lib/clickIntent';
import { round, useExportTable, type Row } from '@/lib/excelExport';
import { formatCurrency, formatNumber } from '@/lib/format';
import { useRevealProgress } from '@/lib/anim';
import { addDays, collectDemand } from '@/lib/demand';
import { getAllOrders } from '@/lib/analytics';
import type { Filters } from '@/lib/types';
import {
  BANDS, CATEGORIES, DISCOUNTS, OWN, SEGMENTS, SEGMENT_NOTE, applyFilter, bandOf, bestSellers, brandColor, discountOf, groupBy, insights, lastMonths, loadCompetitors,
  median, stats, thumb, type CompData, type CompFilter, type CompProduct, type CompSource, type Stats,
} from '@/lib/competitor';

const COLORS = ['#8b5cf6', '#06b6d4', '#f43f5e', '#f59e0b', '#10b981', '#6366f1', '#ec4899', '#14b8a6', '#f97316', '#3b82f6', '#a3a3a3', '#94a3b8'];
const catColor = (c: string) => COLORS[Math.max(0, CATEGORIES.indexOf(c)) % COLORS.length];
const COMPARE = 'compare';
const NA = 'Not available';
const dash = '—';
const money = (v: number | null, compact = false) => (v === null ? dash : formatCurrency(v, compact));
const pct = (v: number | null, d = 1) => (v === null ? dash : `${v.toFixed(d)}%`);
const day = (iso: string) => (iso ? new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : dash);
const site = (url: string) => url.replace(/^https?:\/\/(www\.|web\.)?/, '').replace(/\/$/, '');
const FILTER_NAME: Record<keyof CompFilter, string> = {
  segment: 'Metal type', category: 'Category', band: 'Price', metal: 'Metal', stone: 'Stone', audience: 'For', month: 'Listed in', discount: 'Discount', offer: 'Offer', motif: 'Design',
};
const monthName = (k: string) => new Date(`${k}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });

export function Competitor() {
  const [data, setData] = useState<CompData | null>(null);
  const [error, setError] = useState('');
  const load = (force = false) => { setError(''); loadCompetitors(force).then(setData).catch((e) => setError(String(e?.message ?? e))); };
  useEffect(() => { load(); }, []);
  const [tab, setTab] = useState<string>('');
  const [filter, setFilter] = useState<CompFilter>({});

  if (error) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
        <AlertCircle className="h-10 w-10 text-rose-500" />
        <p className="font-semibold text-ink-900 dark:text-white">Couldn't load the competitor data</p>
        <p className="max-w-md text-sm text-ink-500 dark:text-white/60">{error}</p>
        <button onClick={() => load(true)} className="mt-1 rounded-lg bg-brand-500/20 px-4 py-2 text-sm font-medium text-brand-600 hover:bg-brand-500/30 dark:text-brand-200">Try again</button>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4">
        <Loader2 className="h-10 w-10 animate-spin text-brand-500" />
        <p className="text-ink-600 dark:text-white/70">Loading the competitor products…</p>
      </div>
    );
  }
  if (!data.competitors.length) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
        <Boxes className="h-10 w-10 text-brand-500" />
        <p className="font-semibold text-ink-900 dark:text-white">No competitor products loaded yet</p>
        <p className="max-w-md text-sm text-ink-500 dark:text-white/60">Put the competitor Excel in the "Competitor" folder of the project. It loads by itself within a minute.</p>
      </div>
    );
  }

  const current = tab || data.competitors[0];
  const go = (t: string) => {
    setTab(t);
    // the metal type and the category stay while sliding between brands; the other clicks belong to one brand
    setFilter((f) => ({ segment: f.segment, category: f.category }));
    document.querySelector('main')?.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const patch = (p: CompFilter) => setFilter((f) => ({ ...f, ...p }));

  return (
    <div className="space-y-5 px-3 py-4 sm:space-y-6 sm:px-6 sm:py-6">
      <BrandSwitch data={data} current={current} onChange={go} />
      {current === COMPARE
        ? <Compare key="cmp" data={data} filter={filter} patch={patch} reset={() => setFilter({})} />
        : <BrandPage key={current} brand={current} data={data} filter={filter} patch={patch} reset={() => setFilter({})} />}
    </div>
  );
}

/** Slider: one brand after the other, "Compare with Ritvaa" at the end. */
function BrandSwitch({ data, current, onChange }: { data: CompData; current: string; onChange: (t: string) => void }) {
  const tabs = [...data.competitors, COMPARE];
  const [side, setSide] = useState(current);
  const timer = useRef<number>();
  useEffect(() => { setSide(current); }, [current]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const pick = (t: string) => {
    if (t === side) return;
    setSide(t);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => onChange(t), 260);
  };
  const at = Math.max(0, tabs.indexOf(side));
  return (
    <div role="tablist" aria-label="Competitor brand" className="glass-card relative mx-auto grid w-full max-w-4xl rounded-2xl p-1.5 animate-fade-in-up"
      style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
      <span aria-hidden className="absolute bottom-1.5 top-1.5 rounded-xl bg-gradient-to-r from-brand-500 to-accent-500 shadow-glow transition-all duration-500 ease-out"
        style={{ width: `calc((100% - 12px) / ${tabs.length})`, left: `calc(6px + (100% - 12px) / ${tabs.length} * ${at})` }} />
      {tabs.map((t) => {
        const on = side === t;
        const cmp = t === COMPARE;
        return (
          <button key={t} role="tab" aria-selected={on} onClick={() => pick(t)}
            className={`relative z-10 flex min-w-0 items-center justify-center gap-2.5 rounded-xl px-1.5 py-2.5 transition-colors duration-300 sm:px-3 ${on ? 'text-white' : 'text-ink-600 hover:text-ink-900 dark:text-white/60 dark:hover:text-white'}`}>
            {cmp ? <Scale className="hidden h-5 w-5 shrink-0 sm:block" />
              : <span className="hidden h-3 w-3 shrink-0 rounded-full ring-2 ring-white/70 sm:block" style={{ background: brandColor(t) }} />}
            <span className="min-w-0 text-center leading-tight sm:text-left">
              <span className="block text-xs font-bold sm:text-base">{cmp ? <><span className="sm:hidden">Compare</span><span className="hidden sm:inline">Compare with Ritvaa</span></> : t}</span>
              <span className={`hidden text-[11px] sm:block ${on ? 'text-white/80' : 'text-ink-400 dark:text-white/40'}`}>
                {cmp ? 'All brands side by side' : `${formatNumber(data.sources.get(t)?.jewellery ?? 0)} products`}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** Metal type switch, what was clicked, reset and Excel export. */
function Controls({ filter, patch, reset, segments, exportName, note, extra }: {
  filter: CompFilter; patch: (p: CompFilter) => void; reset: () => void; segments: string[]; exportName: string; note: ReactNode; extra?: ReactNode;
}) {
  const clicked = (Object.keys(filter) as (keyof CompFilter)[]).filter((k) => k !== 'segment' && filter[k]);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <SegmentedToggle value={filter.segment ?? 'all'} onChange={(v) => patch({ segment: v === 'all' ? undefined : v })}
          options={[['all', 'All metals'], ...SEGMENTS.filter((s) => segments.includes(s)).map((s) => [s, s] as [string, string])]} />
        {extra}
        <select value={filter.category ?? ''} onChange={(e) => patch({ category: e.target.value || undefined })} aria-label="Category"
          className="glass-card rounded-xl px-3 py-2 text-sm font-medium text-ink-700 outline-none focus-visible:ring-2 focus-visible:ring-brand-400 dark:text-white/80 [&>option]:bg-white [&>option]:text-ink-900 dark:[&>option]:bg-ink-900 dark:[&>option]:text-white">
          <option value="">All categories</option>
          {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        {clicked.map((k) => (
          <button key={k} onClick={() => patch({ [k]: undefined })} title="Remove this filter"
            className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-brand-400/40 bg-brand-500/10 px-3 py-1.5 text-xs font-medium text-brand-700 hover:bg-brand-500/20 dark:text-brand-200">
            <span className="truncate">{FILTER_NAME[k]}: {k === 'month' ? monthName(filter[k]!) : filter[k]}</span><X className="h-3.5 w-3.5 shrink-0" />
          </button>
        ))}
        {(clicked.length > 0 || filter.segment) && (
          <button onClick={reset} className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-ink-600 hover:text-ink-900 dark:text-white/60 dark:hover:text-white">
            <RotateCcw className="h-3.5 w-3.5" /> Reset
          </button>
        )}
        <ExportButton pageName={exportName} notes={[filter.segment ?? 'All metals', ...clicked.map((k) => `${FILTER_NAME[k]}: ${filter[k]}`)]} className="ml-auto" />
      </div>
      <p className="text-xs leading-relaxed text-ink-500 dark:text-white/50">{note}</p>
    </div>
  );
}

const Empty = ({ text = 'No products for this selection.' }: { text?: string }) => (
  <div className="flex h-40 items-center justify-center px-4 text-center text-sm text-ink-500 dark:text-white/50">{text}</div>
);

// ---------------------------------------------------------------------------
//  One brand
// ---------------------------------------------------------------------------
function BrandPage({ brand, data, filter, patch, reset }: { brand: string; data: CompData; filter: CompFilter; patch: (p: CompFilter) => void; reset: () => void }) {
  const all = useMemo(() => data.byBrand.get(brand) ?? [], [data, brand]);
  const src = data.sources.get(brand);
  const list = useMemo(() => applyFilter(all, filter), [all, filter]);
  const s = useMemo(() => stats(list), [list]);
  const key = JSON.stringify([brand, filter]);
  const tableRef = useRef<HTMLDivElement>(null);
  const toggle = (k: keyof CompFilter, v: string) => patch({ [k]: filter[k] === v ? undefined : v });
  // double click = keep the filter and go to the products
  const open = (k: keyof CompFilter, v: string) => { patch({ [k]: v }); window.setTimeout(() => tableRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60); };

  // each chart keeps all its own bars when one of them is picked
  const g = useMemo(() => {
    const by = (k: keyof CompFilter, fn: (p: CompProduct) => string | string[], order?: string[]) => groupBy(applyFilter(all, filter, k), fn, order);
    const months = lastMonths(src?.readOn || '2026-12-25', 12);
    const m = new Map(by('month', (p) => p.month).map((x) => [x.name, x.products.length]));
    return {
      category: by('category', (p) => p.category), band: by('band', (p) => bandOf(p.price), BANDS.map((b) => b.label)), metal: by('metal', (p) => p.metal), stone: by('stone', (p) => p.stone),
      audience: by('audience', (p) => p.audience), discount: by('discount', (p) => discountOf(p.discount), DISCOUNTS.map((b) => b.label)),
      offer: by('offer', (p) => p.offers), motif: by('motif', (p) => p.motifs), months: months.map((x) => ({ ...x, n: m.get(x.key) ?? 0 })),
      motifKnown: applyFilter(all, filter, 'motif').filter((p) => p.motifs.length).length,
    };
  }, [all, filter, src]);

  const label = (n: number, sh: number) => `${formatNumber(n)} · ${sh.toFixed(sh < 1 && sh > 0 ? 1 : 0)}%`;
  const bars = (k: keyof CompFilter, rows: typeof g.metal, from: string, to: string, n = 8) => rows.length ? (
    <HBarChart data={rows.slice(0, n).map((x) => ({ label: x.name, value: x.products.length }))} valueFormat="number" valueFormatter={(v, i) => label(v, rows[i].share)}
      gradientFrom={from} gradientTo={to} animateKey={key} activeLabel={filter[k]} onSelect={(i) => toggle(k, rows[i].name)} onOpen={(i) => open(k, rows[i].name)} />
  ) : <Empty />;
  const c = brandColor(brand);
  const byPrice = [...g.category].filter((x) => x.products.length).sort((a, b) => (b.median ?? 0) - (a.median ?? 0));

  return (
    <>
      <Controls filter={filter} patch={patch} reset={reset} segments={[...new Set(all.map((p) => p.segment))]} exportName={`Competitor - ${brand}`}
        note={<>
          Read from {src?.website ? <a className="font-medium text-brand-600 hover:underline dark:text-brand-300" href={src.website} target="_blank" rel="noopener noreferrer">{site(src.website)}</a> : brand} on {day(src?.readOn ?? '')}.
          {' '}Jewellery only. Price = the cheapest size or colour of a product.
          {src && !src.pagesRead && ` ${brand}'s website did not allow its product pages to be opened, so ratings, reviews, offers and best sellers are not available.`}
        </>} />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <KPICard icon={Gem} label="Products" value={s.products} format="number" gradientFrom="#8b5cf6" gradientTo="#6366f1" animateKey={key}
          sublabel={`${formatNumber(s.designs)} different designs`} />
        <KPICard icon={IndianRupee} label="Typical price" value={s.median ?? 0} format="currency" gradientFrom="#10b981" gradientTo="#06b6d4" animateKey={key}
          sublabel={`Half cost less, half more. Average ${money(s.avg)}`} />
        <StatTile icon={CircleDollarSign} label="Price range" value={s.min === null ? dash : `${money(s.min)} – ${money(s.max, (s.max ?? 0) >= 100000)}`} gradientFrom="#06b6d4" gradientTo="#3b82f6"
          sublabel="Cheapest to costliest product" />
        <KPICard icon={BadgePercent} label="Products on discount" value={s.discountedShare ?? 0} format="percent" gradientFrom="#f43f5e" gradientTo="#f59e0b" animateKey={key}
          sublabel={s.discounted ? `${pct(s.avgDiscount)} off MRP on average` : 'No discount shown'} />
        <KPICard icon={CalendarPlus} label="New in 30 days" value={s.new30} format="number" gradientFrom="#ec4899" gradientTo="#8b5cf6" animateKey={key}
          sublabel={`${formatNumber(s.new90)} in 90 days, by the website's listing date`} />
        <KPICard icon={PackageCheck} label="In stock" value={s.inStockShare ?? 0} format="percent" gradientFrom="#14b8a6" gradientTo="#10b981" animateKey={key}
          sublabel={`${formatNumber(s.products - s.inStock)} products sold out`} />
        {src?.hasReviews
          ? <KPICard icon={Star} label="Average rating" value={s.rating ?? 0} format="number" decimals={2} suffix=" / 5" gradientFrom="#f59e0b" gradientTo="#f97316" animateKey={key}
            sublabel={`${formatNumber(s.reviews)} reviews on ${formatNumber(s.rated)} products`} />
          : <StatTile icon={Star} label="Average rating" value={NA} gradientFrom="#f59e0b" gradientTo="#f97316" sublabel="Product pages could not be read" />}
        <KPICard icon={Images} label="Photos per product" value={s.photos ?? 0} format="number" decimals={1} gradientFrom="#3b82f6" gradientTo="#8b5cf6" animateKey={key}
          sublabel={`${formatNumber(s.onePhoto)} products with one photo`} />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-5 sm:gap-5">
        <ChartCard title="Products by category" subtitle="Click to filter, double-click for the products" icon={<PieChart className="h-4 w-4 text-brand-500" />} className="lg:col-span-2">
          {g.category.length ? (
            <InfoDonut data={g.category.map((x) => ({ label: x.name, value: x.products.length, color: catColor(x.name), info: [{ label: 'Products', value: formatNumber(x.products.length) }, { label: 'Price', value: money(x.median) }] }))}
              totalInfo={[{ label: 'Products', value: formatNumber(g.category.reduce((n, x) => n + x.products.length, 0)) }]} totalLabel={brand} shareOf="products" animateKey={key} size={270}
              activeLabel={filter.category} onSelect={(i) => toggle('category', g.category[i].name)} onOpen={(i) => open('category', g.category[i].name)} />
          ) : <Empty />}
        </ChartCard>
        <ChartCard title="Typical price by category" subtitle="Middle price, with the number of products" icon={<Tag className="h-4 w-4 text-emerald-500" />} className="lg:col-span-3" fill>
          {byPrice.length ? (
            <HBarChart data={byPrice.map((x) => ({ label: x.name, value: Math.round(x.median ?? 0) }))} valueFormatter={(v, i) => `${formatCurrency(v)} · ${formatNumber(byPrice[i].products.length)}`}
              height={Math.max(byPrice.length * 38, 120)} gradientFrom="#10b981" gradientTo="#06b6d4" animateKey={key} activeLabel={filter.category} onSelect={(i) => toggle('category', byPrice[i].name)} onOpen={(i) => open('category', byPrice[i].name)} />
          ) : <Empty />}
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-9 sm:gap-5">
        <ChartCard title="Price ranges" subtitle="How many products in each range" icon={<IndianRupee className="h-4 w-4 text-brand-500" />} className="xl:col-span-4">
          {g.band.length ? <BarChart data={g.band.map((x) => ({ label: x.name, value: x.products.length }))} valueFormat="number" share height={270} gradientFrom={c} gradientTo="#8b5cf6" animateKey={key}
            activeLabel={filter.band} onSelect={(i) => toggle('band', g.band[i].name)} onOpen={(i) => open('band', g.band[i].name)} /> : <Empty />}
        </ChartCard>
        <ChartCard title="New products by month" subtitle={`By the listing date on the website, up to ${day(src?.readOn ?? '')}`} icon={<CalendarPlus className="h-4 w-4 text-pink-500" />} className="xl:col-span-5">
          {g.months.some((x) => x.n) ? <BarChart data={g.months.map((x) => ({ label: x.label, value: x.n }))} valueFormat="number" height={270} gradientFrom="#ec4899" gradientTo="#8b5cf6" animateKey={key}
            activeLabel={filter.month ? g.months.find((x) => x.key === filter.month)?.label : undefined} onSelect={(i) => toggle('month', g.months[i].key)} onOpen={(i) => open('month', g.months[i].key)} />
            : <Empty text="Nothing listed in the last 12 months." />}
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3 sm:gap-5">
        <ChartCard title="Metal" icon={<Layers className="h-4 w-4 text-amber-500" />}>{bars('metal', g.metal, '#f59e0b', '#f97316')}</ChartCard>
        <ChartCard title="Stone" icon={<Gem className="h-4 w-4 text-cyan-500" />}>{bars('stone', g.stone, '#06b6d4', '#3b82f6')}</ChartCard>
        <ChartCard title="Made for" icon={<Users className="h-4 w-4 text-emerald-500" />}>{bars('audience', g.audience, '#10b981', '#14b8a6')}</ChartCard>
      </div>

      <div className={`grid grid-cols-1 gap-4 sm:gap-5 ${g.motif.length ? 'lg:grid-cols-3' : 'lg:grid-cols-2'}`}>
        <ChartCard title="Discount on MRP" icon={<BadgePercent className="h-4 w-4 text-rose-500" />}>{bars('discount', g.discount, '#f43f5e', '#f59e0b')}</ChartCard>
        <ChartCard title="Offers" subtitle={src?.hasOffers ? 'On top of the price shown, products per offer' : undefined} icon={<TicketPercent className="h-4 w-4 text-pink-500" />}>
          {src?.hasOffers ? (g.offer.length ? <OfferList rows={g.offer.slice(0, 8).map((x) => ({ name: x.name, n: x.products.length }))} active={filter.offer} onPick={(v) => toggle('offer', v)} onOpen={(v) => open('offer', v)} /> : <Empty text="No offer on these products." />)
            : <Empty text="Not available: the product pages could not be read." />}
        </ChartCard>
        {g.motif.length > 0 && (
          <ChartCard title="Popular designs" subtitle={`Design words the website gives, on ${formatNumber(g.motifKnown)} products`} icon={<Sparkles className="h-4 w-4 text-brand-500" />}>
            {bars('motif', g.motif, '#8b5cf6', '#ec4899')}
          </ChartCard>
        )}
      </div>

      <Showcase brand={brand} src={src} list={list} />
      <div ref={tableRef} className="scroll-mt-4"><ProductTable title={`${brand} products`} list={list} src={src} /></div>
    </>
  );
}

function OfferList({ rows, active, onPick, onOpen }: { rows: { name: string; n: number }[]; active?: string; onPick: (v: string) => void; onOpen: (v: string) => void }) {
  return (
    <div className="space-y-1.5">
      {rows.map((r, i) => (
        <div key={r.name} style={{ opacity: active && active !== r.name ? 0.35 : 1 }}
          className="flex cursor-pointer items-center justify-between gap-3 rounded-lg bg-ink-100/70 px-3 py-2 text-sm hover:bg-ink-100 dark:bg-white/5 dark:hover:bg-white/10"
          {...clickableProps(i, { onSelect: () => onPick(r.name), onOpen: () => onOpen(r.name) }, r.name)}>
          <span className="min-w-0 break-words text-ink-700 dark:text-white/80">{r.name}</span>
          <span className="shrink-0 font-bold tabular-nums text-ink-900 dark:text-white">{formatNumber(r.n)}</span>
        </div>
      ))}
    </div>
  );
}

function Photo({ p, className = '', width = 400 }: { p: { image: string; name: string }; className?: string; width?: number }) {
  const [bad, setBad] = useState(false);
  return (
    <div className={`overflow-hidden bg-ink-100 dark:bg-white/5 ${className}`}>
      {p.image && !bad ? <ZoomImg src={thumb(p.image, width)} alt={p.name} loading="lazy" onError={() => setBad(true)} className="h-full w-full object-cover" />
        : <div className="flex h-full w-full items-center justify-center"><Gem className="h-6 w-6 text-ink-300 dark:text-white/20" /></div>}
    </div>
  );
}

function ProductCard({ p, rank, line }: { p: CompProduct; rank?: number; line?: string }) {
  return (
    <a href={p.url || undefined} target="_blank" rel="noopener noreferrer" title={`${p.name}\nOpen on ${p.brand}'s website`}
      className="group block overflow-hidden rounded-xl border border-ink-200/70 bg-white/60 transition-shadow hover:shadow-card focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-400 dark:border-white/10 dark:bg-white/5">
      <div className="relative">
        <Photo p={p} className="aspect-square w-full" />
        {rank !== undefined && <span className="absolute left-2 top-2 rounded-md bg-ink-900/75 px-1.5 py-0.5 text-[11px] font-bold text-white">{rank}</span>}
        {p.discount > 0 && <span className="absolute right-2 top-2 rounded-md bg-rose-500 px-1.5 py-0.5 text-[11px] font-bold text-white">{Math.round(p.discount)}% off</span>}
      </div>
      <div className="p-2.5">
        <p className="line-clamp-2 min-h-[2.4em] text-xs font-medium leading-tight text-ink-800 dark:text-white/85">{p.name}</p>
        <p className="mt-1.5 flex flex-wrap items-baseline gap-x-1.5 text-sm font-bold text-ink-900 dark:text-white">{formatCurrency(p.price)}
          {p.mrp !== null && <span className="text-[11px] font-normal text-ink-400 line-through dark:text-white/40">{formatCurrency(p.mrp)}</span>}</p>
        <p className="mt-0.5 truncate text-[11px] text-ink-500 dark:text-white/50">{line ?? p.category}</p>
      </div>
    </a>
  );
}

/** Pictures: best sellers (as the website shows them), newest, most reviewed. */
function Showcase({ brand, src, list }: { brand: string; src?: CompSource; list: CompProduct[] }) {
  const best = useMemo(() => bestSellers(list, src), [list, src]);
  const newest = useMemo(() => list.filter((p) => p.listed).sort((a, b) => b.listed.localeCompare(a.listed) || b.price - a.price), [list]);
  const reviewed = useMemo(() => list.filter((p) => p.reviews > 0).sort((a, b) => b.reviews - a.reviews), [list]);
  const [mode, setMode] = useState(src?.bestsellerBasis ? 'best' : 'new');
  const [n, setN] = useState(12);
  useEffect(() => { setN(12); }, [mode, list]);
  const rows = mode === 'best' ? best : mode === 'new' ? newest : reviewed;
  const line = (p: CompProduct) => mode === 'new' ? `Listed ${day(p.listed)}`
    : mode === 'best' && src?.bestsellerBasis === 'units' ? `${formatNumber(p.sold!)} sold recently`
      : p.rating !== null ? `★ ${p.rating.toFixed(1)} · ${formatNumber(p.reviews)} reviews` : p.category;
  const sub = mode === 'best' ? (src?.bestsellerBasis === 'units' ? `By the "sold recently" number on ${brand}'s own product pages` : `In the order of ${brand}'s own Bestsellers page`)
    : mode === 'new' ? 'Latest listed on the website' : 'Most customer reviews on the website';
  const opts: [string, string][] = [...(src?.bestsellerBasis ? [['best', 'Best sellers'] as [string, string]] : []), ['new', 'Newest'], ...(src?.hasReviews ? [['rev', 'Most reviewed'] as [string, string]] : [])];
  return (
    <ChartCard title={mode === 'best' ? 'Best sellers' : mode === 'new' ? 'Newest products' : 'Most reviewed'} subtitle={sub} icon={<Trophy className="h-4 w-4 text-amber-500" />}
      actions={opts.length > 1 ? <SegmentedToggle value={mode} onChange={setMode} options={opts} /> : undefined}>
      {rows.length ? (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
            {rows.slice(0, n).map((p, i) => <ProductCard key={p.i} p={p} rank={mode === 'best' ? i + 1 : undefined} line={line(p)} />)}
          </div>
          {rows.length > n && <button onClick={() => setN(n + 12)} className="mx-auto mt-4 block rounded-xl px-4 py-2 text-sm font-semibold text-brand-600 hover:bg-brand-500/10 dark:text-brand-300">Show 12 more</button>}
        </>
      ) : <Empty text={mode === 'best' ? "None of the website's best sellers in this selection." : undefined} />}
    </ChartCard>
  );
}

// ---------------------------------------------------------------------------
//  Product table
// ---------------------------------------------------------------------------
type SortKey = 'price' | 'discount' | 'rating' | 'reviews' | 'listed' | 'name' | 'sold';
function ProductTable({ title, list, src }: { title: string; list: CompProduct[]; src?: CompSource }) {
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<{ k: SortKey; down: boolean }>({ k: 'listed', down: true });
  const [page, setPage] = useState(0);
  const units = src?.bestsellerBasis === 'units';
  useEffect(() => { setPage(0); }, [q, sort, list]);
  const rows = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const hit = words.length ? list.filter((p) => { const t = `${p.name} ${p.sku} ${p.category} ${p.metal} ${p.stone}`.toLowerCase(); return words.every((w) => t.includes(w)); }) : list;
    const val = (p: CompProduct) => p[sort.k];
    return [...hit].sort((a, b) => {
      const x = val(a), y = val(b);
      if (x === y) return a.i - b.i;
      if (x === null || x === '') return 1;           // blanks last, both ways
      if (y === null || y === '') return -1;
      const d = typeof x === 'string' ? x.localeCompare(String(y)) : Number(x) - Number(y);
      return sort.down ? -d : d;
    });
  }, [list, q, sort]);
  const exportRows = useMemo<Row[]>(() => rows.map((p) => ({
    Brand: p.brand, Product: p.name, SKU: p.sku, Category: p.category, 'Metal type': p.segment, Metal: p.metal, Stone: p.stone, Colour: p.colour, 'Made for': p.audience,
    'Price (₹)': p.price, 'Highest price (₹)': p.priceMax, 'MRP (₹)': p.mrp ?? '', 'Discount %': round(p.discount, 1), Offers: p.offers.join(' | '), 'In stock': p.inStock ? 'Yes' : 'No',
    'Sizes / colours': p.variants, Photos: p.photos ?? '', 'Weight (g)': p.weight ?? '', Rating: p.rating ?? '', Reviews: src?.hasReviews ? p.reviews : '', 'Sold recently (website)': p.sold ?? '',
    'Listed on': p.listed, Link: p.url,
  })), [rows, src]);
  const SIZE = 20;
  const pages = Math.max(1, Math.ceil(rows.length / SIZE));
  const th = (k: SortKey, label: string, cls = 'text-right') => (
    <th className={`whitespace-nowrap px-3 py-2.5 ${cls}`} aria-sort={sort.k === k ? (sort.down ? 'descending' : 'ascending') : 'none'}>
      <button onClick={() => setSort((s) => ({ k, down: s.k === k ? !s.down : k !== 'name' }))} className="inline-flex items-center gap-1 font-semibold hover:text-ink-900 dark:hover:text-white">
        {label}{sort.k === k ? (sort.down ? <ArrowDown className="h-3 w-3" /> : <ArrowUp className="h-3 w-3" />) : <ArrowUpDown className="h-3 w-3 opacity-40" />}
      </button>
    </th>
  );
  return (
    <ChartCard title={title} subtitle={`${formatNumber(rows.length)} products`} icon={<Table2 className="h-4 w-4 text-brand-500" />}
      actions={(
        <label className="flex items-center gap-2 rounded-xl bg-ink-100 px-3 py-2 dark:bg-white/5">
          <Search className="h-4 w-4 text-ink-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, SKU, stone…" aria-label="Search products"
            className="w-44 bg-transparent text-sm text-ink-900 outline-none placeholder:text-ink-400 dark:text-white" />
          {q && <button onClick={() => setQ('')} aria-label="Clear search"><X className="h-4 w-4 text-ink-400" /></button>}
        </label>
      )}>
      <TableExport rows={exportRows} title={title} />
      {rows.length ? (
        <>
          <div className="-mx-1 overflow-x-auto scrollbar-thin">
            <table data-export-skip className="w-full min-w-[860px] text-sm">
              <thead>
                <tr className="border-b border-ink-200 text-left text-xs text-ink-500 dark:border-white/10 dark:text-white/50">
                  {th('name', 'Product', 'text-left')}
                  <th className="px-3 py-2.5 font-semibold">Category</th><th className="px-3 py-2.5 font-semibold">Metal / stone</th>
                  {th('price', 'Price')}{th('discount', 'Discount')}
                  {src?.hasReviews && th('rating', 'Rating')}{src?.hasReviews && th('reviews', 'Reviews')}{units && th('sold', 'Sold recently')}
                  {th('listed', 'Listed')}
                </tr>
              </thead>
              <tbody>
                {rows.slice(page * SIZE, page * SIZE + SIZE).map((p) => (
                  <tr key={p.i} className="border-b border-ink-100 last:border-0 hover:bg-ink-100/50 dark:border-white/5 dark:hover:bg-white/5">
                    <td className="max-w-[340px] px-3 py-2">
                      <a href={p.url || undefined} target="_blank" rel="noopener noreferrer" className="group flex items-center gap-3">
                        <Photo p={p} width={120} className="h-12 w-12 shrink-0 rounded-lg" />
                        <span className="min-w-0">
                          <span className="line-clamp-2 font-medium text-ink-900 group-hover:underline dark:text-white">{p.name}<ExternalLink className="ml-1 inline h-3 w-3 opacity-40" /></span>
                          <span className="block truncate text-[11px] text-ink-400 dark:text-white/40">{p.sku}{!p.inStock && <b className="ml-1 text-rose-500">Sold out</b>}</span>
                        </span>
                      </a>
                    </td>
                    <td className="px-3 py-2 text-ink-600 dark:text-white/70">{p.category}</td>
                    <td className="px-3 py-2 text-ink-600 dark:text-white/70">{[p.metal, p.stone].filter((x) => x && x !== 'Not listed').join(', ') || dash}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums"><b className="text-ink-900 dark:text-white">{formatCurrency(p.price)}</b>
                      {p.mrp !== null && <span className="block text-[11px] text-ink-400 line-through dark:text-white/40">{formatCurrency(p.mrp)}</span>}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-ink-600 dark:text-white/70">{p.discount > 0 ? pct(p.discount, 0) : dash}</td>
                    {src?.hasReviews && <td className="px-3 py-2 text-right tabular-nums text-ink-600 dark:text-white/70">{p.rating !== null ? p.rating.toFixed(1) : dash}</td>}
                    {src?.hasReviews && <td className="px-3 py-2 text-right tabular-nums text-ink-600 dark:text-white/70">{p.reviews ? formatNumber(p.reviews) : dash}</td>}
                    {units && <td className="px-3 py-2 text-right tabular-nums text-ink-600 dark:text-white/70">{p.sold ? formatNumber(p.sold) : dash}</td>}
                    <td className="whitespace-nowrap px-3 py-2 text-right text-ink-600 dark:text-white/70">{day(p.listed)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {pages > 1 && (
            <div className="mt-3 flex items-center justify-end gap-2 text-sm text-ink-600 dark:text-white/60">
              <span>Page {formatNumber(page + 1)} of {formatNumber(pages)}</span>
              <button disabled={!page} onClick={() => setPage(page - 1)} aria-label="Previous page" className="rounded-lg p-2 hover:bg-ink-100 disabled:opacity-30 dark:hover:bg-white/10"><ChevronLeft className="h-4 w-4" /></button>
              <button disabled={page >= pages - 1} onClick={() => setPage(page + 1)} aria-label="Next page" className="rounded-lg p-2 hover:bg-ink-100 disabled:opacity-30 dark:hover:bg-white/10"><ChevronRight className="h-4 w-4" /></button>
            </div>
          )}
        </>
      ) : <Empty text="No product matches." />}
    </ChartCard>
  );
}
function TableExport({ rows, title }: { rows: Row[]; title: string }): null { useExportTable(rows, { title }); return null; }

// ---------------------------------------------------------------------------
//  Compare with Ritvaa
// ---------------------------------------------------------------------------
interface Side { brand: string; list: CompProduct[]; s: Stats; src?: CompSource }

function Compare({ data, filter, patch, reset }: { data: CompData; filter: CompFilter; patch: (p: CompFilter) => void; reset: () => void }) {
  const [scope, setScope] = useState<'both' | 'Ritvaa' | 'Veedika'>('both');
  const brands = useMemo(() => [OWN, ...data.competitors], [data]);
  const base = useMemo(() => new Map(brands.map((b) => {
    const l = data.byBrand.get(b) ?? [];
    return [b, b === OWN && scope !== 'both' ? l.filter((p) => p.subBrand === scope) : l] as [string, CompProduct[]];
  })), [brands, data, scope]);
  const sides = useMemo<Side[]>(() => brands.map((b) => { const list = applyFilter(base.get(b)!, filter); return { brand: b, list, s: stats(list), src: data.sources.get(b) }; }), [brands, base, filter, data]);
  const own = sides[0], others = sides.slice(1);
  const notes = useMemo(() => insights(own.list, others.map((o) => ({ brand: o.brand, list: o.list, src: o.src })), filter), [sides, filter]); // eslint-disable-line react-hooks/exhaustive-deps
  const key = JSON.stringify([filter, scope]);
  const [catMetric, setCatMetric] = useState<'price' | 'share' | 'count'>('price');
  const segs = useMemo(() => [...new Set(brands.flatMap((b) => (data.byBrand.get(b) ?? []).map((p) => p.segment)))], [brands, data]);
  const toggle = (k: keyof CompFilter, v: string) => patch({ [k]: filter[k] === v ? undefined : v });
  const noOwn = own.s.products === 0;

  const groups = (k: keyof CompFilter, fn: (p: CompProduct) => string, names: string[], metric: 'price' | 'share' | 'count') => {
    const per = brands.map((b) => { const l = applyFilter(base.get(b)!, filter, k); return { b, total: l.length, g: new Map(groupBy(l, fn).map((x) => [x.name, x])) }; });
    return names.map((name) => ({
      name, rows: per.map((x) => {
        const g = x.g.get(name); const n = g?.products.length ?? 0;
        return { brand: x.b, n, value: !n ? null : metric === 'price' ? g!.median : metric === 'share' ? (n / x.total) * 100 : n };
      }),
    })).filter((x) => x.rows.some((r) => r.n));
  };
  const cats = useMemo(() => groups('category', (p) => p.category, CATEGORIES, catMetric), [sides, catMetric]); // eslint-disable-line react-hooks/exhaustive-deps
  const metals = useMemo(() => groups('segment', (p) => p.segment, SEGMENTS, 'price'), [sides]); // eslint-disable-line react-hooks/exhaustive-deps
  const bands = useMemo(() => groups('band', (p) => bandOf(p.price), BANDS.map((b) => b.label), 'share'), [sides]); // eslint-disable-line react-hooks/exhaustive-deps
  const read = [...others.map((o) => o.src?.readOn ?? ''), own.src?.readOn ?? ''].sort();
  const months = lastMonths(read[read.length - 1] || '2026-12-25', 12);
  const launches = useMemo(() => brands.map((b) => { const m = new Map(groupBy(applyFilter(base.get(b)!, filter, 'month'), (p) => p.month).map((x) => [x.name, x.products.length])); return { brand: b, values: months.map((x) => m.get(x.key) ?? 0) }; }), [sides]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <Controls filter={filter} patch={patch} reset={reset} segments={segs} exportName="Competitor - Compare with Ritvaa"
        extra={<SegmentedToggle value={scope} onChange={(v) => setScope(v as typeof scope)} options={[['both', 'Ritvaa + Veedika'], ['Ritvaa', 'Ritvaa only'], ['Veedika', 'Veedika only']]} />}
        note={<>Every figure comes from the websites: Ritvaa read on {day(own.src?.readOn ?? '')}, the others on {day(others[0]?.src?.readOn ?? '')}. Jewellery only, worked out the same way for each brand.
          {' '}{filter.segment ? `${filter.segment}: ${SEGMENT_NOTE[filter.segment] ?? ''}.` : 'Prices are fairest inside one metal type, because Lunessa and BRISCA also sell real gold.'}</>} />

      {noOwn && <p className="rounded-xl bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-200">Ritvaa has no products in this selection, so there is nothing to compare here.</p>}

      {notes.length > 0 && (
        <ChartCard title="What stands out" subtitle="Worked out from the products shown on this page" icon={<Lightbulb className="h-4 w-4 text-amber-500" />}>
          <div className="grid gap-x-8 gap-y-4 md:grid-cols-2">
            {notes.map((n) => (
              <div key={n.title} className="flex gap-3">
                <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${n.tone === 'ahead' ? 'bg-emerald-500' : n.tone === 'behind' ? 'bg-rose-500' : 'bg-ink-300 dark:bg-white/30'}`} />
                <div><p className="text-sm font-semibold text-ink-900 dark:text-white">{n.title}</p><p className="mt-0.5 text-sm leading-relaxed text-ink-600 dark:text-white/65">{n.text}</p></div>
              </div>
            ))}
          </div>
        </ChartCard>
      )}

      <CompareTable sides={sides} />

      <ChartCard title={catMetric === 'price' ? 'Typical price by category' : catMetric === 'share' ? 'Share of range by category' : 'Products by category'} icon={<Tag className="h-4 w-4 text-emerald-500" />}
        subtitle={catMetric === 'price' ? 'The % is how much dearer (+) or cheaper (−) the brand is than Ritvaa. Click a category to filter.' : catMetric === 'share' ? 'How much of each brand\'s products are in the category. Click a category to filter.' : 'Click a category to filter.'}
        actions={<SegmentedToggle value={catMetric} onChange={(v) => setCatMetric(v as typeof catMetric)} options={[['price', 'Typical price'], ['share', 'Share of range'], ['count', 'Products']]} />}>
        <Legend brands={brands} />
        <GroupGrid groups={cats} metric={catMetric} animateKey={`${key}${catMetric}`} active={filter.category} onPick={(v) => toggle('category', v)} />
      </ChartCard>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-5 sm:gap-5">
        <ChartCard title="Price ranges" subtitle="Share of each brand's products in the range" icon={<IndianRupee className="h-4 w-4 text-brand-500" />} className="xl:col-span-3">
          <Legend brands={brands} />
          <Columns groups={bands} animateKey={key} active={filter.band} onPick={(v) => toggle('band', v)} />
        </ChartCard>
        <ChartCard title="Typical price by metal type" subtitle="Click to compare inside one metal type" icon={<Layers className="h-4 w-4 text-amber-500" />} className="xl:col-span-2">
          <Legend brands={brands} />
          <GroupGrid groups={metals} metric="price" animateKey={key} active={filter.segment} onPick={(v) => toggle('segment', v)} single />
        </ChartCard>
      </div>

      <ChartCard title="New products by month" subtitle="By the listing date each website gives. A product that is listed again gets a new date." icon={<CalendarPlus className="h-4 w-4 text-pink-500" />}>
        <Legend brands={brands} />
        <Lines labels={months.map((m) => m.label)} series={launches} animateKey={key} />
      </ChartCard>

      <TopSellers sides={sides} />
    </>
  );
}

const Legend = ({ brands }: { brands: string[] }) => (
  <div className="mb-4 flex flex-wrap gap-x-5 gap-y-1.5">
    {brands.map((b) => <span key={b} className={`inline-flex items-center gap-2 text-xs text-ink-700 dark:text-white/75 ${b === OWN ? 'font-bold' : 'font-medium'}`}><span className="h-2.5 w-2.5 rounded-full" style={{ background: brandColor(b) }} />{b}</span>)}
  </div>
);

/** The measures in rows, the brands in columns (Ritvaa first). */
function CompareTable({ sides }: { sides: Side[] }) {
  type Line = { label: string; note?: string; get: (x: Side) => string; icon: typeof Gem };
  const ok = (x: Side, v: string) => (x.s.products ? v : dash);
  const lines: Line[] = [
    { icon: Gem, label: 'Products', get: (x) => formatNumber(x.s.products) },
    { icon: Layers, label: 'Different designs', note: 'ring sizes counted once', get: (x) => formatNumber(x.s.designs) },
    { icon: IndianRupee, label: 'Typical price', note: 'half cost less, half more', get: (x) => money(x.s.median) },
    { icon: IndianRupee, label: 'Average price', get: (x) => money(x.s.avg) },
    { icon: CircleDollarSign, label: 'Cheapest – costliest', get: (x) => ok(x, `${money(x.s.min)} – ${money(x.s.max)}`) },
    { icon: BadgePercent, label: 'Products showing a discount', get: (x) => pct(x.s.discountedShare) },
    { icon: BadgePercent, label: 'Average discount', note: 'on those products', get: (x) => (x.s.discounted ? pct(x.s.avgDiscount) : ok(x, 'None shown')) },
    { icon: BadgePercent, label: 'Products at 50% off or more', get: (x) => pct(x.s.halfOffShare) },
    { icon: TicketPercent, label: 'Extra offers', get: (x) => offers(x) },
    { icon: CalendarPlus, label: 'New in 30 days', get: (x) => formatNumber(x.s.new30) },
    { icon: CalendarPlus, label: 'New in 90 days', get: (x) => formatNumber(x.s.new90) },
    { icon: PackageCheck, label: 'In stock', get: (x) => pct(x.s.inStockShare) },
    { icon: Images, label: 'Photos per product', get: (x) => (x.s.photos === null ? dash : x.s.photos.toFixed(1)) },
    { icon: Images, label: 'Products with one photo', get: (x) => ok(x, formatNumber(x.s.onePhoto)) },
    { icon: Ruler, label: 'Size or weight given', get: (x) => pct(x.s.sizeDetailsShare) },
    { icon: Star, label: 'Average rating', get: (x) => (x.src?.hasReviews ? (x.s.rating === null ? dash : `${x.s.rating.toFixed(2)} / 5`) : NA) },
    { icon: Star, label: 'Customer reviews', get: (x) => (x.src?.hasReviews ? formatNumber(x.s.reviews) : NA) },
  ];
  return (
    <ChartCard title="Side by side" subtitle="Ritvaa against each brand" icon={<Scale className="h-4 w-4 text-brand-500" />}>
      <TableExport title="Side by side" rows={lines.map((l) => ({ Measure: l.label, ...Object.fromEntries(sides.map((x) => [x.brand, l.get(x)])) }))} />
      <div className="-mx-1 overflow-x-auto scrollbar-thin">
        <table data-export-skip className="w-full min-w-[680px] text-sm">
          <thead>
            <tr className="border-b border-ink-200 dark:border-white/10">
              <th className="px-3 py-2.5" />
              {sides.map((x) => (
                <th key={x.brand} className={`px-3 py-2.5 text-right text-sm font-bold text-ink-900 dark:text-white ${x.brand === OWN ? 'rounded-t-xl bg-brand-500/10' : ''}`}>
                  <span className="inline-flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: brandColor(x.brand) }} />{x.brand}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.label} className="border-b border-ink-100 last:border-0 dark:border-white/5">
                <th scope="row" className="px-3 py-2.5 text-left font-medium text-ink-700 dark:text-white/75">
                  <span className="flex items-center gap-2.5"><l.icon className="h-4 w-4 shrink-0 text-ink-400 dark:text-white/35" /><span>{l.label}{l.note && <span className="block text-[11px] font-normal text-ink-400 dark:text-white/40">{l.note}</span>}</span></span>
                </th>
                {sides.map((x) => {
                  const v = l.get(x);
                  return <td key={x.brand} className={`px-3 py-2.5 text-right tabular-nums ${x.brand === OWN ? 'bg-brand-500/10 font-bold text-ink-900 dark:text-white' : 'text-ink-800 dark:text-white/85'} ${v === NA || v === dash ? '!font-normal !text-ink-400 dark:!text-white/35' : ''}`}>{v}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </ChartCard>
  );
}
function offers(x: Side): string {
  if (x.brand === OWN) return NA;
  if (!x.src?.hasOffers) return NA;
  if (!x.s.products) return dash;
  const n = x.list.filter((p) => p.offers.length).length;
  return n ? `on ${pct((n / x.s.products) * 100, 0)} of products` : 'None';
}

interface GroupRow { name: string; rows: { brand: string; n: number; value: number | null }[] }

/** One small block per category: a bar for each brand, Ritvaa first, with the difference from Ritvaa. */
function GroupGrid({ groups, metric, animateKey, active, onPick, single = false }: { groups: GroupRow[]; metric: 'price' | 'share' | 'count'; animateKey: string; active?: string; onPick: (v: string) => void; single?: boolean }) {
  const [ref, progress] = useRevealProgress<HTMLDivElement>(600);
  useExportTable(groups.map((g) => ({ Name: g.name, ...Object.fromEntries(g.rows.flatMap((r) => [[`${r.brand}`, r.value === null ? '' : round(r.value, metric === 'share' ? 1 : 0)], [`${r.brand} products`, r.n]])) })));
  const fmt = (v: number) => (metric === 'price' ? formatCurrency(v) : metric === 'share' ? pct(v) : formatNumber(v));
  if (!groups.length) return <Empty />;
  const thin = (r: { n: number }) => metric === 'price' && r.n > 0 && r.n < 10;
  return (
    <>
    <div ref={ref} className={`grid gap-x-8 gap-y-5 ${single ? '' : 'md:grid-cols-2 xl:grid-cols-3'}`}>
      {groups.map((g, gi) => {
        const max = Math.max(...g.rows.map((r) => r.value ?? 0), 1e-9);
        const own = g.rows[0]?.value ?? null;
        return (
          <div key={`${animateKey}-${g.name}`} className="cursor-pointer rounded-xl p-2 transition-colors hover:bg-ink-100/60 dark:hover:bg-white/5" style={{ opacity: active && active !== g.name ? 0.35 : 1 }}
            {...clickableProps(gi, { onSelect: () => onPick(g.name) }, g.name)}>
            <p className="mb-2 text-sm font-semibold text-ink-900 dark:text-white">{g.name}</p>
            <div className="space-y-1.5">
              {g.rows.map((r) => {
                const diff = metric === 'price' && r.brand !== OWN && own && r.value !== null ? ((r.value - own) / own) * 100 : null;
                return (
                  <div key={r.brand} className="flex items-center gap-2 text-xs" style={{ opacity: thin(r) ? 0.45 : 1 }} title={`${r.brand}: ${formatNumber(r.n)} products`}>
                    <span className={`w-16 shrink-0 text-ink-600 dark:text-white/65 ${r.brand === OWN ? 'font-bold' : ''}`}>{r.brand}</span>
                    <span className="h-3 min-w-0 flex-1"><span className="block h-full rounded-r" style={{ width: `${((r.value ?? 0) / max) * 100 * progress}%`, minWidth: r.value ? 2 : 0, background: brandColor(r.brand) }} /></span>
                    <span className={`shrink-0 whitespace-nowrap text-right tabular-nums ${metric === 'price' ? 'w-[6.6rem]' : 'w-14'}`}>
                      {r.value === null ? <span className="text-ink-400 dark:text-white/35">none</span> : <b className="text-ink-900 dark:text-white">{fmt(r.value)}</b>}
                      {diff !== null && <span className="ml-1.5 inline-block w-11 text-ink-500 dark:text-white/50">{diff > 0 ? '+' : diff < 0 ? '−' : ''}{Math.abs(diff).toFixed(0)}%</span>}
                      {diff === null && metric === 'price' && r.value !== null && <span className="ml-1.5 inline-block w-11" />}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
    {groups.some((g) => g.rows.some(thin)) && <p className="mt-3 text-[11px] text-ink-500 dark:text-white/45">Faded: the brand has fewer than 10 products here, so its price says little.</p>}
    </>
  );
}

/** Price ranges: a group of columns per range. */
function Columns({ groups, animateKey, active, onPick }: { groups: GroupRow[]; animateKey: string; active?: string; onPick: (v: string) => void }) {
  const [ref, progress] = useRevealProgress<HTMLDivElement>(600);
  const [hover, setHover] = useState<number | null>(null);
  useExportTable(groups.map((g) => ({ Range: g.name, ...Object.fromEntries(g.rows.map((r) => [`${r.brand} %`, r.value === null ? 0 : round(r.value, 1)])) })));
  if (!groups.length) return <Empty />;
  const top = Math.max(...groups.flatMap((g) => g.rows.map((r) => r.value ?? 0)), 1);
  const step = [5, 10, 20, 25].find((x) => top / x <= 4) ?? 25;
  const max = Math.ceil(top / step) * step;
  const steps = Array.from({ length: Math.round(max / step) + 1 }, (_, k) => k * step);
  return (
    <div ref={ref} className="overflow-x-auto scrollbar-thin">
      <div className="relative min-w-[600px]">
        <div className="pointer-events-none absolute inset-x-0 top-6 h-[240px] xl:h-[390px]">
          {steps.map((v) => <div key={v} className="absolute inset-x-0 border-t border-ink-200/70 dark:border-white/10" style={{ bottom: `${(v / max) * 100}%` }}><span className="absolute -top-4 left-0 text-[10px] text-ink-400 dark:text-white/35">{v.toFixed(0)}%</span></div>)}
        </div>
        <div className="flex gap-2 pl-7 pt-6">
          {groups.map((g, gi) => (
            <div key={`${animateKey}-${g.name}`} className="relative min-w-0 flex-1 cursor-pointer" style={{ opacity: active && active !== g.name ? 0.35 : 1 }} onMouseEnter={() => setHover(gi)} onMouseLeave={() => setHover(null)}
              {...clickableProps(gi, { onSelect: () => onPick(g.name) }, g.name)}>
              <div className={`flex h-[240px] xl:h-[390px] items-end justify-center gap-[2px] rounded-t-lg px-1 ${hover === gi ? 'bg-ink-100/70 dark:bg-white/5' : ''}`}>
                {g.rows.map((r) => <span key={r.brand} className="max-w-[18px] flex-1 rounded-t" style={{ height: `${((r.value ?? 0) / max) * 100 * progress}%`, minHeight: r.value ? 2 : 0, background: brandColor(r.brand) }} />)}
              </div>
              <p className="mt-1.5 text-center text-[11px] font-medium leading-tight text-ink-600 dark:text-white/65">{g.name}</p>
              {hover === gi && (
                <div className={`pointer-events-none absolute top-0 z-20 w-40 rounded-xl border border-ink-200 bg-white p-2.5 text-xs shadow-card dark:border-white/10 dark:bg-ink-900 ${gi > groups.length / 2 ? 'right-full mr-1' : 'left-full ml-1'}`}>
                  <p className="mb-1 font-semibold text-ink-900 dark:text-white">{g.name}</p>
                  {g.rows.map((r) => <p key={r.brand} className="flex items-center justify-between gap-2 text-ink-600 dark:text-white/70"><span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: brandColor(r.brand) }} />{r.brand}</span><b className="tabular-nums text-ink-900 dark:text-white">{pct(r.value ?? 0)}</b></p>)}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** One line per brand, with the month's numbers on hover. */
function Lines({ labels, series, animateKey }: { labels: string[]; series: { brand: string; values: number[] }[]; animateKey: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(900);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.max(300, el.clientWidth)));
    ro.observe(el); setW(Math.max(300, el.clientWidth));
    return () => ro.disconnect();
  }, []);
  useExportTable(labels.map((l, i) => ({ Month: l, ...Object.fromEntries(series.map((s) => [s.brand, s.values[i]])) })));
  const H = 270, L = 44, R = 14, T = 14, B = 28;
  const top = Math.max(...series.flatMap((s) => s.values), 1);
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000].find((x) => top / x <= 5) ?? 10000;
  const max = Math.ceil(top / step) * step;
  const x = (i: number) => L + ((w - L - R) * i) / Math.max(1, labels.length - 1);
  const y = (v: number) => T + (H - T - B) * (1 - v / max);
  const every = w < 560 ? 2 : 1;
  return (
    <div ref={box} className="relative w-full" onMouseLeave={() => setHover(null)}
      onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setHover(Math.min(labels.length - 1, Math.max(0, Math.round(((e.clientX - r.left - L) / (w - L - R)) * (labels.length - 1))))); }}>
      <svg key={animateKey} width={w} height={H} role="img" aria-label="New products by month for each brand" className="block animate-fade-in">
        {Array.from({ length: Math.round(max / step) + 1 }, (_, k) => k * step).map((v) => (
          <g key={v}><line x1={L} x2={w - R} y1={y(v)} y2={y(v)} stroke="currentColor" className="text-ink-200 dark:text-white/10" />
            <text x={L - 8} y={y(v) + 3.5} textAnchor="end" fontSize="10.5" className="fill-ink-400 dark:fill-white/40">{formatNumber(v)}</text></g>
        ))}
        {labels.map((l, i) => i % every === (labels.length - 1) % every && <text key={l} x={x(i)} y={H - 8} textAnchor={i === labels.length - 1 ? 'end' : 'middle'} fontSize="10.5" className="fill-ink-500 dark:fill-white/50">{l}</text>)}
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} stroke="currentColor" className="text-ink-300 dark:text-white/25" />}
        {[...series].reverse().map((s) => (
          <g key={s.brand}>
            <polyline points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} fill="none" stroke={brandColor(s.brand)} strokeWidth={s.brand === OWN ? 3 : 2} strokeLinejoin="round" strokeLinecap="round" />
            {s.values.map((v, i) => (hover === i || i === s.values.length - 1) && <circle key={i} cx={x(i)} cy={y(v)} r={4} fill={brandColor(s.brand)} className="stroke-white dark:stroke-ink-900" strokeWidth={2} />)}
          </g>
        ))}
      </svg>
      {hover !== null && (
        <div className="pointer-events-none absolute top-2 z-20 w-40 rounded-xl border border-ink-200 bg-white p-2.5 text-xs shadow-card dark:border-white/10 dark:bg-ink-900" style={{ left: x(hover) > w / 2 ? x(hover) - 172 : x(hover) + 12 }}>
          <p className="mb-1 font-semibold text-ink-900 dark:text-white">{labels[hover]}</p>
          {series.map((s) => <p key={s.brand} className="flex items-center justify-between gap-2 text-ink-600 dark:text-white/70"><span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: brandColor(s.brand) }} />{s.brand}</span><b className="tabular-nums text-ink-900 dark:text-white">{formatNumber(s.values[hover])}</b></p>)}
        </div>
      )}
    </div>
  );
}

/** No dashboard filter: this page has its own. */
const NO_FILTER: Filters = {
  dateRange: 'full',
  channel: 'All',
  category: 'All',
  collection: 'All',
  brand: 'All',
  paymentMode: 'All',
  deliveryPartner: 'All',
  status: 'All',
  gender: 'All',
  vendor: 'All',
};

/** The top products of each brand next to each other. Ritvaa's come from our own online orders. */
function TopSellers({ sides }: { sides: Side[] }) {
  const ownTop = useMemo(() => {
    let end = '';
    for (const o of getAllOrders()) { const d = o.date.slice(0, 10); if (d > end) end = d; }
    if (!end) return { rows: [] as { p: CompProduct; qty: number }[], start: '', end };
    const start = addDays(end, -59);
    const sold = new Map<string, number>();
    for (const e of collectDemand(NO_FILTER, start, end, { abandoned: null, storeReady: false })) if (e.sku) sold.set(e.sku, (sold.get(e.sku) ?? 0) + e.qty);
    const seen = new Set<string>();
    // a product with several sizes has one SKU per size: they are added up, each SKU once
    const rows = sides[0].list.map((p) => {
      let qty = 0;
      for (const k of p.sku.toUpperCase().split(/\s+/)) if (k && !seen.has(k)) { seen.add(k); qty += sold.get(k) ?? 0; }
      return { p, qty };
    }).filter((r) => r.qty > 0).sort((a, b) => b.qty - a.qty || b.p.price - a.p.price);
    return { rows, start, end };
  }, [sides]);
  const cols = sides.map((x) => {
    if (x.brand === OWN) return { brand: x.brand, note: ownTop.end ? `Pieces sold online, ${day(ownTop.start)} to ${day(ownTop.end)}` : '', items: ownTop.rows.slice(0, 6).map((r) => ({ p: r.p, line: `${formatNumber(r.qty)} sold` })) };
    const basis = x.src?.bestsellerBasis;
    return {
      brand: x.brand, note: basis === 'units' ? 'By "sold recently" on its website' : basis === 'rank' ? 'Order of its own Bestsellers page' : '',
      items: bestSellers(x.list, x.src).slice(0, 6).map((p) => ({ p, line: basis === 'units' ? `${formatNumber(p.sold!)} sold recently` : p.rating !== null ? `★ ${p.rating.toFixed(1)} · ${formatNumber(p.reviews)}` : p.category })),
    };
  }).filter((x) => x.note);
  const missing = sides.filter((x) => x.brand !== OWN && !x.src?.bestsellerBasis).map((x) => x.brand);
  return (
    <ChartCard title="Best sellers next to each other" subtitle={missing.length ? `${missing.join(' and ')}: not available` : undefined} icon={<Trophy className="h-4 w-4 text-amber-500" />}>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {cols.map((c) => (
          <div key={c.brand}>
            <p className="flex items-center gap-2 text-sm font-bold text-ink-900 dark:text-white"><span className="h-2.5 w-2.5 rounded-full" style={{ background: brandColor(c.brand) }} />{c.brand}</p>
            <p className="mb-3 mt-0.5 text-xs text-ink-500 dark:text-white/50">{c.note}{c.items.length > 1 ? `. Typical price ${money(median(c.items.map((x) => x.p.price)))}` : ''}</p>
            {c.items.length ? <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3">{c.items.map((x, i) => <ProductCard key={x.p.i} p={x.p} rank={i + 1} line={x.line} />)}</div> : <Empty text="None in this selection." />}
          </div>
        ))}
      </div>
    </ChartCard>
  );
}
