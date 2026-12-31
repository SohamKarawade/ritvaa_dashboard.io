/**
 * The robot's "skills": complete answers for the big questions people ask
 * ("how was yesterday's business?", "how are deliveries?", "how is the CRM
 * team doing?", "where is order 1720?"). Each one reads the same data and the
 * same formulas as the dashboard pages, so the numbers match what you see
 * there, and returns a Board: numbers, charts, tables and what to say.
 */
import type { Filters, Order, PageKey } from '@/lib/types';
import {
  computeKPIs, computeStoreStats, getDeliveredInPeriod, getFilteredOrders, getOrderById,
  getOrderProducts, getStoreBills, searchOrders,
} from '@/lib/analytics';
import { computeLiveDeliveries, computePartnerPage, ageDays, isRtoOnTheWay, trackStage, TRACK_STEPS } from '@/lib/delivery';
import { analyseTeams, getMailDeskNow, journeyOf, mailsForOrder, titleCase as tc, crmOutcome, crmSentMail, CRM_OUTCOME_LABEL } from '@/lib/mailDesk';
import { formatCurrency } from '@/lib/format';
import { addDays, daysBetween, parseYmd, prettyDay, shortDay, todayYmd, ymd, previousPeriod, type Period } from './dates';
import { measure, rank, latestDataDay } from './engine';
import { periodPatch } from './nlu';
import { displayValue } from './vocab';
import { PAGES_INFO, type PageInfo, type Term } from './knowledge';
import { dailyInsights, insightsIntro } from './insights';
import { sid, type Board, type ScriptLine, type Section, type Tone } from './board';
import type { MetricKey } from './types';
import { stats, findings, decompose, movers, trend, likeForLike, partialDay, openRisk } from './analysis';

// ---------------------------------------------------------------------------
//  Helpers
// ---------------------------------------------------------------------------

export const BASE: Filters = {
  dateRange: 'full', channel: 'All', category: 'All', collection: 'All', brand: 'All',
  paymentMode: 'All', deliveryPartner: 'All', status: 'All', gender: 'All', vendor: 'All',
};

/** Dashboard filters for a period on top of other filters. */
export function withPeriod(f: Filters, p: Period | null): Filters {
  return { ...f, ...(p ? periodPatch(p) : { dateRange: 'full' as const, customStart: undefined, customEnd: undefined }) } as Filters;
}

const money = (v: number) => formatCurrency(v);
const moneyC = (v: number) => formatCurrency(v, true);
const num = (v: number) => Math.round(v).toLocaleString('en-IN');
const pct1 = (v: number) => `${v.toFixed(1)}%`;
const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
const isRev = (o: Order) => o.status !== 'cancelled' && o.status !== 'rto' && o.status !== 'returned';
const placed = (o: Order) => o.date.slice(0, 10);
const closedOn = (o: Order) => (o.deliveredDate ? o.deliveredDate.slice(0, 10) : placed(o));

/** Change in words + chip text. goodUp = higher is better. */
function change(cur: number, prev: number | null | undefined, vs: string, goodUp = true, isMoney = false): { chip?: string; tone: Tone; words: string } {
  if (prev === null || prev === undefined || !Number.isFinite(prev) || !Number.isFinite(cur)) return { tone: 'neutral', words: '' };
  if (prev === 0 && cur === 0) return { chip: `same as ${vs}`, tone: 'neutral', words: `the same as ${vs}` };
  if (prev === 0) return { chip: `new vs ${vs}`, tone: goodUp ? 'good' : 'bad', words: `up from zero ${vs}` };
  const p = ((cur - prev) / Math.abs(prev)) * 100;
  const up = p > 0;
  const tone: Tone = Math.abs(p) < 0.5 ? 'neutral' : up === goodUp ? 'good' : 'bad';
  const diff = isMoney ? moneyC(Math.abs(cur - prev)) : num(Math.abs(cur - prev));
  return {
    chip: `${up ? '▲' : p < 0 ? '▼' : ''} ${Math.abs(p).toFixed(1)}% vs ${vs}`.trim(),
    tone,
    words: Math.abs(p) < 0.5 ? `about the same as ${vs}` : `${up ? 'up' : 'down'} ${Math.abs(p).toFixed(1)}% (${up ? '+' : '−'}${diff}) on ${vs}`,
  };
}

/** Orders and revenue per day for the `n` days ending on `end` (Overview rules). */
function daily(end: string, n: number, f: Filters): { days: string[]; orders: number[]; revenue: number[] } {
  const start = addDays(end, -(n - 1));
  const os = getFilteredOrders(withPeriod(f, { start, end, label: '' }));
  const idx = new Map<string, number>();
  const days: string[] = [];
  for (let i = 0; i < n; i++) { const d = addDays(start, i); idx.set(d, i); days.push(d); }
  const orders = new Array(n).fill(0), revenue = new Array(n).fill(0);
  for (const o of os) {
    const i = idx.get(placed(o));
    if (i === undefined) continue;
    if (o.status !== 'cancelled' && o.status !== 'rto') orders[i] += 1;
    if (isRev(o)) revenue[i] += o.value;
  }
  return { days, orders, revenue };
}

/** Period as an adverb: "yesterday (12 Oct)", "on 11 Sep 2026", "in Sep 2026", "this month". */
function periodWords(p: Period | null): string {
  if (!p || !p.start) return 'in all the data';
  if (p.key === 'yesterday') return `yesterday (${shortDay(p.start)})`;
  if (p.key === 'today') return 'today so far';
  if (p.start === p.end) return `on ${prettyDay(p.start)}`;
  if (/^[A-Z][a-z]{2,4} \d{4}/.test(p.label)) return `in ${p.label}`;
  if (/^(Last|This|Previous)\b/.test(p.label)) return p.label.replace(/^(Last|This|Previous)\b/, (w) => w.toLowerCase());
  return `from ${shortDay(p.start)} to ${shortDay(p.end)}`;
}
/** Period as a name: "yesterday (12 Oct)", "11 Sep 2026", "Sep 2026", "this month". */
function periodName(p: Period | null): string {
  if (!p || !p.start) return 'all time';
  if (p.start === p.end && p.key !== 'yesterday' && p.key !== 'today') return prettyDay(p.start);
  return periodWords(p).replace(/^(on|in|from) /, (w) => (w === 'from ' ? '' : '')).replace(/^(\d+ \w+) to /, '$1 – ');
}
function periodTitle(p: Period | null): string {
  if (!p || !p.start) return 'All time';
  if (p.start === p.end) return `${p.label === prettyDay(p.start) ? '' : `${p.label} · `}${prettyDay(p.start)}`;
  const range = `${shortDay(p.start)} – ${shortDay(p.end)}`;
  return p.label === range ? range : `${p.label} · ${range}`;
}
function scopeText(f: Filters, p: Period | null): string {
  const parts = [periodTitle(p)];
  for (const k of ['state', 'city', 'category', 'collection', 'brand', 'vendor', 'gender', 'channel', 'deliveryPartner', 'paymentMode'] as const) {
    const v = (f as unknown as Record<string, string | undefined>)[k];
    if (v && v !== 'All') parts.push(displayValue(k, v));
  }
  return parts.join(' · ');
}
const ML = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthLabel = (ymdStart: string) => `${ML[Number(ymdStart.slice(5, 7)) - 1]} ${ymdStart.slice(0, 4)}`;
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
/** Short axis label for a period: "Sep 2026", "12 Oct", "1–11 Sep", "Last 7 days". */
export function chartLabel(p: Period | null): string {
  if (!p || !p.start) return 'All time';
  if (p.start === p.end) return shortDay(p.start);
  const last = addDays(p.end, 1);
  if (p.start.slice(8) === '01' && last.slice(8) === '01' && p.start.slice(0, 7) === p.end.slice(0, 7)) return monthLabel(p.start);
  const a = shortDay(p.start), z = shortDay(p.end);
  return a.split(' ')[1] === z.split(' ')[1] ? `${a.split(' ')[0]}–${z}` : `${a} – ${z}`;
}
const vsLabel = (p: Period | null) => (!p ? '' : p.label === 'Day before' ? 'the day before' : p.start === p.end ? shortDay(p.start) : p.label.replace(/^(Last|Previous)\b/, (w) => w.toLowerCase()));

/** If the asked period has no orders because the data stops earlier, use the latest day instead. */
export function latestIfEmpty(p: Period | null, latest: string | null = latestDataDay()): { period: Period | null; note?: string } {
  if (!p || !p.start) return { period: p };
  const L = latest;
  if (!L || L >= p.start) return { period: p };
  const len = daysBetween(p.start, p.end);
  let d: Period;
  if (len === 1) {
    // the latest day itself is half-loaded: the latest *full* day is more useful
    const pd = latest === latestDataDay() ? partialDay() : null;
    if (pd && pd.day === L) {
      const D = addDays(L, -1);
      return { period: { start: D, end: D, label: prettyDay(D) }, note: `Nothing is loaded for ${periodName(p)} yet. The latest day, ${shortDay(L)}, has only ${plural(pd.orders, 'order')} so far (it looks partly loaded), so I'm showing ${prettyDay(D)} — the latest full day.` };
    }
    d = { start: L, end: L, label: prettyDay(L) };
  } else if (p.key === 'this_month' || p.key === 'last_month' || /month/i.test(p.label) || /^[A-Z][a-z]{2,4} \d{4}/.test(p.label)) {
    const ms = `${L.slice(0, 7)}-01`;
    d = { start: ms, end: L, label: `${ML[parseYmd(ms).getMonth()]} ${ms.slice(0, 4)}`, running: true };
  } else d = { start: addDays(L, -(Math.min(len, 400) - 1)), end: L, label: `${len} days to ${shortDay(L)}` };
  const what = len === 1 ? `that day (${prettyDay(L)})` : `the latest ${len === 1 ? 'day' : 'period'} with data (${periodName(d)})`;
  return { period: d, note: `Nothing is loaded for ${periodName(p)} yet — the latest data is from ${prettyDay(L)}, so I'm showing ${what}.` };
}

class Builder {
  sections: Section[] = [];
  script: ScriptLine[] = [];
  thoughts: string[] = [];
  add<S extends Section>(s: S): S { this.sections.push(s); return s; }
  say(text: string, focus?: string, item?: number, say?: string) { this.script.push({ text, focus, item, say }); }
  think(t: string) { this.thoughts.push(t); }
}

// ---------------------------------------------------------------------------
//  1. Business report — "how was yesterday's business?"
// ---------------------------------------------------------------------------

export function businessReport(question: string, period: Period | null, f: Filters, compareWith?: Period | null): Board {
  const b = new Builder();
  const fixed = latestIfEmpty(period);
  const P = fixed.period;
  let prevP = compareWith !== undefined && !fixed.note ? compareWith : P ? previousPeriod(P) : null;
  const F = withPeriod(f, P);
  // data stops inside the period -> compare the same number of days
  let caveat = fixed.note;
  const lfl = likeForLike(P, prevP);
  if (lfl && prevP && P) {
    const whole = prevP;
    prevP = { ...lfl.prev, label: chartLabel(lfl.prev) };
    b.think(`The data stops on ${prettyDay(lfl.dataEnd)}, so a fair comparison is the same ${lfl.days} days of ${chartLabel(whole)} (${chartLabel(prevP)}), not all of it.`);
    if (!P.running || lfl.total - lfl.days > 1) caveat = `Data only runs to ${shortDay(lfl.dataEnd)} — ${lfl.days} of ${lfl.total} days — so every comparison is like-for-like: ${chartLabel({ ...P, end: lfl.dataEnd })} vs ${chartLabel(prevP)}.`;
  }
  const pday = partialDay();
  const pIn = !!(pday && P && P.start && P.start < pday.day && pday.day <= P.end);
  const pSingle = !!(pday && P && P.start === pday.day && P.end === pday.day);
  if (pSingle && pday) caveat = `${caveat ? `${caveat} ` : ''}${shortDay(pday.day)} looks partly loaded (${plural(pday.orders, 'order')} vs about ${pday.usual} on a usual day), so its numbers will likely grow once the rest of the day comes in.`;
  if (pIn && pday) {
    caveat = `${caveat ? `${caveat} ` : ''}${shortDay(pday.day)} looks partly loaded (${plural(pday.orders, 'order')} vs about ${pday.usual} on a usual day), so trends leave it out.`;
    b.think(`${shortDay(pday.day)} has only ${plural(pday.orders, 'order')} against a usual ${pday.usual} — it's probably still loading, so I keep it out of the trend.`);
  }
  b.think(`Understood: a full business report for ${periodName(P)}${compareWith ? `, compared with ${vsLabel(compareWith)}` : ''}.`);
  if (fixed.note) b.think('No orders for that date yet — switched to the latest day in the data.');

  const cur = stats(f, P);
  const all = cur.all;
  const live = all.filter((o) => o.status !== 'cancelled' && o.status !== 'rto');
  const k = computeKPIs(live, all, getDeliveredInPeriod(F));
  b.think(`Read ${plural(all.length, 'order')} placed ${periodWords(P)} (${num(all.length - live.length)} cancelled or RTO), using the same rules as the Overview cards.`);
  const prev = prevP ? stats(f, prevP) : null;
  if (prevP) b.think(`Compared every number with ${vsLabel(prevP)}${prevP.start ? ` (${prevP.start === prevP.end ? prettyDay(prevP.start) : `${shortDay(prevP.start)} – ${shortDay(prevP.end)}`})` : ''}.`);
  const vs = vsLabel(prevP);
  const units = measure('units', f, P).v;
  const prevUnits = prevP ? measure('units', f, prevP).v : null;
  const endDay = P && P.start ? (P.end > todayYmd() ? todayYmd() : P.end) : latestDataDay() ?? todayYmd();
  const series = daily(endDay, 14, f);

  if (!all.length) {
    const board: Board = {
      title: `Business · ${periodTitle(P)}`, scope: scopeText(f, P), question, empty: true,
      sections: [], script: [{ text: `I found no online orders ${periodWords(P)}${f !== BASE ? ' for these filters' : ''}.` }],
      thoughts: b.thoughts, followUps: ['How was this month?', 'Show the last 7 days', 'What does the data cover?'], mood: 'neutral',
    };
    if (fixed.note) board.script.unshift({ text: fixed.note });
    return board;
  }
  const single = !!P && P.start === P.end;
  const multi = !!P && !!P.start && !single;
  // the last day that can have data: not after today, not after the latest order loaded
  const lastData = latestDataDay() ?? todayYmd();
  const capEnd = (e: string) => [e, todayYmd(), lastData].sort()[0];
  const days = P && P.start ? Math.max(1, daysBetween(P.start, capEnd(P.end))) : 0;
  if (multi && P!.end > lastData && capEnd(P!.end) >= P!.start) b.think(`Your data runs to ${prettyDay(lastData)}, so the days after that are left out of the trend.`);

  // ---- 1. headline numbers ----
  const cOrders = change(k.totalOrders, prev?.orders, vs);
  const cRev = change(k.totalRevenue, prev?.revenue, vs, true, true);
  const cAov = change(k.avgOrderValue, prev?.aov, vs, true, true);
  const cUnits = change(units, prevUnits, vs);
  const cDel = change(k.deliveredOrders, prev?.delivered, vs);
  const main = b.add({
    id: sid('kpi'), kind: 'kpis', cols: 5, title: 'Sales',
    items: [
      { label: 'Orders', value: num(k.totalOrders), delta: cOrders.chip, deltaTone: cOrders.tone, hint: `${num(all.length)} placed incl. cancelled & RTO`, spark: series.orders, accent: '#8b5cf6' },
      { label: 'Revenue', value: moneyC(k.totalRevenue), delta: cRev.chip, deltaTone: cRev.tone, hint: money(k.totalRevenue), spark: series.revenue, accent: '#f0a94b' },
      { label: 'Avg order value', value: k.avgOrderValue ? moneyC(k.avgOrderValue) : '—', delta: cAov.chip, deltaTone: cAov.tone, hint: 'per paid order', accent: '#06b6d4' },
      { label: 'Units sold', value: num(units), delta: cUnits.chip, deltaTone: cUnits.tone, hint: 'pieces in good orders', accent: '#ec4899' },
      { label: 'Delivered', value: num(k.deliveredOrders), delta: cDel.chip, deltaTone: cDel.tone, hint: `${moneyC(k.deliveredValue)} · by delivered date`, accent: '#10b981' },
    ],
  });

  // ---- 2. what stands out (ranked findings) ----
  const found = P && P.start && !pSingle ? findings(f, P, prevP, cur, prev, vs).slice(0, 5) : [];
  if (found.length) b.think(`Ran ${found.length > 3 ? 'the full' : 'my'} checks — revenue drivers, biggest movers, RTO and cancellations vs the usual, unusual days, concentration — and kept the ${found.length} that matter most.`);
  const notice = found.length ? b.add({ id: sid('fnd'), kind: 'list', title: 'What I noticed', wide: true, items: found.map((x) => ({ text: x.text, tone: x.tone, ask: x.ask })) }) : null;

  // ---- 3. trend ----
  let trendSec: Section;
  if (!multi || days <= 3) {
    const hi = series.days.indexOf(P?.end ?? '');
    trendSec = b.add({
      id: sid('trend'), kind: 'chart', wide: true, title: 'Revenue — last 14 days',
      note: single ? `${shortDay(P!.start)} in gold · line = 14-day average` : 'Line = 14-day average',
      viz: { kind: 'columns', title: 'Revenue', format: 'currency', data: series.days.map((d, i) => ({ label: shortDay(d), value: series.revenue[i], note: `${series.orders[i]} orders` })), highlight: hi >= 0 ? hi : undefined, avg: true },
    });
  } else {
    const lim = Math.min(days, 120);
    const s = daily(capEnd(P!.end), lim, f);
    const cutLast = pIn && s.days[s.days.length - 1] === pday!.day;
    const t = trend(cutLast ? s.days.slice(0, -1) : s.days, cutLast ? s.revenue.slice(0, -1) : s.revenue);
    trendSec = b.add({
      id: sid('trend'), kind: 'chart', wide: true, title: 'Revenue day by day',
      note: `${t.weeklyPct >= 0 ? 'Trending up' : 'Trending down'} ~${Math.abs(t.weeklyPct).toFixed(0)}% a week · best ${shortDay(t.best.day)}`,
      viz: { kind: 'line', title: 'Revenue', format: 'currency', data: s.days.map((d, i) => ({ label: shortDay(d), value: s.revenue[i] })), ma: lim >= 14 ? 7 : undefined, avg: lim < 14, extremes: true, partialLast: cutLast },
    });
  }

  // ---- 4. why it changed: waterfall + category movers ----
  let fall: Section | null = null, catMove: Section | null = null;
  let d: ReturnType<typeof decompose> | null = null;
  let catMovers: ReturnType<typeof movers> = [];
  if (prev && prev.revenue > 0 && prevP) {
    d = decompose(cur, prev);
    fall = b.add({
      id: sid('wf'), kind: 'chart', title: 'What changed revenue',
      note: `vs ${vs}: more/fewer orders, then bigger/smaller orders`,
      viz: { kind: 'waterfall', title: 'Revenue bridge', format: 'currency', start: { label: chartLabel(prevP), value: prev.revenue }, steps: [{ label: 'Order count', value: d.ordersEffect }, { label: 'Order size', value: d.sizeEffect }], end: { label: lfl && P ? chartLabel({ ...P, end: lfl.dataEnd }) : chartLabel(P), value: cur.revenue } },
    });
    catMovers = movers('revenue', 'category', f, P, prevP).slice(0, 8);
    if (catMovers.length) catMove = b.add({ id: sid('cm'), kind: 'chart', title: `Category change vs ${vs}`, viz: { kind: 'diverging', title: 'Change', format: 'currency', data: catMovers.map((m) => ({ label: m.label, value: m.delta, note: `${moneyC(m.prev)} → ${moneyC(m.cur)}` })) } });
    b.think(`Split the revenue change into order count (${d.ordersEffect >= 0 ? '+' : '−'}${moneyC(Math.abs(d.ordersEffect))}) and order size (${d.sizeEffect >= 0 ? '+' : '−'}${moneyC(Math.abs(d.sizeEffect))}).`);
  }

  // ---- 5. risk: tiles + rates vs usual ----
  const cRto = change(k.rtoOrders, prev?.rto, vs, false);
  const cCan = change(k.cancelledOrders, prev?.cancelled, vs, false);
  const risk = b.add({
    id: sid('risk'), kind: 'kpis', cols: 4, title: 'Risk',
    items: [
      { label: 'RTO', value: num(k.rtoOrders), delta: cRto.chip, deltaTone: cRto.tone, hint: `${moneyC(k.rtoValue)} value`, accent: '#f97316' },
      { label: 'Cancelled', value: num(k.cancelledOrders), delta: cCan.chip, deltaTone: cCan.tone, hint: `${moneyC(k.cancelledValue)} value`, accent: '#f43f5e' },
      { label: 'Delivery rate', value: pct1(k.deliveryRate), hint: 'of orders placed', accent: '#10b981' },
      { label: 'Repeat customers', value: pct1(k.repeatRate), hint: 'of orders', accent: '#6366f1' },
    ],
  });
  let rates: Section | null = null;
  if (P && P.start) {
    const base = stats(f, { start: addDays(P.start, -90), end: addDays(P.start, -1), label: 'usual' });
    const items = [
      { label: 'RTO rate (of finished shipments)', value: cur.rtoRate, benchmark: Number.isFinite(base.rtoRate) ? base.rtoRate : undefined, benchLabel: '90-day usual', goodHigh: false },
      { label: 'Cancellation rate', value: cur.cancelRate, benchmark: Number.isFinite(base.cancelRate) ? base.cancelRate : undefined, benchLabel: '90-day usual', goodHigh: false },
      { label: 'COD share', value: cur.codShare, benchmark: Number.isFinite(base.codShare) ? base.codShare : undefined, benchLabel: '90-day usual', goodHigh: false },
    ].filter((x) => Number.isFinite(x.value));
    if (items.length) rates = b.add({ id: sid('rt'), kind: 'chart', title: 'Rates vs usual', viz: { kind: 'meter', title: 'Rates', items } });
  }

  // ---- 6. order journey ----
  const statusCount = (s: string[]) => all.filter((o) => s.includes(o.status)).length;
  const confirmed = statusCount(['confirmed', 'in_transit', 'delivered', 'rto', 'returned']);
  const shipped = statusCount(['in_transit', 'delivered', 'rto', 'returned']);
  const deliveredNow = statusCount(['delivered']);
  const funnel = b.add({
    id: sid('fun'), kind: 'chart', title: 'Order journey', note: 'Orders placed in the period and how far they have got',
    viz: { kind: 'funnel', title: 'Journey', stages: [
      { label: 'Placed', value: all.length },
      { label: 'Confirmed', value: confirmed, note: `${statusCount(['cancelled'])} cancelled, ${statusCount(['pending', 'placed'])} pending` },
      { label: 'Shipped', value: shipped, note: 'not dispatched yet' },
      { label: 'Delivered', value: deliveredNow, note: `${statusCount(['in_transit'])} in transit, ${statusCount(['rto'])} RTO` },
    ] },
  });

  // ---- 7. products / categories ----
  const prods = rank('revenue', 'product', f, P);
  const cats = rank('revenue', 'category', f, P).slice(0, 8);
  b.think(`Ranked ${plural(prods.length, 'product')}, ${plural(cats.length, 'category', 'categories')}, states and cities.`);
  const prodSec = prods.length ? b.add({
    id: sid('prod'), kind: 'table', title: 'Best sellers', note: 'by revenue',
    table: { columns: ['#', 'Product', 'Revenue', 'Orders'], rows: prods.slice(0, 6).map((p, i) => [i + 1, p.label, moneyC(p.v), p.orders]), align: ['right', 'left', 'right', 'right'] },
  }) : null;
  const catSec = cats.length ? b.add({
    id: sid('cat'), kind: 'chart', title: 'Revenue by category', note: 'Top category in gold',
    viz: { kind: 'bars', title: 'Category', format: 'currency', data: cats.map((c) => ({ label: c.label, value: c.v, note: `${c.orders} orders` })), highlight: [0], share: true },
  }) : null;

  // ---- 8. geography & payment ----
  const states = rank('orders', 'state', f, P).filter((r) => r.label && r.label !== 'Unknown').slice(0, 8);
  const cities = rank('orders', 'city', f, P).filter((r) => r.label && r.label !== 'Unknown').slice(0, 6);
  const geoSec = states.length ? b.add({
    id: sid('geo'), kind: 'chart', title: 'Orders by state',
    note: cities.length ? `Top cities: ${cities.slice(0, 3).map((c) => `${c.label} (${c.v})`).join(', ')}` : undefined,
    viz: { kind: 'bars', title: 'State', format: 'number', data: states.map((s) => ({ label: s.label, value: s.v })), highlight: [0], share: true },
  }) : null;
  const cod = live.filter((o) => o.paymentMode === 'COD').length;
  const pre = live.length - cod;
  const paySec = live.length ? b.add({
    id: sid('pay'), kind: 'chart', title: 'COD vs Prepaid',
    viz: { kind: 'donut', title: 'Payment', format: 'number', data: [{ label: 'Prepaid', value: pre }, { label: 'COD', value: cod }].filter((x) => x.value) },
  }) : null;

  // ---- 9. calendar view for longer periods ----
  let heatSec: Section | null = null;
  if (multi && days >= 21) {
    const s = daily(capEnd(P!.end), Math.min(days, 120), f);
    heatSec = b.add({ id: sid('heat'), kind: 'chart', title: 'Revenue calendar', note: 'Darker = more revenue that day', viz: { kind: 'heat', title: 'Calendar', format: 'currency', days: s.days.map((dd, i) => ({ date: dd, value: s.revenue[i] })) } });
  }

  // ---- 10. teams & stores ----
  const mg = getMailDeskNow();
  let teamSec: Section | null = null;
  let teamLine = '';
  if (mg && mg.mails.length) {
    const ta = analyseTeams(mg.mails, F, 'day');
    const total = ta.teams.reduce((s2, t) => s2 + t.period, 0);
    if (total) {
      b.think(`Pulled ${plural(total, 'team mail')} from MailDesk.`);
      teamSec = b.add({
        id: sid('team'), kind: 'kpis', cols: 4, title: 'Team mails (MailDesk)',
        items: [
          ...ta.teams.filter((t) => t.period || t.tillDate).slice(0, 3).map((t) => ({ label: `${t.team} mails`, value: num(t.period), hint: `${t.sent} sent · ${t.drafts} drafts` })),
          { label: 'CRM confirmed', value: num(ta.crm.confirmed), hint: `${ta.crm.cancelled} cancelled · ${ta.crm.replacement} replacement`, accent: '#06b6d4' },
        ],
      });
      teamLine = `The teams did ${plural(total, 'mail')} in MailDesk; CRM confirmed ${num(ta.crm.confirmed)} and cancelled ${num(ta.crm.cancelled)}.`;
    }
  }
  const stores = computeStoreStats(F);
  let storeSec: Section | null = null;
  let storeLine = '';
  if (stores.length) {
    const sb = stores.reduce((s2, x) => s2 + x.orders, 0), sr = stores.reduce((s2, x) => s2 + x.revenue, 0);
    b.think('Added the store (Odoo) bills for the same dates.');
    storeSec = b.add({
      id: sid('store'), kind: 'kpis', cols: Math.min(4, stores.length + 1) as 2 | 3 | 4, title: 'Stores (Odoo)',
      items: [
        { label: 'Store revenue', value: moneyC(sr), hint: `${plural(sb, 'bill')}`, accent: '#14b8a6' },
        ...stores.slice(0, 3).map((x) => ({ label: x.name, value: moneyC(x.revenue), hint: plural(x.orders, 'bill') })),
      ],
    });
    storeLine = `In the store${stores.length > 1 ? 's' : ''}, ${plural(sb, 'bill')} came to ${moneyC(sr)} — online was ${Math.round((k.totalRevenue / Math.max(1, k.totalRevenue + sr)) * 100)}% of the combined total.`;
  }

  // ---- what to say, in the order of the board ----
  if (caveat) b.say(caveat);
  b.say(`Here's the business for ${periodName(P)}.`, main.id);
  b.say(`You got ${plural(k.totalOrders, 'order')}${cOrders.words ? `, ${cOrders.words}` : ''}.`, main.id, 0);
  b.say(`Revenue was ${moneyC(k.totalRevenue)}${cRev.words ? `, ${cRev.words}` : ''}.`, main.id, 1);
  if (k.avgOrderValue) b.say(`The average order was ${moneyC(k.avgOrderValue)} and ${plural(units, 'piece')} ${units === 1 ? 'was' : 'were'} sold.`, main.id, 2);
  b.say(k.deliveredOrders ? `${plural(k.deliveredOrders, 'order')} ${k.deliveredOrders === 1 ? 'was' : 'were'} delivered${single ? ' that day' : ''}, worth ${moneyC(k.deliveredValue)}.` : `Nothing was delivered${single ? ' that day' : ''}.`, main.id, 4);
  if (notice && found.length) {
    b.say(found.length > 1 ? `Here's what stood out.` : 'One thing stood out.', notice.id);
    found.slice(0, 3).forEach((x, i) => b.say(x.text, notice.id, i));
  }
  // verdict vs the 14-day average / trend
  const avgRev = series.revenue.slice(0, -1).reduce((s2, x) => s2 + x, 0) / Math.max(1, series.revenue.length - 1);
  let mood: Tone = 'neutral';
  if (single) {
    const r = k.totalRevenue;
    if (pSingle) b.say('That looks low, but the day seems only partly loaded, so I would not read much into it yet.', trendSec.id);
    else if (avgRev && r >= avgRev * 1.15) { mood = 'good'; b.say(`Against the last two weeks, that's a strong day — about ${Math.round((r / avgRev - 1) * 100)}% above the daily average.`, trendSec.id); }
    else if (avgRev && r <= avgRev * 0.85) { mood = 'bad'; b.say(`Against the last two weeks, that's a slow day — about ${Math.round((1 - r / avgRev) * 100)}% below the daily average.`, trendSec.id); }
    else b.say('Against the last two weeks, that is a normal day.', trendSec.id);
  } else {
    mood = cRev.tone;
    b.say(trendSec.kind === 'chart' && trendSec.note ? `${trendSec.note.split(' · ')[0]}.` : 'Here is the day by day picture.', trendSec.id);
  }
  if (fall && d && Math.abs(d.total) > 0) {
    const big = Math.abs(d.ordersEffect) >= Math.abs(d.sizeEffect) ? 'the number of orders' : 'the size of each order';
    b.say(`The revenue change of ${d.total >= 0 ? '+' : '−'}${moneyC(Math.abs(d.total))} comes mostly from ${big}.`, fall.id);
  }
  if (catMove && catMovers[0]) {
    const upM = catMovers.filter((m) => m.delta > 0)[0], dnM = catMovers.filter((m) => m.delta < 0)[0];
    b.say(`${upM ? `${upM.label} grew the most (+${moneyC(upM.delta)})` : ''}${upM && dnM ? ', while ' : ''}${dnM ? `${dnM.label} fell the most (−${moneyC(Math.abs(dnM.delta))})` : ''}.`, catMove.id, catMovers.indexOf(upM ?? dnM!));
  }
  b.say(k.rtoOrders + k.cancelledOrders === 0
    ? 'No RTO and no cancellations — clean.'
    : `On the risk side: ${plural(k.rtoOrders, 'RTO')} and ${plural(k.cancelledOrders, 'cancellation')}${k.cancelledValue ? ` worth ${moneyC(k.cancelledValue)}` : ''}.`, risk.id, k.rtoOrders >= k.cancelledOrders ? 0 : 1);
  if (rates && rates.kind === 'chart' && rates.viz.kind === 'meter') {
    const rto = rates.viz.items[0];
    if (rto && rto.benchmark !== undefined) b.say(`The RTO rate is ${pct1(rto.value)}, ${rto.value > rto.benchmark ? 'higher' : 'lower'} than the usual ${pct1(rto.benchmark)}.`, rates.id);
  }
  const pend = statusCount(['pending', 'placed', 'confirmed']);
  b.say(`Of the ${plural(all.length, 'order')} placed, ${num(shipped)} have shipped, ${num(deliveredNow)} are delivered${pend ? ` and ${num(pend)} still wait to ship` : ''}.`, funnel.id);
  if (prods[0] && prodSec) b.say(`Best seller: ${prods[0].label} at ${moneyC(prods[0].v)}${cats[0] ? `; top category ${cats[0].label}` : ''}.`, prodSec.id, 0);
  else if (cats[0] && catSec) b.say(`Top category: ${cats[0].label}.`, catSec.id, 0);
  if (states[0] && geoSec) b.say(`Most orders came from ${states[0].label}${cities[0] ? `, led by ${cities[0].label}` : ''}.`, geoSec.id, 0);
  if (live.length && paySec) b.say(`COD was ${pct1((cod / live.length) * 100)} of orders.`, paySec.id);
  if (heatSec) b.say('The calendar shows which days were strongest.', heatSec.id);
  if (teamLine && teamSec) b.say(teamLine, teamSec.id);
  if (storeLine && storeSec) b.say(storeLine, storeSec.id);

  return {
    title: `Business report`, scope: scopeText(f, P), question, caveat,
    headline: `${plural(k.totalOrders, 'order')} · ${moneyC(k.totalRevenue)} · ${num(k.deliveredOrders)} delivered · ${num(k.rtoOrders)} RTO · ${num(k.cancelledOrders)} cancelled`,
    sections: b.sections, script: b.script, thoughts: b.thoughts, mood,
    pose: mood === 'good' ? 'thumbs' : mood === 'bad' ? 'idea' : 'explain',
    followUps: [
      single ? 'Compare with the same day last week' : 'Compare with the period before',
      'Why did revenue change?', 'Which products sold the most?', 'How are deliveries?', 'Revenue trend',
    ],
    open: { page: 'overview', label: 'Open on Overview', patch: withPeriod(f, P) },
  };
}

// ---------------------------------------------------------------------------
//  2. Deliveries — "how are deliveries?", "what's stuck?"
// ---------------------------------------------------------------------------

export function deliveryReport(question: string, period: Period | null, f: Filters): Board {
  const b = new Builder();
  const F = withPeriod(f, period);
  const d = computeLiveDeliveries(F);
  b.think(`Understood: delivery status${period?.start ? ` for orders placed ${periodWords(period)}` : ' for everything still open'}.`);
  b.think(`Found ${plural(d.inTransit.length, 'shipment')} in transit, ${num(d.awaiting.length)} waiting to ship and ${num(d.rtoOnWay.length)} RTO on the way back.`);
  const tiles = b.add({
    id: sid('live'), kind: 'kpis', cols: 5, title: 'Right now',
    items: [
      { label: 'In transit', value: num(d.inTransit.length), hint: `${moneyC(d.inTransitValue)} on the road`, accent: '#06b6d4' },
      { label: 'Awaiting dispatch', value: num(d.awaiting.length), hint: moneyC(d.awaitingValue), accent: '#94a3b8' },
      { label: 'RTO on the way back', value: num(d.rtoOnWay.length), hint: moneyC(d.rtoValue), accent: '#f97316' },
      { label: 'Avg days in transit', value: d.inTransit.length ? d.avgAge.toFixed(1) : '—', hint: 'since the order date', accent: '#8b5cf6' },
      { label: `Delivered ${period?.start ? periodWords(period) : 'all time'}`, value: num(d.deliveredInPeriod), hint: 'by delivered date', accent: '#10b981' },
    ],
  });
  const aging = b.add({ id: sid('aging'), kind: 'chart', title: 'How long shipments have been on the road', viz: { kind: 'columns', title: 'Aging', format: 'number', data: d.aging.map((a) => ({ label: a.label, value: a.value })), highlight: d.aging.length - 1 } });
  const byP = d.byPartner.length ? b.add({ id: sid('cour'), kind: 'chart', title: 'In transit by courier', viz: { kind: 'bars', title: 'Courier', format: 'number', data: d.byPartner.slice(0, 8) } }) : null;
  const oldest = [...d.inTransit].sort((a, c) => ageDays(c) - ageDays(a)).slice(0, 10);
  const old = oldest.length ? b.add({
    id: sid('old'), kind: 'table', title: 'Oldest shipments still in transit', wide: true, openOrders: true,
    table: { columns: ['Order', 'Customer', 'City', 'Courier', 'Days', 'Value'], rows: oldest.map((o) => [o.id, o.customer, o.city, String(o.deliveryPartner), ageDays(o), moneyC(o.value)]), align: ['left', 'left', 'left', 'left', 'right', 'right'] },
  }) : null;
  const stuck = d.inTransit.filter((o) => ageDays(o) > 10).length;
  b.say(`Right now ${plural(d.inTransit.length, 'order')} ${d.inTransit.length === 1 ? 'is' : 'are'} in transit, worth ${moneyC(d.inTransitValue)}.`, tiles.id, 0);
  b.say(`${plural(d.awaiting.length, 'order')} ${d.awaiting.length === 1 ? 'is' : 'are'} still waiting to be dispatched.`, tiles.id, 1);
  if (d.rtoOnWay.length) b.say(`${plural(d.rtoOnWay.length, 'RTO')} ${d.rtoOnWay.length === 1 ? 'is' : 'are'} on the way back to us.`, tiles.id, 2);
  if (d.inTransit.length) b.say(`On average a shipment has been out ${d.avgAge.toFixed(1)} days; ${stuck ? `${plural(stuck, 'shipment')} ${stuck === 1 ? 'is' : 'are'} older than 10 days` : 'none are older than 10 days'}.`, aging.id);
  if (byP && d.byPartner[0]) b.say(`${d.byPartner[0].label} is carrying the most, with ${num(d.byPartner[0].value)}.`, byP.id, 0);
  if (old && oldest[0]) b.say(`The oldest is order ${oldest[0].id} for ${oldest[0].customer}, ${ageDays(oldest[0])} days with ${oldest[0].deliveryPartner}.`, old.id, 0);
  return {
    title: 'Delivery status', scope: scopeText(f, period), question,
    headline: `${num(d.inTransit.length)} in transit · ${num(d.awaiting.length)} awaiting · ${num(d.rtoOnWay.length)} RTO returning`,
    sections: b.sections, script: b.script, thoughts: b.thoughts, mood: stuck > 5 ? 'bad' : 'neutral',
    followUps: ['Which courier is best?', 'Pending orders by city', 'RTO rate by state', 'Where is order ' + (oldest[0]?.id ?? '1234') + '?'],
    open: { page: 'delivery', label: 'Open Delivery page', patch: F },
  };
}

// ---------------------------------------------------------------------------
//  3. Couriers — "which courier is best?"
// ---------------------------------------------------------------------------

export function courierReport(question: string, period: Period | null, f: Filters): Board {
  const b = new Builder();
  const F = withPeriod(f, period);
  // one courier asked about: judge it against the others, not alone
  if (f.deliveryPartner && f.deliveryPartner !== 'All') return courierSpotlight(question, period, f);
  const pg = computePartnerPage(F);
  const ps = pg.partners.filter((p) => p.name && p.name !== 'Not assigned');
  b.think(`Understood: courier performance ${periodWords(period)}.`);
  b.think(`Checked ${plural(ps.length, 'courier')}: deliveries, RTO, success rate and days to deliver (same as the Delivery Partners page).`);
  const kp = pg.kpis;
  const tiles = b.add({
    id: sid('ck'), kind: 'kpis', cols: 4, title: 'Couriers',
    items: [
      { label: 'Deliveries completed', value: num(kp.completed), hint: `${moneyC(kp.completedValue)}`, accent: '#10b981' },
      { label: 'Avg days to deliver', value: kp.avgDays ? kp.avgDays.toFixed(1) : '—', hint: `median ${kp.medianDays ? kp.medianDays.toFixed(1) : '—'}`, accent: '#8b5cf6' },
      { label: 'RTO rate', value: pct1(kp.rtoRate), hint: `${num(kp.rtoCount)} of ${num(kp.closed)} finished`, accent: '#f97316' },
      { label: 'Best courier', value: kp.best?.name ?? '—', hint: kp.best ? `${pct1(kp.best.successRate)} success` : `min ${kp.minClosed} finished shipments`, accent: '#06b6d4' },
    ],
  });
  const ranked = [...ps].sort((a, c) => c.shipments - a.shipments);
  const chart = b.add({ id: sid('cs'), kind: 'chart', title: 'Success rate by courier', note: 'delivered ÷ (delivered + RTO)', viz: { kind: 'bars', title: 'Success', format: 'percent', data: ranked.filter((p) => p.delivered + p.rto > 0).slice(0, 10).map((p) => ({ label: p.name, value: p.successRate })) } });
  const table = b.add({
    id: sid('ct'), kind: 'table', title: 'Courier table', wide: true,
    table: { columns: ['Courier', 'Shipments', 'Delivered', 'RTO', 'In transit', 'Success', 'Avg days'], rows: ranked.slice(0, 12).map((p) => [p.name, p.shipments, p.delivered, p.rto, p.inTransit, pct1(p.successRate), p.avgDays ? p.avgDays.toFixed(1) : '—']), align: ['left', 'right', 'right', 'right', 'right', 'right', 'right'] },
  });
  b.say(`${plural(kp.completed, 'delivery', 'deliveries')} were completed ${periodWords(period)}, taking ${kp.avgDays ? kp.avgDays.toFixed(1) : 'an unknown number of'} days on average.`, tiles.id, 0);
  b.say(`The overall RTO rate is ${pct1(kp.rtoRate)}.`, tiles.id, 2);
  if (kp.best) b.say(`Best courier: ${kp.best.name}, with ${pct1(kp.best.successRate)} delivered successfully.`, tiles.id, 3);
  if (kp.worst && kp.worst.name !== kp.best?.name) b.say(`Weakest: ${kp.worst.name} at ${pct1(kp.worst.successRate)} — that's where most returns come from.`, chart.id);
  const fast = [...ps].filter((p) => p.avgDays > 0 && p.delivered >= 5).sort((a, c) => a.avgDays - c.avgDays)[0];
  if (fast) b.say(`Fastest: ${fast.name}, about ${fast.avgDays.toFixed(1)} days door to door.`, table.id);
  return {
    title: 'Courier performance', scope: scopeText(f, period), question,
    headline: kp.best ? `Best: ${kp.best.name} (${pct1(kp.best.successRate)}) · RTO ${pct1(kp.rtoRate)}` : `RTO rate ${pct1(kp.rtoRate)}`,
    sections: b.sections, script: b.script, thoughts: b.thoughts, mood: 'neutral',
    followUps: ['RTO by state', 'How are deliveries right now?', 'COD vs prepaid RTO', 'Average delivery days by courier'],
    open: { page: 'delivery-partners', label: 'Open Delivery Partners', patch: F },
  };
}

/** "How is Blue Dart doing?" — one courier against the rest. */
function courierSpotlight(question: string, period: Period | null, f: Filters): Board {
  const b = new Builder();
  const name = String(f.deliveryPartner);
  const allF = withPeriod({ ...f, deliveryPartner: 'All' } as Filters, period);
  const pg = computePartnerPage(allF);
  const ps = pg.partners.filter((p) => p.name && p.name !== 'Not assigned');
  const me = ps.find((p) => p.name === name);
  b.think(`Understood: how ${name} is doing ${periodWords(period)} — compared with the other couriers.`);
  if (!me) return { title: name, question, sections: [], thoughts: b.thoughts, empty: true, script: [{ text: `I found no shipments with ${name} ${periodWords(period)}.` }], followUps: ['Which courier is best?'] };
  const fair = ps.filter((p) => p.delivered + p.rto >= 5);
  const rankS = [...fair].sort((a, c) => c.successRate - a.successRate);
  const pos = rankS.findIndex((p) => p.name === name);
  const allDone = ps.reduce((a, p) => a + p.delivered + p.rto, 0);
  const allSucc = allDone ? (ps.reduce((a, p) => a + p.delivered, 0) / allDone) * 100 : NaN;
  const withDays = ps.filter((p) => p.avgDays > 0 && p.delivered > 0);
  const allDays = withDays.reduce((a, p) => a + p.avgDays * p.delivered, 0) / Math.max(1, withDays.reduce((a, p) => a + p.delivered, 0));
  const share = (me.shipments / Math.max(1, ps.reduce((a, p) => a + p.shipments, 0))) * 100;
  b.think(`${name}: ${num(me.shipments)} shipments (${share.toFixed(0)}% of all), ${pct1(me.successRate)} success vs ${pct1(allSucc)} for all couriers${pos >= 0 ? `, #${pos + 1} of ${rankS.length}` : ''}.`);
  const tiles = b.add({
    id: sid('cs1'), kind: 'kpis', cols: 4, title: name,
    items: [
      { label: 'Shipments', value: num(me.shipments), hint: `${share.toFixed(0)}% of all shipments`, accent: '#3987e5' },
      { label: 'Success rate', value: pct1(me.successRate), delta: Number.isFinite(allSucc) ? `${me.successRate >= allSucc ? '▲' : '▼'} ${Math.abs(me.successRate - allSucc).toFixed(1)} pts vs all` : undefined, deltaTone: me.successRate >= allSucc ? 'good' : 'bad', hint: `${num(me.delivered)} delivered · ${num(me.rto)} RTO`, accent: '#10b981' },
      { label: 'Avg days to deliver', value: me.avgDays ? me.avgDays.toFixed(1) : '—', delta: me.avgDays && allDays ? `${me.avgDays <= allDays ? '▼' : '▲'} ${Math.abs(me.avgDays - allDays).toFixed(1)} days vs all` : undefined, deltaTone: me.avgDays && allDays ? (me.avgDays <= allDays ? 'good' : 'bad') : undefined, accent: '#8b5cf6' },
      { label: 'Rank by success', value: pos >= 0 ? `#${pos + 1} of ${rankS.length}` : '—', hint: pos < 0 ? 'fewer than 5 finished shipments' : 'couriers with 5+ finished', accent: '#c27a12' },
    ],
  });
  const meters = b.add({
    id: sid('cs2'), kind: 'chart', title: `${name} vs all couriers`,
    viz: { kind: 'meter', title: 'vs all', items: [
      { label: 'Success rate', value: me.successRate, benchmark: Number.isFinite(allSucc) ? allSucc : undefined, benchLabel: 'all couriers', goodHigh: true },
      { label: 'Share of shipments', value: share },
    ].filter((x) => Number.isFinite(x.value)) },
  });
  const bars = fair.length > 1 ? b.add({
    id: sid('cs3'), kind: 'chart', title: 'Success rate — every courier', note: `${name} in gold`,
    viz: { kind: 'bars', title: 'Success', format: 'percent', data: rankS.map((p) => ({ label: p.name, value: p.successRate })), highlight: pos >= 0 ? [pos] : undefined },
  }) : null;
  // where this courier fails most
  const rtoStates = rank('rto', 'state', f, period).slice(0, 8);
  const st = rtoStates.length ? b.add({ id: sid('cs4'), kind: 'chart', title: `Where ${name} RTOs happen`, viz: { kind: 'bars', title: 'RTO', format: 'number', data: rtoStates.map((r) => ({ label: r.label, value: r.v })), highlight: [0], share: true } }) : null;
  const verdict = !Number.isFinite(allSucc) || me.delivered + me.rto < 5 ? 'too few finished shipments to judge yet'
    : me.successRate >= allSucc + 5 ? 'better than average' : me.successRate <= allSucc - 5 ? 'worse than average' : 'about average';
  b.say(`${name} carried ${plural(me.shipments, 'shipment')} ${periodWords(period)} — ${share.toFixed(0)}% of all.`, tiles.id, 0);
  b.say(`Verdict: ${verdict}. ${num(me.delivered)} delivered and ${num(me.rto)} RTO, a ${pct1(me.successRate)} success rate against ${pct1(allSucc)} for all couriers${pos >= 0 ? ` — #${pos + 1} of ${rankS.length}` : ''}.`, tiles.id, 1);
  if (me.avgDays && allDays) b.say(`It takes ${me.avgDays.toFixed(1)} days to deliver, ${me.avgDays <= allDays ? 'faster' : 'slower'} than the ${allDays.toFixed(1)}-day average.`, tiles.id, 2);
  if (bars && rankS[0] && rankS[0].name !== name) b.say(`The best is ${rankS[0].name} at ${pct1(rankS[0].successRate)}.`, bars.id, 0);
  if (st && rtoStates[0]) b.say(`Most of its RTOs are in ${rtoStates[0].label} (${rtoStates[0].v})${rtoStates[1] ? ` and ${rtoStates[1].label} (${rtoStates[1].v})` : ''}.`, st.id, 0);
  if (me.inTransit) b.say(`${plural(me.inTransit, 'shipment')} ${me.inTransit === 1 ? 'is' : 'are'} with ${name} right now.`, tiles.id, 0);
  void meters;
  return {
    title: `${name}: how it's doing`, scope: scopeText({ ...f, deliveryPartner: 'All' } as Filters, period), question,
    headline: `${pct1(me.successRate)} success · ${verdict}${pos >= 0 ? ` · #${pos + 1} of ${rankS.length}` : ''}`,
    sections: b.sections, script: b.script, thoughts: b.thoughts,
    mood: verdict.startsWith('better') ? 'good' : verdict.startsWith('worse') ? 'bad' : 'neutral', pose: 'explain',
    followUps: ['Which courier is best?', `RTO by state for ${name}`, 'How are deliveries right now?'],
    open: { page: 'delivery-partners', label: 'Open Delivery Partners', patch: withPeriod(f, period) },
  };
}

// ---------------------------------------------------------------------------
//  4. Teams (MailDesk)
// ---------------------------------------------------------------------------

/** Each team's own page. */
const TEAM_PAGE: Record<string, PageKey> = { Ecommerce: 'team-ecommerce', CRM: 'team-crm', Inventory: 'team-inventory', Marketplace: 'team-marketplace' };

export function teamReport(question: string, period: Period | null, f: Filters, team?: string, who = false): Board {
  const b = new Builder();
  const mg = getMailDeskNow();
  const F = withPeriod(BASE, period);
  b.think(`Understood: team performance${team ? ` of the ${team} team` : ''} ${periodWords(period)}.`);
  if (!mg) {
    return { title: 'Team performance', question, sections: [], thoughts: b.thoughts, script: [{ text: "The team mail data (MailDesk) is still loading or isn't connected — try again in a moment, or open one of the team pages." }], followUps: ['Open the CRM team page'], empty: true };
  }
  if (!mg.mails.length) {
    return { title: 'Team performance', question, sections: [], thoughts: b.thoughts, script: [{ text: "MailDesk isn't connected yet, so I can't see the team mails. Add MAILDESK_DB to files\\.env and restart the dashboard." }], followUps: [], empty: true };
  }
  const a = analyseTeams(mg.mails, F, period && period.start && daysBetween(period.start, period.end) > 62 ? 'week' : 'day', team ?? 'All');
  b.think(`Read ${plural(a.periodMails.length, 'mail')} done in MailDesk in that period.`);
  const tiles = b.add({
    id: sid('tt'), kind: 'kpis', cols: Math.min(5, a.teams.length + 1) as 2 | 3 | 4 | 5, title: 'Mails done',
    items: [
      { label: team ? `${team} mails` : 'All teams', value: num(team ? (a.teams.find((t) => t.team === team)?.period ?? 0) : a.teams.reduce((s, t) => s + t.period, 0)), hint: `till date ${num(team ? (a.teams.find((t) => t.team === team)?.tillDate ?? 0) : a.teams.reduce((s, t) => s + t.tillDate, 0))}`, accent: '#6366f1' },
      ...a.teams.filter((t) => !team || t.team === team).map((t) => ({ label: t.team, value: num(t.period), hint: `${t.sent} sent · ${t.drafts} drafts · till date ${num(t.tillDate)}` })),
    ],
  });
  const crmData = [
    { label: 'Confirmed', value: a.crm.confirmed, color: '#10b981' },
    { label: 'Cancelled', value: a.crm.cancelled, color: '#f43f5e' },
    { label: 'Replacement', value: a.crm.replacement, color: '#f59e0b' },
  ].filter((x) => x.value);
  const crm = crmData.length ? b.add({ id: sid('crm'), kind: 'chart', title: 'CRM confirmations', viz: { kind: 'donut', title: 'CRM', format: 'number', data: crmData } }) : null;
  const series = a.series.keys.length ? b.add({
    id: sid('ts'), kind: 'chart', title: 'Mails per day', wide: true,
    viz: { kind: 'columns', title: 'Mails', format: 'number', data: a.series.labels.map((l, i) => ({ label: l, value: a.series.teams.reduce((s, t) => s + (a.series.values[t]?.[i] ?? 0), 0) })) },
  }) : null;
  const g = Object.fromEntries(a.gaps.map((x) => [x.key, x]));
  const gaps = b.add({
    id: sid('gap'), kind: 'kpis', cols: 4, title: 'Average days between steps',
    items: [
      { label: 'Order → new order mail', value: g.order_ecom?.avg != null ? `${g.order_ecom.avg.toFixed(1)} d` : '—', hint: `${g.order_ecom?.count ?? 0} orders` },
      { label: 'Mail → CRM confirmation', value: g.ecom_crm?.avg != null ? `${g.ecom_crm.avg.toFixed(1)} d` : '—', hint: `${g.ecom_crm?.count ?? 0} orders` },
      { label: 'CRM → QC & dispatch', value: g.crm_inv?.avg != null ? `${g.crm_inv.avg.toFixed(1)} d` : '—', hint: `${g.crm_inv?.count ?? 0} orders` },
      { label: 'Order → delivered', value: g.order_delivered?.avg != null ? `${g.order_delivered.avg.toFixed(1)} d` : '—', hint: `${g.order_delivered?.count ?? 0} orders` },
    ],
  });
  const people = a.employees.filter((e) => e.period).slice(0, 8);
  const ppl = people.length ? b.add({
    id: sid('ppl'), kind: 'table', title: 'Mails by person',
    table: { columns: ['Person', 'Team', 'Mails', 'Sent', 'Drafts', 'Per day'], rows: people.map((e) => [e.employee, e.teams.join(', '), e.period, e.sent, e.drafts, e.perDay.toFixed(1)]), align: ['left', 'left', 'right', 'right', 'right', 'right'] },
  }) : null;
  const q = a.queues;
  const queue = b.add({
    id: sid('q'), kind: 'list', title: 'Still waiting for the next team',
    items: [
      { text: `${q.crm.length} orders waiting for CRM confirmation`, tone: q.crm.length ? 'bad' : 'good', ask: 'orders waiting for crm' },
      { text: `${q.inventory.length} confirmed orders waiting for QC & dispatch`, tone: q.inventory.length ? 'bad' : 'good' },
      { text: `${q.delivery.length} dispatched orders without a delivery update`, tone: q.delivery.length ? 'info' : 'good' },
    ],
  });
  const total = team ? (a.teams.find((t) => t.team === team)?.period ?? 0) : a.teams.reduce((s, t) => s + t.period, 0);
  b.say(`${team ? `The ${team} team` : 'The teams'} did ${plural(total, 'mail')} ${periodWords(period)}.`, tiles.id, 0);
  a.teams.filter((t) => !team || t.team === team).forEach((t, i) => b.say(`${t.team}: ${num(t.period)}${t.drafts ? `, of which ${num(t.drafts)} still drafts` : ''}.`, tiles.id, i + 1));
  if (crm) b.say(`CRM confirmed ${plural(a.crm.confirmed, 'order')} and cancelled ${num(a.crm.cancelled)}${a.crm.replacement ? `; ${num(a.crm.replacement)} need a replacement` : ''}.`, crm.id);
  if (g.ecom_crm?.avg != null) b.say(`From the new order mail to the CRM confirmation takes ${g.ecom_crm.avg.toFixed(1)} days on average${g.crm_inv?.avg != null ? `, and CRM to dispatch ${g.crm_inv.avg.toFixed(1)} days` : ''}.`, gaps.id, 1);
  if (people[0] && ppl) {
    const line = { text: `Most active: ${people[0].employee} with ${plural(people[0].period, 'mail')}${people[1] ? `, then ${people[1].employee} with ${num(people[1].period)}` : ''}.`, focus: ppl.id, item: 0 };
    if (who) b.script.unshift(line); else b.script.push(line);
  }
  b.say(`${q.crm.length + q.inventory.length} orders are waiting for CRM or dispatch right now.`, queue.id);
  if (series) void series;
  return {
    title: team ? `${team} team` : 'Team performance', scope: periodTitle(period), question,
    headline: `${num(total)} mails · CRM ${num(a.crm.confirmed)} confirmed / ${num(a.crm.cancelled)} cancelled`,
    sections: b.sections, script: b.script, thoughts: b.thoughts, mood: 'neutral',
    followUps: ['How is the CRM team doing?', 'Who sent the most mails this month?', 'Average days from order to dispatch', 'Team mails last week'],
    open: TEAM_PAGE[team ?? ''] ? { page: TEAM_PAGE[team ?? ''], label: `Open ${team} team page`, patch: F } : undefined,
  };
}

// ---------------------------------------------------------------------------
//  5. One order — "where is order 1720?"
// ---------------------------------------------------------------------------

export function findOrder(ref: string): Order | undefined {
  const r = ref.trim().replace(/^#/, '');
  return getOrderById(r) ?? searchOrders(r, 1)[0]?.order;
}

export function orderReport(question: string, ref: string): Board {
  const b = new Builder();
  const o = findOrder(ref);
  b.think(`Understood: look up order ${ref}.`);
  if (!o) {
    return {
      title: `Order ${ref}`, question, sections: [], thoughts: [...b.thoughts, 'Searched order IDs, AWB numbers and replaced order IDs — no match.'], empty: true,
      script: [{ text: `I couldn't find order ${ref} in the online orders. Check the number, or it may be a new order not loaded yet.` }],
      followUps: ['Show today’s orders', 'Pending orders'],
    };
  }
  b.think(`Found it${o.id !== ref.replace(/^#/, '') ? ` (matched ${o.id})` : ''}: ${o.customer}, ${money(o.value)}.`);
  const st = trackStage(o);
  const mails = mailsForOrder(o.id);
  if (mails.length) b.think(`Read ${plural(mails.length, 'team mail')} for it in MailDesk.`);
  const card = b.add({ id: sid('ord'), kind: 'order', orderId: o.id, wide: true });
  const j = journeyOf(mails);
  const products = getOrderProducts(o.id);
  const steps: { text: string; tone?: 'good' | 'bad' | 'info' }[] = [];
  steps.push({ text: `Ordered on ${prettyDay(placed(o))} — ${money(o.value)}, ${o.paymentMode}`, tone: 'info' });
  if (j.ecommerce) steps.push({ text: `New order mail by ${j.ecommerce.employee} on ${prettyDay(ymd(j.ecommerce.at))}`, tone: 'info' });
  const crmSent = crmSentMail(mails);
  if (crmSent) steps.push({ text: `CRM confirmation: mail sent on ${prettyDay(crmSent.day)} by ${crmSent.employee}${crmOutcome(crmSent) !== 'confirmed' ? ` — ${CRM_OUTCOME_LABEL[crmOutcome(crmSent)]}` : ''}${crmSent.reason ? ` — ${crmSent.reason}` : ''}`, tone: crmOutcome(crmSent) === 'cancelled' ? 'bad' : 'good' });
  else if (j.crm) steps.push({ text: `CRM confirmation: mail drafted on ${prettyDay(j.crm.day)}, not sent yet`, tone: 'info' });
  if (j.inventory) steps.push({ text: `QC ${tc(j.inventory.qc ?? '')}${j.inventory.dispatchDate ? ` · dispatched from our side on ${prettyDay(j.inventory.dispatchDate)}` : ''}${j.inventory.dispatchStatus ? ` (${tc(j.inventory.dispatchStatus)})` : ''}`, tone: (j.inventory.qc ?? '').startsWith('FAIL') ? 'bad' : 'good' });
  if (o.details?.dispatchedDate) steps.push({ text: `Dispatched on ${prettyDay(o.details.dispatchedDate.slice(0, 10))}`, tone: 'info' });
  if (o.deliveredDate) steps.push({ text: `${o.status === 'delivered' ? 'Delivered' : o.status === 'rto' ? 'RTO' : o.status === 'cancelled' ? 'Cancelled' : 'Closed'} on ${prettyDay(o.deliveredDate.slice(0, 10))}${o.deliveryDays ? ` — ${o.deliveryDays} days after ordering` : ''}`, tone: o.status === 'delivered' ? 'good' : 'bad' });
  if (j.delivered) steps.push({ text: `Delivery update mail: ${tc(j.delivered.deliveryStatus ?? '')}${j.delivered.rtoStatus ? ` · ${j.delivered.rtoStatus}` : ''}${j.delivered.reason ? ` — ${j.delivered.reason}` : ''}`, tone: (j.delivered.deliveryStatus ?? '').startsWith('NOT') ? 'bad' : 'good' });
  const journey = b.add({ id: sid('jr'), kind: 'list', title: 'Journey', items: steps });
  const prod = products.length ? b.add({
    id: sid('op'), kind: 'table', title: `Products (${products.length})`,
    table: { columns: ['Product', 'SKU', 'Qty', 'Amount'], rows: products.map((p) => [p.onlineTitle || p.name, p.sku, p.qty, money(p.amount)]), align: ['left', 'left', 'right', 'right'] },
  }) : null;
  const where = st.failed ? st.failLabel : o.status === 'delivered' ? 'delivered' : TRACK_STEPS[st.step].toLowerCase();
  b.say(`Order ${o.id} is from ${o.customer} in ${o.city}, ${money(o.value)} ${o.paymentMode === 'COD' ? 'cash on delivery' : 'prepaid'}, placed ${prettyDay(placed(o))}.`, card.id);
  b.say(o.status === 'delivered'
    ? `It was delivered on ${o.deliveredDate ? prettyDay(o.deliveredDate.slice(0, 10)) : 'an unknown date'}${o.deliveryDays ? `, ${o.deliveryDays} days after ordering` : ''}.`
    : st.failed ? `${o.status === 'cancelled' ? 'It was cancelled' : o.status === 'rto' ? 'It went RTO' : 'It was returned'}${o.deliveredDate ? ` on ${prettyDay(o.deliveredDate.slice(0, 10))}` : ''}${o.status === 'rto' ? (isRtoOnTheWay(o) ? ' and is on the way back to us' : ' and is back at the warehouse') : ''}${o.details?.reason ? ` — ${o.details.reason}` : ''}.`
    : `Right now it's ${where}${o.status === 'in_transit' ? ` with ${o.deliveryPartner}, ${ageDays(o)} days since ordering` : ''}.`, card.id);
  if (o.status === 'in_transit') {
    // is it stuck? compare with how long this courier usually takes
    const done = getFilteredOrders(BASE).filter((x) => x.status === 'delivered' && x.deliveryPartner === o.deliveryPartner && x.deliveryDays && x.deliveryDays > 0).map((x) => x.deliveryDays as number).sort((a, c) => a - c);
    const typ = done.length >= 5 ? done[Math.floor(done.length / 2)] : null;
    const age = ageDays(o);
    if (typ && age > Math.max(10, typ * 2)) {
      b.say(`That's far longer than usual — ${o.deliveryPartner} normally delivers in about ${plural(typ, 'day')}. It's worth chasing: it may be lost, or the status hasn't been updated.`, card.id);
      steps.push({ text: `⚠ ${age} days in transit vs a usual ${typ} with ${o.deliveryPartner} — chase the courier`, tone: 'bad' });
    }
  }
  if (crmSent || j.inventory) b.say(`${crmSent ? `CRM ${crmOutcome(crmSent) === 'confirmed' ? 'confirmed' : CRM_OUTCOME_LABEL[crmOutcome(crmSent)].toLowerCase()} it on ${shortDay(crmSent.day)}` : ''}${crmSent && j.inventory ? ', and ' : ''}${j.inventory?.dispatchDate ? `it was dispatched from our side on ${shortDay(j.inventory.dispatchDate)}` : j.inventory ? `inventory did QC on ${shortDay(ymd(j.inventory.at))}` : ''}.`, journey.id);
  if (prod) b.say(`It has ${plural(products.reduce((s, p) => s + p.qty, 0), 'piece')}: ${products.slice(0, 2).map((p) => p.onlineTitle || p.name).join(' and ')}${products.length > 2 ? ' and more' : ''}.`, prod.id);
  return {
    title: `Order ${o.id}`, scope: `${o.customer} · ${o.city}`, question,
    headline: `${o.id} · ${where} · ${money(o.value)}`,
    sections: b.sections, script: b.script, thoughts: b.thoughts,
    mood: o.status === 'delivered' ? 'good' : st.failed || steps.some((x) => x.text.startsWith('⚠')) ? 'bad' : 'neutral', pose: 'explain',
    followUps: [`Other orders from ${o.city}`, 'How are deliveries?', `RTO with ${o.deliveryPartner}`],
    open: { page: 'delivery', label: 'Open full order', patch: { orderId: o.id } as Partial<Filters> },
  };
}

// ---------------------------------------------------------------------------
//  6. Products — "what's selling?"
// ---------------------------------------------------------------------------

export function productReport(question: string, period: Period | null, f: Filters): Board {
  const b = new Builder();
  b.think(`Understood: product performance ${periodWords(period)}.`);
  const byRev = rank('revenue', 'product', f, period);
  const byUnits = rank('units', 'product', f, period);
  const cats = rank('revenue', 'category', f, period).slice(0, 8);
  const cols = rank('revenue', 'collection', f, period).slice(0, 8);
  const brands = rank('revenue', 'brand', f, period).slice(0, 6);
  const units = measure('units', f, period).v;
  const prodRev = byRev.reduce((s, p) => s + p.v, 0);
  b.think(`Ranked ${plural(byRev.length, 'product')} by revenue and by pieces sold (cancelled, RTO and returns left out).`);
  if (!byRev.length) return { title: 'Products', question, sections: [], thoughts: b.thoughts, empty: true, script: [{ text: `No product sales ${periodWords(period)}.` }], followUps: ['Products this month'] };
  const tiles = b.add({
    id: sid('pk'), kind: 'kpis', cols: 4, title: 'Products',
    items: [
      { label: 'Pieces sold', value: num(units), accent: '#ec4899' },
      { label: 'Product revenue', value: moneyC(prodRev), accent: '#f0a94b' },
      { label: 'Different products', value: num(byRev.length), accent: '#8b5cf6' },
      { label: 'Top category', value: cats[0]?.label ?? '—', hint: cats[0] ? moneyC(cats[0].v) : undefined, accent: '#06b6d4' },
    ],
  });
  const top = b.add({
    id: sid('pt'), kind: 'table', title: 'Top 10 products', note: 'by revenue', wide: true,
    table: { columns: ['#', 'Product', 'Revenue', 'Pieces', 'Orders'], rows: byRev.slice(0, 10).map((p, i) => [i + 1, p.label, moneyC(p.v), byUnits.find((u) => u.label === p.label)?.v ?? '—', p.orders]), align: ['right', 'left', 'right', 'right', 'right'] },
  });
  const catSec = b.add({ id: sid('pc'), kind: 'chart', title: 'Revenue by category', viz: { kind: 'donut', title: 'Category', format: 'currency', data: cats.map((c) => ({ label: c.label, value: c.v })) } });
  const colSec = cols.length ? b.add({ id: sid('pl'), kind: 'chart', title: 'Top collections', viz: { kind: 'bars', title: 'Collection', format: 'currency', data: cols.map((c) => ({ label: c.label, value: c.v })) } }) : null;
  const brSec = brands.length > 1 ? b.add({ id: sid('pb'), kind: 'chart', title: 'By brand', viz: { kind: 'bars', title: 'Brand', format: 'currency', data: brands.map((c) => ({ label: c.label, value: c.v })) } }) : null;
  b.say(`${cap(periodWords(period))} you sold ${plural(units, 'piece')} across ${plural(byRev.length, 'product')}.`, tiles.id, 0);
  b.say(`Best seller is ${byRev[0].label} with ${moneyC(byRev[0].v)}${byRev[1] ? `, then ${byRev[1].label}` : ''}.`, top.id, 0);
  const mostUnits = byUnits[0];
  if (mostUnits && mostUnits.label !== byRev[0].label) b.say(`By pieces, ${mostUnits.label} sold the most: ${num(mostUnits.v)}.`, top.id);
  if (cats[0]) b.say(`${cats[0].label} is the top category with ${pct1((cats[0].v / Math.max(1, cats.reduce((s, c) => s + c.v, 0))) * 100)} of category revenue.`, catSec.id);
  if (colSec && cols[0]) b.say(`Leading collection: ${cols[0].label}.`, colSec.id);
  if (brSec && brands[0]) b.say(`By brand, ${brands[0].label} leads.`, brSec.id);
  return {
    title: 'Product performance', scope: scopeText(f, period), question, headline: `Best seller: ${byRev[0].label} (${moneyC(byRev[0].v)})`,
    sections: b.sections, script: b.script, thoughts: b.thoughts, pose: 'jewellery', mood: 'good',
    followUps: ['Top 5 products by pieces', 'Which category grew the most?', 'Revenue by collection this month', 'Products with the most RTO'],
    open: { page: 'overview', label: 'Open on Overview', patch: withPeriod(f, period) },
  };
}

// ---------------------------------------------------------------------------
//  7. Where orders come from
// ---------------------------------------------------------------------------

export function geoReport(question: string, period: Period | null, f: Filters): Board {
  const b = new Builder();
  b.think(`Understood: orders by location ${periodWords(period)}.`);
  const states = rank('orders', 'state', f, period).filter((s) => s.label !== 'Unknown');
  const stRev = new Map(rank('revenue', 'state', f, period).map((s) => [s.label, s.v]));
  const cities = rank('orders', 'city', f, period).filter((s) => s.label !== 'Unknown').slice(0, 10);
  const rtoR = rank('rto_rate', 'state', f, period);
  const fin = new Map(rank('delivered', 'state', f, period).map((s) => [s.label, s.v]));
  const rtoN = new Map(rank('rto', 'state', f, period).map((s) => [s.label, s.v]));
  const risky = rtoR.filter((s) => (fin.get(s.label) ?? 0) + (rtoN.get(s.label) ?? 0) >= 5).sort((a, c) => c.v - a.v).slice(0, 6);
  b.think(`Grouped orders into ${plural(states.length, 'state')} and ${plural(cities.length, 'top city', 'top cities')}; checked RTO rate per state.`);
  if (!states.length) return { title: 'Locations', question, sections: [], thoughts: b.thoughts, empty: true, script: [{ text: `No orders ${periodWords(period)}.` }], followUps: [] };
  const tot = states.reduce((s, x) => s + x.v, 0);
  const st = b.add({ id: sid('gs'), kind: 'chart', title: 'Orders by state', viz: { kind: 'bars', title: 'State', format: 'number', data: states.slice(0, 10).map((s) => ({ label: s.label, value: s.v })) } });
  const ct = b.add({ id: sid('gc'), kind: 'table', title: 'Top cities', table: { columns: ['#', 'City', 'Orders'], rows: cities.map((c, i) => [i + 1, c.label, c.v]), align: ['right', 'left', 'right'] } });
  const rk = risky.length ? b.add({ id: sid('gr'), kind: 'chart', title: 'Highest RTO rate (states with 5+ finished shipments)', viz: { kind: 'bars', title: 'RTO rate', format: 'percent', data: risky.map((s) => ({ label: s.label, value: s.v })) } }) : null;
  b.say(`${states[0].label} sends the most orders: ${num(states[0].v)}, that's ${pct1((states[0].v / tot) * 100)} of all${stRev.get(states[0].label) ? `, worth ${moneyC(stRev.get(states[0].label)!)}` : ''}.`, st.id, 0);
  if (states[1]) b.say(`Next are ${states[1].label}${states[2] ? ` and ${states[2].label}` : ''}.`, st.id, 1);
  if (cities[0]) b.say(`The top city is ${cities[0].label} with ${num(cities[0].v)} orders.`, ct.id, 0);
  if (rk && risky[0]) b.say(`Watch ${risky[0].label}: its RTO rate is ${pct1(risky[0].v)}.`, rk.id, 0);
  return {
    title: 'Where orders come from', scope: scopeText(f, period), question, headline: `Top: ${states[0].label} (${num(states[0].v)}) · ${cities[0]?.label ?? ''}`,
    sections: b.sections, script: b.script, thoughts: b.thoughts,
    followUps: [`Show only ${states[0].label}`, 'RTO rate by state', 'Top cities by revenue', 'Compare Mumbai and Delhi'],
    open: { page: 'overview', label: 'See the India map', patch: withPeriod(f, period) },
  };
}

// ---------------------------------------------------------------------------
//  8. COD vs Prepaid
// ---------------------------------------------------------------------------

export function paymentReport(question: string, period: Period | null, f: Filters): Board {
  const b = new Builder();
  b.think(`Understood: COD vs prepaid ${periodWords(period)}.`);
  const modes = ['COD', 'Prepaid'].map((m) => {
    const ff = { ...f, paymentMode: m } as Filters;
    return { m, orders: measure('orders', ff, period).v, revenue: measure('revenue', ff, period).v, rto: measure('rto_rate', ff, period).v, aov: measure('aov', ff, period).v, cancel: measure('cancel_rate', ff, period).v };
  });
  const tot = modes.reduce((s, x) => s + x.orders, 0);
  b.think('Counted orders, revenue, RTO rate and cancellation rate for each payment mode.');
  if (!tot) return { title: 'Payments', question, sections: [], thoughts: b.thoughts, empty: true, script: [{ text: `No orders ${periodWords(period)}.` }], followUps: [] };
  const [cod, pre] = modes;
  const tiles = b.add({
    id: sid('pm'), kind: 'kpis', cols: 4, title: 'Payment mode',
    items: [
      { label: 'COD orders', value: num(cod.orders), hint: `${pct1((cod.orders / tot) * 100)} · ${moneyC(cod.revenue)}`, accent: '#f59e0b' },
      { label: 'Prepaid orders', value: num(pre.orders), hint: `${pct1((pre.orders / tot) * 100)} · ${moneyC(pre.revenue)}`, accent: '#10b981' },
      { label: 'RTO rate COD', value: Number.isFinite(cod.rto) ? pct1(cod.rto) : '—', accent: '#f97316' },
      { label: 'RTO rate Prepaid', value: Number.isFinite(pre.rto) ? pct1(pre.rto) : '—', accent: '#06b6d4' },
    ],
  });
  const dn = b.add({ id: sid('pd'), kind: 'chart', title: 'Orders by payment', viz: { kind: 'donut', title: 'Payment', format: 'number', data: [{ label: 'Prepaid', value: pre.orders, color: '#10b981' }, { label: 'COD', value: cod.orders, color: '#f59e0b' }] } });
  const tb = b.add({ id: sid('pt'), kind: 'table', title: 'Side by side', table: { columns: ['', 'COD', 'Prepaid'], rows: [['Orders', num(cod.orders), num(pre.orders)], ['Revenue', moneyC(cod.revenue), moneyC(pre.revenue)], ['Avg order', Number.isFinite(cod.aov) ? moneyC(cod.aov) : '—', Number.isFinite(pre.aov) ? moneyC(pre.aov) : '—'], ['RTO rate', Number.isFinite(cod.rto) ? pct1(cod.rto) : '—', Number.isFinite(pre.rto) ? pct1(pre.rto) : '—'], ['Cancel rate', Number.isFinite(cod.cancel) ? pct1(cod.cancel) : '—', Number.isFinite(pre.cancel) ? pct1(pre.cancel) : '—']], align: ['left', 'right', 'right'] } });
  b.say(`${pct1((cod.orders / tot) * 100)} of orders were COD and ${pct1((pre.orders / tot) * 100)} prepaid.`, dn.id);
  if (Number.isFinite(cod.rto) && Number.isFinite(pre.rto)) {
    const how = cod.rto > pre.rto * 1.5 ? 'comes back far more often' : cod.rto > pre.rto ? 'comes back a bit more often' : 'comes back less often';
    b.say(`COD ${how}: RTO rate ${pct1(cod.rto)} versus ${pct1(pre.rto)} for prepaid.`, tiles.id, 2);
  }
  b.say(`Average order: COD ${Number.isFinite(cod.aov) ? moneyC(cod.aov) : '—'}, prepaid ${Number.isFinite(pre.aov) ? moneyC(pre.aov) : '—'}.`, tb.id);
  return {
    title: 'COD vs Prepaid', scope: scopeText(f, period), question, headline: `COD ${pct1((cod.orders / tot) * 100)} · RTO COD ${Number.isFinite(cod.rto) ? pct1(cod.rto) : '—'}`,
    sections: b.sections, script: b.script, thoughts: b.thoughts,
    followUps: ['RTO by state for COD', 'COD share by month', 'Which courier has the most COD RTO?'],
    open: { page: 'overview', label: 'Open on Overview', patch: withPeriod(f, period) },
  };
}

// ---------------------------------------------------------------------------
//  9. Stores (Odoo)
// ---------------------------------------------------------------------------

export function storeReport(question: string, period: Period | null): Board {
  const b = new Builder();
  b.think(`Understood: store (Odoo) sales ${periodWords(period)}.`);
  const bills0 = getStoreBills();
  const lastBill = bills0.filter((x) => x.confirmed && x.date).map((x) => x.date).sort().pop() ?? null;
  const fx = latestIfEmpty(period, lastBill);
  if (fx.note) { period = fx.period; b.think('No store bills for that date yet — used the latest store day.'); }
  const F = withPeriod(BASE, period);
  const stats = computeStoreStats(F);
  const prevP = period ? previousPeriod(period) : null;
  const prev = prevP ? computeStoreStats(withPeriod(BASE, prevP)) : [];
  const bills = getStoreBills();
  if (!bills.length) return { title: 'Stores', question, sections: [], thoughts: b.thoughts, empty: true, script: [{ text: "I don't have store (Odoo) data loaded. The Store Dashboard page has its own detailed view." }], followUps: ['Open the store dashboard'] };
  const rev = stats.reduce((s, x) => s + x.revenue, 0), n = stats.reduce((s, x) => s + x.orders, 0);
  const prevRev = prev.reduce((s, x) => s + x.revenue, 0);
  const c = change(rev, prevP ? prevRev : null, vsLabel(prevP), true, true);
  b.think(`Added up ${plural(n, 'confirmed bill')} across ${plural(stats.length, 'store')}.`);
  const tiles = b.add({
    id: sid('sk'), kind: 'kpis', cols: 3, title: 'Stores',
    items: [
      { label: 'Store revenue', value: moneyC(rev), delta: c.chip, deltaTone: c.tone, accent: '#14b8a6' },
      { label: 'Bills', value: num(n), accent: '#8b5cf6' },
      { label: 'Avg bill', value: n ? moneyC(rev / n) : '—', accent: '#f0a94b' },
    ],
  });
  const end = period && period.start ? period.end : todayYmd();
  const start = period && period.start && daysBetween(period.start, period.end) > 13 ? period.start : addDays(end, -13);
  const days: string[] = [];
  for (let d = start; d <= end && days.length < 120; d = addDays(d, 1)) days.push(d);
  const per = new Map<string, number>();
  for (const bl of bills) if (bl.confirmed && bl.date >= start && bl.date <= end) per.set(bl.date, (per.get(bl.date) ?? 0) + bl.net);
  const trend = b.add({ id: sid('st'), kind: 'chart', title: 'Store revenue by day', wide: true, viz: { kind: 'columns', title: 'Store', format: 'currency', data: days.map((d) => ({ label: shortDay(d), value: per.get(d) ?? 0 })), highlight: period && period.start === period.end ? days.indexOf(period.start) : undefined } });
  const byStore = stats.length > 1 ? b.add({ id: sid('ss'), kind: 'chart', title: 'By store', viz: { kind: 'bars', title: 'Store', format: 'currency', data: stats.map((s) => ({ label: s.name, value: s.revenue })) } }) : null;
  if (fx.note) b.say(fx.note.replace('Nothing is loaded', 'No store bills are loaded'));
  b.say(`Stores billed ${moneyC(rev)} from ${plural(n, 'bill')} ${periodWords(period)}${c.words ? `, ${c.words}` : ''}.`, tiles.id, 0);
  if (n) b.say(`That's an average bill of ${moneyC(rev / n)}.`, tiles.id, 2);
  if (byStore && stats[0]) b.say(`${stats[0].name} leads with ${moneyC(stats[0].revenue)}.`, byStore.id, 0);
  b.say('Here is the day-by-day picture.', trend.id);
  return {
    title: 'Store sales', scope: periodTitle(period), question, headline: `${moneyC(rev)} · ${num(n)} bills`,
    sections: b.sections, script: b.script, thoughts: b.thoughts,
    followUps: ['Store sales last month', 'Online vs store this month', 'How was yesterday’s business?'],
    open: { page: 'store-overview', label: 'Open Store Dashboard' },
  };
}

// ---------------------------------------------------------------------------
//  10. Best / worst days
// ---------------------------------------------------------------------------

export function bestDays(question: string, period: Period | null, f: Filters, worst = false): Board {
  const b = new Builder();
  const P = period && period.start ? period : { start: addDays(latestDataDay() ?? todayYmd(), -89), end: latestDataDay() ?? todayYmd(), label: 'Last 90 days of data' };
  b.think(`Understood: ${worst ? 'slowest' : 'best'} days ${periodWords(P)}.`);
  const s = daily(P.end, Math.min(366, daysBetween(P.start, P.end)), f);
  const rows = s.days.map((d, i) => ({ d, r: s.revenue[i], o: s.orders[i] })).filter((x) => worst || x.r > 0);
  const sorted = [...rows].sort((a, c) => (worst ? a.r - c.r : c.r - a.r)).slice(0, 7);
  const wd = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const byWd = wd.map((w, i) => {
    const xs = rows.filter((x) => (parseYmd(x.d).getDay() + 6) % 7 === i);
    return { label: w, value: xs.length ? xs.reduce((a, x) => a + x.r, 0) / xs.length : 0 };
  });
  const bestWd = [...byWd].sort((a, c) => c.value - a.value)[0];
  if (!rows.length) return { title: worst ? 'Slowest days' : 'Best days', question, sections: [], thoughts: b.thoughts, empty: true, script: [{ text: `No sales ${periodWords(P)} to rank.` }], followUps: ['Best days in the last 90 days'] };
  const tb = b.add({ id: sid('bd'), kind: 'table', title: worst ? 'Slowest days' : 'Best days', table: { columns: ['#', 'Day', 'Revenue', 'Orders'], rows: sorted.map((x, i) => [i + 1, `${prettyDay(x.d)} (${wd[(parseYmd(x.d).getDay() + 6) % 7]})`, moneyC(x.r), x.o]), align: ['right', 'left', 'right', 'right'] } });
  const wdc = b.add({ id: sid('bw'), kind: 'chart', title: 'Average revenue by weekday', viz: { kind: 'columns', title: 'Weekday', format: 'currency', data: byWd, highlight: byWd.indexOf(bestWd) } });
  if (sorted[0]) b.say(`Your ${worst ? 'slowest' : 'best'} day was ${prettyDay(sorted[0].d)} with ${moneyC(sorted[0].r)} from ${plural(sorted[0].o, 'order')}.`, tb.id, 0);
  if (sorted[1]) b.say(`Then ${prettyDay(sorted[1].d)} at ${moneyC(sorted[1].r)}.`, tb.id, 1);
  const WDN: Record<string, string> = { Mon: 'Mondays', Tue: 'Tuesdays', Wed: 'Wednesdays', Thu: 'Thursdays', Fri: 'Fridays', Sat: 'Saturdays', Sun: 'Sundays' };
  if (bestWd?.value) b.say(`On average ${WDN[bestWd.label]} sell the most — ${moneyC(bestWd.value)} a day.`, wdc.id);
  return {
    title: worst ? 'Slowest days' : 'Best days', scope: scopeText(f, P), question, headline: sorted[0] ? `${prettyDay(sorted[0].d)} · ${moneyC(sorted[0].r)}` : undefined,
    sections: b.sections, script: b.script, thoughts: b.thoughts, mood: worst ? 'neutral' : 'good',
    followUps: [`How was the business on ${sorted[0] ? shortDay(sorted[0].d) : 'that day'}?`, 'Revenue by weekday', 'Best month so far'],
  };
}

// ---------------------------------------------------------------------------
//  11. Month-end projection
// ---------------------------------------------------------------------------

/** "10 lakh", "₹5L", "2 crore", "500k" in a question → rupees. */
export function parseTarget(q: string): number | null {
  const m = /\b(?:cross|reach|hit|touch|target|achieve|make|get to|do|beat|above|over)\b[^\d₹]{0,20}(?:₹|rs\.?\s*|inr\s*)?(\d[\d,]*(?:\.\d+)?)\s*(crores?|cr|lakhs?|lacs?|lakh|l|k|thousand)?\b/i.exec(q);
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ''));
  const u = (m[2] || '').toLowerCase();
  const v = /^cr/.test(u) ? n * 1e7 : /^(l|lakh|lac)/.test(u) ? n * 1e5 : /^(k|thousand)/.test(u) ? n * 1e3 : n;
  return v >= 1000 ? v : null;
}

export function projection(question: string, f: Filters): Board {
  const b = new Builder();
  const L0 = latestDataDay() ?? todayYmd();
  const ms = `${L0.slice(0, 7)}-01`;
  const me = ymd(new Date(parseYmd(ms).getFullYear(), parseYmd(ms).getMonth() + 1, 0));
  const monthName = parseYmd(ms).toLocaleDateString('en-IN', { month: 'long' });
  // a half-loaded last day would drag the pace down: use full days only
  const pd = partialDay();
  const L = pd && pd.day === L0 && L0 > ms ? addDays(L0, -1) : L0;
  const elapsed = daysBetween(ms, L);
  const total = daysBetween(ms, me);
  const left = total - daysBetween(ms, L0);
  const P: Period = { start: ms, end: L0, label: `${monthName} so far` };
  b.think(`Understood: where ${monthName} will end, from the daily pace.`);
  if (L !== L0) b.think(`${shortDay(L0)} looks partly loaded, so the pace is worked out from the ${elapsed} full days before it.`);
  const rev = measure('revenue', f, P).v, ord = measure('orders', f, P).v;
  const revFull = measure('revenue', f, { start: ms, end: L, label: '' }).v;
  const pace = revFull / Math.max(1, elapsed);
  // recent pace: last 7 full days (can include the end of last month)
  const s7 = daily(L, 7, f);
  const pace7 = s7.revenue.reduce((a, v) => a + v, 0) / 7;
  const projRev = rev + pace * left;
  const projRev7 = rev + pace7 * left;
  const lo = Math.min(projRev, projRev7), hi = Math.max(projRev, projRev7);
  const projOrd = (ord / Math.max(1, daysBetween(ms, L0))) * total;
  const pm = parseYmd(ms); pm.setMonth(pm.getMonth() - 1);
  const pms = ymd(pm), pme = addDays(ms, -1);
  const lastRev = measure('revenue', f, { start: pms, end: pme, label: '' }).v;
  b.think(`${elapsed} full days: ${moneyC(revFull)} → ${moneyC(pace)} a day. The last 7 days ran at ${moneyC(pace7)} a day, so the month-end is a range: ${moneyC(lo)} – ${moneyC(hi)}.`);
  const c = change(projRev, lastRev, 'last month', true, true);
  // unsettled revenue: some in-transit orders will come back as RTO
  const stt = stats(f, P);
  const risk = openRisk(stt, f, P);
  const settleShare = risk && rev ? Math.max(0, 1 - risk.atRisk / rev) : 1;
  const target = parseTarget(question);

  const tiles = b.add({
    id: sid('pj'), kind: 'kpis', cols: 4, title: 'Month-end estimate',
    items: [
      { label: 'Revenue so far', value: moneyC(rev), hint: `${daysBetween(ms, L0)} of ${total} days`, accent: '#f0a94b' },
      { label: 'Estimated month-end', value: moneyC(projRev), delta: c.chip, deltaTone: c.tone, hint: `range ${moneyC(lo)} – ${moneyC(hi)}`, accent: '#10b981' },
      { label: 'Orders so far', value: num(ord), hint: `≈ ${num(projOrd)} by month-end`, accent: '#8b5cf6' },
      risk && settleShare < 0.97
        ? { label: 'After likely RTOs', value: moneyC(projRev * settleShare), hint: `${moneyC(risk.atRisk)} in transit may come back`, accent: '#d03b3b' }
        : { label: 'Last month total', value: moneyC(lastRev), accent: '#94a3b8' },
    ],
  });
  // running total + dashed estimate to month-end
  const s = daily(L0, daysBetween(ms, L0), f);
  let cum = 0;
  const data = s.days.map((d, i) => ({ label: shortDay(d), value: (cum += s.revenue[i]) }));
  const actualN = data.length;
  for (let i = 1; i <= left; i++) { cum += pace; data.push({ label: shortDay(addDays(L0, i)), value: cum }); }
  const tLabel = target ? `Target ${moneyC(target)}` : lastRev ? `Last month ${moneyC(lastRev)}` : '';
  const ch = b.add({
    id: sid('pc'), kind: 'chart', title: `${monthName}: running total and estimate`, wide: true, note: 'Solid = actual · dashed = estimate at the month-to-date pace',
    viz: { kind: 'line', title: 'Cumulative', format: 'currency', data, extremes: false, forecastFrom: left > 0 ? actualN : undefined, target: tLabel ? { value: target ?? lastRev, label: tLabel } : undefined },
  });
  // daily pace: month-to-date vs last 7 days vs needed
  const need = target && left > 0 ? Math.max(0, (target - rev) / left) : null;
  const paceSec = b.add({
    id: sid('pp'), kind: 'chart', title: 'Daily pace', note: need !== null ? 'Gold = what is needed to hit the target' : undefined,
    viz: { kind: 'bars', title: 'Pace', format: 'currency', data: [{ label: 'This month so far', value: pace }, { label: 'Last 7 days', value: pace7 }, ...(lastRev ? [{ label: 'Last month', value: lastRev / daysBetween(pms, pme) }] : []), ...(need !== null ? [{ label: 'Needed for target', value: need }] : [])], highlight: need !== null ? [lastRev ? 3 : 2] : [0] },
  });

  if (target) {
    if (rev >= target) b.say(`Yes — you've already crossed ${moneyC(target)}: ${moneyC(rev)} so far.`, tiles.id, 0);
    else if (left <= 0) b.say(`No — the month closed at ${moneyC(rev)}, short of ${moneyC(target)}.`, tiles.id, 0);
    else {
      const daysTo = pace > 0 ? Math.ceil((target - rev) / pace) : Infinity;
      if (projRev >= target && projRev * settleShare < target) b.say(`On paper, yes — at this pace you'd cross ${moneyC(target)} around ${shortDay(addDays(L0, daysTo))} and end near ${moneyC(projRev)}. But ${moneyC(risk!.value)} of it is still in transit, and after the RTOs you usually get it would settle around ${moneyC(projRev * settleShare)} — just short. So it's close; cutting RTO is what decides it.`, ch.id);
      else if (projRev >= target) b.say(`Yes, at this pace — you'd cross ${moneyC(target)} around ${shortDay(addDays(L0, daysTo))}, and end near ${moneyC(projRev)}.`, ch.id);
      else b.say(`Not at this pace — you'd end near ${moneyC(projRev)}. To reach ${moneyC(target)} you need ${moneyC(need!)} a day for the last ${plural(left, 'day')}, ${pace ? `${Math.round((need! / pace - 1) * 100)}% above` : 'well above'} the current pace.`, paceSec.id, lastRev ? 3 : 2);
      if (projRev7 >= target !== projRev >= target) b.say(`The last 7 days ran at ${moneyC(pace7)} a day — at that pace the answer would be ${projRev7 >= target ? 'yes' : 'no'}.`, paceSec.id, 1);
    }
  }
  b.say(`So far ${monthName}: ${moneyC(rev)} in ${plural(daysBetween(ms, L0), 'day')}, about ${moneyC(pace)} a day${L !== L0 ? ` (counting the ${elapsed} full days)` : ''}.`, tiles.id, 0);
  if (!target) b.say(`At this pace the month should end around ${moneyC(projRev)}${c.words ? `, ${c.words}` : ''}. Going by the last 7 days instead, it's ${moneyC(projRev7)}.`, tiles.id, 1);
  if (risk && settleShare < 0.97 && !(target && projRev >= target && projRev * settleShare < target)) b.say(`One caution: ${plural(risk.n, 'order')} worth ${moneyC(risk.value)} ${risk.n === 1 ? 'is' : 'are'} still in transit; at the usual ${pct1(risk.rate)} RTO rate the settled month-end is closer to ${moneyC(projRev * settleShare)}.`, tiles.id, 3);
  b.say("It's an estimate from the daily pace, not a promise — a few big days can move it.", ch.id);
  return {
    title: 'Month-end projection', scope: P.label, question,
    headline: target ? (projRev >= target ? (projRev * settleShare < target ? `Yes on paper for ${moneyC(target)} · ~${moneyC(projRev * settleShare)} after likely RTOs` : `On track for ${moneyC(target)} · ≈ ${moneyC(projRev)} by ${shortDay(me)}`) : `Short of ${moneyC(target)} · ≈ ${moneyC(projRev)} by ${shortDay(me)}`) : `≈ ${moneyC(projRev)} by ${prettyDay(me)} (range ${moneyC(lo)} – ${moneyC(hi)})`,
    caveat: L !== L0 ? `${shortDay(L0)} looks partly loaded, so the daily pace uses the ${elapsed} full days before it.` : undefined,
    sections: b.sections, script: b.script, thoughts: b.thoughts, pose: 'idea', mood: target ? (projRev >= target ? 'good' : 'bad') : c.tone,
    followUps: ['Compare this month with last month', 'Best days this month', 'Which category is growing?'],
  };
}

// ---------------------------------------------------------------------------
//  12. Customers
// ---------------------------------------------------------------------------

export function customerReport(question: string, period: Period | null, f: Filters): Board {
  const b = new Builder();
  const F = withPeriod(f, period);
  const os = getFilteredOrders(F).filter(isRev);
  b.think(`Understood: customers ${periodWords(period)}.`);
  const key = (o: Order) => (o.details?.phone || o.details?.email || o.customer).replace(/\s+/g, '').toLowerCase();
  const m = new Map<string, { name: string; city: string; orders: number; value: number; repeat: boolean }>();
  for (const o of os) {
    const k = key(o);
    const e = m.get(k) ?? { name: o.customer, city: o.city, orders: 0, value: 0, repeat: false };
    e.orders += 1; e.value += o.value; e.repeat = e.repeat || o.isRepeatCustomer;
    m.set(k, e);
  }
  const custs = [...m.values()];
  const rep = custs.filter((c) => c.repeat || c.orders > 1).length;
  b.think(`Found ${plural(custs.length, 'customer')} from ${plural(os.length, 'good order')}.`);
  if (!custs.length) return { title: 'Customers', question, sections: [], thoughts: b.thoughts, empty: true, script: [{ text: `No customers ${periodWords(period)}.` }], followUps: [] };
  const tiles = b.add({
    id: sid('cu'), kind: 'kpis', cols: 4, title: 'Customers',
    items: [
      { label: 'Customers', value: num(custs.length), accent: '#8b5cf6' },
      { label: 'Repeat customers', value: num(rep), hint: pct1((rep / custs.length) * 100), accent: '#10b981' },
      { label: 'New customers', value: num(custs.length - rep), accent: '#06b6d4' },
      { label: 'Revenue per customer', value: moneyC(os.reduce((s, o) => s + o.value, 0) / custs.length), accent: '#f0a94b' },
    ],
  });
  const top = [...custs].sort((a, c) => c.value - a.value).slice(0, 8);
  const tb = b.add({ id: sid('ct'), kind: 'table', title: 'Top customers by value', table: { columns: ['#', 'Customer', 'City', 'Orders', 'Value'], rows: top.map((c, i) => [i + 1, c.name, c.city, c.orders, moneyC(c.value)]), align: ['right', 'left', 'left', 'right', 'right'] } });
  const dn = b.add({ id: sid('cd'), kind: 'chart', title: 'New vs repeat', viz: { kind: 'donut', title: 'Customers', format: 'number', data: [{ label: 'New', value: custs.length - rep, color: '#06b6d4' }, { label: 'Repeat', value: rep, color: '#10b981' }] } });
  b.say(`${plural(custs.length, 'customer')} bought ${periodWords(period)}; ${num(rep)} of them are repeat buyers.`, tiles.id, 0);
  b.say(`That's ${pct1((rep / custs.length) * 100)} repeat.`, dn.id);
  if (top[0]) b.say(`Biggest spender: ${top[0].name} from ${top[0].city}, ${moneyC(top[0].value)}.`, tb.id, 0);
  return {
    title: 'Customers', scope: scopeText(f, period), question, headline: `${num(custs.length)} customers · ${pct1((rep / custs.length) * 100)} repeat`,
    sections: b.sections, script: b.script, thoughts: b.thoughts,
    followUps: ['Repeat rate by month', 'Top cities', 'Average order value this month'],
  };
}

// ---------------------------------------------------------------------------
//  13. Knowledge: glossary, pages, insights, help
// ---------------------------------------------------------------------------

export function explainTerm(question: string, t: Term, f: Filters): Board {
  const b = new Builder();
  b.think(`Understood: you want to know what "${t.name}" means.`);
  const sec = b.add({ id: sid('gl'), kind: 'text', title: t.name, wide: true, paragraphs: [t.meaning, `How it's counted: ${t.counted}`, `Where to see it: ${t.where.label} page — ${t.where.section}.`] });
  // a live number for this month
  const L = latestDataDay();
  let live: Section | null = null;
  if (L) {
    const P: Period = { start: `${L.slice(0, 7)}-01`, end: L, label: 'This month of data' };
    const MAP: Record<string, MetricKey> = { revenue: 'revenue', orders: 'orders', rto: 'rto', rto_rate: 'rto_rate', cancelled: 'cancelled', delivered: 'delivered', delivery_rate: 'delivery_rate', aov: 'aov', cod: 'cod_share', pending: 'pending', in_transit: 'in_transit', delivery_time: 'delivery_days' };
    const metric: MetricKey | undefined = MAP[t.key];
    if (metric) {
      const v = measure(metric, f, metric === 'pending' || metric === 'in_transit' ? null : P).v;
      if (Number.isFinite(v)) {
        const val = ['revenue', 'aov'].includes(metric) ? moneyC(v) : ['rto_rate', 'delivery_rate', 'cod_share'].includes(metric) ? pct1(v) : metric === 'delivery_days' ? `${v.toFixed(1)} days` : num(v);
        live = b.add({ id: sid('lv'), kind: 'kpis', cols: 2, title: 'Right now', items: [{ label: `${t.name}${metric === 'pending' || metric === 'in_transit' ? ' (open now)' : ` · ${parseYmd(P.start).toLocaleDateString('en-IN', { month: 'long' })}`}`, value: val, accent: '#f0a94b' }] });
        b.think('Worked out the current value so you can see it in action.');
      }
    }
  }
  b.say(`${t.name}: ${t.meaning}`, sec.id);
  b.say(`How it's counted: ${t.counted}`, sec.id);
  b.say(`You'll find it on the ${t.where.label} page — ${t.where.section}.`, sec.id);
  if (live && live.kind === 'kpis') b.say(`${live.items[0].label}: ${live.items[0].value}.`, live.id, 0);
  return {
    title: `What is ${t.name}?`, question, sections: b.sections, script: b.script, thoughts: b.thoughts, pose: 'explain',
    followUps: [t.ask, 'What else can you explain?'],
    open: { page: t.where.page, label: `Open ${t.where.label}` },
  };
}

export function explainPage(question: string, p: PageInfo): Board {
  const b = new Builder();
  b.think(`Understood: what the ${p.name} page shows.`);
  const sec = b.add({ id: sid('pg'), kind: 'list', title: `${p.name} page`, wide: true, items: p.parts.map((x) => ({ text: x, tone: 'info' as const })) });
  b.say(`${p.name}: ${p.about}`, sec.id);
  p.parts.slice(0, 4).forEach((x, i) => b.say(x + '.', sec.id, i));
  return {
    title: `${p.name} page`, question, sections: b.sections, script: b.script, thoughts: b.thoughts, pose: 'explain',
    followUps: PAGES_INFO.filter((x) => x.page !== p.page).slice(0, 3).map((x) => `What does the ${x.name} page show?`),
    open: { page: p.page, label: `Open ${p.name}` },
  };
}

export function insightsBoard(question: string): Board {
  const b = new Builder();
  const pack = dailyInsights();
  b.think('Scanned the last 7 and 30 days, this month, open orders, RTO by state and categories for anything unusual.');
  const sec = b.add({ id: sid('in'), kind: 'list', title: 'What stands out', wide: true, items: pack.insights.map((i) => ({ text: i.text, tone: i.tone, ask: i.text })) });
  b.say(insightsIntro(pack), sec.id);
  pack.insights.slice(0, 4).forEach((i, k) => b.say(i.text, sec.id, k));
  return {
    title: 'Highlights', question, sections: b.sections, script: b.script, thoughts: b.thoughts, pose: 'idea',
    followUps: ['How was yesterday’s business?', 'Month-end projection', 'How are deliveries?'],
  };
}

export function helpBoard(question: string): Board {
  const b = new Builder();
  const groups: [string, string[]][] = [
    ['Business', ["How was yesterday's business?", 'This month vs last month', 'Month-end projection', 'Best days this month']],
    ['Orders & deliveries', ['How are deliveries?', 'Where is order 1720?', 'Pending orders by city', 'Which courier is best?']],
    ['Products & customers', ['What is selling?', 'Top 5 products this month', 'Repeat customers', 'COD vs prepaid']],
    ['Teams & stores', ['Team performance this month', 'How is the CRM team doing?', 'Store sales yesterday']],
    ['Explain', ['What is RTO?', 'How is revenue calculated?', 'What does the Delivery page show?']],
  ];
  const secs = groups.map(([t, xs]) => b.add({ id: sid('hp'), kind: 'list', title: t, items: xs.map((x) => ({ text: x, tone: 'info' as const, ask: x })) }));
  b.say("I know every page of the dashboard. Ask me about business, orders, deliveries, couriers, products, customers, teams or stores — in English or Hinglish, typed or spoken.", secs[0].id);
  b.say('Tap any question below to try it.', secs[1].id);
  return { title: 'What I can do', question, sections: b.sections, script: b.script, thoughts: [], pose: 'hi', followUps: [] };
}


/** "At a glance" tiles for a period (Overview rules) — added under single-number answers. */
export function glance(period: Period | null, f: Filters): Section | null {
  const F = withPeriod(f, period);
  const all = getFilteredOrders(F);
  if (!all.length) return null;
  const live = all.filter((o) => o.status !== 'cancelled' && o.status !== 'rto');
  const k = computeKPIs(live, all, getDeliveredInPeriod(F));
  return {
    id: sid('gl'), kind: 'kpis', cols: 5, title: `At a glance · ${periodTitle(period)}`,
    items: [
      { label: 'Orders', value: num(k.totalOrders), hint: `${num(all.length)} incl. cancelled & RTO`, accent: '#8b5cf6' },
      { label: 'Revenue', value: moneyC(k.totalRevenue), accent: '#f0a94b' },
      { label: 'Delivered', value: num(k.deliveredOrders), hint: 'by delivered date', accent: '#10b981' },
      { label: 'RTO', value: num(k.rtoOrders), accent: '#f97316' },
      { label: 'Cancelled', value: num(k.cancelledOrders), accent: '#f43f5e' },
    ],
  };
}

export { periodWords, periodName, periodTitle, scopeText };

// ---------------------------------------------------------------------------
//  14. Side by side — "compare Mumbai and Delhi"
// ---------------------------------------------------------------------------

export function compareValuesReport(question: string, key: string, values: string[], period: Period | null, f: Filters): Board {
  const b = new Builder();
  const label = (v: string) => displayValue(key as never, v);
  b.think(`Understood: ${values.map(label).join(' vs ')} side by side ${periodWords(period)}.`);
  const rows = values.map((v) => {
    const F = withPeriod({ ...f, [key]: v } as Filters, period);
    const all = getFilteredOrders(F);
    const live = all.filter((o) => o.status !== 'cancelled' && o.status !== 'rto');
    const k = computeKPIs(live, all, getDeliveredInPeriod(F));
    const fin = k.deliveredByOrderDate + k.rtoOrders;
    return { v, name: label(v), k, rtoRate: fin ? (k.rtoOrders / fin) * 100 : NaN, cod: live.length ? (live.filter((o) => o.paymentMode === 'COD').length / live.length) * 100 : NaN };
  });
  b.think('Worked out orders, revenue, AOV, delivered, RTO and cancellations for each, with the Overview rules.');
  const tiles = b.add({
    id: sid('cv'), kind: 'kpis', cols: Math.min(4, rows.length * 2) as 2 | 3 | 4, title: 'Side by side',
    items: rows.flatMap((r, i) => [
      { label: `${r.name} · revenue`, value: moneyC(r.k.totalRevenue), hint: `${plural(r.k.totalOrders, 'order')}`, accent: PALETTE2[i % PALETTE2.length] },
      { label: `${r.name} · AOV`, value: r.k.avgOrderValue ? moneyC(r.k.avgOrderValue) : '—', hint: `RTO rate ${Number.isFinite(r.rtoRate) ? pct1(r.rtoRate) : '—'}`, accent: PALETTE2[i % PALETTE2.length] },
    ]),
  });
  const chart = b.add({ id: sid('cc'), kind: 'chart', title: 'Revenue', viz: { kind: 'bars', title: 'Revenue', format: 'currency', data: rows.map((r) => ({ label: r.name, value: r.k.totalRevenue })) } });
  const table = b.add({
    id: sid('ct'), kind: 'table', title: 'All the numbers', wide: true,
    table: {
      columns: ['', ...rows.map((r) => r.name)],
      rows: [
        ['Orders', ...rows.map((r) => num(r.k.totalOrders))],
        ['Revenue', ...rows.map((r) => moneyC(r.k.totalRevenue))],
        ['Avg order value', ...rows.map((r) => (r.k.avgOrderValue ? moneyC(r.k.avgOrderValue) : '—'))],
        ['Delivered (by date)', ...rows.map((r) => num(r.k.deliveredOrders))],
        ['RTO', ...rows.map((r) => num(r.k.rtoOrders))],
        ['RTO rate', ...rows.map((r) => (Number.isFinite(r.rtoRate) ? pct1(r.rtoRate) : '—'))],
        ['Cancelled', ...rows.map((r) => num(r.k.cancelledOrders))],
        ['COD share', ...rows.map((r) => (Number.isFinite(r.cod) ? pct1(r.cod) : '—'))],
      ],
      align: ['left', ...rows.map(() => 'right' as const)],
    },
  });
  const byRev = [...rows].sort((a, c) => c.k.totalRevenue - a.k.totalRevenue);
  const [a1, a2] = byRev;
  if (a1) b.say(`${a1.name} leads with ${moneyC(a1.k.totalRevenue)} from ${plural(a1.k.totalOrders, 'order')}${a2 ? `, against ${moneyC(a2.k.totalRevenue)} for ${a2.name}` : ''}.`, chart.id);
  if (a1 && a2 && a2.k.totalRevenue) b.say(`That's ${Math.round((a1.k.totalRevenue / a2.k.totalRevenue - 1) * 100)}% more.`, chart.id);
  const aovBest = [...rows].filter((r) => r.k.avgOrderValue).sort((a, c) => c.k.avgOrderValue - a.k.avgOrderValue)[0];
  if (aovBest) b.say(`${aovBest.name} has the bigger average order: ${moneyC(aovBest.k.avgOrderValue)}.`, tiles.id, rows.indexOf(aovBest) * 2 + 1);
  const rtoWorst = [...rows].filter((r) => Number.isFinite(r.rtoRate)).sort((a, c) => c.rtoRate - a.rtoRate)[0];
  if (rtoWorst) b.say(`RTO is higher in ${rtoWorst.name} at ${pct1(rtoWorst.rtoRate)}.`, table.id, 5);
  return {
    title: values.map(label).join(' vs '), scope: scopeText(f, period), question, headline: rows.map((r) => `${r.name} ${moneyC(r.k.totalRevenue)}`).join(' · '),
    sections: b.sections, script: b.script, thoughts: b.thoughts,
    followUps: [`Top products in ${rows[0]?.name}`, `RTO by courier in ${rows[0]?.name}`, 'Compare them last month'],
  };
}
const PALETTE2 = ['#f0a94b', '#8b5cf6', '#06b6d4', '#10b981'];

export { Builder, money, moneyC, num, pct1, plural, change, daily, vsLabel, cap, isRev, placed, closedOn };
