/**
 * The robot's thinking: cleans the question (spelling, Hinglish), decides
 * what is being asked, picks the right skill or the question engine, keeps
 * the conversation context for follow-ups ("and the day before?", "only
 * Mumbai"), and returns a Board to show and a script to say.
 *
 * Everything runs in the browser on the dashboard's own data — no AI
 * service, nothing paid, nothing sent anywhere.
 */
import type { Filters } from '@/lib/types';
import { clean } from './lang';
import { parse, normalise, extractValues, type Ctx } from './nlu';
import { run } from './engine';
import { addDays, daysBetween, findPeriods, previousPeriod, yesterday, today, type Period } from './dates';
import { findPage, findTerm, PAGES_INFO } from './knowledge';
import {
  BASE, businessReport, deliveryReport, courierReport, teamReport, orderReport, findOrder, productReport, geoReport,
  paymentReport, storeReport, bestDays, projection, customerReport, explainTerm, explainPage, insightsBoard, helpBoard,
  latestIfEmpty, periodWords, monthLabel, compareValuesReport,
} from './skills';
import { whyReport, trendReport, concentrationReport, growthReport } from './skills2';
import type { DimKey } from './types';
import { boardFromAnswer } from './fromAnswer';
import { latestDataDay } from './engine';
import type { Board, BotReply } from './board';
import { FILTER_KEYS, type FilterKey, type Query } from './types';
import { KEY_LABEL, displayValue } from './vocab';

export type Mode = 'onpoint' | 'detailed';

type SkillKind = 'why' | 'trend' | 'business' | 'delivery' | 'courier' | 'team' | 'order' | 'products' | 'geo' | 'payment' | 'store' | 'best' | 'worst' | 'projection' | 'customers' | 'insights';

interface Last {
  skill?: SkillKind;
  period: Period | null;
  compare?: Period | null;
  team?: string;
  order?: string;
  query?: Query;
}

// ---------------------------------------------------------------------------
//  What is being asked
// ---------------------------------------------------------------------------

const T = {
  hello: /^(hi+|hello+|hey+|hii+|helo|namaste|namaskar|good (morning|afternoon|evening)|yo|hola|sup|wassup)( there)?( bot| buddy| robot| dost)?$/,
  thanks: /^(thanks|thank you|thank u|thx|ty|great|awesome|nice|good job|well done|cool|ok|okay|perfect|superb|amazing|wow|shukriya|dhanyavad|mast|badhiya)( thanks| thank you| buddy| bot| yaar)?!*$/,
  who: /\b(who are you|your name|what are you|what is your name|introduce yourself|tum kaun)\b/,
  howAreYou: /\b(how are you|how r you|how are u|how're you|how do you do|kaise ho|kya haal)\b/,
  joke: /\b(joke|funny|make me laugh)\b/,
  help: /\b(what can you do|how (do|can|should) i use you|what (should|can) i ask|help me|^help$|commands|capabilities|what do you know|features)\b/,
  insights: /\b(insights?|highlights?|anything (interesting|unusual|important|new)|what stands out|alerts?|what should i (know|look at|worry about)|anomal(y|ies)|red flags?|problems?|issues?)\b/,
  why: /^why\b|\bwhy (did|is|are|was|were|has|have|do|does|so)\b|\bwhat (caused|happened to|is causing|drove|explains|made)\b|\breasons? (for|behind|of)\b|\bexplain (the |this |that )?(drop|increase|decline|fall|rise|change|dip|jump|growth)\b|\b(drivers?|root cause)\b/,
  trend: /\b(trend|trends|trending|growth|growing|momentum|direction|over time|progress(ing)?|how (are|is) (sales|revenue|orders|business) (moving|going|trending)|going up or down)\b/,
  growth: /\b(grow(ing|th|n)?|declin(e|es|ing)|shrink(ing)?|falling|dropping|rising|gaining|losing|picking up|slowing( down)?|fastest|up and coming|on the rise)\b/,
  concentration: /\b(concentrat\w*|dependen\w*|depend on|80 ?\/ ?20|pareto|reliant|relying|spread (of|across))\b/,
  projection: /\b(forecast|projection|project(ed)?|expect(ed)?|month ?end|end of (the )?month|predict(ion)?|estimate|will we (hit|cross|reach|make|achieve)|run ?rate|target|pace)\b/,
  team: /\b(teams?|mailDesk|mails?|emails?|employees?|staff|crm team|ecommerce team|inventory team|who (sent|did|mailed|worked)|crm (confirmed|call|calls|cancel+ed)|confirmed by crm|qc|quality check|mail ?gen)\b/,
  crmWord: /\bcrm\b/,
  store: /\b(stores?|odoo|offline|showroom|pos|retail|outlet|pune|central)\b/,
  delivery: /\b(how (are|is) (the |our |my )?deliver(y|ies)|deliver(y|ies) (status|report|update|summary|overview|situation|position)|shipments?( status| report)?|what'?s (stuck|on the road|in transit|pending to ship)|stuck|delayed|late (deliveries|shipments|orders)|on the road|open shipments|live deliveries|logistics (status|report))\b/,
  courier: /\b(couriers?|delivery partners?|partners?|logistics|shipping (partners?|compan(y|ies)))\b/,
  courierQ: /\b(best|worst|fastest|slowest|performance|perform(ing)?|report|ranking|rank|good|bad|doing|how (is|are)|which|score|reliable|compare|comparison)\b/,
  products: /\b(what'?s (selling|hot|trending)|what is (selling|trending)|which (products?|items?|designs?) (sell|sold|are selling)|best ?sellers?|bestselling|top selling|product (performance|report|summary|overview|analysis|sales)|how are (the |our )?products|trending (products|designs|items)|popular (products|items|designs|pieces)|top products|top items|top designs)\b/,
  geo: /\b(where (do|are|did|does)\b.*\b(orders?|customers?|sales|buyers?)\b.*\b(come|coming|from)|which (states?|cit(y|ies)|regions?) (order|buy|sell|bought)|location (report|wise)|state ?wise|city ?wise|region ?wise|geograph(y|ic|ical)|top (states|cities|regions|locations))\b/,
  payment: /\b(cod (vs|versus|and|or) prepaid|prepaid (vs|versus|and|or) cod|payment (modes?|methods?|split|mix|report|types?|analysis)|cod report|cod analysis|cod or prepaid)\b/,
  customers: /\b(customers? (report|analysis|summary|overview|base)|repeat (customers?|buyers?|rate)|new (customers?|buyers?)|(best|top|biggest|loyal) (customers?|buyers?|spenders?)|who (are|is) (our|my) (best|top|biggest)|returning customers)\b/,
  best: /\b((best|highest|biggest|peak|record|busiest|top) (sales )?(day|days|date|dates)|which day (was|had|did) (the )?(best|most|highest|biggest))\b/,
  worst: /\b((worst|slowest|lowest|quietest|dull(est)?|weakest) (sales )?(day|days|date|dates)|which day (was|had|did) (the )?(worst|least|lowest))\b/,
  business: /\b(business|report|summary|overview|recap|performance|kpis?|stats|numbers|figures|scorecard|day end|eod|everything|full picture|snapshot|brief(ing)?|updates?|status|how (did|was|were|is|are|has|have) (we|it|things|the day|sales|business|today|yesterday|this|last|our)|how'?s (today|yesterday|the day|business|this|it going)|kya (hua|scene))\b/,
  specific: /\b(rto|return to origin|cancel+(ed|ation|ations)?|refunds?|returns?|returned|pending|in transit|aov|average order|units|pieces|quantity|customers?|products?|items?|skus?|categor(y|ies)|collections?|brands?|vendors?|genders?|states?|cit(y|ies)|channels?|couriers?|partners?|cod|prepaid|delivery days|delivery time|rate|share|by|per|top|bottom|best|worst|most|least|compare|vs|versus)\b/,
  explain: /\b(what is|what's|whats|what are|what does .+ mean|meaning of|define|definition( of)?|explain|how (is|are|do you|does) .+ (calculated|counted|computed|worked out|measured)|kya hota|kya hai|means?)\b/,
  pageAsk: /\b(what does|what's on|whats on|what is on|explain|tell me about|what can i see|describe|show me around|walk me through|what is in|what's in)\b.*\b(page|dashboard|screen|tab|calendar|overview)\b/,
  whereSee: /\bwhere (can|do|should) i (see|find|check|look)\b/,
  howMany: /\b(how many|how much|count|number of|total)\b/,
  order: /\b(?:order|orders|track|tracking|awb|shipment|parcel|package)\s*(?:no\.?|number|id|#)?\s*#?\s*([a-z]{0,4}\d[\w-]{2,})\b/,
  bareOrder: /^#?\s*(\d{3,7}(?:-\d{1,2})?|[a-z]{1,3}\d{4,})\??$/,
  whereIs: /\b(where is|where's|status of|track|what happened to|kahan hai)\b/,
};

const TEAMS: [RegExp, string][] = [[/\becommerce|e-commerce|ecom\b/, 'Ecommerce'], [/\bcrm\b/, 'CRM'], [/\binventory|warehouse|qc\b/, 'Inventory'], [/\bmarketplace\b/, 'Marketplace']];

const JOKES = [
  "Why did the gold ring go to school? To become a little more 24-carat smart. …I'll stick to numbers.",
  "I tried to count RTOs once — they kept coming back.",
  "My favourite exercise? Running the numbers.",
];

export class Brain {
  private ctx: Ctx = { lastKeys: [] };
  private last: Last = { period: null };
  /** The assistant's own filters (the dashboard's filters are not touched). */
  filters: Filters = { ...BASE };

  reset(): void {
    this.ctx = { lastKeys: [] };
    this.last = { period: null };
    this.filters = { ...BASE };
  }

  /** Filters named in the question (status words are not filters here). */
  private named(text: string): Partial<Filters> {
    const v = extractValues(text) as Record<string, string>;
    delete v.status;
    return v as Partial<Filters>;
  }

  respond(raw: string, mode: Mode): BotReply {
    const cl = clean(raw);
    const text = normalise(cl.text);
    const fixNote = cl.fixes.length ? `Read "${cl.fixes.map((x) => `${x.from}" as "${x.to}`).join('", "')}".` : '';
    const withFix = (r: BotReply): BotReply => {
      if (fixNote && r.board) r.board.thoughts = [fixNote, ...r.board.thoughts];
      else if (fixNote) r.thoughts = [fixNote, ...(r.thoughts ?? [])];
      return r;
    };
    if (!text) return { say: [{ text: "I didn't catch that — try again?" }], error: true };
    const plain = normalise(raw);
    const small = this.smallTalk(plain);
    if (small) return small;
    return withFix(this.route(text, raw, mode));
  }

  private smallTalk(text: string): BotReply | null {
    const q = text;
    if (T.hello.test(text)) {
      const L = latestDataDay();
      return { say: [{ text: `Hey! ${greeting()} I've read everything up to ${L ? prettyDate(L) : 'your latest data'}. Ask me "how was yesterday's business?" or anything else.` }], pose: 'hi', followUps: ["How was yesterday's business?", 'What stands out?', 'How are deliveries?'] };
    }
    if (T.thanks.test(text)) return { say: [{ text: pick(['Happy to help! What next?', 'Anytime! Want to dig into anything else?', 'Glad that helped. Shall we look at deliveries or products next?']) }], pose: 'thumbs', keepBoard: true };
    if (T.who.test(text)) return { say: [{ text: "I'm your Ritvaa business assistant. I read every number on this dashboard — online orders, deliveries, couriers, products, team mails and stores — and explain them out loud, with charts." }], pose: 'hi', keepBoard: true };
    if (T.howAreYou.test(text)) {
      const b = businessReport(q, latestIfEmpty(yesterday()).period, BASE);
      return { say: [{ text: `Doing great, thanks! Quick pulse: ${b.headline ?? 'numbers are loaded'}. Want the full report?` }], pose: 'thumbs', keepBoard: true, followUps: ["Yes, yesterday's full report", 'What stands out?'] };
    }
    if (T.joke.test(text)) return { say: [{ text: pick(JOKES) }], pose: 'thumbs', keepBoard: true };
    if (T.help.test(text)) return { board: helpBoard(q) };
    return null;
  }

  private route(text: string, raw: string, mode: Mode): BotReply {
    const q = raw.trim();
    const notes: string[] = [];
    /** Use the latest data when the asked dates have nothing loaded yet. */
    const eff = (p: Period | null): Period | null => {
      const r = latestIfEmpty(p);
      if (r.note && !notes.includes(r.note)) notes.push(r.note);
      return r.period;
    };

    // ---- one order ----
    const om = T.order.exec(text) ?? (T.bareOrder.test(text.trim()) ? [text, text.trim().replace(/^#\s*/, '').replace(/\?$/, '')] : null);
    if (om && /\d/.test(om[1]) && !findPeriods(text).length) {
      const ref = om[1];
      if (findOrder(ref) || T.whereIs.test(text) || /\b(order|track|awb)\b/.test(text) || T.bareOrder.test(text.trim())) {
        this.last = { skill: 'order', period: null, order: ref };
        return { board: orderReport(q, ref) };
      }
    }

    // ---- meaning of things / pages ----
    const periods = findPeriods(text);
    if (T.pageAsk.test(text) || (/\b(page|screen)\b/.test(text) && T.explain.test(text))) {
      const p = findPage(text);
      if (p) return { board: explainPage(q, p) };
    }
    if (T.whereSee.test(text)) {
      const t = findTerm(text);
      if (t) return { board: explainTerm(q, t, this.filters) };
      const p = findPage(text);
      if (p) return { board: explainPage(q, p) };
    }
    const valueAsk = /\b(what'?s|what is|whats|tell me|show)\s+(the|our|my|current|today'?s?|yesterday'?s?|total)\b/.test(text) && !/\b(mean|meaning|define|calculated|counted)\b/.test(text);
    if (T.explain.test(text) && !valueAsk && !periods.length && !T.howMany.test(text) && !/\b(by|top|compare|vs)\b/.test(text)) {
      const t = findTerm(text);
      const short = text.split(' ').length <= 9;
      if (t && short && !/\b(today|yesterday|our|my|we)\b/.test(text)) return { board: explainTerm(q, t, this.filters) };
    }

    // ---- a brand-new question starts without the filters of the last one ----
    const followUpStart = /^(and|also|what about|how about|now|same|only|just|then|and for|for (that|this|it)|in (that|this)|ok so)\b/.test(text);
    const fresh = !followUpStart && (/\b(how many|how much|what'?s|what is|whats|show|tell|give|list|which|who|top|best|worst|compare|why|how (is|are|was|were|did))\b/.test(text) || T.business.test(text));
    if (fresh && this.hasFilters() && !Object.keys(this.named(text)).length) {
      this.filters = { ...BASE };
      this.ctx.lastKeys = [];
    }

    // ---- the old parser for commands (filters, navigation, mode) ----
    const intent = parse(text, this.ctx, this.filters);
    if (intent.kind === 'mode') return { mode: intent.mode, say: [{ text: intent.mode === 'onpoint' ? 'On Point mode — I\'ll keep it to the key numbers.' : 'Detailed mode — I\'ll walk you through everything.' }], keepBoard: true };
    if (intent.kind === 'navigate') return { navigate: { page: intent.page, label: intent.label }, say: [{ text: `Opening ${intent.label}.` }] };
    if (intent.kind === 'reset') {
      this.filters = { ...BASE };
      this.ctx.lastKeys = [];
      return this.redo('All filters cleared.', mode);
    }
    if (intent.kind === 'remove') {
      const f = { ...this.filters } as Filters & Record<string, unknown>;
      const names: string[] = [];
      for (const k of intent.keys) {
        if (k === 'date') { this.last.period = null; names.push('date'); continue; }
        if (k === 'state' || k === 'city') f[k] = undefined; else f[k] = 'All';
        names.push(KEY_LABEL[k]);
      }
      this.filters = f;
      this.ctx.lastKeys = this.ctx.lastKeys.filter((k) => !intent.keys.includes(k));
      return this.redo(`Removed the ${names.join(' and ')} filter.`, mode);
    }
    if (intent.kind === 'clarify') return { say: [{ text: intent.question }], options: intent.options, keepBoard: true };
    if (intent.kind === 'unsupported') return { say: [{ text: intent.reply }], pose: 'idea', keepBoard: true, followUps: ["How was yesterday's business?", 'Revenue this month'] };

    // ---- "compare with the same day last week" ----
    if (/\bsame day (last|previous) week\b/.test(text) && !this.last.skill && this.last.query && this.last.period && this.last.period.start === this.last.period.end) {
      const d = addDays(this.last.period.start, -7);
      const cmp: Period = { start: d, end: d, label: `Same day last week (${d.slice(8)}/${d.slice(5, 7)})` };
      const query: Query = { ...this.last.query, dim: undefined, topN: undefined, compare: cmp, period: this.last.period };
      const runF = { ...this.filters, dateRange: 'full' as const, customStart: undefined, customEnd: undefined } as Filters;
      const b = boardFromAnswer(run(query, runF, q), query, runF, this.last.period);
      b.thoughts.unshift('Follow-up: same day, one week earlier.');
      return { board: b };
    }
    if (/\bsame day (last|previous) week\b/.test(text) && this.last.skill && this.last.period && this.last.period.start === this.last.period.end) {
      const d = addDays(this.last.period.start, -7);
      const cmp: Period = { start: d, end: d, label: `the same day last week (${d.slice(8)}/${d.slice(5, 7)})` };
      const b = this.runSkill(this.last.skill, this.last.period, q, cmp);
      if (b) { b.thoughts.unshift('Follow-up: same day, one week earlier, for a like-for-like weekday.'); this.last = { ...this.last, compare: cmp }; return { board: b }; }
    }

    // ---- skills ----
    const named = this.named(text);
    const f = { ...this.filters, ...named } as Filters;
    let P1raw = periods[0]?.period ?? null;
    let P1 = eff(P1raw);
    let P2 = periods[1]?.period ?? null;
    // "compare august and september": the newer period is the one being judged
    if (P1raw && P2 && P1raw.start && P2.start && P2.start > P1raw.start) {
      const newer = P2;
      P2 = P1raw; P1raw = newer; P1 = eff(newer);
    }
    const specific = T.specific.test(text.replace(/\b(business|report|summary|compare|comparison|vs|versus|against)\b/g, ''));
    const team = TEAMS.find(([re]) => re.test(text))?.[1];
    const skill = (kind: SkillKind, b: Board, extra: Partial<Last> = {}): BotReply => {
      this.last = { skill: kind, period: extra.period !== undefined ? extra.period : P1, ...extra };
      if (notes.length && !b.script.some((l) => notes.includes(l.text))) {
        b.script.unshift(...notes.map((n) => ({ text: n })));
        b.thoughts.splice(1, 0, 'Nothing loaded for those dates yet — used the latest data instead.');
      }
      return { board: b };
    };

    if (T.why.test(text) && !/\b(page|mean|meaning)\b/.test(text)) {
      const metric = /\brto|return to origin\b/.test(text) ? 'rto' : /\bcancel/.test(text) ? 'cancelled' : /\b(aov|average order|order value|basket)\b/.test(text) ? 'aov' : /\borders?\b/.test(text) && !/\b(revenue|sales)\b/.test(text) ? 'orders' : 'revenue';
      const p = P1 ?? defaultPeriod('month');
      return skill('why', whyReport(q, metric, p, f, P2 ? eff(P2) : undefined), { period: p });
    }
    const gDim = /\bstates?\b/.test(text) ? 'state' : /\b(cit(y|ies)|towns?)\b/.test(text) ? 'city' : /\bcategor(y|ies)\b/.test(text) ? 'category' : /\b(products?|items?|designs?|skus?)\b/.test(text) ? 'product' : /\bchannels?\b/.test(text) ? 'channel' : /\b(couriers?|partners?)\b/.test(text) ? 'deliveryPartner' : /\bcollections?\b/.test(text) ? 'collection' : null;
    if (gDim && T.growth.test(text) && !/\b(rto|cancel\w*|deliver\w*)\b/.test(text) && (/\b(which|what|who|where|top|most|fastest|list|show)\b/.test(text) || /\b(growing|declining|shrinking|falling|rising)\s+(states?|cit(y|ies)|categor(y|ies)|products?|channels?|couriers?|collections?)\b/.test(text))) {
      const down = /\b(declin\w*|shrink\w*|falling|dropping|losing|slowing)\b/.test(text);
      const metric = /\borders?\b/.test(text) && !/\b(revenue|sales)\b/.test(text) ? 'orders' : 'revenue';
      return skill('trend', growthReport(q, gDim as DimKey, metric, P1, f, down), { period: P1 });
    }
    if (T.concentration.test(text)) return skill('products', concentrationReport(q, P1 ?? defaultPeriod('month'), f), { period: P1 ?? defaultPeriod('month') });
    if (T.trend.test(text) && !/\b(by|per)\s+(state|city|category|courier|product|channel)/.test(text)) {
      const metric = /\borders?\b/.test(text) && !/\b(revenue|sales)\b/.test(text) ? 'orders' : 'revenue';
      return skill('trend', trendReport(q, metric, P1, f), { period: P1 });
    }
    if (T.insights.test(text) && !T.howMany.test(text)) return skill('insights', insightsBoard(q));
    if (T.projection.test(text)) return skill('projection', projection(q, f));
    if ((T.team.test(text) || (T.crmWord.test(text) && !/\bpage\b/.test(text))) && !/\b(customers?|products?)\b/.test(text)) {
      const p = P1 ?? defaultPeriod('team');
      return skill('team', teamReport(q, p, f, team, /\b(who|which (person|employee|staff))\b/.test(text)), { period: p, team });
    }
    if (/\b(online|website)\b.*\b(store|stores|offline)\b|\b(store|stores|offline)\b.*\b(online|website)\b/.test(text)) {
      const p = P1 ?? defaultPeriod('month');
      const b = businessReport(q, p, f);
      b.thoughts.push('Online and store side by side: the store tiles are near the bottom.');
      return skill('business', b, { period: p });
    }
    if (T.store.test(text) && !/\bpage\b/.test(text)) {
      notes.length = 0; // the store has its own dates
      const p = P1raw ?? yesterday();
      return skill('store', storeReport(q, p), { period: p });
    }
    if (T.delivery.test(text) && !T.howMany.test(text)) return skill('delivery', deliveryReport(q, P1, f));
    if (named.deliveryPartner && /\b(doing|perform(ing|ance)?|how (is|are)|report|status|reliable|good|bad)\b/.test(text) && !/\b(by|per)\b/.test(text)) {
      return skill('courier', courierReport(q, P1, f), { period: P1 });
    }
    if (T.courier.test(text) && T.courierQ.test(text) && !/\b(rto|orders?|revenue|sales|delivered|in transit|pending)\b/.test(text) && !/\b(by|per)\b/.test(text)) {
      const p = P1 ?? null;
      return skill('courier', courierReport(q, p, f), { period: p });
    }
    if (T.best.test(text)) return skill('best', bestDays(q, P1, f));
    if (T.worst.test(text)) return skill('worst', bestDays(q, P1, f, true));
    if (T.payment.test(text)) {
      const ff = { ...f, paymentMode: this.filters.paymentMode } as Filters;
      return skill('payment', paymentReport(q, P1 ?? defaultPeriod('month'), ff), { period: P1 ?? defaultPeriod('month') });
    }
    if (T.customers.test(text) && !T.howMany.test(text)) return skill('customers', customerReport(q, P1 ?? defaultPeriod('month'), f), { period: P1 ?? defaultPeriod('month') });
    if (T.geo.test(text) && !/\b(rto|cancel|revenue|sales)\b/.test(text)) return skill('geo', geoReport(q, P1 ?? defaultPeriod('month'), f), { period: P1 ?? defaultPeriod('month') });
    if (T.products.test(text) && !/\b\d+\b/.test(text.replace(/\b(19|20)\d\d\b/g, '')) && !/\bby\b/.test(text)) {
      const p = P1 ?? defaultPeriod('month');
      return skill('products', productReport(q, p, f), { period: p });
    }
    const onlyPeriod = periods.length > 0 && stripPeriods(text, periods).replace(/\b(and|what about|how about|for|the|of|in|on|show|me|tell|give|so far|please|ok|then|now|also|same|again|what|whats|what's|was|is|about)\b/g, '').trim() === '';
    const compareOnly = /\b(compare|vs|versus|against)\b/.test(text) && !specific && !(intent.kind === 'query' && intent.query.compareValues) && periods.length > 0;
    const howWasDate = /\bhow (was|were|did|is|has)\b/.test(text) && periods.length > 0 && !specific;
    if ((T.business.test(text) && !specific) || howWasDate || compareOnly || (onlyPeriod && ((!this.last.skill && !this.last.query) || this.last.skill === 'business'))) {
      const p = P1 ?? defaultPeriod('business');
      const cmp = P2 && p ? (P1 !== P1raw ? previousPeriod(p) : fairCompare(p, P2)) : undefined;
      return skill('business', businessReport(q, p, f, cmp), { period: p, compare: cmp });
    }

    // ---- follow-up of the last skill ("and the day before?", "only Mumbai", "what about last month") ----
    const fol = this.followUp(text, periods, named, q);
    if (fol) return fol;

    // ---- "compare Mumbai and Delhi" with no particular number -> everything side by side ----
    if (intent.kind === 'query' && intent.query.compareValues && !/\b(orders?|revenue|sales|rto|cancel\w*|aov|average|units|pieces|customers?|delivered|deliveries|pending|in transit|rate|share)\b/.test(text)) {
      const cv = intent.query.compareValues;
      const p = eff(periods[0]?.period ?? null);
      const b = compareValuesReport(q, cv.key, cv.values, p, { ...this.filters, [cv.key]: cv.key === 'city' || cv.key === 'state' ? undefined : 'All' } as Filters);
      return skill('business', b, { period: p });
    }

    // ---- "and the day before?" after a number ----
    if (this.last.query && this.last.period && /\b(day before|before that|previous (day|one|period)|the one before)\b/.test(text) && !T.specific.test(text)) {
      const prev = previousPeriod(this.last.period);
      if (prev) {
        const query: Query = { ...this.last.query, period: prev, compare: undefined };
        const runF = { ...this.filters, dateRange: 'full' as const, customStart: undefined, customEnd: undefined } as Filters;
        this.last = { query, period: prev };
        this.ctx.last = query;
        const b = boardFromAnswer(run(query, runF, q), query, runF, prev);
        b.thoughts.unshift('Follow-up: same question for the period before.');
        return { board: b };
      }
    }

    // ---- the question engine (one number, rankings, comparisons) ----
    if (intent.kind === 'insights') return skill('insights', insightsBoard(q));
    if (intent.kind === 'query') {
      const merged = { ...this.filters, ...intent.patch } as Filters;
      const period = intent.query.period ?? null;
      const fixed = latestIfEmpty(period);
      const query: Query = { ...intent.query, period: fixed.period };
      const runF = { ...merged, dateRange: 'full' as const, customStart: undefined, customEnd: undefined } as Filters & Record<string, unknown>;
      // "pending by city" while a city filter is kept from before: rank all cities
      const dimKey = intent.query.dim && ({ city: 'city', state: 'state', category: 'category', collection: 'collection', brand: 'brand', vendor: 'vendor', channel: 'channel', deliveryPartner: 'deliveryPartner', paymentMode: 'paymentMode', gender: 'gender' } as Record<string, string>)[intent.query.dim];
      if (dimKey && !(dimKey in intent.patch) && runF[dimKey] && runF[dimKey] !== 'All') runF[dimKey] = dimKey === 'city' || dimKey === 'state' ? undefined : 'All';
      const answer = run(query, runF, q);
      this.ctx.last = query;
      this.ctx.pending = undefined;
      const newKeys = Object.keys(intent.patch).filter((k): k is FilterKey => (FILTER_KEYS as string[]).includes(k));
      if (newKeys.length) this.ctx.lastKeys = [...this.ctx.lastKeys.filter((k) => !newKeys.includes(k)), ...newKeys];
      const keep: Record<string, unknown> = {};
      for (const k of FILTER_KEYS) if ((intent.patch as Record<string, unknown>)[k] !== undefined) keep[k] = (intent.patch as Record<string, unknown>)[k];
      this.filters = { ...this.filters, ...keep } as Filters;
      this.last = { query, period: fixed.period };
      const b = boardFromAnswer(answer, query, runF, fixed.period);
      if (fixed.note) b.script.unshift({ text: fixed.note });
      // "why did it drop?" when it actually went up (or the other way round)
      if (query.compare && !answer.empty) {
        const up = /\(\+/.test(answer.onPoint), down = /\(-|\(−/.test(answer.onPoint);
        if (up && /\b(drop|dropped|decline|declined|fall|fell|down|decrease|decreased|less|lower|dip|dipped|slow)\b/.test(text)) b.script.unshift({ text: 'Good news first — it actually went up, not down.', focus: b.sections[0]?.id });
        if (down && /\b(rise|rose|increase|increased|grow|grew|growth|up|jump|jumped|higher|more)\b/.test(text) && !/\bwhy\b.*\bdown\b/.test(text)) b.script.unshift({ text: 'Actually, it went down, not up.', focus: b.sections[0]?.id });
      }
      const set = newKeys.filter((k) => k !== 'status').map((k) => displayValue(k, String((intent.patch as Record<string, unknown>)[k])));
      if (set.length) b.thoughts.push(`Kept ${set.join(', ')} as a filter for the next questions (say "remove all filters" to clear).`);
      return { board: b };
    }

    // ---- didn't understand: make the best guess instead of giving up ----
    if (periods.length) return skill('business', businessReport(q, P1, f, P2 ?? undefined), { period: P1 });
    if (Object.keys(named).length) {
      this.keepFilters(named);
      const p = this.last.period ?? defaultPeriod('month');
      const b = businessReport(q, p, { ...this.filters }, undefined);
      b.thoughts.unshift(`You mentioned ${Object.entries(named).map(([k, v]) => displayValue(k as FilterKey, String(v))).join(', ')} — showing its business ${periodWords(p)}.`);
      this.last = { skill: 'business', period: p };
      return { board: b };
    }
    const t = findTerm(text);
    if (t) return { board: explainTerm(q, t, this.filters) };
    const pg = findPage(text);
    if (pg) return { board: explainPage(q, pg) };
    return {
      say: [{ text: "Hmm, I'm not sure what you mean. I know orders, revenue, deliveries, RTO, couriers, products, customers, teams and stores — try one of these:" }],
      options: ["How was yesterday's business?", 'Top products this month', 'How are deliveries?', 'What is RTO?', 'Team performance'],
      pose: 'idea', error: true, keepBoard: true,
    };
  }

  hasFilters(): boolean {
    return this.activeFilters().length > 0;
  }

  /** Filters the robot is keeping for follow-up questions (shown as chips). */
  activeFilters(): { key: FilterKey; label: string }[] {
    const out: { key: FilterKey; label: string }[] = [];
    for (const k of FILTER_KEYS) {
      const v = (this.filters as unknown as Record<string, string | undefined>)[k];
      if (v && v !== 'All') out.push({ key: k, label: displayValue(k, v) });
    }
    return out;
  }

  dropFilter(k: FilterKey): void {
    const f = { ...this.filters } as Filters & Record<string, unknown>;
    if (k === 'state' || k === 'city') f[k] = undefined; else f[k] = 'All';
    this.filters = f;
    this.ctx.lastKeys = this.ctx.lastKeys.filter((x) => x !== k);
  }

  private keepFilters(named: Partial<Filters>) {
    if (Object.keys(named).length) this.filters = { ...this.filters, ...named } as Filters;
  }

  /** Re-run the last answer after filters changed. */
  private redo(msg: string, mode: Mode): BotReply {
    const last = this.last;
    let b: Board | null = null;
    if (last.skill) b = this.runSkill(last.skill, last.period, msg);
    else if (last.query) {
      const runF = { ...this.filters, dateRange: 'full' as const, customStart: undefined, customEnd: undefined };
      b = boardFromAnswer(run({ ...last.query, period: last.period }, runF, msg), last.query, runF, last.period);
    }
    void mode;
    if (!b) return { say: [{ text: `${msg} Ask me anything.` }] };
    b.script.unshift({ text: msg });
    return { board: b };
  }

  private runSkill(kind: SkillKind, period: Period | null, q: string, compare?: Period | null): Board | null {
    const f = this.filters;
    switch (kind) {
      case 'business': return businessReport(q, period, f, compare ?? undefined);
      case 'delivery': return deliveryReport(q, period, f);
      case 'courier': return courierReport(q, period, f);
      case 'team': return teamReport(q, period, f, this.last.team);
      case 'products': return productReport(q, period, f);
      case 'geo': return geoReport(q, period, f);
      case 'payment': return paymentReport(q, period, f);
      case 'store': return storeReport(q, period);
      case 'best': return bestDays(q, period, f);
      case 'worst': return bestDays(q, period, f, true);
      case 'customers': return customerReport(q, period, f);
      case 'projection': return projection(q, f);
      case 'insights': return insightsBoard(q);
      case 'why': return whyReport(q, 'revenue', period, f, compare ?? undefined);
      case 'trend': return trendReport(q, 'revenue', period, f);
      case 'order': return this.last.order ? orderReport(q, this.last.order) : null;
    }
  }

  private followUp(text: string, periods: { period: Period }[], named: Partial<Filters>, q: string): BotReply | null {
    const last = this.last;
    if (!last.skill || last.skill === 'order') return null;
    if (last.skill === 'insights') { last.skill = 'business'; last.period = defaultPeriod('month'); }
    // only a follow-up when nothing new is asked: just dates, places/filters, "the day before", "compare"
    let rest = stripPeriods(text, periods as { at: number; period: Period }[]);
    for (const v of Object.values(named)) rest = rest.replace(new RegExp(`\\b${String(v).toLowerCase().replace(/[^a-z0-9 ]/g, ' ').trim().split(/\s+/).join('\\s+')}s?\\b`, 'g'), ' ');
    rest = rest.replace(/\b(and|what about|how about|same for|same|now|also|for|then|ok|okay|only|just|show|me|the|of|in|on|at|from|compare|with|vs|versus|it|that|this|day before|before that|previous( day| period)?|again|instead|please|what|whats|what's|is|was|about|city|state|filter|to|one|period)\b/g, ' ').replace(/[?.!,]/g, ' ').trim();
    if (rest) return null;
    let period = last.period;
    let compare: Period | null | undefined;
    if (/\b(day before|before that|previous (day|period)|the one before)\b/.test(text) && last.period) period = previousPeriod(last.period) ?? last.period;
    if (periods.length) period = latestIfEmpty(periods[0].period).period;
    if (/\b(compare|vs|versus|against)\b/.test(text)) compare = periods[1]?.period ?? (period ? previousPeriod(period) : null);
    if (/\bsame day last week\b/.test(text) && period && period.start === period.end) {
      const d = addDays(period.start, -7);
      compare = { start: d, end: d, label: `same day last week (${d.slice(8)}/${d.slice(5, 7)})` };
    }
    if (/\b(only|just)\b/.test(text) || Object.keys(named).length) this.keepFilters(named);
    if (period === last.period && !Object.keys(named).length && compare === undefined) return null;
    const b = this.runSkill(last.skill, period, q, compare);
    if (!b) return null;
    this.last = { ...last, period, compare };
    b.thoughts.unshift('Follow-up: same question as before with the new details.');
    return { board: b };
  }
}

// ---------------------------------------------------------------------------

function defaultPeriod(kind: 'business' | 'month' | 'team'): Period | null {
  if (kind === 'business') {
    // Today if there are orders today already, else yesterday (or the latest day in the data).
    const L = latestDataDay();
    const t = today();
    if (L && L >= t.start) return t;
    return latestIfEmpty(yesterday()).period;
  }
  const L = latestDataDay();
  if (!L) return null;
  const n = new Date();
  const ms = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-01`;
  if (L >= ms) return { start: ms, end: L > ymdToday() ? ymdToday() : L, label: 'This month', key: 'this_month', running: true };
  // data stops before this month: use the last month that has data
  return { start: `${L.slice(0, 7)}-01`, end: L, label: monthLabel(`${L.slice(0, 7)}-01`), running: true };
}

/** "This month vs last month": compare the same number of days when this month isn't over. */
function fairCompare(p: Period, other: Period): Period {
  if (!p.running || !p.start || !other.start) return other;
  const prev = previousPeriod(p);
  if (prev && prev.start === other.start) return prev;
  const len = daysBetween(p.start, p.end);
  if (daysBetween(other.start, other.end) <= len) return other;
  const end = addDays(other.start, len - 1);
  return { start: other.start, end, label: `${other.label} (first ${len} days)` };
}

function ymdToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function stripPeriods(text: string, periods: { at: number; period: Period }[]): string {
  let t = text;
  // remove the words that made up each period (re-find them)
  t = t.replace(/\b(day before yesterday|yesterday'?s?|today'?s?|this week|last week|this month|last month|previous month|previous week|past week|past month|this year|last year|last \d+ (days?|weeks?|months?)|past \d+ (days?|weeks?|months?)|all time|overall|till date|so far)\b/g, ' ');
  t = t.replace(/\b(\d{1,2}(st|nd|rd|th)?\s+)?(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)(\s+\d{1,4})?\b/g, ' ');
  void periods;
  return t.replace(/\s+/g, ' ').trim();
}

function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning!' : h < 17 ? 'Good afternoon!' : 'Good evening!';
}
function prettyDate(s: string): string {
  return new Date(`${s}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}
function pick<T>(xs: T[]): T {
  return xs[Math.floor(Math.random() * xs.length)];
}

export { PAGES_INFO };
