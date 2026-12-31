/**
 * Shared pieces of the four team pages: header, trend card, KPI row, a
 * searchable table, the people table and the order drill-down.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Loader2, AlertCircle, Inbox, Search, X, Users, TrendingUp, RefreshCw, type LucideIcon } from 'lucide-react';
import type { Filters, Order } from '@/lib/types';
import { ChartCard } from '@/components/ChartCard';
import { SegmentedToggle } from '@/components/SegmentedToggle';
import { LineCompareChart } from '@/components/charts/LineCompareChart';
import { OrdersTable } from '@/components/OrdersTable';
import { buildSkuGalleryForOrders, getOrderById } from '@/lib/analytics';
import { SkuGallery } from '@/components/SkuGallery';
import { periodLabel } from '@/pages/Overview';
import { refreshMailDesk, useMailDesk, type MailDeskData } from '@/lib/mailDesk';
import { columnRows, useExportTable } from '@/lib/excelExport';
import type { Grain, Pair, PersonRow, Trend } from '@/lib/teamPages';

export const n = (v: number) => Math.round(v).toLocaleString('en-IN');
export const d1 = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? '—' : v < 10 ? v.toFixed(1) : String(Math.round(v)));
export const pct = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? '—' : `${v.toFixed(v < 10 ? 1 : 0)}%`);
export const money = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `₹${Math.round(v).toLocaleString('en-IN')}`);
export const niceDate = (d: Date | string | null | undefined) => {
  if (!d) return '—';
  const x = typeof d === 'string' ? new Date(d.slice(0, 10) + 'T00:00:00') : d;
  return isNaN(x.getTime()) ? '—' : x.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};
export const niceDateTime = (d: Date | null | undefined) =>
  d ? d.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—';

/** Loads the MailDesk data and shows the loading / empty / error states. */
export function useTeamData(): { data: MailDeskData | null; state: ReactNode | null } {
  const { data, error } = useMailDesk();
  if (error) return { data: null, state: <EmptyState icon={AlertCircle} title="Couldn't load the MailDesk data" text={error} /> };
  if (!data) {
    return {
      data: null,
      state: (
        <div className="flex flex-col items-center justify-center gap-3 py-24 text-ink-500 dark:text-white/60">
          <Loader2 className="h-8 w-8 animate-spin text-brand-500" />
          Loading team mails…
        </div>
      ),
    };
  }
  if (!data.mails.length) {
    return {
      data: null,
      state: <EmptyState icon={Inbox} title="No MailDesk data yet" text={'Set MAILDESK_DB in files\\.env to the full path of MailDesk\'s data\\mailDesk.db, then run START_DASHBOARD.bat again.'} />,
    };
  }
  return { data, state: null };
}

export function EmptyState({ icon: Icon, title, text }: { icon: LucideIcon; title: string; text: string }) {
  return (
    <div className="mx-auto flex max-w-lg flex-col items-center gap-3 px-6 py-24 text-center">
      <Icon className="h-10 w-10 text-brand-500" />
      <p className="font-semibold text-ink-900 dark:text-white">{title}</p>
      <p className="text-sm text-ink-500 dark:text-white/60">{text}</p>
    </div>
  );
}

export function NoData({ text = 'Nothing in this period.' }: { text?: string }) {
  return <p className="py-10 text-center text-sm text-ink-500 dark:text-white/50">{text}</p>;
}

export function TeamHeader({ title, icon: Icon, color, filters, data, note, children }: {
  title: string; icon: LucideIcon; color: string; filters: Filters; data: MailDeskData; note?: string; children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 animate-fade-in-up">
      <div className="flex items-center gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl shadow-lg" style={{ background: `linear-gradient(135deg, ${color}, ${color}aa)`, boxShadow: `0 10px 24px -12px ${color}` }}>
          <Icon className="h-5 w-5 text-white" />
        </div>
        <div>
          <h2 className="font-display text-xl font-bold text-ink-900 dark:text-white sm:text-2xl">{title}</h2>
          <p className="text-sm text-ink-500 dark:text-white/50">{note ?? 'MailDesk'} · {periodLabel(filters)}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {children}
        <MailDeskFreshness data={data} />
      </div>
    </div>
  );
}

/** "MailDesk checked 12 s ago · newest mail 3:07 pm" + a refresh button; red when MailDesk can't be read. */
export function MailDeskFreshness({ data }: { data: MailDeskData }) {
  const [, tick] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => { const t = window.setInterval(() => tick((x) => x + 1), 15_000); return () => window.clearInterval(t); }, []);
  const m = data.meta;
  if (!m) return null;
  const checked = m.checked_at ?? m.loaded_at;
  const ago = (iso: string | null | undefined) => {
    if (!iso) return '—';
    const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
    return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)} min ago` : niceDateTime(new Date(iso));
  };
  const stale = checked ? Date.now() - new Date(checked).getTime() > 3 * 60_000 : true;
  return (
    <div className={`flex items-center gap-2 rounded-xl border px-2.5 py-1 text-[11px] ${m.error || stale ? 'border-rose-400/40 bg-rose-500/10 text-rose-600 dark:text-rose-300' : 'border-ink-200 text-ink-500 dark:border-white/10 dark:text-white/50'}`}
      title={`${m.error ? `${m.error}\n` : ''}Reading: ${m.source ?? '—'}\n${n(m.mails)} mails · ${n(m.matched)} linked to orders${m.method ? ` · read by ${m.method}` : ''}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${m.error || stale ? 'bg-rose-500' : 'animate-pulse bg-emerald-500'}`} />
      <span className="max-w-[60vw] truncate">
        {m.error ? m.error : stale ? `MailDesk not checked since ${ago(checked)} — restart the dashboard (STOP, then START_DASHBOARD)` : `MailDesk checked ${ago(checked)}`}
      </span>
      {m.last_mail_at && !m.error && <span className="hidden sm:inline">· newest mail {niceDateTime(new Date(m.last_mail_at))}</span>}
      <button onClick={() => { setBusy(true); refreshMailDesk().finally(() => setBusy(false)); }} className="rounded p-0.5 hover:bg-ink-100 dark:hover:bg-white/10" aria-label="Refresh MailDesk data">
        <RefreshCw className={`h-3 w-3 ${busy ? 'animate-spin' : ''}`} />
      </button>
    </div>
  );
}

/** Mails per day (actual) and the moving average, as two lines. */
export function TrendCard({ trend, grain, setGrain, color, what = 'Mails', className = '', clicks }: {
  trend: Trend; grain: Grain; setGrain: (g: Grain) => void; color: string; what?: string; className?: string; clicks?: TeamClicks;
}) {
  const points: Pair[] = trend.labels.map((label, i) => ({ label, value: trend.values[i], orders: trend.orders[i] }));
  const unit = grain === 'day' ? 'day' : grain === 'week' ? 'week' : 'month';
  const avgName = `${trend.window}-${unit} average`;
  const total = trend.values.reduce((a, b) => a + b, 0);
  return (
    <ChartCard
      className={className}
      title={`${what} per ${unit}`}
      subtitle={`${trend.extended ? 'Last 30 days · ' : ''}${n(total)} in all · ${d1(trend.perDay)} on an average working ${unit}`}
      icon={<TrendingUp className="h-4 w-4" style={{ color }} />}
      actions={<SegmentedToggle value={grain} onChange={(v) => setGrain(v as Grain)} options={[['day', 'Day'], ['week', 'Week'], ['month', 'Month']]} />}
    >
      {trend.values.length > 1 && total > 0 ? (
        <LineCompareChart key={`${grain}-${trend.keys.join(',')}`} labels={trend.labels} values={trend.values} compare={trend.avg}
          valueLabel={`${what} (actual)`} compareLabel={avgName} color={color} compareColor="#f0a94b" height={260} decimals={1}
          {...(clicks ? clicks.props(what, points) : {})} />
      ) : <NoData text="No mails in this period." />}
    </ChartCard>
  );
}

export interface Col<T> { label: string; align?: 'left' | 'right'; cell: (r: T) => ReactNode; text?: (r: T) => string; className?: string }

/** Table with a search box and "show all". Rows can open an order. */
export function DataTable<T>({ rows, cols, onRow, rowKey, pageSize = 12, empty = 'Nothing here.', searchable = true }: {
  rows: T[]; cols: Col<T>[]; onRow?: (r: T) => void; rowKey: (r: T, i: number) => string; pageSize?: number; empty?: string; searchable?: boolean;
}) {
  const [q, setQ] = useState('');
  const [all, setAll] = useState(false);
  // Excel export: every row (not just the first page), as the cells read
  useExportTable(useMemo(() => columnRows(rows, cols.map((c) => ({ label: c.label, value: (r: T) => (c.text ? c.text(r) : c.cell(r)) }))), [rows, cols]));
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return rows;
    return rows.filter((r) => cols.some((c) => (c.text ? c.text(r) : '').toLowerCase().includes(t)));
  }, [rows, cols, q]);
  const page = all ? shown : shown.slice(0, pageSize);
  const th = 'whitespace-nowrap px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-ink-500 dark:text-white/50';
  if (!rows.length) return <NoData text={empty} />;
  return (
    <div>
      {searchable && rows.length > pageSize && (
        <div className="relative mb-3 max-w-xs">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400 dark:text-white/40" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search this table…"
            className="w-full rounded-lg border border-ink-200 bg-ink-50 py-1.5 pl-8 pr-3 text-xs text-ink-900 placeholder-ink-400 focus:outline-none focus:ring-2 focus:ring-brand-400/60 dark:border-white/10 dark:bg-white/5 dark:text-white dark:placeholder-white/40" />
        </div>
      )}
      <div className="overflow-x-auto">
        <table data-export-skip className="w-full text-sm">
          <thead>
            <tr className="border-b border-ink-200 text-left dark:border-white/10">
              {cols.map((c) => <th key={c.label} className={`${th} ${c.align === 'right' ? 'text-right' : ''}`}>{c.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {page.map((r, i) => (
              <tr key={rowKey(r, i)} onClick={onRow ? () => onRow(r) : undefined}
                className={`border-b border-ink-100 last:border-0 dark:border-white/5 ${onRow ? 'cursor-pointer hover:bg-ink-50 dark:hover:bg-white/5' : ''}`}>
                {cols.map((c) => (
                  <td key={c.label} className={`px-3 py-2 text-ink-700 dark:text-white/75 ${c.align === 'right' ? 'text-right tabular-nums' : ''} ${c.className ?? 'whitespace-nowrap'}`}>{c.cell(r)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-2 flex items-center gap-3 text-xs text-ink-500 dark:text-white/45">
        {shown.length > pageSize && (
          <button onClick={() => setAll(!all)} className="font-semibold text-brand-600 hover:underline dark:text-brand-300">
            {all ? 'Show fewer' : `Show all ${n(shown.length)}`}
          </button>
        )}
        {q && <span>{n(shown.length)} of {n(rows.length)} match</span>}
      </div>
    </div>
  );
}

/** Coloured "waiting" chip: green today, amber 1 day, red 2+ days. */
export function WaitChip({ days }: { days: number }) {
  const cls = days >= 2 ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300' : days >= 1 ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300' : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300';
  return <span className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${cls}`}>{days === 0 ? 'today' : `${days} d`}</span>;
}

export function Pill({ text, tone = 'info' }: { text: string; tone?: 'good' | 'bad' | 'warn' | 'info' | 'muted' }) {
  const cls = {
    good: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
    bad: 'bg-rose-500/15 text-rose-600 dark:text-rose-300',
    warn: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
    info: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
    muted: 'bg-ink-100 text-ink-500 dark:bg-white/10 dark:text-white/50',
  }[tone];
  return <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${cls}`}>{text}</span>;
}

export function StatusText({ status }: { status: string }) {
  const map: Record<string, [string, 'good' | 'warn' | 'bad' | 'muted']> = {
    sent: ['Sent', 'good'], drafted: ['Draft', 'warn'], not_found: ['Thread not found', 'bad'], failed: ['Failed', 'bad'], discarded: ['Draft deleted', 'muted'],
  };
  const [t, tone] = map[status] ?? [status, 'muted'];
  return <Pill text={t} tone={tone} />;
}

/** Mails per person for this team. */
export function PeopleCard({ people, color, filters }: { people: PersonRow[]; color: string; filters: Filters }) {
  const max = Math.max(1, ...people.map((p) => p.period));
  return (
    <ChartCard title="Mails by person" subtitle={`${periodLabel(filters)} · today's count on the right`} icon={<Users className="h-4 w-4" style={{ color }} />}>
      <DataTable rows={people} rowKey={(p) => p.employee} searchable={false} empty="No one has mailed in this period."
        cols={[
          { label: 'Person', cell: (p) => <b className="text-ink-900 dark:text-white">{p.employee}</b>, text: (p) => p.employee },
          {
            label: 'Mails in period', className: 'min-w-[170px]', cell: (p) => (
              <div className="flex items-center gap-2">
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-ink-100 dark:bg-white/10">
                  <div className="h-full rounded-full transition-all duration-700" style={{ width: `${(p.period / max) * 100}%`, background: `linear-gradient(90deg, ${color}, ${color}aa)` }} />
                </div>
                <b className="w-10 text-right tabular-nums text-ink-900 dark:text-white">{n(p.period)}</b>
              </div>
            ),
          },
          { label: 'Sent', align: 'right', cell: (p) => <span className="text-emerald-600 dark:text-emerald-400">{n(p.sent)}</span> },
          { label: 'Drafts', align: 'right', cell: (p) => <span className="text-amber-600 dark:text-amber-400">{n(p.drafts)}</span> },
          { label: 'Per day', align: 'right', cell: (p) => (p.period ? d1(p.perDay) : '—') },
          { label: 'Today', align: 'right', cell: (p) => <b className="text-ink-900 dark:text-white">{n(p.today)}</b> },
          { label: 'Last mail', cell: (p) => <span className="text-xs text-ink-500 dark:text-white/50">{niceDateTime(p.last)}</span> },
        ]} />
    </ChartCard>
  );
}

/** List of orders behind a chart slice (opens from a click). */
export function Drill({ drill, onClose, onOpenOrder }: { drill: { title: string; orderNos: string[] } | null; onClose: () => void; onOpenOrder: (id: string) => void }) {
  if (!drill) return null;
  const orders: Order[] = drill.orderNos.map((id) => getOrderById(id)).filter((o): o is Order => !!o);
  return (
    <div id="team-drill" className="glass-card scroll-mt-4 rounded-2xl p-4 animate-fade-in-up sm:p-5">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-ink-900 dark:text-white">{drill.title}</h3>
          <p className="text-xs text-ink-500 dark:text-white/50">
            {n(orders.length)} orders{drill.orderNos.length > orders.length ? ` (${drill.orderNos.length - orders.length} not in the online data)` : ''} · double-click a row for the full order
          </p>
        </div>
        <button onClick={onClose} className="rounded-lg p-2 text-ink-500 hover:bg-ink-100 dark:text-white/60 dark:hover:bg-white/10" aria-label="Close list"><X className="h-4 w-4" /></button>
      </div>
      <OrdersTable orders={orders} animateKey={drill.title} onOpenOrder={(o) => onOpenOrder(o.id)} />
    </div>
  );
}
/**
 * Click / double-click on a team chart: a click lists the orders behind the
 * slice (below the charts), a double-click shows their products with pictures.
 */
export interface TeamClicks {
  drill: ReturnType<typeof useDrill>;
  props: (title: string, list: Pair[]) => { onSelect: (i: number) => void; onOpen: (i: number) => void };
  open: (title: string, value: string, orders: string[] | undefined) => void;
  node: ReactNode | null;
}
export function useTeamClicks(filters: Filters, backLabel = 'Back to the team page'): TeamClicks {
  const drill = useDrill();
  const [gal, setGal] = useState<{ title: string; value: string; ids: string[] } | null>(null);
  useEffect(() => { document.querySelector('main')?.scrollTo({ top: 0 }); }, [gal]);
  const galleryData = useMemo(() => (gal ? buildSkuGalleryForOrders(gal.ids, filters) : null), [gal, filters]);
  const open = (title: string, value: string, orders: string[] | undefined) => {
    const ids = [...new Set(orders ?? [])];
    if (ids.length) setGal({ title, value, ids });
  };
  const props = (title: string, list: Pair[]) => ({
    onSelect: (i: number) => list[i] && drill.open(`${title} · ${list[i].label}`, list[i].orders),
    onOpen: (i: number) => list[i] && open(title, list[i].label, list[i].orders),
  });
  const node = gal && galleryData ? (
    <div className="px-3 py-4 sm:px-6 sm:py-6">
      <SkuGallery title={gal.title} value={gal.value} note={`${n(gal.ids.length)} orders`} gallery={galleryData}
        periodLabel={periodLabel(filters)} onBack={() => setGal(null)} backLabel={backLabel} />
    </div>
  ) : null;
  return { drill, props, open, node };
}

export function useDrill() {
  const [drill, setDrill] = useState<{ title: string; orderNos: string[] } | null>(null);
  const open = (title: string, orderNos: string[] | undefined) => {
    if (!orderNos?.length) return;
    setDrill({ title, orderNos: [...new Set(orderNos)] });
    setTimeout(() => document.getElementById('team-drill')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  };
  return { drill, open, close: () => setDrill(null) };
}

/** A row of small labelled numbers (inside a card). */
export function MiniStats({ items }: { items: { label: string; value: string; hint?: string; tone?: 'good' | 'bad' }[] }) {
  useExportTable(columnRows(items, [{ label: 'Measure', value: (x) => x.label }, { label: 'Value', value: (x) => x.value }, { label: 'Note', value: (x) => x.hint ?? '' }]));
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {items.map((x) => (
        <div key={x.label} className="rounded-xl bg-ink-50 px-3 py-2.5 dark:bg-white/[0.04]">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-500 dark:text-white/50">{x.label}</p>
          <p className={`mt-0.5 text-xl font-black tabular-nums ${x.tone === 'bad' ? 'text-rose-600 dark:text-rose-400' : x.tone === 'good' ? 'text-emerald-600 dark:text-emerald-400' : 'text-ink-900 dark:text-white'}`}>{x.value}</p>
          {x.hint && <p className="text-[11px] text-ink-500 dark:text-white/45">{x.hint}</p>}
        </div>
      ))}
    </div>
  );
}
