// ---------------------------------------------------------------------------
//  Competitor page — data from /api/competitors (files\load_competitor.py cleans
//  the Excel files of the "Competitor" folder: Lunessa, Kavora, BRISCA, and
//  the website's own product export).
//
//  What is counted:
//   • one product = one product page of the website, at the price of its
//     cheapest size / colour. Idols, coins, perfume, gift cards … are left out;
//   • typical price = the middle price (half the products are cheaper, half dearer);
//   • discount = MRP against selling price, as shown on the website. The average
//     discount is over the products that have one;
//   • new in 30 / 90 days = listed on the website in the 30 / 90 days before the
//     day that website was read;
//   • what a website does not show is "not available" — never a zero.
// ---------------------------------------------------------------------------

import { formatCurrency, formatNumber } from './format';

export type BrandName = 'Ritvaa' | 'Lunessa' | 'Kavora' | 'BRISCA' | string;

export interface CompProduct {
  i: number;
  brand: BrandName; subBrand: string; name: string; design: number; sku: string;
  category: string; siteCategory: string; segment: string; metal: string; stone: string; colour: string; audience: string;
  motifs: string[]; occasions: string[]; offers: string[];
  price: number; priceMax: number; mrp: number | null; discount: number;
  inStock: boolean; variants: number; photos: number | null; words: number | null; sizeDetails: boolean; weight: number | null;
  rating: number | null; reviews: number; sold: number | null; rank: number | null; listed: string; month: string; age: number | null;
  image: string; url: string;
}

export interface CompSource {
  brand: BrandName; website: string; readOn: string; products: number; jewellery: number; variants: number;
  status: string; pagesRead: boolean; hasReviews: boolean; hasOffers: boolean; bestsellerBasis: 'units' | 'rank' | '';
}

export interface CompData { products: CompProduct[]; byBrand: Map<BrandName, CompProduct[]>; sources: Map<BrandName, CompSource>; competitors: BrandName[] }

export const OWN = 'Ritvaa';
const ORDER = ['Lunessa', 'Kavora', 'BRISCA'];
export const BRAND_COLOR: Record<string, string> = { Ritvaa: '#8b5cf6', Lunessa: '#f59e0b', Kavora: '#06b6d4', BRISCA: '#f43f5e' };
export const brandColor = (b: string) => BRAND_COLOR[b] ?? '#64748b';

export const CATEGORIES = ['Earrings', 'Rings', 'Necklaces', 'Necklace & Jewellery Sets', 'Mangalsutras', 'Bracelets',
  'Bangles & Kadas', 'Chains', 'Pendants', 'Anklets', 'Nose Pins', 'Other Jewellery'];
export const SEGMENTS = ['Gold look', 'Silver', 'Real gold'];
export const SEGMENT_NOTE: Record<string, string> = {
  'Gold look': 'steel, copper, brass or alloy with a gold / silver tone', Silver: '925 silver, plain or plated', 'Real gold': '9K, 14K and 18K gold',
};

export interface Band { label: string; lo: number; hi: number }
export const BANDS: Band[] = [
  { label: '₹0–1K', lo: 0, hi: 1000 }, { label: '₹1–2K', lo: 1000, hi: 2000 }, { label: '₹2–3K', lo: 2000, hi: 3000 },
  { label: '₹3–5K', lo: 3000, hi: 5000 }, { label: '₹5–7.5K', lo: 5000, hi: 7500 }, { label: '₹7.5–10K', lo: 7500, hi: 10000 },
  { label: '₹10–20K', lo: 10000, hi: 20000 }, { label: '₹20–50K', lo: 20000, hi: 50000 }, { label: '₹50K+', lo: 50000, hi: Infinity },
];
export const bandOf = (p: number) => (BANDS.find((b) => p >= b.lo && p < b.hi) ?? BANDS[BANDS.length - 1]).label;

export const DISCOUNTS: Band[] = [
  { label: 'No discount', lo: -1, hi: 0.0001 }, { label: 'Up to 20%', lo: 0.0001, hi: 20 }, { label: '20–35%', lo: 20, hi: 35 },
  { label: '35–50%', lo: 35, hi: 50 }, { label: '50–60%', lo: 50, hi: 60 }, { label: '60% and more', lo: 60, hi: 101 },
];
export const discountOf = (d: number) => (DISCOUNTS.find((b) => d >= b.lo && d < b.hi) ?? DISCOUNTS[DISCOUNTS.length - 1]).label;

// ---- loading ----
let cache: { at: number; p: Promise<CompData> } | null = null;

export function loadCompetitors(force = false): Promise<CompData> {
  if (cache && !force && Date.now() - cache.at < 10 * 60_000) return cache.p;
  const p = (async () => {
    const res = await fetch('/api/competitors', { credentials: 'same-origin' });
    if (!res.ok) throw new Error(`Competitor data: HTTP ${res.status}`);
    return decode(await res.json());
  })();
  cache = { at: Date.now(), p };
  p.catch(() => { cache = null; });
  return p;
}

const DAY = 86_400_000;
const num = (v: unknown): number | null => (v === null || v === undefined || v === '' ? null : Number(v));
const split = (s: string, re: RegExp) => (s ? s.split(re).map((x) => x.trim()).filter(Boolean) : []);

/* eslint-disable @typescript-eslint/no-explicit-any */
function decode(d: any): CompData {
  const c = d.columns ?? {}, codes = d.codes ?? {};
  const word = (col: string, i: number): string => { const k = c[col]?.[i]; return k === undefined || k < 0 ? '' : codes[col][k]; };
  const sources = new Map<string, CompSource>();
  for (const s of d.sources ?? []) {
    sources.set(s.brand, {
      brand: s.brand, website: s.website ?? '', readOn: s.read_on ?? '', products: s.products ?? 0, jewellery: s.jewellery ?? 0, variants: s.variants ?? 0,
      status: s.status ?? '', pagesRead: !!s.pages_read, hasReviews: !!s.has_reviews, hasOffers: !!s.has_offers, bestsellerBasis: s.bestseller_basis ?? '',
    });
  }
  const products: CompProduct[] = [];
  const byBrand = new Map<string, CompProduct[]>();
  for (let i = 0; i < (d.count ?? 0); i++) {
    const brand = word('brand', i);
    const listed = c.listed_on[i] ?? '';
    const read = sources.get(brand)?.readOn ?? '';
    const p: CompProduct = {
      i, brand, subBrand: word('sub_brand', i), name: c.name[i], design: c.design_key[i], sku: c.sku[i] ?? '',
      category: word('category', i), siteCategory: word('site_category', i), segment: word('segment', i), metal: word('metal', i) || 'Not listed',
      stone: word('stone', i) || 'Not listed', colour: word('colour', i) || 'Not listed', audience: word('audience', i),
      motifs: split(word('motif', i), /,/), occasions: split(word('occasion', i), /,/), offers: split(word('offers', i), /\|/),
      price: Number(c.price[i]), priceMax: Number(c.price_max[i] ?? c.price[i]), mrp: num(c.mrp[i]), discount: Number(c.discount_pct[i] ?? 0),
      inStock: !!c.in_stock[i], variants: c.variants[i] ?? 1, photos: num(c.photos[i]), words: num(c.description_words[i]), sizeDetails: !!c.has_size_details[i],
      weight: num(c.weight_g[i]), rating: num(c.rating[i]), reviews: c.reviews[i] ?? 0, sold: num(c.units_sold[i]), rank: num(c.bestseller_rank[i]),
      listed, month: listed.slice(0, 7), age: listed && read ? Math.round((Date.parse(read) - Date.parse(listed)) / DAY) : null,
      image: c.image_url[i] ?? '', url: c.product_url[i] ?? '',
    };
    products.push(p);
    let list = byBrand.get(brand);
    if (!list) byBrand.set(brand, (list = []));
    list.push(p);
  }
  const names = [...byBrand.keys()].filter((b) => b !== OWN);
  const competitors = [...ORDER.filter((b) => names.includes(b)), ...names.filter((b) => !ORDER.includes(b)).sort()];
  return { products, byBrand, sources, competitors };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

// ---- filters (chart clicks) ----
export interface CompFilter {
  segment?: string; category?: string; band?: string; metal?: string; stone?: string; audience?: string; month?: string;
  discount?: string; offer?: string; motif?: string;
}
const TESTS: { [K in keyof CompFilter]-?: (p: CompProduct, v: string) => boolean } = {
  segment: (p, v) => p.segment === v, category: (p, v) => p.category === v, band: (p, v) => bandOf(p.price) === v, metal: (p, v) => p.metal === v,
  stone: (p, v) => p.stone === v, audience: (p, v) => p.audience === v, month: (p, v) => p.month === v, discount: (p, v) => discountOf(p.discount) === v,
  offer: (p, v) => p.offers.includes(v), motif: (p, v) => p.motifs.includes(v),
};
/** Products left after the filters; `skip` = the filter a chart ignores for itself (so it keeps all its bars). */
export function applyFilter(list: CompProduct[], f: CompFilter, skip?: keyof CompFilter): CompProduct[] {
  const on = (Object.keys(f) as (keyof CompFilter)[]).filter((k) => f[k] && k !== skip);
  return on.length ? list.filter((p) => on.every((k) => TESTS[k](p, f[k]!))) : list;
}

// ---- figures ----
export function median(v: number[]): number | null {
  if (!v.length) return null;
  const s = [...v].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
const mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);
const share = (n: number, of: number) => (of ? (n / of) * 100 : null);

export interface Stats {
  products: number; designs: number; median: number | null; avg: number | null; min: number | null; max: number | null;
  discounted: number; discountedShare: number | null; avgDiscount: number | null; halfOffShare: number | null; withMrp: number;
  inStock: number; inStockShare: number | null; new30: number; new90: number; dated: number;
  photos: number | null; onePhoto: number; sizeDetailsShare: number | null; words: number | null;
  rating: number | null; rated: number; reviews: number;
}
export function stats(list: CompProduct[]): Stats {
  const prices = list.map((p) => p.price);
  const disc = list.filter((p) => p.discount > 0), rated = list.filter((p) => p.rating !== null);
  const pics = list.filter((p) => p.photos !== null);
  let min: number | null = null, max: number | null = null;
  for (const v of prices) { if (min === null || v < min) min = v; if (max === null || v > max) max = v; }
  return {
    products: list.length, designs: new Set(list.map((p) => p.design)).size, median: median(prices), avg: mean(prices), min, max,
    discounted: disc.length, discountedShare: share(disc.length, list.length), avgDiscount: mean(disc.map((p) => p.discount)),
    halfOffShare: share(list.filter((p) => p.discount >= 50).length, list.length), withMrp: list.filter((p) => p.mrp !== null).length,
    inStock: list.filter((p) => p.inStock).length, inStockShare: share(list.filter((p) => p.inStock).length, list.length),
    new30: list.filter((p) => p.age !== null && p.age <= 30).length, new90: list.filter((p) => p.age !== null && p.age <= 90).length, dated: list.filter((p) => p.age !== null).length,
    photos: mean(pics.map((p) => p.photos!)), onePhoto: pics.filter((p) => p.photos! <= 1).length,
    sizeDetailsShare: share(list.filter((p) => p.sizeDetails).length, list.length), words: median(list.filter((p) => p.words !== null).map((p) => p.words!)),
    rating: mean(rated.map((p) => p.rating!)), rated: rated.length, reviews: list.reduce((s, p) => s + p.reviews, 0),
  };
}

export interface Group { name: string; products: CompProduct[]; median: number | null; share: number }
export function groupBy(list: CompProduct[], key: (p: CompProduct) => string | string[], order?: string[]): Group[] {
  const m = new Map<string, CompProduct[]>();
  for (const p of list) {
    const k = key(p);
    for (const x of Array.isArray(k) ? k : [k]) {
      if (!x) continue;
      const l = m.get(x);
      if (l) l.push(p); else m.set(x, [p]);
    }
  }
  const out = [...m].map(([name, products]) => ({ name, products, median: median(products.map((p) => p.price)), share: list.length ? (products.length / list.length) * 100 : 0 }));
  if (order) return order.filter((n) => m.has(n)).map((n) => out.find((g) => g.name === n)!);
  // "Not listed" last, whatever its size
  return out.sort((a, b) => Number(a.name === 'Not listed') - Number(b.name === 'Not listed') || b.products.length - a.products.length || a.name.localeCompare(b.name));
}

/** The last n months up to `end` (YYYY-MM-DD), oldest first. */
export function lastMonths(end: string, n: number): { key: string; label: string }[] {
  const [y, m] = end.split('-').map(Number);
  return Array.from({ length: n }, (_, k) => {
    const d = new Date(y, m - 1 - (n - 1 - k), 1);
    return { key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, label: d.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' }) };
  });
}

/** Small picture from the shop's picture server. */
export const thumb = (url: string, width = 400) => (/cdn\.shopify\.com/.test(url) ? `${url}${url.includes('?') ? '&' : '?'}width=${width}` : url);

/** Best sellers as the website itself shows them: units sold (Lunessa) or its Bestsellers page order (Kavora). */
export function bestSellers(list: CompProduct[], src?: CompSource): CompProduct[] {
  if (src?.bestsellerBasis === 'units') return list.filter((p) => (p.sold ?? 0) > 0).sort((a, b) => b.sold! - a.sold! || b.reviews - a.reviews);
  if (src?.bestsellerBasis === 'rank') return list.filter((p) => p.rank !== null).sort((a, b) => a.rank! - b.rank!);
  return [];
}

// ---- "What stands out" on Compare with Ritvaa ----
export interface Insight { title: string; text: string; tone: 'ahead' | 'behind' | 'info' }

const rs = (v: number) => formatCurrency(v);
const pc = (v: number) => `${v.toFixed(v < 10 && v % 1 ? 1 : 0)}%`;
const list3 = (x: string[]) => (x.length < 2 ? x.join('') : `${x.slice(0, -1).join(', ')} and ${x[x.length - 1]}`);

/** Plain statements worked out from the products shown. Nothing is typed in by hand. */
export function insights(own: CompProduct[], others: { brand: string; list: CompProduct[]; src?: CompSource }[], f: CompFilter): Insight[] {
  const out: Insight[] = [];
  const me = stats(own);
  const them = others.map((o) => ({ ...o, s: stats(o.list) })).filter((o) => o.s.products > 0);
  if (!me.products || !them.length) return out;
  const MIN = 15; // a middle price of fewer products says little

  // 1. price level, same kind of metal only
  const seg = f.segment ?? 'Gold look';
  const mineSeg = own.filter((p) => p.segment === seg);
  const segRows = them.map((o) => ({ b: o.brand, l: o.list.filter((p) => p.segment === seg) })).filter((o) => o.l.length >= MIN).map((o) => ({ b: o.b, m: median(o.l.map((p) => p.price))! }));
  if (mineSeg.length >= MIN && segRows.length) {
    const m = median(mineSeg.map((p) => p.price))!;
    const higher = segRows.filter((r) => m > r.m).length;
    out.push({
      title: higher === segRows.length ? 'Ritvaa is the highest priced' : higher === 0 ? 'Ritvaa is the lowest priced' : 'Ritvaa is in the middle on price', tone: 'info',
      text: `${seg} jewellery: typical price ${rs(m)} at Ritvaa, against ${list3(segRows.map((r) => `${rs(r.m)} at ${r.b}`))}.`,
    });
  }
  // 2. where the price gap is widest / where Ritvaa is cheaper (same metal kind, per category)
  if (!f.category && mineSeg.length) {
    const rows: { c: string; b: string; mine: number; m: number; r: number }[] = [];
    for (const g of groupBy(mineSeg, (p) => p.category)) {
      if (g.products.length < MIN || g.name === 'Other Jewellery') continue;
      for (const o of them) {
        const l = o.list.filter((p) => p.segment === seg && p.category === g.name);
        if (l.length >= MIN) { const m = median(l.map((p) => p.price))!; rows.push({ c: g.name, b: o.brand, mine: g.median!, m, r: g.median! / m }); }
      }
    }
    const cheap = rows.filter((r) => r.r < 0.95).sort((a, b) => a.r - b.r), dear = rows.filter((r) => r.r > 1.05).sort((a, b) => b.r - a.r);
    if (cheap.length) out.push({ title: 'Where Ritvaa costs less', tone: 'ahead', text: `${seg} only. ${cheap.slice(0, 3).map((r) => `${r.c}: ${rs(r.mine)} against ${rs(r.m)} at ${r.b}`).join('. ')}.` });
    if (dear.length) out.push({ title: 'Where Ritvaa costs more', tone: 'info', text: `${seg} only. ${dear.filter((r, i, a) => a.findIndex((x) => x.c === r.c) === i).slice(0, 3).map((r) => `${r.c}: ${rs(r.mine)} against ${rs(r.m)} at ${r.b}`).join('. ')}.` });
  }
  // 3. low-price range
  const under = (l: CompProduct[]) => (l.filter((p) => p.price < 3000).length / l.length) * 100;
  if (!f.band) out.push({ title: 'Products under ₹3,000', tone: under(own) < Math.min(...them.map((o) => under(o.list))) ? 'behind' : 'info', text: `${pc(under(own))} of Ritvaa's range, against ${list3(them.map((o) => `${pc(under(o.list))} at ${o.brand}`))}.` });
  // 4. range: categories the others carry far more of
  if (!f.category) {
    const cats = CATEGORIES.filter((c) => c !== 'Other Jewellery').map((c) => {
      const sh = (l: CompProduct[]) => (l.filter((p) => p.category === c).length / l.length) * 100;
      return { c, mine: sh(own), n: own.filter((p) => p.category === c).length, avg: them.reduce((s, o) => s + sh(o.list), 0) / them.length };
    });
    const gap = cats.filter((x) => x.avg - x.mine > 3).sort((a, b) => b.avg - b.mine - (a.avg - a.mine)).slice(0, 3);
    const strong = cats.filter((x) => x.mine - x.avg > 3).sort((a, b) => b.mine - b.avg - (a.mine - a.avg)).slice(0, 3);
    if (gap.length) out.push({ title: 'Smaller part of Ritvaa\'s range', tone: 'behind', text: `${gap.map((x) => `${x.c}: ${pc(x.mine)} of Ritvaa's products (${formatNumber(x.n)}), ${pc(x.avg)} on average at the others`).join('. ')}.` });
    if (strong.length) out.push({ title: 'Bigger part of Ritvaa\'s range', tone: 'ahead', text: `${strong.map((x) => `${x.c}: ${pc(x.mine)} of Ritvaa's products (${formatNumber(x.n)}), ${pc(x.avg)} on average at the others`).join('. ')}.` });
  }
  // 5. discount shown on the website
  out.push({
    title: 'Discount shown on the website', tone: 'info',
    text: `Ritvaa shows an MRP with a lower price on ${formatNumber(me.discounted)} of ${formatNumber(me.products)} products. ${them.map((o) => `${o.brand}: ${pc(o.s.discountedShare ?? 0)} of products${o.s.avgDiscount ? `, ${pc(o.s.avgDiscount)} off on average` : ''}`).join('. ')}.`,
  });
  // 6. new products
  const perDay = groupBy(own.filter((p) => p.age !== null && p.age <= 30), (p) => p.listed)[0];
  const bulk = perDay && me.new30 >= 30 && perDay.products.length > me.new30 * 0.25
    ? ` ${formatNumber(perDay.products.length)} of Ritvaa's carry one date (${new Date(`${perDay.name}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}), which can also be older products listed again.` : '';
  out.push({ title: 'New products in 30 days', tone: 'info', text: `Ritvaa ${formatNumber(me.new30)}, ${list3(them.map((o) => `${o.brand} ${formatNumber(o.s.new30)}`))}, by the date each website gives.${bulk}` });
  // 7. photos
  if (me.photos !== null) {
    const lo = Math.min(...them.map((o) => o.s.photos ?? Infinity));
    out.push({ title: 'Photos per product', tone: me.photos < lo ? 'behind' : 'info', text: `Ritvaa ${me.photos.toFixed(1)}, ${list3(them.filter((o) => o.s.photos !== null).map((o) => `${o.brand} ${o.s.photos!.toFixed(1)}`))}.${me.onePhoto ? ` ${formatNumber(me.onePhoto)} Ritvaa products have only one photo.` : ''}` });
  }
  return out;
}
