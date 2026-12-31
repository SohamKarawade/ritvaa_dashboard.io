/**
 * Deeper analysis skills: "why did it change?" (driver analysis with a
 * revenue bridge and the biggest movers) and "how is it trending?" (trend
 * line, weekly pace, weekday pattern, unusual days, calendar).
 */
import type { Filters } from '@/lib/types';
import { addDays, daysBetween, parseYmd, prettyDay, previousPeriod, shortDay, todayYmd, type Period } from './dates';
import { rank, latestDataDay } from './engine';
import {
  Builder, BASE, change, daily, latestIfEmpty, moneyC, num, pct1, plural, scopeText, vsLabel, periodName, periodWords, withPeriod,
  chartLabel,
} from './skills';
import { cancelReasons, concentration, decompose, likeForLike, movers, openRisk, partialDay, stats, trend, unusualDays, type Mover } from './analysis';
import { sid, type Board, type Section } from './board';
import type { DimKey, MetricKey } from './types';

type WhyMetric = 'revenue' | 'orders' | 'rto' | 'cancelled' | 'aov';
const LABEL: Record<WhyMetric, string> = { revenue: 'Revenue', orders: 'Orders', rto: 'RTO', cancelled: 'Cancellations', aov: 'Average order value' };
const low = (m: WhyMetric) => (m === 'rto' ? 'RTO' : LABEL[m].toLowerCase());
const isAre = (m: WhyMetric) => (m === 'orders' || m === 'cancelled' ? 'are' : 'is');
const fmtM = (m: WhyMetric, v: number) => (m === 'revenue' || m === 'aov' ? moneyC(v) : num(v));
const sgn = (m: WhyMetric, v: number) => `${v >= 0 ? '+' : '−'}${fmtM(m, Math.abs(v))}`;

// ---------------------------------------------------------------------------
//  Why did it change?
// ---------------------------------------------------------------------------

export function whyReport(question: string, metric: WhyMetric, period: Period | null, f: Filters, against?: Period | null): Board {
  const b = new Builder();
  const fixed = latestIfEmpty(period ?? defaultMonth());
  const P = fixed.period!;
  let Q = (against && !fixed.note ? against : previousPeriod(P)) ?? previousPeriod(P)!;
  b.think(`Understood: why ${low(metric)} changed — ${periodName(P)} against ${vsLabel(Q)}.`);
  const cur = stats(f, P);
  // data stops inside the period: compare the same number of days, and say what the naive comparison would have shown
  let caveat = fixed.note;
  let naive: { whole: Period; z: number } | null = null;
  const lfl = likeForLike(P, Q);
  if (lfl) {
    const whole = Q;
    naive = { whole, z: 0 };
    Q = { ...lfl.prev, label: chartLabel(lfl.prev) };
    b.think(`The data stops on ${prettyDay(lfl.dataEnd)} — only ${lfl.days} of ${lfl.total} days — so I compare with the same ${lfl.days} days of ${chartLabel(whole)}, not the whole of it.`);
    if (!P.running || lfl.total - lfl.days > 1) caveat = `Data only runs to ${shortDay(lfl.dataEnd)} (${lfl.days} of ${lfl.total} days), so this compares like-for-like: ${chartLabel({ ...P, end: lfl.dataEnd })} vs ${chartLabel(Q)}.`;
  }
  const prev = stats(f, Q);
  const val = (s: typeof cur) => (metric === 'revenue' ? s.revenue : metric === 'orders' ? s.orders : metric === 'rto' ? s.rto : metric === 'cancelled' ? s.cancelled : s.aov);
  const a = val(cur), z = val(prev);
  if (naive) naive.z = val(stats(f, naive.whole));
  const delta = a - z;
  const goodUp = metric !== 'rto' && metric !== 'cancelled';
  const ch = change(a, z, vsLabel(Q), goodUp, metric === 'revenue' || metric === 'aov');
  b.think(`${LABEL[metric]}: ${fmtM(metric, z)} → ${fmtM(metric, a)} (${sgn(metric, delta)}).`);

  const asked = /\b(drop|dropped|fall|fell|down|decline|less|lower|dip|slow)\b/i.test(question) ? 'down' : /\b(rise|rose|up|increase|grow|grew|jump|more|higher)\b/i.test(question) ? 'up' : null;
  const went = delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat';

  const Pname = lfl ? chartLabel({ ...P, end: lfl.dataEnd }) : cap(periodName(P));
  const tiles = b.add({
    id: sid('wk'), kind: 'kpis', cols: 3, title: LABEL[metric],
    items: [
      { label: Pname, value: fmtM(metric, a), accent: '#f0a94b' },
      { label: cap(vsLabel(Q)), value: fmtM(metric, z), accent: '#3987e5' },
      { label: 'Change', value: sgn(metric, delta), delta: ch.chip, deltaTone: ch.tone, accent: ch.tone === 'good' ? '#0ca30c' : ch.tone === 'bad' ? '#d03b3b' : '#94a3b8' },
    ],
  });

  // the bridge: what the change is made of
  let bridge: Section | null = null;
  let bridgeLine = '';
  const m: MetricKey = metric === 'aov' ? 'revenue' : metric;
  const dims: [DimKey, string][] = [['category', 'Category'], ['state', 'State'], ['channel', 'Channel'], ['paymentMode', 'Payment'], ['deliveryPartner', 'Courier']];
  const byDim: Record<string, Mover[]> = {};
  for (const [dim] of dims) {
    if ((metric === 'revenue' || metric === 'orders' || metric === 'aov') && dim === 'deliveryPartner') continue;
    byDim[dim] = movers(m, dim, f, P, Q);
  }
  b.think('Split the change by category, state, channel, payment and courier to find who moved it.');
  if (metric === 'revenue' && prev.revenue > 0) {
    const d = decompose(cur, prev);
    bridge = b.add({
      id: sid('wb'), kind: 'chart', title: 'Revenue bridge', note: 'Order count effect + order size effect = total change',
      viz: { kind: 'waterfall', title: 'Bridge', format: 'currency', start: { label: chartLabel(Q), value: prev.revenue }, steps: [{ label: (() => { const n = cur.payingOrders - prev.payingOrders; return n === 0 ? 'Same orders' : `${Math.abs(n)} ${n > 0 ? 'more' : 'fewer'} orders`; })(), value: d.ordersEffect }, { label: 'Order size', value: d.sizeEffect }], end: { label: chartLabel(P), value: cur.revenue } },
    });
    const main = Math.abs(d.ordersEffect) >= Math.abs(d.sizeEffect);
    bridgeLine = main
      ? `Most of it is the number of orders: ${cur.payingOrders} paying orders against ${prev.payingOrders}, worth ${sgn('revenue', d.ordersEffect)}. Order size added ${sgn('revenue', d.sizeEffect)} (average ${moneyC(prev.avg)} → ${moneyC(cur.avg)}).`
      : `Most of it is order size: the average order went from ${moneyC(prev.avg)} to ${moneyC(cur.avg)}, worth ${sgn('revenue', d.sizeEffect)}. The number of orders added ${sgn('revenue', d.ordersEffect)}.`;
  } else {
    // bridge from the biggest dimension
    const top = (byDim.category ?? []).slice(0, 4);
    if (top.length && metric !== 'aov') {
      const rest = delta - top.reduce((s, x) => s + x.delta, 0);
      bridge = b.add({
        id: sid('wb'), kind: 'chart', title: `${LABEL[metric]} bridge by category`,
        viz: { kind: 'waterfall', title: 'Bridge', format: 'number', start: { label: chartLabel(Q), value: z }, steps: [...top.map((x) => ({ label: x.label, value: x.delta })), ...(Math.round(rest) ? [{ label: 'Everything else', value: rest }] : [])], end: { label: chartLabel(P), value: a } },
      });
    }
  }

  // biggest movers per dimension
  const secs: { sec: Section; dim: string; top: Mover[] }[] = [];
  for (const [dim, word] of dims) {
    const mv = (byDim[dim] ?? []).filter((x) => Math.abs(x.delta) > 0);
    if (!mv.length) continue;
    const top = mv.slice(0, 7);
    const flip = metric === 'rto' || metric === 'cancelled';
    const sec = b.add({
      id: sid('wm'), kind: 'chart', title: `By ${word.toLowerCase()}`,
      viz: { kind: 'diverging', title: word, format: metric === 'revenue' || metric === 'aov' ? 'currency' : 'number', data: top.map((x) => ({ label: x.label, value: x.delta, note: `${fmtM(metric === 'aov' ? 'revenue' : metric, x.prev)} → ${fmtM(metric === 'aov' ? 'revenue' : metric, x.cur)}`, color: flip ? (x.delta > 0 ? 'bad' : 'good') : undefined })) },
    });
    secs.push({ sec, dim: word, top });
    if (secs.length >= 3) break;
  }

  // products that came and went
  let prodSec: Section | null = null;
  if (metric === 'revenue' || metric === 'orders') {
    const pm = movers(metric === 'orders' ? 'units' : 'revenue', 'product', f, P, Q).slice(0, 8);
    if (pm.length) prodSec = b.add({
      id: sid('wp'), kind: 'table', title: 'Products that moved the most',
      table: { columns: ['Product', cap(vsLabel(Q)).slice(0, 14), Pname.slice(0, 14), 'Change'], rows: pm.map((x) => [x.label, metric === 'orders' ? num(x.prev) : moneyC(x.prev), metric === 'orders' ? num(x.cur) : moneyC(x.cur), `${x.delta >= 0 ? '▲' : '▼'} ${metric === 'orders' ? num(Math.abs(x.delta)) : moneyC(Math.abs(x.delta))}`]), align: ['left', 'right', 'right', 'right'] },
    });
  }

  // cancellations: reasons
  let reasonSec: Section | null = null;
  if (metric === 'cancelled') {
    const rs = cancelReasons(cur.all).slice(0, 6);
    if (rs.length) reasonSec = b.add({ id: sid('wr'), kind: 'chart', title: 'Cancellation reasons', viz: { kind: 'bars', title: 'Reasons', format: 'number', data: rs, highlight: [0], share: true } });
  }

  // day by day, both periods
  let lineSec: Section | null = null;
  if (P.start && Q.start && daysBetween(P.start, P.end) <= 62) {
    const e1 = [P.end, todayYmd(), latestDataDay() ?? P.end].sort()[0];
    const n1 = Math.max(1, daysBetween(P.start, e1)), n2 = daysBetween(Q.start, Q.end);
    const s1 = daily(e1, n1, f), s2 = daily(Q.end, n2, f);
    const pick = (s: typeof s1) => (metric === 'orders' ? s.orders : s.revenue);
    if (n1 > 1 && (metric === 'revenue' || metric === 'orders')) {
      const n = Math.max(n1, n2);
      lineSec = b.add({
        id: sid('wl'), kind: 'chart', wide: true, title: `${LABEL[metric]} day by day`,
        viz: { kind: 'compareLine', title: 'Daily', labels: Array.from({ length: n }, (_, i) => (s1.days[i] ? shortDay(s1.days[i]) : `Day ${i + 1}`)), values: Array.from({ length: n }, (_, i) => pick(s1)[i] ?? 0), compare: Array.from({ length: n }, (_, i) => pick(s2)[i] ?? 0), valueLabel: Pname, compareLabel: cap(vsLabel(Q)), format: metric === 'revenue' ? 'currency' : 'number' },
      });
    }
  }

  let matureLine = '';
  if (metric === 'rto' || metric === 'cancelled') {
    // RTOs show up weeks after the order: a recent period hasn't had time to collect them
    const open = cur.all.filter((o) => o.status === 'in_transit').length;
    const openPrev = prev.all.filter((o) => o.status === 'in_transit').length;
    const r = openRisk(cur, f, P);
    if (metric === 'rto' && open >= 3 && open > openPrev * 1.5 && r) {
      const more = Math.round(open * (r.rate / 100));
      matureLine = `Careful reading this: ${plural(open, 'order')} from ${Pname} ${open === 1 ? 'is' : 'are'} still in transit, against ${num(openPrev)} from ${chartLabel(Q)}. RTOs show up weeks after the order, so at the usual ${pct1(r.rate)} rate about ${plural(more, 'more RTO')} may still come in${a + more > z ? ' — which would put it above ' + chartLabel(Q) : ''}.`;
      caveat = `${caveat ? `${caveat} ` : ''}${plural(open, 'order')} from this period ${open === 1 ? 'is' : 'are'} still in transit — RTOs can still come in (~${more} at the usual rate).`;
    }
  }
  // ---- the story ----
  if (caveat) b.say(caveat);
  if (naive && Math.sign(a - naive.z) !== Math.sign(delta) && delta !== 0) {
    b.say(`Against the whole of ${chartLabel(naive.whole)} it looks ${a < naive.z ? 'lower' : 'higher'} (${fmtM(metric, naive.z)} → ${fmtM(metric, a)}), but that's only because the data stops early. Day for day, ${low(metric)} ${isAre(metric)} actually ${went}.`, tiles.id, 2);
  } else if (asked && went !== 'flat' && asked !== went) b.say(`First, a correction: ${low(metric)} actually went ${went}, not ${asked}.`, tiles.id, 2);
  const pctTxt = z ? `${went} ${Math.abs((delta / Math.abs(z)) * 100).toFixed(1)}%` : '';
  b.say(`${LABEL[metric]} went from ${fmtM(metric, z)} ${lfl ? `in ${chartLabel(Q)}` : periodWordsVs(Q)} to ${fmtM(metric, a)} ${lfl ? `in ${Pname}` : periodWords(P)} — ${went === 'flat' ? 'no change' : `${sgn(metric, delta)}${pctTxt ? `, ${pctTxt}` : ''}`}.`, tiles.id, 2);
  if (matureLine) b.say(matureLine, tiles.id, 0);
  if (Math.abs(delta) < Math.max(1, Math.abs(z) * 0.05) && went !== 'flat') b.say('That is a small change, within the normal ups and downs.', tiles.id);
  if (bridge && bridgeLine) b.say(bridgeLine, bridge.id);
  else if (bridge) b.say('The bridge shows which categories added or took away the most.', bridge.id);
  for (const s of secs) {
    const ups = s.top.filter((x) => x.delta > 0), dns = s.top.filter((x) => x.delta < 0);
    const lead = delta >= 0 ? ups[0] : dns[0];
    const counter = delta >= 0 ? dns[0] : ups[0];
    if (!lead) continue;
    const money_ = metric === 'revenue' || metric === 'aov';
    const word = metric === 'orders' ? 'order' : metric === 'rto' ? 'RTO' : 'cancellation';
    const say1 = (x: Mover) => money_ ? `${x.label} ${x.delta > 0 ? 'added' : 'lost'} ${moneyC(Math.abs(x.delta))}` : `${x.label} had ${num(Math.abs(x.delta))} ${x.delta > 0 ? 'more' : 'fewer'} ${word}${Math.abs(x.delta) === 1 ? '' : 's'}`;
    b.say(`By ${s.dim.toLowerCase()}: ${say1(lead)}${counter ? `, while ${say1(counter)}` : ''}.`, s.sec.id, s.top.indexOf(lead));
  }
  if (prodSec && prodSec.kind === 'table' && prodSec.table.rows[0]) b.say(`The product with the biggest swing: ${prodSec.table.rows[0][0]}, ${String(prodSec.table.rows[0][3]).replace('▲', 'up').replace('▼', 'down')}.`, prodSec.id, 0);
  if (reasonSec && reasonSec.kind === 'chart' && reasonSec.viz.kind === 'bars' && reasonSec.viz.data[0]) {
    const rs = reasonSec.viz.data;
    const none = rs.find((r) => r.label === 'No reason written');
    const firstReal = rs.find((r) => r.label !== 'No reason written');
    if (none && none.value >= cur.cancelled / 2) b.say(`${num(none.value)} of the ${plural(cur.cancelled, 'cancellation')} have no reason written in the sheet${firstReal ? `; the most common written reason is "${firstReal.label}" (${firstReal.value})` : ''}.`, reasonSec.id, rs.indexOf(none));
    else b.say(`The most common reason: "${rs[0].label}" (${rs[0].value}).`, reasonSec.id, 0);
  }
  if (metric === 'rto' && Number.isFinite(cur.rtoRate) && Number.isFinite(prev.rtoRate)) b.say(`As a rate: ${pct1(prev.rtoRate)} → ${pct1(cur.rtoRate)} of finished shipments.`, tiles.id);
  // unsettled revenue: recent orders haven't had time to turn RTO yet
  const risk = metric === 'revenue' ? openRisk(cur, f, P) : null;
  const riskPrev = metric === 'revenue' ? openRisk(prev, f, Q) : null;
  if (risk && risk.atRisk >= Math.max(1, cur.revenue) * 0.05 && (!riskPrev || riskPrev.atRisk < risk.atRisk * 0.6)) {
    b.say(`One caution: ${plural(risk.n, 'order')} worth ${moneyC(risk.value)} ${risk.n === 1 ? 'is' : 'are'} still in transit. ${cap(vsLabel(Q))} has mostly settled, but at the usual ${pct1(risk.rate)} RTO rate about ${moneyC(risk.atRisk)} of ${Pname}'s revenue may still come back — so the real gap is likely smaller than it looks today.`, tiles.id, 2);
    caveat = `${caveat ? `${caveat} ` : ''}${moneyC(risk.value)} of this period's revenue is still in transit; ~${moneyC(risk.atRisk)} may still turn RTO.`;
  }
  if (lineSec) b.say('Day by day, the gold line is this period and the blue line the one before.', lineSec.id);
  b.say('These numbers show where the change happened; the cause behind it — ads, stock, prices, a courier issue — is worth checking for the biggest movers.', secs[0]?.sec.id);

  return {
    title: `Why ${low(metric)} ${went === 'flat' ? 'stayed flat' : `went ${went}`}`, scope: scopeText(f, P) + ` · vs ${vsLabel(Q)}`, question, caveat,
    headline: `${fmtM(metric, z)} → ${fmtM(metric, a)} (${sgn(metric, delta)})`,
    sections: b.sections, script: b.script, thoughts: b.thoughts,
    mood: ch.tone, pose: 'idea',
    followUps: [secs[0]?.top[0] ? `Business in ${secs[0].top[0].label}` : 'Revenue by category', 'Revenue trend', 'Top products this month', 'Compare with last year'],
    open: { page: 'overview', label: 'Open on Overview', patch: withPeriod(f, P) },
  };
}

// ---------------------------------------------------------------------------
//  How is it trending?
// ---------------------------------------------------------------------------

export function trendReport(question: string, metric: 'revenue' | 'orders', period: Period | null, f: Filters): Board {
  const b = new Builder();
  const L = latestDataDay() ?? todayYmd();
  const P: Period = period && period.start ? latestIfEmpty(period).period! : { start: addDays(L, -89), end: L, label: 'Last 90 days of data' };
  const end = P.end > L ? L : P.end;
  const n = Math.max(2, daysBetween(P.start, end));
  b.think(`Understood: the ${metric} trend ${periodWords(P)} (${n} days).`);
  const s0 = daily(end, Math.min(n, 366), f);
  const vals0 = metric === 'revenue' ? s0.revenue : s0.orders;
  // a half-loaded last day is shown dashed but kept out of every calculation
  const pd = partialDay();
  const cutLast = !!pd && pd.day === end && n > 7;
  const s = cutLast ? { ...s0, days: s0.days.slice(0, -1), revenue: s0.revenue.slice(0, -1), orders: s0.orders.slice(0, -1) } : s0;
  const vals = cutLast ? vals0.slice(0, -1) : vals0;
  if (cutLast) b.think(`${shortDay(end)} has only ${plural(pd!.orders, 'order')} against a usual ${pd!.usual}, so it's probably still loading — left out of the trend.`);
  const t = trend(s.days, vals);
  const fmt = metric === 'revenue' ? 'currency' : 'number';
  const F = (v: number) => (metric === 'revenue' ? moneyC(v) : num(v));
  b.think(`Fitted a straight-line trend: ${t.weeklyPct >= 0 ? '+' : ''}${t.weeklyPct.toFixed(1)}% a week; compared first and second half; checked weekdays and unusual days.`);

  const halfCh = t.firstHalf ? ((t.secondHalf - t.firstHalf) / t.firstHalf) * 100 : NaN;
  const tiles = b.add({
    id: sid('tk'), kind: 'kpis', cols: 4, title: 'Trend',
    items: [
      { label: `Total ${metric}`, value: F(vals0.reduce((a, v) => a + v, 0)), hint: `${n} days`, accent: '#f0a94b' },
      { label: 'Daily average', value: F(t.mean), hint: `swing ±${Math.round(t.volatility * 100)}%`, accent: '#3987e5' },
      { label: 'Trend', value: `${t.weeklyPct >= 0 ? '▲' : '▼'} ${Math.abs(t.weeklyPct).toFixed(1)}%`, hint: 'per week (straight-line fit)', deltaTone: t.weeklyPct >= 0 ? 'good' : 'bad', accent: t.weeklyPct >= 0 ? '#0ca30c' : '#d03b3b' },
      { label: '2nd half vs 1st half', value: Number.isFinite(halfCh) ? `${halfCh >= 0 ? '+' : ''}${halfCh.toFixed(1)}%` : '—', hint: `${F(t.secondHalf)} vs ${F(t.firstHalf)}`, accent: '#8b5cf6' },
    ],
  });
  const line = b.add({ id: sid('tl'), kind: 'chart', wide: true, title: `${metric === 'revenue' ? 'Revenue' : 'Orders'} per day`, note: n >= 14 ? 'Blue line = 7-day average, smooths out daily ups and downs' : undefined, viz: { kind: 'line', title: 'Daily', format: fmt, data: s0.days.map((d, i) => ({ label: shortDay(d), value: vals0[i] })), ma: n >= 14 ? 7 : undefined, avg: n < 14, extremes: true, partialLast: cutLast } });

  const WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const byWd = WD.map((w, i) => { const xs = s.days.map((d, k) => ({ d, v: vals[k] })).filter((x) => (parseYmd(x.d).getDay() + 6) % 7 === i); return { label: w, value: xs.length ? xs.reduce((a, x) => a + x.v, 0) / xs.length : 0 }; });
  const bestWd = byWd.reduce((a, x) => (x.value > a.value ? x : a), byWd[0]);
  const wd = b.add({ id: sid('tw'), kind: 'chart', title: 'Average by weekday', viz: { kind: 'columns', title: 'Weekday', format: fmt, data: byWd, highlight: byWd.indexOf(bestWd), avg: true } });

  let weekly: Section | null = null;
  if (n >= 21) {
    const weeks: { label: string; value: number }[] = [];
    for (let i = 0; i < s.days.length; i += 7) weeks.push({ label: `wk ${shortDay(s.days[i])}`, value: vals.slice(i, i + 7).reduce((a, v) => a + v, 0) * (7 / Math.min(7, vals.slice(i, i + 7).length)) });
    weekly = b.add({ id: sid('twk'), kind: 'chart', title: 'Week by week', note: 'A part-week is scaled to 7 days', viz: { kind: 'columns', title: 'Weekly', format: fmt, data: weeks, highlight: weeks.length - 1, avg: true } });
  }
  const odd = n >= 7 && metric === 'revenue' ? unusualDays({ start: s.days[0], end: s.days[s.days.length - 1], label: '' }, f).slice(0, 6) : [];
  const oddSec = odd.length ? b.add({ id: sid('to'), kind: 'list', title: 'Unusual days', items: odd.map((u) => ({ text: `${prettyDay(u.day)}: ${moneyC(u.v)} — ${u.z > 0 ? 'far above' : 'far below'} the usual ${moneyC(u.mean)}`, tone: u.z > 0 ? 'good' as const : 'bad' as const, ask: `how was the business on ${shortDay(u.day)}` })) }) : null;
  const heat = n >= 21 ? b.add({ id: sid('th'), kind: 'chart', wide: true, title: 'Calendar', note: 'Darker = bigger day', viz: { kind: 'heat', title: 'Calendar', format: fmt, days: s.days.map((d, i) => ({ date: d, value: vals[i] })) } }) : null;

  b.say(`Across ${periodName(P)}, ${metric} averaged ${F(t.mean)} a day.`, tiles.id, 1);
  b.say(Math.abs(t.weeklyPct) < 2 ? 'The trend is flat — no clear rise or fall.' : `The trend is ${t.weeklyPct > 0 ? 'upward' : 'downward'}: about ${Math.abs(t.weeklyPct).toFixed(1)}% a week.`, line.id);
  if (Number.isFinite(halfCh)) b.say(`The second half of the period was ${Math.abs(halfCh) < 3 ? 'about the same as' : `${Math.abs(halfCh).toFixed(0)}% ${halfCh > 0 ? 'stronger than' : 'weaker than'}`} the first half.`, tiles.id, 3);
  b.say(`Best day: ${prettyDay(t.best.day)} with ${F(t.best.v)}.`, line.id);
  if (bestWd.value) b.say(`${({ Mon: 'Mondays', Tue: 'Tuesdays', Wed: 'Wednesdays', Thu: 'Thursdays', Fri: 'Fridays', Sat: 'Saturdays', Sun: 'Sundays' } as Record<string, string>)[bestWd.label]} are your strongest day, ${F(bestWd.value)} on average.`, wd.id, byWd.indexOf(bestWd));
  if (weekly) b.say('Week by week, the latest week is in gold.', weekly.id);
  if (oddSec && odd[0]) b.say(`I spotted ${plural(odd.length, 'unusual day')}; the biggest was ${prettyDay(odd[0].day)}.`, oddSec.id, 0);
  if (heat) b.say('The calendar makes the busy stretches easy to spot.', heat.id);
  return {
    title: `${metric === 'revenue' ? 'Revenue' : 'Orders'} trend`, scope: scopeText(f, P), question,
    caveat: cutLast ? `${shortDay(end)} looks partly loaded (${plural(pd!.orders, 'order')} vs about ${pd!.usual} on a usual day), so it's drawn dashed and left out of the trend, averages and weekday numbers.` : undefined,
    headline: `${F(t.mean)}/day · ${t.weeklyPct >= 0 ? '▲' : '▼'} ${Math.abs(t.weeklyPct).toFixed(1)}% a week`,
    sections: b.sections, script: b.script, thoughts: b.thoughts, mood: t.weeklyPct > 2 ? 'good' : t.weeklyPct < -2 ? 'bad' : 'neutral', pose: 'explain',
    followUps: ['Why did revenue change?', 'Month-end projection', 'Best days this month', `${metric === 'revenue' ? 'Orders' : 'Revenue'} trend`],
  };
}

// ---------------------------------------------------------------------------
//  Product concentration ("are we too dependent on a few products?")
// ---------------------------------------------------------------------------

export function concentrationReport(question: string, period: Period | null, f: Filters): Board {
  const b = new Builder();
  const P = latestIfEmpty(period ?? defaultMonth()).period;
  const prods = rank('revenue', 'product', f, P);
  const c = concentration(prods.map((x) => x.v));
  b.think(`Understood: how concentrated sales are across ${plural(prods.length, 'product')} ${periodWords(P)}.`);
  const tot = prods.reduce((a, x) => a + x.v, 0);
  const lz = b.add({ id: sid('cz'), kind: 'chart', title: 'Concentration curve', note: 'How fast revenue adds up, best products first', viz: { kind: 'lorenz', title: 'Curve', values: prods.map((x) => x.v), unit: 'products' } });
  const top = b.add({ id: sid('ct'), kind: 'chart', title: 'Top 10 products', viz: { kind: 'bars', title: 'Products', format: 'currency', data: prods.slice(0, 10).map((x) => ({ label: x.label, value: x.v })), highlight: [0, 1, 2], share: true } });
  b.say(`${plural(prods.length, 'product')} sold ${periodWords(P)}, worth ${moneyC(tot)}.`, lz.id);
  b.say(`The top 20% of products bring ${c.top20.toFixed(0)}% of product revenue, and the top 3 alone ${c.top3.toFixed(0)}%.`, lz.id);
  b.say(c.top3 >= 30 ? 'That is a fairly concentrated range — keep those best sellers in stock.' : 'Sales are well spread out — no single product carries the business.', top.id, 0);
  return { title: 'Product concentration', scope: scopeText(f, P), question, headline: `Top 20% → ${c.top20.toFixed(0)}% · top 3 → ${c.top3.toFixed(0)}%`, sections: b.sections, script: b.script, thoughts: b.thoughts, pose: 'jewellery', followUps: ["What's selling?", 'Top 5 categories', 'Products that dropped'] };
}

// ---------------------------------------------------------------------------
//  Who is growing? ("which state is growing fastest", "declining categories")
// ---------------------------------------------------------------------------

const DIM_WORD: Partial<Record<DimKey, [string, string]>> = {
  state: ['state', 'states'], city: ['city', 'cities'], category: ['category', 'categories'], product: ['product', 'products'],
  channel: ['channel', 'channels'], deliveryPartner: ['courier', 'couriers'], collection: ['collection', 'collections'], paymentMode: ['payment type', 'payment types'],
};

export function growthReport(question: string, dim: DimKey, metric: 'revenue' | 'orders', period: Period | null, f: Filters, down = false): Board {
  const b = new Builder();
  const L = latestDataDay() ?? todayYmd();
  const P: Period = period && period.start ? latestIfEmpty(period).period! : { start: addDays(L, -29), end: L, label: 'Last 30 days of data' };
  let Q = previousPeriod(P)!;
  const lfl = likeForLike(P, Q);
  if (lfl) Q = { ...lfl.prev, label: chartLabel(lfl.prev) };
  const Pname = lfl ? chartLabel({ ...P, end: lfl.dataEnd }) : chartLabel(P);
  const [one, many] = DIM_WORD[dim] ?? ['group', 'groups'];
  const m: MetricKey = metric === 'orders' ? 'orders' : 'revenue';
  const F = (v: number) => (metric === 'revenue' ? moneyC(v) : num(v));
  const cnt = (n: number, pre = '') => `${num(n)} ${pre}${n === 1 ? one : many}`;
  const pc = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(0)}%`;
  b.think(`Understood: which ${many} are ${down ? 'shrinking' : 'growing'} — ${metric} in ${Pname} against ${chartLabel(Q)}.`);
  const mv = movers(m, dim, f, P, Q);
  const total = mv.reduce((a, x) => a + x.prev, 0) || 1;
  // a % change on a tiny base is noise: only rank % for groups that were at least 2% of the total before
  const minBase = total * 0.02;
  const pct = (x: Mover) => (x.prev > 0 ? ((x.cur - x.prev) / x.prev) * 100 : Infinity);
  b.think(`Compared ${cnt(mv.length)}; ranked by the amount gained, and by % only where the earlier base was at least ${F(minBase)} (smaller bases swing wildly).`);
  if (!mv.length) {
    return { title: `Growth by ${one}`, scope: scopeText(f, P), question, empty: true, sections: [], script: [{ text: `I couldn't find any change by ${one} between ${chartLabel(Q)} and ${Pname}.` }], thoughts: b.thoughts, followUps: ['Revenue trend', 'How was last month?'], mood: 'neutral' };
  }
  const sorted = [...mv].sort((a, c) => (down ? a.delta - c.delta : c.delta - a.delta));
  const top = sorted.slice(0, 10);
  const div = b.add({
    id: sid('gd'), kind: 'chart', title: `${cap(one)} change in ${metric}`, note: `${Pname} vs ${chartLabel(Q)} · ${down ? 'biggest falls first' : 'biggest gains first'}`,
    viz: { kind: 'diverging', title: 'Change', format: metric === 'revenue' ? 'currency' : 'number', data: top.map((x) => ({ label: x.label, value: x.delta, note: `${F(x.prev)} → ${F(x.cur)}` })) },
  });
  const solid = mv.filter((x) => x.prev >= minBase);
  const byPct = [...solid].sort((a, c) => (down ? pct(a) - pct(c) : pct(c) - pct(a))).slice(0, 8);
  const pctSec = byPct.length >= 2 ? b.add({
    id: sid('gp'), kind: 'chart', title: `${down ? 'Fastest falling' : 'Fastest growing'} in %`, note: `Only ${many} with at least ${F(minBase)} before`,
    viz: { kind: 'diverging', title: '%', format: 'percent', data: byPct.map((x) => ({ label: x.label, value: Math.round(pct(x) * 10) / 10, note: `${F(x.prev)} → ${F(x.cur)}` })) },
  }) : null;
  const newOnes = mv.filter((x) => x.prev === 0 && x.cur > 0).sort((a, c) => c.cur - a.cur);
  const gone = mv.filter((x) => x.cur === 0 && x.prev > 0).sort((a, c) => c.prev - a.prev);
  const table = b.add({
    id: sid('gt'), kind: 'table', title: `All ${many}`, wide: true,
    table: {
      columns: [cap(one), chartLabel(Q), Pname, 'Change', '%'],
      rows: sorted.slice(0, 15).map((x) => [x.label, F(x.prev), F(x.cur), `${x.delta >= 0 ? '▲' : '▼'} ${F(Math.abs(x.delta))}`, x.prev ? pc(pct(x)) : 'new']),
      align: ['left', 'right', 'right', 'right', 'right'],
    },
  });
  const lead = sorted[0];
  const fast = byPct[0];
  if (lfl) b.say(`Data only runs to ${shortDay(lfl.dataEnd)}, so I compare ${Pname} with the same days before: ${chartLabel(Q)}.`);
  if (lead && (down ? lead.delta < 0 : lead.delta > 0)) b.say(`${down ? 'Biggest fall' : 'Growing the most'}: ${lead.label}, ${F(lead.prev)} → ${F(lead.cur)} (${lead.delta > 0 ? '+' : '−'}${F(Math.abs(lead.delta))}${lead.prev ? `, ${pc(pct(lead))}` : ', new'}).`, div.id, 0);
  else b.say(`No ${one} ${down ? 'fell' : 'grew'} between ${chartLabel(Q)} and ${Pname}.`, div.id);
  if (fast && pctSec && fast.label !== lead?.label && (down ? pct(fast) < 0 : pct(fast) > 0)) b.say(`In percentage terms, among ${many} with a real base, ${fast.label} ${down ? 'fell' : 'grew'} the fastest: ${pc(pct(fast))}.`, pctSec.id, 0);
  const counter = sorted[sorted.length - 1];
  if (counter && counter !== lead && (down ? counter.delta > 0 : counter.delta < 0)) b.say(`On the other side, ${counter.label} ${counter.delta < 0 ? 'fell' : 'grew'} by ${F(Math.abs(counter.delta))}.`, div.id, top.indexOf(counter) >= 0 ? top.indexOf(counter) : undefined);
  if (newOnes.length) b.say(`${cnt(newOnes.length, 'new ')} appeared${newOnes[0] ? `, led by ${newOnes[0].label} (${F(newOnes[0].cur)})` : ''}.`, table.id);
  if (gone.length) b.say(`${cnt(gone.length)} had sales before but none now${gone[0] ? ` — the biggest was ${gone[0].label} (${F(gone[0].prev)})` : ''}.`, table.id);
  return {
    title: `${down ? 'Shrinking' : 'Growing'} ${many}`, scope: `${scopeText(f, P)} · vs ${chartLabel(Q)}`, question,
    caveat: lfl ? `Data only runs to ${shortDay(lfl.dataEnd)}, so this compares like-for-like: ${Pname} vs ${chartLabel(Q)}.` : undefined,
    headline: lead ? `${lead.label}: ${F(lead.prev)} → ${F(lead.cur)}` : undefined,
    sections: b.sections, script: b.script, thoughts: b.thoughts, mood: down ? 'bad' : 'good', pose: 'explain',
    followUps: [lead ? `How was business in ${lead.label}?` : 'Revenue trend', `Which ${many} are ${down ? 'growing' : 'declining'}?`, 'Revenue trend', 'Why did revenue change?'],
  };
}

function defaultMonth(): Period {
  const L = latestDataDay() ?? todayYmd();
  return { start: `${L.slice(0, 7)}-01`, end: L, label: 'This month', running: true };
}
function periodWordsVs(q: Period): string {
  const w = periodWords(q);
  return w.startsWith('on ') || w.startsWith('in ') || w.startsWith('from ') ? w : `in ${w}`;
}
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
void BASE; void withPeriod;
