import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search, Check, X, Truck, PackageSearch, Undo2, Clock, PackageCheck, AlertTriangle,
  PieChart as PieIcon, BarChart3, MapPin, Hourglass, ListChecks, ExternalLink, Loader2, MailCheck,
} from 'lucide-react';
import { MailState, MailTimeline, orderMailFacts, useOrderMails } from '@/components/MailTimeline';
import type { Mail } from '@/lib/mailDesk';
import type { Filters, Order } from '@/lib/types';
import { buildSkuGallery, searchOrders } from '@/lib/analytics';
import { SkuGallery } from '@/components/SkuGallery';
import { InfoDonut } from '@/components/charts/InfoDonut';
import { periodLabel } from '@/pages/Overview';
import { TRACK_STEPS, ageDays, computeLiveDeliveries, daysToClose, trackStage } from '@/lib/delivery';
import { formatCurrency } from '@/lib/format';
import { ChartCard } from '@/components/ChartCard';
import { useExportTable } from '@/lib/excelExport';
import { KPICard } from '@/components/KPICard';
import { StatTile } from '@/components/StatTile';
import { BarChart } from '@/components/charts/BarChart';
import { HBarChart } from '@/components/charts/HBarChart';

interface Props {
  filters: Filters;
  onCrossFilter: (patch: Partial<Filters>) => void;
  /** Opens the full order panel. */
  onOpenOrder: (orderId: string) => void;
}

const n = (v: number) => Math.round(v).toLocaleString('en-IN');
const niceDate = (iso: string | null) =>
  iso ? new Date(iso.length <= 10 ? `${iso}T00:00:00` : iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';

const PIE_COLORS = ['#8b5cf6', '#06b6d4', '#10b981', '#f59e0b', '#ec4899', '#3b82f6', '#f43f5e', '#14b8a6', '#eab308', '#64748b'];

export function Delivery({ filters, onCrossFilter, onOpenOrder }: Props) {
  const live = useMemo(() => computeLiveDeliveries(filters), [filters]);
  const animateKey = JSON.stringify(filters);
  const [tracked, setTracked] = useState<Order | null>(null);
  const [tab, setTab] = useState<'transit' | 'rto' | 'awaiting'>('transit');

  const list = tab === 'transit' ? live.inTransit : tab === 'rto' ? live.rtoOnWay : live.awaiting;
  // Up to 10 slices; any more are grouped as "Other".
  const cats = useMemo(() => {
    const c = live.categories;
    if (c.length <= 10) return c;
    const rest = c.slice(9);
    return [...c.slice(0, 9), {
      name: `Other (${rest.length})`,
      units: rest.reduce((s, x) => s + x.units, 0),
      amount: rest.reduce((s, x) => s + x.amount, 0),
      orders: rest.reduce((s, x) => s + x.orders, 0),
    }];
  }, [live.categories]);
  const pickCategory = (i: number) => { if (!cats[i].name.startsWith('Other (')) onCrossFilter({ category: cats[i].name }); };

  // Double click -> products in those orders (same product page as Overview)
  const [gallery, setGallery] = useState<{ patch: Partial<Filters>; title: string; value: string } | null>(null);
  const galleryFilters = useMemo(() => (gallery ? { ...filters, ...gallery.patch } : null), [filters, gallery]);
  const galleryData = useMemo(() => (galleryFilters ? buildSkuGallery(galleryFilters) : null), [galleryFilters]);
  useEffect(() => { document.querySelector('main')?.scrollTo({ top: 0 }); }, [gallery]);
  const open = (patch: Partial<Filters>, title: string, value: string) =>
    setGallery({ patch: { transit: 'to_customer', ...patch }, title, value });
  const openCategory = (i: number) => { if (!cats[i].name.startsWith('Other (')) open({ category: cats[i].name }, 'In transit · category', cats[i].name); };

  if (gallery && galleryData && galleryFilters) {
    return (
      <div className="px-3 py-4 sm:px-6 sm:py-6">
        <SkuGallery
          title={gallery.title}
          value={gallery.value}
          note="orders in transit"
          gallery={galleryData}
          periodLabel={periodLabel(galleryFilters)}
          onBack={() => setGallery(null)}
          backLabel="Back to Delivery"
        />
      </div>
    );
  }

  return (
    <div className="px-3 py-4 sm:px-6 sm:py-6 space-y-4 sm:space-y-6">
      {/* ---------------- Tracker hero ---------------- */}
      <section className="glass-card rounded-3xl px-6 py-10 sm:px-10 animate-fade-in-up">
        <div className={`mx-auto text-center transition-all ${tracked ? 'max-w-6xl' : 'max-w-4xl'}`}>
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500 to-accent-500 shadow-glow">
            <PackageSearch className="h-6 w-6 text-white" />
          </div>
          <h2 className="text-2xl font-bold text-ink-900 dark:text-white">Track an order</h2>
          <p className="mt-1 text-sm text-ink-500 dark:text-white/50">Type an Order ID or AWB number</p>
          <TrackSearch onPick={setTracked} />
          <TrackerWithMails order={tracked} />
          {tracked && <TrackedSummary order={tracked} onOpen={() => onOpenOrder(tracked.id)} onClear={() => setTracked(null)} />}
        </div>
      </section>

      {/* ---------------- Live KPIs ---------------- */}
      <div className="grid grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6 gap-3 sm:gap-4">
        <KPICard icon={Truck} label="In Transit Now" value={live.inTransit.length} format="number"
          gradientFrom="#06b6d4" gradientTo="#3b82f6" delay={0.05} animateKey={animateKey}
          sublabel={`${formatCurrency(live.inTransitValue, true)} on the road`} />
        <KPICard icon={Clock} label="Awaiting Dispatch" value={live.awaiting.length} format="number"
          gradientFrom="#94a3b8" gradientTo="#64748b" delay={0.1} animateKey={animateKey}
          sublabel={`${formatCurrency(live.awaitingValue, true)} · pending & confirmed`} />
        <KPICard icon={Undo2} label="RTO on the Way Back" value={live.rtoOnWay.length} format="number"
          gradientFrom="#f97316" gradientTo="#f43f5e" delay={0.15} animateKey={animateKey}
          sublabel={`${formatCurrency(live.rtoValue, true)} returning`} />
        <StatTile icon={Hourglass} label="Avg Days in Transit" value={live.inTransit.length ? `${live.avgAge.toFixed(1)} days` : '—'}
          gradientFrom="#8b5cf6" gradientTo="#06b6d4" delay={0.2} sublabel="Since the order was placed" />
        <StatTile icon={AlertTriangle} label="Oldest in Transit" value={live.oldest ? `${ageDays(live.oldest)} days` : '—'}
          tone={live.oldest && ageDays(live.oldest) > 10 ? 'bad' : undefined}
          gradientFrom="#f59e0b" gradientTo="#f97316" delay={0.25}
          sublabel={live.oldest ? `#${live.oldest.id} · ${live.oldest.deliveryPartner}` : 'Nothing in transit'} />
        <KPICard icon={PackageCheck} label="Delivered in Period" value={live.deliveredInPeriod} format="number"
          gradientFrom="#10b981" gradientTo="#14b8a6" delay={0.3} animateKey={animateKey}
          sublabel="By delivered date" />
      </div>
      <p className="-mt-2 text-xs text-ink-500 dark:text-white/40">
        Open orders placed in the selected period (Full Period = everything still on the road) · every filter applies · click any chart to filter, double-click for products
      </p>

      {/* ---------------- Category pie + couriers ---------------- */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <ChartCard
          title="Under Delivery by Category"
          subtitle="Products in in-transit orders · hover for qty, amount & orders · click to filter, double-click for products"
          delay={0.1}
          icon={<PieIcon className="h-4 w-4 text-violet-500" />}
        >
          <div className="flex min-h-[300px] items-center justify-center">
            {cats.length === 0 ? (
              <p className="text-sm text-ink-500 dark:text-white/50">Nothing in transit right now.</p>
            ) : (
              <InfoDonut
                key={`cat-${animateKey}`}
                data={cats.map((c, k) => ({
                  label: c.name,
                  value: c.units,
                  color: PIE_COLORS[k % PIE_COLORS.length],
                  info: [
                    { label: 'Qty', value: n(c.units) },
                    { label: 'Amount', value: formatCurrency(c.amount, true) },
                    { label: 'Orders', value: n(c.orders) },
                  ],
                }))}
                totalLabel="All in transit"
                totalInfo={[
                  { label: 'Qty', value: n(cats.reduce((t, c) => t + c.units, 0)) },
                  { label: 'Amount', value: formatCurrency(cats.reduce((t, c) => t + c.amount, 0), true) },
                  { label: 'Orders', value: n(live.inTransit.length) },
                ]}
                size={290}
                animateKey={animateKey}
                onSelect={pickCategory}
                onOpen={openCategory}
                activeLabel={filters.category !== 'All' ? filters.category : undefined}
              />
            )}
          </div>
        </ChartCard>
        <ChartCard
          title="In Transit by Partner"
          subtitle="Who is carrying what right now · click to filter, double-click for products"
          delay={0.15}
          icon={<BarChart3 className="h-4 w-4 text-cyan-500" />}
          fill
        >
          {live.byPartner.length === 0 ? (
            <p className="py-24 text-center text-sm text-ink-500 dark:text-white/50">Nothing in transit right now.</p>
          ) : (
            <BarChart
              key={`bp-${animateKey}`}
              data={live.byPartner}
              valueFormat="number"
              height="100%"
              big
              animateKey={animateKey}
              gradientFrom="#06b6d4"
              gradientTo="#3b82f6"
              onSelect={(i) => onCrossFilter({ deliveryPartner: live.byPartner[i].label })}
              onOpen={(i) => open({ deliveryPartner: live.byPartner[i].label }, 'In transit · partner', live.byPartner[i].label)}
              activeLabel={filters.deliveryPartner !== 'All' ? filters.deliveryPartner : undefined}
            />
          )}
        </ChartCard>
      </div>

      {/* ---------------- Aging + states ---------------- */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <ChartCard
          title="How Long They've Been on the Road"
          subtitle="In-transit orders by days since the order was placed · click to filter, double-click for products"
          delay={0.2}
          icon={<Hourglass className="h-4 w-4 text-amber-500" />}
          fill
        >
          <BarChart
            key={`age-${animateKey}`}
            data={live.aging.map((a, i) => ({ ...a, color: ['#10b981', '#22c55e', '#f59e0b', '#f97316', '#f43f5e'][i] }))}
            valueFormat="number"
            height="100%"
            big
            animateKey={animateKey}
            gradientFrom="#f59e0b"
            gradientTo="#f43f5e"
            onSelect={(i) => onCrossFilter({ ageDays: live.aging[i].range })}
            onOpen={(i) => open({ ageDays: live.aging[i].range }, 'In transit · days since order', live.aging[i].label)}
            activeLabel={live.aging.find((a) => a.range === filters.ageDays)?.label}
          />
        </ChartCard>
        <ChartCard
          title="In Transit by State"
          subtitle="Top 8 destinations · click to filter, double-click for products"
          delay={0.25}
          icon={<MapPin className="h-4 w-4 text-emerald-500" />}
        >
          {live.byState.length === 0 ? (
            <p className="py-20 text-center text-sm text-ink-500 dark:text-white/50">Nothing in transit right now.</p>
          ) : (
            <HBarChart
              key={`st-${animateKey}`}
              data={live.byState}
              valueFormat="number"
              animateKey={animateKey}
              gradientFrom="#10b981"
              gradientTo="#06b6d4"
              onSelect={(i) => onCrossFilter({ state: live.byState[i].label })}
              onOpen={(i) => open({ state: live.byState[i].label }, 'In transit · state', live.byState[i].label)}
              activeLabel={filters.state}
            />
          )}
        </ChartCard>
      </div>

      {/* ---------------- Active list ---------------- */}
      <ChartCard
        title="Active Deliveries"
        subtitle="Oldest first · click a row for full order details"
        delay={0.3}
        icon={<ListChecks className="h-4 w-4 text-brand-500" />}
        actions={
          <div className="inline-flex rounded-xl bg-ink-100 dark:bg-white/5 p-1 text-xs font-medium">
            {([
              ['transit', `In transit (${live.inTransit.length})`],
              ['rto', `RTO on the way back (${live.rtoOnWay.length})`],
              ['awaiting', `Awaiting dispatch (${live.awaiting.length})`],
            ] as const).map(([k, label]) => (
              <button
                key={k}
                onClick={() => setTab(k)}
                className={`rounded-lg px-3 py-1.5 transition-all ${tab === k
                  ? k === 'rto' ? 'bg-gradient-to-r from-orange-500 to-rose-500 text-white shadow' : 'bg-gradient-to-r from-brand-500 to-accent-500 text-white shadow'
                  : 'text-ink-600 dark:text-white/60 hover:text-ink-900 dark:hover:text-white'}`}
              >
                {label}
              </button>
            ))}
          </div>
        }
      >
        <ActiveTable orders={list} rto={tab === 'rto'} onOpen={onOpenOrder} />
      </ChartCard>
    </div>
  );
}

// ---------------------------------------------------------------------------
//  Search + tracker
// ---------------------------------------------------------------------------

function TrackSearch({ onPick }: { onPick: (o: Order) => void }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const [notFound, setNotFound] = useState(false);
  const hits = useMemo(() => searchOrders(q, 6), [q]);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = (e: MouseEvent) => { if (!boxRef.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const pick = (o: Order) => {
    onPick(o);
    setQ(o.id);
    setOpen(false);
    setNotFound(false);
  };
  const submit = () => {
    if (hits[hi]) pick(hits[hi].order);
    else if (q.trim()) setNotFound(true);
  };

  return (
    <div ref={boxRef} className="relative mx-auto mt-6 max-w-2xl text-left">
      <div className="flex items-center rounded-full border border-ink-200 dark:border-white/15 bg-white dark:bg-slate-900/70 shadow-lg focus-within:ring-2 focus-within:ring-brand-400/60 transition-shadow">
        <Search className="ml-5 h-5 w-5 shrink-0 text-ink-400 dark:text-white/40" />
        <input
          value={q}
          onChange={(e) => { setQ(e.target.value); setOpen(true); setHi(0); setNotFound(false); }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(h + 1, hits.length - 1)); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
            else if (e.key === 'Enter') submit();
            else if (e.key === 'Escape') setOpen(false);
          }}
          placeholder="Search order ID or AWB…"
          aria-label="Search order ID or AWB"
          className="h-14 flex-1 bg-transparent px-4 text-base text-ink-900 dark:text-white placeholder-ink-400 dark:placeholder-white/35 focus:outline-none"
        />
        {q && (
          <button onClick={() => { setQ(''); setNotFound(false); }} className="mr-1 rounded-full p-2 text-ink-400 hover:bg-ink-100 dark:hover:bg-white/10" aria-label="Clear">
            <X className="h-4 w-4" />
          </button>
        )}
        <button
          onClick={submit}
          className="m-1.5 rounded-full bg-gradient-to-r from-brand-500 to-accent-500 px-6 py-2.5 text-sm font-semibold text-white shadow-glow hover:opacity-95"
        >
          Track
        </button>
      </div>
      {notFound && <p className="mt-2 text-center text-sm text-rose-500">No order found for “{q}”.</p>}
      {open && q.trim() && hits.length > 0 && (
        <div className="absolute left-4 right-4 z-30 mt-2 overflow-hidden rounded-2xl border border-ink-200 dark:border-white/10 bg-white dark:bg-slate-900 shadow-2xl">
          {hits.map((h, i) => (
            <button
              key={h.order.id}
              onMouseEnter={() => setHi(i)}
              onClick={() => pick(h.order)}
              className={`flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-sm ${i === hi ? 'bg-brand-500/10' : ''}`}
            >
              <span className="min-w-0">
                <span className="font-semibold text-ink-900 dark:text-white">#{h.order.id}</span>
                <span className="ml-2 text-xs text-ink-500 dark:text-white/50">{h.order.customer} · {h.order.city}</span>
              </span>
              <span className="shrink-0 text-xs text-ink-500 dark:text-white/50">{h.matchedOn} · {niceDate(h.order.date)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Horizontal tracking line like delivery apps: Pending → Confirmed → In Transit → Delivered.
 * Fills step by step when an order is picked. RTO / cancelled: every point turns red with a cross.
 */
/** The tracking circles, with the order's MailDesk team mails beside them. */
function TrackerWithMails({ order }: { order: Order | null }) {
  const { mails, loading, available } = useOrderMails(order?.id);
  if (!order) return <Tracker order={null} mails={[]} />;
  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
      <Tracker order={order} mails={mails} />
      <div className="mt-6 rounded-2xl border border-ink-200 bg-white/60 p-4 text-left animate-fade-in-up dark:border-white/10 dark:bg-white/[0.03] lg:mt-4">
        <p className="mb-3 flex items-center gap-2 text-sm font-semibold text-ink-900 dark:text-white">
          <MailCheck className="h-4 w-4 text-brand-500" /> Team mails
          {mails.length > 0 && <span className="text-xs font-normal text-ink-500 dark:text-white/50">· MailDesk · {mails.length}</span>}
        </p>
        {mails.length ? (
          <>
            <TeamFacts mails={mails} />
            <div className="max-h-[320px] overflow-y-auto pr-1 scrollbar-thin">
              <MailTimeline mails={mails} compact />
            </div>
          </>
        ) : (
          <MailState loading={loading} available={available} />
        )}
      </div>
    </div>
  );
}

function TeamFacts({ mails }: { mails: Mail[] }) {
  const f = orderMailFacts(mails);
  const cells: [string, string][] = [
    ['CRM confirmation', f.crmDay ? `${niceDate(f.crmDay)}${f.crmResult && f.crmResult !== 'Confirmed' ? ` · ${f.crmResult}` : ''}` : f.crmDraftOnly ? 'Draft only' : '—'],
    ['QC', f.qc ? f.qc.replace(/^QC /, '') : '—'],
    ['Dispatched', f.dispatchDate ? niceDate(f.dispatchDate) : f.dispatchStatus ?? '—'],
    ['Delivery mail', f.deliveryStatus ?? '—'],
  ];
  return (
    <div className="mb-4 grid grid-cols-2 gap-2">
      {cells.map(([k, v]) => (
        <div key={k} className="min-w-0 rounded-lg bg-ink-50 px-2.5 py-1.5 dark:bg-white/[0.04]">
          <p className="text-[9px] font-semibold uppercase tracking-wider text-ink-500 dark:text-white/45">{k}</p>
          <p className={`truncate text-xs font-bold ${/cancel|fail|not/i.test(v) ? 'text-rose-600 dark:text-rose-400' : v === '—' ? 'text-ink-400 dark:text-white/30' : 'text-ink-900 dark:text-white'}`} title={v}>{v}</p>
        </div>
      ))}
    </div>
  );
}

function Tracker({ order, mails }: { order: Order | null; mails: Mail[] }) {
  const stage = order ? trackStage(order) : null;
  const target = stage ? stage.step : -1;
  const failed = !!stage?.failed;
  const [shown, setShown] = useState(-1);

  // Re-run the animation for every new order.
  useEffect(() => {
    setShown(-1);
    if (target < 0) return;
    let s = -1;
    const t = setInterval(() => {
      s += 1;
      setShown(s);
      if (s >= target) clearInterval(t);
    }, 420);
    return () => clearInterval(t);
  }, [order?.id, target]);

  const done = shown >= target && target >= 0;
  const fill = shown < 0 ? 0 : (Math.min(shown, TRACK_STEPS.length - 1) / (TRACK_STEPS.length - 1)) * 100;
  const color = failed ? '#f43f5e' : '#10b981';

  const dates: Record<number, string> = {};
  if (order) {
    dates[0] = niceDate(order.date);
    // From the team mails: CRM confirmed on, dispatched from our side on
    const f = orderMailFacts(mails);
    if (f.confirmedOn) dates[1] = niceDate(f.confirmedOn.toISOString());
    // Dispatched_Date from Order_Detail first, else the team's dispatch mail
    if (order.details?.dispatchedDate) dates[2] = niceDate(order.details.dispatchedDate);
    else if (f.dispatchDate) dates[2] = niceDate(f.dispatchDate);
    if (order.deliveredDate && (order.status === 'delivered' || failed)) dates[3] = niceDate(order.deliveredDate);
  }

  return (
    <div className="mx-auto mt-10 w-full max-w-3xl px-2">
      <div className="relative">
        {/* track */}
        <div className="absolute left-[6%] right-[6%] top-5 h-1.5 rounded-full bg-ink-200 dark:bg-white/10" />
        <div
          className="absolute left-[6%] top-5 h-1.5 rounded-full transition-all duration-500 ease-out"
          style={{ width: `${0.88 * fill}%`, background: failed ? 'linear-gradient(90deg,#f97316,#f43f5e)' : 'linear-gradient(90deg,#10b981,#22c55e)', boxShadow: shown >= 0 ? `0 0 12px ${color}88` : 'none' }}
        />
        <div className="relative grid grid-cols-4">
          {TRACK_STEPS.map((label, i) => {
            const reached = shown >= i;
            const current = done && i === target && !failed;
            return (
              <div key={label} className="flex flex-col items-center">
                <div
                  className={`flex h-11 w-11 items-center justify-center rounded-full border-2 transition-all duration-300 ${reached ? 'scale-100' : 'scale-90'} ${current ? 'animate-pulse' : ''}`}
                  style={{
                    borderColor: reached ? color : 'rgba(148,163,184,0.45)',
                    background: reached ? color : 'transparent',
                    boxShadow: reached ? `0 0 16px ${color}99` : 'none',
                  }}
                >
                  {reached ? (
                    failed ? <X className="h-5 w-5 text-white" strokeWidth={3} /> : <Check className="h-5 w-5 text-white" strokeWidth={3} />
                  ) : (
                    <span className="h-2.5 w-2.5 rounded-full bg-ink-300 dark:bg-white/25" />
                  )}
                </div>
                <p className={`mt-2 text-xs font-semibold ${reached ? (failed ? 'text-rose-500' : 'text-emerald-600 dark:text-emerald-400') : 'text-ink-400 dark:text-white/40'}`}>{label}</p>
                <p className="mt-0.5 h-4 text-[11px] text-ink-400 dark:text-white/40">{reached ? dates[i] ?? '' : ''}</p>
              </div>
            );
          })}
        </div>
      </div>
      <div className="mt-4 h-8">
        {order && !done && (
          <p className="flex items-center justify-center gap-2 text-sm text-ink-500 dark:text-white/50"><Loader2 className="h-4 w-4 animate-spin" />Tracking #{order.id}…</p>
        )}
        {order && done && (
          <span
            className={`inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-sm font-semibold animate-fade-in ${failed ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300' : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'}`}
          >
            {failed ? <X className="h-4 w-4" /> : order.status === 'delivered' ? <PackageCheck className="h-4 w-4" /> : <Truck className="h-4 w-4" />}
            {failed ? stage!.failLabel : order.status === 'delivered' ? 'Delivered' : `${TRACK_STEPS[target]} · ${ageDays(order)} days since order`}
          </span>
        )}
        {!order && <p className="text-xs text-ink-400 dark:text-white/35">Search an order to see where it is</p>}
      </div>
    </div>
  );
}

function TrackedSummary({ order: o, onOpen, onClear }: { order: Order; onOpen: () => void; onClear: () => void }) {
  const days = daysToClose(o);
  const cells: [string, string][] = [
    ['Customer', o.customer],
    ['Destination', `${o.city}, ${o.state}`],
    ['Delivery partner', o.deliveryPartner],
    ['AWB', o.details?.awb || '—'],
    ['Order value', formatCurrency(o.value)],
    ['Payment', o.paymentMode],
    ['Order date', niceDate(o.date)],
    ['Dispatched on', o.details?.dispatchedDate ? niceDate(o.details.dispatchedDate) : '—'],
    [o.status === 'delivered' ? 'Delivered on' : o.status === 'rto' ? 'RTO date' : o.status === 'cancelled' ? 'Cancelled on' : 'Days since order',
      o.status === 'delivered' || o.status === 'rto' || o.status === 'cancelled'
        ? `${niceDate(o.deliveredDate)}${days !== null ? ` · ${days} days` : ''}`
        : `${ageDays(o)} days`],
  ];
  return (
    <div className="mx-auto mt-6 max-w-3xl rounded-2xl border border-ink-200 dark:border-white/10 bg-ink-50/70 dark:bg-white/[0.03] p-4 text-left animate-fade-in-up">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {cells.map(([k, v]) => (
          <div key={k} className="min-w-0">
            <p className="text-[10px] uppercase tracking-wider text-ink-500 dark:text-white/45">{k}</p>
            <p className="truncate text-sm font-semibold text-ink-900 dark:text-white" title={v}>{v}</p>
          </div>
        ))}
      </div>
      {(o.details?.reason || o.details?.deliveryRtoStatus) && (
        <p className="mt-3 text-xs text-ink-500 dark:text-white/50">
          {o.details?.deliveryRtoStatus && <>Courier status: <b>{o.details.deliveryRtoStatus}</b>. </>}
          {o.details?.reason && <>Reason: {o.details.reason}</>}
        </p>
      )}
      <div className="mt-4 flex justify-end gap-2">
        <button onClick={onClear} className="rounded-xl px-4 py-2 text-sm font-medium text-ink-600 dark:text-white/70 hover:bg-ink-100 dark:hover:bg-white/10">Clear</button>
        <button onClick={onOpen} className="flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-brand-500 to-accent-500 px-4 py-2 text-sm font-semibold text-white shadow-glow hover:opacity-95">
          Full order details <ExternalLink className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
//  Active deliveries table
// ---------------------------------------------------------------------------

function ActiveTable({ orders, rto, onOpen }: { orders: Order[]; rto: boolean; onOpen: (id: string) => void }) {
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(25);
  useEffect(() => setLimit(25), [orders]);
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t
      ? orders.filter((o) => [o.id, o.customer, o.city, o.state, o.deliveryPartner, o.details?.awb ?? ''].some((v) => v.toLowerCase().includes(t)))
      : orders;
  }, [orders, q]);
  const th = 'px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-ink-500 dark:text-white/50';
  // Excel export: every order in the list (not just the rows shown)
  useExportTable(shown.map((o) => ({
    Order: o.id, 'Order date': o.date.slice(0, 10), Days: ageDays(o), Customer: o.customer, City: o.city, State: o.state,
    Partner: o.deliveryPartner, AWB: o.details?.awb ?? '', [rto ? 'Courier status' : 'Payment']: rto ? (o.details?.deliveryRtoStatus || o.details?.omsStatus || 'RTO') : o.paymentMode,
    'Value (₹)': Math.round(o.value * 100) / 100,
  })));
  const ageCls = (d: number) => (d > 10 ? 'text-rose-600 dark:text-rose-400 font-semibold' : d > 5 ? 'text-amber-600 dark:text-amber-400' : 'text-ink-700 dark:text-white/80');

  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="relative w-full max-w-xs">
          <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400 dark:text-white/40" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Filter by order, customer, city, courier…"
            className="w-full rounded-lg border border-ink-200 dark:border-white/10 bg-ink-50 dark:bg-white/5 py-1.5 pl-8 pr-3 text-xs text-ink-900 dark:text-white placeholder-ink-400 dark:placeholder-white/40 focus:outline-none focus:ring-2 focus:ring-brand-400/60"
          />
        </div>
        <span className="text-xs text-ink-500 dark:text-white/50">{n(shown.length)} orders · {formatCurrency(shown.reduce((s, o) => s + o.value, 0), true)}</span>
      </div>
      {shown.length === 0 ? (
        <p className="py-10 text-center text-sm text-ink-500 dark:text-white/50">Nothing here right now.</p>
      ) : (
        <div className="overflow-x-auto">
          <table data-export-skip className="w-full min-w-[900px] text-sm">
            <thead>
              <tr className="border-b border-ink-200 dark:border-white/10">
                <th className={`${th} text-left`}>Order</th>
                <th className={`${th} text-left`}>Order date</th>
                <th className={`${th} text-right`}>Days</th>
                <th className={`${th} text-left`}>Customer</th>
                <th className={`${th} text-left`}>Destination</th>
                <th className={`${th} text-left`}>Partner</th>
                <th className={`${th} text-left`}>AWB</th>
                <th className={`${th} text-left`}>{rto ? 'Courier status' : 'Payment'}</th>
                <th className={`${th} text-right`}>Value</th>
              </tr>
            </thead>
            <tbody>
              {shown.slice(0, limit).map((o) => {
                const age = ageDays(o);
                return (
                  <tr
                    key={o.id}
                    onClick={() => onOpen(o.id)}
                    className="cursor-pointer border-b border-ink-100 dark:border-white/5 transition-colors hover:bg-ink-50 dark:hover:bg-white/5"
                  >
                    <td className="px-3 py-2.5 font-semibold text-ink-900 dark:text-white"><span className="block max-w-[180px] truncate" title={o.id}>#{o.id}</span></td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-ink-600 dark:text-white/70">{niceDate(o.date)}</td>
                    <td className={`px-3 py-2.5 text-right tabular-nums ${ageCls(age)}`}>{age}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-ink-700 dark:text-white/80">{o.customer}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-ink-600 dark:text-white/70">{o.city}, {o.state}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-ink-700 dark:text-white/80">{o.deliveryPartner}</td>
                    <td className="px-3 py-2.5 font-mono text-xs text-ink-500 dark:text-white/60">{o.details?.awb || '—'}</td>
                    <td className="px-3 py-2.5 text-ink-600 dark:text-white/70">
                      {rto ? (o.details?.deliveryRtoStatus || o.details?.omsStatus || 'RTO') : (
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${o.paymentMode === 'COD' ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300' : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'}`}>{o.paymentMode}</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums font-medium text-ink-900 dark:text-white">{formatCurrency(o.value)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {shown.length > limit && (
            <div className="mt-3 text-center">
              <button onClick={() => setLimit((l) => l + 50)} className="rounded-xl px-4 py-2 text-xs font-semibold text-brand-600 dark:text-brand-300 hover:bg-brand-500/10">
                Show more ({n(shown.length - limit)} left)
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
