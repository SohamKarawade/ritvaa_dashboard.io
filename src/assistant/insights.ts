/**
 * Daily highlights, all calculated from the loaded data. Periods are counted
 * back from the latest day that has orders, compared like-for-like, and only
 * changes big enough to matter are mentioned.
 */
import type { Filters } from '@/lib/types';
import { addDays, daysBetween, parseYmd, prettyDay, todayYmd, type Period } from './dates';
import { latestDataDay, measure, oldOpen, rank } from './engine';
import { periodPatch } from './nlu';
import type { Insight, Query } from './types';
import { formatCurrency } from '@/lib/format';

const pct = (a: number, b: number) => (b ? ((a - b) / b) * 100 : NaN);
const BASE: Filters = { dateRange: 'full', channel: 'All', category: 'All', collection: 'All', brand: 'All', paymentMode: 'All', deliveryPartner: 'All', status: 'All', gender: 'All', vendor: 'All' };

export interface InsightPack { insights: Insight[]; asOf: string | null; stale: boolean }

export function dailyInsights(): InsightPack {
  const L = latestDataDay();
  if (!L) return { insights: [], asOf: null, stale: false };
  const today = todayYmd();
  const stale = daysBetween(L, today) > 2;
  const out: Insight[] = [];
  const q = (partial: Partial<Query>): Query => ({ metric: 'revenue', order: 'desc', period: null, ...partial });
  const range = (start: string, end: string, label: string): Period => ({ start, end, label });

  // 1. Last 7 days vs the 7 before
  const w1 = range(addDays(L, -6), L, `7 days to ${prettyDay(L)}`);
  const w0 = range(addDays(L, -13), addDays(L, -7), 'previous 7 days');
  const r1 = measure('revenue', BASE, w1), r0 = measure('revenue', BASE, w0);
  const o1 = measure('orders', BASE, w1), o0 = measure('orders', BASE, w0);
  const rc = pct(r1.v, r0.v);
  if (r0.n >= 5 && Number.isFinite(rc) && Math.abs(rc) >= 10) {
    out.push({
      id: 'rev7', tone: rc > 0 ? 'good' : 'bad',
      text: `Revenue is ${rc > 0 ? 'up' : 'down'} ${Math.abs(rc).toFixed(0)}% in the last 7 days (${formatCurrency(r1.v, true)} vs ${formatCurrency(r0.v, true)} the week before).`,
      query: q({ metric: 'revenue', period: w1, compare: w0 }), patch: periodPatch(w1),
    });
  } else if (o1.n) {
    out.push({
      id: 'rev7', tone: 'info',
      text: `Last 7 days: ${o1.v} orders and ${formatCurrency(r1.v, true)} revenue — steady versus the week before.`,
      query: q({ metric: 'revenue', period: w1, compare: w0 }), patch: periodPatch(w1),
    });
  }

  // 2. Month so far vs same days last month
  const ms = `${L.slice(0, 7)}-01`;
  const days = daysBetween(ms, L);
  const pm = parseYmd(ms); pm.setMonth(pm.getMonth() - 1);
  const pms = `${pm.getFullYear()}-${String(pm.getMonth() + 1).padStart(2, '0')}-01`;
  const m1 = range(ms, L, `${parseYmd(ms).toLocaleDateString('en-IN', { month: 'short' })} 1–${parseYmd(L).getDate()}`);
  const m0 = range(pms, addDays(pms, days - 1), `${pm.toLocaleDateString('en-IN', { month: 'short' })} 1–${days}`);
  const mr1 = measure('revenue', BASE, m1), mr0 = measure('revenue', BASE, m0);
  const mc = pct(mr1.v, mr0.v);
  if (mr0.n >= 5 && Number.isFinite(mc) && Math.abs(mc) >= 10 && days >= 5) {
    out.push({
      id: 'mtd', tone: mc > 0 ? 'good' : 'bad',
      text: `${m1.label}: revenue ${formatCurrency(mr1.v, true)}, ${mc > 0 ? 'ahead of' : 'behind'} ${m0.label} by ${Math.abs(mc).toFixed(0)}%.`,
      query: q({ metric: 'revenue', period: m1, compare: m0 }), patch: periodPatch(m1),
    });
  }

  // 3. Top product share (last 30 days)
  const d30 = range(addDays(L, -29), L, `30 days to ${prettyDay(L)}`);
  const prods = rank('revenue', 'product', BASE, d30);
  const prodTotal = prods.reduce((s, p) => s + p.v, 0);
  if (prods.length >= 5 && prodTotal) {
    const top3 = prods.slice(0, 3).reduce((s, p) => s + p.v, 0);
    const share = (top3 / prodTotal) * 100;
    out.push({
      id: 'top3', tone: 'info',
      text: share >= 25
        ? `Top 3 products made ${share.toFixed(0)}% of product revenue in the last 30 days — led by ${prods[0].label}.`
        : `Best seller of the last 30 days: ${prods[0].label} (${formatCurrency(prods[0].v, true)}). Sales are spread across ${prods.length} products.`,
      query: q({ metric: 'revenue', dim: 'product', topN: 5, period: d30 }), patch: periodPatch(d30),
    });
  }

  // 4. Open orders that need attention (right now)
  const pend = measure('pending', BASE, null).v;
  const pendOld = oldOpen('pending', 3);
  if (pend) {
    out.push({
      id: 'pending', tone: pendOld ? 'bad' : 'info',
      text: `${pend} orders are waiting to be dispatched${pendOld ? ` — ${pendOld} of them for more than 3 days` : ''}.`,
      query: q({ metric: 'pending', dim: 'city', period: null }), patch: { dateRange: 'full', customStart: undefined, customEnd: undefined },
    });
  }
  const transitOld = oldOpen('in_transit', 20);
  if (transitOld) {
    out.push({
      id: 'transit', tone: 'bad',
      text: `${transitOld} shipments have been in transit for more than 20 days.`,
      query: q({ metric: 'in_transit', dim: 'deliveryPartner', period: null }), patch: { dateRange: 'full', customStart: undefined, customEnd: undefined },
    });
  }

  // 5. RTO: worst state (min 10 finished shipments) in the last 30 days
  const states = rank('rto_rate', 'state', BASE, d30);
  const finished = new Map(rank('delivered', 'state', BASE, d30).map((s) => [s.label, s.v]));
  const rtoN = new Map(rank('rto', 'state', BASE, d30).map((s) => [s.label, s.v]));
  const overall = measure('rto_rate', BASE, d30).v;
  const worst = states.filter((s) => (finished.get(s.label) ?? 0) + (rtoN.get(s.label) ?? 0) >= 10).sort((a, b) => b.v - a.v)[0];
  if (worst && Number.isFinite(overall) && worst.v - overall >= 10) {
    out.push({
      id: 'rto', tone: 'bad',
      text: `${worst.label} has the highest RTO rate: ${worst.v.toFixed(0)}% vs ${overall.toFixed(0)}% overall (last 30 days).`,
      query: q({ metric: 'rto_rate', dim: 'state', topN: 10, period: d30 }), patch: periodPatch(d30),
    });
  }

  // 6. A category well below its usual level
  const prev90 = range(addDays(L, -119), addDays(L, -30), 'previous 90 days');
  const now = new Map(rank('revenue', 'category', BASE, d30).map((c) => [c.label, c.v]));
  const before = rank('revenue', 'category', BASE, prev90).filter((c) => c.v / 3 >= 20000);
  const drop = before.map((c) => ({ label: c.label, avg: c.v / 3, now: now.get(c.label) ?? 0 })).filter((c) => c.now < c.avg * 0.6).sort((a, b) => b.avg - b.now - (a.avg - a.now))[0];
  if (drop) {
    out.push({
      id: 'cat', tone: 'bad',
      text: `${drop.label} sold ${formatCurrency(drop.now, true)} in the last 30 days — below its usual ${formatCurrency(drop.avg, true)} a month.`,
      query: q({ metric: 'revenue', dim: 'category', period: d30, compare: undefined }), patch: periodPatch(d30),
    });
  }

  return { insights: out.slice(0, 5), asOf: L, stale };
}

export function insightsIntro(pack: InsightPack): string {
  if (!pack.asOf) return 'There is no order data loaded yet, so I have nothing to report.';
  if (!pack.insights.length) return `I looked through the numbers up to ${prettyDay(pack.asOf)} — nothing unusual stands out.`;
  return pack.stale
    ? `Your latest orders are from ${prettyDay(pack.asOf)}, so these are based on that. Here's what stands out:`
    : `Here's what stands out in your numbers:`;
}
