import { useEffect, useMemo, useState } from 'react';
import { SegmentedToggle } from '@/components/SegmentedToggle';
import {
  PackageCheck, CalendarClock, Timer, Truck, Trophy, ThumbsUp, ThumbsDown, Undo2,
  LineChart, BarChart3, Gauge, MapPin, Wallet, Table2, Hourglass,
} from 'lucide-react';
import type { Filters } from '@/lib/types';
import { computePartnerPage, type PartnerStat } from '@/lib/delivery';
import { buildSkuGallery } from '@/lib/analytics';
import { formatCurrency } from '@/lib/format';
import { ChartCard } from '@/components/ChartCard';
import { KPICard } from '@/components/KPICard';
import { StatTile } from '@/components/StatTile';
import { BarChart } from '@/components/charts/BarChart';
import { HBarChart } from '@/components/charts/HBarChart';
import { LineCompareChart } from '@/components/charts/LineCompareChart';
import { SkuGallery } from '@/components/SkuGallery';
import { clickableProps } from '@/lib/clickIntent';
import { periodLabel } from '@/pages/Overview';

interface Props {
  filters: Filters;
  onCrossFilter: (patch: Partial<Filters>) => void;
}

const n = (v: number) => Math.round(v).toLocaleString('en-IN');
const pct = (v: number) => `${v.toFixed(1)}%`;
const d1 = (v: number) => `${v.toFixed(1)} days`;

function rateTone(rate: number): string {
  if (rate >= 80) return 'text-emerald-600 dark:text-emerald-400';
  if (rate >= 60) return 'text-amber-600 dark:text-amber-400';
  return 'text-rose-600 dark:text-rose-400';
}

export function DeliveryPartners({ filters, onCrossFilter }: Props) {
  const data = useMemo(() => computePartnerPage(filters), [filters]);
  const { kpis, partners } = data;
  const animateKey = JSON.stringify(filters);
  const active = filters.deliveryPartner !== 'All' ? filters.deliveryPartner : undefined;

  // Double click -> products for what was clicked (same product page as Overview)
  const [gallery, setGallery] = useState<{ patch: Partial<Filters>; title: string; value: string } | null>(null);
  const galleryFilters = useMemo(() => (gallery ? { ...filters, ...gallery.patch } : null), [filters, gallery]);
  const open = (patch: Partial<Filters>, title: string, value: string) => setGallery({ patch, title, value });
  const galleryData = useMemo(() => (galleryFilters ? buildSkuGallery(galleryFilters) : null), [galleryFilters]);
  useEffect(() => { document.querySelector('main')?.scrollTo({ top: 0 }); }, [gallery]);

  const pickPartner = (name: string) => onCrossFilter({ deliveryPartner: name });

  // Daily for short periods, weekly for long ones (you can switch).
  const [gran, setGran] = useState<'day' | 'week' | null>(null);
  const granularity = gran ?? (data.daily.length > 62 ? 'week' : 'day');
  const trend = useMemo(() => {
    if (granularity === 'day') {
      return {
        labels: data.daily.map((d) => d.label),
        values: data.daily.map((d) => d.delivered),
        compare: data.daily.map((d) => d.rolling),
        reference: data.overallAvg,
        ranges: data.daily.map((d) => ({ start: d.date, end: d.date })),
      };
    }
    const weeks: { label: string; value: number; start: string; end: string }[] = [];
    data.daily.forEach((d, i) => {
      if (i % 7 === 0) weeks.push({ label: d.label, value: 0, start: d.date, end: d.date });
      const w = weeks[weeks.length - 1];
      w.value += d.delivered;
      w.end = d.date;
    });
    const values = weeks.map((w) => w.value);
    return {
      labels: weeks.map((w) => `wk ${w.label}`),
      values,
      compare: values.map((_, i) => {
        const win = values.slice(Math.max(0, i - 3), i + 1);
        return win.reduce((a, b) => a + b, 0) / win.length;
      }),
      reference: values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0,
      ranges: weeks.map((w) => ({ start: w.start, end: w.end })),
    };
  }, [data, granularity]);
  const openPartner = (name: string) => open({ deliveryPartner: name }, 'Delivery partner', name);
  const trendActive = filters.deliveredStart
    ? trend.ranges.findIndex((r) => r.start === filters.deliveredStart && r.end === filters.deliveredEnd)
    : -1;

  if (gallery && galleryData && galleryFilters) {
    return (
      <div className="px-3 py-4 sm:px-6 sm:py-6">
        <SkuGallery
          title={gallery.title}
          value={gallery.value}
          note={galleryFilters.status === 'rto' ? 'RTO orders' : galleryFilters.status === 'delivered' ? 'delivered orders' : 'online orders, excluding cancelled, RTO & returns'}
          gallery={galleryData}
          periodLabel={periodLabel(galleryFilters)}
          onBack={() => setGallery(null)}
          backLabel="Back to Delivery Partners"
        />
      </div>
    );
  }

  const byCompleted = partners.filter((p) => p.completed > 0);
  const byShipments = [...partners].sort((a, b) => b.shipments - a.shipments);
  const withDays = partners.filter((p) => p.completed > 0).sort((a, b) => a.avgDays - b.avgDays);
  const withRto = partners.filter((p) => p.rto > 0).sort((a, b) => b.rto - a.rto);
  const topShare = kpis.top && kpis.completed > 0 ? (kpis.top.completed / kpis.completed) * 100 : 0;

  return (
    <div className="px-3 py-4 sm:px-6 sm:py-6 space-y-4 sm:space-y-6">
      {/* KPIs */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
        <KPICard
          icon={PackageCheck} label="Deliveries Completed" value={kpis.completed} format="number"
          gradientFrom="#10b981" gradientTo="#14b8a6" delay={0.05} animateKey={animateKey}
          sublabel={`${formatCurrency(kpis.completedValue, true)} delivered · by delivered date`}
        />
        <StatTile
          icon={CalendarClock} label="Avg Deliveries / Day" value={kpis.perDay.toFixed(1)}
          gradientFrom="#3b82f6" gradientTo="#6366f1" delay={0.1}
          sublabel={`${n(kpis.completed)} deliveries over ${n(kpis.days)} days`}
        />
        <StatTile
          icon={Timer} label="Days Taken to Deliver" value={kpis.completed ? d1(kpis.avgDays) : '—'}
          gradientFrom="#06b6d4" gradientTo="#3b82f6" delay={0.15}
          sublabel={kpis.completed ? `Median ${kpis.medianDays.toFixed(1)} · fastest ${kpis.fastestDays} days` : 'No deliveries in this period'}
        />
        <KPICard
          icon={Truck} label="Active Delivery Partners" value={kpis.activePartners} format="number"
          gradientFrom="#8b5cf6" gradientTo="#06b6d4" delay={0.2} animateKey={animateKey}
          sublabel={`${n(kpis.inTransit)} shipments in transit now`}
        />
        <StatTile
          icon={Trophy} label="Most Deliveries" value={kpis.top?.name ?? '—'}
          gradientFrom="#f59e0b" gradientTo="#f97316" delay={0.25}
          sublabel={kpis.top ? `${n(kpis.top.completed)} deliveries · ${topShare.toFixed(0)}% of all` : undefined}
        />
        <StatTile
          icon={ThumbsUp} label="Best Performing" value={kpis.best?.name ?? '—'} tone="good"
          gradientFrom="#22c55e" gradientTo="#10b981" delay={0.3}
          sublabel={kpis.best
            ? `${pct(kpis.best.successRate)} delivered · ${kpis.best.completed ? d1(kpis.best.avgDays) : 'no deliveries'} avg`
            : `Needs ${kpis.minClosed}+ finished shipments`}
        />
        <StatTile
          icon={ThumbsDown} label="Worst Performing" value={kpis.worst?.name ?? '—'} tone="bad"
          gradientFrom="#f43f5e" gradientTo="#ef4444" delay={0.35}
          sublabel={kpis.worst
            ? `${pct(kpis.worst.successRate)} delivered · ${n(kpis.worst.rto)} RTO`
            : `Needs 2 partners with ${kpis.minClosed}+ finished shipments`}
        />
        <KPICard
          icon={Undo2} label="RTO Rate" value={kpis.rtoRate} format="percent"
          gradientFrom="#f97316" gradientTo="#f43f5e" delay={0.4} animateKey={animateKey}
          sublabel={`${n(kpis.rtoCount)} RTO of ${n(kpis.closed)} finished shipments`}
        />
      </div>
      <p className="-mt-2 text-xs text-ink-500 dark:text-white/40">
        Success rate = delivered ÷ (delivered + RTO) for orders placed in the period · best / worst ranked among couriers with {kpis.minClosed}+ finished shipments ·
        click a courier to filter, double-click for its products
      </p>

      {/* Deliveries vs average */}
      <ChartCard
        title="Deliveries Completed vs Average"
        subtitle={granularity === 'day'
          ? 'Deliveries per day (by delivered date) against the 7-day average and the period average · click a point to filter, double-click for products'
          : 'Deliveries per week (by delivered date) against the 4-week average and the period average · click a point to filter, double-click for products'}
        delay={0.1}
        icon={<LineChart className="h-4 w-4 text-emerald-500" />}
        actions={<SegmentedToggle value={granularity} onChange={(v) => setGran(v as 'day' | 'week')} options={[['day', 'Daily'], ['week', 'Weekly']]} />}
      >
        {data.daily.length === 0 ? (
          <p className="py-16 text-center text-sm text-ink-500 dark:text-white/50">No deliveries in this period.</p>
        ) : (
          <LineCompareChart
            key={`daily-${animateKey}`}
            labels={trend.labels}
            values={trend.values}
            compare={trend.compare}
            reference={trend.reference}
            onSelect={(i) => onCrossFilter({ deliveredStart: trend.ranges[i].start, deliveredEnd: trend.ranges[i].end })}
            onOpen={(i) => open({ deliveredStart: trend.ranges[i].start, deliveredEnd: trend.ranges[i].end, status: 'delivered' }, 'Delivered', trend.labels[i])}
            activeIndex={trendActive}
            valueLabel="Delivered"
            compareLabel={granularity === 'day' ? '7-day average' : '4-week average'}
            referenceLabel={granularity === 'day' ? 'Period average / day' : 'Period average / week'}
            height={290}
          />
        )}
      </ChartCard>

      {/* Deliveries by partner + outcome */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <ChartCard
          title="Deliveries by Partner"
          subtitle="Deliveries completed in the period · click to filter, double-click for products"
          delay={0.15}
          icon={<BarChart3 className="h-4 w-4 text-violet-500" />}
        >
          {byCompleted.length === 0 ? (
            <p className="py-16 text-center text-sm text-ink-500 dark:text-white/50">No deliveries in this period.</p>
          ) : (
            <HBarChart
              key={`bar-${animateKey}`}
              data={byCompleted.map((p) => ({ label: p.name, value: p.completed }))}
              valueFormat="number"
              animateKey={animateKey}
              gradientFrom="#10b981"
              gradientTo="#06b6d4"
              onSelect={(i) => pickPartner(byCompleted[i].name)}
              onOpen={(i) => openPartner(byCompleted[i].name)}
              activeLabel={active}
            />
          )}
        </ChartCard>

        <ChartCard
          title="Shipment Outcome by Partner"
          subtitle="Orders placed in the period: delivered, in transit, waiting and RTO"
          delay={0.2}
          icon={<Gauge className="h-4 w-4 text-amber-500" />}
          fill
        >
          <OutcomeBars partners={byShipments} active={active} onSelect={pickPartner} onOpen={openPartner} />
        </ChartCard>
      </div>

      {/* Scorecard */}
      <ChartCard
        title="Partner Scorecard"
        subtitle="Everything per courier — click a row to filter, double-click for products"
        delay={0.2}
        icon={<Table2 className="h-4 w-4 text-cyan-500" />}
      >
        <Scorecard partners={byShipments} best={kpis.best?.name} worst={kpis.worst?.name} active={active} onSelect={pickPartner} onOpen={openPartner} />
      </ChartCard>

      {/* Time + speed */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <ChartCard
          title="Days Taken to Deliver"
          subtitle="How many deliveries took how long (order date → delivered date) · click to filter, double-click for products"
          delay={0.25}
          icon={<Hourglass className="h-4 w-4 text-cyan-500" />}
          fill
        >
          <BarChart
            key={`time-${animateKey}`}
            data={data.timeBuckets}
            valueFormat="number"
            height="100%"
            big
            animateKey={animateKey}
            gradientFrom="#06b6d4"
            gradientTo="#3b82f6"
            onSelect={(i) => onCrossFilter({ deliveryDays: data.timeBuckets[i].range })}
            onOpen={(i) => open({ deliveryDays: data.timeBuckets[i].range, status: 'delivered' }, 'Days to deliver', data.timeBuckets[i].label)}
            activeLabel={data.timeBuckets.find((b) => b.range === filters.deliveryDays)?.label}
          />
        </ChartCard>
        <ChartCard
          title="Average Days to Deliver by Partner"
          subtitle="Fastest first · click to filter, double-click for products"
          delay={0.3}
          icon={<Timer className="h-4 w-4 text-blue-500" />}
        >
          {withDays.length === 0 ? (
            <p className="py-16 text-center text-sm text-ink-500 dark:text-white/50">No deliveries in this period.</p>
          ) : (
            <HBarChart
              key={`days-${animateKey}`}
              data={withDays.map((p) => ({ label: p.name, value: Math.round(p.avgDays * 10) / 10 }))}
              valueFormat="number"
              valueFormatter={(v) => `${v.toFixed(1)} d`}
              animateKey={animateKey}
              gradientFrom="#3b82f6"
              gradientTo="#8b5cf6"
              onSelect={(i) => pickPartner(withDays[i].name)}
              onOpen={(i) => openPartner(withDays[i].name)}
              activeLabel={active}
            />
          )}
        </ChartCard>
      </div>

      {/* RTO + states + payment */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <ChartCard
          title="RTO by Partner"
          subtitle="Returned-to-origin shipments · click to filter, double-click for the RTO products"
          delay={0.3}
          icon={<Undo2 className="h-4 w-4 text-rose-500" />}
        >
          {withRto.length === 0 ? (
            <p className="py-16 text-center text-sm text-ink-500 dark:text-white/50">No RTO in this period.</p>
          ) : (
            <HBarChart
              key={`rto-${animateKey}`}
              data={withRto.map((p) => ({ label: p.name, value: p.rto }))}
              valueFormat="number"
              animateKey={animateKey}
              gradientFrom="#f97316"
              gradientTo="#f43f5e"
              onSelect={(i) => pickPartner(withRto[i].name)}
              onOpen={(i) => open({ deliveryPartner: withRto[i].name, status: 'rto' }, 'RTO · partner', withRto[i].name)}
              activeLabel={active}
            />
          )}
        </ChartCard>
        <ChartCard
          title="Deliveries by State"
          subtitle="Top 8 · click to filter, double-click for products"
          delay={0.35}
          icon={<MapPin className="h-4 w-4 text-emerald-500" />}
        >
          {data.byState.length === 0 ? (
            <p className="py-16 text-center text-sm text-ink-500 dark:text-white/50">No deliveries in this period.</p>
          ) : (
            <HBarChart
              key={`state-${animateKey}`}
              data={data.byState}
              valueFormat="number"
              animateKey={animateKey}
              gradientFrom="#10b981"
              gradientTo="#14b8a6"
              onSelect={(i) => onCrossFilter({ state: data.byState[i].label })}
              onOpen={(i) => open({ state: data.byState[i].label }, 'State', data.byState[i].label)}
              activeLabel={filters.state}
            />
          )}
        </ChartCard>
        <ChartCard
          title="COD vs Prepaid Success"
          subtitle="Delivered ÷ (delivered + RTO) · click to filter, double-click for products"
          delay={0.4}
          icon={<Wallet className="h-4 w-4 text-amber-500" />}
        >
          <div className="space-y-6 py-4">
            {data.payment.map((p) => (
              <div
                key={p.mode}
                className="cursor-pointer"
                style={{ opacity: filters.paymentMode !== 'All' && filters.paymentMode !== p.mode ? 0.4 : 1 }}
                {...clickableProps(0, {
                  onSelect: () => onCrossFilter({ paymentMode: p.mode }),
                  onOpen: () => open({ paymentMode: p.mode }, 'Payment', p.mode),
                }, p.mode)}
              >
                <div className="mb-1.5 flex items-baseline justify-between">
                  <span className="text-sm font-semibold text-ink-800 dark:text-white/90">{p.mode}</span>
                  <span className={`text-xl font-bold tabular-nums ${rateTone(p.rate)}`}>{pct(p.rate)}</span>
                </div>
                <div className="flex h-3 overflow-hidden rounded-full bg-ink-100 dark:bg-white/10">
                  <div className="h-full bg-gradient-to-r from-emerald-500 to-teal-400 transition-all duration-700" style={{ width: `${p.delivered + p.rto ? (p.delivered / (p.delivered + p.rto)) * 100 : 0}%` }} />
                  <div className="h-full bg-gradient-to-r from-orange-500 to-rose-500 transition-all duration-700" style={{ width: `${p.delivered + p.rto ? (p.rto / (p.delivered + p.rto)) * 100 : 0}%` }} />
                </div>
                <p className="mt-1 text-xs text-ink-500 dark:text-white/50">{n(p.delivered)} delivered · {n(p.rto)} RTO</p>
              </div>
            ))}
          </div>
        </ChartCard>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

function OutcomeBars({ partners, active, onSelect, onOpen }: {
  partners: PartnerStat[]; active?: string; onSelect: (p: string) => void; onOpen: (p: string) => void;
}) {
  if (!partners.length) return <p className="py-16 text-center text-sm text-ink-500 dark:text-white/50">No shipments in this period.</p>;
  const max = Math.max(...partners.map((p) => p.shipments), 1);
  const SEG = [
    { key: 'delivered', label: 'Delivered', cls: 'from-emerald-500 to-teal-400', dot: '#10b981' },
    { key: 'inTransit', label: 'In transit', cls: 'from-cyan-500 to-sky-400', dot: '#06b6d4' },
    { key: 'waiting', label: 'Waiting', cls: 'from-slate-400 to-slate-300', dot: '#94a3b8' },
    { key: 'rto', label: 'RTO', cls: 'from-orange-500 to-rose-500', dot: '#f43f5e' },
  ] as const;
  return (
    <div className="flex flex-1 flex-col">
      <div className="mb-3 flex flex-wrap gap-3 text-xs text-ink-600 dark:text-white/70">
        {SEG.map((s) => (
          <span key={s.key} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.dot }} />{s.label}</span>
        ))}
      </div>
      {/* Every partner shown; rows spread out to use the full card height */}
      <div className="flex flex-1 flex-col justify-around gap-2">
        {partners.map((p, i) => (
          <div
            key={p.name}
            className="grid grid-cols-[minmax(90px,140px)_1fr_auto] items-center gap-3 cursor-pointer"
            style={{ opacity: active && active !== p.name ? 0.35 : 1 }}
            {...clickableProps(i, { onSelect: () => onSelect(p.name), onOpen: () => onOpen(p.name) }, p.name)}
          >
            <span className="truncate text-xs font-medium text-ink-700 dark:text-white/80" title={p.name}>{p.name}</span>
            <div className="flex h-5 overflow-hidden rounded-md bg-ink-100/60 dark:bg-white/5" style={{ width: `${Math.max(6, (p.shipments / max) * 100)}%` }}>
              {SEG.map((s) => {
                const v = p[s.key];
                return v > 0 ? (
                  <div key={s.key} className={`h-full bg-gradient-to-r ${s.cls}`} style={{ width: `${(v / p.shipments) * 100}%` }} title={`${s.label}: ${v}`} />
                ) : null;
              })}
            </div>
            <span className="w-24 text-right text-xs tabular-nums text-ink-500 dark:text-white/60">
              {n(p.shipments)} · <b className={rateTone(p.successRate)}>{p.delivered + p.rto ? pct(p.successRate) : '—'}</b>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Scorecard({ partners, best, worst, active, onSelect, onOpen }: {
  partners: PartnerStat[]; best?: string; worst?: string; active?: string; onSelect: (p: string) => void; onOpen: (p: string) => void;
}) {
  if (!partners.length) return <p className="py-10 text-center text-sm text-ink-500 dark:text-white/50">No shipments in this period.</p>;
  const th = 'px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-ink-500 dark:text-white/50';
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[860px] text-sm">
        <thead>
          <tr className="border-b border-ink-200 dark:border-white/10">
            <th className={`${th} text-left`}>Partner</th>
            <th className={`${th} text-right`}>Shipments</th>
            <th className={`${th} text-right`}>Delivered</th>
            <th className={`${th} text-right`}>In transit</th>
            <th className={`${th} text-right`}>RTO</th>
            <th className={`${th} text-right`}>Success rate</th>
            <th className={`${th} text-right`}>Completed in period</th>
            <th className={`${th} text-right`}>Delivered value</th>
            <th className={`${th} text-right`}>Avg days</th>
            <th className={`${th} text-right`}>COD share</th>
          </tr>
        </thead>
        <tbody>
          {partners.map((p, i) => (
            <tr
              key={p.name}
              className={`border-b border-ink-100 dark:border-white/5 cursor-pointer transition-colors hover:bg-ink-50 dark:hover:bg-white/5 ${active === p.name ? 'bg-brand-500/10' : ''}`}
              style={{ opacity: active && active !== p.name ? 0.45 : 1 }}
              {...clickableProps(i, { onSelect: () => onSelect(p.name), onOpen: () => onOpen(p.name) }, p.name)}
            >
              <td className="px-3 py-2.5 font-medium text-ink-900 dark:text-white">
                {p.name}
                {p.name === best && <span className="ml-2 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-300">BEST</span>}
                {p.name === worst && <span className="ml-2 rounded-full bg-rose-500/15 px-2 py-0.5 text-[10px] font-semibold text-rose-600 dark:text-rose-300">WORST</span>}
              </td>
              <td className="px-3 py-2.5 text-right tabular-nums text-ink-700 dark:text-white/80">{n(p.shipments)}</td>
              <td className="px-3 py-2.5 text-right tabular-nums text-emerald-600 dark:text-emerald-400">{n(p.delivered)}</td>
              <td className="px-3 py-2.5 text-right tabular-nums text-cyan-600 dark:text-cyan-400">{n(p.inTransit)}</td>
              <td className="px-3 py-2.5 text-right tabular-nums text-rose-600 dark:text-rose-400">{n(p.rto)}</td>
              <td className={`px-3 py-2.5 text-right font-semibold tabular-nums ${rateTone(p.successRate)}`}>{p.delivered + p.rto ? pct(p.successRate) : '—'}</td>
              <td className="px-3 py-2.5 text-right tabular-nums text-ink-700 dark:text-white/80">{n(p.completed)}</td>
              <td className="px-3 py-2.5 text-right tabular-nums text-ink-700 dark:text-white/80">{formatCurrency(p.completedValue, true)}</td>
              <td className="px-3 py-2.5 text-right tabular-nums text-ink-700 dark:text-white/80">{p.completed ? p.avgDays.toFixed(1) : '—'}</td>
              <td className="px-3 py-2.5 text-right tabular-nums text-ink-700 dark:text-white/80">{pct(p.codShare)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
