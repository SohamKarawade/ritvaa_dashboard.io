/** Product pictures, drawn as SVG: one design per category with different stones, patterns and backdrops. */
import { hash } from './random';

const BACK = [['#fdf6ec', '#f3dfc1'], ['#fbeff0', '#efcfd3'], ['#eef4f3', '#c9dedb'], ['#f4f0fa', '#d9cdee'], ['#f3f3f0', '#d9d6cb'], ['#eef2fa', '#c8d5ec'], ['#fff5e9', '#fbd9b5'], ['#f1f6ea', '#d3e2bd']];
const STONE = ['#b3122f', '#0f7b5c', '#2447a8', '#7a2aa0', '#e9f4ff', '#d9427a', '#0f8a9c', '#f5efe6'];
const cache = new Map<string, string>();
const P = (cx: number, cy: number, r: number, a: number) => [cx + r * Math.cos(a), cy + r * Math.sin(a)] as const;
const f = (n: number) => Math.round(n * 10) / 10;

export function picture(category: string, key: string, silver = false): string {
  const v = hash(key) % 24, id = `${category}|${v}|${silver}`;
  const hit = cache.get(id);
  if (hit) return hit;
  const [b1, b2] = BACK[v % BACK.length], st = STONE[(v * 5 + 3) % STONE.length], n = v % 3, big = v % 2;
  const g = silver ? ['#ffffff', '#c9ced6', '#8b93a0', '#5d6572'] : ['#fff0b8', '#e8b84a', '#b9801f', '#7d5210'];
  const gold = 'url(#g)', dot = (x: number, y: number, r: number, fill = gold) => `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${fill}" stroke="${g[3]}" stroke-width=".8"/>`;
  const gem = (x: number, y: number, r: number) => `${dot(x, y, r + 3)}<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${st}"/><circle cx="${f(x - r * 0.3)}" cy="${f(y - r * 0.35)}" r="${f(r * 0.28)}" fill="#fff" opacity=".75"/>`;
  const flower = (x: number, y: number, r: number, k = 8) => Array.from({ length: k }, (_, i) => { const [a, b] = P(x, y, r * 0.72, (i / k) * Math.PI * 2); return `<ellipse cx="${f(a)}" cy="${f(b)}" rx="${f(r * 0.36)}" ry="${f(r * 0.2)}" transform="rotate(${f((i / k) * 360)} ${f(a)} ${f(b)})" fill="${gold}" stroke="${g[3]}" stroke-width=".7"/>`; }).join('') + gem(x, y, r * 0.3);
  const drop = (x: number, y: number, h: number) => `<path d="M${f(x)} ${f(y)} C${f(x + h * 0.55)} ${f(y + h * 0.6)} ${f(x + h * 0.4)} ${f(y + h)} ${f(x)} ${f(y + h)} C${f(x - h * 0.4)} ${f(y + h)} ${f(x - h * 0.55)} ${f(y + h * 0.6)} ${f(x)} ${f(y)}Z" fill="${gold}" stroke="${g[3]}"/><circle cx="${f(x)}" cy="${f(y + h * 0.66)}" r="${f(h * 0.17)}" fill="${st}"/>`;
  // beads along a hanging curve, returns the points too
  const curve = (w: number, top: number, low: number, k: number) => {
    const pts = Array.from({ length: 241 }, (_, i) => { const t = i / 120 - 1; return [200 + t * w * (1 - 0.12 * t * t), top + (low - top) * (1 - Math.pow(Math.abs(t), 2.3))] as const; });
    const len = [0]; for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    let q = 0;
    return Array.from({ length: k }, (_, i) => { const want = (i / (k - 1)) * len[240]; while (q < 240 && len[q] < want) q++; return pts[q]; });   // evenly spaced
  };
  const beads = (pts: readonly (readonly [number, number])[], r: number, fill = gold, alt?: string) => pts.map(([x, y], i) => dot(x, y, r, alt && i % 4 < 2 ? alt : fill)).join('');
  const earring = (x: number, y: number, s: number) => (n === 0
    ? `${flower(x, y, 24 * s)}<path d="M${f(x - 26 * s)} ${f(y + 62 * s)} Q${f(x)} ${f(y + 6 * s)} ${f(x + 26 * s)} ${f(y + 62 * s)}Z" fill="${gold}" stroke="${g[3]}"/>${[-2, -1, 0, 1, 2].map((i) => dot(x + i * 11 * s, y + 69 * s, 4.5 * s, i % 2 ? st : gold)).join('')}`
    : n === 1 ? `${gem(x, y - 8 * s, 9 * s)}<circle cx="${x}" cy="${f(y + 38 * s)}" r="${30 * s}" fill="none" stroke="${gold}" stroke-width="${7 * s}"/>${flower(x, y + 38 * s, 17 * s, 6)}${drop(x, y + 72 * s, 26 * s)}`
      : `${flower(x, y, 20 * s, 6)}${drop(x, y + 20 * s, 60 * s)}${[-1, 0, 1].map((i) => dot(x + i * 12 * s, y + 88 * s - Math.abs(i) * 5, 4 * s, st)).join('')}`);
  const pair = (y: number, s: number) => earring(70, y, s) + earring(330, y, s);
  let art = '';
  switch (category) {
    case 'Ring': {
      art = `<ellipse cx="200" cy="245" rx="86" ry="92" fill="none" stroke="${gold}" stroke-width="${15 + n * 3}"/><ellipse cx="200" cy="245" rx="86" ry="92" fill="none" stroke="${g[0]}" stroke-width="2.5" opacity=".8" stroke-dasharray="70 90"/>`
        + (n === 0 ? flower(200, 145, 46, 10) : n === 1 ? gem(200, 142, 27) + [-1, 1].map((i) => gem(200 + i * 42, 158, 10)).join('') : [0, 1, 2, 3, 4, 5, 6].map((i) => { const [x, y] = P(200, 245, 92, -Math.PI / 2 + (i - 3) * 0.24); return gem(x, y, 8); }).join(''));
      break;
    }
    case 'Bangles': case 'Kada': {
      const k = category === 'Kada' ? 1 : 3;
      art = Array.from({ length: k }, (_, j) => { const cx = 200 + (j - (k - 1) / 2) * 34, r = 104;
        return `<ellipse cx="${cx}" cy="200" rx="${r - 14}" ry="${r}" fill="none" stroke="${gold}" stroke-width="${k === 1 ? 26 : 13}"/><ellipse cx="${cx}" cy="200" rx="${r - 14}" ry="${r}" fill="none" stroke="${g[3]}" stroke-width="${k === 1 ? 16 : 6}" stroke-dasharray="3 9" opacity=".55"/>${Array.from({ length: 12 }, (_, i) => { const a = (i / 12) * Math.PI * 2; return (k === 1 ? gem : (x: number, y: number) => dot(x, y, 4.2, i % 2 ? st : gold))(cx + (r - 14) * Math.cos(a), 200 + r * Math.sin(a), 5); }).join('')}`; }).join('');
      if (category === 'Kada' && big) art += flower(200, 96, 30) + flower(200, 304, 30);
      break;
    }
    case 'Earrings': art = earring(125, 120, 1.7) + earring(275, 120, 1.7); break;
    case 'Bracelet': case 'Hand Mangalsutra': case 'Anklet': {
      const pts = Array.from({ length: 44 }, (_, i) => P(200, 200, 1, (i / 44) * Math.PI * 2)).map(([x, y]) => [200 + (x - 200) * 125, 200 + (y - 200) * 82] as const);
      const black = category === 'Hand Mangalsutra';
      art = beads(pts, 7, gold, black ? '#17141c' : undefined) + (category === 'Anklet' ? [0, 1, 2, 3, 4, 5, 6].map((i) => drop(125 + i * 25, 268 + 14 * Math.sin((i / 6) * Math.PI), 24)).join('') : flower(200, 282, 34 + n * 5, 8 + n) + (big ? gem(150, 272, 8) + gem(250, 272, 8) : ''));
      break;
    }
    case 'Chain': {
      const c = [curve(120, 60, 290, 58), curve(92, 60, 245, 50)];
      art = (n === 2 ? c : [c[0]]).map((p) => p.map(([x, y], i) => (n === 1 ? `<ellipse cx="${f(x)}" cy="${f(y)}" rx="7.5" ry="4" transform="rotate(${i % 2 ? 50 : -30} ${f(x)} ${f(y)})" fill="none" stroke="${gold}" stroke-width="3"/>` : dot(x, y, i % 6 === 0 ? 6.5 : 4))).join('')).join('');
      break;
    }
    case 'Mala': art = beads(curve(125, 45, 325, 62), 6, gold, big ? st : undefined) + beads(curve(98, 45, 275, 50), 5, gold) + (n ? flower(200, 340, 24) : ''); break;
    case 'Mangalsutra': art = beads(curve(112, 45, 265, 62), 4.6, gold, '#17141c') + beads(curve(98, 45, 250, 58), 4, '#17141c', gold) + (n === 0 ? flower(200, 292, 40, 10) + drop(200, 326, 34) : n === 1 ? dot(178, 280, 20) + dot(222, 280, 20) + gem(178, 280, 7) + gem(222, 280, 7) + drop(200, 296, 38) : `<path d="M150 270 Q200 350 250 270 Q200 300 150 270Z" fill="${gold}" stroke="${g[3]}"/>${gem(200, 296, 9)}${[-2, -1, 0, 1, 2].map((i) => dot(200 + i * 18, 326 - Math.abs(i) * 13, 5, st)).join('')}`); break;
    case 'Pendant Set': case 'Chain with Pendant': art = beads(curve(88, 45, 225, 48), 3.2) + flower(200, 262, 40 + n * 3, 8 + n * 2) + drop(200, 300, 34) + (category === 'Pendant Set' ? pair(170, 0.62) : ''); break;
    case 'Maang Tikka': art = beads(Array.from({ length: 18 }, (_, i) => [200, 40 + i * 8.5] as const), 3.4) + flower(200, 230, 46, 10) + [-2, -1, 0, 1, 2].map((i) => dot(200 + i * 18, 290 - Math.abs(i) * 7, 6, i % 2 ? gold : st)).join('') + drop(200, 296, 34); break;
    case 'Choker Set': {
      art = [0, 1, 2, 3].map((r) => beads(curve(122 - r * 2, 95 + r * 14, 185 + r * 15, 40), 6.6, r % 2 ? gold : gold, r === 1 ? st : undefined)).join('') + curve(110, 150, 245, 9).map(([x, y], i) => (i % 2 ? drop(x, y - 6, 26) : gem(x, y + 4, 8))).join('') + pair(265, 0.78);
      break;
    }
    default: { // Necklace Set, Long Set, U Haar
      const long = category !== 'Necklace Set', low = long ? 285 : 225, w = category === 'U Haar' ? 128 : long ? 96 : 118;
      const outer = curve(w, 55, low, long ? 34 : 26);
      art = beads(outer, long ? 7 : 8.5, gold, big ? st : undefined) + beads(curve(w - 20, 55, low - 28, 30), 4.5)
        + outer.filter((_, i) => i > (long ? 9 : 5) && i < outer.length - (long ? 10 : 6) && i % 2 === 0).map(([x, y]) => drop(x, y + 5, 26)).join('')
        + flower(200, low + 30, 34 + n * 5, 8 + n * 2) + drop(200, low + 62, 32) + pair(long ? 250 : 262, long ? 0.7 : 0.8);
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" width="800" height="800"><defs><radialGradient id="b" cx=".5" cy=".42" r=".75"><stop offset="0" stop-color="${b1}"/><stop offset="1" stop-color="${b2}"/></radialGradient><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${g[0]}"/><stop offset=".45" stop-color="${g[1]}"/><stop offset="1" stop-color="${g[2]}"/></linearGradient><filter id="s" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="6" stdDeviation="6" flood-color="#3b2a10" flood-opacity=".28"/></filter></defs><rect width="400" height="400" fill="url(#b)"/><ellipse cx="200" cy="372" rx="130" ry="12" fill="#000" opacity=".06"/><g filter="url(#s)">${art}</g></svg>`;
  const url = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  cache.set(id, url);
  return url;
}
