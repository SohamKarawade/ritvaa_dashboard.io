import { useMemo, useState } from 'react';
import {
  BellRing, ShieldAlert, AlertTriangle, IndianRupee, CheckCircle2, ChevronDown, ExternalLink, Info, Undo2, Search, Phone, MapPin,
} from 'lucide-react';
import { KPICard } from '@/components/KPICard';
import { ChartCard } from '@/components/ChartCard';
import { formatCurrency, formatNumber } from '@/lib/format';
import { useExportTable, round } from '@/lib/excelExport';
import {
  ACTION_LABEL, PIN_MIN_PROBLEMS, PIN_WINDOW_DAYS, RATE_HIGH, RATE_MEDIUM, rateBand, saveReview, useAlerts, pinKey,
  type History, type OrderAlert, type ReviewAction,
} from '@/lib/alerts';

const BAND = {
  high: { color: '#ef4444', to: '#f43f5e', text: 'High risk', cls: 'text-rose-600 dark:text-rose-300' },
  medium: { color: '#f59e0b', to: '#f97316', text: 'Medium risk', cls: 'text-amber-600 dark:text-amber-300' },
  low: { color: '#10b981', to: '#14b8a6', text: 'Low risk – mostly delivered', cls: 'text-emerald-600 dark:text-emerald-300' },
  none: { color: '#64748b', to: '#94a3b8', text: 'No finished orders yet', cls: 'text-ink-500 dark:text-white/50' },
};
const pct = (r: number | null) => (r === null ? '—' : `${Math.round(r)}%`);

/** Delivered / RTO / cancelled as one bar */
function HistoryBar({ h, wide = false }: { h: History; wide?: boolean }) {
  const parts = [
    { n: h.delivered, c: '#10b981', l: 'delivered' },
    { n: h.rto, c: '#ef4444', l: 'RTO' },
    { n: h.cancelled, c: '#f59e0b', l: 'cancelled' },
    { n: h.open, c: '#94a3b8', l: 'still open' },
  ].filter((x) => x.n > 0);
  const total = parts.reduce((a, x) => a + x.n, 0) || 1;
  return (
    <div className={wide ? 'w-full' : 'w-40'}>
      <div className="flex h-2 overflow-hidden rounded-full bg-ink-100 dark:bg-white/10">
        {parts.map((x) => <div key={x.l} style={{ width: `${(x.n / total) * 100}%`, background: x.c }} />)}
      </div>
      <div className="mt-1 flex flex-wrap gap-x-2 text-[10px] text-ink-600 dark:text-white/60">
        {parts.map((x) => <span key={x.l}><span className="inline-block h-1.5 w-1.5 rounded-full align-middle" style={{ background: x.c }} /> {x.n} {x.l}</span>)}
      </div>
    </div>
  );
}

interface Props {
  dataVersion: number;
  onOpenOrder: (id: string) => void;
}

type View = 'open' | 'red' | 'yellow' | 'checked' | 'all';

const nice = (iso: string) => new Date(iso.slice(0, 10) + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const STATUS: Record<string, string> = { rto: 'RTO', cancelled: 'Cancelled', placed: 'Placed', pending: 'Pending', confirmed: 'Confirmed', delivered: 'Delivered', in_transit: 'In transit', returned: 'Returned' };
const ACTION_STYLE: Record<ReviewAction, string> = {
  confirmed: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  prepaid: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  cancel: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
  hold: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
};

export function Alerts({ dataVersion, onOpenOrder }: Props) {
  const { alerts, open, red, yellow } = useAlerts(dataVersion);
  const [view, setView] = useState<View>('open');
  const [q, setQ] = useState('');
  const [showRules, setShowRules] = useState(false);
  const animateKey = `${dataVersion}-${alerts.length}-${open.length}`;

  const atRisk = open.reduce((s, a) => s + a.order.value, 0);
  const highRisk = open.filter((a) => rateBand(a.rate) === 'high').length;
  const checked = alerts.filter((a) => a.review && a.review.action !== 'hold');
  const list = useMemo(() => {
    const base = view === 'open' ? open : view === 'red' ? open.filter((a) => a.level === 'red') : view === 'yellow' ? open.filter((a) => a.level === 'yellow') : view === 'checked' ? checked : alerts;
    const t = q.trim().toLowerCase();
    return t ? base.filter((a) => `${a.order.id} ${a.order.customer} ${a.order.details?.phone ?? ''} ${a.order.details?.pincode ?? ''} ${a.order.city}`.toLowerCase().includes(t)) : base;
  }, [view, open, checked, alerts, q]);

  useExportTable(list.map((a) => ({
    Alert: a.level === 'red' ? 'Red' : 'Yellow', 'RTO + cancellation %': a.rate === null ? '' : Math.round(a.rate), Score: a.score, 'Order ID': a.order.id, 'Order date': a.order.date.slice(0, 10),
    'Waiting (days)': a.waitingDays, Customer: a.order.customer, Phone: a.order.details?.phone ?? '', PIN: a.order.details?.pincode ?? '',
    City: a.order.city, State: a.order.state, 'Order value (₹)': round(a.order.value), Payment: a.order.paymentMode, Reason: a.headline,
    'Customer: delivered': a.customerHistory.delivered, 'Customer: RTO': a.customerHistory.rto, 'Customer: cancelled': a.customerHistory.cancelled,
    'Customer RTO + cancellation %': a.customerHistory.rate === null ? '' : Math.round(a.customerHistory.rate),
    'Past orders of the customer': a.customerOrders.map((c) => `#${c.order.id} ${STATUS[c.order.status] ?? c.order.status} ${c.order.date.slice(0, 10)} (${c.matched.join('+')})`).join(' | '),
    [`RTO / cancelled in this PIN (${PIN_WINDOW_DAYS} days)`]: a.pin.length,
    'Checked': a.review ? ACTION_LABEL[a.review.action] : '', 'Checked by': a.review?.reviewed_by ?? '', Note: a.review?.note ?? '',
  })), { title: 'Order alerts' });

  const tabs: [View, string, number][] = [
    ['open', 'To check', open.length], ['red', 'Red', red], ['yellow', 'Yellow', yellow], ['checked', 'Checked', checked.length], ['all', 'All', alerts.length],
  ];

  return (
    <div className="px-3 py-4 sm:px-6 sm:py-6 space-y-4 sm:space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3 animate-fade-in-up">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-ink-900 dark:text-white flex items-center gap-2">
            <BellRing className="h-6 w-6 text-rose-500" /> Order Alerts
          </h1>
          <p className="text-xs sm:text-sm text-ink-500 dark:text-white/55 mt-0.5">
            Orders not yet dispatched that may end in RTO or cancellation — checked against every past order. Call before you ship.
          </p>
        </div>
        <button onClick={() => setShowRules((v) => !v)} className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium glass-card text-ink-700 dark:text-white/75">
          <Info className="h-3.5 w-3.5" /> How alerts work <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showRules ? 'rotate-180' : ''}`} />
        </button>
      </div>

      {showRules && (
        <div className="glass-card rounded-2xl p-4 text-xs leading-relaxed text-ink-700 dark:text-white/70 grid gap-3 md:grid-cols-2 animate-fade-in">
          <div>
            <p className="font-semibold text-rose-600 dark:text-rose-300 mb-1">● Red — this customer had trouble before</p>
            <p>An earlier order of the <b>same customer</b> ended in RTO or was cancelled (any date). Same customer = at least <b>2 of</b>: name, phone, PIN code match (the email counts like the phone). Names are matched ignoring spaces, capitals and word order.</p>
          </div>
          <div>
            <p className="font-semibold text-amber-600 dark:text-amber-300 mb-1">● Yellow — risky PIN code</p>
            <p>The order's PIN code had <b>{PIN_MIN_PROBLEMS} or more</b> RTO / cancelled orders in the <b>{PIN_WINDOW_DAYS} days</b> up to this order.</p>
          </div>
          <div className="md:col-span-2 text-ink-500 dark:text-white/50">
            Checked: orders not yet dispatched (Placed / Pending / Confirmed). Not counted against an order: an order it replaced (Replaced Order ID) and cancellations marked test / duplicate / internal.
            <b>The big %</b> = RTO + cancellation rate: (RTO + cancelled) ÷ (delivered + RTO + cancelled) of the customer's earlier orders (red), or of the PIN code's orders in the {PIN_WINDOW_DAYS} days (yellow). Orders still in transit / pending aren't in it.
            {' '}<span className="text-rose-600 dark:text-rose-300 font-semibold">{RATE_HIGH}%+ high</span> · <span className="text-amber-600 dark:text-amber-300 font-semibold">{RATE_MEDIUM}–{RATE_HIGH - 1}% medium</span> · <span className="text-emerald-600 dark:text-emerald-300 font-semibold">under {RATE_MEDIUM}% low (mostly delivers)</span>.
            The list is sorted by risk, which follows this % (plus a little for RTO and COD). Mark what you did — the alert stops ringing the bell for everyone ("On hold" keeps it ringing).
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
        <KPICard icon={ShieldAlert} label="Red Alerts" value={red} format="number" gradientFrom="#ef4444" gradientTo="#f43f5e" delay={0.05} animateKey={animateKey}
          sublabel="Same customer had RTO / cancellation" onSelect={() => setView(view === 'red' ? 'open' : 'red')} active={view === 'red'} />
        <KPICard icon={AlertTriangle} label="Yellow Alerts" value={yellow} format="number" gradientFrom="#f59e0b" gradientTo="#fbbf24" delay={0.1} animateKey={animateKey}
          sublabel={`PIN with ${PIN_MIN_PROBLEMS}+ RTO / cancellations in ${PIN_WINDOW_DAYS} days`} onSelect={() => setView(view === 'yellow' ? 'open' : 'yellow')} active={view === 'yellow'} />
        <KPICard icon={IndianRupee} label="Value at Risk" value={atRisk} format="currency" gradientFrom="#f97316" gradientTo="#f43f5e" delay={0.15} animateKey={animateKey}
          sublabel={`${formatNumber(highRisk)} with RTO + cancellation ${RATE_HIGH}%+ · ${formatNumber(open.filter((a) => a.order.paymentMode === 'COD').length)} COD`} />
        <KPICard icon={CheckCircle2} label="Checked by Team" value={checked.length} format="number" gradientFrom="#10b981" gradientTo="#14b8a6" delay={0.2} animateKey={animateKey}
          sublabel="Marked confirmed / prepaid / cancel" onSelect={() => setView(view === 'checked' ? 'open' : 'checked')} active={view === 'checked'} />
      </div>

      <ChartCard title="Alerts" subtitle="Riskiest first · click an order number to open it" delay={0.2} icon={<BellRing className="h-4 w-4 text-rose-500" />}
        actions={
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-ink-400 dark:text-white/40" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Order, name, phone, PIN"
              className="w-40 sm:w-52 pl-8 pr-2 py-1.5 rounded-lg bg-ink-50 dark:bg-white/5 text-xs text-ink-900 dark:text-white border border-ink-200 dark:border-white/10 outline-none focus:border-brand-400" />
          </div>
        }>
        <div className="mb-3 flex flex-wrap gap-1 rounded-xl bg-ink-100/70 dark:bg-white/5 p-1 w-fit">
          {tabs.map(([v, label, count]) => (
            <button key={v} onClick={() => setView(v)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-all ${view === v ? 'bg-gradient-to-r from-brand-500 to-accent-500 text-white shadow' : 'text-ink-600 dark:text-white/60 hover:text-ink-900 dark:hover:text-white'}`}>
              {label} <span className="ml-1 opacity-75 tabular-nums">{count}</span>
            </button>
          ))}
        </div>
        {list.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-12 text-center">
            <CheckCircle2 className="h-9 w-9 text-emerald-500" />
            <p className="text-sm font-semibold text-ink-900 dark:text-white">{view === 'open' ? 'Nothing to check right now' : 'No alerts here'}</p>
            <p className="text-xs text-ink-500 dark:text-white/50">{view === 'open' ? 'No pending order matches a past RTO / cancellation.' : 'Try another tab.'}</p>
          </div>
        ) : (
          <div className="space-y-3">
            {list.map((a) => <AlertRow key={a.order.id} a={a} onOpenOrder={onOpenOrder} />)}
          </div>
        )}
      </ChartCard>
    </div>
  );
}

function AlertRow({ a, onOpenOrder }: { a: OrderAlert; onOpenOrder: (id: string) => void }) {
  const [openRow, setOpenRow] = useState(a.level === 'red' && !a.review);
  const [note, setNote] = useState(a.review?.note ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const o = a.order;
  const red = a.level === 'red';
  const act = async (action: ReviewAction | 'clear') => {
    setBusy(true); setErr('');
    const e = await saveReview(o.id, action, a.level, note);
    setBusy(false);
    if (e) setErr(e);
  };
  const tone = red ? '#ef4444' : '#f59e0b';
  const h = red ? a.customerHistory : a.pinHistory;
  const band = BAND[rateBand(a.rate)];
  return (
    <div className={`rounded-2xl border bg-white/60 dark:bg-white/[0.03] overflow-hidden animate-fade-in-up ${a.review && a.review.action !== 'hold' ? 'opacity-70' : ''}`}
      style={{ borderColor: `${band.color}55`, boxShadow: `inset 4px 0 0 ${band.color}` }}>
      <button onClick={() => setOpenRow((v) => !v)} className="w-full text-left px-4 py-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        {/* THE main number: RTO + cancellation % */}
        <div className="flex items-center gap-3 rounded-2xl px-3 py-2 min-w-[200px]" style={{ background: `linear-gradient(135deg, ${band.color}22, ${band.to}11)`, boxShadow: `inset 0 0 0 1px ${band.color}55` }}>
          <span className="font-display text-4xl font-extrabold tabular-nums leading-none" style={{ color: band.color }}>{pct(a.rate)}</span>
          <span className="leading-tight">
            <span className="block text-[11px] font-bold uppercase tracking-wide text-ink-800 dark:text-white/85">RTO + Cancellation</span>
            <span className={`block text-[11px] font-semibold ${band.cls}`}>{band.text}</span>
            <span className="block text-[10px] text-ink-500 dark:text-white/45">{red ? 'this customer' : `PIN · ${PIN_WINDOW_DAYS} days`} · {h.rto + h.cancelled} of {h.finished} finished</span>
          </span>
        </div>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold text-white shadow-sm" style={{ background: `linear-gradient(135deg, ${tone}, ${red ? '#f43f5e' : '#fbbf24'})` }}>
              {red ? <ShieldAlert className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
              {red ? 'RED · same customer' : 'YELLOW · risky PIN'}
            </span>
            <span className="text-sm font-semibold text-ink-900 dark:text-white">
              <span role="link" tabIndex={0} onClick={(e) => { e.stopPropagation(); onOpenOrder(o.id); }} className="text-brand-600 dark:text-brand-300 hover:underline cursor-pointer">#{o.id}</span>
              <span className="ml-2 font-medium">{o.customer}</span>
            </span>
          </div>
          <HistoryBar h={h} />
        </div>
        <span className="ml-auto flex items-center gap-3 text-xs text-ink-600 dark:text-white/60">
          <span className="font-semibold tabular-nums text-ink-900 dark:text-white">{formatCurrency(o.value)}</span>
          <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${o.paymentMode === 'COD' ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300' : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'}`}>{o.paymentMode}</span>
          <span className="tabular-nums" title="Days since the order was placed">{a.waitingDays === 0 ? 'today' : `${a.waitingDays} day${a.waitingDays === 1 ? '' : 's'} waiting`}</span>
          {a.review && <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${ACTION_STYLE[a.review.action]}`}>{ACTION_LABEL[a.review.action]}</span>}
          <ChevronDown className={`h-4 w-4 transition-transform ${openRow ? 'rotate-180' : ''}`} />
        </span>
      </button>

      {openRow && (
        <div className="border-t border-ink-200/60 dark:border-white/10 px-4 py-3 space-y-3 animate-fade-in">
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-ink-600 dark:text-white/60">
            <span>Ordered <b className="text-ink-800 dark:text-white/85">{nice(o.date)}</b> · {STATUS[o.status] ?? o.status}</span>
            <span className="inline-flex items-center gap-1"><Phone className="h-3 w-3" />{o.details?.phone || '—'}</span>
            <span className="inline-flex items-center gap-1"><MapPin className="h-3 w-3" />{pinKey(o.details?.pincode) || o.details?.pincode || 'no PIN'} · {o.city}, {o.state}</span>
            {o.details?.email && <span>{o.details.email}</span>}
          </div>

          {a.customerOrders.length > 0 && (
            <div>
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-700 dark:text-white/75">
                  Same customer — all earlier orders ({a.customerOrders.length}) · RTO + cancellation <span style={{ color: BAND[rateBand(a.customerHistory.rate)].color }}>{pct(a.customerHistory.rate)}</span>
                </p>
                <div className="w-64"><HistoryBar h={a.customerHistory} wide /></div>
              </div>
              <div className="overflow-x-auto">
                <table data-export-skip className="w-full min-w-[560px] text-xs">
                  <thead><tr className="text-left text-[10px] uppercase tracking-wider text-ink-500 dark:text-white/40"><th className="py-1 pr-3">Order</th><th className="py-1 pr-3">Date</th><th className="py-1 pr-3">Result</th><th className="py-1 pr-3">Name / phone / PIN</th><th className="py-1 pr-3">Matched on</th><th className="py-1 text-right">Value</th></tr></thead>
                  <tbody className="divide-y divide-ink-200/50 dark:divide-white/5">
                    {a.customerOrders.map((c) => (
                      <tr key={c.order.id}>
                        <td className="py-1.5 pr-3"><button onClick={() => onOpenOrder(c.order.id)} className="text-brand-600 dark:text-brand-300 hover:underline">#{c.order.id}</button></td>
                        <td className="py-1.5 pr-3 whitespace-nowrap">{nice(c.order.date)}</td>
                        <td className="py-1.5 pr-3"><span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${c.order.status === 'rto' || c.order.status === 'returned' ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300' : c.order.status === 'cancelled' ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300' : c.order.status === 'delivered' ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-ink-100 dark:bg-white/10 text-ink-600 dark:text-white/60'}`}>{STATUS[c.order.status] ?? c.order.status}</span>{c.order.details?.reason ? <span className="ml-1 text-ink-500 dark:text-white/45">{c.order.details.reason}</span> : null}</td>
                        <td className="py-1.5 pr-3 text-ink-600 dark:text-white/60">{c.order.customer} · {c.order.details?.phone || '—'} · {c.order.details?.pincode || '—'}</td>
                        <td className="py-1.5 pr-3">{c.matched.join(' + ')}</td>
                        <td className="py-1.5 text-right tabular-nums">{formatCurrency(c.order.value)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {a.pin.length > 0 && (
            <div>
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-600 dark:text-amber-300">
                  PIN {pinKey(o.details?.pincode)} — last {PIN_WINDOW_DAYS} days · RTO + cancellation <span style={{ color: BAND[rateBand(a.pinHistory.rate)].color }}>{pct(a.pinHistory.rate)}</span> ({a.pin.length} of {a.pinHistory.finished} finished)
                </p>
                <div className="w-64"><HistoryBar h={a.pinHistory} wide /></div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {a.pin.map((p) => (
                  <button key={p.id} onClick={() => onOpenOrder(p.id)} className="rounded-lg bg-ink-100/80 dark:bg-white/5 px-2 py-1 text-[11px] text-ink-700 dark:text-white/70 hover:bg-ink-200/70 dark:hover:bg-white/10">
                    #{p.id} · {STATUS[p.status]} · {new Date(p.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} · {p.customer}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (what the customer said)…" maxLength={500}
              className="min-w-[200px] flex-1 rounded-lg bg-ink-50 dark:bg-white/5 px-3 py-1.5 text-xs text-ink-900 dark:text-white border border-ink-200 dark:border-white/10 outline-none focus:border-brand-400" />
            {(['confirmed', 'prepaid', 'cancel', 'hold'] as ReviewAction[]).map((ac) => (
              <button key={ac} disabled={busy} onClick={() => act(ac)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 ${ACTION_STYLE[ac]} ${a.review?.action === ac ? 'ring-2 ring-current' : 'hover:brightness-110'}`}>
                {ACTION_LABEL[ac]}
              </button>
            ))}
            {a.review && (
              <button disabled={busy} onClick={() => act('clear')} className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs text-ink-500 dark:text-white/50 hover:bg-ink-100 dark:hover:bg-white/10">
                <Undo2 className="h-3.5 w-3.5" /> Undo
              </button>
            )}
            <button onClick={() => onOpenOrder(o.id)} className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-brand-600 dark:text-brand-300 hover:bg-brand-500/10">
              Open order <ExternalLink className="h-3.5 w-3.5" />
            </button>
          </div>
          {a.review && (
            <p className="text-[11px] text-ink-500 dark:text-white/45">
              {ACTION_LABEL[a.review.action]} by <b>{a.review.reviewed_by || 'someone'}</b> on {new Date(a.review.reviewed_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
              {a.review.note ? ` — “${a.review.note}”` : ''}
            </p>
          )}
          {err && <p className="text-[11px] text-rose-500">{err}</p>}
        </div>
      )}
    </div>
  );
}
