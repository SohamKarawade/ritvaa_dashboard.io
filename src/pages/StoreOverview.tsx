import { useEffect, useMemo, useState } from 'react';
import {
  IndianRupee, ShoppingBag, TrendingUp, Repeat, Users, Percent, RotateCcw, Hourglass,
  ArrowLeftRight, Undo2, PackageX,
  LineChart, BarChart3, PieChart, Tag, Layers, Store, Package, Factory, Search, X, Gem, Map as MapIcon, Grid3x3, Clock, CalendarDays,
  CreditCard, UserCheck, MapPin, Wallet,
} from 'lucide-react';

import {
  computeStoreKpis, computeStoreTimeSeries, computeBillPipeline, computeStoreUnitsBy, computeStoreRevenueBy,
  computeStoreStoreStats, computeStoreVendorStats, computeStorePriceHeat, computeStoreMapRows,
  recentBills, buildStoreGallery, countStoreLineBills, getStoreBill, storeVersion, computeSalesByDay, computeSalesByTime,
  computeStoreGeo, storeExportData,
  type StoreFilters, type StoreDim,
} from '@/lib/storeData';
import { GrainToggle, groupSeries, type Grain } from '@/components/TrendGrain';
import { analyseStore, loadStoreTeam, periodBounds, type StoreData } from '@/lib/teams';
import { exportDataSheets, useExportOverride } from '@/lib/excelExport';
import { SkuGallery } from '@/components/SkuGallery';
import { VendorTiles } from '@/components/VendorTiles';
import { KPICard } from '@/components/KPICard';
import { RiskCard } from '@/components/RiskCard';
import { ChartCard } from '@/components/ChartCard';
import { AreaChart } from '@/components/charts/AreaChart';
import { DonutChart } from '@/components/charts/DonutChart';
import { HBarChart } from '@/components/charts/HBarChart';
import { PipelineChart, type PipelineStage } from '@/components/charts/PipelineChart';
import { InfoDonut } from '@/components/charts/InfoDonut';
import { DualAxisBars } from '@/components/charts/DualAxisBars';
import { IndiaMap, type MapMetric } from '@/components/charts/IndiaMap';
import { PriceHeatmap, type HeatDim, type HeatMeasure, type HeatSelection } from '@/components/charts/PriceHeatmap';
import { BarChart } from '@/components/charts/BarChart';
import { StoreBillsTable } from '@/components/StoreBillsTable';
import { formatCurrency, formatNumber } from '@/lib/format';
import { periodLabel, timeKpi } from '@/pages/Overview';
import { ForecastPanel } from '@/components/ForecastGauges';
import { forecastMonth, type DayPoint } from '@/lib/forecast';
import { filterBills, storePeriod, defaultStoreFilters } from '@/lib/storeData';
import { BrainCircuit } from 'lucide-react';

/**
 * Store Dashboard → Overview. Same layout, cards and charts as the online
 * Overview, with the store's numbers (Odoo bills). See lib/storeData.ts for
 * how every number is worked out.
 */

interface StoreOverviewProps {
  filters: StoreFilters;
  /** Single click on a chart: filter the page (clicking the same thing again undoes it). */
  onCrossFilter: (patch: Partial<StoreFilters>) => void;
  /** Bill picked in the top-bar search: show its products. */
  openBillId?: string | null;
  onBillShown?: () => void;
}

const chartColors = {
  violet: '#8b5cf6', cyan: '#06b6d4', emerald: '#10b981', amber: '#f59e0b', rose: '#f43f5e',
  blue: '#3b82f6', indigo: '#6366f1', teal: '#14b8a6', orange: '#f97316', pink: '#ec4899',
};
const categoryPalette = [
  '#8b5cf6', '#06b6d4', '#f43f5e', '#f59e0b', '#10b981', '#6366f1',
  '#ec4899', '#14b8a6', '#f97316', '#3b82f6', '#a855f7', '#eab308',
];

const BILL_STAGES: Record<string, PipelineStage> = {
  Sale: { label: 'Sale', color: '#10b981', color2: '#34d399' },
  'Sale + Return': { label: 'Sale + Return', color: '#f59e0b', color2: '#fbbf24' },
  'Partial Return + Replace': { label: 'Partial Return + Replace', color: '#8b5cf6', color2: '#22d3ee' },
  Return: { label: 'Return', color: '#ef4444', color2: '#f87171' },
};

const MAP_METRICS: MapMetric[] = [
  { key: 'orders', label: 'Orders', topLabel: 'Most orders', format: 'number', ramp: 'violet' },
  { key: 'revenue', label: 'Revenue', topLabel: 'Top revenue', format: 'currency', ramp: 'emerald' },
  { key: 'pieces', label: 'Pieces', topLabel: 'Most pieces', format: 'number', ramp: 'cyan' },
  { key: 'returns', label: 'With a return', topLabel: 'Most bills with a return', format: 'number', ramp: 'rose', rate: true },
];
const HEAT_DIMS: HeatDim[] = [
  { key: 'category', label: 'Category' },
  { key: 'collection', label: 'Collection' },
  { key: 'brand', label: 'Brand' },
  { key: 'store', label: 'Store' },
  { key: 'vendor', label: 'Vendor' },
];
const HEAT_MEASURES: HeatMeasure[] = [
  { key: 'qty', label: 'Qty sold', format: 'number', ramp: 'violet' },
  { key: 'revenue', label: 'Revenue', format: 'currency', ramp: 'emerald' },
  { key: 'returned', label: 'Returned', format: 'number', ramp: 'rose', rate: true },
];

interface GalleryState {
  patch: Partial<StoreFilters>;
  title: string;
  value: string;
}

export function StoreOverview({ filters, onCrossFilter, openBillId, onBillShown }: StoreOverviewProps) {
  const animateKey = JSON.stringify(filters) + storeVersion;

  const [unitsDim, setUnitsDim] = useState<'category' | 'collection'>('category');
  const units = useMemo(() => computeStoreUnitsBy(filters, unitsDim), [filters, unitsDim]); // eslint-disable-line react-hooks/exhaustive-deps
  const genderUnits = useMemo(() => computeStoreUnitsBy(filters, 'gender'), [animateKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const brandUnits = useMemo(() => computeStoreUnitsBy(filters, 'brand'), [animateKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const allVendorStats = useMemo(() => computeStoreVendorStats(filters), [animateKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const [vendorQuery, setVendorQuery] = useState('');
  const vendorStats = useMemo(() => {
    const q = vendorQuery.trim().toLowerCase();
    return q ? allVendorStats.filter((v) => v.name.toLowerCase().includes(q)) : allVendorStats;
  }, [allVendorStats, vendorQuery]);

  // Double click anywhere -> product page for that item
  const [gallery, setGallery] = useState<GalleryState | null>(null);
  const galleryFilters = useMemo(() => (gallery ? { ...filters, ...gallery.patch } : null), [filters, gallery]);
  const galleryData = useMemo(() => (galleryFilters ? buildStoreGallery(galleryFilters) : null), [galleryFilters]);
  const open = (patch: Partial<StoreFilters>, title: string, value: string) => setGallery({ patch, title, value });
  useEffect(() => { document.querySelector('main')?.scrollTo({ top: 0 }); }, [gallery]);
  // A bill picked in the search box: its products
  useEffect(() => {
    if (!openBillId) return;
    const b = getStoreBill(openBillId);
    if (b) setGallery({ patch: { orderId: b.id, billType: b.type === 'Return' ? b.stage : filters.billType }, title: 'Bill', value: b.id });
    onBillShown?.();
  }, [openBillId]); // eslint-disable-line react-hooks/exhaustive-deps

  const active = (v: string | undefined) => (v && v !== 'All' ? v : undefined);
  const dayFilter = filters.dateRange === 'custom' && filters.customStart && filters.customStart === filters.customEnd ? filters.customStart : undefined;

  const kpis = useMemo(() => computeStoreKpis(filters), [animateKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // Revenue / Orders over time: one Week / Month / Full slicer for both charts
  const [grain, setGrain] = useState<Grain>('full');
  const timeSeries = useMemo(() => groupSeries(computeStoreTimeSeries(filters), grain), [animateKey, grain]); // eslint-disable-line react-hooks/exhaustive-deps
  const pointPatch = (i: number): Partial<StoreFilters> | null => {
    const t = timeSeries[i];
    return t?.start && t.end ? { dateRange: 'custom', customStart: t.start, customEnd: t.end } : null;
  };
  // Sales Person Performance: StoreDesk - customers each sales person attended and how many bought
  const [team, setTeam] = useState<StoreData | null>(null);
  const [teamErr, setTeamErr] = useState('');
  useEffect(() => { loadStoreTeam().then(setTeam).catch((e) => setTeamErr(e instanceof Error ? e.message : String(e))); }, []);
  const sellers = useMemo(() => {
    if (!team?.rows) return [];
    const { start, end } = periodBounds(filters as never);
    return analyseStore(team.rows.filter((r) => r.date >= start && r.date <= end)).people
      .sort((a, b) => b.converted - a.converted || b.hosted - a.hosted);
  }, [team, animateKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const geoState = useMemo(() => computeStoreGeo(filters, 'state'), [animateKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const geoCity = useMemo(() => computeStoreGeo(filters, 'city'), [animateKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Export Excel on the Overview: every bill + every product line on them (no KPIs / graphs)
  useExportOverride(() => {
    const { bills: bs, lines } = storeExportData(filters);
    const byId = new Map(bs.map((b) => [b.id, b]));
    const billRows = bs.map((b) => ({
      'Bill ID': b.id, Date: b.date, Time: b.hour != null ? `${String(b.hour).padStart(2, '0')}:00` : '', 'Bill Type': b.type, Stage: b.stage,
      Store: b.store, Salesperson: b.salesperson, Customer: b.customer, City: b.city, State: b.state, Pincode: b.pincode,
      'Pieces Sold': b.saleQty, 'Pieces Returned': b.returnQty, 'Sale Amount (₹)': b.saleAmt, 'Return Amount (₹)': b.returnAmt, 'Net (₹)': b.net,
      'Replaced By': b.replacedBy.join(', '),
    }));
    const lineRows = lines.map((l) => ({
      'Bill ID': l.billId, Date: l.date, 'Bill Type': byId.get(l.billId)?.type ?? '', Line: l.isReturn ? 'Return' : 'Sale',
      SKU: l.sku, 'Product Name': l.name, Category: l.category, Collection: l.collection, Brand: l.brand, Vendor: l.vendor, Gender: l.gender,
      Qty: l.qty, 'Price of one (₹)': l.price, 'Amount (₹)': l.amount, Store: l.store, Salesperson: byId.get(l.billId)?.salesperson ?? '',
    }));
    const note = `Store · ${periodLabel(filters as never)} · every bill (returns included) and every product line on them`;
    exportDataSheets('Ritvaa_Overview_Store', [
      { name: 'Bills', title: 'Bills - Store', lines: [note], rows: billRows, empty: 'No bills.' },
      { name: 'Products', title: 'Product lines - Store', lines: [note], rows: lineRows, empty: 'No product lines.' },
    ]);
  });
  const pipeline = useMemo(() => computeBillPipeline(filters), [animateKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // Forecast speedometers: bills / revenue per day over the whole history, every filter except the dates
  // (same counting as the KPIs: fully returned bills left out unless a bill type is picked)
  const forecast = useMemo(() => {
    const all = filterBills(filters, ['dateRange']);
    const picked = (filters.billType && filters.billType !== 'All') || !!filters.orderId;
    const counted = picked ? all : all.filter((b) => b.type !== 'Return');
    const m = new Map<string, DayPoint>();
    for (const b of counted) {
      const p = m.get(b.date) ?? { date: b.date, orders: 0, revenue: 0 };
      p.orders += 1; p.revenue += b.net;
      m.set(b.date, p);
    }
    // Whole data span (no filters), so a filter never moves the month / day
    let first = '', last = '';
    for (const b of filterBills(defaultStoreFilters)) { if (!first || b.date < first) first = b.date; if (!last || b.date > last) last = b.date; }
    return first ? forecastMonth([...m.values()], storePeriod(filters).end, undefined, { first, last }) : null;
  }, [animateKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const monthPatch = (): Partial<StoreFilters> => (forecast ? { dateRange: 'custom', customStart: forecast.monthStart, customEnd: forecast.asOf } : {});
  const byCategory = useMemo(() => computeStoreRevenueBy(filters, 'category'), [animateKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const byCollection = useMemo(() => computeStoreRevenueBy(filters, 'collection'), [animateKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const storeStats = useMemo(() => computeStoreStoreStats(filters), [animateKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const byDay = useMemo(() => computeSalesByDay(filters), [animateKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const byTime = useMemo(() => computeSalesByTime(filters), [animateKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const [dayMeasure, setDayMeasure] = useState<'revenue' | 'orders'>('revenue');
  const [timeMeasure, setTimeMeasure] = useState<'revenue' | 'orders'>('revenue');
  const heatItems = useMemo(() => computeStorePriceHeat(filters), [animateKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const map = useMemo(() => computeStoreMapRows(filters), [animateKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const bills = useMemo(() => recentBills(filters), [animateKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const heatPatch = (sel: HeatSelection): Partial<StoreFilters> => ({
    ...(sel.dim && sel.value ? { [sel.dim]: sel.value } : {}),
    ...(sel.band ? { price: sel.band } : {}),
  });

  if (gallery && galleryData && galleryFilters) {
    const note = galleryFilters.orderId
      ? 'every product in this bill'
      : galleryFilters.billType === 'Return'
        ? 'store bills · products returned'
        : galleryFilters.billType !== 'All'
          ? `store bills of type ${galleryFilters.billType} · products sold`
          : 'store bills (Sale and Sale + Return) · products sold';
    return (
      <div className="px-3 py-4 sm:px-6 sm:py-6">
        <SkuGallery title={gallery.title} value={gallery.value} note={note} gallery={galleryData}
          periodLabel={periodLabel(galleryFilters as never)} onBack={() => setGallery(null)} backLabel="Back to Store Overview" stockSource="store" />
      </div>
    );
  }

  const unitsTotal = brandUnits.reduce((s, b) => s + b.units, 0);
  const storeRevenue = storeStats.reduce((s, x) => s + x.revenue, 0);

  return (
    <div className="px-3 py-4 sm:px-6 sm:py-6 space-y-4 sm:space-y-6">
      {/* KPI Row: same 10 places as the Ritvaa HO side */}
      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3 sm:gap-4">
        <KPICard icon={IndianRupee} label="Total Revenue" value={kpis.revenue} format="currency"
          gradientFrom="#8b5cf6" gradientTo="#06b6d4" delay={0.05} animateKey={animateKey} sublabel="Fully returned bills left out" />
        <KPICard icon={ShoppingBag} label="Total Orders" value={kpis.orders} format="number"
          gradientFrom="#3b82f6" gradientTo="#6366f1" delay={0.1} animateKey={animateKey} sublabel={`${formatNumber(kpis.allBills)} bills incl. returns`} />
        <KPICard icon={Users} label="Visiting Customers" value={kpis.visiting} format="number"
          gradientFrom="#10b981" gradientTo="#14b8a6" delay={0.15} animateKey={animateKey}
          sublabel={kpis.visitorsApplied ? `${formatNumber(kpis.withBill)} with a bill + ${formatNumber(kpis.visitors)} who didn't buy` : `${formatNumber(kpis.withBill)} with a bill (non-buyers need dates only)`} />
        <KPICard icon={Wallet} label="Revenue" value={kpis.revenue} format="currency"
          gradientFrom="#14b8a6" gradientTo="#06b6d4" delay={0.2} animateKey={animateKey} sublabel="Paid at the counter (= delivered)" />
        <KPICard icon={Percent} label="Conversion Rate" value={kpis.conversion} format="percent"
          gradientFrom="#22c55e" gradientTo="#10b981" delay={0.25} animateKey={animateKey}
          sublabel={`${formatNumber(kpis.purchasers)} bought of ${formatNumber(kpis.visiting)} visiting`} />
        <KPICard icon={TrendingUp} label="Avg Order Value" value={kpis.aov} format="currency"
          gradientFrom="#f59e0b" gradientTo="#f97316" delay={0.3} animateKey={animateKey} sublabel="Revenue ÷ bills" />
        <KPICard icon={Repeat} label="Repeat Customers" value={kpis.repeatRate} format="percent"
          gradientFrom="#ec4899" gradientTo="#8b5cf6" delay={0.35} animateKey={animateKey}
          sublabel={`${formatNumber(kpis.repeatCustomers)} of ${formatNumber(kpis.saleBuyers)} buyers came back`} />
        <KPICard icon={UserCheck} label="Purchasing Customers" value={kpis.purchasers} format="number"
          gradientFrom="#06b6d4" gradientTo="#3b82f6" delay={0.4} animateKey={animateKey} sublabel="Customers who bought (behind conversion)" />
        <KPICard icon={RotateCcw} label="Avg Customer Visit Again" {...timeKpi(kpis.visitAgainHours)}
          gradientFrom="#0ea5e9" gradientTo="#6366f1" delay={0.45} animateKey={animateKey}
          sublabel={kpis.visitGaps ? 'Until a repeat customer comes back' : 'No repeat visit yet'} />
        <KPICard icon={Hourglass} label="Time Between 2 Purchases" {...timeKpi(kpis.purchaseGapHours)}
          gradientFrom="#a855f7" gradientTo="#ec4899" delay={0.5} animateKey={animateKey} sublabel="Average gap from one sale to the next" />
      </div>

      <p className="-mt-2 text-xs text-ink-500 dark:text-white/40">
        Tip: click any bar, slice or point to filter the whole page · double-click it to see the products sold
      </p>

      {/* Returns row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <RiskCard icon={ArrowLeftRight} label="Return + Sale Count" value={kpis.exchange.bills} format="number"
          gradientFrom="#f59e0b" gradientTo="#fbbf24" delay={0.35} animateKey={animateKey}
          hint={`Partly Returned bills: ${formatNumber(kpis.exchange.soldPieces)} pieces sold, ${formatNumber(kpis.exchange.returnedPieces)} returned`} />
        <RiskCard icon={PackageX} label="Return + Sale Revenue" value={kpis.exchange.value} format="currency"
          gradientFrom="#f97316" gradientTo="#fb923c" delay={0.4} animateKey={animateKey}
          hint={`What stayed sold on the Partly Returned bills: sold ${formatCurrency(kpis.exchange.sold, true)} − returned ${formatCurrency(kpis.exchange.returned, true)}`} />
        <RiskCard icon={Undo2} label="Return Count" value={kpis.returns.bills} format="number"
          gradientFrom="#ef4444" gradientTo="#f87171" delay={0.45} animateKey={animateKey}
          hint={`Fully Returned bills (${formatNumber(kpis.returns.pieces)} pieces returned)`} />
        <RiskCard icon={PackageX} label="Return Value" value={kpis.returns.value} format="currency"
          gradientFrom="#f43f5e" gradientTo="#fb7185" delay={0.5} animateKey={animateKey}
          hint="Amount returned on the Fully Returned bills" />
      </div>

      {/* Revenue & Orders over time */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ChartCard title="Revenue Over Time" subtitle="Fully returned bills left out" delay={0.1} icon={<LineChart className="h-4 w-4 text-brand-500" />}
          actions={<GrainToggle value={grain} onChange={setGrain} />}>
          <AreaChart key={`rev-${grain}-${animateKey}`}
            onSelect={(i) => { const p = pointPatch(i); if (p) onCrossFilter(p); }}
            onOpen={(i) => { const p = pointPatch(i); if (p) open(p, grain === 'full' ? 'Date' : grain === 'week' ? 'Week' : 'Month', timeSeries[i].label); }}
            activeIndex={dayFilter ? timeSeries.findIndex((t) => t.date === dayFilter) : undefined}
            data={timeSeries.map((t) => ({ label: t.label, value: t.revenue }))}
            valueFormat="currency" color={chartColors.violet} color2={chartColors.cyan} animateKey={animateKey} showTrendline />
        </ChartCard>
        <ChartCard title="Orders Over Time" subtitle="Bills placed (fully returned left out)" delay={0.15} icon={<BarChart3 className="h-4 w-4 text-blue-500" />}
          actions={<GrainToggle value={grain} onChange={setGrain} />}>
          <AreaChart key={`ord-${grain}-${animateKey}`}
            onSelect={(i) => { const p = pointPatch(i); if (p) onCrossFilter(p); }}
            onOpen={(i) => { const p = pointPatch(i); if (p) open(p, grain === 'full' ? 'Date' : grain === 'week' ? 'Week' : 'Month', timeSeries[i].label); }}
            activeIndex={dayFilter ? timeSeries.findIndex((t) => t.date === dayFilter) : undefined}
            data={timeSeries.map((t) => ({ label: t.label, value: t.orders }))}
            valueFormat="number" color={chartColors.blue} color2={chartColors.indigo} animateKey={animateKey} showTrendline />
        </ChartCard>
      </div>

      {/* Bill type pipeline — full row */}
      <ChartCard title="Order Status Pipeline" subtitle="Bills by Return Status: Sale = not returned · Sale + Return = partly returned · Partial Return + Replace = returned, and the customer bought something the same day (exchange) · Return = fully returned" delay={0.2} icon={<Layers className="h-4 w-4 text-emerald-500" />}>
        <PipelineChart key={`pipe-${animateKey}`} data={pipeline} stages={BILL_STAGES} animateKey={animateKey}
          onSelect={(i) => onCrossFilter({ billType: pipeline[i].status })}
          onOpen={(i) => open({ billType: pipeline[i].status }, 'Bill type', pipeline[i].status)}
          activeStatus={active(filters.billType)} />
      </ChartCard>

      {/* Forecast: 4 speedometers (bills + revenue · to date + full month) */}
      {forecast && (
        <ChartCard title="Forecast — Bills & Revenue" subtitle="Machine-learning forecast from your past months · click a dial to show the month so far, double-click for its products" delay={0.21}
          icon={<BrainCircuit className="h-4 w-4 text-violet-500" />}>
          <ForecastPanel f={forecast} unit="bills" animateKey={animateKey}
            onSelect={() => onCrossFilter(monthPatch())}
            onOpen={() => open(monthPatch(), 'Month', new Date(forecast.monthStart + 'T00:00:00').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }))} />
        </ChartCard>
      )}

      {/* Brand + Payment split (online only) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ChartCard title="By Brand" subtitle="Units sold by brand · click to filter, double-click for products" delay={0.22} icon={<Gem className="h-4 w-4 text-violet-500" />}>
          <div className="flex min-h-[300px] h-full items-center justify-center">
            {brandUnits.length === 0 ? (
              <p className="text-sm text-ink-500 dark:text-white/50 text-center px-6">No brand data for this period.</p>
            ) : (
              <InfoDonut key={`brand-${animateKey}`}
                data={brandUnits.map((b, i) => ({
                  label: b.name, value: b.units,
                  color: ['#8b5cf6', '#f59e0b', '#06b6d4', '#ec4899', '#10b981', '#3b82f6', '#f43f5e', '#64748b'][i % 8],
                  info: [
                    { label: 'Units', value: b.units.toLocaleString('en-IN') },
                    { label: 'Revenue', value: formatCurrency(b.revenue, true) },
                    { label: 'Orders', value: b.orders.toLocaleString('en-IN') },
                  ],
                }))}
                totalInfo={[
                  { label: 'Units', value: unitsTotal.toLocaleString('en-IN') },
                  { label: 'Revenue', value: formatCurrency(brandUnits.reduce((s, b) => s + b.revenue, 0), true) },
                  { label: 'Orders', value: countStoreLineBills(filters).toLocaleString('en-IN') },
                ]}
                totalLabel="All brands" legend="side" size={270} thickness={34} animateKey={animateKey}
                onSelect={(i) => onCrossFilter({ brand: brandUnits[i].name })}
                onOpen={(i) => open({ brand: brandUnits[i].name }, 'Brand', brandUnits[i].name)}
                activeLabel={active(filters.brand)} />
            )}
          </div>
        </ChartCard>
        <ChartCard title="Payment Split" subtitle="COD vs Prepaid" delay={0.25} icon={<CreditCard className="h-4 w-4 text-amber-500" />}>
          <div className="flex min-h-[300px] flex-col items-center justify-center gap-2 px-6 text-center">
            <CreditCard className="h-8 w-8 text-amber-400/50" />
            <p className="text-sm font-medium text-ink-600 dark:text-white/60">Online orders only</p>
            <p className="max-w-[260px] text-xs text-ink-400 dark:text-white/40">Store bills are paid at the counter. Pick Ritvaa HO above to see COD vs Prepaid.</p>
          </div>
        </ChartCard>
      </div>

      {/* Sales persons (left, full height) + Store breakdown & Gender (right, stacked) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ChartCard title="Sales Person Performance" subtitle="StoreDesk · customers each sales person attended and how many bought (converted)" delay={0.3}
          className="lg:row-span-2" icon={<UserCheck className="h-4 w-4 text-cyan-500" />}>
          {!team && !teamErr ? (
            <div className="flex h-[240px] items-center justify-center text-sm text-ink-500 dark:text-white/50">Loading StoreDesk…</div>
          ) : teamErr || team?.ready === false ? (
            <div className="flex h-[240px] items-center justify-center px-6 text-center text-sm text-ink-500 dark:text-white/50">{teamErr || 'StoreDesk sales person data is not set up yet.'}</div>
          ) : sellers.length === 0 ? (
            <div className="flex h-[240px] items-center justify-center text-sm text-ink-500 dark:text-white/50">No StoreDesk customers in these dates.</div>
          ) : (
            <div className="space-y-4">
              <DualAxisBars key={`sp-${animateKey}`} data={sellers.map((p) => ({ label: p.name, a: p.hosted, b: p.converted }))}
                aLabel="Customers attended" bLabel="Converted" height={260} />
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {sellers.map((p) => (
                  <div key={p.code} className="rounded-xl border border-ink-200/60 px-3 py-2 dark:border-white/10">
                    <p className="truncate text-xs font-semibold text-ink-900 dark:text-white" title={p.name}>{p.name}</p>
                    <p className="text-[11px] text-ink-500 dark:text-white/50">{formatNumber(p.converted)} of {formatNumber(p.hosted)} bought · <span className="font-bold text-emerald-600 dark:text-emerald-300">{(p.rate * 100).toFixed(0)}%</span></p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </ChartCard>
        <ChartCard title="Store Breakdown" subtitle="Revenue by store" delay={0.35} icon={<PieChart className="h-4 w-4 text-pink-500" />}>
          {storeStats.length === 0 ? (
            <div className="flex h-[160px] items-center justify-center text-sm text-ink-500 dark:text-white/50">No store bills in this period.</div>
          ) : (
            <DonutChart key={`storebd-${animateKey}`}
              onSelect={(i) => onCrossFilter({ store: storeStats[i].name })}
              onOpen={(i) => open({ store: storeStats[i].name }, 'Store', storeStats[i].name)}
              activeLabel={active(filters.store)}
              data={storeStats.map((c, i) => ({ label: c.name, value: c.revenue, color: Object.values(chartColors)[i % Object.values(chartColors).length] }))}
              centerLabel="Revenue" centerValue={storeRevenue} animateKey={animateKey} />
          )}
        </ChartCard>
        <ChartCard title="By Gender" subtitle="Units sold by gender" delay={0.38} icon={<Users className="h-4 w-4 text-pink-500" />}>
          {genderUnits.length === 0 ? (
            <div className="flex h-[160px] items-center justify-center text-sm text-ink-500 dark:text-white/50 text-center px-6">No gender data for this period.</div>
          ) : (
            <DonutChart key={`gender-${animateKey}`}
              data={genderUnits.map((g, i) => ({ label: g.name, value: g.units, color: ['#ec4899', '#3b82f6', '#8b5cf6', '#f59e0b', '#64748b'][i % 5] }))}
              centerLabel="Units" centerValue={genderUnits.reduce((sum, g) => sum + g.units, 0)} size={190} thickness={28} animateKey={animateKey}
              onSelect={(i) => onCrossFilter({ gender: genderUnits[i].name })}
              onOpen={(i) => open({ gender: genderUnits[i].name }, 'Gender', genderUnits[i].name)}
              activeLabel={active(filters.gender)} />
          )}
        </ChartCard>
      </div>

      {/* Geography: where the customers are from */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ChartCard title="Orders by State" subtitle={map.byStore ? 'Top 8 · bills without a customer address count at their store' : 'Top 8 states'} delay={0.4}
          icon={<MapPin className="h-4 w-4 text-rose-500" />}>
          <HBarChart key={`state-${animateKey}`} data={geoState.map((g) => ({ label: g.name, value: g.orders }))}
            share={kpis.orders} valueFormat="number" gradientFrom={chartColors.rose} gradientTo={chartColors.pink} animateKey={animateKey}
            onSelect={(i) => onCrossFilter({ state: geoState[i].name })}
            onOpen={(i) => open({ state: geoState[i].name }, 'State', geoState[i].name)}
            activeLabel={filters.state} />
        </ChartCard>
        <ChartCard title="Orders by City" subtitle="Top 8 cities" delay={0.45} icon={<MapPin className="h-4 w-4 text-orange-500" />}>
          <HBarChart key={`city-${animateKey}`} data={geoCity.map((g) => ({ label: g.name, value: g.orders }))}
            share={kpis.orders} valueFormat="number" gradientFrom={chartColors.orange} gradientTo={chartColors.amber} animateKey={animateKey}
            onSelect={(i) => onCrossFilter({ city: geoCity[i].name })}
            onOpen={(i) => open({ city: geoCity[i].name }, 'City', geoCity[i].name)}
            activeLabel={filters.city} />
        </ChartCard>
      </div>

      {/* Category / Collection / Stores */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <ChartCard title="By Category" subtitle="Value of pieces sold, by product type" delay={0.5} icon={<Tag className="h-4 w-4 text-violet-500" />}>
          <DonutChart key={`cat-${animateKey}`}
            onSelect={(i) => onCrossFilter({ category: byCategory[i].name })}
            onOpen={(i) => open({ category: byCategory[i].name }, 'Category', byCategory[i].name)}
            activeLabel={active(filters.category)}
            data={byCategory.slice(0, 12).map((c, i) => ({ label: c.name, value: c.revenue, color: categoryPalette[i % categoryPalette.length] }))}
            centerLabel="Revenue" centerValue={byCategory.reduce((s, c) => s + c.revenue, 0)} size={175} thickness={26} compactLegend animateKey={animateKey} />
        </ChartCard>
        <ChartCard title="By Collection" subtitle="Value of pieces sold, by collection" delay={0.55} icon={<Layers className="h-4 w-4 text-teal-500" />}>
          <HBarChart key={`coll-${animateKey}`}
            onSelect={(i) => onCrossFilter({ collection: byCollection[i].name })}
            onOpen={(i) => open({ collection: byCollection[i].name }, 'Collection', byCollection[i].name)}
            activeLabel={active(filters.collection)}
            data={byCollection.slice(0, 8).map((c) => ({ label: c.name, value: c.revenue }))}
            share={byCollection.reduce((sum, c) => sum + c.revenue, 0)} valueFormat="currency" fillHeight
            gradientFrom={chartColors.teal} gradientTo={chartColors.cyan} animateKey={animateKey} />
        </ChartCard>
        <ChartCard title="By Stores" subtitle="Orders & revenue per store · selected dates · fully returned left out" delay={0.6} icon={<Store className="h-4 w-4 text-indigo-500" />}>
          {storeStats.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-[240px] text-center gap-2">
              <Store className="h-8 w-8 text-indigo-400/50" />
              <p className="text-sm font-medium text-ink-600 dark:text-white/60">No store bills in this period</p>
            </div>
          ) : (
            <DualAxisBars key={`stores-${animateKey}`}
              data={storeStats.map((st) => ({ label: st.name, a: st.orders, b: st.revenue }))}
              aLabel="Orders" bLabel="Revenue" bCurrency height={270} share
              onSelect={(i) => onCrossFilter({ store: storeStats[i].name })}
              onOpen={(i) => open({ store: storeStats[i].name }, 'Store', storeStats[i].name)}
              activeLabel={active(filters.store)} />
          )}
        </ChartCard>
      </div>

      {/* By Vendor — its own row */}
      <div className="grid grid-cols-1 gap-4">
        <ChartCard title="By Vendor" subtitle="Orders received and revenue per vendor · click to filter, double-click for products"
          delay={0.62} icon={<Factory className="h-4 w-4 text-amber-500" />}
          actions={
            <div className="relative w-56">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-ink-400 dark:text-white/40 pointer-events-none" />
              <input value={vendorQuery} onChange={(e) => setVendorQuery(e.target.value)} placeholder={`Search ${allVendorStats.length} vendors…`} aria-label="Search vendor"
                className="w-full rounded-lg border border-ink-200 dark:border-white/10 bg-ink-50 dark:bg-white/5 pl-8 pr-7 py-1.5 text-xs text-ink-900 dark:text-white placeholder-ink-400 dark:placeholder-white/40 focus:outline-none focus:ring-2 focus:ring-brand-400/60" />
              {vendorQuery && (
                <button onClick={() => setVendorQuery('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-ink-400 hover:text-ink-700 dark:text-white/40 dark:hover:text-white" aria-label="Clear vendor search">
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          }>
          <VendorTiles stats={vendorStats} activeVendor={active(filters.vendor)}
            onSelect={(i) => onCrossFilter({ vendor: vendorStats[i].name })}
            onOpen={(i) => open({ vendor: vendorStats[i].name }, 'Vendor', vendorStats[i].name)} />
        </ChartCard>
      </div>

      {/* Units sold by category / collection */}
      <ChartCard title="Units Sold by Category / Collection" subtitle="Pieces sold in the store (returned pieces left out) · click to filter, double-click for products"
        delay={0.62} icon={<Package className="h-4 w-4 text-emerald-500" />}
        actions={
          <div className="flex items-center gap-1 rounded-xl bg-ink-100/70 dark:bg-white/5 p-1">
            {(['category', 'collection'] as StoreDim[]).map((d) => (
              <button key={d} onClick={() => setUnitsDim(d as 'category' | 'collection')}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-all ${unitsDim === d ? 'bg-gradient-to-r from-brand-500 to-accent-500 text-white shadow-glow' : 'text-ink-500 dark:text-white/60 hover:text-ink-900 dark:hover:text-white'}`}>
                {d === 'category' ? 'Category' : 'Collection'}
              </button>
            ))}
          </div>
        }>
        {units.length === 0 ? (
          <div className="flex h-[160px] items-center justify-center text-sm text-ink-500 dark:text-white/50 text-center px-6">No product lines for this period.</div>
        ) : (
          <HBarChart key={`units-${unitsDim}-${animateKey}`} data={units.map((u) => ({ label: u.name, value: u.units }))} share valueFormat="number"
            gradientFrom={chartColors.emerald} gradientTo={chartColors.teal} animateKey={animateKey}
            onSelect={(i) => onCrossFilter({ [unitsDim]: units[i].name })}
            onOpen={(i) => open({ [unitsDim]: units[i].name }, unitsDim === 'category' ? 'Category' : 'Collection', units[i].name)}
            activeLabel={active(filters[unitsDim])} />
        )}
      </ChartCard>

      {/* Price heatmap */}
      <ChartCard title="Price Range Heatmap" subtitle="Price of one piece → across · pick what goes down · Returned shows pieces and % of pieces sold" delay={0.63} icon={<Grid3x3 className="h-4 w-4 text-violet-500" />}>
        <PriceHeatmap items={heatItems} dims={HEAT_DIMS} measures={HEAT_MEASURES}
          activeValue={(d) => active((filters as unknown as Record<string, string | undefined>)[d])}
          activeBand={filters.price} baseLabel="pieces sold"
          onSelect={(sel) => onCrossFilter(heatPatch(sel))}
          onOpen={(sel, title, label) => open(heatPatch(sel), title, label)} />
      </ChartCard>

      {/* India map */}
      <ChartCard title="Orders across India"
        subtitle={map.byStore ? 'Bills by where they come from · the bills have no customer address, so each is placed at its store · click a state to zoom in' : 'Bills, revenue & returns by state · click a state to zoom in to its cities'}
        delay={0.64} icon={<MapIcon className="h-4 w-4 text-violet-500" />}>
        <IndiaMap rows={map.rows} metrics={MAP_METRICS} selectedState={filters.state} selectedCity={filters.city} baseLabel="bills"
          onSelectState={(s) => onCrossFilter({ state: s, city: undefined })}
          onOpenState={(s) => open({ state: s, city: undefined }, 'State', s)}
          onSelectCity={(c) => onCrossFilter({ city: c })}
          onOpenCity={(c, s) => open({ state: s, city: c }, 'City', c)}
          onBack={() => onCrossFilter({ state: filters.state, city: filters.city })} />
      </ChartCard>

      {/* Sales by Day / Time — one row each (full width, vertical bars) */}
      <div className="grid grid-cols-1 gap-4">
        <ChartCard title="Sales by Day" subtitle="Day of the week · click a bar to filter, double-click for products" delay={0.4}
          icon={<CalendarDays className="h-4 w-4 text-cyan-500" />} actions={<MeasureToggle value={dayMeasure} onChange={setDayMeasure} />}>
          <BarChart key={`day-${dayMeasure}-${animateKey}`} data={byDay.map((d) => ({ label: d.label, value: d[dayMeasure] }))}
            valueFormat={dayMeasure === 'revenue' ? 'currency' : 'number'} share height={240}
            gradientFrom={chartColors.cyan} gradientTo={chartColors.blue} animateKey={animateKey}
            onSelect={(i) => onCrossFilter({ weekday: byDay[i].key })}
            onOpen={(i) => open({ weekday: byDay[i].key }, 'Day', byDay[i].label)}
            activeLabel={filters.weekday} />
        </ChartCard>
        <ChartCard title="Sales by Time" subtitle={`Time the bill was made · click a bar to filter, double-click for products${byTime.noTime ? ` · ${formatNumber(byTime.noTime)} bills without a time left out` : ''}`} delay={0.42}
          icon={<Clock className="h-4 w-4 text-violet-500" />} actions={<MeasureToggle value={timeMeasure} onChange={setTimeMeasure} />}>
          {byTime.hours.length === 0 ? (
            <div className="flex h-[240px] items-center justify-center text-sm text-ink-500 dark:text-white/50">No bills with a bill time in this period.</div>
          ) : (
            <BarChart key={`time-${timeMeasure}-${animateKey}`} data={byTime.hours.map((d) => ({ label: d.label, value: d[timeMeasure] }))}
              valueFormat={timeMeasure === 'revenue' ? 'currency' : 'number'} share height={240}
              gradientFrom={chartColors.violet} gradientTo={chartColors.pink} animateKey={animateKey}
              onSelect={(i) => onCrossFilter({ hour: byTime.hours[i].key })}
              onOpen={(i) => open({ hour: byTime.hours[i].key }, 'Time', byTime.hours[i].label)}
              activeLabel={byTime.hours.find((h) => h.key === filters.hour)?.label} />
          )}
        </ChartCard>
      </div>

      {/* Bills table */}
      <ChartCard title="Recent Orders" subtitle="Every store bill · click a store, salesperson or type to filter · double-click a row for its products" delay={0.65} icon={<ShoppingBag className="h-4 w-4 text-brand-500" />}>
        <StoreBillsTable key={`bills-${animateKey}`} bills={bills} animateKey={animateKey}
          onSelectCell={(field, value) => onCrossFilter({ [field]: value } as Partial<StoreFilters>)}
          onOpenBill={(b) => open({ orderId: b.id, billType: b.type === 'Return' ? b.stage : filters.billType }, 'Bill', b.id)} />
      </ChartCard>
    </div>
  );
}

function MeasureToggle({ value, onChange }: { value: 'revenue' | 'orders'; onChange: (v: 'revenue' | 'orders') => void }) {
  return (
    <div className="flex items-center gap-1 rounded-xl bg-ink-100/70 dark:bg-white/5 p-1">
      {(['revenue', 'orders'] as const).map((m) => (
        <button key={m} onClick={() => onChange(m)}
          className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-all ${value === m ? 'bg-gradient-to-r from-brand-500 to-accent-500 text-white shadow-glow' : 'text-ink-500 dark:text-white/60 hover:text-ink-900 dark:hover:text-white'}`}>
          {m === 'revenue' ? 'Revenue' : 'Bills'}
        </button>
      ))}
    </div>
  );
}
