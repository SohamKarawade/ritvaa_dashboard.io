import { useMemo, useState } from 'react';
import { ShoppingBag, MailCheck, Clock, Timer, AlertTriangle, Send, Hourglass, Wallet } from 'lucide-react';
import type { Filters } from '@/lib/types';
import { ChartCard } from '@/components/ChartCard';
import { SegmentedToggle } from '@/components/SegmentedToggle';
import { StatTile } from '@/components/StatTile';
import { BarChart } from '@/components/charts/BarChart';
import { DonutChart } from '@/components/charts/DonutChart';
import { teamColor } from '@/lib/mailDesk';
import { analyseEcommerce, clock, duration, statusWord, type Grain } from '@/lib/teamPages';
import { DataTable, Drill, PeopleCard, StatusText, TeamHeader, TrendCard, WaitChip, d1, money, n, niceDate, niceDateTime, pct, useTeamClicks, useTeamData, NoData } from '@/components/TeamBits';

const PAY_COLORS: Record<string, string> = { Prepaid: '#10b981', COD: '#f59e0b', 'Partial payment': '#8b5cf6' };

export function EcommerceTeam({ filters, onOpenOrder }: { filters: Filters; onOpenOrder: (id: string) => void }) {
  const { data, state } = useTeamData();
  const [grain, setGrain] = useState<Grain>('day');
  const [view, setView] = useState<'open' | 'moved'>('open');
  const a = useMemo(() => (data ? analyseEcommerce(data.mails, filters, grain) : null), [data, filters, grain]);
  const clicks = useTeamClicks(filters);
  if (state || !data || !a) return <>{state}</>;
  if (clicks.node) return <>{clicks.node}</>;
  const key = JSON.stringify(filters);
  const color = teamColor('Ecommerce');
  const g = (i: number) => ({ gradientFrom: color, gradientTo: '#6366f1', delay: 0.04 * i });

  return (
    <div className="space-y-4 px-3 py-4 sm:space-y-6 sm:px-6 sm:py-6">
      <TeamHeader title="Ecommerce team" icon={ShoppingBag} color={color} filters={filters} data={data} note="New order mails in MailDesk" />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 2xl:grid-cols-6">
        <StatTile icon={MailCheck} label="Mails today" value={n(a.today.done)} sublabel={`${n(a.today.sent)} sent · ${n(a.today.drafts)} drafts${a.today.problems ? ` · ${a.today.problems} not found` : ''}`} {...g(0)} />
        <StatTile icon={ShoppingBag} label="Orders placed today" value={n(a.ordersToday)} sublabel={a.ordersToday ? `${n(a.mailedToday)} already mailed (${pct((a.mailedToday / a.ordersToday) * 100)})` : 'no orders in the online data yet'} {...g(1)} />
        <StatTile icon={Clock} label="Today's orders mailed at" value={clock(a.todayMailMinute)} sublabel={a.todayMailMinute !== null ? `average time of the mail · draft started ${clock(a.todayDraftMinute)}` : 'no mail for today\'s orders yet'} {...g(2)} />
        <StatTile icon={AlertTriangle} label="Placed, mail not sent" value={n(a.notMailedOpen)} tone={a.notMailedOpen ? 'bad' : 'good'}
          sublabel={`still open · ${n(a.notMailedDraft)} with a draft${a.notMailed.length > a.notMailedOpen ? ` · ${n(a.notMailed.length - a.notMailedOpen)} moved on without a mail` : ''}`} {...g(3)} />
        <StatTile icon={Hourglass} label="Order → mail" value={a.avgDelayDays === null ? '—' : `${d1(a.avgDelayDays)} days`} sublabel={`${pct(a.sameDayPct)} mailed the same day · in period`} {...g(4)} />
        <StatTile icon={Send} label="Draft → sent" value={duration(a.draftToSendMin)} sublabel="average, for mails drafted first" {...g(5)} />
      </div>

      <TrendCard trend={a.trend} grain={grain} setGrain={setGrain} color={color} what="New order mails" clicks={clicks} />

      <div className="grid gap-4 sm:gap-6 lg:grid-cols-2">
        <ChartCard title="How fast orders get their mail" subtitle="Days from the order date to the new order mail · orders mailed in this period · click for the orders, double-click for products" icon={<Timer className="h-4 w-4" style={{ color }} />}>
          {a.delays.some((x) => x.value) ? <BarChart key={`delay-${key}`} data={a.delays} valueFormat="number" gradientFrom={color} gradientTo="#6366f1" height={220} animateKey={key} {...clicks.props('Order → mail', a.delays)} /> : <NoData />}
        </ChartCard>
        <ChartCard title="Payment type" subtitle="Orders mailed in this period · click for the orders, double-click for products" icon={<Wallet className="h-4 w-4" style={{ color }} />}>
          {a.payment.length ? (
            <DonutChart key={`pay-${key}`} data={a.payment.map((p) => ({ ...p, color: PAY_COLORS[p.label] ?? '#64748b' }))} centerLabel="Orders" centerValue={a.payment.reduce((s, p) => s + p.value, 0)} size={180} thickness={26} animateKey={key} {...clicks.props('Payment type', a.payment)} />
          ) : <NoData />}
        </ChartCard>
      </div>

      <ChartCard title="Placed but the new order mail is not sent yet" subtitle="Website orders from the last 45 days (cancelled and marketplace orders left out) · oldest first · click a row for the order"
        icon={<AlertTriangle className="h-4 w-4 text-rose-500" />}>
        {a.notMailed.length > a.notMailedOpen && (
          <div className="mb-3 flex flex-wrap items-center gap-3">
            <SegmentedToggle value={view} onChange={(v) => setView(v as 'open' | 'moved')} options={[['open', `Still open · ${a.notMailedOpen}`], ['moved', `Already moved on · ${a.notMailed.length - a.notMailedOpen}`]]} />
            <span className="text-xs text-ink-500 dark:text-white/45">{view === 'open' ? 'Not yet shipped or delivered in the online data — these need the mail now.' : 'Already shipped / delivered / RTO in the online data, but no new order mail was ever sent.'}</span>
          </div>
        )}
        <DataTable key={view} rows={a.notMailed.filter((r) => (view === 'open' ? !r.movedOn : r.movedOn))} rowKey={(r) => r.order.id} onRow={(r) => onOpenOrder(r.order.id)} empty="Every order has its new order mail — all caught up."
          cols={[
            { label: 'Order', cell: (r) => <b className="text-ink-900 dark:text-white">{r.order.id}</b>, text: (r) => r.order.id },
            { label: 'Placed on', cell: (r) => niceDate(r.order.date) },
            { label: 'Customer', cell: (r) => r.order.customer, text: (r) => r.order.customer, className: 'max-w-[200px] truncate' },
            { label: 'City', cell: (r) => r.order.city, text: (r) => r.order.city },
            { label: 'Value', align: 'right', cell: (r) => money(r.order.value) },
            { label: 'Payment', cell: (r) => r.order.paymentMode, text: (r) => r.order.paymentMode },
            { label: 'Waiting', align: 'right', cell: (r) => <WaitChip days={r.ageDays} /> },
            { label: 'Mail', cell: (r) => (r.draft ? <span className="text-xs text-amber-600 dark:text-amber-400" title={`Draft created ${niceDateTime(r.draft.createdAt ?? r.draft.at)}`}>Draft · {r.draft.employee}</span> : <span className="text-xs text-ink-400 dark:text-white/40">Not started</span>) },
            { label: 'Order status', cell: (r) => <span className="text-xs text-ink-500 dark:text-white/50">{statusWord(r.order.status)}</span> },
          ]} />
      </ChartCard>

      <ChartCard title="New order mails" subtitle={`First mail per order · ${n(a.rows.length)} orders in this period · newest first`} icon={<MailCheck className="h-4 w-4" style={{ color }} />}>
        <DataTable rows={a.rows} rowKey={(r) => String(r.mail.id)} onRow={(r) => r.mail.orderNo && onOpenOrder(r.mail.orderNo)} empty="No new order mails in this period."
          cols={[
            { label: 'Order', cell: (r) => <b className="text-ink-900 dark:text-white">{r.mail.orderNo ?? r.mail.orderRef}</b>, text: (r) => `${r.mail.orderNo ?? ''} ${r.mail.orderRef}` },
            { label: 'Customer', cell: (r) => r.mail.customer ?? r.order?.customer ?? '—', text: (r) => r.mail.customer ?? r.order?.customer ?? '', className: 'max-w-[200px] truncate' },
            { label: 'Order date', cell: (r) => niceDate(r.orderDay) },
            { label: 'Mailed at', cell: (r) => niceDateTime(r.mail.at) },
            { label: 'By', cell: (r) => r.mail.employee, text: (r) => r.mail.employee },
            { label: 'Mail', cell: (r) => <StatusText status={r.mail.status} /> },
            { label: 'Delay', align: 'right', cell: (r) => (r.delay === null ? '—' : r.delay === 0 ? 'same day' : `${r.delay} d`) },
          ]} />
      </ChartCard>

      <Drill drill={clicks.drill.drill} onClose={clicks.drill.close} onOpenOrder={onOpenOrder} />

      <PeopleCard people={a.people} color={color} filters={filters} />
    </div>
  );
}
