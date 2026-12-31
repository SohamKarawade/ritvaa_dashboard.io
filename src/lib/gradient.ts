/**
 * Gradient colours for the donut charts.
 *
 * Bright, saturated colours. Categorical slices (category / collection /
 * vendor …) use these pairs in this fixed order — checked for colour-blind separation between neighbours,
 * including the last and the first (the ring closes). "Other" is always slate.
 * Charts with their own colours (status, payment …) keep their colour and get
 * a lighter end automatically.
 */
export const CAT_GRADIENTS: [string, string][] = [
  ['#a855f7', '#d946ef'], // purple → fuchsia
  ['#facc15', '#f59e0b'], // yellow → amber
  ['#06b6d4', '#22d3ee'], // cyan
  ['#f43f5e', '#ec4899'], // rose → pink
  ['#22c55e', '#4ade80'], // green
  ['#f97316', '#fb923c'], // orange
  ['#0ea5e9', '#3b82f6'], // sky → blue
];
export const OTHER_GRADIENT: [string, string] = ['#64748b', '#94a3b8'];

/** Mix a #rrggbb colour with white (t = 0 … 1). */
export function lighten(hex: string, t = 0.15): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const mix = (c: number) => Math.round(c + (255 - c) * t).toString(16).padStart(2, '0');
  return `#${mix((n >> 16) & 255)}${mix((n >> 8) & 255)}${mix(n & 255)}`;
}

/**
 * Gradient line for one slice of a ring drawn as a stroked circle (the stroke
 * starts at 3 o'clock and runs clockwise in the circle's own coordinates):
 * from the slice's start to its end, so every slice shades along its own arc.
 */
export function arcGradient(c: number, r: number, startFrac: number, frac: number) {
  const a0 = startFrac * 2 * Math.PI;
  const a1 = (startFrac + Math.min(Math.max(frac, 0.02), 0.5)) * 2 * Math.PI;
  return { x1: c + r * Math.cos(a0), y1: c + r * Math.sin(a0), x2: c + r * Math.cos(a1), y2: c + r * Math.sin(a1) };
}
