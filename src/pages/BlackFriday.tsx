import { useEffect, useMemo, useState } from 'react';
import {
  ShoppingBag, IndianRupee, Package, TrendingUp, Receipt, ShoppingCart, XCircle, Undo2, Loader2, Sparkles, Crown, MapPin, Building2,
  Factory, Gem, Layers, Tag, Radio, Wallet, Percent, Coins, BarChart3, Table2, Search, X, CalendarDays, PieChart as PieIcon, LineChart, Boxes, Image as ImageIcon,
  TrendingDown, PackageX, AlertTriangle,
} from 'lucide-react';

import { KPICard } from '@/components/KPICard';
import { ChartCard } from '@/components/ChartCard';
import { SkuGallery } from '@/components/SkuGallery';
import { ExportButton } from '@/components/ExportButton';
import { HBarChart } from '@/components/charts/HBarChart';
import { DonutChart } from '@/components/charts/DonutChart';
import { BarChart } from '@/components/charts/BarChart';
import { LineCompareChart } from '@/components/charts/LineCompareChart';
import { StackedDualBars } from '@/components/charts/StackedDualBars';
import { IndiaMap, type MapMetric, type MapRow } from '@/components/charts/IndiaMap';
import { formatCurrency, formatNumber } from '@/lib/format';
import { useExportTable, round } from '@/lib/excelExport';
import { chartClickHandler } from '@/lib/clickIntent';
import { getAllOrders, getSkuImage, shopifyImage, type GalleryItem, type SkuGalleryData } from '@/lib/analytics';
import type { GalleryWords } from '@/components/SkuGallery';
import { loadAbandoned, type AbandonedData } from '@/lib/abandoned';
import { useStock } from '@/lib/stock';
import { useSale, type SaleInfo } from '@/lib/sale';

// product name: the website title, else the name in the stock / order sheets, else the SKU
let stockNames: Map<string, { name: string }> | undefined;
const nameOf = (sku: string) => getSkuImage(sku)?.title || (stockNames?.get(sku)?.name !== sku ? stockNames?.get(sku)?.name : '') || sku;
import {
  BANDS, DIM_LABEL, buildCartRecs, buildRecs, collectionOf, brandOf, daysBetween, addDays, galleryOf, groupBy, pass, passCarts, sold, totals, usual, weekday, ymd,
  type BFFilters, type CartRec, type Dim, type Group, type Rec,
} from '@/lib/blackFriday';

// ---- the page's own colours: gold / purple / blue on black ----
const GOLD: [string, string] = ['#fde047', '#d97706'];
const PURPLE: [string, string] = ['#c084fc', '#7c3aed'];
const BLUE: [string, string] = ['#38bdf8', '#2563eb'];
const PALETTE = ['#facc15', '#a855f7', '#3b82f6', '#f59e0b', '#8b5cf6', '#06b6d4', '#eab308', '#6366f1', '#d946ef', '#0ea5e9', '#fbbf24', '#7c3aed'];
const BAND_COLORS = ['#1d4ed8', '#2563eb', '#3b82f6', '#6366f1', '#7c3aed', '#9333ea', '#a855f7', '#d97706', '#facc15'];
const MAP_METRICS: MapMetric[] = [
  { key: 'orders', label: 'Orders', topLabel: 'Most orders', format: 'number', ramp: 'violet' },
  { key: 'revenue', label: 'Revenue', topLabel: 'Top revenue', format: 'currency', ramp: 'amber' },
  { key: 'profit', label: 'Gross profit', topLabel: 'Top profit', format: 'currency', ramp: 'cyan' },
];

type Tab = 'overview' | 'profits' | 'low' | 'products';
const TABS: { key: Tab; label: string; icon: typeof Sparkles }[] = [
  { key: 'overview', label: 'Overview', icon: Sparkles }, { key: 'profits', label: 'Profits', icon: Coins }, { key: 'low', label: 'Low performing', icon: TrendingDown }, { key: 'products', label: 'Sale products', icon: Boxes },
];
const dayLabel = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
const longDay = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const pct = (a: number, b: number) => (b > 0 ? `${((a / b) * 100).toFixed(1)}%` : '—');
const LINE_STATUS: Record<Rec['status'], string> = { sold: 'Sold', cancelled: 'Cancelled', rto: 'RTO', returned: 'Returned' };
const ORDER_STATUS: Record<string, string> = {
  placed: 'Placed', pending: 'Pending', confirmed: 'Confirmed', in_transit: 'In transit', delivered: 'Delivered', rto: 'RTO', cancelled: 'Cancelled', returned: 'Returned',
};
const inr = (v: number) => (v < 0 ? `−${formatCurrency(-v)}` : formatCurrency(v));

/** Black Friday Sale — only the products of the sale file, only the sale days. */
export function BlackFriday() {
  const sale = useSale();
  const { data: stock } = useStock();
  stockNames = stock?.views.all.bySku;
  const [carts, setCarts] = useState<AbandonedData | null>(null);
  useEffect(() => { loadAbandoned().then(setCarts).catch(() => setCarts(null)); }, []);

  const [tab, setTab] = useState<Tab>('overview');
  const [f, setF] = useState<BFFilters>({});
  const [gallery, setGallery] = useState<{ title: string; value: string; data: SkuGalleryData; words?: Partial<GalleryWords>; note?: string } | null>(null);
  useEffect(() => { document.querySelector('main')?.scrollTo({ top: 0 }); }, [gallery, tab]);

  // only the actual sale days
  const today = ymd(new Date());
  const sDays = sale ? daysBetween(sale.start, sale.end).length : 4;
  const win = sale ? { start: sale.start, end: sale.end } : null;

  const all = useMemo(() => (sale?.loaded && win ? buildRecs(sale, win.start, win.end) : []), [sale, win?.start, win?.end]); // eslint-disable-line react-hooks/exhaustive-deps
  const allCarts = useMemo(() => (sale?.loaded && win ? buildCartRecs(sale, carts, win.start, win.end) : []), [sale, carts, win?.start, win?.end]); // eslint-disable-line react-hooks/exhaustive-deps

  // Export (every tab): the sale's orders line by line — order id, customer details and status
  const orderLines = useMemo(() => {
    const byId = new Map(getAllOrders().map((o) => [o.id, o]));
    return pass(all, f)
      .slice()
      .sort((x, y) => x.day.localeCompare(y.day) || x.orderId.localeCompare(y.orderId) || x.sku.localeCompare(y.sku))
      .map((r) => {
        const o = byId.get(r.orderId);
        const d = o?.details;
        const p = sale?.bySku.get(r.sku);
        return {
          'Order ID': r.orderId,
          'Order date': o ? new Date(o.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : r.day,
          Status: LINE_STATUS[r.status],
          'Order status': o ? ORDER_STATUS[o.status] ?? String(o.status) : '',
          'Final status': d?.finalStatus ?? '',
          'Delivery / RTO status': d?.deliveryRtoStatus ?? '',
          Reason: d?.reason ?? '',
          Customer: o?.customer ?? '',
          Phone: d?.phone ?? '',
          Email: d?.email ?? '',
          City: r.city, State: r.state, Pincode: d?.pincode ?? '',
          'Customer type': d?.customerType || (o ? (o.isRepeatCustomer ? 'Repeat' : 'New') : ''),
          Channel: r.channel, Payment: r.payment, AWB: d?.awb ?? '',
          SKU: r.sku, Product: nameOf(r.sku), Category: r.category, Collection: r.collection, Vendor: r.vendor,
          Pieces: r.qty, 'Sale MRP (₹)': round((p?.sale_mrp ?? 0) * r.qty), 'MRP value (₹)': round(r.mrpValue), 'Paid (₹)': round(r.amount),
          'Discount %': round(r.discount * 100, 1), 'Base cost (₹)': round(r.base), 'Gross profit (₹)': round(r.profit),
        };
      });
  }, [all, f, sale]);
  useExportTable(sale?.loaded ? orderLines : null, { title: 'Sale orders (order by order)' });

  const toggle = (dim: Dim, value: string) => setF((o) => (o[dim] === value ? { ...o, [dim]: undefined } : { ...o, [dim]: value }));
  const open = (dim: Dim, value: string) => {
    const g = { ...f, [dim]: value };
    setGallery({ title: DIM_LABEL[dim], value: dim === 'day' ? dayLabel(value) : value, data: galleryOf(sold(pass(all, g)), passCarts(allCarts, g)) });
  };
  const openAll = (title: string, value: string, rows: Rec[], cr: CartRec[] = []) => setGallery({ title, value, data: galleryOf(rows, cr) });

  if (!sale) {
    return <div className="bf-theme dark flex min-h-full flex-col items-center justify-center gap-3 py-24"><Loader2 className="h-9 w-9 animate-spin text-amber-400" /><p className="text-sm text-white/60">Loading the Black Friday Sale…</p></div>;
  }
  if (gallery) {
    return (
      <div className="bf-theme dark min-h-full px-3 py-4 sm:px-6 sm:py-6">
        <SkuGallery title={gallery.title} value={gallery.value} note={gallery.note ?? 'Black Friday Sale products only'} gallery={gallery.data} words={gallery.words}
          periodLabel={win ? `${longDay(win.start)} – ${longDay(win.end)}` : ''} onBack={() => setGallery(null)} backLabel="Back to Black Friday Sale" />
      </div>
    );
  }

  const status = today < sale.start ? `Starts in ${daysBetween(today, sale.start).length - 1} day${daysBetween(today, sale.start).length - 1 === 1 ? '' : 's'}`
    : today > sale.end ? 'Sale ended' : `Live · day ${daysBetween(sale.start, today).length} of ${sDays}`;
  const chips = (Object.entries(f) as [Dim, string][]).filter(([, v]) => v);

  return (
    <div className="bf-theme dark min-h-full px-3 py-4 sm:px-6 sm:py-6 space-y-4 sm:space-y-6">
      {/* header */}
      <div className="relative overflow-hidden rounded-3xl border border-amber-400/20 bg-gradient-to-br from-[#120d1f] via-[#07060b] to-[#0b1024] p-5 sm:p-6 animate-fade-in-up">
        <div className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-purple-600/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 left-1/3 h-56 w-56 rounded-full bg-blue-600/20 blur-3xl" />
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.3em] text-amber-300/80">Ritvaa · Online</p>
            <h1 className="font-display text-3xl font-black tracking-tight sm:text-4xl"><span className="bf-gold">BLACK FRIDAY SALE</span></h1>
            <p className="mt-1 text-sm text-white/60">
              {longDay(sale.start)} – {longDay(sale.end)} · {formatNumber(sale.products.length)} products on sale
              <span className={`ml-2 rounded-full px-2 py-0.5 text-[11px] font-bold ${today > sale.end ? 'bg-white/10 text-white/60' : today < sale.start ? 'bg-blue-500/20 text-sky-300' : 'bg-amber-400/20 text-amber-300'}`}>{status}</span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ExportButton pageName={`Black Friday Sale - ${TABS.find((t) => t.key === tab)?.label}`} notes={[win ? `${win.start} to ${win.end}` : '', 'Only the products of the Black Friday Sale file']} />
          </div>
        </div>
        {!sale.loaded && (
          <p className="relative mt-3 rounded-xl border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
            No sale product list loaded yet — put the Black Friday Sale Excel in the <b>Black Friday Sale</b> folder and run START_DASHBOARD.bat.
          </p>
        )}
        <div className="relative mt-4 flex flex-wrap gap-2">
          {TABS.map((t) => (
            <button key={t.key} onClick={() => setTab(t.key)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold transition-all ${tab === t.key ? 'bg-gradient-to-r from-amber-300 via-amber-400 to-amber-600 text-black shadow-[0_0_24px_-6px_rgba(250,204,21,0.7)]' : 'border border-white/10 bg-white/5 text-white/70 hover:border-amber-300/40 hover:text-white'}`}>
              <t.icon className="h-4 w-4" />{t.label}
            </button>
          ))}
        </div>
      </div>

      {chips.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {chips.map(([d, v]) => (
            <button key={d} onClick={() => setF((o) => ({ ...o, [d]: undefined }))} className="inline-flex items-center gap-1.5 rounded-full border border-amber-300/40 bg-amber-400/10 px-3 py-1 text-xs font-semibold text-amber-200 hover:bg-amber-400/20">
              {DIM_LABEL[d]}: {d === 'day' ? dayLabel(v) : v} <X className="h-3 w-3" />
            </button>
          ))}
          <button onClick={() => setF({})} className="text-xs font-semibold text-white/50 hover:text-white">Clear all</button>
        </div>
      )}

      {tab === 'overview' && win && <Overview sale={sale} all={all} carts={allCarts} f={f} win={win} toggle={toggle} open={open} openAll={openAll} stock={stock?.views.ho.bySku} />}
      {tab === 'profits' && win && <Profits sale={sale} all={all} f={f} win={win} toggle={toggle} open={open} />}
      {tab === 'low' && win && <LowPerforming sale={sale} all={all} carts={allCarts} f={f} win={win} toggle={toggle}
        stockHo={stock?.views.ho.bySku} stockStore={stock?.views.store.bySku} onGallery={(title, value, data) => setGallery({ title, value, data, words: STOCK_WORDS, note: 'low performing Black Friday Sale products · pieces still in stock' })} />}
      {tab === 'products' && win && <Products sale={sale} all={all} carts={allCarts} f={f} stockHo={stock?.views.ho.bySku} stockStore={stock?.views.store.bySku} onPhotos={openAll} />}
    </div>
  );
}

interface ViewProps {
  sale: SaleInfo; all: Rec[]; f: BFFilters; win: { start: string; end: string };
  toggle: (dim: Dim, value: string) => void; open: (dim: Dim, value: string) => void;
}
type StockMap = Map<string, { available: number }> | undefined;

/** Clickable top-N horizontal bars of one dimension. */
function DimBars({ rows, dim, metric, f, toggle, open, color, top = 10, format = 'currency', formatter }: {
  rows: Group[]; dim: Dim; metric: 'revenue' | 'orders' | 'profit' | 'pieces'; f: BFFilters; toggle: ViewProps['toggle']; open: ViewProps['open'];
  color: [string, string]; top?: number; format?: 'currency' | 'number'; formatter?: (v: number, i: number) => string;
}) {
  const list = [...rows].sort((a, b) => b[metric] - a[metric]).filter((r) => r[metric] !== 0).slice(0, top);
  if (!list.length) return <Empty />;
  return (
    <HBarChart data={list.map((r) => ({ label: r.label, value: r[metric] }))} valueFormat={format} gradientFrom={color[0]} gradientTo={color[1]}
      share={metric !== 'profit'} activeLabel={f[dim]} valueFormatter={formatter ? (v, i) => formatter(v, i) : undefined}
      onSelect={(i) => toggle(dim, list[i].label)} onOpen={(i) => open(dim, list[i].label)} />
  );
}

function DimDonut({ rows, dim, metric, f, toggle, open, center }: {
  rows: Group[]; dim: Dim; metric: 'revenue' | 'orders' | 'profit'; f: BFFilters; toggle: ViewProps['toggle']; open: ViewProps['open']; center: string;
}) {
  const list = [...rows].sort((a, b) => b[metric] - a[metric]).filter((r) => r[metric] > 0);
  if (!list.length) return <Empty />;
  return (
    <DonutChart data={list.map((r, i) => ({ label: r.label, value: r[metric], color: PALETTE[i % PALETTE.length] }))} centerLabel={center} centerValue={list.length}
      activeLabel={f[dim]} onSelect={(i) => toggle(dim, list[i].label)} onOpen={(i) => open(dim, list[i].label)} />
  );
}

function Empty({ text = 'No sale orders here yet.' }: { text?: string }) {
  return <p className="py-10 text-center text-sm text-white/45">{text}</p>;
}

/** Sale orders vs what the same products usually do on the same weekday (8 weeks before). */
function SaleVsUsual({ sale, all, f, win, toggle, open }: ViewProps) {
  const [by, setBy] = useState<'day' | 'category' | 'collection'>('day');
  const days = daysBetween(win.start, win.end);
  const data = useMemo(() => {
    if (by === 'day') {
      const u = usual(sale, win.start, f, 'all').get('all') ?? [0, 0, 0, 0, 0, 0, 0];
      const rows = sold(pass(all, f, 'day'));
      return {
        labels: days.map(dayLabel), keys: days,
        values: days.map((d) => new Set(rows.filter((r) => r.day === d).map((r) => r.orderId)).size),
        compare: days.map((d) => Math.round(u[weekday(d)] * 10) / 10),
      };
    }
    const rows = sold(pass(all, f, by));
    const groups = groupBy(rows, by).sort((a, b) => b.orders - a.orders).slice(0, 12);
    const u = usual(sale, win.start, f, by);
    const expDays = f.day ? [f.day] : days;          // same days as the sale line
    const exp = (g: string) => expDays.reduce((s, d) => s + (u.get(g)?.[weekday(d)] ?? 0), 0);
    const labels = [...new Set([...groups.map((g) => g.label), ...[...u.keys()].filter((k) => k !== '__days').sort((a, b) => exp(b) - exp(a)).slice(0, 12 - groups.length)])].slice(0, 12);
    return { labels, keys: labels, values: labels.map((l) => groups.find((g) => g.label === l)?.orders ?? 0), compare: labels.map((l) => Math.round(exp(l) * 10) / 10) };
  }, [by, sale, all, f, win.start, win.end]); // eslint-disable-line react-hooks/exhaustive-deps
  const sumV = data.values.reduce((s, v) => s + v, 0), sumC = data.compare.reduce((s, v) => s + v, 0);
  const lift = sumC > 0 ? ((sumV - sumC) / sumC) * 100 : null;
  return (
    <ChartCard title="Sale orders vs a usual day" icon={<LineChart className="h-5 w-5 text-amber-300" />}
      subtitle={`Line 1: orders of the sale products · Line 2: their average on the same weekday, 8 weeks before${lift !== null ? ` · ${lift >= 0 ? '+' : ''}${lift.toFixed(0)}% vs usual` : ''}`}
      actions={(
        <div className="flex rounded-lg border border-white/10 bg-white/5 p-0.5 text-[11px] font-semibold">
          {(['day', 'category', 'collection'] as const).map((k) => (
            <button key={k} onClick={() => setBy(k)} className={`rounded-md px-2.5 py-1 capitalize ${by === k ? 'bg-amber-400 text-black' : 'text-white/60 hover:text-white'}`}>{k}</button>
          ))}
        </div>
      )}>
      {data.labels.length ? (
        <LineCompareChart labels={data.labels} values={data.values} compare={data.compare} valueLabel="Black Friday orders" compareLabel="Usual (same weekday avg)"
          color="#facc15" compareColor="#a855f7" height={300}
          onSelect={(i) => toggle(by, data.keys[i])} onOpen={(i) => open(by, data.keys[i])} />
      ) : <Empty />}
    </ChartCard>
  );
}

function Overview({ sale, all, carts, f, win, toggle, open, openAll, stock }: ViewProps & { carts: CartRec[]; openAll: (t: string, v: string, r: Rec[], c?: CartRec[]) => void; stock: StockMap }) {
  const rows = useMemo(() => pass(all, f), [all, f]);
  const s = useMemo(() => sold(rows), [rows]);
  const t = totals(s);
  const cr = passCarts(carts, f);
  const canc = totals(rows.filter((r) => r.status === 'cancelled'));
  const rto = totals(rows.filter((r) => r.status === 'rto' || r.status === 'returned'));
  const days = daysBetween(win.start, win.end);
  const g = (dim: Dim) => groupBy(sold(pass(all, f, dim)), dim, passCarts(carts, f, dim));
  const byDay = useMemo(() => {
    const sr = sold(pass(all, f, 'day')), cc = passCarts(carts, f, 'day');
    return days.map((d) => ({
      label: dayLabel(d), key: d,
      orders: new Set(sr.filter((r) => r.day === d).map((r) => r.orderId)).size,
      abandoned: new Set(cc.filter((c) => c.day === d).map((c) => `${c.cartId}|${c.sku}`)).size,
      revenue: sr.filter((r) => r.day === d).reduce((a, r) => a + r.amount, 0),
    }));
  }, [all, carts, f, win.start, win.end]); // eslint-disable-line react-hooks/exhaustive-deps
  const skus = groupBy(s, 'sku', cr).filter((x) => x.pieces > 0).sort((a, b) => b.revenue - a.revenue || b.pieces - a.pieces);
  const top5 = [...skus].sort((a, b) => b.pieces - a.pieces || b.revenue - a.revenue).slice(0, 5);
  const mapRows = useMemo<MapRow[]>(() => {
    const m = new Map<string, MapRow>();
    for (const r of sold(pass(all, f, 'state'))) {
      const e = m.get(r.orderId) ?? { state: r.state, city: r.city, v: [1, 0, 0], base: 1 };
      e.v[1] += r.amount; e.v[2] += r.profit; m.set(r.orderId, e);
    }
    return [...m.values()];
  }, [all, f]);
  const key = JSON.stringify([f, win]);

  useExportTable(skus.map((x) => {
    const p = sale.bySku.get(x.label);
    return {
      SKU: x.label, Product: nameOf(x.label), Category: p?.category ?? '', Collection: p ? collectionOf(p) : '', Vendor: p?.vendor ?? '',
      'Sale MRP (₹)': round(p?.sale_mrp ?? 0), Pieces: x.pieces, Orders: x.orders, 'Revenue (₹)': round(x.revenue), 'Base cost (₹)': round(x.base),
      'Gross profit (₹)': round(x.profit), 'Margin %': x.revenue ? round((x.profit / x.revenue) * 100, 1) : '', 'Times abandoned': x.carts, 'Stock HO': stock?.get(x.label)?.available ?? '',
    };
  }), { title: 'Sale products sold' });

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <KPICard icon={ShoppingBag} label="Orders" value={t.orders} format="number" gradientFrom={PURPLE[0]} gradientTo={PURPLE[1]} sublabel={`${formatNumber(skus.length)} of ${formatNumber(sale.products.length)} products sold`} animateKey={key} />
        <KPICard icon={IndianRupee} label="Revenue" value={t.revenue} format="currency" compact gradientFrom={GOLD[0]} gradientTo={GOLD[1]} sublabel={`MRP value ${formatCurrency(t.mrpValue, true)}`} delay={0.04} animateKey={key} />
        <KPICard icon={Package} label="Pieces sold" value={t.pieces} format="number" gradientFrom={BLUE[0]} gradientTo={BLUE[1]} sublabel={`${t.orders ? (t.pieces / t.orders).toFixed(1) : 0} per order`} delay={0.08} animateKey={key} />
        <KPICard icon={TrendingUp} label="Gross profit" value={t.profit} format="currency" compact gradientFrom="#facc15" gradientTo="#a855f7" sublabel={`${pct(t.profit, t.revenue)} margin · revenue − base cost`} delay={0.12} animateKey={key} />
        <KPICard icon={Receipt} label="Avg order value" value={t.orders ? t.revenue / t.orders : 0} format="currency" gradientFrom="#a855f7" gradientTo="#3b82f6" sublabel="sale products only" delay={0.16} animateKey={key} />
        <KPICard icon={ShoppingCart} label="Times abandoned" value={new Set(cr.map((c) => `${c.cartId}|${c.sku}`)).size} format="number" gradientFrom="#38bdf8" gradientTo="#6366f1"
          sublabel={`${formatNumber(cr.reduce((a, c) => a + c.qty, 0))} pcs · ${formatCurrency(cr.reduce((a, c) => a + c.value, 0), true)} left in carts`} delay={0.2} animateKey={key} />
        <KPICard icon={XCircle} label="Cancelled" value={canc.orders} format="number" gradientFrom="#f43f5e" gradientTo="#a855f7" sublabel={`${formatCurrency(canc.revenue, true)} · ${formatNumber(canc.pieces)} pcs`} delay={0.24} animateKey={key} />
        <KPICard icon={Undo2} label="RTO & returns" value={rto.orders} format="number" gradientFrom="#fb7185" gradientTo="#d97706" sublabel={`${formatCurrency(rto.revenue, true)} · ${formatNumber(rto.pieces)} pcs`} delay={0.28} animateKey={key} />
      </div>

      <ChartCard title="Day by day: orders, times abandoned and revenue" icon={<CalendarDays className="h-5 w-5 text-amber-300" />}
        subtitle="Orders and times abandoned on the left axis · revenue on its own right axis · click a day to filter, double-click for its products">
        <StackedDualBars stacked={false} data={byDay.map((d) => ({ label: d.label, stack: [d.orders, d.abandoned], right: d.revenue }))}
          parts={[{ label: 'Orders', colors: PURPLE }, { label: 'Times abandoned', colors: BLUE }]} rightLabel="Revenue" rightColors={GOLD}
          activeLabel={f.day ? dayLabel(f.day) : undefined} onSelect={(i) => toggle('day', byDay[i].key)} onOpen={(i) => open('day', byDay[i].key)} />
      </ChartCard>

      <SaleVsUsual sale={sale} all={all} f={f} win={win} toggle={toggle} open={open} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3 sm:gap-6">
        <ChartCard title="Category" subtitle="Revenue · click to filter, double-click for photos" icon={<Gem className="h-5 w-5 text-amber-300" />}>
          <DimDonut rows={g('category')} dim="category" metric="revenue" f={f} toggle={toggle} open={open} center="categories" />
        </ChartCard>
        <ChartCard title="Collection" subtitle="Revenue · click to filter, double-click for photos" icon={<Layers className="h-5 w-5 text-purple-300" />} delay={0.04}>
          <DimDonut rows={g('collection')} dim="collection" metric="revenue" f={f} toggle={toggle} open={open} center="collections" />
        </ChartCard>
        <ChartCard title="Brand" subtitle="Revenue · click to filter, double-click for photos" icon={<Tag className="h-5 w-5 text-sky-300" />} delay={0.08}>
          <DimDonut rows={g('brand')} dim="brand" metric="revenue" f={f} toggle={toggle} open={open} center="brands" />
        </ChartCard>
        <ChartCard title="Channel" subtitle="Where the orders came from · click to filter, double-click for photos" icon={<Radio className="h-5 w-5 text-amber-300" />}>
          <DimDonut rows={g('channel')} dim="channel" metric="orders" f={f} toggle={toggle} open={open} center="channels" />
        </ChartCard>
        <ChartCard title="Payment" subtitle="Orders · COD / prepaid · click to filter, double-click for photos" icon={<Wallet className="h-5 w-5 text-purple-300" />} delay={0.04}>
          <DimDonut rows={g('payment')} dim="payment" metric="orders" f={f} toggle={toggle} open={open} center="modes" />
        </ChartCard>
        <ChartCard title="Category orders" subtitle="Orders · click to filter, double-click for photos" icon={<BarChart3 className="h-5 w-5 text-sky-300" />} delay={0.08}>
          <DimBars rows={g('category')} dim="category" metric="orders" format="number" f={f} toggle={toggle} open={open} color={BLUE} />
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 sm:gap-6">
        <ChartCard title="Top states" subtitle="Revenue · click to filter, double-click for photos" icon={<MapPin className="h-5 w-5 text-amber-300" />}>
          <DimBars rows={g('state')} dim="state" metric="revenue" f={f} toggle={toggle} open={open} color={GOLD} />
        </ChartCard>
        <ChartCard title="Top cities" subtitle="Revenue · click to filter, double-click for photos" icon={<Building2 className="h-5 w-5 text-purple-300" />} delay={0.04}>
          <DimBars rows={g('city')} dim="city" metric="revenue" f={f} toggle={toggle} open={open} color={PURPLE} />
        </ChartCard>
        <ChartCard title="Vendors" subtitle="Revenue · click to filter, double-click for photos" icon={<Factory className="h-5 w-5 text-sky-300" />}>
          <DimBars rows={g('vendor')} dim="vendor" metric="revenue" f={f} toggle={toggle} open={open} color={BLUE} />
        </ChartCard>
        <ChartCard title="Top 5 best products" subtitle="Most pieces sold · click to filter, double-click for photos" icon={<Crown className="h-5 w-5 text-amber-300" />} delay={0.04}>
          {top5.length ? (
            <div className="space-y-2">
              {top5.map((x, i) => {
                const img = getSkuImage(x.label);
                const p = sale.bySku.get(x.label);
                return (
                  <div key={x.label} role="button" tabIndex={0}
                    onClick={chartClickHandler(i, { onSelect: () => toggle('sku', x.label), onOpen: () => open('sku', x.label) })}
                    className={`flex cursor-pointer items-center gap-3 rounded-xl border p-2 transition-all hover:border-amber-300/50 ${f.sku === x.label ? 'border-amber-300/60 bg-amber-400/10' : 'border-white/10 bg-white/[0.03]'}`}>
                    <span className="bf-gold w-6 text-center text-lg font-black">{i + 1}</span>
                    <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-white/10">
                      {img?.image ? <img src={shopifyImage(img.image, 120)} alt="" className="h-full w-full object-cover" loading="lazy" onError={(e) => { e.currentTarget.style.display = 'none'; }} /> : <ImageIcon className="m-auto mt-3 h-6 w-6 text-white/25" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-white">{nameOf(x.label)}</p>
                      <p className="truncate text-[11px] text-white/50">{x.label} · {p?.category} · {p ? collectionOf(p) : ''}</p>
                    </div>
                    <div className="text-right text-xs">
                      <p className="font-bold text-amber-300">{formatNumber(x.pieces)} pcs</p>
                      <p className="text-white/60">{formatCurrency(x.revenue)}</p>
                      <p className="text-[10px] text-purple-300">profit {inr(x.profit)}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : <Empty />}
        </ChartCard>
      </div>

      <ChartCard title="Where the sale orders came from" subtitle="Click a state to filter, double-click for its products" icon={<MapPin className="h-5 w-5 text-amber-300" />}>
        {mapRows.length ? (
          <IndiaMap rows={mapRows} metrics={MAP_METRICS} selectedState={f.state} selectedCity={f.city} baseLabel="orders"
            onSelectState={(st) => toggle('state', st)} onOpenState={(st) => open('state', st)}
            onSelectCity={(c) => toggle('city', c)} onOpenCity={(c) => open('city', c)} onBack={() => toggle('state', f.state ?? '')} />
        ) : <Empty />}
      </ChartCard>

      <ChartCard title="Sale products sold" subtitle={`${formatNumber(skus.length)} products · most revenue first · double-click a row for its photo`} icon={<Table2 className="h-5 w-5 text-amber-300" />}>
        {skus.length ? (
          <div className="max-h-[560px] overflow-auto rounded-xl ring-1 ring-white/10">
            <table className="w-full min-w-[1000px] text-xs">
              <thead className="sticky top-0 bg-[#140f22] text-left text-[11px] uppercase tracking-wide text-amber-200/70">
                <tr>{['#', 'Product', 'Category', 'Collection', 'Vendor', 'Sale MRP', 'Pieces', 'Orders', 'Revenue', 'Gross profit', 'Margin', 'Abandoned', 'Stock HO'].map((h) => <th key={h} className="px-2.5 py-2">{h}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {skus.map((x, i) => {
                  const p = sale.bySku.get(x.label);
                  const img = getSkuImage(x.label);
                  return (
                    <tr key={x.label} className="cursor-pointer hover:bg-amber-400/5" onDoubleClick={() => openAll('Product', x.label, s.filter((r) => r.sku === x.label))}>
                      <td className="px-2.5 py-2 text-white/40">{i + 1}</td>
                      <td className="px-2.5 py-2"><p className="max-w-[260px] truncate font-semibold text-white">{nameOf(x.label)}</p><p className="font-mono text-[10px] text-white/45">{x.label}</p></td>
                      <td className="px-2.5 py-2 text-white/70">{p?.category}</td>
                      <td className="px-2.5 py-2 text-white/70">{p ? collectionOf(p) : ''}</td>
                      <td className="px-2.5 py-2 text-white/70">{p?.vendor}</td>
                      <td className="px-2.5 py-2 tabular-nums text-white/70">{p?.sale_mrp ? formatCurrency(p.sale_mrp) : '—'}</td>
                      <td className="px-2.5 py-2 font-bold tabular-nums text-amber-300">{formatNumber(x.pieces)}</td>
                      <td className="px-2.5 py-2 tabular-nums text-white/80">{formatNumber(x.orders)}</td>
                      <td className="px-2.5 py-2 tabular-nums text-white">{formatCurrency(x.revenue)}</td>
                      <td className={`px-2.5 py-2 tabular-nums font-semibold ${x.profit < 0 ? 'text-rose-400' : 'text-purple-300'}`}>{inr(x.profit)}</td>
                      <td className="px-2.5 py-2 tabular-nums text-white/70">{pct(x.profit, x.revenue)}</td>
                      <td className="px-2.5 py-2 tabular-nums text-sky-300">{x.carts || '—'}</td>
                      <td className="px-2.5 py-2 tabular-nums text-white/70">{stock?.get(x.label)?.available ?? '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : <Empty />}
      </ChartCard>
    </div>
  );
}

function Profits({ sale, all, f, win, toggle, open }: ViewProps) {
  const rows = useMemo(() => pass(all, f), [all, f]);
  const s = useMemo(() => sold(rows), [rows]);
  const t = totals(s);
  const canc = totals(rows.filter((r) => r.status === 'cancelled'));
  const rto = totals(rows.filter((r) => r.status === 'rto' || r.status === 'returned'));
  const g = (dim: Dim) => groupBy(sold(pass(all, f, dim)), dim);
  const margin = (list: Group[]) => (v: number, i: number) => `${inr(v)} · ${pct(list[i]?.profit ?? 0, list[i]?.revenue ?? 0)}`;
  const top = (list: Group[], n = 10) => [...list].sort((a, b) => b.profit - a.profit).slice(0, n);
  const cat = top(g('category')), coll = top(g('collection')), ven = top(g('vendor')), br = top(g('brand'));
  const bands = useMemo(() => {
    const gb = groupBy(sold(pass(all, f, 'band')), 'band');
    return BANDS.map((b) => gb.find((x) => x.label === b)).filter((x): x is Group => !!x && x.pieces > 0);
  }, [all, f]);
  const bandRev = bands.reduce((a, b) => a + b.revenue, 0), bandProfit = bands.reduce((a, b) => a + b.profit, 0);
  const days = daysBetween(win.start, win.end);
  const byDay = days.map((d) => ({ label: dayLabel(d), key: d, ...totals(sold(pass(all, f, 'day')).filter((r) => r.day === d)) }));
  const lost = groupBy(rows.filter((r) => r.status !== 'sold'), 'category').sort((a, b) => b.revenue - a.revenue);
  const statusSplit = [
    { label: 'Sold', value: t.revenue, color: '#facc15' }, { label: 'Cancelled', value: canc.revenue, color: '#a855f7' }, { label: 'RTO & returns', value: rto.revenue, color: '#3b82f6' },
  ].filter((x) => x.value > 0);
  const key = JSON.stringify([f, win, 'p']);

  useExportTable(bands.map((b) => ({
    Discount: b.label, Orders: b.orders, Pieces: b.pieces, 'Revenue (₹)': round(b.revenue), 'Share of revenue %': bandRev ? round((b.revenue / bandRev) * 100, 1) : 0,
    'Gross profit (₹)': round(b.profit), 'Share of profit %': bandProfit ? round((b.profit / bandProfit) * 100, 1) : 0, 'Margin %': b.revenue ? round((b.profit / b.revenue) * 100, 1) : 0,
  })), { title: 'Discount groups' });

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <KPICard icon={IndianRupee} label="Revenue" value={t.revenue} format="currency" compact gradientFrom={GOLD[0]} gradientTo={GOLD[1]} sublabel={`${formatNumber(t.orders)} orders · ${formatNumber(t.pieces)} pcs`} animateKey={key} />
        <KPICard icon={Coins} label="Base cost" value={t.base} format="currency" compact gradientFrom={BLUE[0]} gradientTo={BLUE[1]} sublabel="base cost × pieces sold" delay={0.04} animateKey={key} />
        <KPICard icon={TrendingUp} label="Gross profit" value={t.profit} format="currency" compact gradientFrom="#facc15" gradientTo="#a855f7" sublabel={`${pct(t.profit, t.revenue)} margin`} delay={0.08} animateKey={key} />
        <KPICard icon={Receipt} label="Profit per order" value={t.orders ? t.profit / t.orders : 0} format="currency" gradientFrom={PURPLE[0]} gradientTo={PURPLE[1]} sublabel={`${formatCurrency(t.pieces ? t.profit / t.pieces : 0)} per piece`} delay={0.12} animateKey={key} />
        <KPICard icon={Percent} label="Discount given" value={Math.max(0, t.mrpValue - t.revenue)} format="currency" compact gradientFrom="#a855f7" gradientTo="#3b82f6" sublabel={`${pct(t.mrpValue - t.revenue, t.mrpValue)} off the MRP`} delay={0.16} animateKey={key} />
        <KPICard icon={IndianRupee} label="Avg selling price" value={t.pieces ? t.revenue / t.pieces : 0} format="currency" gradientFrom="#38bdf8" gradientTo="#facc15" sublabel={`avg base ${formatCurrency(t.pieces ? t.base / t.pieces : 0)}`} delay={0.2} animateKey={key} />
        <KPICard icon={XCircle} label="Cancelled" value={canc.revenue} format="currency" compact gradientFrom="#f43f5e" gradientTo="#a855f7" sublabel={`${formatNumber(canc.orders)} orders · profit lost ${formatCurrency(Math.max(0, canc.profit), true)}`} delay={0.24} animateKey={key} />
        <KPICard icon={Undo2} label="RTO & returns" value={rto.revenue} format="currency" compact gradientFrom="#fb7185" gradientTo="#d97706" sublabel={`${formatNumber(rto.orders)} orders · profit lost ${formatCurrency(Math.max(0, rto.profit), true)}`} delay={0.28} animateKey={key} />
      </div>

      <SaleVsUsual sale={sale} all={all} f={f} win={win} toggle={toggle} open={open} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 sm:gap-6">
        <ChartCard title="Gross profit by category" subtitle="Profit · margin % · click to filter, double-click for photos" icon={<Gem className="h-5 w-5 text-amber-300" />}>
          <DimBars rows={cat} dim="category" metric="profit" f={f} toggle={toggle} open={open} color={GOLD} formatter={margin(cat)} />
        </ChartCard>
        <ChartCard title="Gross profit by collection" subtitle="Profit · margin % · click to filter, double-click for photos" icon={<Layers className="h-5 w-5 text-purple-300" />} delay={0.04}>
          <DimBars rows={coll} dim="collection" metric="profit" f={f} toggle={toggle} open={open} color={PURPLE} formatter={margin(coll)} />
        </ChartCard>
        <ChartCard title="Gross profit by vendor" subtitle="Profit · margin % · click to filter, double-click for photos" icon={<Factory className="h-5 w-5 text-sky-300" />}>
          <DimBars rows={ven} dim="vendor" metric="profit" f={f} toggle={toggle} open={open} color={BLUE} formatter={margin(ven)} />
        </ChartCard>
        <ChartCard title="Gross profit by brand" subtitle="Profit · click to filter, double-click for photos" icon={<Tag className="h-5 w-5 text-amber-300" />} delay={0.04}>
          <DimDonut rows={br} dim="brand" metric="profit" f={f} toggle={toggle} open={open} center="brands" />
        </ChartCard>
      </div>

      <ChartCard title="Discount groups" subtitle="How much off the MRP each piece was bought at · orders, revenue, share and profit · click to filter, double-click for photos" icon={<PieIcon className="h-5 w-5 text-amber-300" />}>
        {bands.length ? (
          <div className="grid grid-cols-1 items-center gap-6 lg:grid-cols-[320px_1fr]">
            <DonutChart data={bands.map((b) => ({ label: b.label, value: b.revenue, color: BAND_COLORS[BANDS.indexOf(b.label)] }))} centerLabel="groups" centerValue={bands.length}
              activeLabel={f.band} onSelect={(i) => toggle('band', bands[i].label)} onOpen={(i) => open('band', bands[i].label)} />
            <div className="overflow-x-auto rounded-xl ring-1 ring-white/10">
              <table className="w-full min-w-[560px] text-xs">
                <thead className="bg-[#140f22] text-left text-[11px] uppercase tracking-wide text-amber-200/70">
                  <tr>{['Discount', 'Orders', 'Pieces', 'Revenue', 'Share', 'Gross profit', 'Profit share', 'Margin'].map((h) => <th key={h} className="px-2.5 py-2">{h}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {bands.map((b, i) => (
                    <tr key={b.label} onClick={chartClickHandler(i, { onSelect: () => toggle('band', b.label), onOpen: () => open('band', b.label) })}
                      className={`cursor-pointer hover:bg-amber-400/5 ${f.band === b.label ? 'bg-amber-400/10' : ''}`}>
                      <td className="px-2.5 py-2 font-semibold text-white"><span className="mr-2 inline-block h-2.5 w-2.5 rounded-sm" style={{ background: BAND_COLORS[BANDS.indexOf(b.label)] }} />{b.label}</td>
                      <td className="px-2.5 py-2 tabular-nums text-white/80">{formatNumber(b.orders)}</td>
                      <td className="px-2.5 py-2 tabular-nums text-white/80">{formatNumber(b.pieces)}</td>
                      <td className="px-2.5 py-2 tabular-nums text-white">{formatCurrency(b.revenue)}</td>
                      <td className="px-2.5 py-2 tabular-nums text-amber-300">{pct(b.revenue, bandRev)}</td>
                      <td className={`px-2.5 py-2 tabular-nums ${b.profit < 0 ? 'text-rose-400' : 'text-purple-300'}`}>{inr(b.profit)}</td>
                      <td className="px-2.5 py-2 tabular-nums text-purple-300">{pct(b.profit, bandProfit)}</td>
                      <td className="px-2.5 py-2 tabular-nums text-white/70">{pct(b.profit, b.revenue)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : <Empty />}
      </ChartCard>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3 sm:gap-6">
        <ChartCard className="lg:col-span-2" title="Gross profit day by day" subtitle="Click a day to filter, double-click for its products" icon={<CalendarDays className="h-5 w-5 text-amber-300" />}>
          <BarChart data={byDay.map((d) => ({ label: d.label, value: Math.round(d.profit) }))} valueFormat="currency" gradientFrom={GOLD[0]} gradientTo={PURPLE[1]} height={260}
            activeLabel={f.day ? dayLabel(f.day) : undefined} onSelect={(i) => toggle('day', byDay[i].key)} onOpen={(i) => open('day', byDay[i].key)} />
        </ChartCard>
        <ChartCard title="Sold vs cancelled vs RTO" subtitle="Revenue of the sale products" icon={<PieIcon className="h-5 w-5 text-purple-300" />} delay={0.04}>
          {statusSplit.length ? <DonutChart data={statusSplit} centerLabel="revenue" compactLegend /> : <Empty />}
        </ChartCard>
      </div>

      <ChartCard title="Cancelled and RTO by category" subtitle="Revenue that did not stay · click to filter, double-click for photos" icon={<XCircle className="h-5 w-5 text-rose-300" />}>
        {lost.length ? (
          <HBarChart data={lost.slice(0, 10).map((x) => ({ label: x.label, value: x.revenue }))} valueFormat="currency" gradientFrom="#a855f7" gradientTo="#3b82f6"
            valueFormatter={(v, i) => `${formatCurrency(v)} · ${formatNumber(lost[i].orders)} orders`} activeLabel={f.category}
            onSelect={(i) => toggle('category', lost[i].label)} onOpen={(i) => open('category', lost[i].label)} />
        ) : <Empty text="No cancelled or RTO sale orders." />}
      </ChartCard>
    </div>
  );
}

function Products({ sale, all, carts, f, stockHo, stockStore, onPhotos }: {
  sale: SaleInfo; all: Rec[]; carts: CartRec[]; f: BFFilters; stockHo: StockMap; stockStore: StockMap;
  onPhotos: (t: string, v: string, r: Rec[], c?: CartRec[]) => void;
}) {
  const [q, setQ] = useState('');
  const [only, setOnly] = useState<'all' | 'sold' | 'unsold' | 'carts'>('all');
  const [sort, setSort] = useState<'revenue' | 'pieces' | 'profit' | 'carts' | 'stock' | 'discount'>('revenue');
  const bySku = useMemo(() => new Map(groupBy(sold(pass(all, f)), 'sku', passCarts(carts, f)).map((g) => [g.label, g])), [all, carts, f]);
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return sale.products.map((p) => {
      const g = bySku.get(p.sku);
      const name = nameOf(p.sku);
      return { p, g, name, coll: collectionOf(p), brand: brandOf(p), stock: (stockHo?.get(p.sku)?.available ?? 0) + (stockStore?.get(p.sku)?.available ?? 0) };
    }).filter((x) => (!f.category || x.p.category === f.category) && (!f.collection || x.coll === f.collection) && (!f.brand || x.brand === f.brand)
      && (!f.vendor || x.p.vendor === f.vendor) && (!f.sku || x.p.sku === f.sku)
      && (only === 'all' || (only === 'sold' ? (x.g?.pieces ?? 0) > 0 : only === 'unsold' ? !(x.g?.pieces) : (x.g?.carts ?? 0) > 0))
      && (!needle || x.p.sku.toLowerCase().includes(needle) || x.name.toLowerCase().includes(needle)))
      .sort((a, b) => {
        const v = (x: typeof a) => sort === 'stock' ? x.stock : sort === 'discount' ? x.p.discount_pct ?? 0 : sort === 'carts' ? x.g?.carts ?? 0 : (x.g?.[sort] ?? 0);
        return v(b) - v(a) || a.p.sku.localeCompare(b.p.sku);
      });
  }, [sale, bySku, q, only, sort, f, stockHo, stockStore]);
  const soldCount = sale.products.filter((p) => (bySku.get(p.sku)?.pieces ?? 0) > 0).length;

  useExportTable(list.map((x) => ({
    SKU: x.p.sku, Product: x.name, Brand: x.brand, Category: x.p.category ?? '', Collection: x.coll, Vendor: x.p.vendor ?? '',
    'Base cost (₹)': round(x.p.base_cost ?? 0), 'Current MRP (₹)': round(x.p.mrp ?? 0), 'Sale MRP (₹)': round(x.p.sale_mrp ?? 0),
    'Discount %': round((x.p.discount_pct ?? 0) * 100, 1), 'Pieces sold': x.g?.pieces ?? 0, Orders: x.g?.orders ?? 0, 'Revenue (₹)': round(x.g?.revenue ?? 0),
    'Gross profit (₹)': round(x.g?.profit ?? 0), 'Times abandoned': x.g?.carts ?? 0, 'Stock (HO + Store)': x.stock,
  })), { title: 'Black Friday Sale products' });

  return (
    <ChartCard title="All Black Friday Sale products" icon={<Boxes className="h-5 w-5 text-amber-300" />}
      subtitle={`${formatNumber(sale.products.length)} products in the sale file · ${formatNumber(soldCount)} sold · double-click a row for its photo`}
      actions={(
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/40" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="SKU or name…" className="w-44 rounded-lg border border-white/10 bg-white/5 py-1.5 pl-8 pr-2 text-xs text-white placeholder:text-white/35 focus:outline-none focus:ring-2 focus:ring-amber-400/50" />
          </div>
          <div className="flex rounded-lg border border-white/10 bg-white/5 p-0.5 text-[11px] font-semibold">
            {([['all', 'All'], ['sold', 'Sold'], ['unsold', 'Not sold'], ['carts', 'Abandoned']] as const).map(([k, l]) => (
              <button key={k} onClick={() => setOnly(k)} className={`rounded-md px-2.5 py-1 ${only === k ? 'bg-amber-400 text-black' : 'text-white/60 hover:text-white'}`}>{l}</button>
            ))}
          </div>
        </div>
      )}>
      <div className="max-h-[70vh] overflow-auto rounded-xl ring-1 ring-white/10">
        <table className="w-full min-w-[1150px] text-xs">
          <thead className="sticky top-0 z-10 bg-[#140f22] text-left text-[11px] uppercase tracking-wide text-amber-200/70">
            <tr>
              <th className="px-2.5 py-2">Product</th><th className="px-2.5 py-2">Category</th><th className="px-2.5 py-2">Collection</th><th className="px-2.5 py-2">Vendor</th>
              <th className="px-2.5 py-2">Base</th><th className="px-2.5 py-2">MRP → sale</th>
              {([['discount', 'Off'], ['pieces', 'Sold'], ['revenue', 'Revenue'], ['profit', 'Profit'], ['carts', 'Abandoned'], ['stock', 'Stock']] as const).map(([k, l]) => (
                <th key={k} className="px-2.5 py-2"><button onClick={() => setSort(k)} className={sort === k ? 'text-amber-300' : 'hover:text-white'}>{l}{sort === k ? ' ↓' : ''}</button></th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {list.map((x) => {
              const img = getSkuImage(x.p.sku);
              return (
                <tr key={x.p.sku} className="cursor-pointer hover:bg-amber-400/5" onDoubleClick={() => onPhotos('Product', x.p.sku, sold(all).filter((r) => r.sku === x.p.sku), carts.filter((c) => c.sku === x.p.sku))}>
                  <td className="px-2.5 py-2">
                    <div className="flex items-center gap-2.5">
                      <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-white/10">{img?.image ? <img src={shopifyImage(img.image, 120)} alt="" loading="lazy" className="h-full w-full object-cover" onError={(e) => { e.currentTarget.style.display = 'none'; }} /> : <ImageIcon className="m-auto mt-2.5 h-5 w-5 text-white/25" />}</div>
                      <div className="min-w-0"><p className="max-w-[220px] truncate font-semibold text-white">{x.name}</p><p className="font-mono text-[10px] text-white/45">{x.p.sku}</p></div>
                    </div>
                  </td>
                  <td className="px-2.5 py-2 text-white/70">{x.p.category}</td>
                  <td className="px-2.5 py-2 text-white/70">{x.coll}</td>
                  <td className="px-2.5 py-2 text-white/70">{x.p.vendor}</td>
                  <td className="px-2.5 py-2 tabular-nums text-white/70">{x.p.base_cost != null ? formatCurrency(x.p.base_cost) : '—'}</td>
                  <td className="px-2.5 py-2 tabular-nums"><span className="text-white/40 line-through">{x.p.mrp ? formatCurrency(x.p.mrp) : '—'}</span> <span className="font-semibold text-amber-300">{x.p.sale_mrp ? formatCurrency(x.p.sale_mrp) : '—'}</span></td>
                  <td className="px-2.5 py-2 tabular-nums text-purple-300">{x.p.discount_pct != null ? `${Math.round(x.p.discount_pct * 100)}%` : '—'}</td>
                  <td className="px-2.5 py-2 font-bold tabular-nums text-amber-300">{x.g?.pieces ? formatNumber(x.g.pieces) : <span className="font-normal text-white/30">—</span>}</td>
                  <td className="px-2.5 py-2 tabular-nums text-white">{x.g?.revenue ? formatCurrency(x.g.revenue) : '—'}</td>
                  <td className={`px-2.5 py-2 tabular-nums ${(x.g?.profit ?? 0) < 0 ? 'text-rose-400' : 'text-purple-300'}`}>{x.g?.pieces ? inr(x.g.profit) : '—'}</td>
                  <td className="px-2.5 py-2 tabular-nums text-sky-300">{x.g?.carts || '—'}</td>
                  <td className={`px-2.5 py-2 tabular-nums ${x.stock ? 'text-white/80' : 'text-rose-400'}`}>{x.stock}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!list.length && <Empty text="No product matches." />}
      </div>
    </ChartCard>
  );
}

// ---------------------------------------------------------------------------
// Low performing: sale products that sold little even with the discount
// ---------------------------------------------------------------------------
const STOCK_WORDS: Partial<GalleryWords> = { units: 'Pieces in stock', value: 'Stock value (sale price)', most: 'Most stock', tag: 'in stock', one: 'time abandoned', many: 'times abandoned', last: 'sale', lastColumn: 'Sale days' };
type LowReason = 'none' | 'carted' | 'below' | 'out';
const REASON: Record<LowReason, { label: string; cls: string }> = {
  none: { label: 'Not sold at all', cls: 'bg-rose-500/15 text-rose-300' },
  carted: { label: 'Carted, not bought', cls: 'bg-sky-500/15 text-sky-300' },
  below: { label: 'Sold less than usual', cls: 'bg-amber-500/15 text-amber-300' },
  out: { label: 'Out of stock', cls: 'bg-white/10 text-white/50' },
};
const OFFER_BANDS = ['Up to 10% off', '10–20% off', '20–30% off', '30–39% off', '40% off +'];
const offerBand = (pct: number | null) => { const p = (pct ?? 0) * 100; return p >= 39.5 ? OFFER_BANDS[4] : p >= 30 ? OFFER_BANDS[3] : p >= 20 ? OFFER_BANDS[2] : p >= 10 ? OFFER_BANDS[1] : OFFER_BANDS[0]; };

function LowPerforming({ sale, all, carts, f, win, toggle, stockHo, stockStore, onGallery }: {
  sale: SaleInfo; all: Rec[]; carts: CartRec[]; f: BFFilters; win: { start: string; end: string }; toggle: ViewProps['toggle'];
  stockHo: StockMap; stockStore: StockMap; onGallery: (title: string, value: string, data: SkuGalleryData) => void;
}) {
  const [show, setShow] = useState<'low' | LowReason>('low');
  const [offer, setOffer] = useState<string | null>(null);
  const saleDays = daysBetween(win.start, win.end).length;
  // usual pieces per SKU: the 8 weeks before the sale (days with order data), scaled to the sale days
  const usualPcs = useMemo(() => {
    const firstData = getAllOrders().reduce((m, o) => { const d = ymd(new Date(o.date)); return !m || d < m ? d : m; }, '');
    const from = [addDays(win.start, -56), firstData].filter(Boolean).sort().pop()!;
    const to = addDays(win.start, -1);
    const days = from <= to ? daysBetween(from, to).length : 0;
    const m = new Map<string, number>();
    if (days) for (const r of sold(buildRecs(sale, from, to))) m.set(r.sku, (m.get(r.sku) ?? 0) + r.qty);
    return { m, days };
  }, [sale, win.start]);
  const soldBy = useMemo(() => new Map(groupBy(sold(pass(all, f)), 'sku', passCarts(carts, f)).map((g) => [g.label, g])), [all, carts, f]);

  const rows = useMemo(() => sale.products.map((p) => {
    const g = soldBy.get(p.sku);
    const stockPcs = (stockHo?.get(p.sku)?.available ?? 0) + (stockStore?.get(p.sku)?.available ?? 0);
    const pcs = g?.pieces ?? 0;
    const expected = usualPcs.days ? ((usualPcs.m.get(p.sku) ?? 0) / usualPcs.days) * saleDays : 0;
    const timesCarted = g?.carts ?? 0;
    const reason: LowReason | null = stockPcs <= 0 && pcs === 0 ? 'out'
      : pcs === 0 ? (timesCarted > 0 ? 'carted' : 'none')
      : pcs < expected ? 'below' : null;
    return { p, g, pcs, expected, timesCarted, stockPcs, stockValue: stockPcs * (p.sale_mrp ?? p.mrp ?? 0), reason,
      coll: collectionOf(p), brand: brandOf(p), offer: offerBand(p.discount_pct), name: nameOf(p.sku) };
  }), [sale, soldBy, usualPcs, saleDays, stockHo, stockStore]);

  // product filters of the page (category / collection / brand / vendor / product) + the offer chart
  const inScope = (x: typeof rows[number], skip?: 'category' | 'collection' | 'vendor' | 'offer') =>
    (!f.category || skip === 'category' || x.p.category === f.category) && (!f.collection || skip === 'collection' || x.coll === f.collection)
    && (!f.brand || x.brand === f.brand) && (!f.vendor || skip === 'vendor' || x.p.vendor === f.vendor) && (!f.sku || x.p.sku === f.sku)
    && (!offer || skip === 'offer' || x.offer === offer);
  const scoped = rows.filter((x) => inScope(x));
  const low = scoped.filter((x) => x.reason && x.reason !== 'out');
  const list = scoped.filter((x) => (show === 'low' ? x.reason && x.reason !== 'out' : x.reason === show))
    .sort((a, b) => b.stockValue - a.stockValue || (b.p.discount_pct ?? 0) - (a.p.discount_pct ?? 0) || a.p.sku.localeCompare(b.p.sku));
  const cnt = (r: LowReason) => scoped.filter((x) => x.reason === r).length;
  const soldProducts = scoped.filter((x) => x.pcs > 0).length;
  const lowStockValue = low.reduce((a, x) => a + x.stockValue, 0);
  const avgOffLow = low.length ? low.reduce((a, x) => a + (x.p.discount_pct ?? 0), 0) / low.length : 0;

  const gallery = (items: typeof rows): SkuGalleryData => {
    const gi: GalleryItem[] = items.map((x) => {
      const img = getSkuImage(x.p.sku);
      return { sku: x.p.sku, name: x.name, vendor: x.p.vendor ?? '', gender: '', onlineTitle: img?.title || null, category: x.p.category ?? 'Other', collection: x.coll,
        qty: x.stockPcs, revenue: x.stockValue, orders: x.timesCarted, lastSold: '', image: img?.image || null, productUrl: img?.url || null };
    }).sort((a, b) => b.revenue - a.revenue);
    return { items: gi, totalQty: gi.reduce((a, i) => a + i.qty, 0), totalRevenue: gi.reduce((a, i) => a + i.revenue, 0), imagesFound: gi.filter((i) => i.image).length };
  };
  const lowOf = (keep: (x: typeof rows[number]) => boolean, skip?: 'category' | 'collection' | 'vendor' | 'offer') =>
    rows.filter((x) => inScope(x, skip) && x.reason && x.reason !== 'out' && keep(x));

  // sell-through per offer: % of the products of that discount that sold at least one piece
  const offers = OFFER_BANDS.map((b) => {
    const inB = rows.filter((x) => inScope(x, 'offer') && x.offer === b && x.reason !== 'out');
    return { label: b, total: inB.length, sold: inB.filter((x) => x.pcs > 0).length };
  }).filter((o) => o.total > 0);
  const byDim = (dim: 'category' | 'collection' | 'vendor') => {
    const m = new Map<string, { label: string; value: number; stock: number }>();
    for (const x of lowOf(() => true, dim)) {
      const k = dim === 'category' ? x.p.category ?? 'Other' : dim === 'collection' ? x.coll : x.p.vendor ?? 'Not specified';
      const e = m.get(k) ?? { label: k, value: 0, stock: 0 };
      e.value += 1; e.stock += x.stockValue; m.set(k, e);
    }
    return [...m.values()].sort((a, b) => b.value - a.value || b.stock - a.stock);
  };
  const cats = byDim('category'), colls = byDim('collection'), vens = byDim('vendor').slice(0, 10);
  const keyOfDim = (x: typeof rows[number], dim: 'category' | 'collection' | 'vendor') => (dim === 'category' ? x.p.category ?? 'Other' : dim === 'collection' ? x.coll : x.p.vendor ?? 'Not specified');
  const openDim = (dim: 'category' | 'collection' | 'vendor', v: string) => onGallery(DIM_LABEL[dim], v, gallery(lowOf((x) => keyOfDim(x, dim) === v, dim)));
  const key = JSON.stringify([f, offer, win]);

  useExportTable(list.map((x) => ({
    SKU: x.p.sku, Product: x.name, Category: x.p.category ?? '', Collection: x.coll, Vendor: x.p.vendor ?? '', 'Discount %': round((x.p.discount_pct ?? 0) * 100, 1),
    'Sale MRP (₹)': round(x.p.sale_mrp ?? 0), 'Pieces sold in sale': x.pcs, 'Usual pieces (same no. of days)': round(x.expected, 1), 'Times abandoned': x.timesCarted,
    'Stock (HO + Store)': x.stockPcs, 'Stock value at sale price (₹)': round(x.stockValue), Reason: x.reason ? REASON[x.reason].label : '',
  })), { title: 'Low performing sale products' });

  return (
    <div className="space-y-4 sm:space-y-6">
      <p className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white/60">
        Products of the sale that sold little <b className="text-amber-300">even with the discount</b>: not sold at all, added to carts but not bought, or sold fewer pieces than they usually sell in {saleDays} days
        (average of the {usualPcs.days ? `${usualPcs.days} days` : '8 weeks'} before). Out-of-stock products are kept apart — they could not sell.
      </p>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <KPICard icon={TrendingDown} label="Low performing" value={low.length} format="number" gradientFrom="#f43f5e" gradientTo="#a855f7" sublabel={`of ${formatNumber(scoped.length)} sale products · avg ${Math.round(avgOffLow * 100)}% off`} animateKey={key}
          onSelect={() => setShow('low')} active={show === 'low'} />
        <KPICard icon={PackageX} label="Not sold at all" value={cnt('none')} format="number" gradientFrom="#fb7185" gradientTo="#d97706" sublabel="in stock, no order, no cart" delay={0.04} animateKey={key}
          onSelect={() => setShow(show === 'none' ? 'low' : 'none')} active={show === 'none'} />
        <KPICard icon={ShoppingCart} label="Carted, not bought" value={cnt('carted')} format="number" gradientFrom="#38bdf8" gradientTo="#6366f1" sublabel="interest but no order" delay={0.08} animateKey={key}
          onSelect={() => setShow(show === 'carted' ? 'low' : 'carted')} active={show === 'carted'} />
        <KPICard icon={AlertTriangle} label="Sold less than usual" value={cnt('below')} format="number" gradientFrom="#facc15" gradientTo="#d97706" sublabel="fewer pieces than usual for these days" delay={0.12} animateKey={key}
          onSelect={() => setShow(show === 'below' ? 'low' : 'below')} active={show === 'below'} />
        <KPICard icon={Coins} label="Stock stuck" value={lowStockValue} format="currency" compact gradientFrom={GOLD[0]} gradientTo={PURPLE[1]} sublabel={`${formatNumber(low.reduce((a, x) => a + x.stockPcs, 0))} pcs of low performers · at sale price`} delay={0.16} animateKey={key} />
        <KPICard icon={Percent} label="Sell-through" value={scoped.length ? (soldProducts / scoped.length) * 100 : 0} format="percent" gradientFrom={BLUE[0]} gradientTo={BLUE[1]} sublabel={`${formatNumber(soldProducts)} of ${formatNumber(scoped.length)} products sold ≥ 1 piece`} delay={0.2} animateKey={key} />
        <KPICard icon={PackageX} label="Out of stock" value={cnt('out')} format="number" gradientFrom="#64748b" gradientTo="#334155" sublabel="not counted as low — nothing to sell" delay={0.24} animateKey={key}
          onSelect={() => setShow(show === 'out' ? 'low' : 'out')} active={show === 'out'} />
        <KPICard icon={IndianRupee} label="Products sold" value={soldProducts} format="number" gradientFrom="#a855f7" gradientTo="#3b82f6" sublabel="sold at least one piece in the sale" delay={0.28} animateKey={key} />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 sm:gap-6">
        <ChartCard title="Did a bigger discount sell more?" subtitle="% of products of each discount that sold at least one piece · click to filter, double-click for the low performers" icon={<Percent className="h-5 w-5 text-amber-300" />}>
          {offers.length ? (
            <HBarChart data={offers.map((o) => ({ label: o.label, value: Math.round((o.sold / o.total) * 1000) / 10 }))} valueFormat="number" max={100}
              gradientFrom={GOLD[0]} gradientTo={PURPLE[1]} valueFormatter={(v, i) => `${v}% · ${offers[i].sold} of ${offers[i].total}`} activeLabel={offer ?? undefined}
              onSelect={(i) => setOffer((o) => (o === offers[i].label ? null : offers[i].label))}
              onOpen={(i) => onGallery('Discount', offers[i].label, gallery(lowOf((x) => x.offer === offers[i].label, 'offer')))} />
          ) : <Empty />}
        </ChartCard>
        <ChartCard title="Low performers by category" subtitle="Number of products · click to filter, double-click for photos" icon={<Gem className="h-5 w-5 text-rose-300" />} delay={0.04}>
          {cats.length ? (
            <HBarChart data={cats.slice(0, 12).map((c) => ({ label: c.label, value: c.value }))} valueFormat="number" gradientFrom="#fb7185" gradientTo="#a855f7"
              valueFormatter={(v, i) => `${v} · ${formatCurrency(cats[i].stock, true)} stock`} activeLabel={f.category}
              onSelect={(i) => toggle('category', cats[i].label)} onOpen={(i) => openDim('category', cats[i].label)} />
          ) : <Empty text="No low performers." />}
        </ChartCard>
        <ChartCard title="Low performers by collection" subtitle="Number of products · click to filter, double-click for photos" icon={<Layers className="h-5 w-5 text-purple-300" />}>
          {colls.length ? (
            <DonutChart data={colls.map((c, i) => ({ label: c.label, value: c.value, color: PALETTE[i % PALETTE.length] }))} centerLabel="products" activeLabel={f.collection}
              onSelect={(i) => toggle('collection', colls[i].label)} onOpen={(i) => openDim('collection', colls[i].label)} />
          ) : <Empty text="No low performers." />}
        </ChartCard>
        <ChartCard title="Low performers by vendor" subtitle="Number of products · top 10 · click to filter, double-click for photos" icon={<Factory className="h-5 w-5 text-sky-300" />} delay={0.04}>
          {vens.length ? (
            <HBarChart data={vens.map((c) => ({ label: c.label, value: c.value }))} valueFormat="number" gradientFrom={BLUE[0]} gradientTo={BLUE[1]}
              valueFormatter={(v, i) => `${v} · ${formatCurrency(vens[i].stock, true)} stock`} activeLabel={f.vendor}
              onSelect={(i) => toggle('vendor', vens[i].label)} onOpen={(i) => openDim('vendor', vens[i].label)} />
          ) : <Empty text="No low performers." />}
        </ChartCard>
      </div>

      <ChartCard title={show === 'low' ? 'Low performing products' : REASON[show].label}
        subtitle={`${formatNumber(list.length)} products${offer ? ` · ${offer}` : ''} · most stock value first · double-click a row for its photo`} icon={<TrendingDown className="h-5 w-5 text-rose-300" />}
        actions={(
          <div className="flex flex-wrap rounded-lg border border-white/10 bg-white/5 p-0.5 text-[11px] font-semibold">
            {(['low', 'none', 'carted', 'below', 'out'] as const).map((k) => (
              <button key={k} onClick={() => setShow(k)} className={`rounded-md px-2.5 py-1 ${show === k ? 'bg-amber-400 text-black' : 'text-white/60 hover:text-white'}`}>{k === 'low' ? 'All low' : REASON[k].label}</button>
            ))}
          </div>
        )}>
        {list.length ? (
          <div className="max-h-[70vh] overflow-auto rounded-xl ring-1 ring-white/10">
            <table className="w-full min-w-[1100px] text-xs">
              <thead className="sticky top-0 z-10 bg-[#140f22] text-left text-[11px] uppercase tracking-wide text-amber-200/70">
                <tr>{['Product', 'Category', 'Collection', 'Vendor', 'Off', 'Sale price', 'Sold in sale', 'Usual', 'Abandoned', 'Stock', 'Stock value', 'Why low'].map((h) => <th key={h} className="px-2.5 py-2">{h}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {list.map((x) => {
                  const img = getSkuImage(x.p.sku);
                  return (
                    <tr key={x.p.sku} className="cursor-pointer hover:bg-amber-400/5" onDoubleClick={() => onGallery('Product', x.p.sku, gallery([x]))}>
                      <td className="px-2.5 py-2">
                        <div className="flex items-center gap-2.5">
                          <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-white/10">{img?.image ? <img src={shopifyImage(img.image, 120)} alt="" loading="lazy" className="h-full w-full object-cover" onError={(e) => { e.currentTarget.style.display = 'none'; }} /> : <ImageIcon className="m-auto mt-2.5 h-5 w-5 text-white/25" />}</div>
                          <div className="min-w-0"><p className="max-w-[220px] truncate font-semibold text-white">{x.name}</p><p className="font-mono text-[10px] text-white/45">{x.p.sku}</p></div>
                        </div>
                      </td>
                      <td className="px-2.5 py-2 text-white/70">{x.p.category}</td>
                      <td className="px-2.5 py-2 text-white/70">{x.coll}</td>
                      <td className="px-2.5 py-2 text-white/70">{x.p.vendor}</td>
                      <td className="px-2.5 py-2 tabular-nums font-semibold text-purple-300">{x.p.discount_pct != null ? `${Math.round(x.p.discount_pct * 100)}%` : '—'}</td>
                      <td className="px-2.5 py-2 tabular-nums text-amber-300">{x.p.sale_mrp ? formatCurrency(x.p.sale_mrp) : '—'}</td>
                      <td className={`px-2.5 py-2 font-bold tabular-nums ${x.pcs ? 'text-white' : 'text-rose-400'}`}>{x.pcs}</td>
                      <td className="px-2.5 py-2 tabular-nums text-white/60">{x.expected ? x.expected.toFixed(1) : '0'}</td>
                      <td className="px-2.5 py-2 tabular-nums text-sky-300">{x.timesCarted || '—'}</td>
                      <td className="px-2.5 py-2 tabular-nums text-white/80">{x.stockPcs}</td>
                      <td className="px-2.5 py-2 tabular-nums text-white/80">{formatCurrency(x.stockValue)}</td>
                      <td className="px-2.5 py-2">{x.reason && <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-semibold ${REASON[x.reason].cls}`}>{REASON[x.reason].label}</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : <Empty text="No product in this list." />}
      </ChartCard>
    </div>
  );
}
