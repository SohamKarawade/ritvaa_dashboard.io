import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle, Award, BadgeIndianRupee, CalendarDays, CheckCircle2, Clock, Info, ListChecks, Loader2, RefreshCw,
  Store, ThumbsDown, Timer, TrendingUp, UserCheck, Users, Building2, Package, Gauge as GaugeIcon,
} from 'lucide-react';
import type { Filters } from '@/lib/types';
import { KPICard } from '@/components/KPICard';
import { ChartCard } from '@/components/ChartCard';
import { BarChart } from '@/components/charts/BarChart';
import { HBarChart } from '@/components/charts/HBarChart';
import { formatCurrency, formatNumber } from '@/lib/format';
import { useExportTable, round } from '@/lib/excelExport';
import { periodLabel } from '@/pages/Overview';
import {
  analyseHo, analyseStore, loadHoTeam, loadStoreTeam, periodBounds, DONE,
  type HoData, type HoPerson, type StoreData, type StorePerson,
} from '@/lib/teams';

// ---------------------------------------------------------------------------
//  Teams: Store (sales persons, from StoreDesk) and Ritvaa HO (work tracker).
//  Everything follows the dashboard's date filter. Ratings out of 10 compare
//  each person with their own team's average in the same period.
// ---------------------------------------------------------------------------

type Side = 'store' | 'ho';
const SIDE_KEY = 'ritvaa-teams-side';
const pct = (v: number) => `${Math.round(v * 100)}%`;
const hrs = (v: number) => (v >= 10 ? `${Math.round(v)} h` : `${v.toFixed(1)} h`);
const day = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const diffText = (ratio: number) => {
  if (!Number.isFinite(ratio) || ratio <= 0) return '—';
  const d = Math.round((ratio - 1) * 100);
  return d === 0 ? 'same as team avg' : d > 0 ? `${d}% better than team avg` : `${-d}% below team avg`;
};
const ratingColor = (r: number) => (r >= 7 ? '#10b981' : r >= 5 ? '#f59e0b' : '#f43f5e');

export function Teams({ filters }: { filters: Filters }) {
  const [side, setSide] = useState<Side>(() => { try { return (localStorage.getItem(SIDE_KEY) as Side) || 'store'; } catch { return 'store'; } });
  useEffect(() => { try { localStorage.setItem(SIDE_KEY, side); } catch { /* not kept */ } }, [side]);
  return (
    <div className="px-3 py-4 sm:px-6 sm:py-6 space-y-4 sm:space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3 animate-fade-in-up">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-ink-900 dark:text-white flex items-center gap-2">
            <Users className="h-6 w-6 text-brand-500" /> Teams
          </h1>
          <p className="text-xs sm:text-sm text-ink-500 dark:text-white/55 mt-0.5">
            Efficiency and performance of every team · {periodLabel(filters)}
          </p>
        </div>
        <BigSwitch value={side} onChange={setSide} options={[['store', 'Store', Store], ['ho', 'Ritvaa HO', Building2]]} />
      </div>
      {side === 'store' ? <StoreTeam filters={filters} /> : <HoTeams filters={filters} />}
    </div>
  );
}

// ============================================================== STORE ======
function StoreTeam({ filters }: { filters: Filters }) {
  const [data, setData] = useState<StoreData | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [person, setPerson] = useState<string>('all');
  const load = (force = false) => {
    setBusy(true);
    loadStoreTeam(force).then((d) => { setData(d); setErr(d.ok ? '' : d.error || 'Could not read StoreDesk'); })
      .catch((e) => setErr(e instanceof Error ? e.message : String(e))).finally(() => setBusy(false));
  };
  useEffect(() => { load(); }, []);

  const { start, end } = periodBounds(filters);
  const rows = useMemo(() => (data?.rows ?? []).filter((r) => r.date >= start && r.date <= end), [data, start, end]);
  const a = useMemo(() => analyseStore(rows), [rows]);
  const sel = person === 'all' ? null : a.people.find((p) => p.code === person) ?? null;
  const shown = useMemo(() => (sel ? analyseStore(rows.filter((r) => (r.emp_code || r.emp_name) === sel.code)) : a), [sel, rows, a]);
  const key = JSON.stringify([filters, person, rows.length]);

  useExportTable(a.people.map((p, i) => ({
    Rank: i + 1, 'Sales person': p.name, Code: p.code, 'Customers attended': p.hosted, Converted: p.converted,
    'Conversion %': round(p.rate * 100), 'Amount converted (₹)': round(p.amount), 'Days worked': p.days,
    'Shared customers': p.shared, 'Rating /10': p.rating,
  })), { title: 'Store sales persons' });

  if (!data && !err) return <Loading text="Reading StoreDesk…" />;
  if (err && !data?.rows.length) return <Problem title="Couldn't read the store sales-person data" text={err} onRetry={() => load(true)} />;
  if (data && data.ready === false) {
    return <Problem title="No sales-person data in StoreDesk yet"
      text="The Store teams view reads StoreDesk's sales persons per customer (table feedback_salespersons, StoreDesk update 005). Once the store fills the sales person in the Customer Feedback form, it shows here." onRetry={() => load(true)} />;
  }
  const best = a.people[0], worst = a.people.length > 1 ? a.people[a.people.length - 1] : null;

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <PillRow value={person} onChange={setPerson} options={[['all', 'Whole store team'], ...a.people.map((p) => [p.code, p.name] as [string, string])]} />
        <button onClick={() => load(true)} className="ml-auto inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs text-ink-600 dark:text-white/65 hover:bg-ink-100 dark:hover:bg-white/10">
          <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {!rows.length ? <Empty text={data?.rows.length ? 'No customers attended in this period.' : 'No sales persons recorded in StoreDesk yet.'} /> : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
            <KPICard icon={Users} label="Customers attended" value={shown.totals.customers} format="number" gradientFrom="#6366f1" gradientTo="#8b5cf6" animateKey={key}
              sublabel={sel ? `team avg ${formatNumber(a.avg.hosted)} per person` : `${a.totals.people} sales persons`} />
            <KPICard icon={UserCheck} label="Converted" value={shown.totals.converted} format="number" gradientFrom="#10b981" gradientTo="#06b6d4" delay={0.05} animateKey={key}
              sublabel={sel ? `team avg ${formatNumber(a.avg.converted)} per person` : 'customers who bought'} />
            <KPICard icon={TrendingUp} label="Conversion rate" value={shown.totals.rate * 100} format="percent" gradientFrom="#f59e0b" gradientTo="#f97316" delay={0.1} animateKey={key}
              sublabel={sel ? diffText(a.avg.rate ? sel.rate / a.avg.rate : 1) : `avg per person ${pct(a.avg.rate)}`} />
            <KPICard icon={BadgeIndianRupee} label="Amount converted" value={shown.totals.amount} format="currency" compact gradientFrom="#ec4899" gradientTo="#8b5cf6" delay={0.15} animateKey={key}
              sublabel={sel ? `team avg ${formatCurrency(a.avg.amount, true)}` : 'each sale split between its sales persons'} />
            <KPICard icon={CalendarDays} label="Days with customers" value={shown.totals.days} format="number" gradientFrom="#0ea5e9" gradientTo="#6366f1" delay={0.2} animateKey={key}
              sublabel={sel ? `rating ${sel.rating}/10` : `best day ${bestDay(a.daily)}`} />
          </div>

          {!sel && best && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
              <StarCard kind="top" name={best.name} rating={best.rating} line={`${best.converted} of ${best.hosted} converted (${pct(best.rate)}) · ${formatCurrency(best.amount, true)}`} onClick={() => setPerson(best.code)} />
              {worst && <StarCard kind="low" name={worst.name} rating={worst.rating} line={`${worst.converted} of ${worst.hosted} converted (${pct(worst.rate)}) · ${formatCurrency(worst.amount, true)}`} onClick={() => setPerson(worst.code)} />}
            </div>
          )}

          <ChartCard title="Conversion speedometers" subtitle="Each sales person's conversion rate · the white mark is the team average" icon={<GaugeIcon className="h-4 w-4" />}>
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
              {(sel ? [sel] : a.people).map((p, i) => (
                <SpeedGauge key={p.code} title={p.name} value={p.rate} avg={a.avg.rate} delay={i * 0.06} animateKey={key}
                  sub={`${p.converted}/${p.hosted} converted · ${formatCurrency(p.amount, true)}`} rating={p.rating} onClick={() => setPerson(p.code)} />
              ))}
            </div>
          </ChartCard>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 sm:gap-6">
            <ChartCard title="Amount converted by sales person" subtitle="Their share of each sale (split equally when two or more attended)">
              <BarChart data={a.people.map((p) => ({ label: p.name.split(' ')[0], value: Math.round(p.amount) }))} animateKey={key} share
                onSelect={(i) => setPerson(a.people[i].code)} activeLabel={sel?.name.split(' ')[0]} />
            </ChartCard>
            <ChartCard title="Attended vs converted" subtitle="Customers each sales person attended, and how many bought">
              <PairBars rows={a.people.map((p) => ({ label: p.name, a: p.hosted, b: p.converted, active: sel?.code === p.code }))} aLabel="Attended" bLabel="Converted" animateKey={key}
                onClick={(i) => setPerson(a.people[i].code)} />
            </ChartCard>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 sm:gap-6">
            <ChartCard title={`Customers by day${sel ? ` · ${sel.name}` : ''}`} subtitle="Attended and converted on each day">
              <DayBars days={shown.daily.map((d) => ({ label: day(d.date), a: d.hosted, b: d.converted }))} aLabel="Attended" bLabel="Converted" animateKey={key} />
            </ChartCard>
            <ChartCard title={`Converted amount by weekday${sel ? ` · ${sel.name}` : ''}`} subtitle="Which days the sales come in">
              <BarChart data={shown.weekdays.map((w) => ({ label: w.day, value: Math.round(w.amount) }))} animateKey={key} gradientFrom="#10b981" gradientTo="#06b6d4" />
            </ChartCard>
          </div>

          <ChartCard title="Store team ranking" subtitle="Rating /10 = 50% conversion rate + 30% amount converted + 20% customers attended, each against the team average">
            <RankTable
              head={['#', 'Sales person', 'Attended', 'Converted', 'Conv. %', 'Amount', 'Days', 'vs team avg', 'Rating']}
              rows={a.people.map((p: StorePerson, i) => ({
                key: p.code, active: sel?.code === p.code, onClick: () => setPerson(p.code), rating: p.rating,
                cells: [String(i + 1), p.name, formatNumber(p.hosted), formatNumber(p.converted), pct(p.rate), formatCurrency(p.amount, true), String(p.days),
                  diffText(a.avg.rate ? p.rate / a.avg.rate : 1)],
              }))} />
          </ChartCard>
        </>
      )}
    </div>
  );
}
const bestDay = (d: { date: string; amount: number }[]) => { const b = [...d].sort((x, y) => y.amount - x.amount)[0]; return b ? day(b.date) : '—'; };

// ========================================================== RITVAA HO ======
function HoTeams({ filters }: { filters: Filters }) {
  const [data, setData] = useState<HoData | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [team, setTeam] = useState('all');
  const [member, setMember] = useState('all');
  const load = (force = false) => {
    setBusy(true);
    loadHoTeam(force).then((d) => { setData(d); setErr(''); }).catch((e) => setErr(e instanceof Error ? e.message : String(e))).finally(() => setBusy(false));
  };
  useEffect(() => { load(); }, []);
  useEffect(() => { setMember('all'); }, [team]);

  const { start, end } = periodBounds(filters);
  const rows = useMemo(() => (data?.rows ?? []).filter((r) => r.day >= start && r.day <= end), [data, start, end]);
  const { people, teams } = useMemo(() => analyseHo(rows), [rows]);
  const teamNames = useMemo(() => [...new Set((data?.rows ?? []).map((r) => r.team))].sort(), [data]);
  const inTeam = team === 'all' ? people : people.filter((p) => p.team === team);
  const sel: HoPerson | null = member === 'all' ? null : inTeam.find((p) => p.name === member) ?? null;
  const scopeRows = rows.filter((r) => (team === 'all' || r.team === team) && (!sel || r.employee === sel.name));
  const key = JSON.stringify([filters, team, member, rows.length]);

  const totals = {
    entries: scopeRows.length, done: scopeRows.filter((r) => DONE(r.status)).length,
    hours: scopeRows.reduce((t, r) => t + (r.hours ?? 0), 0), qty: scopeRows.reduce((t, r) => t + (r.qty ?? 0), 0),
    people: new Set(scopeRows.map((r) => r.employee)).size, days: new Set(scopeRows.map((r) => r.day)).size,
  };
  const teamStat = team === 'all' ? null : teams.find((t) => t.team === team) ?? null;
  const avgOf = (list: HoPerson[], f: (p: HoPerson) => number) => (list.length ? list.reduce((t, p) => t + f(p), 0) / list.length : 0);
  const peers = sel ? people.filter((p) => p.team === sel.team) : inTeam;

  const byTask = useMemo(() => {
    const m = new Map<string, { n: number; h: number }>();
    for (const r of scopeRows) { const e = m.get(r.task || 'Other') ?? { n: 0, h: 0 }; e.n++; e.h += r.hours ?? 0; m.set(r.task || 'Other', e); }
    return [...m].map(([label, v]) => ({ label, n: v.n, h: v.h })).sort((x, y) => y.n - x.n);
  }, [scopeRows]);
  const daily = useMemo(() => {
    const m = new Map<string, { n: number; done: number; h: number }>();
    for (const r of scopeRows) { const e = m.get(r.day) ?? { n: 0, done: 0, h: 0 }; e.n++; if (DONE(r.status)) e.done++; e.h += r.hours ?? 0; m.set(r.day, e); }
    return [...m].sort(([x], [y]) => x.localeCompare(y)).map(([d, v]) => ({ d, ...v }));
  }, [scopeRows]);

  useExportTable(inTeam.map((p, i) => ({
    Rank: i + 1, Employee: p.name, Team: p.team, Tasks: p.entries, Completed: p.done, 'Completion %': round(p.completion * 100),
    Hours: round(p.hours), 'Qty done': round(p.qty), 'Days worked': p.days, 'Tasks / day': round(p.perDay), 'Avg hrs / task': round(p.hrsPerTask),
    'Speed vs team (x)': round(p.speed), 'Rating /10': p.rating,
  })), { title: 'Ritvaa HO employees' });

  if (!data && !err) return <Loading text="Reading the work tracker…" />;
  if (err && !data) return <Problem title="Couldn't read the work tracker" text={err} onRetry={() => load(true)} />;
  if (data && !data.rows.length) {
    return <Problem title="No work tracker loaded yet"
      text="Put Ritvaa_Work_Tracker.xlsx in the Work Tracker folder (the project\Work Tracker). The dashboard loads it within a few seconds, and again every time the file is saved." onRetry={() => load(true)} />;
  }
  const best = inTeam[0], worst = inTeam.length > 1 ? inTeam[inTeam.length - 1] : null;

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <PillRow value={team} onChange={setTeam} options={[['all', 'All teams'], ...teamNames.map((t) => [t, t] as [string, string])]} />
          <button onClick={() => load(true)} className="ml-auto inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs text-ink-600 dark:text-white/65 hover:bg-ink-100 dark:hover:bg-white/10">
            <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
        {team !== 'all' && (
          <PillRow small value={member} onChange={setMember}
            options={[['all', `Full ${team}`], ...inTeam.slice().sort((x, y) => x.name.localeCompare(y.name)).map((p) => [p.name, p.name] as [string, string])]} />
        )}
        {data?.meta && <p className="text-[11px] text-ink-400 dark:text-white/40">Work tracker: {data.meta.file_name} · {formatNumber(data.meta.rows)} entries · {day(data.meta.first_day)} – {day(data.meta.last_day)}</p>}
      </div>

      {!scopeRows.length ? <Empty text="No tracker entries in this period." /> : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-3 sm:gap-4">
            <KPICard icon={ListChecks} label="Tasks" value={totals.entries} format="number" gradientFrom="#6366f1" gradientTo="#8b5cf6" animateKey={key}
              sublabel={sel ? `team avg ${formatNumber(avgOf(peers, (p) => p.entries))}` : `${totals.people} people · ${totals.days} days`} />
            <KPICard icon={CheckCircle2} label="Completed" value={totals.done} format="number" gradientFrom="#10b981" gradientTo="#06b6d4" delay={0.05} animateKey={key}
              sublabel={`${pct(totals.entries ? totals.done / totals.entries : 0)} of tasks${sel ? ` · team ${pct(avgOf(peers, (p) => p.completion))}` : ''}`} />
            <KPICard icon={Clock} label="Time taken" value={totals.hours} format="number" suffix=" h" gradientFrom="#f59e0b" gradientTo="#f97316" delay={0.1} animateKey={key}
              sublabel={`${hrs(totals.entries ? totals.hours / totals.entries : 0)} per task${sel ? ` · team ${hrs(avgOf(peers, (p) => p.hrsPerTask))}` : ''}`} />
            <KPICard icon={Package} label="Qty done" value={totals.qty} format="number" gradientFrom="#ec4899" gradientTo="#8b5cf6" delay={0.15} animateKey={key}
              sublabel="where the tracker has a quantity" />
            <KPICard icon={Timer} label={sel ? 'Speed vs team' : 'Tasks per day'} value={sel ? sel.speed * 100 : (teamStat?.perDay ?? avgOf(inTeam, (p) => p.perDay))} format={sel ? 'percent' : 'number'} decimals={1}
              gradientFrom="#0ea5e9" gradientTo="#6366f1" delay={0.2} animateKey={key}
              sublabel={sel ? diffText(sel.speed) : 'per person per working day'} />
            <KPICard icon={Award} label="Efficiency rating" value={sel ? sel.rating : avgOf(inTeam, (p) => p.rating)} format="number" decimals={1} suffix=" /10"
              gradientFrom="#a855f7" gradientTo="#ec4899" delay={0.25} animateKey={key}
              sublabel={sel ? `team avg ${avgOf(peers, (p) => p.rating).toFixed(1)}` : 'average of the people shown'} />
          </div>

          {!sel && best && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
              <StarCard kind="top" name={`${best.name}${team === 'all' ? ` · ${best.team}` : ''}`} rating={best.rating}
                line={`${best.entries} tasks · ${pct(best.completion)} completed · ${diffText(best.speed)}`} onClick={() => { setTeam(best.team); setTimeout(() => setMember(best.name), 0); }} />
              {worst && <StarCard kind="low" name={`${worst.name}${team === 'all' ? ` · ${worst.team}` : ''}`} rating={worst.rating}
                line={`${worst.entries} tasks · ${pct(worst.completion)} completed · ${diffText(worst.speed)}`} onClick={() => { setTeam(worst.team); setTimeout(() => setMember(worst.name), 0); }} />}
            </div>
          )}

          {team === 'all' && !sel && (
            <ChartCard title="Teams side by side" subtitle="Click a team to open it">
              <RankTable head={['#', 'Team', 'People', 'Tasks', 'Completed', 'Time', 'Hrs / task', 'Tasks / day', 'Avg rating']}
                rows={teams.map((t, i) => ({
                  key: t.team, onClick: () => setTeam(t.team), rating: t.rating,
                  cells: [String(i + 1), t.team, String(t.members), formatNumber(t.entries), pct(t.completion), hrs(t.hours), hrs(t.hrsPerTask), t.perDay.toFixed(1)],
                }))} />
            </ChartCard>
          )}

          <ChartCard title="Completion speedometers" subtitle="Share of each person's tasks marked Completed · the white mark is their team's average" icon={<GaugeIcon className="h-4 w-4" />}>
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-3">
              {(sel ? [sel] : inTeam).map((p, i) => (
                <SpeedGauge key={`${p.team}-${p.name}`} title={p.name} value={p.completion} delay={i * 0.05} animateKey={key} rating={p.rating}
                  avg={avgOf(people.filter((x) => x.team === p.team), (x) => x.completion)}
                  sub={`${p.done}/${p.entries} tasks · ${hrs(p.hours)}`} onClick={() => { setTeam(p.team); setTimeout(() => setMember(p.name), 0); }} />
              ))}
            </div>
          </ChartCard>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 sm:gap-6">
            <ChartCard title="Tasks by kind of work" subtitle={sel ? `${sel.name}'s tasks` : 'All tasks in this view'}>
              <HBarChart data={byTask.slice(0, 12).map((t) => ({ label: t.label, value: t.n }))} valueFormat="number" animateKey={key} share />
            </ChartCard>
            <ChartCard title="Time spent by kind of work" subtitle="Hours logged in the tracker">
              <HBarChart data={byTask.slice(0, 12).map((t) => ({ label: t.label, value: Math.round(t.h * 10) / 10 }))} animateKey={key}
                valueFormatter={(v) => hrs(v)} gradientFrom="#f59e0b" gradientTo="#f43f5e" />
            </ChartCard>
          </div>

          <ChartCard title={`Tasks by day${sel ? ` · ${sel.name}` : team !== 'all' ? ` · ${team}` : ''}`} subtitle="Tasks logged and completed on each day">
            <DayBars days={daily.map((d) => ({ label: day(d.d), a: d.n, b: d.done }))} aLabel="Tasks" bLabel="Completed" animateKey={key} />
          </ChartCard>

          {sel ? (
            <ChartCard title={`${sel.name} vs ${sel.team} average, task by task`} subtitle="Average hours per entry on each kind of task — lower is faster">
              <RankTable head={['Kind of task', 'Entries', 'Qty', 'Hours', `${sel.name.split(' ')[0]} avg`, 'Team avg', 'Speed']}
                rows={sel.tasks.map((t) => ({
                  key: t.task,
                  cells: [t.task, String(t.entries), t.qty ? formatNumber(t.qty) : '—', hrs(t.hours), t.avg ? hrs(t.avg) : '—', t.teamAvg ? hrs(t.teamAvg) : '—',
                    t.avg && t.teamAvg ? diffText(t.teamAvg / t.avg) : '—'],
                }))} />
              <RecentTasks rows={scopeRows.slice(-40).reverse()} />
            </ChartCard>
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 sm:gap-6">
              <ChartCard title="Tasks per working day" subtitle="Per person — the team average is shown in each name">
                <HBarChart data={inTeam.map((p) => ({ label: `${p.name} (team ${avgOf(people.filter((x) => x.team === p.team), (x) => x.perDay).toFixed(1)})`, value: Math.round(p.perDay * 10) / 10 }))}
                  valueFormatter={(v) => v.toFixed(1)} animateKey={key} gradientFrom="#10b981" gradientTo="#06b6d4"
                  onSelect={(i) => { setTeam(inTeam[i].team); setTimeout(() => setMember(inTeam[i].name), 0); }} />
              </ChartCard>
              <ChartCard title="Speed against the team" subtitle="Same kinds of task, their hours vs the team's · 100 = team average, higher = faster">
                <HBarChart data={inTeam.map((p) => ({ label: p.name, value: Math.round(p.speed * 100) }))} valueFormatter={(v) => `${v}`} animateKey={key}
                  gradientFrom="#8b5cf6" gradientTo="#ec4899" onSelect={(i) => { setTeam(inTeam[i].team); setTimeout(() => setMember(inTeam[i].name), 0); }} />
              </ChartCard>
            </div>
          )}

          <ChartCard title="Efficiency ratings" subtitle="Rating /10 = 40% speed on the same kinds of task + 30% tasks completed + 30% tasks per day, each against the person's own team">
            <RankTable
              head={['#', 'Employee', 'Team', 'Tasks', 'Completed', 'Time', 'Hrs / task', 'Tasks / day', 'vs team avg', 'Rating']}
              rows={inTeam.map((p, i) => ({
                key: `${p.team}-${p.name}`, active: sel?.name === p.name, rating: p.rating,
                onClick: () => { setTeam(p.team); setTimeout(() => setMember(p.name), 0); },
                cells: [String(i + 1), p.name, p.team.replace(/ Team$/, ''), formatNumber(p.entries), pct(p.completion), hrs(p.hours), hrs(p.hrsPerTask), p.perDay.toFixed(1), diffText(p.speed)],
              }))} />
            <p className="mt-3 flex items-start gap-1.5 text-[11px] text-ink-500 dark:text-white/45">
              <Info className="mt-px h-3.5 w-3.5 shrink-0" />
              Speed compares a person's hours per entry with their team's average for the same kind of task (so image editing is only compared with image editing).
              Entries with no usable timing are left out of speed. "Completed" = status Completed (or Transferred) in the tracker — entries left as "Not Updated" or
              "Work In Process" count as not completed, so keeping the status up to date matters. Exactly average on everything scores about 5; twice as fast and productive scores up to 10.
            </p>
          </ChartCard>
        </>
      )}
    </div>
  );
}

function RecentTasks({ rows }: { rows: HoData['rows'] }) {
  return (
    <div className="mt-4">
      <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink-500 dark:text-white/50">Latest entries</p>
      <div className="max-h-80 overflow-auto rounded-xl border border-ink-200/60 dark:border-white/10">
        <table className="w-full min-w-[640px] text-xs">
          <thead className="sticky top-0 bg-ink-50 text-left text-ink-500 dark:bg-[#141a2e] dark:text-white/50">
            <tr><th className="px-3 py-2">Date</th><th className="px-3">Task</th><th className="px-3">Description</th><th className="px-3 text-right">Qty</th><th className="px-3 text-right">Time</th><th className="px-3">Status</th></tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-t border-ink-100 dark:border-white/5 text-ink-700 dark:text-white/75">
                <td className="whitespace-nowrap px-3 py-1.5">{day(r.day)}</td><td className="px-3">{r.task}</td>
                <td className="max-w-[280px] truncate px-3" title={r.description ?? ''}>{r.description}</td>
                <td className="px-3 text-right tabular-nums">{r.qty ?? ''}</td><td className="px-3 text-right tabular-nums">{r.hours != null ? hrs(r.hours) : '—'}</td>
                <td className="px-3"><span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${DONE(r.status) ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'}`}>{r.status}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ============================================================ PIECES =======
function BigSwitch<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, string, typeof Store][] }) {
  return (
    <div className="relative inline-flex rounded-2xl bg-ink-100 p-1 dark:bg-white/5">
      {options.map(([k, label, Icon]) => (
        <button key={k} onClick={() => onChange(k)}
          className={`relative z-10 flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-all duration-300 ${value === k
            ? 'bg-gradient-to-r from-brand-500 to-accent-500 text-white shadow-lg'
            : 'text-ink-600 hover:text-ink-900 dark:text-white/60 dark:hover:text-white'}`}>
          <Icon className="h-4 w-4" /> {label}
        </button>
      ))}
    </div>
  );
}

function PillRow({ value, onChange, options, small = false }: { value: string; onChange: (v: string) => void; options: [string, string][]; small?: boolean }) {
  return (
    <div className="flex max-w-full gap-1.5 overflow-x-auto pb-1">
      {options.map(([k, label]) => (
        <button key={k} onClick={() => onChange(k)}
          className={`shrink-0 rounded-full border ${small ? 'px-3 py-1 text-[11px]' : 'px-3.5 py-1.5 text-xs'} font-semibold transition-all ${value === k
            ? 'border-transparent bg-gradient-to-r from-brand-500 to-accent-500 text-white shadow'
            : 'border-ink-200 text-ink-600 hover:border-brand-400/60 hover:text-ink-900 dark:border-white/10 dark:text-white/60 dark:hover:text-white'}`}>
          {label}
        </button>
      ))}
    </div>
  );
}

function StarCard({ kind, name, rating, line, onClick }: { kind: 'top' | 'low'; name: string; rating: number; line: string; onClick: () => void }) {
  const top = kind === 'top';
  return (
    <button onClick={onClick} className={`glass-card flex items-center gap-4 rounded-2xl p-4 text-left transition-all hover:-translate-y-0.5 animate-fade-in-up ${top ? 'ring-1 ring-emerald-400/40' : 'ring-1 ring-rose-400/40'}`}>
      <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${top ? 'bg-gradient-to-br from-emerald-400 to-teal-500' : 'bg-gradient-to-br from-rose-400 to-orange-500'} text-white shadow-lg`}>
        {top ? <Award className="h-6 w-6" /> : <ThumbsDown className="h-6 w-6" />}
      </div>
      <div className="min-w-0 flex-1">
        <p className={`text-[11px] font-bold uppercase tracking-wider ${top ? 'text-emerald-600 dark:text-emerald-300' : 'text-rose-600 dark:text-rose-300'}`}>{top ? 'Top performer' : 'Needs attention'}</p>
        <p className="truncate text-base font-bold text-ink-900 dark:text-white">{name}</p>
        <p className="truncate text-xs text-ink-500 dark:text-white/55">{line}</p>
      </div>
      <div className="text-right">
        <p className="text-2xl font-extrabold tabular-nums" style={{ color: ratingColor(rating) }}>{rating.toFixed(1)}</p>
        <p className="text-[10px] text-ink-400 dark:text-white/40">out of 10</p>
      </div>
    </button>
  );
}

/** Half-circle speedometer: value 0..1, with the team average marked. */
function SpeedGauge({ title, value, avg, sub, rating, delay = 0, animateKey, onClick }: {
  title: string; value: number; avg: number; sub: string; rating?: number; delay?: number; animateKey: string; onClick?: () => void;
}) {
  const [t, setT] = useState(0);
  const raf = useRef(0);
  useEffect(() => {
    setT(0);
    const t0 = performance.now() + delay * 1000;
    const step = (now: number) => { const k = Math.min(1, Math.max(0, (now - t0) / 1100)); setT(1 - (1 - k) ** 3); if (k < 1) raf.current = requestAnimationFrame(step); };
    raf.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf.current);
  }, [animateKey, value, delay]);
  const v = Math.max(0, Math.min(1, value)) * t;
  const R = 70, cx = 90, cy = 86;
  const pt = (f: number, r = R) => [cx - r * Math.cos(Math.PI * f), cy - r * Math.sin(Math.PI * f)];
  const arc = (f: number) => { const [x, y] = pt(f); return `M ${cx - R} ${cy} A ${R} ${R} 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)}`; };
  const [nx, ny] = pt(v, R - 14);
  const [a1x, a1y] = pt(Math.min(1, avg), R + 8), [a2x, a2y] = pt(Math.min(1, avg), R - 8);
  const better = value >= avg;
  const id = title.replace(/[^a-z0-9]/gi, '') + Math.round(delay * 100);
  return (
    <div role="button" tabIndex={0} onClick={onClick}
      className="rounded-2xl border border-ink-200/60 bg-gradient-to-b from-white/80 to-white/40 p-3 transition-all hover:-translate-y-0.5 hover:shadow-glow dark:border-white/10 dark:from-white/[0.05] dark:to-white/[0.015] cursor-pointer animate-fade-in-up">
      <div className="flex items-start justify-between gap-2">
        <p className="truncate text-xs font-bold text-ink-800 dark:text-white/90">{title}</p>
        {rating !== undefined && <span className="rounded-full px-1.5 py-0.5 text-[10px] font-bold text-white" style={{ background: ratingColor(rating) }}>{rating.toFixed(1)}</span>}
      </div>
      <svg viewBox="0 0 180 96" className="mx-auto mt-1 w-full max-w-[200px]">
        <defs>
          <linearGradient id={`sg${id}`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#f43f5e" /><stop offset="50%" stopColor="#f59e0b" /><stop offset="100%" stopColor="#10b981" />
          </linearGradient>
        </defs>
        <path d={arc(1)} fill="none" stroke="currentColor" strokeWidth="12" strokeLinecap="round" className="text-ink-100 dark:text-white/10" />
        {v > 0.001 && <path d={arc(v)} fill="none" stroke={`url(#sg${id})`} strokeWidth="12" strokeLinecap="round" />}
        <line x1={a1x} y1={a1y} x2={a2x} y2={a2y} stroke="currentColor" strokeWidth="3" className="text-ink-700 dark:text-white" />
        <line x1={cx} y1={cy} x2={nx} y2={ny} stroke="currentColor" strokeWidth="3" strokeLinecap="round" className="text-ink-800 dark:text-white/90" />
        <circle cx={cx} cy={cy} r="5" className="fill-ink-800 dark:fill-white" />
      </svg>
      <p className="-mt-1 text-center text-xl font-extrabold tabular-nums text-ink-900 dark:text-white">{Math.round(value * 100 * t)}%</p>
      <p className={`text-center text-[11px] font-semibold ${better ? 'text-emerald-600 dark:text-emerald-300' : 'text-rose-600 dark:text-rose-300'}`}>
        {better ? '▲' : '▼'} team avg {Math.round(avg * 100)}%
      </p>
      <p className="mt-0.5 truncate text-center text-[11px] text-ink-500 dark:text-white/50">{sub}</p>
    </div>
  );
}

/** Two bars per row (e.g. attended / converted). */
function PairBars({ rows, aLabel, bLabel, animateKey, onClick }: { rows: { label: string; a: number; b: number; active?: boolean }[]; aLabel: string; bLabel: string; animateKey: string; onClick?: (i: number) => void }) {
  const max = Math.max(1, ...rows.map((r) => r.a), ...rows.map((r) => r.b));
  const [on, setOn] = useState(false);
  useEffect(() => { setOn(false); const id = requestAnimationFrame(() => setOn(true)); return () => cancelAnimationFrame(id); }, [animateKey]);
  return (
    <div className="space-y-3">
      <Legend a={aLabel} b={bLabel} />
      {rows.map((r, i) => (
        <button key={r.label} onClick={() => onClick?.(i)} className={`block w-full text-left ${r.active ? '' : rows.some((x) => x.active) ? 'opacity-50' : ''}`}>
          <p className="mb-1 truncate text-xs font-semibold text-ink-700 dark:text-white/80">{r.label} <span className="font-normal text-ink-400 dark:text-white/40">· {r.a ? Math.round((r.b / r.a) * 100) : 0}% converted</span></p>
          {[['a', r.a, 'from-indigo-500 to-violet-500'], ['b', r.b, 'from-emerald-400 to-cyan-500']].map(([k, v, g]) => (
            <div key={k as string} className="mb-1 flex items-center gap-2">
              <div className="h-3 flex-1 overflow-hidden rounded-full bg-ink-100 dark:bg-white/5">
                <div className={`h-full rounded-full bg-gradient-to-r ${g} transition-all duration-1000 ease-out`} style={{ width: on ? `${((v as number) / max) * 100}%` : '0%' }} />
              </div>
              <span className="w-10 text-right text-xs font-semibold tabular-nums text-ink-700 dark:text-white/80">{formatNumber(v as number)}</span>
            </div>
          ))}
        </button>
      ))}
    </div>
  );
}

/** Columns per day with two values (all / done). */
function DayBars({ days, aLabel, bLabel, animateKey }: { days: { label: string; a: number; b: number }[]; aLabel: string; bLabel: string; animateKey: string }) {
  const max = Math.max(1, ...days.map((d) => d.a));
  const [on, setOn] = useState(false);
  useEffect(() => { setOn(false); const id = requestAnimationFrame(() => setOn(true)); return () => cancelAnimationFrame(id); }, [animateKey]);
  useExportTable(days.map((d) => ({ Day: d.label, [aLabel]: d.a, [bLabel]: d.b })), { chart: true });
  if (!days.length) return <Empty text="Nothing in this period." />;
  const step = Math.max(1, Math.ceil(days.length / 14));
  return (
    <div>
      <Legend a={aLabel} b={bLabel} />
      <div className="mt-3 flex h-52 items-end gap-[3px] overflow-x-auto">
        {days.map((d, i) => (
          <div key={i} className="group relative flex h-full min-w-[10px] flex-1 flex-col justify-end" title={`${d.label}: ${d.a} ${aLabel.toLowerCase()}, ${d.b} ${bLabel.toLowerCase()}`}>
            <div className="relative w-full rounded-t-md bg-gradient-to-t from-indigo-500/70 to-violet-400/70 transition-all duration-1000 ease-out" style={{ height: on ? `${(d.a / max) * 100}%` : '0%' }}>
              <div className="absolute bottom-0 left-0 right-0 rounded-t-md bg-gradient-to-t from-emerald-500 to-cyan-400 transition-all duration-1000" style={{ height: d.a ? `${(d.b / d.a) * 100}%` : '0%' }} />
            </div>
            <span className="mt-1 h-3 text-center text-[9px] text-ink-400 dark:text-white/40">{i % step === 0 ? d.label : ''}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Legend({ a, b }: { a: string; b: string }) {
  return (
    <div className="flex items-center justify-center gap-4 text-[11px] text-ink-500 dark:text-white/55">
      <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-gradient-to-r from-indigo-500 to-violet-500" />{a}</span>
      <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-gradient-to-r from-emerald-400 to-cyan-500" />{b}</span>
    </div>
  );
}

function RankTable({ head, rows }: { head: string[]; rows: { key: string; cells: string[]; rating?: number; active?: boolean; onClick?: () => void }[] }) {
  const hasRating = head[head.length - 1] === 'Rating' || head[head.length - 1] === 'Avg rating';
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-sm">
        <thead className="text-left text-[11px] uppercase tracking-wider text-ink-500 dark:text-white/45">
          <tr>{head.map((h, i) => <th key={h} className={`px-3 py-2 font-semibold ${i > 1 ? 'text-right' : ''}`}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} onClick={r.onClick}
              className={`border-t border-ink-100 transition-colors dark:border-white/5 ${r.onClick ? 'cursor-pointer hover:bg-brand-500/5' : ''} ${r.active ? 'bg-brand-500/10' : ''}`}>
              {r.cells.map((c, i) => <td key={i} className={`px-3 py-2 ${i === 1 ? 'font-semibold text-ink-900 dark:text-white' : 'text-ink-700 dark:text-white/75'} ${i > 1 ? 'text-right tabular-nums' : ''}`}>{c}</td>)}
              {hasRating && r.rating !== undefined && (
                <td className="px-3 py-2">
                  <div className="ml-auto flex w-36 items-center gap-2">
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-ink-100 dark:bg-white/10">
                      <div className="h-full rounded-full" style={{ width: `${r.rating * 10}%`, background: ratingColor(r.rating) }} />
                    </div>
                    <span className="w-9 text-right text-sm font-bold tabular-nums" style={{ color: ratingColor(r.rating) }}>{r.rating.toFixed(1)}</span>
                  </div>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const Loading = ({ text }: { text: string }) => (
  <div className="flex flex-col items-center justify-center gap-3 py-24"><Loader2 className="h-9 w-9 animate-spin text-brand-500" /><p className="text-sm text-ink-500 dark:text-white/60">{text}</p></div>
);
const Empty = ({ text }: { text: string }) => <p className="py-12 text-center text-sm text-ink-500 dark:text-white/50">{text}</p>;
function Problem({ title, text, onRetry }: { title: string; text: string; onRetry: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-20 text-center">
      <AlertCircle className="h-10 w-10 text-amber-500" />
      <p className="font-semibold text-ink-900 dark:text-white">{title}</p>
      <p className="max-w-lg text-sm text-ink-500 dark:text-white/60">{text}</p>
      <button onClick={onRetry} className="mt-2 rounded-lg bg-brand-500/20 px-4 py-2 text-sm font-medium text-brand-600 dark:text-brand-200">Retry</button>
    </div>
  );
}
