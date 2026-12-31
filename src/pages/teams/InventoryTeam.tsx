import { useMemo, useState } from 'react';
import { PackageCheck, MailCheck, Clock, AlertTriangle, CheckCircle2, XCircle, Hourglass, Truck, Timer, Boxes, Route } from 'lucide-react';
import type { Filters } from '@/lib/types';
import { ChartCard } from '@/components/ChartCard';
import { StatTile } from '@/components/StatTile';
import { BarChart } from '@/components/charts/BarChart';
import { DonutChart } from '@/components/charts/DonutChart';
import { HBarChart } from '@/components/charts/HBarChart';
import { teamColor, titleCase } from '@/lib/mailDesk';
import { analyseInventory, type Grain } from '@/lib/teamPages';
import { DataTable, Drill, NoData, PeopleCard, Pill, TeamHeader, TrendCard, d1, n, niceDate, niceDateTime, useTeamClicks, useTeamData, pct } from '@/components/TeamBits';
import { QueueTable } from './CrmTeam';

const NOW_TONE: Record<string, 'good' | 'bad' | 'warn' | 'info' | 'muted'> = {
  Delivered: 'good', 'In transit': 'info', RTO: 'bad', Returned: 'bad', 'Waiting to ship': 'warn', Cancelled: 'bad', 'Not in online data': 'muted',
};
const NOW_COLOR: Record<string, string> = {
  Delivered: '#10b981', 'In transit': '#3b82f6', RTO: '#f43f5e', Returned: '#e11d48', 'Waiting to ship': '#f59e0b', Cancelled: '#94a3b8', 'Not in online data': '#64748b',
};

export function InventoryTeam({ filters, onOpenOrder }: { filters: Filters; onOpenOrder: (id: string) => void }) {
  const { data, state } = useTeamData();
  const [grain, setGrain] = useState<Grain>('day');
  const a = useMemo(() => (data ? analyseInventory(data.mails, filters, grain) : null), [data, filters, grain]);
  const clicks = useTeamClicks(filters);
  const drill = clicks.drill;
  if (state || !data || !a) return <>{state}</>;
  if (clicks.node) return <>{clicks.node}</>;
  const color = teamColor('Inventory');
  const g = (i: number) => ({ gradientFrom: color, gradientTo: '#ea580c', delay: 0.04 * i });
  const key = JSON.stringify(filters);
  const qc = [
    { label: 'QC passed', value: a.passed, color: '#10b981' },
    { label: 'QC failed', value: a.failed, color: '#f43f5e' },
  ].filter((x) => x.value > 0);
  const total = a.passed + a.failed;

  return (
    <div className="space-y-4 px-3 py-4 sm:space-y-6 sm:px-6 sm:py-6">
      <TeamHeader title="Inventory team" icon={PackageCheck} color={color} filters={filters} data={data} note="QC & dispatch mails in MailDesk" />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 2xl:grid-cols-6">
        <StatTile icon={MailCheck} label="QC & dispatch mails today" value={n(a.qcToday)} sublabel={`all Inventory team mails today: ${n(a.today.done)}`} {...g(0)} />
        <StatTile icon={Boxes} label="Waiting at QC & dispatch" value={n(a.waiting)} tone={a.waiting ? 'bad' : 'good'} sublabel={`CRM confirmed or marketplace order, no dispatch mail yet${a.draftsWaiting ? ` · +${a.draftsWaiting} with a draft` : ''}`} {...g(1)} />
        <StatTile icon={AlertTriangle} label="Stuck 2+ days" value={n(a.stuck)} tone={a.stuck ? 'bad' : 'good'} sublabel={`2+ days since CRM confirmed${a.movedOn ? ` · ${a.movedOn} moved on without a dispatch mail` : ''}`} {...g(2)} />
        <StatTile icon={Truck} label="Dispatched" value={n(a.passed)} tone="good" sublabel={`QC passed in period${total ? ` · ${pct((a.passed / total) * 100)} pass rate` : ''}`} {...g(3)} />
        <StatTile icon={XCircle} label="QC failed" value={n(a.failed)} tone={a.failed ? 'bad' : undefined} sublabel={a.failReasons[0] ? `top reason: ${a.failReasons[0].label}` : 'in period'} {...g(4)} />
        <StatTile icon={Hourglass} label="To QC & dispatch mail" value={a.avgDays === null ? '—' : `${d1(a.avgDays)} days`} sublabel={`order → dispatch date ${a.orderToDispatch === null ? '—' : `${d1(a.orderToDispatch)} days`}`} {...g(5)} />
      </div>

      <TrendCard trend={a.trend} grain={grain} setGrain={setGrain} color={color} what="Inventory team mails" clicks={clicks} />

      <ChartCard title="Orders remaining at QC & dispatch" subtitle="CRM confirmed, or a marketplace order mailed (they skip CRM) - last 45 days - but no QC & dispatch mail sent yet · oldest first · same list as MailDesk's Inventory queue"
        icon={<Clock className="h-4 w-4 text-rose-500" />}>
        <QueueTable rows={a.queue} prevLabel="Ready" onOpenOrder={onOpenOrder} showSource />
      </ChartCard>

      <div className="grid gap-4 sm:gap-6 lg:grid-cols-3">
        <ChartCard title="QC result" subtitle="Latest QC & dispatch mail per order · click for the orders, double-click for products" icon={<CheckCircle2 className="h-4 w-4" style={{ color }} />}>
          {qc.length ? <DonutChart key={`qc-${key}`} data={qc} centerLabel="Orders" centerValue={total} size={180} thickness={26} animateKey={key}
            onSelect={(i) => drill.open(`Inventory · ${qc[i].label}`, a.outcomeOrders[qc[i].label])}
            onOpen={(i) => clicks.open('QC result', qc[i].label, a.outcomeOrders[qc[i].label])} /> : <NoData />}
          {a.failReasons.length > 0 && (
            <div className="mt-4">
              <p className="mb-2 text-xs font-semibold text-ink-700 dark:text-white/80">QC failed because</p>
              <HBarChart key={`fr-${key}`} data={a.failReasons.slice(0, 5)} exportTitle="QC failed because" valueFormat="number" gradientFrom="#fb7185" gradientTo="#e11d48" animateKey={key} {...clicks.props('QC failed because', a.failReasons.slice(0, 5))} />
            </div>
          )}
        </ChartCard>
        <ChartCard title="Where dispatched orders are now" subtitle="Status in the online orders (delivery mail if not there) · click for the orders, double-click for products" icon={<Route className="h-4 w-4 text-sky-500" />}>
          {a.afterDispatch.length ? <DonutChart data={a.afterDispatch.map((x) => ({ ...x, color: NOW_COLOR[x.label] ?? '#64748b' }))} centerLabel="Dispatched" centerValue={a.passed} size={180} thickness={26} animateKey={key} key={`after-${key}`}
            onSelect={(i) => drill.open(`Dispatched · ${a.afterDispatch[i].label}`, a.outcomeOrders[a.afterDispatch[i].label])}
            onOpen={(i) => clicks.open('Dispatched orders now', a.afterDispatch[i].label, a.outcomeOrders[a.afterDispatch[i].label])} /> : <NoData />}
        </ChartCard>
        <ChartCard title="Dispatch status" subtitle="As written in the QC & dispatch mail · click for the orders, double-click for products" icon={<Truck className="h-4 w-4" style={{ color }} />}>
          {a.dispatchStatus.length ? <HBarChart key={`ds-${key}`} data={a.dispatchStatus} valueFormat="number" gradientFrom="#fbbf24" gradientTo="#d97706" animateKey={key}
            onSelect={(i) => drill.open(`Dispatch · ${a.dispatchStatus[i].label}`, a.outcomeOrders[a.dispatchStatus[i].label])}
            onOpen={(i) => clicks.open('Dispatch status', a.dispatchStatus[i].label, a.outcomeOrders[a.dispatchStatus[i].label])} /> : <NoData />}
          {a.mailboxes.length > 1 && (
            <div className="mt-4">
              <p className="mb-2 text-xs font-semibold text-ink-700 dark:text-white/80">Sent from</p>
              <HBarChart key={`mb-${key}`} data={a.mailboxes} exportTitle="Dispatch mails sent from" valueFormat="number" gradientFrom="#fcd34d" gradientTo="#f59e0b" animateKey={key} {...clicks.props('Sent from', a.mailboxes)} />
            </div>
          )}
        </ChartCard>
      </div>

      <div className="grid gap-4 sm:gap-6 lg:grid-cols-2">
        <ChartCard title="Days to the QC & dispatch mail" subtitle="From the CRM confirmation (or the marketplace mail) · orders mailed by Inventory in this period · click for the orders, double-click for products" icon={<Hourglass className="h-4 w-4" style={{ color }} />}>
          {a.delays.some((x) => x.value) ? <BarChart key={`delay-${key}`} data={a.delays} valueFormat="number" gradientFrom={color} gradientTo="#ea580c" height={220} animateKey={key} {...clicks.props('Days to QC & dispatch', a.delays)} /> : <NoData />}
        </ChartCard>
        <ChartCard title="How long orders have waited" subtitle="Orders at QC & dispatch right now · click for the orders, double-click for products" icon={<Timer className="h-4 w-4 text-amber-500" />}>
          {a.queue.length ? <BarChart key={`age-${key}`} data={a.ages} valueFormat="number" gradientFrom="#fbbf24" gradientTo="#e11d48" height={220} animateKey={key} {...clicks.props('Waiting at QC & dispatch', a.ages)} /> : <NoData text="Nothing waiting — all caught up." />}
        </ChartCard>
      </div>

      <Drill drill={drill.drill} onClose={drill.close} onOpenOrder={onOpenOrder} />

      <ChartCard title="Dispatched orders — when, and what happened next" subtitle="QC passed in this period · newest dispatch first · click a row for the order" icon={<Truck className="h-4 w-4" style={{ color }} />}>
        <DataTable rows={a.dispatched} rowKey={(r) => r.key} onRow={(r) => r.mail.orderNo && onOpenOrder(r.mail.orderNo)} empty="No dispatches in this period."
          cols={[
            { label: 'Order', cell: (r) => <b className="text-ink-900 dark:text-white">{r.mail.orderNo ?? r.mail.orderRef}</b>, text: (r) => `${r.mail.orderNo ?? ''} ${r.mail.orderRef}` },
            { label: 'Customer', cell: (r) => r.mail.customer ?? r.order?.customer ?? '—', text: (r) => r.mail.customer ?? r.order?.customer ?? '', className: 'max-w-[170px] truncate' },
            { label: 'Dispatch status', cell: (r) => (r.mail.dispatchStatus ? titleCase(r.mail.dispatchStatus) : '—'), text: (r) => r.mail.dispatchStatus ?? '' },
            { label: 'Dispatch date', cell: (r) => niceDate(r.dispatchDate) },
            { label: 'Since', align: 'right', cell: (r) => (r.sinceDispatch === null ? '—' : `${r.sinceDispatch} d`) },
            { label: 'Courier', cell: (r) => (r.order?.deliveryPartner && String(r.order.deliveryPartner) !== 'Not assigned' ? r.order.deliveryPartner : '—'), text: (r) => String(r.order?.deliveryPartner ?? '') },
            { label: 'Status now', cell: (r) => <Pill text={r.now} tone={NOW_TONE[r.now] ?? 'muted'} />, text: (r) => r.now },
            { label: 'Delivery mail', cell: (r) => (r.delivery ? `${titleCase(r.delivery.deliveryStatus ?? 'Sent')} · ${niceDate(r.delivery.deliveredDate ?? r.delivery.day)}` : '—') },
            { label: 'By', cell: (r) => r.mail.employee, text: (r) => r.mail.employee },
            { label: 'Mailed', cell: (r) => niceDateTime(r.mail.at) },
          ]} />
      </ChartCard>

      <PeopleCard people={a.people} color={color} filters={filters} />
    </div>
  );
}
