/** The data set covers May - December 2026, so the app's clock runs from the evening of 30 December 2026. */
const Real = Date;
export const TODAY = '2026-12-30';
const offset = new Real(2026, 11, 30, 18, 40).getTime() - Real.now();
class Clock extends Real {
  constructor(...a: unknown[]) {
    if (a.length === 0) super(Real.now() + offset);
    else super(...(a as [number]));
  }
  static now() { return Real.now() + offset; }
}
(globalThis as { Date: unknown }).Date = Clock;

export const DAY = 86_400_000;
export const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const at = (day: string) => new Real(`${day}T00:00:00`);
export const plus = (day: string, n: number) => { const d = at(day); d.setDate(d.getDate() + n); return iso(d); };
export const between = (a: string, b: string) => Math.round((at(b).getTime() - at(a).getTime()) / DAY);
export const daysOf = (a: string, b: string) => Array.from({ length: between(a, b) + 1 }, (_, i) => plus(a, i));
