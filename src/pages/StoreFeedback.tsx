import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  MessageSquare, ShoppingBag, UserX, TrendingUp, Users, CalendarDays, PieChart, BarChart3, Store as StoreIcon, Gem,
  Sparkles, Heart, ThumbsDown, Table2, Loader2, AlertCircle, RefreshCw, X, Search, Phone,
} from 'lucide-react';

import { KPICard } from '@/components/KPICard';
import { ChartCard } from '@/components/ChartCard';
import { AreaChart } from '@/components/charts/AreaChart';
import { BarChart } from '@/components/charts/BarChart';
import { HBarChart } from '@/components/charts/HBarChart';
import { DonutChart } from '@/components/charts/DonutChart';
import { formatNumber } from '@/lib/format';
import { ExportRows } from '@/lib/excelExport';
import { storePeriod, type StoreFilters } from '@/lib/storeData';
import { answerLabel, answerOrder, loadFeedback, type FeedbackField, type FeedbackRow } from '@/lib/storeDesk';

type Local = Partial<Record<FeedbackField | 'day', string>>;
const FIELD_NAME: Record<FeedbackField | 'day', string> = {
  customer_source: 'Source', customer_gender: 'Gender', customer_age: 'Age', looking_for: 'Looking for', collection_browsed: 'Collection',
  browsing_occasion: 'Occasion', made_purchase: 'Purchase', liked_reason: 'Liked', not_purchase_reason: 'Not bought because',
  smartgold_explained: 'SmartGold explained', collection_shown: 'Collection shown', tryon_demo: 'Try-on shown', day: 'Day',
};
const COLORS = ['#8b5cf6', '#06b6d4', '#f43f5e', '#f59e0b', '#10b981', '#6366f1', '#ec4899', '#14b8a6', '#f97316', '#3b82f6', '#a855f7', '#eab308'];
const niceDay = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

interface Bucket { key: string; label: string; value: number }
function count(rows: FeedbackRow[], field: FeedbackField, ordered = false): Bucket[] {
  const m = new Map<string, number>();
  for (const r of rows) {
    const v = r[field];
    if (v == null || v === '') continue;
    m.set(v, (m.get(v) ?? 0) + 1);
  }
  const list = [...m.entries()].map(([key, value]) => ({ key, label: answerLabel(field, key), value }));
  if (ordered) {
    const order = answerOrder(field);
    return list.sort((a, b) => (order.indexOf(a.key) + 1 || 99) - (order.indexOf(b.key) + 1 || 99));
  }
  return list.sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
}

/** Store Dashboard → Customer Feedback: StoreDesk's customer-journey forms, in the dashboard's look. */
export function StoreFeedback({ filters }: { filters: StoreFilters }) {
  const [all, setAll] = useState<FeedbackRow[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = (force = false) => {
    setBusy(true);
    loadFeedback(force)
      .then((d) => { setAll(d.rows ?? []); setError(d.ok ? '' : d.error || 'Could not read StoreDesk'); })
      .catch((e) => { setAll([]); setError(e instanceof Error ? e.message : String(e)); })
      .finally(() => setBusy(false));
  };
  useEffect(() => { load(); }, []);

  const [local, setLocal] = useState<Local>({});
  const [panel, setPanel] = useState<{ title: string; rows: FeedbackRow[] } | null>(null);
  const pick = (k: keyof Local, v: string) => setLocal((l) => ({ ...l, [k]: l[k] === v ? undefined : v }));

  // Dashboard filters: dates + store (the other store filters are about bills / products)
  const base = useMemo(() => {
    if (!all) return [];
    const { start, end } = storePeriod(filters);
    const store = filters.store && filters.store !== 'All' ? filters.store.toLowerCase() : '';
    return all.filter((r) => r.business_date >= start && r.business_date <= end && (!store || (r.store_name || '').toLowerCase() === store));
  }, [all, filters]);
  const apply = (rows: FeedbackRow[], skip?: keyof Local) => rows.filter((r) => (Object.keys(local) as (keyof Local)[]).every((k) => {
    const v = local[k];
    if (!v || k === skip) return true;
    return k === 'day' ? r.business_date === v : r[k] === v;
  }));
  const rows = useMemo(() => apply(base), [base, local]); // eslint-disable-line react-hooks/exhaustive-deps
  const animateKey = JSON.stringify([filters, local, all?.length ?? 0]);

  const total = rows.length;
  const bought = rows.filter((r) => r.made_purchase === 'yes').length;
  const notBought = rows.filter((r) => r.made_purchase === 'no').length;
  const days = new Set(rows.map((r) => r.business_date)).size;
  const src = useMemo(() => count(rows, 'customer_source'), [rows]);

  const chart = (field: FeedbackField, ordered = false) => count(apply(base, field), field, ordered);
  const source = useMemo(() => chart('customer_source'), [base, local]); // eslint-disable-line react-hooks/exhaustive-deps
  const purchase = useMemo(() => chart('made_purchase'), [base, local]); // eslint-disable-line react-hooks/exhaustive-deps
  const gender = useMemo(() => chart('customer_gender'), [base, local]); // eslint-disable-line react-hooks/exhaustive-deps
  const age = useMemo(() => chart('customer_age', true), [base, local]); // eslint-disable-line react-hooks/exhaustive-deps
  const looking = useMemo(() => chart('looking_for'), [base, local]); // eslint-disable-line react-hooks/exhaustive-deps
  const collection = useMemo(() => chart('collection_browsed'), [base, local]); // eslint-disable-line react-hooks/exhaustive-deps
  const occasion = useMemo(() => chart('browsing_occasion'), [base, local]); // eslint-disable-line react-hooks/exhaustive-deps
  const liked = useMemo(() => chart('liked_reason'), [base, local]); // eslint-disable-line react-hooks/exhaustive-deps
  const notWhy = useMemo(() => chart('not_purchase_reason'), [base, local]); // eslint-disable-line react-hooks/exhaustive-deps
  const trend = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of apply(base, 'day')) m.set(r.business_date, (m.get(r.business_date) ?? 0) + 1);
    return [...m.entries()].sort().map(([d, v]) => ({ date: d, label: new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }), value: v }));
  }, [base, local]); // eslint-disable-line react-hooks/exhaustive-deps

  const openList = (field: keyof Local, value: string, label: string) => {
    const list = apply(base, field).filter((r) => (field === 'day' ? r.business_date === value : r[field] === value));
    setPanel({ title: `${FIELD_NAME[field]}: ${label}`, rows: list });
  };
  const handlers = (field: FeedbackField, data: Bucket[]) => ({
    onSelect: (i: number) => pick(field, data[i].key),
    onOpen: (i: number) => openList(field, data[i].key, data[i].label),
    activeLabel: local[field] ? answerLabel(field, local[field]) : undefined,
  });

  if (all === null) {
    return <div className="flex flex-col items-center justify-center gap-3 py-24"><Loader2 className="h-9 w-9 animate-spin text-brand-500" /><p className="text-sm text-ink-500 dark:text-white/60">Reading StoreDesk…</p></div>;
  }
  if (error && !all.length) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 px-6 py-20 text-center">
        <AlertCircle className="h-10 w-10 text-rose-500" />
        <p className="font-semibold text-ink-900 dark:text-white">Couldn't read the StoreDesk customer feedback</p>
        <p className="max-w-lg text-sm text-ink-500 dark:text-white/60">{error}</p>
        <button onClick={() => load(true)} className="mt-2 rounded-lg bg-brand-500/20 px-4 py-2 text-sm font-medium text-brand-600 dark:text-brand-200">Retry</button>
      </div>
    );
  }
  const activeKeys = (Object.keys(local) as (keyof Local)[]).filter((k) => local[k]);

  return (
    <div className="px-3 py-4 sm:px-6 sm:py-6 space-y-4 sm:space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3 animate-fade-in-up">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-ink-900 dark:text-white flex items-center gap-2">
            <MessageSquare className="h-6 w-6 text-brand-500" /> Customer Feedback
          </h1>
          <p className="text-xs sm:text-sm text-ink-500 dark:text-white/55 mt-0.5">
            Customer-journey forms filled in the store on StoreDesk · {formatNumber(base.length)} responses in this period · live from the StoreDesk database
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {activeKeys.map((k) => (
            <button key={k} onClick={() => setLocal((l) => ({ ...l, [k]: undefined }))}
              className="rounded-full bg-brand-500/15 px-3 py-1 text-xs font-medium text-brand-700 dark:text-brand-200 hover:bg-brand-500/25">
              {FIELD_NAME[k]}: {k === 'day' ? niceDay(local[k]!) : answerLabel(k as FeedbackField, local[k])} ✕
            </button>
          ))}
          <button onClick={() => load(true)} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs text-ink-600 dark:text-white/65 hover:bg-ink-100 dark:hover:bg-white/10">
            <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
      </div>
      {error && <p className="flex items-center gap-2 rounded-xl bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200"><AlertCircle className="h-4 w-4 shrink-0" />{error}</p>}

      {total === 0 ? (
        <p className="py-16 text-center text-sm text-ink-500 dark:text-white/50">{all.length ? 'No customer feedback in this period / for these filters.' : 'No customer feedback has been filled in StoreDesk yet.'}</p>
      ) : (
        <>
          {/* KPIs */}
          <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3 sm:gap-4">
            <KPICard icon={Users} label="Visiting customers" value={total} format="number" gradientFrom="#8b5cf6" gradientTo="#6366f1" sublabel="feedback forms filled" delay={0} animateKey={animateKey} />
            <KPICard icon={ShoppingBag} label="Purchased" value={bought} format="number" gradientFrom="#10b981" gradientTo="#22d3ee" sublabel={`${total ? Math.round((bought / total) * 100) : 0}% of visitors`} delay={0.05} animateKey={animateKey}
              onSelect={() => pick('made_purchase', 'yes')} onOpen={() => openList('made_purchase', 'yes', 'Purchased')} active={local.made_purchase === 'yes'} />
            <KPICard icon={UserX} label="Visited, didn't buy" value={notBought} format="number" gradientFrom="#f43f5e" gradientTo="#f97316" sublabel="added to Store Overview's visiting customers" delay={0.1} animateKey={animateKey}
              onSelect={() => pick('made_purchase', 'no')} onOpen={() => openList('made_purchase', 'no', "Didn't buy")} active={local.made_purchase === 'no'} />
            <KPICard icon={TrendingUp} label="Conversion rate" value={total ? (bought / total) * 100 : 0} format="percent" decimals={1} gradientFrom="#22c55e" gradientTo="#10b981" sublabel={`${bought} of ${total} bought`} delay={0.15} animateKey={animateKey} />
            <TextTile icon={Sparkles} label="Top source" value={src[0]?.label ?? '—'} sub={src[0] ? `${src[0].value} visitors · ${Math.round((src[0].value / total) * 100)}%` : ''} delay={0.2}
              onClick={() => src[0] && pick('customer_source', src[0].key)} />
            <KPICard icon={CalendarDays} label="Visitors a day" value={days ? total / days : 0} format="number" decimals={1} gradientFrom="#06b6d4" gradientTo="#3b82f6" sublabel={`over ${days} day${days === 1 ? '' : 's'} with feedback`} delay={0.25} animateKey={animateKey} />
          </div>

          <ChartCard title="Responses over time" subtitle="Feedback forms per day · click a day to filter, double-click to see who came" icon={<TrendingUp className="h-5 w-5 text-brand-500" />}>
            <AreaChart data={trend.map((t) => ({ label: t.label, value: t.value }))} valueFormat="number" animateKey={animateKey} showTrendline
              activeIndex={local.day ? trend.findIndex((t) => t.date === local.day) : undefined}
              onSelect={(i) => pick('day', trend[i].date)} onOpen={(i) => openList('day', trend[i].date, niceDay(trend[i].date))} />
          </ChartCard>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
            <ChartCard title="Customer source" subtitle="How they heard about Ritvaa · click to filter, double-click to see who" icon={<Users className="h-5 w-5 text-cyan-500" />}>
              <BarChart data={source.map((b) => ({ label: b.label, value: b.value }))} valueFormat="number" share height={260} gradientFrom="#8b5cf6" gradientTo="#06b6d4" animateKey={animateKey} {...handlers('customer_source', source)} />
            </ChartCard>
            <ChartCard title="Purchase conversion" subtitle="Did the customer buy? · click to filter, double-click to see who" icon={<ShoppingBag className="h-5 w-5 text-emerald-500" />} delay={0.05}>
              <DonutChart data={purchase.map((b) => ({ label: b.label, value: b.value, color: b.key === 'yes' ? '#10b981' : '#f43f5e', color2: b.key === 'yes' ? '#22d3ee' : '#f97316' }))}
                centerLabel="visitors" centerValue={purchase.reduce((s, b) => s + b.value, 0)} animateKey={animateKey} {...handlers('made_purchase', purchase)} />
            </ChartCard>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
            <ChartCard title="Gender split" subtitle="Customer gender · click to filter, double-click to see who" icon={<PieChart className="h-5 w-5 text-pink-500" />}>
              <DonutChart data={gender.map((b, i) => ({ label: b.label, value: b.value, color: COLORS[(i + 6) % COLORS.length] }))} centerLabel="visitors" centerValue={gender.reduce((s, b) => s + b.value, 0)}
                animateKey={animateKey} {...handlers('customer_gender', gender)} />
            </ChartCard>
            <ChartCard title="Age groups" subtitle="Customer age · click to filter, double-click to see who" icon={<BarChart3 className="h-5 w-5 text-amber-500" />} delay={0.05}>
              <BarChart data={age.map((b) => ({ label: b.label, value: b.value }))} valueFormat="number" share height={240} gradientFrom="#f59e0b" gradientTo="#f43f5e" animateKey={animateKey} {...handlers('customer_age', age)} />
            </ChartCard>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
            <ChartCard title="Looking for" subtitle="What customers came for · click to filter, double-click to see who" icon={<StoreIcon className="h-5 w-5 text-violet-500" />}>
              <HBarChart data={looking.map((b) => ({ label: b.label, value: b.value }))} valueFormat="number" share gradientFrom="#6366f1" gradientTo="#ec4899" animateKey={animateKey} {...handlers('looking_for', looking)} />
            </ChartCard>
            <ChartCard title="Collection browsed" subtitle="Most time spent on · click to filter, double-click to see who" icon={<Gem className="h-5 w-5 text-pink-500" />} delay={0.05}>
              <HBarChart data={collection.map((b) => ({ label: b.label, value: b.value }))} valueFormat="number" share gradientFrom="#ec4899" gradientTo="#f59e0b" animateKey={animateKey} {...handlers('collection_browsed', collection)} />
            </ChartCard>
          </div>

          <ChartCard title="Shopping occasion" subtitle="What customers were browsing for · click to filter, double-click to see who" icon={<ShoppingBag className="h-5 w-5 text-cyan-500" />}>
            <BarChart data={occasion.map((b) => ({ label: b.label, value: b.value }))} valueFormat="number" share height={260} gradientFrom="#06b6d4" gradientTo="#10b981" animateKey={animateKey} {...handlers('browsing_occasion', occasion)} />
          </ChartCard>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
            <ChartCard title="Why they bought" subtitle="What the customer liked (bought) · click to filter, double-click to see who" icon={<Heart className="h-5 w-5 text-emerald-500" />}>
              {liked.length ? <HBarChart data={liked.map((b) => ({ label: b.label, value: b.value }))} valueFormat="number" share gradientFrom="#10b981" gradientTo="#06b6d4" animateKey={animateKey} {...handlers('liked_reason', liked)} />
                : <Empty text="No purchase in this view." />}
            </ChartCard>
            <ChartCard title="Reasons for not purchasing" subtitle="Why customers didn't buy · click to filter, double-click to see who" icon={<ThumbsDown className="h-5 w-5 text-rose-500" />} delay={0.05}>
              {notWhy.length ? <HBarChart data={notWhy.map((b) => ({ label: b.label, value: b.value }))} valueFormat="number" share gradientFrom="#f43f5e" gradientTo="#f59e0b" animateKey={animateKey} {...handlers('not_purchase_reason', notWhy)} />
                : <Empty text="Everyone in this view bought." />}
            </ChartCard>
          </div>

          <ResponsesTable rows={rows} />
        </>
      )}

      {panel && <ResponsesPanel title={panel.title} rows={panel.rows} onClose={() => setPanel(null)} />}
    </div>
  );
}

function TextTile({ icon: Icon, label, value, sub, delay, onClick }: { icon: typeof Users; label: string; value: string; sub: string; delay: number; onClick: () => void }) {
  return (
    <button onClick={onClick} className="glass-card relative overflow-hidden rounded-2xl p-4 sm:p-5 text-left animate-fade-in-up transition-all hover:-translate-y-0.5" style={{ animationDelay: `${delay}s` }}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-500 dark:text-white/55">{label}</p>
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-amber-400 to-pink-500 text-white shadow"><Icon className="h-4.5 w-4.5" /></span>
      </div>
      <p className="mt-1 line-clamp-2 font-display text-xl font-bold leading-tight text-ink-900 dark:text-white" title={value}>{value}</p>
      <p className="mt-1 text-xs text-ink-500 dark:text-white/55">{sub}</p>
      <span className="absolute inset-x-0 bottom-0 h-1 bg-gradient-to-r from-amber-400 to-pink-500" />
    </button>
  );
}

const yesNo = (v: string | null) => (v === 'yes' ? 'text-emerald-600 dark:text-emerald-300' : v === 'no' ? 'text-rose-600 dark:text-rose-300' : 'text-ink-600 dark:text-white/65');

function ResponsesTable({ rows }: { rows: FeedbackRow[] }) {
  const [q, setQ] = useState('');
  const [n, setN] = useState(25);
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    const r = [...rows].sort((a, b) => (b.submitted_at ?? b.business_date).localeCompare(a.submitted_at ?? a.business_date));
    return t ? r.filter((x) => `${x.customer_name ?? ''} ${x.customer_phone ?? ''} ${x.id}`.toLowerCase().includes(t)) : r;
  }, [rows, q]);
  const exportRows = useMemo(() => list.map((r) => ({
    ID: r.id, Store: r.store_name, Date: r.business_date, Customer: r.customer_name ?? '', Phone: r.customer_phone ?? '',
    Source: answerLabel('customer_source', r.customer_source), Gender: answerLabel('customer_gender', r.customer_gender), Age: answerLabel('customer_age', r.customer_age),
    'SmartGold explained': answerLabel('smartgold_explained', r.smartgold_explained), 'Collection shown': answerLabel('collection_shown', r.collection_shown),
    'Try-on shown': answerLabel('tryon_demo', r.tryon_demo), 'Looking for': answerLabel('looking_for', r.looking_for),
    'Collection browsed': answerLabel('collection_browsed', r.collection_browsed), Occasion: answerLabel('browsing_occasion', r.browsing_occasion),
    Purchased: r.made_purchase === 'yes' ? 'Yes' : r.made_purchase === 'no' ? 'No' : '', Liked: answerLabel('liked_reason', r.liked_reason),
    'Not bought because': answerLabel('not_purchase_reason', r.not_purchase_reason), 'Submitted at': (r.submitted_at ?? '').replace('T', ' '),
  })), [list]);
  const th = 'px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wider text-ink-500 dark:text-white/50 whitespace-nowrap';
  return (
    <ChartCard title="All responses" subtitle={`${formatNumber(list.length)} feedback forms · Export Excel has every response and answer`} icon={<Table2 className="h-5 w-5 text-brand-500" />}
      actions={
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or phone"
            className="w-52 rounded-lg border border-ink-200 dark:border-white/10 bg-white/70 dark:bg-white/5 py-1.5 pl-8 pr-2 text-xs text-ink-800 dark:text-white placeholder:text-ink-400 focus:outline-none focus:ring-2 focus:ring-brand-500/40" />
        </div>
      }>
      <ExportRows rows={exportRows} />
      <div className="-mx-1 overflow-x-auto scrollbar-thin">
        <table data-export-skip className="w-full min-w-[980px] text-sm">
          <thead>
            <tr className="border-b border-ink-200 dark:border-white/10">
              <th className={th}>Date</th><th className={th}>Customer</th><th className={th}>Source</th><th className={th}>Gender</th><th className={th}>Age</th>
              <th className={th}>Looking for</th><th className={th}>Collection</th><th className={th}>Occasion</th><th className={th}>Purchased</th><th className={th}>Why</th>
            </tr>
          </thead>
          <tbody>
            {list.slice(0, n).map((r) => (
              <tr key={r.id} className="border-b border-ink-100 dark:border-white/5 hover:bg-ink-50 dark:hover:bg-white/5">
                <td className="whitespace-nowrap px-3 py-2 text-ink-600 dark:text-white/65">{niceDay(r.business_date)}</td>
                <td className="px-3 py-2"><p className="font-medium text-ink-900 dark:text-white">{r.customer_name || '—'}</p>{r.customer_phone && <p className="text-[11px] tabular-nums text-ink-500 dark:text-white/45">{r.customer_phone}</p>}</td>
                <td className="px-3 py-2">{answerLabel('customer_source', r.customer_source)}</td>
                <td className="px-3 py-2">{answerLabel('customer_gender', r.customer_gender)}</td>
                <td className="px-3 py-2">{answerLabel('customer_age', r.customer_age)}</td>
                <td className="px-3 py-2">{answerLabel('looking_for', r.looking_for)}</td>
                <td className="px-3 py-2">{answerLabel('collection_browsed', r.collection_browsed)}</td>
                <td className="px-3 py-2">{answerLabel('browsing_occasion', r.browsing_occasion)}</td>
                <td className={`px-3 py-2 font-semibold ${yesNo(r.made_purchase)}`}>{r.made_purchase === 'yes' ? 'Yes' : r.made_purchase === 'no' ? 'No' : '—'}</td>
                <td className="px-3 py-2 text-xs text-ink-600 dark:text-white/65">{r.made_purchase === 'yes' ? answerLabel('liked_reason', r.liked_reason) : answerLabel('not_purchase_reason', r.not_purchase_reason)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {list.length > n && (
        <div className="mt-3 text-center">
          <button onClick={() => setN((v) => v + 50)} className="rounded-lg px-4 py-1.5 text-xs font-medium text-brand-600 dark:text-brand-300 hover:bg-brand-500/10">Show more ({formatNumber(list.length - n)} more)</button>
        </div>
      )}
    </ChartCard>
  );
}

/** Double-click: the customers behind a bar / slice / day. */
function ResponsesPanel({ title, rows, onClose }: { title: string; rows: FeedbackRow[]; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  const sorted = [...rows].sort((a, b) => (b.submitted_at ?? b.business_date).localeCompare(a.submitted_at ?? a.business_date));
  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-2 sm:p-6" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm animate-fade-in" onClick={onClose} />
      <div className="relative flex h-full max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-ink-200 dark:border-white/10 bg-white dark:bg-slate-900 shadow-2xl animate-fade-in">
        <div className="flex items-center justify-between gap-3 border-b border-ink-200 dark:border-white/10 px-5 py-4">
          <div>
            <h3 className="font-display text-lg font-bold text-ink-900 dark:text-white">{title}</h3>
            <p className="text-xs text-ink-500 dark:text-white/55">{sorted.length} customer{sorted.length === 1 ? '' : 's'} · Esc to close</p>
          </div>
          <button onClick={onClose} className="rounded-xl p-2 text-ink-500 hover:bg-ink-100 dark:text-white/60 dark:hover:bg-white/10" aria-label="Close"><X className="h-5 w-5" /></button>
        </div>
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto p-5 md:grid-cols-2 xl:grid-cols-3">
          {sorted.map((r, i) => (
            <div key={r.id} className="rounded-2xl border border-ink-200/70 dark:border-white/10 bg-ink-50/60 dark:bg-white/[0.03] p-3.5 text-xs animate-fade-in-up" style={{ animationDelay: `${Math.min(i, 15) * 0.02}s` }}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-ink-900 dark:text-white">{r.customer_name || 'Name not given'}</p>
                  <p className="text-ink-500 dark:text-white/50">{niceDay(r.business_date)}{r.customer_phone ? <> · <Phone className="inline h-3 w-3" /> {r.customer_phone}</> : null}</p>
                </div>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${r.made_purchase === 'yes' ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'}`}>
                  {r.made_purchase === 'yes' ? 'Bought' : "Didn't buy"}
                </span>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-ink-600 dark:text-white/65">
                <span>Source: <b className="text-ink-800 dark:text-white/85">{answerLabel('customer_source', r.customer_source)}</b></span>
                <span>Age: <b className="text-ink-800 dark:text-white/85">{answerLabel('customer_age', r.customer_age)}</b></span>
                <span>Looking for: <b className="text-ink-800 dark:text-white/85">{answerLabel('looking_for', r.looking_for)}</b></span>
                <span>Collection: <b className="text-ink-800 dark:text-white/85">{answerLabel('collection_browsed', r.collection_browsed)}</b></span>
                <span className="col-span-2">Occasion: <b className="text-ink-800 dark:text-white/85">{answerLabel('browsing_occasion', r.browsing_occasion)}</b></span>
                <span className="col-span-2">{r.made_purchase === 'yes' ? 'Liked' : 'Why not'}: <b className="text-ink-800 dark:text-white/85">{answerLabel(r.made_purchase === 'yes' ? 'liked_reason' : 'not_purchase_reason', r.made_purchase === 'yes' ? r.liked_reason : r.not_purchase_reason)}</b></span>
                <span className="col-span-2 text-[11px]">SmartGold: {answerLabel('smartgold_explained', r.smartgold_explained)} · Collection shown: {answerLabel('collection_shown', r.collection_shown)} · Try-on: {answerLabel('tryon_demo', r.tryon_demo)}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}

function Empty({ text }: { text: string }) {
  return <p className="py-10 text-center text-sm text-ink-500 dark:text-white/50">{text}</p>;
}
