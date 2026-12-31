/** Seeded random numbers: every visitor sees the same figures. */
export function rng(seed: number) {
  let s = seed >>> 0;
  const next = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const int = (a: number, b: number) => a + Math.floor(next() * (b - a + 1));
  const pick = <T,>(l: readonly T[]): T => l[Math.floor(next() * l.length)];
  const chance = (p: number) => next() < p;
  const weighted = <T,>(l: readonly T[], w: (x: T) => number): T => {
    let t = 0; for (const x of l) t += w(x);
    let r = next() * t;
    for (const x of l) { r -= w(x); if (r <= 0) return x; }
    return l[l.length - 1];
  };
  const poisson = (m: number) => { const e = Math.exp(-m); let k = 0, p = 1; do { k++; p *= next(); } while (p > e); return k - 1; };
  return { next, int, pick, chance, weighted, poisson };
}
export const hash = (t: string) => { let h = 2166136261; for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619); return h >>> 0; };
