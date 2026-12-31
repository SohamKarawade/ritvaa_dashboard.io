import { useEffect, useMemo, useState } from 'react';
import {
  IndianRupee, ShoppingBag, PackageCheck, TrendingUp, Repeat, Clock, RotateCcw, Hourglass, CalendarDays,
  AlertTriangle, XCircle, PackageX,
  LineChart, BarChart3, PieChart, Truck, CreditCard, MapPin, Tag, Layers, Store, Package, Users, Factory, Search, X, Gem, Map as MapIcon, Grid3x3,
} from 'lucide-react';

import type { Filters } from '@/lib/types';
import { getFilteredOrders, getDeliveredInPeriod, getAllOrders } from '@/lib/analytics';
import {
  computeKPIs, computeTimeSeries, computeStatusPipeline,
  computePartnerPerformance, computePaymentSplit,
  computeGeoByState, computeGeoByCity,
  computeBreakdown, computeChannelBreakdown,
  computeUnitsBy, buildSkuGallery, computeVendorStats, computeStoreStats, type UnitsDimension,
} from '@/lib/analytics';
import { SkuGallery } from '@/components/SkuGallery';
import { VendorTiles } from '@/components/VendorTiles';

import { KPICard } from '@/components/KPICard';
import { RiskCard } from '@/components/RiskCard';
import { ChartCard } from '@/components/ChartCard';
import { AreaChart } from '@/components/charts/AreaChart';
import { BarChart } from '@/components/charts/BarChart';
import { DonutChart } from '@/components/charts/DonutChart';
import { HBarChart } from '@/components/charts/HBarChart';
import { PipelineChart } from '@/components/charts/PipelineChart';
import { InfoDonut } from '@/components/charts/InfoDonut';
import { DualAxisBars } from '@/components/charts/DualAxisBars';
import { formatCurrency } from '@/lib/format';
import { OrdersTable } from '@/components/OrdersTable';
import { IndiaMap, type MapMetric, type MapRow } from '@/components/charts/IndiaMap';
import { PriceHeatmap, type HeatDim, type HeatMeasure, type HeatSelection } from '@/components/charts/PriceHeatmap';
import { computePriceHeatItems, countSoldLineOrders, periodRange, computeCustomerGaps, computeOnlineSalesByDay, computeOnlineSalesByTime, getProductLines } from '@/lib/analytics';
import { GrainToggle, groupSeries, type Grain } from '@/components/TrendGrain';
import { exportDataSheets, useExportOverride } from '@/lib/excelExport';
import { ForecastPanel } from '@/components/ForecastGauges';
import { forecastMonth, ymd as fymd, type DayPoint } from '@/lib/forecast';
import type { Order } from '@/lib/types';
import { isOnlineOnly } from '@/lib/access';

interface OverviewProps {
  filters: Filters;
  /** Single click on a chart: filter the dashboard (clicking the same thing again undoes it). */
  onCrossFilter: (patch: Partial<Filters>) => void;
}

const chartColors = {
  violet: '#8b5cf6',
  cyan: '#06b6d4',
  emerald: '#10b981',
  amber: '#f59e0b',
  rose: '#f43f5e',
  blue: '#3b82f6',
  indigo: '#6366f1',
  teal: '#14b8a6',
  orange: '#f97316',
  pink: '#ec4899',
};

// Palette for the category donut — enough distinct colours for 12 slices.
const categoryPalette = [
  '#8b5cf6', '#06b6d4', '#f43f5e', '#f59e0b', '#10b981', '#6366f1',
  '#ec4899', '#14b8a6', '#f97316', '#3b82f6', '#a855f7', '#eab308',
];

/** A time in hours as a KPI: hours under a day, otherwise days (1 decimal). */
export function timeKpi(hours: number) {
  return hours > 0 && hours < 24
    ? { value: hours, format: 'number' as const, decimals: 1, suffix: ' hrs' }
    : { value: hours / 24, format: 'number' as const, decimals: 1, suffix: ' days' };
}

const PERIOD_LABELS: Record<string, string> = {
  today: 'Today', yesterday: 'Yesterday', this_month: 'This Month',
  last_month: 'Last Month', full: 'Full Period',
};

export function periodLabel(f: Filters): string {
  if (f.dateRange !== 'custom') return PERIOD_LABELS[f.dateRange] ?? 'Selected period';
  const fmt = (d?: string) =>
    d ? new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '…';
  return `${fmt(f.customStart)} – ${fmt(f.customEnd)}`;
}

const STATUS_LABELS: Record<string, string> = {
  placed: 'Placed', pending: 'Pending', confirmed: 'Confirmed', in_transit: 'In Transit',
  delivered: 'Delivered', rto: 'RTO', cancelled: 'Cancelled', returned: 'Returned',
};

const MAP_METRICS: MapMetric[] = [
  { key: 'orders', label: 'Orders', topLabel: 'Most orders', format: 'number', ramp: 'violet' },
  { key: 'revenue', label: 'Revenue', topLabel: 'Top revenue', format: 'currency', ramp: 'emerald' },
  { key: 'rto', label: 'RTO', topLabel: 'Most RTO', format: 'number', ramp: 'rose', rate: true },
  { key: 'cancelled', label: 'Cancelled', topLabel: 'Most cancelled', format: 'number', ramp: 'amber', rate: true },
];

const HEAT_DIMS: HeatDim[] = [
  { key: 'category', label: 'Category' },
  { key: 'collection', label: 'Collection' },
  { key: 'brand', label: 'Brand' },
  { key: 'channel', label: 'Channel' },
  { key: 'vendor', label: 'Vendor' },
];
const HEAT_MEASURES: HeatMeasure[] = [
  { key: 'qty', label: 'Qty sold', format: 'number', ramp: 'violet' },
  { key: 'revenue', label: 'Revenue', format: 'currency', ramp: 'emerald' },
  { key: 'rto', label: 'RTO', format: 'number', ramp: 'rose', rate: true },
  { key: 'cancelled', label: 'Cancelled', format: 'number', ramp: 'amber', rate: true },
];

interface GalleryState {
  /** Filter for what was double-clicked, applied on top of the current filters. */
  patch: Partial<Filters>;
  title: string;
  value: string;
}

export function Overview({ filters, onCrossFilter }: OverviewProps) {
  // "Units Sold by Category / Collection" toggle
  const [unitsDim, setUnitsDim] = useState<UnitsDimension>('category');
  const units = useMemo(() => computeUnitsBy(filters, unitsDim), [filters, unitsDim]);
  // Gender / Vendor (from Product_Detail)
  const genderUnits = useMemo(() => computeUnitsBy(filters, 'gender'), [filters]);
  // Brand (Product_Detail's Brand column; blank cells fall back to the SKU)
  const brandUnits = useMemo(() => computeUnitsBy(filters, 'brand'), [filters]);
  const allVendorStats = useMemo(() => computeVendorStats(filters), [filters]);
  // Search box on the By Vendor card: show only matching vendors.
  const [vendorQuery, setVendorQuery] = useState('');
  const vendorStats = useMemo(() => {
    const q = vendorQuery.trim().toLowerCase();
    return q ? allVendorStats.filter((v) => v.name.toLowerCase().includes(q)) : allVendorStats;
  }, [allVendorStats, vendorQuery]);

  // Double click anywhere -> product page for that item
  const [gallery, setGallery] = useState<GalleryState | null>(null);
  const galleryFilters = useMemo(() => (gallery ? { ...filters, ...gallery.patch } : null), [filters, gallery]);
  const galleryData = useMemo(() => (galleryFilters ? buildSkuGallery(galleryFilters) : null), [galleryFilters]);
  const open = (patch: Partial<Filters>, title: string, value: string) => setGallery({ patch, title, value });
  // Start the gallery (and the return to the overview) at the top of the page.
  useEffect(() => {
    document.querySelector('main')?.scrollTo({ top: 0 });
  }, [gallery]);

  // What's currently selected, so the clicked bar / slice stays highlighted.
  const active = (v: string | undefined) => (v && v !== 'All' ? v : undefined);
  const dayFilter = filters.dateRange === 'custom' && filters.customStart && filters.customStart === filters.customEnd
    ? filters.customStart
    : undefined;

  // Re-compute everything when filters change — the `animateKey` prop on each chart
  // forces re-trigger of the reveal/count-up animations.
  const animateKey = JSON.stringify(filters);

  // Every order in the period, including cancelled / RTO.
  const allOrders = useMemo(() => getFilteredOrders(filters), [filters]);
  // Cancelled and RTO orders are left out of the main numbers and charts —
  // unless that status was picked on purpose (e.g. by clicking it in the pipeline).
  const orders = useMemo(
    () => (filters.status !== 'All' ? allOrders : allOrders.filter((o) => o.status !== 'cancelled' && o.status !== 'rto')),
    [allOrders, filters.status]
  );
  // Orders delivered during the period (by delivered date).
  const deliveredInPeriod = useMemo(() => getDeliveredInPeriod(filters), [filters]);

  const kpis = useMemo(() => computeKPIs(orders, allOrders, deliveredInPeriod), [orders, allOrders, deliveredInPeriod]);
  const gaps = useMemo(() => computeCustomerGaps(filters), [filters]);
  // Revenue / Orders over time: one Week / Month / Full slicer for both charts
  const [grain, setGrain] = useState<Grain>('full');
  const timeSeries = useMemo(() => groupSeries(computeTimeSeries(orders, filters), grain), [orders, filters, grain]);
  const pointPatch = (i: number): Partial<Filters> | null => {
    const t = timeSeries[i];
    return t?.start && t.end ? { dateRange: 'custom', customStart: t.start, customEnd: t.end } : null;
  };
  const byDay = useMemo(() => computeOnlineSalesByDay(orders), [orders]);
  const [dayMeasure, setDayMeasure] = useState<'revenue' | 'orders'>('revenue');
  const byTime = useMemo(() => computeOnlineSalesByTime(orders), [orders]);
  const [timeMeasure, setTimeMeasure] = useState<'revenue' | 'orders'>('revenue');

  // Export Excel on the Overview: every order + every product line (no KPIs / graphs)
  useExportOverride(() => {
    const ids = new Set(allOrders.map((o) => o.id));
    const d = (v?: string | null) => (v ? String(v).slice(0, 10) : '');
    const orderRows = allOrders.map((o) => ({
      'Order ID': o.id, 'Order Date': d(o.date), Status: STATUS_LABELS[o.status] ?? o.status, 'Final Status': o.details?.finalStatus ?? '',
      'OMS Status': o.details?.omsStatus ?? '', 'Order Type': o.details?.orderType ?? '', Channel: o.channel,
      'Customer Name': o.customer, Phone: o.details?.phone ?? '', Email: o.details?.email ?? '', City: o.city, State: o.state,
      Pincode: o.details?.pincode ?? '', 'Customer Type': o.details?.customerType ?? '', 'Repeat Customer': o.isRepeatCustomer ? 'Yes' : 'No',
      'Payment Mode': o.paymentMode, 'Delivery Partner': o.deliveryPartner, 'AWB No.': o.details?.awb ?? '',
      Category: o.category, Collection: o.collection, Brand: o.brand, Qty: o.details?.quantity ?? null,
      'Order Value (₹)': o.value, 'Discount (₹)': o.details?.discount ?? null, 'Tax (₹)': o.details?.tax ?? null, 'Shipping (₹)': o.details?.shipping ?? null,
      'Dispatched Date': d(o.details?.dispatchedDate), 'Delivered Date': d(o.details?.deliveredOn || o.deliveredDate), 'RTO Date': d(o.details?.rtoDate),
      'Delivery Days': o.deliveredDate ? o.deliveryDays : null, 'Delivery / RTO Status': o.details?.deliveryRtoStatus ?? '',
      'Replaced Order ID': o.details?.replacedOrderId ?? '', Reason: o.details?.reason ?? '', Remark: o.details?.remark ?? '',
    }));
    const byId = new Map(allOrders.map((o) => [o.id, o]));
    const lineRows = getProductLines().filter((l) => ids.has(l.orderId)).map((l) => {
      const o = byId.get(l.orderId);
      return {
        'Order ID': l.orderId, 'Order Date': d(o?.date), 'Order Status': o ? STATUS_LABELS[o.status] ?? o.status : '',
        SKU: l.sku, 'Product Name': l.name, Category: l.category, Collection: l.collection, Brand: l.brand, Vendor: l.vendor, Gender: l.gender,
        Qty: l.qty, 'Amount (₹)': l.amount, 'Line Status': l.lineStatus, 'Final Status': l.finalStatus,
        City: o?.city ?? '', State: o?.state ?? '', Channel: o?.channel ?? '',
      };
    });
    const note = `Ritvaa HO (online) · ${periodLabel(filters)} · every order (cancelled & RTO included) and every product line`;
    exportDataSheets('Ritvaa_Overview_Ritvaa_HO', [
      { name: 'Orders', title: 'Orders - Ritvaa HO', lines: [note], rows: orderRows, empty: 'No orders.' },
      { name: 'Products', title: 'Product lines - Ritvaa HO', lines: [note], rows: lineRows, empty: 'No product lines.' },
    ]);
  });
  const pipeline = useMemo(() => computeStatusPipeline(allOrders), [allOrders]);
  const partners = useMemo(() => computePartnerPerformance(orders), [orders]);
  const payment = useMemo(() => computePaymentSplit(orders), [orders]);
  const geoState = useMemo(() => computeGeoByState(orders), [orders]);
  const geoCity = useMemo(() => computeGeoByCity(orders), [orders]);
  const byCategory = useMemo(() => computeBreakdown(orders, 'category'), [orders]);
  const byCollection = useMemo(() => computeBreakdown(orders, 'collection'), [orders]);
  const channels = useMemo(() => computeChannelBreakdown(orders), [orders]);
  // Physical stores (Odoo): confirmed bills only, selected dates.
  const storeStats = useMemo(() => computeStoreStats(filters), [filters]);
  // India map: same filters except state / city (the map itself picks those).
  const mapRows = useMemo<MapRow[]>(() => {
    const all = getFilteredOrders({ ...filters, state: undefined, city: undefined });
    const pickedStatus = filters.status !== 'All';
    return all.map((o) => {
      const active = pickedStatus || (o.status !== 'cancelled' && o.status !== 'rto');
      const revenue = o.status !== 'cancelled' && o.status !== 'rto' && o.status !== 'returned' ? o.value : 0;
      return {
        state: o.state,
        city: o.city,
        pincode: o.details?.pincode,
        v: [active ? 1 : 0, revenue, o.status === 'rto' ? 1 : 0, o.status === 'cancelled' ? 1 : 0],
        base: 1,
      };
    });
  }, [filters]);
  // Forecast speedometers: daily orders / revenue over the whole history with
  // every filter except the dates (same counting as the KPIs above).
  const forecast = useMemo(() => {
    const hist = getFilteredOrders({ ...filters, dateRange: 'full', customStart: undefined, customEnd: undefined });
    const counted = filters.status !== 'All' ? hist : hist.filter((o) => o.status !== 'cancelled' && o.status !== 'rto');
    const m = new Map<string, DayPoint>();
    for (const o of counted) {
      const d = fymd(new Date(o.date));
      const p = m.get(d) ?? { date: d, orders: 0, revenue: 0 };
      p.orders += 1;
      if (o.status !== 'cancelled' && o.status !== 'rto' && o.status !== 'returned') p.revenue += o.value;
      m.set(d, p);
    }
    // Whole data span (no filters), so a filter never moves the month / day
    let first = '', last = '';
    for (const o of getAllOrders()) { const d = fymd(new Date(o.date)); if (!first || d < first) first = d; if (!last || d > last) last = d; }
    return first ? forecastMonth([...m.values()], fymd(periodRange(filters).end), undefined, { first, last }) : null;
  }, [filters]);
  const monthPatch = (): Partial<Filters> => (forecast ? { dateRange: 'custom', customStart: forecast.monthStart, customEnd: forecast.asOf } : {});

  // Price heatmap (every filter except price).
  const heatItems = useMemo(() => computePriceHeatItems(filters), [filters]);
  const heatPatch = (sel: HeatSelection): Partial<Filters> => ({
    ...(sel.dim && sel.value ? { [sel.dim]: sel.value } : {}),
    ...(sel.band ? { price: sel.band } : {}),
  });
  // The Recent Orders table shows everything, cancelled/RTO included.
  const recentOrders = allOrders;

  if (gallery && galleryData && galleryFilters) {
    const note = galleryFilters.orderId
      ? 'every product in this order'
      : galleryFilters.status !== 'All'
        ? `online orders with status ${STATUS_LABELS[galleryFilters.status] ?? galleryFilters.status}`
        : 'online orders, excluding cancelled, RTO & returns';
    return (
      <div className="px-3 py-4 sm:px-6 sm:py-6">
        <SkuGallery
          title={gallery.title}
          value={gallery.value}
          note={note}
          gallery={galleryData}
          periodLabel={periodLabel(galleryFilters)}
          onBack={() => setGallery(null)}
        />
      </div>
    );
  }

  return (
    <div className="px-3 py-4 sm:px-6 sm:py-6 space-y-4 sm:space-y-6">
      {/* KPI Row: same 10 places as the Store side */}
      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3 sm:gap-4">
        <KPICard icon={IndianRupee} label="Total Revenue" value={kpis.totalRevenue} format="currency"
          gradientFrom="#8b5cf6" gradientTo="#06b6d4" delay={0.05} animateKey={animateKey} sublabel="No cancelled, RTO or returns" />
        <KPICard icon={ShoppingBag} label="Total Orders" value={kpis.totalOrders} format="number"
          gradientFrom="#3b82f6" gradientTo="#6366f1" delay={0.1} animateKey={animateKey}
          sublabel={`${allOrders.length.toLocaleString('en-IN')} incl. RTO & cancelled`} />
        <KPICard icon={PackageCheck} label="Delivered Orders" value={kpis.deliveredOrders} format="number"
          gradientFrom="#10b981" gradientTo="#14b8a6" delay={0.15} animateKey={animateKey}
          sublabel={`Delivered in these dates · ${kpis.deliveredByOrderDate.toLocaleString('en-IN')} of their orders`} />
        <KPICard icon={IndianRupee} label="Delivered Amount" value={kpis.deliveredValue} format="currency"
          gradientFrom="#14b8a6" gradientTo="#06b6d4" delay={0.2} animateKey={animateKey} sublabel="Value of orders delivered" />
        <KPICard icon={PackageCheck} label="Delivery Rate" value={kpis.deliveryRate} format="percent"
          gradientFrom="#22c55e" gradientTo="#10b981" delay={0.25} animateKey={animateKey}
          sublabel={`${kpis.deliveredByOrderDate.toLocaleString('en-IN')} of ${kpis.totalOrders.toLocaleString('en-IN')} orders delivered`} />
        <KPICard icon={TrendingUp} label="Avg Order Value" value={kpis.avgOrderValue} format="currency"
          gradientFrom="#f59e0b" gradientTo="#f97316" delay={0.3} animateKey={animateKey} sublabel="Revenue ÷ paid orders" />
        <KPICard icon={Repeat} label="Repeat Customers" value={kpis.repeatRate} format="percent"
          gradientFrom="#ec4899" gradientTo="#8b5cf6" delay={0.35} animateKey={animateKey} sublabel="Orders from returning buyers" />
        <KPICard icon={Clock} label="Avg Delivery Time" value={kpis.avgDeliveryTime} format="number" suffix=" days"
          gradientFrom="#06b6d4" gradientTo="#3b82f6" delay={0.4} animateKey={animateKey} sublabel="Order date to delivery" />
        <KPICard icon={RotateCcw} label="Avg Customer Visit Again" {...timeKpi(gaps.visitAgainHours)}
          gradientFrom="#0ea5e9" gradientTo="#6366f1" delay={0.45} animateKey={animateKey}
          sublabel={gaps.visitGaps ? 'Days until a buyer orders again' : 'No repeat order in these dates'} />
        <KPICard icon={Hourglass} label="Time Between 2 Purchases" {...timeKpi(gaps.purchaseGapHours)}
          gradientFrom="#a855f7" gradientTo="#ec4899" delay={0.5} animateKey={animateKey} sublabel="Average gap from one order to the next" />
      </div>

      <p className="-mt-2 text-xs text-ink-500 dark:text-white/40">
        Tip: click any bar, slice or point to filter the whole page · double-click it to see the products sold
      </p>

      {/* Risk row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <RiskCard
          icon={AlertTriangle}
          label="RTO Count"
          value={kpis.rtoOrders}
          format="number"
          gradientFrom="#f59e0b"
          gradientTo="#fbbf24"
          delay={0.35}
          animateKey={animateKey}
        />
        <RiskCard
          icon={PackageX}
          label="RTO Value"
          value={kpis.rtoValue}
          format="currency"
          gradientFrom="#f97316"
          gradientTo="#fb923c"
          delay={0.4}
          animateKey={animateKey}
        />
        <RiskCard
          icon={XCircle}
          label="Cancelled Count"
          value={kpis.cancelledOrders}
          format="number"
          gradientFrom="#ef4444"
          gradientTo="#f87171"
          delay={0.45}
          animateKey={animateKey}
        />
        <RiskCard
          icon={PackageX}
          label="Cancelled Amount"
          value={kpis.cancelledValue}
          format="currency"
          gradientFrom="#f43f5e"
          gradientTo="#fb7185"
          delay={0.5}
          animateKey={animateKey}
        />
      </div>

      {/* Revenue & Orders over time */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ChartCard
          title="Revenue Over Time"
          subtitle="Excludes cancelled, RTO & returns"
          delay={0.1}
          icon={<LineChart className="h-4 w-4 text-brand-500" />}
          actions={<GrainToggle value={grain} onChange={setGrain} />}
        >
          <AreaChart
            key={`rev-${grain}-${animateKey}`}
            onSelect={(i) => { const p = pointPatch(i); if (p) onCrossFilter(p); }}
            onOpen={(i) => { const p = pointPatch(i); if (p) open(p, grain === 'full' ? 'Date' : grain === 'week' ? 'Week' : 'Month', timeSeries[i].label); }}
            activeIndex={dayFilter ? timeSeries.findIndex((t) => t.date === dayFilter) : undefined}
            data={timeSeries.map((t) => ({ label: t.label, value: t.revenue }))}
            valueFormat="currency"
            color={chartColors.violet}
            color2={chartColors.cyan}
            animateKey={animateKey}
            showTrendline
          />
        </ChartCard>
        <ChartCard
          title="Orders Over Time"
          subtitle="Orders placed (excl. cancelled & RTO)"
          delay={0.15}
          icon={<BarChart3 className="h-4 w-4 text-blue-500" />}
          actions={<GrainToggle value={grain} onChange={setGrain} />}
        >
          <AreaChart
            key={`ord-${grain}-${animateKey}`}
            onSelect={(i) => { const p = pointPatch(i); if (p) onCrossFilter(p); }}
            onOpen={(i) => { const p = pointPatch(i); if (p) open(p, grain === 'full' ? 'Date' : grain === 'week' ? 'Week' : 'Month', timeSeries[i].label); }}
            activeIndex={dayFilter ? timeSeries.findIndex((t) => t.date === dayFilter) : undefined}
            data={timeSeries.map((t) => ({ label: t.label, value: t.orders }))}
            valueFormat="number"
            color={chartColors.blue}
            color2={chartColors.indigo}
            animateKey={animateKey}
            showTrendline
          />
        </ChartCard>
      </div>

      {/* Status pipeline — full row */}
      <ChartCard
        title="Order Status Pipeline"
        subtitle="From placed to delivered"
        delay={0.2}
        icon={<Layers className="h-4 w-4 text-emerald-500" />}
      >
        <PipelineChart
          key={`pipe-${animateKey}`}
          data={pipeline}
          animateKey={animateKey}
          onSelect={(i) => onCrossFilter({ status: pipeline[i].status })}
          onOpen={(i) => open({ status: pipeline[i].status }, 'Status', STATUS_LABELS[pipeline[i].status] ?? pipeline[i].status)}
          activeStatus={active(filters.status)}
        />
      </ChartCard>

      {/* Forecast: 4 speedometers (orders + revenue · to date + full month) */}
      {forecast && (
        <ChartCard
          title="Forecast — Orders & Revenue"
          subtitle="Machine-learning forecast from your past months · click a dial to show the month so far, double-click for its products"
          delay={0.21}
          icon={<TrendingUp className="h-4 w-4 text-violet-500" />}
        >
          <ForecastPanel f={forecast} unit="orders" animateKey={animateKey}
            onSelect={() => onCrossFilter(monthPatch())}
            onOpen={() => open(monthPatch(), 'Month', new Date(forecast.monthStart + 'T00:00:00').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }))} />
        </ChartCard>
      )}

      {/* Brand (pie) + Payment split (donut) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ChartCard
          title="By Brand"
          subtitle="Units sold by brand · click to filter, double-click for products"
          delay={0.22}
          icon={<Gem className="h-4 w-4 text-violet-500" />}
        >
          <div className="flex min-h-[300px] items-center justify-center">
            {brandUnits.length === 0 ? (
              <p className="text-sm text-ink-500 dark:text-white/50 text-center px-6">No brand data for this period.</p>
            ) : (
              <InfoDonut
                key={`brand-${animateKey}`}
                data={brandUnits.map((b, i) => ({
                  label: b.name,
                  value: b.units,
                  color: ['#8b5cf6', '#f59e0b', '#06b6d4', '#ec4899', '#10b981', '#3b82f6', '#f43f5e', '#64748b'][i % 8],
                  info: [
                    { label: 'Units', value: b.units.toLocaleString('en-IN') },
                    { label: 'Revenue', value: formatCurrency(b.revenue, true) },
                    { label: 'Orders', value: b.orders.toLocaleString('en-IN') },
                  ],
                }))}
                totalInfo={[
                  { label: 'Units', value: brandUnits.reduce((s, b) => s + b.units, 0).toLocaleString('en-IN') },
                  { label: 'Revenue', value: formatCurrency(brandUnits.reduce((s, b) => s + b.revenue, 0), true) },
                  { label: 'Orders', value: countSoldLineOrders(filters).toLocaleString('en-IN') },
                ]}
                totalLabel="All brands"
                legend="side"
                size={270}
                thickness={34}
                animateKey={animateKey}
                onSelect={(i) => onCrossFilter({ brand: brandUnits[i].name })}
                onOpen={(i) => open({ brand: brandUnits[i].name }, 'Brand', brandUnits[i].name)}
                activeLabel={active(filters.brand)}
              />
            )}
          </div>
        </ChartCard>
        <ChartCard
          title="Payment Split"
          subtitle="COD vs Prepaid"
          delay={0.25}
          icon={<CreditCard className="h-4 w-4 text-amber-500" />}
        >
          <div className="flex min-h-[300px] items-center justify-center">
            <DonutChart
              key={`pay-${animateKey}`}
              onSelect={(i) => onCrossFilter({ paymentMode: ['COD', 'Prepaid'][i] })}
              onOpen={(i) => open({ paymentMode: ['COD', 'Prepaid'][i] }, 'Payment', ['COD', 'Prepaid'][i])}
              activeLabel={active(filters.paymentMode)}
              data={[
                { label: 'COD', value: payment[0]?.count ?? 0, color: chartColors.amber },
                { label: 'Prepaid', value: payment[1]?.count ?? 0, color: chartColors.emerald },
              ]}
              centerLabel="Orders"
              centerValue={kpis.totalOrders}
              size={270}
              thickness={38}
              animateKey={animateKey}
            />
          </div>
        </ChartCard>
      </div>

      {/* Partners (left, full height) + Channels & Gender (right, stacked) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ChartCard
          title="Delivery Partner Performance"
          subtitle="Orders by courier"
          delay={0.3}
          className="lg:row-span-2"
          icon={<Truck className="h-4 w-4 text-cyan-500" />}
        >
          <BarChart
            key={`partner-${animateKey}`}
            onSelect={(i) => onCrossFilter({ deliveryPartner: partners[i].partner })}
            onOpen={(i) => open({ deliveryPartner: partners[i].partner }, 'Delivery partner', partners[i].partner)}
            activeLabel={active(filters.deliveryPartner)}
            data={partners.map((p) => ({ label: p.partner, value: p.orders }))}
            share={orders.length}
            valueFormat="number"
            height={200}
            gradientFrom={chartColors.cyan}
            gradientTo={chartColors.blue}
            animateKey={animateKey}
          />
        </ChartCard>
        <ChartCard
          title="Channel Breakdown"
          subtitle="Revenue by sales channel"
          delay={0.35}
          icon={<PieChart className="h-4 w-4 text-pink-500" />}
        >
          <DonutChart
            key={`channel-${animateKey}`}
            onSelect={(i) => onCrossFilter({ channel: channels[i].name })}
            onOpen={(i) => open({ channel: channels[i].name }, 'Channel', channels[i].name)}
            activeLabel={active(filters.channel)}
            data={channels.map((c, i) => ({
              label: c.name,
              value: c.revenue,
              color: Object.values(chartColors)[i % Object.values(chartColors).length],
            }))}
            centerLabel="Revenue"
            centerValue={kpis.totalRevenue}
            animateKey={animateKey}
          />
        </ChartCard>
        <ChartCard
          title="By Gender"
          subtitle="Units sold by gender"
          delay={0.38}
          icon={<Users className="h-4 w-4 text-pink-500" />}
        >
          {genderUnits.length === 0 ? (
            <div className="flex h-[160px] items-center justify-center text-sm text-ink-500 dark:text-white/50 text-center px-6">
              No gender data for this period.
            </div>
          ) : (
            <DonutChart
              key={`gender-${animateKey}`}
              data={genderUnits.map((g, i) => ({
                label: g.name,
                value: g.units,
                color: ['#ec4899', '#3b82f6', '#8b5cf6', '#f59e0b', '#64748b'][i % 5],
              }))}
              centerLabel="Units"
              centerValue={genderUnits.reduce((sum, g) => sum + g.units, 0)}
              size={190}
              thickness={28}
              animateKey={animateKey}
              onSelect={(i) => onCrossFilter({ gender: genderUnits[i].name })}
              onOpen={(i) => open({ gender: genderUnits[i].name }, 'Gender', genderUnits[i].name)}
              activeLabel={active(filters.gender)}
            />
          )}
        </ChartCard>
      </div>

      {/* Geography */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ChartCard
          title="Orders by State"
          subtitle="Top 8 states"
          delay={0.4}
          icon={<MapPin className="h-4 w-4 text-rose-500" />}
        >
          <HBarChart
            key={`state-${animateKey}`}
            onSelect={(i) => onCrossFilter({ state: geoState[i].name })}
            onOpen={(i) => open({ state: geoState[i].name }, 'State', geoState[i].name)}
            activeLabel={filters.state}
            data={geoState.map((g) => ({ label: g.name, value: g.orders }))}
            share={orders.length}
            valueFormat="number"
            gradientFrom={chartColors.rose}
            gradientTo={chartColors.pink}
            animateKey={animateKey}
          />
        </ChartCard>
        <ChartCard
          title="Orders by City"
          subtitle="Top 8 cities"
          delay={0.45}
          icon={<MapPin className="h-4 w-4 text-orange-500" />}
        >
          <HBarChart
            key={`city-${animateKey}`}
            onSelect={(i) => onCrossFilter({ city: geoCity[i].name })}
            onOpen={(i) => open({ city: geoCity[i].name }, 'City', geoCity[i].name)}
            activeLabel={filters.city}
            data={geoCity.map((g) => ({ label: g.name, value: g.orders }))}
            share={orders.length}
            valueFormat="number"
            gradientFrom={chartColors.orange}
            gradientTo={chartColors.amber}
            animateKey={animateKey}
          />
        </ChartCard>
      </div>

      {/* Category / Collection / Stores */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <ChartCard
          title="By Category"
          subtitle="Revenue by product type"
          delay={0.5}
          icon={<Tag className="h-4 w-4 text-violet-500" />}
        >
          <DonutChart
            key={`cat-${animateKey}`}
            onSelect={(i) => onCrossFilter({ category: byCategory[i].name })}
            onOpen={(i) => open({ category: byCategory[i].name }, 'Category', byCategory[i].name)}
            activeLabel={active(filters.category)}
            data={byCategory.slice(0, 12).map((c, i) => ({
              label: c.name,
              value: c.revenue,
              color: categoryPalette[i % categoryPalette.length],
            }))}
            centerLabel="Revenue"
            centerValue={byCategory.reduce((s, c) => s + c.revenue, 0)}
            size={175}
            thickness={26}
            compactLegend
            animateKey={animateKey}
          />
        </ChartCard>
        <ChartCard
          title="By Collection"
          subtitle="Revenue by collection"
          delay={0.55}
          icon={<Layers className="h-4 w-4 text-teal-500" />}
        >
          <HBarChart
            key={`coll-${animateKey}`}
            onSelect={(i) => onCrossFilter({ collection: byCollection[i].name })}
            onOpen={(i) => open({ collection: byCollection[i].name }, 'Collection', byCollection[i].name)}
            activeLabel={active(filters.collection)}
            data={byCollection.slice(0, 8).map((c) => ({ label: c.name, value: c.revenue }))}
            share={byCollection.reduce((sum, c) => sum + c.revenue, 0)}
            valueFormat="currency"
            fillHeight
            gradientFrom={chartColors.teal}
            gradientTo={chartColors.cyan}
            animateKey={animateKey}
          />
        </ChartCard>
        {!isOnlineOnly() && (
        <ChartCard
          title="By Stores"
          subtitle="Store (Odoo) orders & revenue · selected dates · returns left out"
          delay={0.6}
          icon={<Store className="h-4 w-4 text-indigo-500" />}
        >
          {storeStats.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-[240px] text-center gap-2">
              <Store className="h-8 w-8 text-indigo-400/50" />
              <p className="text-sm font-medium text-ink-600 dark:text-white/60">No store bills in this period</p>
              <p className="text-xs text-ink-400 dark:text-white/40 max-w-[220px]">From the Store (Odoo) Excel — returns left out.</p>
            </div>
          ) : (
            <DualAxisBars
              key={`stores-${animateKey}`}
              data={storeStats.map((st) => ({ label: st.name, a: st.orders, b: st.revenue }))}
              aLabel="Orders"
              bLabel="Revenue"
              height={270}
              share
            />
          )}
        </ChartCard>
        )}
      </div>

      {/* By Vendor (Product_Detail) — its own row */}
      <div className="grid grid-cols-1 gap-4">
        <ChartCard
          title="By Vendor"
          subtitle="Orders received and revenue per vendor · click to filter, double-click for products"
          delay={0.62}
          icon={<Factory className="h-4 w-4 text-amber-500" />}
          actions={
            <div className="relative w-56">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-ink-400 dark:text-white/40 pointer-events-none" />
              <input
                value={vendorQuery}
                onChange={(e) => setVendorQuery(e.target.value)}
                placeholder={`Search ${allVendorStats.length} vendors…`}
                aria-label="Search vendor"
                className="w-full rounded-lg border border-ink-200 dark:border-white/10 bg-ink-50 dark:bg-white/5 pl-8 pr-7 py-1.5 text-xs text-ink-900 dark:text-white placeholder-ink-400 dark:placeholder-white/40 focus:outline-none focus:ring-2 focus:ring-brand-400/60"
              />
              {vendorQuery && (
                <button
                  onClick={() => setVendorQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-ink-400 hover:text-ink-700 dark:text-white/40 dark:hover:text-white"
                  aria-label="Clear vendor search"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          }
        >
          <VendorTiles
            stats={vendorStats}
            activeVendor={active(filters.vendor)}
            onSelect={(i) => onCrossFilter({ vendor: vendorStats[i].name })}
            onOpen={(i) => open({ vendor: vendorStats[i].name }, 'Vendor', vendorStats[i].name)}
          />
        </ChartCard>
      </div>

      {/* Units sold by category / collection — click a bar to see the products */}
      <ChartCard
        title="Units Sold by Category / Collection"
        subtitle="Pieces sold online (excl. cancelled, RTO & returns) · click to filter, double-click for products"
        delay={0.62}
        icon={<Package className="h-4 w-4 text-emerald-500" />}
        actions={
          <div className="flex items-center gap-1 rounded-xl bg-ink-100/70 dark:bg-white/5 p-1">
            {(['category', 'collection'] as UnitsDimension[]).map((d) => (
              <button
                key={d}
                onClick={() => setUnitsDim(d)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-all ${
                  unitsDim === d
                    ? 'bg-gradient-to-r from-brand-500 to-accent-500 text-white shadow-glow'
                    : 'text-ink-500 dark:text-white/60 hover:text-ink-900 dark:hover:text-white'
                }`}
              >
                {d === 'category' ? 'Category' : 'Collection'}
              </button>
            ))}
          </div>
        }
      >
        {units.length === 0 ? (
          <div className="flex h-[160px] items-center justify-center text-sm text-ink-500 dark:text-white/50 text-center px-6">
            No product lines for this period. Product details come from Product_Detail.xlsx in the Reports folder.
          </div>
        ) : (
          <HBarChart
            key={`units-${unitsDim}-${animateKey}`}
            data={units.map((u) => ({ label: u.name, value: u.units }))}
            share
            valueFormat="number"
            gradientFrom={chartColors.emerald}
            gradientTo={chartColors.teal}
            animateKey={animateKey}
            onSelect={(i) => onCrossFilter({ [unitsDim]: units[i].name })}
            onOpen={(i) =>
              open({ [unitsDim]: units[i].name }, unitsDim === 'category' ? 'Category' : 'Collection', units[i].name)
            }
            activeLabel={active(filters[unitsDim])}
          />
        )}
      </ChartCard>

      {/* Price heatmap */}
      <ChartCard
        title="Price Range Heatmap"
        subtitle="Price of one piece → across · pick what goes down · RTO / cancelled show pieces and % of pieces ordered"
        delay={0.63}
        icon={<Grid3x3 className="h-4 w-4 text-violet-500" />}
      >
        <PriceHeatmap
          items={heatItems}
          dims={HEAT_DIMS}
          measures={HEAT_MEASURES}
          activeValue={(d) => active(filters[d as keyof Filters] as string | undefined)}
          activeBand={filters.price}
          baseLabel="pieces ordered"
          onSelect={(sel) => onCrossFilter(heatPatch(sel))}
          onOpen={(sel, title, label) => open(heatPatch(sel), title, label)}
        />
      </ChartCard>

      {/* India map */}
      <ChartCard
        title="Orders across India"
        subtitle="Orders, revenue, RTO & cancellations by state · click a state to zoom in to its cities"
        delay={0.64}
        icon={<MapIcon className="h-4 w-4 text-violet-500" />}
      >
        <IndiaMap
          rows={mapRows}
          metrics={MAP_METRICS}
          selectedState={filters.state}
          selectedCity={filters.city}
          baseLabel="orders"
          onSelectState={(s) => onCrossFilter({ state: s, city: undefined })}
          onOpenState={(s) => open({ state: s, city: undefined }, 'State', s)}
          onSelectCity={(c) => onCrossFilter({ city: c })}
          onOpenCity={(c, s) => open({ state: s, city: c }, 'City', c)}
          onBack={() => onCrossFilter({ state: filters.state, city: filters.city })}
        />
      </ChartCard>

      {/* Sales by Day / Time — one row each */}
      <div className="grid grid-cols-1 gap-4">
        <ChartCard title="Sales by Day" subtitle="Day of the week the order was placed (no cancelled or RTO)" delay={0.39}
          icon={<CalendarDays className="h-4 w-4 text-cyan-500" />}
          actions={
            <div className="flex items-center gap-1 rounded-xl bg-ink-100/70 dark:bg-white/5 p-1">
              {(['revenue', 'orders'] as const).map((m) => (
                <button key={m} onClick={() => setDayMeasure(m)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-all ${dayMeasure === m ? 'bg-gradient-to-r from-brand-500 to-accent-500 text-white shadow-glow' : 'text-ink-500 dark:text-white/60 hover:text-ink-900 dark:hover:text-white'}`}>
                  {m === 'revenue' ? 'Revenue' : 'Orders'}
                </button>
              ))}
            </div>
          }>
          <BarChart key={`day-${dayMeasure}-${animateKey}`} data={byDay.map((d) => ({ label: d.label, value: d[dayMeasure] }))}
            valueFormat={dayMeasure === 'revenue' ? 'currency' : 'number'} share height={240}
            gradientFrom={chartColors.cyan} gradientTo={chartColors.blue} animateKey={animateKey} />
        </ChartCard>
        <ChartCard title="Sales by Time" subtitle={`Time of day the order was placed (no cancelled or RTO)${byTime.noTime && byTime.hours.length ? ` · ${byTime.noTime.toLocaleString('en-IN')} orders without a time left out` : ''}`} delay={0.395}
          icon={<Clock className="h-4 w-4 text-violet-500" />}
          actions={
            <div className="flex items-center gap-1 rounded-xl bg-ink-100/70 dark:bg-white/5 p-1">
              {(['revenue', 'orders'] as const).map((m) => (
                <button key={m} onClick={() => setTimeMeasure(m)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-all ${timeMeasure === m ? 'bg-gradient-to-r from-brand-500 to-accent-500 text-white shadow-glow' : 'text-ink-500 dark:text-white/60 hover:text-ink-900 dark:hover:text-white'}`}>
                  {m === 'revenue' ? 'Revenue' : 'Orders'}
                </button>
              ))}
            </div>
          }>
          {byTime.hours.length === 0 ? (
            <div className="flex h-[200px] flex-col items-center justify-center gap-2 px-6 text-center">
              <Clock className="h-8 w-8 text-violet-400/50" />
              <p className="text-sm font-medium text-ink-600 dark:text-white/60">No order times in these dates yet</p>
              <p className="max-w-md text-xs text-ink-400 dark:text-white/40">The time comes from Order_Detail's Order Date (date + time). Orders loaded from files with the date only have no time.</p>
            </div>
          ) : (
            <BarChart key={`time-${timeMeasure}-${animateKey}`} data={byTime.hours.map((d) => ({ label: d.label, value: d[timeMeasure] }))}
              valueFormat={timeMeasure === 'revenue' ? 'currency' : 'number'} share height={240}
              gradientFrom={chartColors.violet} gradientTo={chartColors.pink} animateKey={animateKey} />
          )}
        </ChartCard>
      </div>

      {/* Orders table */}
      <ChartCard
        title="Recent Orders"
        subtitle="Click a city, payment, courier or status to filter · double-click a row for its products"
        delay={0.65}
        icon={<ShoppingBag className="h-4 w-4 text-brand-500" />}
      >
        <OrdersTable
          key={`orders-${animateKey}`}
          orders={recentOrders}
          animateKey={animateKey}
          onSelectCell={(field, value) => onCrossFilter({ [field]: value } as Partial<Filters>)}
          onOpenOrder={(o: Order) => open({ orderId: o.id }, 'Order', `#${o.id}`)}
        />
      </ChartCard>
    </div>
  );
}
