import { useMemo, useState } from 'react';
import { SegmentedToggle } from '@/components/SegmentedToggle';
import { PhoneCall, MailCheck, Clock, AlertTriangle, CheckCircle2, XCircle, Hourglass, Timer, Wallet, Users2, ListChecks, Ban } from 'lucide-react';
import type { Filters } from '@/lib/types';
import { ChartCard } from '@/components/ChartCard';
import { StatTile } from '@/components/StatTile';
import { BarChart } from '@/components/charts/BarChart';
import { DonutChart } from '@/components/charts/DonutChart';
import { HBarChart } from '@/components/charts/HBarChart';
import { teamColor } from '@/lib/mailDesk';
import { analyseCrm, statusWord, type Grain, type QueueRow } from '@/lib/teamPages';
import {
  DataTable, Drill, NoData, PeopleCard, Pill, TeamHeader, TrendCard, WaitChip, d1, money, n, niceDateTime, pct, useTeamClicks, useTeamData,
} from '@/components/TeamBits';

const OUT_COLORS = { Confirmed: '#10b981', Cancelled: '#f43f5e', Replacement: '#f59e0b' } as const;
const GENDER_COLORS: Record<string, string> = { Female: '#ec4899', Male: '#3b82f6', Other: '#8b5cf6' };

export function CrmTeam({ filters, onOpenOrder }: { filters: Filters; onOpenOrder: (id: string) => void }) {
  const { data, state } = useTeamData();
  const [grain, setGrain] = useState<Grain>('day');
  const a = useMemo(() => (data ? analyseCrm(data.mails, filters, grain) : null), [data, filters, grain]);
  const clicks = useTeamClicks(filters);
  const drill = clicks.drill;
  if (state || !data || !a) return <>{state}</>;
  if (clicks.node) return <>{clicks.node}</>;
  const color = teamColor('CRM');
  const g = (i: number) => ({ gradientFrom: color, gradientTo: '#3b82f6', delay: 0.04 * i });
  const key = JSON.stringify(filters);
  const out = (['Confirmed', 'Cancelled', 'Replacement'] as const)
    .map((l) => ({ label: l, value: l === 'Confirmed' ? a.outcomes.confirmed : l === 'Cancelled' ? a.outcomes.cancelled : a.outcomes.replacement, color: OUT_COLORS[l] }))
    .filter((x) => x.value > 0);
  const cancelled = a.rows.filter((r) => r.outcome === 'cancelled' || r.outcome === 'replacement');

  return (
    <div className="space-y-4 px-3 py-4 sm:space-y-6 sm:px-6 sm:py-6">
      <TeamHeader title="CRM team" icon={PhoneCall} color={color} filters={filters} data={data} note="CRM confirmations in MailDesk" />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 2xl:grid-cols-6">
        <StatTile icon={MailCheck} label="CRM mails today" value={n(a.confirmationsToday)} sublabel={`all CRM team mails today: ${n(a.today.done)} (${n(a.today.sent)} sent)`} {...g(0)} />
        <StatTile icon={ListChecks} label="Waiting for confirmation" value={n(a.waiting)} tone={a.waiting ? 'bad' : 'good'} sublabel={`new order mail sent, no CRM mail yet${a.draftsWaiting ? ` · +${a.draftsWaiting} with a draft` : ''}`} {...g(1)} />
        <StatTile icon={AlertTriangle} label="Stuck 2+ days" value={n(a.stuck)} tone={a.stuck ? 'bad' : 'good'} sublabel={`at CRM level for 2 days or more${a.movedOn ? ` · ${a.movedOn} moved on without a CRM mail` : ''}`} {...g(2)} />
        <StatTile icon={CheckCircle2} label="Confirmed" value={n(a.outcomes.confirmed)} tone="good" sublabel={`in period · ${n(a.outcomes.replacement)} replacement`} {...g(3)} />
        <StatTile icon={XCircle} label="Cancelled" value={n(a.outcomes.cancelled)} tone={a.outcomes.cancelled ? 'bad' : undefined} sublabel={`${pct(a.cancelRate)} of decided orders · ${money(a.cancelledValue)}`} {...g(4)} />
        <StatTile icon={Hourglass} label="New order mail → CRM" value={a.avgDays === null ? '—' : `${d1(a.avgDays)} days`} sublabel={`median ${d1(a.medianDays)} · orders confirmed in period`} {...g(5)} />
      </div>

      <TrendCard trend={a.trend} grain={grain} setGrain={setGrain} color={color} what="CRM team mails" clicks={clicks} />

      <ChartCard title="Pending orders — stuck at CRM" subtitle="New order mail sent (last 45 days) but no CRM mail sent yet · oldest first · same list as MailDesk's CRM queue"
        icon={<Clock className="h-4 w-4 text-rose-500" />}>
        <QueueTable rows={a.queue} prevLabel="New order mail" onOpenOrder={onOpenOrder} />
      </ChartCard>

      <div className="grid gap-4 sm:gap-6 lg:grid-cols-3">
        <ChartCard title="CRM result" subtitle="Latest CRM mail per order · click for the orders, double-click for products" icon={<CheckCircle2 className="h-4 w-4" style={{ color }} />}>
          {out.length ? <DonutChart key={`out-${key}`} data={out} centerLabel="Orders" centerValue={out.reduce((s, x) => s + x.value, 0)} size={180} thickness={26} animateKey={key}
            onSelect={(i) => drill.open(`CRM · ${out[i].label}`, a.outcomeOrders[out[i].label])}
            onOpen={(i) => clicks.open('CRM result', out[i].label, a.outcomeOrders[out[i].label])} /> : <NoData />}
        </ChartCard>
        <ChartCard title="Why orders were cancelled" subtitle="Reason written in the CRM mail · click for the orders, double-click for products" icon={<Ban className="h-4 w-4 text-rose-500" />}>
          {a.cancelReasons.length ? <HBarChart key={`cr-${key}`} data={a.cancelReasons.slice(0, 8)} valueFormat="number" gradientFrom="#fb7185" gradientTo="#e11d48" animateKey={key} {...clicks.props('Cancel reason', a.cancelReasons.slice(0, 8))} /> : <NoData text="No cancellations in this period." />}
          {a.replaceReasons.length > 0 && (
            <div className="mt-4">
              <p className="mb-2 text-xs font-semibold text-ink-700 dark:text-white/80">Replacement reasons</p>
              <HBarChart key={`rr-${key}`} data={a.replaceReasons.slice(0, 5)} exportTitle="Replacement reasons" valueFormat="number" gradientFrom="#fbbf24" gradientTo="#d97706" animateKey={key} {...clicks.props('Replacement reason', a.replaceReasons.slice(0, 5))} />
            </div>
          )}
        </ChartCard>
        <ChartCard title="How long orders have waited" subtitle="Orders in the CRM queue right now · click for the orders, double-click for products" icon={<Timer className="h-4 w-4 text-amber-500" />}>
          {a.queue.length ? <BarChart key={`age-${key}`} data={a.ages} valueFormat="number" gradientFrom="#fbbf24" gradientTo="#e11d48" height={220} animateKey={key} {...clicks.props('Waiting at CRM', a.ages)} /> : <NoData text="Nothing waiting — all caught up." />}
        </ChartCard>
      </div>

      <div className="grid gap-4 sm:gap-6 lg:grid-cols-3">
        <ChartCard title="Days from new order mail to CRM" subtitle="Orders with a CRM mail in this period · click for the orders, double-click for products" icon={<Hourglass className="h-4 w-4" style={{ color }} />}>
          {a.delays.some((x) => x.value) ? <BarChart key={`delay-${key}`} data={a.delays} valueFormat="number" gradientFrom={color} gradientTo="#3b82f6" height={220} animateKey={key} {...clicks.props('New order mail → CRM', a.delays)} /> : <NoData />}
        </ChartCard>
        <ChartCard title="Cancel rate by payment type" subtitle="Cancelled ÷ orders CRM decided, per payment type" icon={<Wallet className="h-4 w-4 text-amber-500" />}>
          {a.cancelByPayment.length ? (
            <div className="space-y-3 pt-1">
              {a.cancelByPayment.map((p) => (
                <div key={p.label}>
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <span className="font-medium text-ink-700 dark:text-white/80">{p.label}</span>
                    <span className="tabular-nums text-ink-500 dark:text-white/50"><b className="text-ink-900 dark:text-white">{pct(p.value)}</b> of {n(p.of)}</span>
                  </div>
                  <div className="h-2.5 overflow-hidden rounded-full bg-ink-100 dark:bg-white/10">
                    <div className="h-full rounded-full bg-gradient-to-r from-rose-400 to-rose-600 transition-all duration-700" style={{ width: `${Math.min(100, p.value)}%` }} />
                  </div>
                </div>
              ))}
            </div>
          ) : <NoData />}
        </ChartCard>
        <ChartCard title="Customer gender" subtitle="As marked by CRM in this period · click for the orders, double-click for products" icon={<Users2 className="h-4 w-4 text-pink-500" />}>
          {a.gender.length ? <DonutChart key={`g-${key}`} data={a.gender.map((x) => ({ ...x, color: GENDER_COLORS[x.label] ?? '#64748b' }))} centerLabel="Orders" centerValue={a.gender.reduce((s, x) => s + x.value, 0)} size={180} thickness={26} animateKey={key} {...clicks.props('Customer gender', a.gender)} /> : <NoData />}
        </ChartCard>
      </div>

      <Drill drill={drill.drill} onClose={drill.close} onOpenOrder={onOpenOrder} />

      <ChartCard title="Cancelled & replacement orders" subtitle="With the reason and remark from the CRM mail · newest first" icon={<XCircle className="h-4 w-4 text-rose-500" />}>
        <DataTable rows={cancelled} rowKey={(r) => String(r.mail.id)} onRow={(r) => r.mail.orderNo && onOpenOrder(r.mail.orderNo)} empty="No cancellations or replacements in this period."
          cols={[
            { label: 'Order', cell: (r) => <b className="text-ink-900 dark:text-white">{r.mail.orderNo ?? r.mail.orderRef}</b>, text: (r) => `${r.mail.orderNo ?? ''} ${r.mail.orderRef}` },
            { label: 'Customer', cell: (r) => r.mail.customer ?? r.order?.customer ?? '—', text: (r) => r.mail.customer ?? r.order?.customer ?? '', className: 'max-w-[180px] truncate' },
            { label: 'Result', cell: (r) => <Pill text={r.outcome === 'cancelled' ? 'Cancelled' : 'Replacement'} tone={r.outcome === 'cancelled' ? 'bad' : 'warn'} /> },
            { label: 'Reason', cell: (r) => r.mail.reason ?? '—', text: (r) => r.mail.reason ?? '' },
            { label: 'Remark', cell: (r) => r.mail.remark ?? '—', text: (r) => r.mail.remark ?? '', className: 'max-w-[220px] truncate' },
            { label: 'Value', align: 'right', cell: (r) => money(r.order?.value ?? null) },
            { label: 'By', cell: (r) => r.mail.employee, text: (r) => r.mail.employee },
            { label: 'Mailed', cell: (r) => niceDateTime(r.mail.at) },
          ]} />
      </ChartCard>

      <PeopleCard people={a.people} color={color} filters={filters} />
    </div>
  );
}

/** The waiting list shared by the CRM and Inventory pages. */
export function QueueTable({ rows: all, prevLabel, onOpenOrder, showSource = false }: { rows: QueueRow[]; prevLabel: string; onOpenOrder: (id: string) => void; showSource?: boolean }) {
  const [view, setView] = useState<'open' | 'moved'>('open');
  const moved = all.filter((r) => r.movedOn);
  const rows = view === 'open' ? all.filter((r) => !r.movedOn) : moved;
  return (
    <>
    {moved.length > 0 && (
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <SegmentedToggle value={view} onChange={(v) => setView(v as 'open' | 'moved')} options={[['open', `Still open · ${all.length - moved.length}`], ['moved', `Already moved on · ${moved.length}`]]} />
        <span className="text-xs text-ink-500 dark:text-white/45">
          {view === 'open' ? 'Orders not yet shipped, delivered or cancelled in the online data.' : 'The order already shipped / delivered / RTO / cancelled in the online data — only the mail was never sent (worth closing in MailDesk).'}
        </span>
      </div>
    )}
    <DataTable key={view} rows={rows} rowKey={(r) => r.key} onRow={(r) => r.orderNo && onOpenOrder(r.orderNo)} empty="Nothing waiting — all caught up."
      cols={[
        { label: 'Order', cell: (r) => <b className="text-ink-900 dark:text-white">{r.orderNo ?? r.ref}</b>, text: (r) => `${r.orderNo ?? ''} ${r.ref}` },
        ...(showSource ? [{ label: 'From', cell: (r: QueueRow) => <Pill text={r.via === 'marketplace' ? (r.platform ?? 'Marketplace') : 'CRM'} tone={r.via === 'marketplace' ? 'warn' : 'info'} />, text: (r: QueueRow) => (r.via === 'marketplace' ? `marketplace ${r.platform ?? ''}` : 'crm') }] : []),
        { label: 'Customer', cell: (r) => r.customer ?? '—', text: (r) => r.customer ?? '', className: 'max-w-[180px] truncate' },
        { label: `${prevLabel} on`, cell: (r) => niceDateTime(r.since) },
        { label: 'By', cell: (r) => r.by, text: (r) => r.by },
        { label: 'Waiting', align: 'right', cell: (r) => <WaitChip days={r.ageDays} /> },
        { label: 'Payment', cell: (r) => r.payment ?? '—', text: (r) => r.payment ?? '' },
        { label: 'Value', align: 'right', cell: (r) => money(r.value) },
        { label: 'Draft', cell: (r) => (r.draft ? <span className="text-xs text-amber-600 dark:text-amber-400">Draft by {r.draft.employee}</span> : <span className="text-xs text-ink-400 dark:text-white/40">—</span>) },
        { label: 'Order status', cell: (r) => <span className="text-xs text-ink-500 dark:text-white/50">{statusWord(r.ourStatus)}</span>, text: (r) => statusWord(r.ourStatus) },
      ]} />
    </>
  );
}
