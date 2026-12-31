// ---------------------------------------------------------------------------
//  Teams page data.
//   Store     StoreDesk: which sales persons attended each customer, whether the
//             customer bought, and each person's equal share of the sale
//             (/api/teams/store, table feedback_salespersons).
//   Ritvaa HO the work tracker Excel (Work Tracker folder): one row per task entry
//             with team, employee, kind of task, qty, hours and status
//             (/api/teams/ho, table work_tasks).
//  Efficiency ratings (out of 10) compare each person with their own team's
//  average in the same period - see rateHo / rateStore below.
// ---------------------------------------------------------------------------
import type { Filters } from './types';
import { periodRange } from './analytics';

export interface StoreRow {
  feedback_id: string; date: string; store_name: string | null; emp_code: string | null; emp_name: string | null;
  bought: boolean; people: number; share: number; submitted_at: string | null;
}
export interface StoreData { ok: boolean; ready?: boolean; rows: StoreRow[]; employees: { emp_code: string; name: string; active: boolean }[]; error?: string }
export interface HoRow {
  day: string; team: string; employee: string; task: string | null; description: string | null;
  qty: number | null; hours: number | null; status: string | null; remarks: string | null; corrected: boolean;
}
export interface HoData {
  ok: boolean; rows: HoRow[];
  meta: { file_name: string; layout: string; rows: number; employees: number; first_day: string; last_day: string; loaded_at: string } | null;
}

let storeCache: Promise<StoreData> | null = null;
let hoCache: Promise<HoData> | null = null;
const get = <T,>(url: string) => fetch(url, { credentials: 'same-origin', cache: 'no-store' }).then(async (r) => {
  if (!r.ok) throw new Error((await r.json().catch(() => null))?.detail || `Server error ${r.status}`);
  return r.json() as Promise<T>;
});
export function loadStoreTeam(force = false): Promise<StoreData> {
  if (!storeCache || force) storeCache = get<StoreData>('/api/teams/store').catch((e) => { storeCache = null; throw e; });
  return storeCache;
}
export function loadHoTeam(force = false): Promise<HoData> {
  if (!hoCache || force) hoCache = get<HoData>('/api/teams/ho').catch((e) => { hoCache = null; throw e; });
  return hoCache;
}

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** The dashboard's date filter as YYYY-MM-DD bounds ('full' = everything). */
export function periodBounds(f: Filters): { start: string; end: string } {
  if (f.dateRange === 'full') return { start: '0000-00-00', end: '9999-12-31' };
  const { start, end } = periodRange(f);
  return { start: ymd(start), end: ymd(end) };
}

/** Ratio -> 0..1 score: same as the team = 0.5, twice as good = 1, half as good = 0. */
export const ratioScore = (x: number) => (!Number.isFinite(x) || x <= 0 ? 0 : Math.max(0, Math.min(1, 0.5 + Math.log2(x) / 2)));
const safeRatio = (a: number, b: number) => (b > 0 ? a / b : a > 0 ? 2 : 1);
export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const weekday = (d: string) => WEEKDAYS[(new Date(`${d}T00:00:00`).getDay() + 6) % 7];

// ---------------------------------------------------------------- Store ----
export interface StorePerson {
  code: string; name: string; hosted: number; converted: number; rate: number; amount: number; days: number;
  shared: number; avgShare: number; perDay: number; rating: number; vsAvg: number;
}
export interface StoreAnalysis {
  people: StorePerson[];
  totals: { customers: number; converted: number; rate: number; amount: number; people: number; days: number };
  avg: { hosted: number; converted: number; rate: number; amount: number };
  daily: { date: string; hosted: number; converted: number; amount: number }[];
  weekdays: { day: string; hosted: number; converted: number; amount: number }[];
}

export function analyseStore(rows: StoreRow[]): StoreAnalysis {
  const by = new Map<string, StoreRow[]>();
  for (const r of rows) {
    const k = (r.emp_code || r.emp_name || 'Unknown').trim();
    by.set(k, [...(by.get(k) ?? []), r]);
  }
  let people: StorePerson[] = [...by].map(([code, rs]) => {
    const hosted = rs.length, converted = rs.filter((r) => r.bought).length, amount = rs.reduce((t, r) => t + (r.share || 0), 0);
    const days = new Set(rs.map((r) => r.date)).size;
    return {
      code, name: rs.find((r) => r.emp_name)?.emp_name || code, hosted, converted, rate: hosted ? converted / hosted : 0, amount, days,
      shared: rs.filter((r) => r.people > 1).length, avgShare: converted ? amount / converted : 0, perDay: days ? amount / days : 0, rating: 0, vsAvg: 0,
    };
  });
  const n = people.length || 1;
  const avg = {
    hosted: people.reduce((t, p) => t + p.hosted, 0) / n, converted: people.reduce((t, p) => t + p.converted, 0) / n,
    rate: people.reduce((t, p) => t + p.rate, 0) / n, amount: people.reduce((t, p) => t + p.amount, 0) / n,
  };
  people = people.map((p) => {
    // 50% conversion rate, 30% amount converted, 20% customers attended - each against the team average
    const rating = 10 * (0.5 * ratioScore(safeRatio(p.rate, avg.rate)) + 0.3 * ratioScore(safeRatio(p.amount, avg.amount)) + 0.2 * ratioScore(safeRatio(p.hosted, avg.hosted)));
    return { ...p, rating: Math.round(rating * 10) / 10, vsAvg: avg.rate > 0 ? (p.rate / avg.rate - 1) * 100 : 0 };
  }).sort((a, b) => b.rating - a.rating || b.amount - a.amount);

  const ids = new Map<string, StoreRow>();
  for (const r of rows) if (!ids.has(r.feedback_id)) ids.set(r.feedback_id, r);
  const customers = [...ids.values()];
  const dayMap = new Map<string, { hosted: number; converted: number; amount: number }>();
  for (const c of customers) {
    const e = dayMap.get(c.date) ?? { hosted: 0, converted: 0, amount: 0 };
    e.hosted++; if (c.bought) e.converted++;
    dayMap.set(c.date, e);
  }
  for (const r of rows) { const e = dayMap.get(r.date); if (e) e.amount += r.share || 0; }
  const daily = [...dayMap].map(([date, v]) => ({ date, ...v })).sort((a, b) => a.date.localeCompare(b.date));
  const wk = new Map(WEEKDAYS.map((d) => [d, { day: d, hosted: 0, converted: 0, amount: 0 }]));
  for (const d of daily) { const e = wk.get(weekday(d.date))!; e.hosted += d.hosted; e.converted += d.converted; e.amount += d.amount; }
  const conv = customers.filter((c) => c.bought).length;
  return {
    people, avg, daily, weekdays: [...wk.values()],
    totals: {
      customers: customers.length, converted: conv, rate: customers.length ? conv / customers.length : 0,
      amount: rows.reduce((t, r) => t + (r.share || 0), 0), people: people.length, days: daily.length,
    },
  };
}

// ------------------------------------------------------------ Ritvaa HO ----
export const DONE = (s: string | null) => /^(completed|transfer)/i.test(s ?? '');
export interface HoPerson {
  name: string; team: string; entries: number; done: number; completion: number; hours: number; qty: number;
  days: number; perDay: number; hrsPerTask: number; hrsPerDay: number;
  /** >1 = faster than the team on the same kinds of task */
  speed: number; output: number; rating: number;
  tasks: { task: string; entries: number; hours: number; avg: number; teamAvg: number; qty: number }[];
}
export interface HoTeamStat { team: string; members: number; entries: number; done: number; completion: number; hours: number; qty: number; perDay: number; hrsPerTask: number; rating: number }

/** Every person in the period, rated against their own team. */
export function analyseHo(rows: HoRow[]): { people: HoPerson[]; teams: HoTeamStat[] } {
  const byTeam = new Map<string, HoRow[]>();
  for (const r of rows) byTeam.set(r.team, [...(byTeam.get(r.team) ?? []), r]);
  const people: HoPerson[] = [];
  const teams: HoTeamStat[] = [];
  for (const [team, trs] of byTeam) {
    // team's average hours per entry, per kind of task (entries with usable hours only)
    const taskAvg = new Map<string, number>();
    const tg = new Map<string, number[]>();
    for (const r of trs) if (r.hours != null && r.hours > 0) tg.set(r.task || 'Other', [...(tg.get(r.task || 'Other') ?? []), r.hours]);
    for (const [t, hs] of tg) taskAvg.set(t, hs.reduce((a, b) => a + b, 0) / hs.length);

    const byEmp = new Map<string, HoRow[]>();
    for (const r of trs) byEmp.set(r.employee, [...(byEmp.get(r.employee) ?? []), r]);
    const mine: HoPerson[] = [...byEmp].map(([name, rs]) => {
      const days = new Set(rs.map((r) => r.day)).size;
      const hours = rs.reduce((t, r) => t + (r.hours ?? 0), 0);
      const done = rs.filter((r) => DONE(r.status)).length;
      // speed: team avg / my avg on each kind of task, weighted by my entries (geometric mean)
      const tm = new Map<string, HoRow[]>();
      for (const r of rs) tm.set(r.task || 'Other', [...(tm.get(r.task || 'Other') ?? []), r]);
      let lw = 0, w = 0;
      const tasks = [...tm].map(([task, xs]) => {
        const hx = xs.filter((r) => r.hours != null && r.hours > 0);
        const avg = hx.length ? hx.reduce((t, r) => t + (r.hours ?? 0), 0) / hx.length : 0;
        const teamAvg = taskAvg.get(task) ?? 0;
        if (avg > 0 && teamAvg > 0) { lw += Math.log(teamAvg / avg) * hx.length; w += hx.length; }
        return { task, entries: xs.length, hours: xs.reduce((t, r) => t + (r.hours ?? 0), 0), avg, teamAvg, qty: xs.reduce((t, r) => t + (r.qty ?? 0), 0) };
      }).sort((a, b) => b.entries - a.entries);
      return {
        name, team, entries: rs.length, done, completion: rs.length ? done / rs.length : 0, hours, qty: rs.reduce((t, r) => t + (r.qty ?? 0), 0),
        days, perDay: days ? rs.length / days : 0, hrsPerTask: rs.length ? hours / rs.length : 0, hrsPerDay: days ? hours / days : 0,
        speed: w ? Math.exp(lw / w) : 1, output: 1, rating: 0, tasks,
      };
    });
    const avgPerDay = mine.reduce((t, p) => t + p.perDay, 0) / (mine.length || 1);
    for (const p of mine) {
      p.output = safeRatio(p.perDay, avgPerDay);
      // 40% speed on the same kinds of task, 30% tasks completed, 30% tasks per day - against the team
      p.rating = Math.round(10 * (0.4 * ratioScore(p.speed) + 0.3 * p.completion + 0.3 * ratioScore(p.output)) * 10) / 10;
      people.push(p);
    }
    const entries = trs.length, done = trs.filter((r) => DONE(r.status)).length, hours = trs.reduce((t, r) => t + (r.hours ?? 0), 0);
    const dayCount = mine.reduce((t, p) => t + p.days, 0);
    teams.push({
      team, members: mine.length, entries, done, completion: entries ? done / entries : 0, hours, qty: trs.reduce((t, r) => t + (r.qty ?? 0), 0),
      perDay: dayCount ? entries / dayCount : 0, hrsPerTask: entries ? hours / entries : 0,
      rating: Math.round((mine.reduce((t, p) => t + p.rating, 0) / (mine.length || 1)) * 10) / 10,
    });
  }
  people.sort((a, b) => b.rating - a.rating || b.entries - a.entries);
  teams.sort((a, b) => b.entries - a.entries);
  return { people, teams };
}
