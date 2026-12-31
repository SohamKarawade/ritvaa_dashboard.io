import { useEffect, useMemo, useRef, useState } from 'react';
import { Award, CalendarRange, Check, ChevronDown, ExternalLink, IndianRupee, Layers, MapPin, Package, PackageCheck, ShoppingBag, ShoppingCart, Tag, Trophy, TrendingDown, X } from 'lucide-react';
import { ChartCard } from '@/components/ChartCard';
import { ExportRows, round } from '@/lib/excelExport';
import { KPICard } from '@/components/KPICard';
import { ExportButton } from '@/components/ExportButton';
import { SkuGallery } from '@/components/SkuGallery';
import type { SkuGalleryData } from '@/lib/analytics';
import { DualAxisBars } from '@/components/charts/DualAxisBars';
import { HBarChart } from '@/components/charts/HBarChart';
import { formatCurrency, formatNumber } from '@/lib/format';
import { shopifyImage } from '@/lib/analytics';
import { buildSalesView, emptySalesFilters, NET, salesProducts, type Place, type SalesChannel, type SalesFilters, type SalesMetric, type SalesProduct } from '@/lib/onlineSales';

/**
 * Online Sales — the only page the "sales" login sees.
 * Same graphs as the "Online sales" page of Ritvaa Insights, in our theme,
 * with data from our Reports folder (Order_Detail + Product_Detail).
 */

interface Opt { value: string; label: string }

function Pick({ label, value, options, onChange }: { label: string; value: string; options: Opt[]; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  const current = options.find((o) => o.value === value) ?? options[0];
  const set = value !== options[0]?.value;
  return (
    <div ref={ref} className="relative min-w-0">
      <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-500 dark:text-white/50">{label}</p>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className={`flex w-full items-center justify-between gap-1.5 rounded-xl px-3 py-2.5 text-sm font-medium transition-all border ${set
          ? 'border-brand-400/60 bg-brand-500/10 text-ink-900 dark:text-white'
          : 'border-ink-200 dark:border-white/10 bg-ink-50 dark:bg-white/5 text-ink-700 dark:text-white/80 hover:border-brand-400/50'}`}
      >
        <span className="truncate">{current?.label}</span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-ink-400 dark:text-white/40 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="absolute top-full mt-1 left-0 right-0 z-[70] max-h-64 min-w-[180px] overflow-y-auto rounded-xl border border-ink-200 dark:border-white/10 bg-white dark:bg-slate-800 p-1.5 shadow-2xl animate-fade-in scrollbar-thin">
          {options.map((o) => (
            <button
              key={o.value}
              type="button"
              onClick={() => { onChange(o.value); setOpen(false); }}
              className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors ${o.value === value
                ? 'bg-brand-500/15 text-brand-600 dark:text-brand-300'
                : 'text-ink-700 dark:text-white/80 hover:bg-ink-100 dark:hover:bg-white/10'}`}
            >
              <span className="truncate">{o.label}</span>
              {o.value === value && <Check className="h-3.5 w-3.5 shrink-0 text-brand-500 dark:text-brand-400" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Thumb({ p, size = 44 }: { p: SalesProduct; size?: number }) {
  const [broken, setBroken] = useState(false);
  const letters = (p.product.replace(/^ritvaa\s+/i, '').match(/[A-Za-z0-9]+/g) ?? ['?']).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
  return (
    <span data-export-ignore className="relative flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br from-brand-500/20 to-accent-500/20 text-xs font-bold text-brand-600 dark:text-brand-200"
      style={{ width: size, height: size }}>
      {letters}
      {p.image && !broken && (
        <img src={shopifyImage(p.image, size * 3)} alt="" loading="lazy" onError={() => setBroken(true)} className="absolute inset-0 h-full w-full bg-white object-cover" />
      )}
    </span>
  );
}

function SiteLink({ p }: { p: SalesProduct }) {
  return p.url ? (
    <a href={p.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-semibold text-brand-600 hover:underline dark:text-brand-300">
      View <ExternalLink className="h-3 w-3" />
    </a>
  ) : (
    <span className="whitespace-nowrap rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">Not on the website</span>
  );
}

export function OnlineSales() {
  const [f, setF] = useState<SalesFilters>(emptySalesFilters);
  const [mode, setMode] = useState<'overall' | 'category'>('overall');
  const v = useMemo(() => buildSalesView(f), [f]);
  const key = JSON.stringify(f);
  const byValue = f.metric === 'value';
  const set = (patch: Partial<SalesFilters>) => setF((cur) => ({ ...cur, ...patch, ...(patch.state !== undefined && patch.state !== cur.state ? { city: '' } : {}) }));
  const toggle = (k: 'month' | 'category', value: string) => set({ [k]: f[k] === value ? '' : value });
  const active = f.month || f.category || f.state || f.city || f.channel || f.status;
  const metricWord = byValue ? 'revenue' : 'units sold';
  const scope = [
    f.month ? v.options.months.find((m) => m.value === f.month)?.label : '',
    f.category, f.city || f.state, f.channel,
    f.status === NET ? 'Excl. cancelled & RTO' : f.status,
  ].filter(Boolean).join(' · ') || 'All data';

  const showSwitch = !f.category;
  const tableMode = showSwitch ? mode : 'overall';

  // Double-click any chart: the products behind it, with pictures
  const [gallery, setGallery] = useState<{ title: string; value: string; patch: Partial<SalesFilters> } | null>(null);
  useEffect(() => { document.querySelector('main')?.scrollTo({ top: 0 }); }, [gallery]);
  const openProducts = (title: string, value: string, patch: Partial<SalesFilters>) => setGallery({ title, value, patch });
  if (gallery) {
    const list = salesProducts({ ...f, ...gallery.patch });
    const g: SkuGalleryData = {
      items: list.map((p) => ({ sku: p.sku, name: p.product, vendor: '', gender: '', onlineTitle: null, category: p.category, collection: p.collection,
        qty: p.units, revenue: p.value, orders: p.orders, lastSold: '', image: p.image, productUrl: p.url })),
      totalQty: list.reduce((t, p) => t + p.units, 0), totalRevenue: list.reduce((t, p) => t + p.value, 0), imagesFound: list.filter((p) => p.image).length,
    };
    return (
      <div className="px-3 py-4 sm:px-6 sm:py-6">
        <SkuGallery title={gallery.title} value={gallery.value} note={scope} gallery={g} periodLabel="Online Sales"
          onBack={() => setGallery(null)} backLabel="Back to Online Sales" />
      </div>
    );
  }

  return (
    <div className="space-y-4 px-3 py-4 sm:space-y-6 sm:px-6 sm:py-6">
      {/* Title */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold text-ink-900 dark:text-white sm:text-2xl">Online Sales</h2>
          <p className="mt-1 text-sm text-ink-500 dark:text-white/55">Website and marketplace orders · {formatNumber(v.productCount)} products in view · {scope}</p>
        </div>
        <ExportButton pageName="Online Sales" notes={[String(scope)]} />
      </div>

      {/* Filters */}
      <div className="glass-card relative z-20 rounded-2xl p-3 sm:p-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-7">
          <Pick label="Month" value={f.month} onChange={(x) => set({ month: x })}
            options={[{ value: '', label: 'All months' }, ...v.options.months]} />
          <Pick label="Category" value={f.category} onChange={(x) => set({ category: x })}
            options={[{ value: '', label: 'All categories' }, ...v.options.categories.map((c) => ({ value: c, label: c }))]} />
          <Pick label="State" value={f.state} onChange={(x) => set({ state: x })}
            options={[{ value: '', label: 'All states' }, ...v.options.states.map((c) => ({ value: c, label: c }))]} />
          <Pick label="City" value={f.city} onChange={(x) => set({ city: x })}
            options={[{ value: '', label: f.state ? `All cities in ${f.state}` : 'All cities' }, ...v.options.cities.map((c) => ({ value: c, label: c }))]} />
          <Pick label="Channel" value={f.channel} onChange={(x) => set({ channel: x as SalesChannel })}
            options={[{ value: '', label: 'Website + marketplace' }, { value: 'Website', label: 'Website' }, { value: 'Marketplace', label: 'Marketplace' }]} />
          <Pick label="Order status" value={f.status} onChange={(x) => set({ status: x })}
            options={[{ value: '', label: 'All statuses' }, { value: NET, label: 'Excl. cancelled & RTO' }, ...v.options.statuses.map((c) => ({ value: c, label: c }))]} />
          <Pick label="Rank products by" value={f.metric} onChange={(x) => set({ metric: x as SalesMetric })}
            options={[{ value: 'units', label: 'Units sold' }, { value: 'value', label: 'Revenue' }]} />
        </div>
        {active && (
          <button type="button" onClick={() => setF({ ...emptySalesFilters, metric: f.metric })}
            className="mt-3 inline-flex items-center gap-1 rounded-lg bg-rose-500/15 px-2.5 py-1.5 text-xs font-medium text-rose-600 transition-colors hover:bg-rose-500/25 dark:text-rose-300">
            <X className="h-3.5 w-3.5" /> Clear filters
          </button>
        )}
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5">
        <KPICard icon={IndianRupee} label="Revenue" value={v.kpis.revenue} format="currency" compact gradientFrom="#8b5cf6" gradientTo="#06b6d4" delay={0.05} animateKey={key} sublabel={scope} />
        <KPICard icon={ShoppingBag} label="Orders" value={v.kpis.orders} format="number" gradientFrom="#3b82f6" gradientTo="#6366f1" delay={0.1} animateKey={key} />
        <KPICard icon={Package} label="Units sold" value={v.kpis.units} format="number" gradientFrom="#10b981" gradientTo="#14b8a6" delay={0.15} animateKey={key} />
        <KPICard icon={ShoppingCart} label="Average order value" value={v.kpis.aov} format="currency" gradientFrom="#f59e0b" gradientTo="#f97316" delay={0.2} animateKey={key} />
        <KPICard icon={PackageCheck} label="Orders delivered" value={v.kpis.deliveredShare} format="percent" gradientFrom="#ec4899" gradientTo="#8b5cf6" delay={0.25} animateKey={key} />
      </div>

      {/* Month by month + category */}
      <div className="grid gap-4 sm:gap-6 xl:grid-cols-12">
        <ChartCard className="xl:col-span-7" title="Revenue and orders by month" subtitle="Click a month to filter · double-click for its products" delay={0.3}
          icon={<CalendarRange className="h-4 w-4 text-violet-500" />}>
          {v.trend.some((t) => t.orders) ? (
            <DualAxisBars
              key={`trend-${key}`}
              data={v.trend.map((t) => ({ label: t.label, a: t.orders, b: t.value }))}
              aLabel="Orders"
              bLabel="Revenue"
              // As tall as the category list next to it, so the two cards line up.
              height={Math.max(300, Math.min(620, v.categories.length * 36 - 20))}
              share
              onSelect={(i) => toggle('month', v.trend[i].month)}
              onOpen={(i) => openProducts('Month', v.trend[i].label, { month: v.trend[i].month })}
              activeLabel={f.month ? v.trend.find((t) => t.month === f.month)?.label : undefined}
            />
          ) : <Empty />}
        </ChartCard>
        <ChartCard className="xl:col-span-5" title="Top Performing Category" subtitle={`By ${metricWord} · click a category to filter · double-click for its products`} delay={0.35}
          icon={<Tag className="h-4 w-4 text-amber-500" />}>
          {v.categories.length ? (
            <HBarChart
              key={`cat-${key}`}
              data={v.categories.map((c) => ({ label: c.category, value: byValue ? c.value : c.units }))}
              valueFormat={byValue ? 'currency' : 'number'}
              share
              gradientFrom="#f59e0b"
              gradientTo="#f97316"
              animateKey={key}
              onSelect={(i) => toggle('category', v.categories[i].category)}
              onOpen={(i) => openProducts('Category', v.categories[i].category, { category: v.categories[i].category })}
              activeLabel={f.category || undefined}
            />
          ) : <Empty />}
        </ChartCard>
      </div>

      {/* Top and least performing states / cities */}
      <div className="grid gap-4 sm:gap-6 lg:grid-cols-2">
        <PlaceCard title="Top 10 states" icon={<MapPin className="h-4 w-4 text-rose-500" />} delay={0.38}
          subtitle={`By ${metricWord} · click a state to filter`} rows={v.states.slice(0, 10)} all={v.states}
          byValue={byValue} animateKey={key} active={f.state} colors={['#f43f5e', '#ec4899']}
          onPick={(name) => set({ state: f.state === name ? '' : name })} onOpen={(name) => openProducts('State', name, { state: name, city: '' })} />
        <PlaceCard title={`Top 10 cities${f.state ? ` in ${f.state}` : ''}`} icon={<MapPin className="h-4 w-4 text-orange-500" />} delay={0.4}
          subtitle={`By ${metricWord} · click a city to filter`} rows={v.cities.slice(0, 10)} all={v.cities}
          byValue={byValue} animateKey={key} active={f.city} colors={['#f97316', '#f59e0b']}
          onPick={(name) => set({ city: f.city === name ? '' : name })} onOpen={(name) => openProducts('City', name, { city: name })} />
        <PlaceCard title="Least performing states" icon={<TrendingDown className="h-4 w-4 text-slate-400" />} delay={0.42}
          subtitle={`Lowest ${metricWord} first · states outside the top 10 with at least one sale`} rows={v.states.slice(10).reverse().slice(0, 10)} all={v.states}
          byValue={byValue} animateKey={key} active={f.state} colors={['#64748b', '#94a3b8']}
          empty={v.states.length ? 'Every state with sales is already in the top 10.' : undefined}
          onPick={(name) => set({ state: f.state === name ? '' : name })} onOpen={(name) => openProducts('State', name, { state: name, city: '' })} />
        <PlaceCard title={`Least performing cities${f.state ? ` in ${f.state}` : ''}`} icon={<TrendingDown className="h-4 w-4 text-slate-400" />} delay={0.44}
          subtitle={`Lowest ${metricWord} first · cities outside the top 10 with at least one sale`} rows={v.cities.slice(10).reverse().slice(0, 10)} all={v.cities}
          byValue={byValue} animateKey={key} active={f.city} colors={['#64748b', '#94a3b8']}
          empty={v.cities.length ? 'Every city with sales is already in the top 10.' : undefined}
          onPick={(name) => set({ city: f.city === name ? '' : name })} onOpen={(name) => openProducts('City', name, { city: name })} />
      </div>

      {/* Top 15 chart + Top Sales */}
      <div className="grid gap-4 sm:gap-6 xl:grid-cols-12">
        <ChartCard className="xl:col-span-7" title={`Top ${Math.min(15, v.top.length)} products · ${f.category || 'all categories'}`}
          subtitle={`By ${metricWord} · % of all ${metricWord} in view`} delay={0.4}
          icon={<Trophy className="h-4 w-4 text-brand-500" />}>
          {v.top.length ? (
            <HBarChart
              key={`top-${key}`}
              data={v.top.map((p) => ({ label: p.product, value: byValue ? p.value : p.units }))}
              valueFormat={byValue ? 'currency' : 'number'}
              share={byValue ? v.totalValue : v.totalUnits}
              gradientFrom="#8b5cf6"
              gradientTo="#06b6d4"
              animateKey={key}
              onSelect={(i) => v.top[i].category && toggle('category', v.top[i].category)}
              onOpen={(i) => openProducts('Category', v.top[i].category, { category: v.top[i].category })}
              activeLabel={undefined}
            />
          ) : <Empty />}
        </ChartCard>
        <ChartCard className="xl:col-span-5" title="Top Sales" subtitle="The three leading pieces" delay={0.45}
          icon={<Award className="h-4 w-4 text-amber-500" />}>
          {v.top.length ? (
            <ol className="space-y-3">
              {v.top.slice(0, 3).map((p, i) => (
                <li key={p.key} className="flex items-start gap-3 rounded-xl border border-ink-200/60 bg-ink-50/60 p-3 dark:border-white/10 dark:bg-white/5">
                  <span className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-brand-500 to-accent-500 text-xs font-bold text-white">{i + 1}</span>
                  <Thumb p={p} size={72} />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold leading-snug text-ink-900 dark:text-white">{p.product}</p>
                    <p className="mt-0.5 truncate text-xs text-ink-500 dark:text-white/50">{p.category}{p.collection ? ` · ${p.collection}` : ''} · {p.sku || 'No SKU'}</p>
                    <div className="mt-1.5 flex flex-wrap gap-x-4 text-sm text-ink-700 dark:text-white/80">
                      <span><b className="text-ink-900 dark:text-white">{formatNumber(p.units)}</b> units</span>
                      <span><b className="text-ink-900 dark:text-white">{formatCurrency(p.value, true)}</b></span>
                      <span><b className="text-ink-900 dark:text-white">{formatNumber(p.orders)}</b> orders</span>
                    </div>
                    <div className="mt-1.5"><SiteLink p={p} /></div>
                  </div>
                </li>
              ))}
            </ol>
          ) : <Empty />}
        </ChartCard>
      </div>

      {/* Top 15 table */}
      <ChartCard
        title={tableMode === 'category' ? 'Top 15 in each category' : `Top ${Math.min(15, v.top.length)} products${f.category ? ` in ${f.category}` : ''}`}
        subtitle={tableMode === 'category'
          ? `${v.byCategory.length} categories, ranked by ${metricWord}`
          : `Out of ${formatNumber(v.productCount)} products · ranked by ${metricWord}`}
        delay={0.5}
        icon={<Layers className="h-4 w-4 text-teal-500" />}
        actions={showSwitch ? (
          <div className="flex items-center gap-1 rounded-xl bg-ink-100/70 p-1 dark:bg-white/5">
            {(['overall', 'category'] as const).map((m) => (
              <button key={m} type="button" onClick={() => setMode(m)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-all ${mode === m
                  ? 'bg-gradient-to-r from-brand-500 to-accent-500 text-white shadow-glow'
                  : 'text-ink-500 hover:text-ink-900 dark:text-white/60 dark:hover:text-white'}`}>
                {m === 'overall' ? 'Overall top 15' : 'Top 15 in each category'}
              </button>
            ))}
          </div>
        ) : undefined}
      >
        <ExportRows rows={v.all.map((p, i) => ({
          Rank: i + 1, SKU: p.sku, Product: p.product, Category: p.category, Collection: p.collection,
          Units: p.units, 'Revenue (₹)': round(p.value), Orders: p.orders, Website: p.url ?? '',
        }))} title="All products" />
        <ProductTable
          groups={tableMode === 'category'
            ? v.byCategory.map((c) => ({ title: c.category, note: `${formatNumber(c.total)} units · ${c.products} products${c.products > 15 ? ' · showing top 15' : ''}`, items: c.items }))
            : [{ title: '', note: '', items: v.top }]}
        />
      </ChartCard>
    </div>
  );
}

function PlaceCard({ title, subtitle, icon, delay, rows, all, byValue, animateKey, active, colors, onPick, onOpen, empty }: {
  title: string; subtitle: string; icon: React.ReactNode; delay: number;
  rows: Place[]; all: Place[]; byValue: boolean; animateKey: string; active: string;
  colors: [string, string]; onPick: (name: string) => void; onOpen?: (name: string) => void; empty?: string;
}) {
  const metric = (p: Place) => (byValue ? p.value : p.units);
  return (
    <ChartCard title={title} subtitle={subtitle} delay={delay} icon={icon}>
      {rows.length ? (
        <HBarChart
          key={`${title}-${animateKey}`}
          data={rows.map((p) => ({ label: p.name, value: metric(p) }))}
          valueFormat={byValue ? 'currency' : 'number'}
          share={all.reduce((s, p) => s + metric(p), 0)}
          // Bars sized against the best one, so the least performers look small.
          max={all.length ? metric(all[0]) : undefined}
          gradientFrom={colors[0]}
          gradientTo={colors[1]}
          animateKey={animateKey}
          onSelect={(i) => onPick(rows[i].name)}
          onOpen={onOpen ? (i) => onOpen(rows[i].name) : undefined}
          activeLabel={active || undefined}
        />
      ) : empty ? (
        <div className="flex h-[120px] items-center justify-center px-6 text-center text-sm text-ink-500 dark:text-white/50">{empty}</div>
      ) : <Empty />}
    </ChartCard>
  );
}

function Empty() {
  return <div className="flex h-[160px] items-center justify-center px-6 text-center text-sm text-ink-500 dark:text-white/50">No sales for these filters. Try another month or category.</div>;
}

function ProductTable({ groups }: { groups: { title: string; note: string; items: SalesProduct[] }[] }) {
  const rows = groups.reduce((s, g) => s + g.items.length, 0);
  if (!rows) return <Empty />;
  const th = 'px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-ink-500 dark:text-white/50';
  return (
    <div className="-mx-1 overflow-x-auto scrollbar-thin">
      <table data-export-skip className="w-full min-w-[820px] text-sm">
        <thead>
          <tr className="border-b border-ink-200 dark:border-white/10">
            <th className={th}>#</th>
            <th className={th}>Product</th>
            <th className={th}>Category</th>
            <th className={th}>Collection</th>
            <th className={`${th} text-right`}>Units</th>
            <th className={`${th} text-right`}>Revenue</th>
            <th className={`${th} text-right`}>Orders</th>
            <th className={th}>Website</th>
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => {
            const max = Math.max(...g.items.map((x) => x.units), 1);
            return [
              g.title ? (
                <tr key={`g-${g.title}`} className="bg-ink-100/60 dark:bg-white/[0.04]">
                  <td colSpan={8} className="px-3 py-2 text-sm font-semibold text-ink-900 dark:text-white">
                    {g.title}<span className="ml-2 text-xs font-normal text-ink-500 dark:text-white/50">{g.note}</span>
                  </td>
                </tr>
              ) : null,
              ...g.items.map((p, i) => (
                <tr key={`${g.title}-${p.key}`} className="border-b border-ink-100 transition-colors hover:bg-ink-50/70 dark:border-white/5 dark:hover:bg-white/[0.03]">
                  <td className="px-3 py-2.5 text-xs font-semibold text-ink-400 dark:text-white/40">{i + 1}</td>
                  <td className="px-3 py-2.5">
                    <div className="flex items-center gap-3">
                      <Thumb p={p} />
                      <div className="min-w-0">
                        <p className="max-w-[300px] truncate font-medium text-ink-900 dark:text-white" title={p.product}>{p.product}</p>
                        <p className="text-xs text-ink-500 dark:text-white/45">{p.sku || 'No SKU'}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-2.5"><span className="whitespace-nowrap rounded-full bg-ink-100 px-2 py-0.5 text-xs font-medium text-ink-700 dark:bg-white/10 dark:text-white/80">{p.category}</span></td>
                  <td className="px-3 py-2.5 text-ink-600 dark:text-white/65">{p.collection || '—'}</td>
                  <td className="px-3 py-2.5 text-right">
                    <div className="flex items-center justify-end gap-2">
                      <span className="h-1.5 rounded-full bg-gradient-to-r from-brand-500 to-accent-500" style={{ width: Math.max(4, Math.round((p.units / max) * 70)) }} />
                      <span className="w-10 tabular-nums font-semibold text-ink-900 dark:text-white">{formatNumber(p.units)}</span>
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-ink-800 dark:text-white/85">{formatCurrency(p.value)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-ink-800 dark:text-white/85">{formatNumber(p.orders)}</td>
                  <td className="px-3 py-2.5"><SiteLink p={p} /></td>
                </tr>
              )),
            ];
          })}
        </tbody>
      </table>
    </div>
  );
}
