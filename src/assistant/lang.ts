/**
 * Cleans up what was typed or heard before the robot reads it:
 *  - short forms and Hinglish ("kal ka business", "kitne orders", "yday")
 *  - spelling mistakes ("revnue", "cancled", "mumabi"), fixed against the
 *    dashboard's own words and the names in your data.
 */
import { getVocab } from './vocab';

// Whole phrases first (longest first), then single words.
const PHRASES: [RegExp, string][] = [
  [/\bkal se pehle\b|\bparso\b|\bparson\b/g, 'day before yesterday'],
  [/\b(kal|kl)\s+(ka|ki|ke|wala|wali|vala)\b/g, 'yesterday'],
  [/\b(aaj|aj)\s+(ka|ki|ke|tak)\b/g, 'today'],
  [/\b(is|iss|ye|yeh)\s+(mahine|mahina|month)\b/g, 'this month'],
  [/\b(pichle|pichla|pichhle|pichhla|last wale|pichli)\s+(mahine|mahina|month)\b/g, 'last month'],
  [/\b(is|iss|ye|yeh)\s+(hafte|hafta|week)\b/g, 'this week'],
  [/\b(pichle|pichla|pichhle|pichhla|pichli)\s+(hafte|hafta|week)\b/g, 'last week'],
  [/\b(pichle|pichhle)\s+(\d+)\s+(din|dino|days)\b/g, 'last $2 days'],
  [/\b(kaisa|kaise|kaisi)\s+(raha|rahe|rahi|hai|tha|thi|chal raha|chal rahi|ja raha)\b/g, 'how was'],
  [/\b(sabse|sab se)\s+(zyada|jyada|jada|zada|adhik)\b/g, 'most'],
  [/\b(sabse|sab se)\s+(kam|kum)\b/g, 'least'],
  [/\b(kahan|kaha|kidhar)\s+(se)\b/g, 'where from'],
  [/\b(kahan|kaha|kidhar)\s+(hai|he|h)\b/g, 'where is'],
  [/\b(dikha do|dikhao|dikhaao|dikha|batao|bata do|bataao|bolo|sunao)\b/g, 'show'],
  [/\b(compare karo|compare kro|compare kar|se compare|ke saath compare|ke sath compare)\b/g, 'compare'],
  [/\b(kitne|kitni)\b/g, 'how many'],
  [/\bkitna\b/g, 'how much'],
  [/\b(kyu|kyun|kyon|kiu)\b/g, 'why'],
  [/\b(dhanda|dhandha|dhandhe|vyapar|vyapaar|karobar|kaarobar|biz|bizz|buisness|bussiness|busness|bussines)\b/g, 'business'],
  [/\b(bikri|bikre|bechna|becha|bika|biki)\b/g, 'sold'],
  [/\b(kal|kl)\b/g, 'yesterday'],
  [/\b(aaj|aj)\b/g, 'today'],
  [/\b(mahine|mahina)\b/g, 'month'],
  [/\b(hafte|hafta)\b/g, 'week'],
  [/\b(din)\b/g, 'days'],
  [/\b(aur|or bhi)\b/g, 'and'],
  [/\b(yday|ystday|yestday|yesterdy|ystrday|yest|ystd|yesteday|yesturday|yeasterday)\b/g, 'yesterday'],
  [/\b(tdy|tday|todays|tody|todya)\b/g, 'today'],
  [/\b(mnth|mth|mnt)\b/g, 'month'],
  [/\b(wk|wek)\b/g, 'week'],
  [/\b(rev|revnue|revanue|reveue|revenu|reveneu)\b/g, 'revenue'],
  [/\b(ords|ordrs|odrs|oders|odres|orderz)\b/g, 'orders'],
  [/\b(pls|plz|please|kindly|bhai|bro|bruh|yaar|yar|ji|na|zara|jara)\b/g, ' '],
  [/\b(wat|wht|whats|wats)\b/g, "what's"],
  [/\b(hw)\b/g, 'how'],
  [/\b(u)\b/g, 'you'],
  [/\b(r t o|r\.t\.o\.?|rtos)\b/g, 'rto'],
  [/\b(c o d|c\.o\.d\.?)\b/g, 'cod'],
  [/\b(a o v|a\.o\.v\.?)\b/g, 'aov'],
  [/\b(qty)\b/g, 'quantity'],
  [/\b(nos|no of|no\. of|number of)\b/g, 'number of'],
  [/\bstats?\b/g, 'stats'],
];

/** The words the robot itself understands (spelling fixes aim at these). */
const DICTIONARY = `
orders order revenue sales sale business turnover income profit margin amount value total count number
delivered delivery deliveries deliver rto return returns returned cancelled cancelled cancellation cancellations cancel
pending dispatch dispatched shipped transit shipment shipments courier couriers partner partners logistics
products product items item category categories collection collections brand brands vendor vendors gender
state states city cities channel channels payment payments prepaid cod average avg aov units quantity pieces
customers customer repeat buyers new today yesterday week weeks month months year years days day daily weekly monthly
compare comparison versus against previous last this current top best worst highest lowest most least
show tell give list explain why what which where when how many much summary report overview performance
insights highlights trend trends chart graph breakdown split share percentage percent rate ratio
team teams mails mail mailDesk ecommerce crm inventory employee employees staff confirmed confirmation
quality passed failed dispatch calendar store stores odoo offline online website dashboard page pages
track tracking status where awaiting waiting oldest forecast projection expected target estimate predict
stock price range ranges heatmap map india region regions open help meaning means define definition
stuck delayed late slow slowest fastest quickest quietest busiest peak record sent send sends mailed online offline website
`.trim().split(/\s+/);

let dictCache: { size: number; words: Set<string>; list: string[] } | null = null;
function dictionary(): { words: Set<string>; list: string[] } {
  const v = getVocab();
  if (dictCache && dictCache.size === v.index.size) return dictCache;
  const words = new Set(DICTIONARY);
  for (const phrase of v.index.keys()) for (const w of phrase.split(' ')) if (w.length >= 3) words.add(w);
  dictCache = { size: v.index.size, words, list: [...words] };
  return dictCache;
}

/** Damerau–Levenshtein distance, stops early above `max`. */
export function editDistance(a: string, b: string, max = 2): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    let rowMin = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      rowMin = Math.min(rowMin, d[i][j]);
    }
    if (rowMin > max) return max + 1;
  }
  return d[a.length][b.length];
}

// Short everyday words that must never be "corrected".
const KEEP = new Set(`a an the of to in on at by for and or is are was were be been it its me my we our us you your i
do did does done can could will would should shall may might have has had get got go goes went make made
so if then than that this these those there here from with without about into over under per vs via up down out
how what which who whom whose when where why all any each every some no not only just also too very more less
much many few first last next one two three four five six seven eight nine ten
show tell give see look find check let please want need know about between
thank thanks hello hey good great nice sorry yes yeah okay fine sure cool super awesome amazing perfect wow
doing going done make made sell sold selling buy bought money price total check today tomorrow
week weeks year years day days time times date dates morning evening night
best worst most least more less high low higher lower biggest smallest fast faster slow slower
open close start stop again same other another every each both either neither
there their they them then than these those this that what when where which while whom whose
could would should might must shall will just only also very really quite rather
like love hate feel think thought said says say tell told ask asked answer answered
come came coming goes went gone take took taken give gave given keep kept
number numbers figure figures report summary update status overall whole full half
sent send sends sending set sets stuck stock
please kindly thanks bye goodbye night`.split(/\s+/));

export interface Cleaned { text: string; fixes: { from: string; to: string }[] }

/** Lower-case, expand short forms / Hinglish, fix spelling. */
export function clean(raw: string): Cleaned {
  let t = ` ${raw.toLowerCase().replace(/[’`]/g, "'")} `;
  for (const [re, to] of PHRASES) t = t.replace(re, to);
  t = t.replace(/\s+/g, ' ').trim();
  const { words, list } = dictionary();
  const fixes: { from: string; to: string }[] = [];
  const out = t.split(' ').map((w) => {
    const m = /^([^a-z0-9#₹]*)([a-z]+)([^a-z0-9]*)$/.exec(w);
    if (!m) return w;
    const core = m[2];
    if (core.length < 4 || KEEP.has(core) || words.has(core)) return w;
    if (core.endsWith('s') && words.has(core.slice(0, -1))) return w;
    const max = core.length >= 8 ? 2 : 1;
    let best = '';
    let bestD = max + 1;
    for (const cand of list) {
      if (Math.abs(cand.length - core.length) > max) continue;
      if (cand[0] !== core[0] && core.length < 7) continue; // keep the first letter for short words
      const dd = editDistance(core, cand, max);
      if (dd < bestD || (dd === bestD && DICTIONARY.includes(cand) && !DICTIONARY.includes(best))) { best = cand; bestD = dd; }
      if (bestD === 0) break;
    }
    if (best && bestD <= max) {
      fixes.push({ from: core, to: best });
      return `${m[1]}${best}${m[3]}`;
    }
    return w;
  });
  return { text: out.join(' '), fixes };
}
