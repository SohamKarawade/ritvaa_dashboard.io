/**
 * Date ranges the assistant understands ("yesterday", "last 7 days",
 * "january", "this week vs last week", "5 sept" …). All dates are local
 * YYYY-MM-DD strings; `end` is included.
 */

export interface Period {
  start: string; // YYYY-MM-DD ('' = from the beginning)
  end: string;   // YYYY-MM-DD
  label: string; // "Yesterday", "Last 7 days", "Jan 2026"
  /** Dashboard date button this matches, when there is one. */
  key?: 'today' | 'yesterday' | 'this_month' | 'last_month' | 'full';
  /** True for "this month / this week / today": the period isn't over yet. */
  running?: boolean;
}

export const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MONTH_SHORT = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MLABEL = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function parseYmd(s: string): Date {
  return new Date(`${s}T00:00:00`);
}
export function addDays(s: string, n: number): string {
  const d = parseYmd(s);
  d.setDate(d.getDate() + n);
  return ymd(d);
}
export function daysBetween(a: string, b: string): number {
  return Math.round((parseYmd(b).getTime() - parseYmd(a).getTime()) / 86_400_000) + 1;
}
export function todayYmd(): string {
  return ymd(new Date());
}
export function prettyDay(s: string): string {
  const d = parseYmd(s);
  return `${d.getDate()} ${MLABEL[d.getMonth()]} ${d.getFullYear()}`;
}
export function shortDay(s: string): string {
  const d = parseYmd(s);
  return `${d.getDate()} ${MLABEL[d.getMonth()]}`;
}

export const FULL: Period = { start: '', end: '', label: 'All time', key: 'full' };

export function today(): Period {
  const t = todayYmd();
  return { start: t, end: t, label: 'Today', key: 'today', running: true };
}
export function yesterday(): Period {
  const y = addDays(todayYmd(), -1);
  return { start: y, end: y, label: 'Yesterday', key: 'yesterday' };
}
function monthPeriod(y: number, m: number): Period {
  const start = ymd(new Date(y, m, 1));
  const end = ymd(new Date(y, m + 1, 0));
  const now = new Date();
  const label = `${MLABEL[m]} ${y}`;
  if (y === now.getFullYear() && m === now.getMonth()) return { start, end: todayYmd(), label: 'This month', key: 'this_month', running: true };
  const last = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  if (y === last.getFullYear() && m === last.getMonth()) return { start, end, label: 'Last month', key: 'last_month' };
  return { start, end, label };
}
export function thisMonth(): Period {
  const n = new Date();
  return monthPeriod(n.getFullYear(), n.getMonth());
}
export function lastMonth(): Period {
  const n = new Date();
  return monthPeriod(n.getFullYear(), n.getMonth() - 1 < 0 ? 11 : n.getMonth() - 1);
}
function weekStart(s: string): string {
  const d = parseYmd(s);
  const wd = (d.getDay() + 6) % 7; // Monday = 0
  return addDays(s, -wd);
}
export function thisWeek(): Period {
  const t = todayYmd();
  return { start: weekStart(t), end: t, label: 'This week', running: true };
}
export function lastWeek(): Period {
  const s = addDays(weekStart(todayYmd()), -7);
  return { start: s, end: addDays(s, 6), label: 'Last week' };
}
export function lastNDays(n: number): Period {
  const t = todayYmd();
  return { start: addDays(t, -(n - 1)), end: t, label: `Last ${n} days`, running: true };
}

/** Same length, right before (for "compared with the previous period"). */
export function previousPeriod(p: Period): Period | null {
  if (!p.start || !p.end) return null;
  // a whole calendar month typed as dates ("1 aug to 31 aug") -> the month before
  if (p.start.endsWith('-01') && !p.key && p.end === ymd(new Date(parseYmd(p.start).getFullYear(), parseYmd(p.start).getMonth() + 1, 0))) {
    const d = parseYmd(p.start);
    return monthPeriod(d.getFullYear(), d.getMonth() - 1);
  }
  if (p.key === 'this_month' || p.key === 'last_month' || /^[A-Z][a-z]{2} \d{4}$/.test(p.label)) {
    const d = parseYmd(p.start);
    const prev = monthPeriod(d.getFullYear(), d.getMonth() - 1);
    // Running month: compare like-for-like (same number of days)
    if (p.running) {
      const days = daysBetween(p.start, p.end);
      const end = addDays(prev.start, days - 1);
      return { start: prev.start, end: end > prev.end ? prev.end : end, label: `${prev.label} (same ${days} days)` };
    }
    return prev.key === 'last_month' ? { ...prev, label: 'Last month' } : prev;
  }
  if (p.label === 'This week') {
    const days = daysBetween(p.start, p.end);
    const s = addDays(p.start, -7);
    return { start: s, end: addDays(s, days - 1), label: `Last week (same ${days} day${days > 1 ? 's' : ''})` };
  }
  if (p.key === 'today') return { ...yesterday() };
  if (p.key === 'yesterday') {
    const d = addDays(p.start, -1);
    return { start: d, end: d, label: 'Day before' };
  }
  const len = daysBetween(p.start, p.end);
  const end = addDays(p.start, -1);
  const start = addDays(end, -(len - 1));
  return { start, end, label: len === 1 ? prettyDay(start) : `Previous ${len} days` };
}

/** The natural "current" period for a comparison target ("last month" -> this month). */
export function currentFor(p: Period): Period {
  if (p.key === 'last_month' || /^[A-Z][a-z]{2} \d{4}$/.test(p.label)) return thisMonth();
  if (p.label === 'Last week') return thisWeek();
  if (p.key === 'yesterday') return today();
  return p;
}

const NUM_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, ninety: 90, hundred: 100,
  a: 1, an: 1, single: 1, couple: 2, few: 3,
};
export function wordNumber(w: string): number | null {
  if (/^\d+$/.test(w)) return Number(w);
  return NUM_WORDS[w] ?? null;
}

function monthIndex(w: string): number {
  const i = MONTHS.indexOf(w);
  if (i >= 0) return i;
  const j = MONTH_SHORT.indexOf(w.slice(0, 3));
  if (w.length >= 3 && j >= 0 && (MONTHS[j].startsWith(w) || w === 'sept')) return j;
  return -1;
}

export interface FoundPeriod { period: Period; at: number }

/**
 * Every date range mentioned in the text, in order. Text should be lower case
 * with number words already turned into digits.
 */
export function findPeriods(text: string): FoundPeriod[] {
  const found: FoundPeriod[] = [];
  const spans: [number, number][] = [];
  const add = (re: RegExp, make: (m: RegExpExecArray) => Period | null) => {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      const a = m.index, b = m.index + m[0].length;
      if (spans.some(([x, y]) => a < y && b > x)) continue; // already part of an earlier match
      const p = make(m);
      if (p) { found.push({ period: p, at: a }); spans.push([a, b]); }
    }
  };
  const now = new Date();
  // explicit ranges first: "from 1 sept to 10 sept", "1 aug 2026 - 31 aug 2026", "1 to 11 sep", "sep 1 to sep 11", "1/9/2026 to 11/9/2026"
  const mk = (d1: number, m1: number, y1: number | null, d2: number, m2: number, y2: number | null): Period | null => {
    if (m1 < 0 || m2 < 0 || d1 > 31 || d2 > 31) return null;
    let ye = y2 ?? y1 ?? now.getFullYear();
    if (!y2 && !y1 && new Date(ye, m2, d2) > now) ye -= 1;
    const ys = y1 ?? (m1 > m2 ? ye - 1 : ye);
    const a = ymd(new Date(ys, m1, d1)), b = ymd(new Date(ye, m2, d2));
    // exactly one calendar month -> name it like a month ("Aug 2026")
    if (a.slice(0, 7) === b.slice(0, 7) && a.endsWith('-01') && b === ymd(new Date(ye, m2 + 1, 0))) return monthPeriod(ye, m2);
    return a <= b ? { start: a, end: b, label: `${shortDay(a)} – ${shortDay(b)}` } : { start: b, end: a, label: `${shortDay(b)} – ${shortDay(a)}` };
  };
  const SEP = '(?:to|and|till|until|through|upto|up to|-|–)';
  const D = '(\\d{1,2})(?:st|nd|rd|th)?';
  const M = '([a-z]{3,9})';
  const Y = '(?:\\s+(\\d{4}))?';
  // 1 aug [2026] to 31 aug [2026]
  add(new RegExp(`\\b(?:from|between)?\\s*${D}\\s+(?:of\\s+)?${M}${Y}\\s+${SEP}\\s+${D}\\s+(?:of\\s+)?${M}${Y}\\b`, 'g'), (m) =>
    mk(Number(m[1]), monthIndex(m[2]), m[3] ? Number(m[3]) : null, Number(m[4]), monthIndex(m[5]), m[6] ? Number(m[6]) : null));
  // sep 1 to sep 11
  add(new RegExp(`\\b(?:from|between)?\\s*${M}\\s+${D}\\s+${SEP}\\s+${M}\\s+${D}${Y}\\b`, 'g'), (m) =>
    mk(Number(m[2]), monthIndex(m[1]), null, Number(m[4]), monthIndex(m[3]), m[5] ? Number(m[5]) : null));
  // 1 to 11 sep [2026]
  add(new RegExp(`\\b(?:from|between)?\\s*${D}\\s+${SEP}\\s+${D}\\s+(?:of\\s+)?${M}${Y}\\b`, 'g'), (m) =>
    mk(Number(m[1]), monthIndex(m[3]), m[4] ? Number(m[4]) : null, Number(m[2]), monthIndex(m[3]), m[4] ? Number(m[4]) : null));
  // 1/9/2026 to 11/9/2026
  add(/\b(\d{1,2})[/.](\d{1,2})[/.](\d{2,4})\s+(?:to|-|till|until)\s+(\d{1,2})[/.](\d{1,2})[/.](\d{2,4})\b/g, (m) => {
    const y = (x: string) => Number(x.length === 2 ? `20${x}` : x);
    return mk(Number(m[1]), Number(m[2]) - 1, y(m[3]), Number(m[4]), Number(m[5]) - 1, y(m[6]));
  });
  add(/\bday before yesterday\b/g, () => {
    const d = addDays(todayYmd(), -2);
    return { start: d, end: d, label: prettyDay(d) };
  });
  add(/\btoday'?s?\b|\bso far today\b/g, () => today());
  add(/\byesterday'?s?\b/g, () => yesterday());
  add(/\b(?:this|current) week'?s?\b|\bweek so far\b/g, () => thisWeek());
  add(/\b(?:last|previous|past) week'?s?\b/g, () => lastWeek());
  add(/\b(?:this|current) month'?s?\b|\bmonth so far\b|\bmonth to date\b|\bmtd\b/g, () => thisMonth());
  add(/\b(?:last|previous|past) month'?s?\b/g, () => lastMonth());
  add(/\b(?:this|current) year\b|\bytd\b/g, () => ({ start: `${now.getFullYear()}-01-01`, end: todayYmd(), label: 'This year', running: true }));
  add(/\b(?:last|previous) year\b/g, () => ({ start: `${now.getFullYear() - 1}-01-01`, end: `${now.getFullYear() - 1}-12-31`, label: `${now.getFullYear() - 1}` }));
  add(/\b(?:last|past|previous)\s+(\d+)\s+(day|days|week|weeks|month|months)\b/g, (m) => {
    const n = Number(m[1]);
    const unit = m[2];
    const days = unit.startsWith('day') ? n : unit.startsWith('week') ? n * 7 : n * 30;
    const p = lastNDays(days);
    return { ...p, label: `Last ${n} ${unit}` };
  });
  add(/\b(?:all time|overall|full period|ever|till date|till now|whole period|everything)\b/g, () => FULL);
  // "5 sept", "5th of september 2026", "sept 5"
  add(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([a-z]{3,9})(?:\s+(\d{4}))?\b/g, (m) => {
    const mi = monthIndex(m[2]);
    if (mi < 0) return null;
    let y = m[3] ? Number(m[3]) : now.getFullYear();
    if (!m[3] && new Date(y, mi, Number(m[1])) > now) y -= 1;
    const d = ymd(new Date(y, mi, Number(m[1])));
    return { start: d, end: d, label: prettyDay(d) };
  });
  add(/\b([a-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?\b(?!\s*(?:day|week|month|order|product))/g, (m) => {
    const mi = monthIndex(m[1]);
    if (mi < 0 || Number(m[2]) > 31) return null;
    let y = now.getFullYear();
    if (new Date(y, mi, Number(m[2])) > now) y -= 1;
    const d = ymd(new Date(y, mi, Number(m[2])));
    return { start: d, end: d, label: prettyDay(d) };
  });
  add(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})\b/g, (m) => {
    const y = Number(m[3].length === 2 ? `20${m[3]}` : m[3]);
    const d = ymd(new Date(y, Number(m[2]) - 1, Number(m[1])));
    return { start: d, end: d, label: prettyDay(d) };
  });
  // Month names: "january", "in sept 2026"
  add(/\b(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\b(?:\s+(\d{4}))?/g, (m) => {
    if (m[1] === 'may' && !m[2] && !/\b(?:in|of|for|during)\s+may\b/.test(text)) return null; // "may" the verb
    const mi = monthIndex(m[1]);
    if (mi < 0) return null;
    let y = m[2] ? Number(m[2]) : now.getFullYear();
    if (!m[2] && new Date(y, mi, 1) > now) y -= 1;
    return monthPeriod(y, mi);
  });
  return found.sort((a, b) => a.at - b.at);
}
