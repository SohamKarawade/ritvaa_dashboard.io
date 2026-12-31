import { useMemo, useState } from 'react';
import { Store, MailCheck, CalendarClock, AlertTriangle, PackageOpen, Hourglass, Truck, Wallet, MapPin, Gem, Inbox, Boxes, Route } from 'lucide-react';
import type { Filters } from '@/lib/types';
import { ChartCard } from '@/components/ChartCard';
import { StatTile } from '@/components/StatTile';
import { BarChart } from '@/components/charts/BarChart';
import { DonutChart } from '@/components/charts/DonutChart';
import { HBarChart } from '@/components/charts/HBarChart';
import { teamColor } from '@/lib/mailDesk';
import { analyseMarketplace, type Grain } from '@/lib/teamPages';
import { DataTable, Drill, NoData, PeopleCard, Pill, StatusText, TeamHeader, TrendCard, d1, n, niceDate, niceDateTime, pct, useTeamClicks, useTeamData } from '@/components/TeamBits';

/** Fixed colour per platform (follows the platform, not its rank). */
const PLATFORM_COLORS: Record<string, string> = {
  Amazon: '#f59e0b', Flipkart: '#3b82f6', Myntra: '#d946ef', Meesho: '#8b5cf6', Ajio: '#10b981', Nykaa: '#f43f5e', Other: '#64748b',
};
const platColor = (p: string) => PLATFORM_COLORS[p] ?? '#64748b';
const PAY_COLORS: Record<string, string> = { Prepaid: '#10b981', COD: '#f59e0b' };
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export function MarketplaceTeam({ filters, onOpenOrder }: { filters: Filters; onOpenOrder?: (id: string) => void }) {
  const { data, state } = useTeamData();
  const [grain, setGrain] = useState<Grain>('day');
  const [platform, setPlatform] = useState('All');
  const a = useMemo(() => (data ? analyseMarketplace(data.mails, data.marketOrders ?? [], filters, grain, platform) : null), [data, filters, grain, platform]);
  const clicks = useTeamClicks(filters);
  if (state || !data || !a) return <>{state}</>;
  if (clicks.node) return <>{clicks.node}</>;
  const color = platform === 'All' ? teamColor('Marketplace') : platColor(platform);
  const g = (i: number) => ({ gradientFrom: color, gradientTo: '#8b5cf6', delay: 0.04 * i });
  const key = `${JSON.stringify(filters)}|${platform}`;
  const STAGE_COLOR: Record<string, string> = { 'Waiting for Inventory': '#f59e0b', Dispatched: '#3b82f6', Delivered: '#10b981', 'Not delivered': '#f43f5e', 'QC failed': '#e11d48' };
  const outcome = a.stages.map((x) => ({ ...x, color: STAGE_COLOR[x.label] ?? '#94a3b8' }));

  return (
    <div className="space-y-4 px-3 py-4 sm:space-y-6 sm:px-6 sm:py-6">
      <TeamHeader title={platform === 'All' ? 'Marketplace team' : `Marketplace · ${platform}`} icon={Store} color={color} filters={filters} data={data} note="Marketplace order mails in MailDesk" />

      {/* platform picker: the whole page follows it */}
      <div className="flex flex-wrap gap-2 animate-fade-in-up">
        {[{ label: 'All', value: a.platforms.reduce((s, p) => s + p.value, 0) }, ...a.platforms].map((p) => {
          const on = platform === p.label;
          const c = p.label === 'All' ? teamColor('Marketplace') : platColor(p.label);
          return (
            <button key={p.label} onClick={() => setPlatform(p.label)}
              className={`flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-all ${on ? 'text-white shadow' : 'border-ink-200 bg-white/60 text-ink-700 hover:-translate-y-0.5 dark:border-white/10 dark:bg-white/5 dark:text-white/75'}`}
              style={on ? { background: `linear-gradient(135deg, ${c}, ${c}bb)`, borderColor: 'transparent' } : undefined}>
              {p.label !== 'All' && <span className="h-2 w-2 rounded-full" style={{ background: on ? '#fff' : c }} />}
              {p.label}
              <span className={`rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${on ? 'bg-white/25' : 'bg-ink-100 dark:bg-white/10'}`}>{n(p.value)}</span>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 2xl:grid-cols-6">
        <StatTile icon={MailCheck} label="Mails today" value={n(a.today.done)} sublabel={`${n(a.today.sent)} sent · ${n(a.today.drafts)} drafts`} {...g(0)} />
        <StatTile icon={Inbox} label="Waiting to be mailed" value={n(a.notMailed.length)} tone={a.notMailed.length ? 'bad' : 'good'} sublabel="in the marketplace sheet, no mail sent yet" {...g(1)} />
        <StatTile icon={Boxes} label="Waiting at Inventory" value={n(a.atInventory)} tone={a.atInventory ? 'bad' : 'good'} sublabel="mailed, no QC & dispatch mail yet (last 45 days)" {...g(2)} />
        <StatTile icon={CalendarClock} label="Dispatch due today" value={n(a.dueToday)} tone={a.dueToday ? 'bad' : undefined} sublabel={`not dispatched yet · ${n(a.dueTomorrow)} due tomorrow`} {...g(3)} />
        <StatTile icon={AlertTriangle} label="Past dispatch due" value={n(a.overdue)} tone={a.overdue ? 'bad' : 'good'} sublabel="due date passed, no QC & dispatch mail" {...g(4)} />
        <StatTile icon={Truck} label="Dispatched" value={n(a.dispatched + a.delivered + a.notDelivered)} tone="good"
          sublabel={`${n(a.orders)} mailed in period · ${n(a.delivered)} delivered · mail → dispatch ${a.invDays === null ? '—' : `${d1(a.invDays)} d`}`} {...g(5)} />
      </div>

      <TrendCard trend={a.trend} grain={grain} setGrain={setGrain} color={color} what={platform === 'All' ? 'Marketplace mails' : `${platform} mails`} clicks={clicks} />

      <div className="grid gap-4 sm:gap-6 lg:grid-cols-3">
        <ChartCard title="Orders by platform" subtitle="Orders mailed in this period · click to see one platform, double-click for products" icon={<Store className="h-4 w-4" style={{ color }} />}>
          {a.platforms.length ? (
            <HBarChart key={`plat-${key}`} data={a.platforms.map((p) => ({ ...p, color: platColor(p.label) }))} valueFormat="number" animateKey={key} activeLabel={platform === 'All' ? undefined : platform}
              onSelect={(i) => setPlatform(platform === a.platforms[i].label ? 'All' : a.platforms[i].label)}
              onOpen={(i) => clicks.open('Platform', a.platforms[i].label, a.platforms[i].orders)} />
          ) : <NoData />}
        </ChartCard>
        <ChartCard title="Where the orders are" subtitle="Marketplace mail → Inventory's QC & dispatch mail → delivery update · click for the orders, double-click for products" icon={<Route className="h-4 w-4 text-emerald-500" />}>
          {outcome.length ? <DonutChart key={`stage-${key}`} data={outcome} centerLabel="Orders" centerValue={a.orders} size={180} thickness={26} animateKey={key} {...clicks.props('Where the orders are', a.stages)} /> : <NoData />}
        </ChartCard>
        <ChartCard title="Payment mode" subtitle="Orders mailed in this period · click for the orders, double-click for products" icon={<Wallet className="h-4 w-4 text-amber-500" />}>
          {a.payment.length ? <DonutChart key={`pay-${key}`} data={a.payment.map((p) => ({ ...p, color: PAY_COLORS[p.label] ?? '#64748b' }))} centerLabel="Orders" centerValue={a.payment.reduce((s, p) => s + p.value, 0)} size={180} thickness={26} animateKey={key} {...clicks.props('Payment mode', a.payment)} /> : <NoData />}
        </ChartCard>
      </div>

      <div className="grid gap-4 sm:gap-6 lg:grid-cols-3">
        <ChartCard title="Top products" subtitle="Pieces ordered in this period · click for the orders, double-click for products" icon={<Gem className="h-4 w-4 text-pink-500" />}>
          {a.products.length ? <HBarChart key={`prod-${key}`} data={a.products.slice(0, 8)} valueFormat="number" gradientFrom="#f472b6" gradientTo="#db2777" animateKey={key} {...clicks.props('Product', a.products.slice(0, 8))} /> : <NoData />}
        </ChartCard>
        <ChartCard title="Where the orders go" subtitle="Delivery state · click for the orders, double-click for products" icon={<MapPin className="h-4 w-4 text-sky-500" />}>
          {a.states.length ? <HBarChart key={`st-${key}`} data={a.states.slice(0, 8)} valueFormat="number" gradientFrom="#38bdf8" gradientTo="#2563eb" animateKey={key} {...clicks.props('Delivery state', a.states.slice(0, 8))} /> : <NoData />}
        </ChartCard>
        <ChartCard title="Days from order to mail" subtitle={`Marketplace order date → mail to Inventory · ${pct(a.sameDayPct)} the same day, ${a.avgDelayDays === null ? '—' : d1(a.avgDelayDays)} days on average`} icon={<Hourglass className="h-4 w-4" style={{ color }} />}>
          {a.delays.some((x) => x.value) ? <BarChart key={`delay-${key}`} data={a.delays} valueFormat="number" gradientFrom={color} gradientTo="#8b5cf6" height={220} animateKey={key} {...clicks.props('Order → mail', a.delays)} /> : <NoData />}
        </ChartCard>
      </div>

      <ChartCard title="In the sheet, not mailed yet" subtitle="Orders MailDesk read from the marketplace sheet (Mail Status N) with no marketplace mail sent · earliest dispatch due first" icon={<Inbox className="h-4 w-4 text-rose-500" />}>
        <DataTable rows={a.notMailed} rowKey={(r) => r.orderId} empty="Every order in the sheet has been mailed."
          cols={[
            { label: 'Platform', cell: (r) => <span className="flex items-center gap-1.5 font-semibold text-ink-900 dark:text-white"><span className="h-2 w-2 rounded-full" style={{ background: platColor(r.marketplace ?? 'Other') }} />{r.marketplace ?? '—'}</span>, text: (r) => r.marketplace ?? '' },
            { label: 'Order ID', cell: (r) => <span className="font-mono text-xs">{r.orderId}</span>, text: (r) => r.orderId },
            { label: 'Product', cell: (r) => r.productName ?? '—', text: (r) => `${r.productName ?? ''} ${r.sku ?? ''}`, className: 'max-w-[220px] truncate' },
            { label: 'Qty', align: 'right', cell: (r) => r.qty ?? '—' },
            { label: 'Customer', cell: (r) => r.customer ?? '—', text: (r) => r.customer ?? '', className: 'max-w-[150px] truncate' },
            { label: 'Location', cell: (r) => r.location ?? '—', text: (r) => r.location ?? '', className: 'max-w-[170px] truncate' },
            { label: 'Payment', cell: (r) => r.payment ?? '—' },
            { label: 'Order date', cell: (r) => niceDate(r.orderDate) },
            { label: 'Dispatch due', cell: (r) => <span className={r.dispatchDue && r.dispatchDue.slice(0, 10) <= todayIso() ? 'font-semibold text-rose-600 dark:text-rose-400' : ''}>{niceDate(r.dispatchDue)}</span> },
            { label: 'Seen in sheet', cell: (r) => niceDateTime(r.firstSeen) },
          ]} />
      </ChartCard>

      <ChartCard title="Marketplace orders" subtitle={`${n(a.rows.length)} orders mailed in this period · newest first`} icon={<PackageOpen className="h-4 w-4" style={{ color }} />}>
        <DataTable rows={a.rows} rowKey={(r) => r.key} empty="No marketplace mails in this period."
          cols={[
            { label: 'Platform', cell: (r) => <span className="flex items-center gap-1.5 font-semibold text-ink-900 dark:text-white"><span className="h-2 w-2 rounded-full" style={{ background: platColor(r.platform) }} />{r.platform}</span>, text: (r) => r.platform },
            { label: 'Order ID', cell: (r) => <span className="font-mono text-xs">{r.orderId}</span>, text: (r) => r.orderId },
            { label: 'Product', cell: (r) => r.mail.productName ?? '—', text: (r) => `${r.mail.productName ?? ''} ${r.mail.sku ?? ''}`, className: 'max-w-[220px] truncate' },
            { label: 'Qty', align: 'right', cell: (r) => r.mail.qty ?? '—' },
            { label: 'Customer', cell: (r) => r.mail.customer ?? '—', text: (r) => r.mail.customer ?? '', className: 'max-w-[150px] truncate' },
            { label: 'Location', cell: (r) => r.mail.location ?? '—', text: (r) => r.mail.location ?? '', className: 'max-w-[170px] truncate' },
            { label: 'Order date', cell: (r) => niceDate(r.mail.orderDate) },
            {
              label: 'Dispatch due', cell: (r) => (r.due ? (
                <span className={r.state === 'No update yet' && r.dueIn !== null && r.dueIn <= 0 ? 'font-semibold text-rose-600 dark:text-rose-400' : ''}>
                  {niceDate(r.due)}{r.state === 'No update yet' && r.dueIn === 0 ? ' · today' : ''}
                </span>
              ) : '—'),
            },
            { label: 'Mailed', cell: (r) => niceDateTime(r.mail.at) },
            { label: 'By', cell: (r) => r.mail.employee, text: (r) => r.mail.employee },
            { label: 'Mail', cell: (r) => <StatusText status={r.mail.status} /> },
            { label: 'QC & dispatch', cell: (r) => (r.inventory && r.inventory.status === 'sent' ? `${r.inventory.dispatchDate ? niceDate(r.inventory.dispatchDate) : 'sent'} · ${r.inventory.employee}` : r.inventory ? 'Draft' : '—'), text: (r) => r.inventory?.employee ?? '' },
            { label: 'Now', cell: (r) => <Pill text={r.stage} tone={r.stage === 'Delivered' ? 'good' : r.stage === 'Dispatched' ? 'info' : r.stage === 'Waiting for Inventory' ? 'warn' : 'bad'} />, text: (r) => r.stage },
          ]} />
      </ChartCard>

      <Drill drill={clicks.drill.drill} onClose={clicks.drill.close} onOpenOrder={(id) => onOpenOrder?.(id)} />

      <PeopleCard people={a.people} color={color} filters={filters} />
    </div>
  );
}
