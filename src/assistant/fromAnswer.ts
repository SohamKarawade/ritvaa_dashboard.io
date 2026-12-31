/**
 * Turns an answer from the question engine (one number, a ranking, a
 * comparison …) into a Board with sections and a script that points at them.
 */
import type { Filters } from '@/lib/types';
import type { Answer, Query } from './types';
import { sid, type Board, type Section } from './board';
import { glance, withPeriod } from './skills';
import { METRIC_LABEL } from './engine';
import { displayValue, KEY_LABEL } from './vocab';
import type { Period } from './dates';

const DIM_WORD: Record<string, string> = {
  category: 'category', collection: 'collection', brand: 'brand', vendor: 'vendor', gender: 'gender', product: 'product',
  state: 'state', city: 'city', channel: 'channel', deliveryPartner: 'courier', paymentMode: 'payment mode', status: 'status',
  day: 'day', week: 'week', month: 'month', weekday: 'day of the week',
};

export function boardFromAnswer(a: Answer, q: Query, f: Filters, period: Period | null): Board {
  const sections: Section[] = [];
  const thoughts: string[] = [];
  const label = METRIC_LABEL[q.metric];
  const filt = Object.entries(f)
    .filter(([k, v]) => v && v !== 'All' && ['state', 'city', 'category', 'collection', 'brand', 'vendor', 'gender', 'channel', 'deliveryPartner', 'paymentMode', 'status'].includes(k))
    .map(([k, v]) => displayValue(k as never, String(v)));
  thoughts.push(`Understood: ${label.toLowerCase()}${q.dim ? ` by ${DIM_WORD[q.dim]}` : ''}${q.compareValues ? ` for ${q.compareValues.values.join(' vs ')}` : ''} · ${period ? period.label.toLowerCase() : 'all time'}${filt.length ? ` · ${filt.join(', ')}` : ''}.`);
  if (q.compare) thoughts.push(`Compared with ${q.compare.label.toLowerCase()}.`);
  if (['delivered', 'rto', 'cancelled', 'returned', 'delivery_days'].includes(q.metric)) thoughts.push('Counted on the day each order was delivered / returned / cancelled, like the Calendar.');
  if (['revenue', 'aov', 'units'].includes(q.metric)) thoughts.push('Left out cancelled, RTO and returned orders, same as the Overview revenue card.');
  if (q.dim) thoughts.push(`Grouped by ${DIM_WORD[q.dim]} and sorted ${q.order === 'asc' ? 'lowest' : 'highest'} first.`);
  if (q.excludeStatus) thoughts.push(`Left out ${q.excludeStatus.replace('_', ' ')} orders.`);

  const kpi = a.kpis.length ? {
    id: sid('ak'), kind: 'kpis' as const, cols: Math.min(5, Math.max(2, a.kpis.length)) as 2 | 3 | 4 | 5,
    items: a.kpis.map((k) => ({ label: k.label, value: k.value, delta: k.sub, deltaTone: k.tone === 'up' ? 'good' as const : k.tone === 'down' ? 'bad' as const : 'neutral' as const })),
  } : null;
  if (kpi) sections.push(kpi);
  const chart = a.viz ? { id: sid('ac'), kind: 'chart' as const, title: a.viz.title, viz: a.viz, wide: a.viz.kind === 'line' || a.viz.kind === 'compareLine' || !a.table } : null;
  if (chart) sections.push(chart);
  const table = a.table ? { id: sid('at'), kind: 'table' as const, title: q.dim ? `${label} by ${DIM_WORD[q.dim]}` : 'Details', table: a.table } : null;
  if (table) sections.push(table);
  const bullets = a.detailed.filter((l) => l.startsWith('•')).map((l) => l.replace(/^•\s*/, ''));
  const words = a.detailed.filter((l) => !l.startsWith('•') && !l.startsWith('('));
  const list = bullets.length ? { id: sid('al'), kind: 'list' as const, title: 'Worth knowing', items: bullets.map((t) => ({ text: t, tone: 'info' as const })) } : null;
  if (list) sections.push(list);
  // single number -> show the rest of that period too
  if (!q.dim && !q.compare && !q.compareValues && !a.empty) {
    const g = glance(period, f);
    if (g) sections.push(g);
  }

  const script: Board['script'] = [];
  if (a.empty) script.push({ text: a.detailed[0] ?? 'No data for that.' });
  else {
    // say the lines in their own order; bullets light up their row in "Worth knowing"
    let bi = 0, wi = 0, said = 0;
    for (const raw of a.detailed) {
      if (raw.startsWith('(')) continue;
      if (raw.startsWith('•')) {
        const t = raw.replace(/^•\s*/, '');
        if (bi < 5) script.push({ text: t.endsWith('.') ? t : `${t}.`, focus: list?.id, item: bi });
        bi++;
      } else {
        const header = raw.trim().endsWith(':');
        script.push({ text: raw, focus: header ? list?.id ?? table?.id : wi === 0 ? kpi?.id ?? chart?.id : wi === 1 && !header ? kpi?.id ?? chart?.id : table?.id ?? chart?.id, item: header ? bi : wi === 0 && kpi ? 0 : wi === 1 && kpi && kpi.items.length > 1 ? 1 : undefined });
        wi++;
      }
      if (++said >= 9) break;
    }
    void words;
    if (chart && !script.some((s) => s.focus === chart.id) && (q.dim || q.compare)) script.push({ text: q.dim ? `The chart shows every ${DIM_WORD[q.dim]}.` : 'The chart shows it day by day.', focus: chart.id });
  }
  const followUps: string[] = [];
  if (!q.compare) followUps.push(period?.key === 'yesterday' ? 'Compare with the day before' : 'Compare with the period before');
  if (!q.dim) followUps.push(`${label} by state`, `${label} by category`);
  if (q.dim) followUps.push(`Top 3 ${DIM_WORD[q.dim]}s`, 'Show it as a share');
  if (a.drillKey && a.table?.rows[0]) followUps.push(`Only ${String(a.table.rows[0][a.table.columns[0] === '#' ? 1 : 0])}`);
  followUps.push('How was the business that period?');
  return {
    title: a.title, scope: a.scope, question: a.question, headline: a.onPoint,
    sections, script, thoughts, followUps: followUps.slice(0, 5),
    empty: a.empty,
    mood: kpi?.items[0]?.deltaTone ?? 'neutral',
    pose: q.dim === 'product' ? 'jewellery' : undefined,
    open: { page: ['deliveryPartner'].includes(q.dim ?? '') ? 'delivery-partners' : 'overview', label: 'Open on the dashboard', patch: withPeriod(f, period) },
  };
}

export { KEY_LABEL };
