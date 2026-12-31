// ---------------------------------------------------------------------------
//  Month forecast for the Overview speedometers (online + store).
//
//  How it works (all in the browser, from the loaded orders / bills):
//   1. A daily series (orders, revenue) is built from the whole history.
//   2. ~20 models compete: moving averages, weekday profile, exponential
//      smoothing (SES), damped Holt trend, Holt-Winters with a weekly pattern,
//      ridge regression (trend + weekday), weekly-trend regression and a
//      growth model — each with a few settings.
//   3. Every model is BACK-TESTED on earlier months: standing on the 1st, 8th,
//      15th and 22nd of each finished month, it forecasts the rest of that
//      month and is compared with what really happened (error = |forecast −
//      actual| ÷ actual).
//   4. The model with the lowest average error wins — or the average of the
//      best three, when that tested better. Only data from BEFORE the month
//      being forecast is used to choose and fit (no peeking).
//   5. Month target = the winner's forecast made on the 1st (data before the
//      month). Target to date = the part of it up to the as-of day.
//      Projected finish = actual so far + the winner's forecast of the days
//      left, made with everything known today.
//  With little history (e.g. a store with a few weeks of bills) it falls back
//  to the run-rate and says so.
// ---------------------------------------------------------------------------

export interface DayPoint { date: string; orders: number; revenue: number }

export interface MetricForecast {
  actualToDate: number;
  /** null when there isn't enough history before the month to set a target */
  targetToDate: number | null;
  targetMonth: number | null;
  projected: number;
  /** typical error of the chosen model in back-tests (0.16 = ±16%), null when untested */
  error: number | null;
  model: string;
  tested: number;
  lowData: boolean;
}

export interface MonthForecast {
  monthStart: string;   // 2026-10-01
  monthEnd: string;     // 2026-10-31
  asOf: string;         // 2026-10-15
  /** Last day of data loaded (asOf is earlier when an earlier period was picked) */
  dataEnd: string;
  dayOfMonth: number;
  daysInMonth: number;
  complete: boolean;
  /** the month picked isn't in the data yet — showing the latest month that is */
  shiftedFrom: string | null;
  historyDays: number;
  orders: MetricForecast;
  revenue: MetricForecast;
}

// ---- dates ----
const DAY = 86_400_000;
const toTime = (s: string) => new Date(s + 'T00:00:00').getTime();
export const ymd = (t: number | Date) => {
  const d = typeof t === 'number' ? new Date(t) : t;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const addDays = (s: string, n: number) => ymd(new Date(toTime(s) + n * DAY + 3_600_000));
const monthStartOf = (s: string) => s.slice(0, 8) + '01';
const monthEndOf = (s: string) => { const d = new Date(toTime(monthStartOf(s))); d.setMonth(d.getMonth() + 1); d.setDate(0); return ymd(d); };
const dowOf = (s: string) => (new Date(toTime(s)).getDay() + 6) % 7; // Mon = 0

// ---- models: (history, horizon, weekday of the first forecast day) -> daily forecast ----
type Model = (y: number[], h: number, dow0: number, dowHist: number[]) => number[];
const mean = (a: number[]) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
const tail = (a: number[], n: number) => a.slice(Math.max(0, a.length - n));
const flat = (v: number, h: number) => Array.from({ length: h }, () => Math.max(0, v));

const MA = (n: number): Model => (y, h) => flat(mean(tail(y, n)), h);

const DOW = (n: number): Model => (y, h, dow0, dh) => {
  const lvl = mean(tail(y, n));
  const by: number[][] = [[], [], [], [], [], [], []];
  y.forEach((v, i) => by[dh[i]].push(v));
  const f = by.map((a) => mean(a));
  const m = mean(f) || 1;
  return Array.from({ length: h }, (_, i) => Math.max(0, lvl * (f[(dow0 + i) % 7] / m)));
};

const SES = (a: number): Model => (y, h) => {
  let l = y[0] ?? 0;
  for (let i = 1; i < y.length; i++) l = a * y[i] + (1 - a) * l;
  return flat(l, h);
};

const HOLT = (a: number, b: number, phi: number): Model => (y, h) => {
  let l = y[0] ?? 0, t = 0;
  for (let i = 1; i < y.length; i++) {
    const pl = l;
    l = a * y[i] + (1 - a) * (l + phi * t);
    t = b * (l - pl) + (1 - b) * phi * t;
  }
  const out: number[] = [];
  let damp = 0;
  for (let i = 0; i < h; i++) { damp += phi ** (i + 1); out.push(Math.max(0, l + damp * t)); }
  return out;
};

const HW = (a: number, b: number, g: number): Model => (y, h, dow0, dh) => {
  const m = 7;
  if (y.length < 2 * m) return MA(28)(y, h, dow0, dh);
  let l = mean(y.slice(0, m));
  let t = (mean(y.slice(m, 2 * m)) - l) / m;
  const s: number[] = y.slice(0, m).map((v) => v - l);
  for (let i = m; i < y.length; i++) {
    const pl = l;
    l = a * (y[i] - s[i - m]) + (1 - a) * (l + t);
    t = b * (l - pl) + (1 - b) * t;
    s.push(g * (y[i] - l) + (1 - g) * s[i - m]);
  }
  const n = y.length;
  return Array.from({ length: h }, (_, i) => Math.max(0, l + (i + 1) * t * 0.5 + s[n - m + (i % m)]));
};

/** Ridge regression on the last n days: level + trend + weekday. */
const RIDGE = (n: number, lam = 5): Model => (y, h, dow0, dh) => {
  const k = Math.min(n, y.length);
  if (k < 21) return MA(28)(y, h, dow0, dh);
  const off = y.length - k;
  const row = (i: number, dw: number) => [1, i / 30, ...[0, 1, 2, 3, 4, 5].map((d) => (dw === d ? 1 : 0))];
  const X = Array.from({ length: k }, (_, j) => row(j, dh[off + j]));
  const Y = y.slice(off);
  const p = X[0].length;
  const A = Array.from({ length: p }, (_, r) => Array.from({ length: p }, (_, c) => X.reduce((s, x) => s + x[r] * x[c], 0) + (r === c ? lam : 0)));
  const B = Array.from({ length: p }, (_, r) => X.reduce((s, x, j) => s + x[r] * Y[j], 0));
  const w = solve(A, B);
  if (!w) return MA(28)(y, h, dow0, dh);
  return Array.from({ length: h }, (_, i) => {
    const x = row(k + i, (dow0 + i) % 7);
    return Math.max(0, x.reduce((s, v, c) => s + v * w[c], 0));
  });
};

/** Weekly totals with a trend line (ridge), spread evenly over the days. */
const WEEKLY = (weeks: number): Model => (y, h, dow0, dh) => {
  const n = Math.floor(y.length / 7) * 7;
  const wk: number[] = [];
  for (let i = y.length - n; i < y.length; i += 7) wk.push(y.slice(i, i + 7).reduce((s, v) => s + v, 0));
  const W = tail(wk, weeks);
  if (W.length < 3) return MA(28)(y, h, dow0, dh);
  const t = W.map((_, i) => i);
  const A = [[W.length + 2, t.reduce((s, v) => s + v, 0)], [t.reduce((s, v) => s + v, 0), t.reduce((s, v) => s + v * v, 0) + 2]];
  const B = [W.reduce((s, v) => s + v, 0), W.reduce((s, v, i) => s + v * i, 0)];
  const w = solve(A, B);
  if (!w) return MA(28)(y, h, dow0, dh);
  return Array.from({ length: h }, (_, i) => Math.max(0, (w[0] + w[1] * (W.length + i / 7)) / 7));
};

/** Recent level grown by the change between the last two windows (capped). */
const GROWTH = (n: number): Model => (y, h, dow0, dh) => {
  if (y.length < 2 * n) return MA(n)(y, h, dow0, dh);
  const a = mean(tail(y, n)), b = mean(y.slice(y.length - 2 * n, y.length - n));
  const g = Math.min(1.8, Math.max(0.6, b > 0 ? a / b : 1)) ** (1 / n);
  return Array.from({ length: h }, (_, i) => Math.max(0, a * g ** (n / 2 + i + 1)));
};

function solve(A: number[][], B: number[]): number[] | null {
  const n = B.length;
  const M = A.map((r, i) => [...r, B[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((r, i) => r[n] / r[i]);
}

const MODELS: { name: string; fn: Model }[] = [
  { name: '14-day average', fn: MA(14) },
  { name: '28-day average', fn: MA(28) },
  { name: '56-day average', fn: MA(56) },
  { name: 'Weekday pattern (28 days)', fn: DOW(28) },
  { name: 'Weekday pattern (56 days)', fn: DOW(56) },
  { name: 'Exponential smoothing (0.1)', fn: SES(0.1) },
  { name: 'Exponential smoothing (0.2)', fn: SES(0.2) },
  { name: 'Exponential smoothing (0.3)', fn: SES(0.3) },
  { name: 'Exponential smoothing (0.5)', fn: SES(0.5) },
  { name: 'Holt trend (damped)', fn: HOLT(0.2, 0.05, 0.9) },
  { name: 'Holt trend (fast)', fn: HOLT(0.3, 0.1, 0.9) },
  { name: 'Holt-Winters weekly', fn: HW(0.2, 0.02, 0.1) },
  { name: 'Holt-Winters weekly (fast)', fn: HW(0.3, 0.05, 0.3) },
  { name: 'Holt-Winters weekly (slow)', fn: HW(0.1, 0.01, 0.1) },
  { name: 'Ridge regression (8 weeks)', fn: RIDGE(56) },
  { name: 'Ridge regression (12 weeks)', fn: RIDGE(84) },
  { name: 'Weekly trend (8 weeks)', fn: WEEKLY(8) },
  { name: 'Weekly trend (12 weeks)', fn: WEEKLY(12) },
  { name: 'Growth (3 weeks)', fn: GROWTH(21) },
  { name: 'Growth (4 weeks)', fn: GROWTH(28) },
];

const MIN_HISTORY = 28;   // days before an origin to test from it
const sum = (a: number[]) => a.reduce((s, v) => s + v, 0);

interface Chosen { name: string; run: (y: number[], h: number, dow0: number, dh: number[]) => number[]; error: number | null; tested: number }

/** Back-test every model on the history (data before `cutoff` index) and pick the best (or best-3 average). */
function choose(y: number[], dh: number[], dates: string[]): Chosen {
  // origins: 1st / 8th / 15th / 22nd of every month that finished inside the history
  const origins: { i: number; h: number }[] = [];
  for (let i = MIN_HISTORY; i < y.length; i++) {
    const d = dates[i];
    const dd = Number(d.slice(8, 10));
    if (![1, 8, 15, 22].includes(dd)) continue;
    const end = monthEndOf(d);
    const endIdx = i + Math.round((toTime(end) - toTime(d)) / DAY);
    if (endIdx >= y.length) continue;
    origins.push({ i, h: endIdx - i + 1 });
  }
  const runs = MODELS.map((m) => ({ m, errs: [] as number[], f: [] as number[] }));
  const actuals: number[] = [];
  for (const o of origins) {
    const actual = sum(y.slice(o.i, o.i + o.h));
    if (actual <= 0) continue;
    actuals.push(actual);
    for (const r of runs) {
      const f = sum(r.m.fn(y.slice(0, o.i), o.h, dh[o.i], dh.slice(0, o.i)));
      r.f.push(f);
      r.errs.push(Math.abs(f - actual) / actual);
    }
  }
  if (actuals.length < 3) {
    const fb = MODELS[1];
    return { name: 'Run-rate (not enough history to test models)', run: fb.fn, error: null, tested: actuals.length };
  }
  runs.sort((a, b) => mean(a.errs) - mean(b.errs));
  const best = runs[0];
  const top3 = runs.slice(0, 3);
  const ensErr = mean(actuals.map((a, k) => Math.abs(mean(top3.map((r) => r.f[k])) - a) / a));
  if (ensErr < mean(best.errs)) {
    return {
      name: `Average of ${top3.map((r) => r.m.name).join(', ')}`,
      run: (yy, h, d0, dd) => { const fs = top3.map((r) => r.m.fn(yy, h, d0, dd)); return fs[0].map((_, i) => mean(fs.map((f) => f[i]))); },
      error: ensErr, tested: actuals.length,
    };
  }
  return { name: best.m.name, run: best.m.fn, error: mean(best.errs), tested: actuals.length };
}

/**
 * Forecast for the month holding `refDate` (or the latest month with data,
 * when `refDate` is after it). `days` = one point per day with data; missing
 * days count as 0.
 */
export function forecastMonth(points: DayPoint[], refDate: string, today: string = ymd(new Date()), span?: { first: string; last: string }): MonthForecast | null {
  if (!points.length && !span) return null;
  const byDay = new Map(points.map((p) => [p.date, p]));
  // `span` = first / last day of ALL the data (no filters). With a filter on
  // (a category, a state …) the days without a matching order are real zeros,
  // and the data still runs to the last day loaded — so the dials stay on the
  // right month and day instead of jumping to that filter's last sale.
  const first = span?.first ?? points.reduce((m, p) => (p.date < m ? p.date : m), points[0].date);
  const last = span?.last ?? points.reduce((m, p) => (p.date > m ? p.date : m), points[0].date);
  // Data is complete up to today (or the last day with data, if the files are older)
  const dataEnd = last < today ? last : today;

  let ref = refDate > dataEnd ? dataEnd : refDate;
  let shiftedFrom: string | null = null;
  if (monthStartOf(refDate) > monthStartOf(dataEnd)) { shiftedFrom = monthStartOf(refDate); ref = dataEnd; }
  if (ref < first) ref = first;
  const monthStart = monthStartOf(ref);
  const monthEnd = monthEndOf(ref);
  // "To date" = the end of the picked period (e.g. Custom 1–15 Sep → till 15 Sep),
  // never after the data.
  const asOf = ref;
  const daysInMonth = Math.round((toTime(monthEnd) - toTime(monthStart)) / DAY) + 1;
  const dayOfMonth = Math.round((toTime(asOf) - toTime(monthStart)) / DAY) + 1;

  // Continuous daily arrays from the first day of data to the as-of day
  const dates: string[] = [];
  for (let d = first; d <= asOf; d = addDays(d, 1)) dates.push(d);
  const dh = dates.map(dowOf);
  const mi = dates.indexOf(monthStart) < 0 ? 0 : dates.indexOf(monthStart);
  const historyDays = mi;

  const one = (key: 'orders' | 'revenue'): MetricForecast => {
    const y = dates.map((d) => byDay.get(d)?.[key] ?? 0);
    const before = y.slice(0, mi);
    const actualToDate = sum(y.slice(mi));
    const lowData = before.length < MIN_HISTORY;
    if (lowData) {
      // Not enough history before this month to set a fair target: no target,
      // just the run-rate of the last (up to) 28 days for the days left.
      const rate = mean(tail(y, Math.min(28, y.length)));
      const left = daysInMonth - dayOfMonth;
      return { actualToDate, targetToDate: null, targetMonth: null, projected: actualToDate + rate * left, error: null, model: `Run-rate — needs ${MIN_HISTORY} days of history before the month to set a target (has ${before.length})`, tested: 0, lowData: true };
    }
    const c = choose(before, dh.slice(0, mi), dates.slice(0, mi));
    const f = c.run(before, daysInMonth, dowOf(monthStart), dh.slice(0, mi));
    const targetToDate = sum(f.slice(0, dayOfMonth));
    const targetMonth = sum(f);
    const left = daysInMonth - dayOfMonth;
    const fNow = left > 0 ? c.run(y, left, dowOf(addDays(asOf, 1)), dh) : [];
    return { actualToDate, targetToDate, targetMonth, projected: actualToDate + sum(fNow), error: c.error, model: c.name, tested: c.tested, lowData };
  };

  return {
    monthStart, monthEnd, asOf, dataEnd, dayOfMonth, daysInMonth, complete: dayOfMonth >= daysInMonth,
    shiftedFrom, historyDays, orders: one('orders'), revenue: one('revenue'),
  };
}
