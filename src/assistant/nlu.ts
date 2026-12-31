/**
 * Understands a typed / spoken question and turns it into a safe, structured
 * intent. No AI service: a rule-based reader that knows the dashboard's own
 * words (metrics, filters, dates) and the values in your data. It never runs
 * code or SQL — only intents from the allow-list in types.ts.
 */
import type { Filters, PageKey } from '@/lib/types';
import { findPeriods, currentFor, previousPeriod, thisMonth, type Period, wordNumber } from './dates';
import { getVocab, KEY_LABEL, displayValue } from './vocab';
import { FILTER_KEYS, type AckKind, type DimKey, type FilterKey, type Intent, type MetricKey, type Query } from './types';

export interface Ctx {
  last?: Query;
  /** Filter keys the assistant set most recently ("remove that filter"). */
  lastKeys: FilterKey[];
  pending?: { key: FilterKey };
}

// ---------------------------------------------------------------------------
//  Word lists
// ---------------------------------------------------------------------------

const METRIC_RULES: [RegExp, MetricKey][] = [
  [/\b(rto|return to origin|returned to origin) (rate|ratio|percent|percentage|%)|\brto ?%/, 'rto_rate'],
  [/\b(cancel+ation|cancel+ed) (rate|ratio|percent|percentage|%)/, 'cancel_rate'],
  [/\b(delivery|success|delivered) (rate|ratio|percent|percentage|%)|\bsuccess rate\b/, 'delivery_rate'],
  [/\bcod (share|ratio|percent|percentage|%|mix)\b|\bhow (many|much) .*\bcod\b.*\b(share|percent)/, 'cod_share'],
  [/\b(delivery time|days to deliver|time to deliver|how long .*deliver|transit time|delivery days|average days)\b/, 'delivery_days'],
  [/\b(aov|average order value|avg order value|average order|average bill|avg bill|basket size|average ticket|order value average)\b/, 'aov'],
  [/\b(rto|rtos|return to origin|returned to origin)\b/, 'rto'],
  [/\b(cancel+ed|cancel+ations?|cancels)\b/, 'cancelled'],
  [/\b(pending|awaiting dispatch|not (yet )?(shipped|dispatched)|to be shipped|unshipped)\b/, 'pending'],
  [/\b(in transit|intransit|on the way|on the road|being shipped|shipped)\b/, 'in_transit'],
  [/\b(returns|returned)\b/, 'returned'],
  [/\b(delivered|deliveries|got delivered)\b/, 'delivered'],
  [/\b(units|pieces|quantity|qty|items sold|pcs|selling the most|sold the most|sells the most|best ?sellers?|best ?selling|bestselling|most sold|top selling)\b/, 'units'],
  [/\b(customers?|buyers?|clients?|shoppers?)\b/, 'customers'],
  [/\b(sales|revenue|turnover|income|earnings|money|business|gmv|amount|value|rupees|made|earned|sold for)\b/, 'revenue'],
  [/\b(orders?|order count|bookings?|purchases?)\b/, 'orders'],
];

const DIM_RULES: [RegExp, DimKey][] = [
  [/\b(products?|items?|skus?|designs?|pieces|articles?)\b/, 'product'],
  [/\b(categor(y|ies)|product types?|types?)\b/, 'category'],
  [/\b(collections?)\b/, 'collection'],
  [/\b(brands?)\b/, 'brand'],
  [/\b(vendors?|suppliers?|karigars?|manufacturers?)\b/, 'vendor'],
  [/\b(genders?)\b/, 'gender'],
  [/\b(states?|regions?)\b/, 'state'],
  [/\b(cit(y|ies)|locations?|towns?)\b/, 'city'],
  [/\b(channels?|platforms?|marketplaces?|sources?)\b/, 'channel'],
  [/\b(couriers?|delivery partners?|partners?|logistics|shipping (companies|partners))\b/, 'deliveryPartner'],
  [/\b(payment (modes?|methods?|types?)|cod (vs|versus|and) prepaid|prepaid (vs|versus|and) cod)\b/, 'paymentMode'],
  [/\b(status(es)?|stage)\b/, 'status'],
  [/\b(weekdays?|day of (the )?week|days of (the )?week)\b/, 'weekday'],
  [/\b(daily|day by day|per day|each day|every day|day wise|day-wise|by day|by date|date wise)\b/, 'day'],
  [/\b(weekly|week by week|per week|each week|week wise|by week)\b/, 'week'],
  [/\b(monthly|month by month|per month|each month|month wise|by month)\b/, 'month'],
];
const DIM_FILTER: Partial<Record<DimKey, FilterKey>> = {
  category: 'category', collection: 'collection', brand: 'brand', vendor: 'vendor', gender: 'gender',
  state: 'state', city: 'city', channel: 'channel', deliveryPartner: 'deliveryPartner', paymentMode: 'paymentMode', status: 'status',
};
const FILTER_WORD: [RegExp, FilterKey][] = [
  [/\bcit(y|ies)\b/, 'city'], [/\bstates?\b/, 'state'], [/\bcategor(y|ies)\b/, 'category'], [/\bcollections?\b/, 'collection'],
  [/\bbrands?\b/, 'brand'], [/\bchannels?\b/, 'channel'], [/\b(couriers?|partners?)\b/, 'deliveryPartner'], [/\bvendors?\b/, 'vendor'],
  [/\bgenders?\b/, 'gender'], [/\bstatus(es)?\b/, 'status'], [/\bpayments?\b/, 'paymentMode'],
];

const PAGES: [RegExp, PageKey, string][] = [
  [/\bcalendar\b/, 'calendar', 'Calendar'],
  [/\b(e-?commerce|ecom)( team)? page\b|\b(open|show|go to)\b.*\b(e-?commerce|ecom) team\b/, 'team-ecommerce', 'Ecommerce team'],
  [/\bcrm team page\b|\bcrm page\b|\b(open|show|go to)\b.*\bcrm team\b/, 'team-crm', 'CRM team'],
  [/\b(inventory|qc|dispatch)( team)? page\b|\b(open|show|go to)\b.*\binventory team\b/, 'team-inventory', 'Inventory team'],
  [/\bmarketplace( team)? page\b|\b(open|show|go to)\b.*\bmarketplace( team)?\b/, 'team-marketplace', 'Marketplace team'],
  [/\b(delivery partners?|couriers?|partners?)( page)?\b/, 'delivery-partners', 'Delivery Partners'],
  [/\bdelivery( page)?\b/, 'delivery', 'Delivery'],
  [/\b(store|odoo|offline)( dashboard| page)?\b/, 'store-overview', 'Store Dashboard'],
  [/\b(overview|home|main)( page| dashboard)?\b/, 'overview', 'Overview'],
];

const NUMBER_WORDS = /\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty|ninety|hundred)\b/g;

export function normalise(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/₹/g, ' rupees ')
    .replace(/%/g, ' % ')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9%'/\- ]+/g, ' ')
    .replace(NUMBER_WORDS, (w) => String(wordNumber(w) ?? w))
    .replace(/\s+/g, ' ')
    .trim();
}

interface FoundValue { key: FilterKey; value: string; at: number; words: number }

/** Longest-first scan for filter values ("navi mumbai" before "mumbai"). */
function scanValues(text: string, skip: [number, number][]): FoundValue[] {
  const vocab = getVocab();
  const tokens: { w: string; at: number }[] = [];
  const re = /[a-z0-9']+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) tokens.push({ w: m[0].replace(/'s$/, ''), at: m.index });
  const used = new Array(tokens.length).fill(false);
  const out: FoundValue[] = [];
  for (let n = Math.min(vocab.maxWords, 5); n >= 1; n--) {
    for (let i = 0; i + n <= tokens.length; i++) {
      if (used.slice(i, i + n).some(Boolean)) continue;
      const at = tokens[i].at;
      if (skip.some(([a, b]) => at >= a && at < b)) continue;
      const phrase = tokens.slice(i, i + n).map((t) => t.w).join(' ');
      if (n === 1 && STOP.has(phrase)) continue;
      const hits = vocab.index.get(phrase);
      if (!hits) continue;
      for (const h of hits) out.push({ key: h.key, value: h.value, at, words: n });
      for (let j = i; j < i + n; j++) used[j] = true;
    }
  }
  return out.sort((a, b) => a.at - b.at);
}
// Common words that also happen to be names of things in the data.
const STOP = new Set(['in', 'on', 'the', 'a', 'an', 'of', 'to', 'and', 'or', 'me', 'my', 'show', 'all', 'top', 'best', 'set', 'sets', 'new', 'old', 'it', 'is', 'last', 'this', 'that', 'now', 'today', 'house', 'post', 'air', 'india', 'online', 'order', 'orders', 'sale', 'sales', 'gift', 'value', 'shipping']);

function pick<T>(rules: [RegExp, T][], text: string): { v: T; at: number } | null {
  let best: { v: T; at: number } | null = null;
  for (const [re, v] of rules) {
    const m = re.exec(text);
    if (m && (!best || rules.findIndex((r) => r[1] === v) < rules.findIndex((r) => r[1] === best!.v))) best = { v, at: m.index };
  }
  return best;
}

/** Rupee-y words aren't a dimension: "top 5 products by revenue" keeps product. */
function findDim(text: string): DimKey | undefined {
  const byMatch = /\b(?:by|per|across|wise|which|each|every|break(?:\s+\w+){0,2}\s+down\s+by|split\s+by|group(?:ed)?\s+by)\s+([a-z ]+)/.exec(text);
  if (byMatch) {
    const d = pick(DIM_RULES, byMatch[1]);
    if (d) return d.v;
  }
  const d = pick(DIM_RULES, text);
  return d?.v;
}

// ---------------------------------------------------------------------------

export function parse(raw: string, ctx: Ctx, filters: Filters): Intent {
  const text = normalise(raw);
  if (!text) return { kind: 'unknown' };
  const vocab = getVocab();

  // ---- small talk / modes / help ----
  if (/^(hi|hello|hey|hii+|namaste|good (morning|afternoon|evening)|yo)( there)?( bot| buddy| robot)?$/.test(text)) {
    return { kind: 'smalltalk', reply: 'Hey! Ask me about sales, orders, RTO, products, cities — anything in your dashboard.' };
  }
  if (/^(thanks|thank you|thx|great|awesome|nice|good job|well done|cool|ok|okay|perfect)( thanks| thank you| buddy| bot)?$/.test(text)) {
    return { kind: 'smalltalk', reply: 'Happy to help! What should we look at next?' };
  }
  if (/\b(who are you|your name|what are you)\b/.test(text)) {
    return { kind: 'smalltalk', reply: "I'm your Ritvaa data buddy. I read your dashboard's numbers and show them to you — ask me anything about orders, sales or deliveries." };
  }
  if (/\b(on ?point|short answers?|numbers? only|just (the )?numbers?)\b/.test(text) && /\b(mode|switch|answers?|give|use|only)\b/.test(text)) return { kind: 'mode', mode: 'onpoint' };
  if (/\b(detailed|details|explain more|full explanation|in detail)\b/.test(text) && /\b(mode|switch|answers?|give|use)\b/.test(text)) return { kind: 'mode', mode: 'detailed' };
  if (/\b(what can you do|how (do|can) i use you|what (should|can) i ask|help me|^help$|commands)\b/.test(text)) return { kind: 'help' };

  // ---- reset / remove filters ----
  if (/\b(remove|clear|reset|drop|undo|delete)\b.*\b(all|every)\b.*\bfilters?\b|\b(reset|clear)\b.*\b(filters?|dashboard|everything|all)\b|\bshow (me )?everything( again)?\b|\bstart (over|fresh|again)\b|\bno filters?\b|\bremove (all )?filters\b/.test(text)) {
    return { kind: 'reset' };
  }
  const removeVerb = /\b(remove|clear|drop|undo|cancel|take off|get rid of|without)\b/.test(text);
  if (removeVerb && /\b(that|this|the last|last|those)\b.*\bfilters?\b|^(remove|undo|clear) (it|that|this)$/.test(text)) {
    return ctx.lastKeys.length ? { kind: 'remove', keys: [ctx.lastKeys[ctx.lastKeys.length - 1]] } : { kind: 'smalltalk', reply: "I haven't set any filter yet — nothing to remove." };
  }
  if (removeVerb && /\bfilters?\b/.test(text)) {
    const keys = FILTER_WORD.filter(([re]) => re.test(text)).map(([, k]) => k);
    if (/\b(date|period|time)\b/.test(text)) return { kind: 'remove', keys: [...keys, 'date'] };
    if (keys.length) return { kind: 'remove', keys };
  }
  if (/\b(all|every|any) (cit(y|ies)|states?|categor(y|ies)|collections?|brands?|channels?|couriers?|partners?|vendors?|status(es)?|payments?)\b/.test(text) && /\b(show|back|again|remove|clear|switch|go)\b/.test(text)) {
    return { kind: 'remove', keys: FILTER_WORD.filter(([re]) => re.test(text)).map(([, k]) => k) };
  }
  if (/\b(all time|full period|all dates|remove (the )?date)\b/.test(text) && /\b(show|back|switch|remove|go)\b/.test(text) && !/\b(sales|orders|revenue|rto)\b/.test(text)) {
    return { kind: 'remove', keys: ['date'] };
  }

  // ---- open a page ----
  if (/\b(open|go to|goto|take me to|switch to|navigate to|show me the|bring up)\b/.test(text) && /\b(page|dashboard|calendar|screen|tab)\b/.test(text)) {
    for (const [re, page, label] of PAGES) if (re.test(text)) return { kind: 'navigate', page, label };
  }

  // ---- daily overview ----
  if (/\b(today'?s? )?(overview|insights?|summary|highlights|brief|briefing|report card)\b|\bhow('?s| is| are)? (the )?(business|we|things|sales) (doing|going|looking)\b|\banything (interesting|new|important)\b|\bwhat'?s (new|happening|up)\b/.test(text)
    && !/\b(by|per|compare|vs|top)\b/.test(text)) {
    return { kind: 'insights' };
  }

  // ---- not in the data ----
  if (/\b(profit|margin|cost price|making charge|inventory|stock|in stock|ad spend|ads|roas|cac|visitors|traffic|conversion rate|footfall|website visits|gold rate)\b/.test(text)) {
    const what = (/\b(profit|margin|cost price|making charge)\b/.test(text) && 'profit and margins (there is no cost price in the online data)')
      || (/\b(inventory|stock|in stock)\b/.test(text) && 'stock / inventory')
      || (/\b(ad spend|ads|roas|cac)\b/.test(text) && 'ad spend')
      || 'website visitors and conversion';
    return { kind: 'unsupported', reply: `I don't have ${what} in the dashboard data, so I can't answer that without guessing. I can show sales, orders, RTO, cancellations, products, cities, couriers and more.` };
  }

  // ---- what was said ----
  const periods = findPeriods(text);
  const periodSpans: [number, number][] = periods.map((p) => [p.at, p.at + 1 + p.period.label.length]);
  let values = scanValues(text, []);
  // "returns"/"delivered" are both status values and metrics: decided below.

  // Answer to "which category?" from the previous turn.
  if (ctx.pending) {
    const key = ctx.pending.key;
    const hit = values.find((v) => v.key === key);
    if (hit) {
      return filterOnly(key, hit.value, ctx, filters);
    }
    if (/^(all|any|everything|none|no)$/.test(text)) return { kind: 'remove', keys: [key] };
  }

  const metricHit = pick(METRIC_RULES, text);
  let metric = metricHit?.v;
  let dim = findDim(text);
  const compareWord = /\b(compare|compared|comparison|vs|versus|against|relative to|than)\b/.test(text);
  const why = /^why\b|\bwhy (did|is|are|was|were|has|have|do|does)\b|\bwhat (caused|happened|is causing|drove)\b|\breasons?\b|\bexplain (the )?(drop|increase|decline|fall|rise|change|dip|jump)\b/.test(text);
  const topM = /\b(top|best|highest|biggest|leading|most|maximum|max|largest)\b(?:\s+(\d+))?/.exec(text);
  const botM = /\b(bottom|worst|lowest|least|minimum|min|smallest|slowest|weakest)\b(?:\s+(\d+))?/.exec(text);
  const lastN = /\b(?:top|bottom|best|worst|first|last)\s+(\d+)\b/.exec(text);
  const shareWord = /\b(share|split|mix|proportion|percentage|breakdown|distribution|pie|donut)\b/.test(text);
  const trendWord = /\b(trend|over time|graph|chart|line|daily|day by day|progress|movement|how did .* go|going)\b/.test(text);
  const questionWord = /^(how many|how much|what|whats|what's|total|count|number of|tell me)\b|\b(how many|how much|total|number of)\b/.test(text);
  const showWord = /^(show|display|give|pull|list|get|let me see|bring)|\b(show|display|pull up|list)\b/.test(text);
  const onlyWord = /\b(only|just|filter|filtered|narrow|restrict|limit|focus on|specifically)\b/.test(text);
  const excludeM = /\b(filter out|exclude|excluding|without|except|leave out|remove|ignore|minus)\s+(the\s+)?(cancel+ed|cancel+ations|rto|rtos|returned|returns|pending|delivered|in transit)\b/.exec(text);
  const followUpWord = /\b(it|that|those|them|these|this one|same|now|also|instead|what about|how about|and for)\b/.test(text);

  // Status words: a metric when asked about ("how many delivered"), a filter when shown ("only delivered orders").
  let statusFilter: string | undefined;
  const statusVals = values.filter((v) => v.key === 'status');
  values = values.filter((v) => v.key !== 'status');
  if (statusVals.length && !excludeM) {
    const sv = statusVals[0].value;
    const rateMetric = !!metric && ['rto_rate', 'cancel_rate', 'delivery_rate', 'delivery_days', 'cod_share'].includes(metric);
    const asFilter = !rateMetric && (onlyWord || (showWord && /\borders?\b/.test(text) && !questionWord) || (!!metric && !['delivered', 'rto', 'cancelled', 'returned', 'pending', 'in_transit'].includes(metric)));
    if (asFilter) {
      statusFilter = sv;
      if (metric && ['delivered', 'rto', 'cancelled', 'returned', 'pending', 'in_transit'].includes(metric)) metric = /\b(sales|revenue|value|amount)\b/.test(text) ? 'revenue' : 'orders';
    }
  }
  // payment words like "cod" inside "cod share" are the metric, not a filter
  if (metric === 'cod_share') values = values.filter((v) => v.key !== 'paymentMode');

  // ---- "filter by category" with no value -> ask which ----
  const filterAsk = /\b(filter|narrow|only|just)\b.*\b(by|on|for|to)?\s*(cit(y|ies)|states?|categor(y|ies)|collections?|brands?|channels?|couriers?|partners?|vendors?|genders?|payments?)\b/.exec(text);
  if (filterAsk && !values.length && !statusFilter) {
    const key = FILTER_WORD.find(([re]) => re.test(filterAsk[0]))?.[1];
    if (key) {
      const opts = vocab.values[key].slice(0, 8).map((v) => displayValue(key, v));
      return { kind: 'clarify', key, question: `You got it! Which ${KEY_LABEL[key]} would you like to look at?`, options: opts };
    }
  }

  // ---- dimension vs. value ("by category" vs. "category chain") ----
  if (dim && DIM_FILTER[dim] && values.some((v) => v.key === DIM_FILTER[dim!]) && !/\b(by|per|which|wise|each|across|break)\b/.test(text)) {
    dim = undefined;
  }
  // product words after "top" mean products; a category value + "products" = products of that category
  if (dim === 'product' && /\b(categor(y|ies)|collections?)\b/.test(text) && /\b(by|per|which)\b/.test(text)) dim = findDim(text.replace(/\b(products?|items?)\b/g, ''));
  if (!dim && (topM || botM) && /\b(products?|items?|designs?|skus?|pieces)\b/.test(text)) dim = 'product';
  // "which city has most orders" / "where do orders come from"
  if (!dim && /\bwhere\b.*\b(from|come)\b/.test(text)) dim = 'state';

  // nothing understood at all
  const hasSomething = !!(metric || dim || values.length || periods.length || statusFilter || compareWord || why || topM || botM || excludeM);
  if (!hasSomething) return { kind: 'unknown' };

  // ---- build the query (follow-ups reuse the last one) ----
  const last = ctx.last;
  // a fresh question names its own dates AND what to rank; a follow-up only changes one of them
  const isFollowUp = !!last && !metric && (followUpWord || (!periods.length && (!!values.length || !!dim || compareWord || !!topM || !!botM || !!statusFilter)) || (!!periods.length && !dim && !topM && !botM));
  if (!metric) {
    if (isFollowUp && last) metric = last.metric;
    else if (dim === 'product') metric = /\b(sell|selling|sold|popular|units|pieces)\b/.test(text) ? 'units' : 'revenue';
    else if (why) metric = 'revenue';
    else metric = statusFilter ? 'orders' : values.length || periods.length ? 'orders' : 'revenue';
  }
  if (dim === 'product' && metric === 'orders' && /\b(sell|selling|sold|popular)\b/.test(text)) metric = 'units';

  const q: Query = {
    metric,
    dim: dim ?? (isFollowUp && last && !values.length && !periods.length && !compareWord ? last.dim : undefined),
    order: botM && (!topM || botM.index < topM.index) ? 'asc' : 'desc',
    period: null,
    why,
    share: shareWord,
  };
  // keep the last breakdown when only refining ("only Mumbai", "now for last month")
  if (!dim && isFollowUp && last?.dim && (values.length || periods.length || statusFilter) && !questionWord) q.dim = last.dim;

  const n = lastN ? Number(lastN[1]) : topM?.[2] ? Number(topM[2]) : botM?.[2] ? Number(botM[2]) : undefined;
  if (n) q.topN = Math.min(50, n);
  else if (topM || botM) q.topN = /\b(most|highest|biggest|best|maximum|max|largest|lowest|least|worst)\b/.test(text) && !/\bproducts\b|\bitems\b/.test(text) && /\b(which|what)\b/.test(text) ? 1 : 5;
  if (q.dim && !q.topN && isFollowUp && last?.topN && last.dim === q.dim) q.topN = last.topN;

  if (excludeM) {
    const w = excludeM[3];
    q.excludeStatus = /cancel/.test(w) ? 'cancelled' : /rto/.test(w) ? 'rto' : /return/.test(w) ? 'returned' : /pending/.test(w) ? 'pending' : /transit/.test(w) ? 'in_transit' : 'delivered';
    if (metric === 'cancelled' || metric === 'rto') q.metric = 'orders';
  }

  // ---- dates & comparison ----
  const patch: Partial<Filters> = {};
  let ack: AckKind = q.dim ? (q.topN ? 'top' : 'breakdown') : questionWord ? 'number' : 'show';
  if (compareWord || why) {
    // "Mumbai vs Delhi": each name can be a city and a state — pick the type they all share
    const spots = [...new Set(values.map((v) => v.at))];
    const shared = spots.length >= 2
      ? (['city', 'state', 'category', 'collection', 'brand', 'vendor', 'channel', 'deliveryPartner', 'paymentMode', 'gender'] as FilterKey[])
        .find((k) => spots.every((at) => values.some((v) => v.at === at && v.key === k)))
      : undefined;
    const sameKey = !!shared;
    if (compareWord && sameKey) {
      q.compareValues = { key: shared!, values: [...new Set(values.filter((v) => v.key === shared).map((v) => v.value))] };
      values = [];
      ack = 'compare';
    } else {
      let base: Period | null = null;
      let other: Period | null = null;
      if (periods.length >= 2) { base = periods[0].period; other = periods[1].period; }
      else if (periods.length === 1) {
        const p = periods[0].period;
        const current = last?.period ?? null;
        // "compare WITH last month" -> the period is the other side; "why … in september" / "compare september" -> that period vs the one before
        const before = text.slice(Math.max(0, periods[0].at - 14), periods[0].at);
        const isOther = compareWord && /\b(with|to|vs|versus|against|than)\s+(the\s+)?$/.test(before);
        if (why || !isOther) {
          base = p; other = previousPeriod(p);
        } else {
          base = current && current.key !== 'full' && current.start !== p.start ? current : currentFor(p);
          other = p;
          if (base.start === other.start) { base = p; other = previousPeriod(p); }
        }
      } else {
        // "compare with the previous period" / "why did sales drop" -> current range vs the one before
        base = last?.period && last.period.key !== 'full' ? last.period : periodFromFilters(filters) ?? thisMonth();
        other = previousPeriod(base);
      }
      if (base && other) {
        q.period = base;
        q.compare = other;
        ack = why ? 'why' : 'compare';
      } else if (base) {
        q.period = base;
      }
    }
  }
  if (!q.period && periods.length) q.period = periods[0].period;
  if (!q.period && isFollowUp && last?.period && !periods.length) q.period = last.period;
  if (!q.compare && isFollowUp && last?.compare && !periods.length && !compareWord && (values.length || statusFilter)) {
    q.compare = last.compare;
    q.period = last.period;
    ack = 'compare';
  }
  if (!q.period && !periods.length && (q.metric === 'pending' || q.metric === 'in_transit') && !q.compare) q.period = { start: '', end: '', label: 'All time', key: 'full' };
  if (q.period) Object.assign(patch, periodPatch(q.period));

  // ---- filters ----
  const byKey = new Map<FilterKey, string>();
  for (const v of values) {
    // a value that is also a brand and a collection (e.g. Veedika): follow the words around it
    if (byKey.has(v.key)) continue;
    const others = values.filter((o) => o.at === v.at && o.key !== v.key);
    if (others.length) {
      const near = text.slice(v.at, v.at + 40);
      const want = FILTER_WORD.find(([re]) => re.test(near))?.[1];
      if (want && want !== v.key && others.some((o) => o.key === want)) continue;
      if (!want && v.key !== 'brand' && others.some((o) => o.key === 'brand')) continue;
      if (!want && v.key === 'state' && others.some((o) => o.key === 'city')) continue;
    }
    byKey.set(v.key, v.value);
  }
  if (statusFilter) byKey.set('status', statusFilter);
  for (const [k, v] of byKey) {
    // the breakdown dimension itself isn't filtered ("orders by city in Mumbai" -> keep city filter, drop breakdown)
    if (q.dim && DIM_FILTER[q.dim] === k) q.dim = undefined;
    (patch as Record<string, string>)[k] = v;
  }
  if (q.dim === undefined && q.topN && !q.compareValues) q.topN = undefined;
  if (byKey.size && !q.dim && !q.compare && ack !== 'number') ack = 'filter';
  if (trendWord && !q.dim && !q.compare) q.trend = true;
  if (showWord && !q.dim && !q.compare && q.period && q.period.start !== q.period.end && !questionWord) q.trend = true;

  return { kind: 'query', query: q, patch, ack };
}

/** Filter values named in the text ("mumbai", "chains", "cod") as dashboard filters. */
export function extractValues(raw: string): Partial<Filters> {
  const text = normalise(raw);
  const vals = scanValues(text, []);
  const out: Record<string, string> = {};
  for (const v of vals) {
    if (out[v.key]) continue;
    const others = vals.filter((o) => o.at === v.at && o.key !== v.key);
    if (others.length) {
      const near = text.slice(v.at, v.at + 40);
      const want = FILTER_WORD.find(([re]) => re.test(near))?.[1];
      if (want && want !== v.key && others.some((o) => o.key === want)) continue;
      if (!want && v.key !== 'brand' && others.some((o) => o.key === 'brand')) continue;
      if (!want && v.key === 'state' && others.some((o) => o.key === 'city')) continue;
    }
    out[v.key] = v.value;
  }
  return out as Partial<Filters>;
}

function filterOnly(key: FilterKey, value: string, ctx: Ctx, filters: Filters): Intent {
  const last = ctx.last;
  const q: Query = last ? { ...last } : { metric: 'orders', order: 'desc', period: periodFromFilters(filters) };
  if (q.dim && DIM_FILTER[q.dim] === key) q.dim = undefined;
  return { kind: 'query', query: q, patch: { [key]: value } as Partial<Filters>, ack: 'filter' };
}

export function periodPatch(p: Period): Partial<Filters> {
  if (p.key && p.key !== 'full') return { dateRange: p.key, customStart: undefined, customEnd: undefined };
  if (p.key === 'full' || !p.start) return { dateRange: 'full', customStart: undefined, customEnd: undefined };
  return { dateRange: 'custom', customStart: p.start, customEnd: p.end };
}

/** The dashboard's current date filter as a Period (null = all time). */
export function periodFromFilters(f: Filters): Period | null {
  const now = new Date();
  const y = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  switch (f.dateRange) {
    case 'today': return { start: y(now), end: y(now), label: 'Today', key: 'today', running: true };
    case 'yesterday': { const d = new Date(now); d.setDate(d.getDate() - 1); return { start: y(d), end: y(d), label: 'Yesterday', key: 'yesterday' }; }
    case 'this_month': return thisMonth();
    case 'last_month': { const s = new Date(now.getFullYear(), now.getMonth() - 1, 1); const e = new Date(now.getFullYear(), now.getMonth(), 0); return { start: y(s), end: y(e), label: 'Last month', key: 'last_month' }; }
    case 'custom': return f.customStart || f.customEnd ? { start: f.customStart ?? '', end: f.customEnd ?? y(now), label: `${f.customStart ?? '…'} to ${f.customEnd ?? 'today'}` } : null;
    default: return null;
  }
}

export { FILTER_KEYS };
