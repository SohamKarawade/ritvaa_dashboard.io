/** Competitor page: three other brands next to our own list. */
import { picture } from './art';
import { products } from './catalog';
import { TODAY, plus } from './clock';
import { rng } from './random';

const CAT: Record<string, string> = { 'Necklace Set': 'Necklace & Jewellery Sets', 'Long Set': 'Necklace & Jewellery Sets', 'Choker Set': 'Necklace & Jewellery Sets', 'U Haar': 'Necklace & Jewellery Sets', 'Pendant Set': 'Pendants', 'Chain with Pendant': 'Pendants', Mangalsutra: 'Mangalsutras', 'Hand Mangalsutra': 'Mangalsutras', Bangles: 'Bangles & Kadas', Kada: 'Bangles & Kadas', Earrings: 'Earrings', Ring: 'Rings', Chain: 'Chains', Mala: 'Necklaces', Bracelet: 'Bracelets', Anklet: 'Anklets', 'Maang Tikka': 'Other Jewellery' };
const DRAW: Record<string, string> = { Earrings: 'Earrings', Rings: 'Ring', Necklaces: 'Mala', 'Necklace & Jewellery Sets': 'Necklace Set', Mangalsutras: 'Mangalsutra', Bracelets: 'Bracelet', 'Bangles & Kadas': 'Kada', Chains: 'Chain', Pendants: 'Chain with Pendant', Anklets: 'Anklet', 'Nose Pins': 'Ring' };
const READ = plus(TODAY, -4);
interface Rival { name: string; n: number; site: string; basis: string | null; reviews: boolean; offers: string[]; metals: [string, string, number, number, number][]; cats: Record<string, number>; off: number }
const RIVALS: Rival[] = [
  { name: 'Lunessa', n: 620, site: 'https://lunessa.example', basis: 'units', reviews: true, offers: ['Flat 20% Off (code GLOW20)', 'Buy 1 Get 1 (code DUO)'], metals: [['Stainless steel', 'Gold look', 799, 3499, 62], ['925 silver', 'Silver', 1499, 5499, 26], ['14K gold', 'Real gold', 12999, 58000, 12]], cats: { Earrings: 30, Rings: 22, Necklaces: 18, Bracelets: 14, Mangalsutras: 5, Pendants: 6, Anklets: 3, 'Nose Pins': 2 }, off: 0.7 },
  { name: 'Kavora', n: 440, site: 'https://kavora.example', basis: 'rank', reviews: true, offers: ['Any 3 for ₹2,499 (code TRIO)', 'Flat 10% Off (code FIRST10)'], metals: [['Copper alloy', 'Gold look', 499, 6999, 88], ['Alloy', 'Gold look', 399, 2999, 12]], cats: { 'Necklace & Jewellery Sets': 26, Earrings: 24, 'Bangles & Kadas': 18, Chains: 12, Rings: 8, Mangalsutras: 7, Bracelets: 5 }, off: 0.45 },
  { name: 'Brisca', n: 520, site: 'https://brisca.example', basis: null, reviews: false, offers: [], metals: [['925 silver', 'Silver', 1199, 6999, 78], ['9K gold', 'Real gold', 8999, 34000, 14], ['18K gold', 'Real gold', 21000, 92000, 8]], cats: { Rings: 28, Earrings: 26, Pendants: 16, Bracelets: 13, Necklaces: 8, Anklets: 6, Mangalsutras: 3 }, off: 0.6 },
];
const LOOK = ['Halo', 'Petal', 'Infinity', 'Twist', 'Solitaire', 'Butterfly', 'Peacock', 'Heart', 'Leaf', 'Temple', 'Star', 'Wave', 'Crown', 'Lotus', 'Dewdrop', 'Braided', 'Layered', 'Classic', 'Celeste', 'Vine'];
const MOTIF: Record<string, string> = { Petal: 'Floral', Butterfly: 'Animal', Peacock: 'Peacock', Heart: 'Heart', Leaf: 'Leaf', Temple: 'Spiritual', Star: 'Star', Crown: 'Crown', Lotus: 'Floral', Infinity: 'Infinity', Vine: 'Leaf', Classic: 'Classic', Dewdrop: 'Drop' };
const NOUN: Record<string, string> = { Earrings: 'Earrings', Rings: 'Ring', Necklaces: 'Necklace', 'Necklace & Jewellery Sets': 'Necklace Set', Mangalsutras: 'Mangalsutra', Bracelets: 'Bracelet', 'Bangles & Kadas': 'Bangle', Chains: 'Chain', Pendants: 'Pendant', Anklets: 'Anklet', 'Nose Pins': 'Nose Pin' };

type Rec = Record<string, string | number | boolean | null>;
export function rivalsAnswer() {
  const r = rng(2024), rows: Rec[] = [];
  for (const b of RIVALS) {
    const names = Object.keys(b.cats);
    for (let i = 0; i < b.n; i++) {
      const category = r.weighted(names, (c) => b.cats[c]), [metal, segment, lo, hi] = r.weighted(b.metals, (m) => m[4]), look = r.pick(LOOK), price = Math.round((lo + (hi - lo) * Math.pow(r.next(), 2)) / 50) * 50 - 1;
      const cut = r.chance(b.off) ? r.pick([10, 15, 20, 25, 30, 35, 40, 50, 55]) : 0, silver = metal === '925 silver', isNew = r.chance(0.12), best = r.next();
      rows.push({ brand: b.name, sub_brand: null, name: `${look} ${r.pick(['Glow', 'Shine', 'Charm', 'Grace', 'Muse', 'Spark', 'Bloom'])} ${NOUN[category]}`, design_key: i, sku: `${b.name.slice(0, 2).toUpperCase()}${1000 + i}`, category, site_category: category, segment, metal, stone: r.weighted(['Cubic zirconia', 'No stone', 'Pearl', 'Coloured stone / beads', 'Lab-grown diamond'], (x) => ({ 'Cubic zirconia': 40, 'No stone': 32, Pearl: 10, 'Coloured stone / beads': 12, 'Lab-grown diamond': segment === 'Real gold' ? 40 : 0 })[x] ?? 0),
        colour: silver ? r.pick(['Silver', 'Rose gold', 'Gold']) : 'Gold', audience: r.weighted(['Women / not stated', 'Men', 'Unisex', 'Kids'], (x) => ({ 'Women / not stated': 84, Men: 8, Unisex: 5, Kids: 3 })[x] ?? 1), motif: MOTIF[look] ?? null, occasion: r.pick(['Everyday', 'Office', 'Party', 'Wedding', 'Everyday, Office', 'Party, Wedding']),
        price, price_max: price, mrp: cut ? Math.round(price / (1 - cut / 100) / 10) * 10 - 1 : null, discount_pct: cut, offers: b.offers.length && r.chance(0.6) ? r.pick(b.offers) : null, in_stock: r.chance(0.9), variants: r.pick([1, 1, 1, 2, 3, 5]), photos: r.int(3, 8), description_words: r.int(40, 160), has_size_details: r.chance(0.7), weight_g: Math.round((1 + r.next() * 18) * 100) / 100,
        rating: b.reviews && r.chance(0.6) ? Math.round((4 + r.next()) * 10) / 10 : null, reviews: b.reviews ? Math.floor(Math.pow(best, 6) * 380) : 0, units_sold: b.basis === 'units' ? Math.floor(Math.pow(best, 7) * 900) : null, bestseller_rank: null, listed_on: plus(READ, isNew ? -r.int(0, 29) : -r.int(30, 540)), image_url: picture(DRAW[category] ?? 'Ring', `${b.name}${i}`, silver), product_url: null });
    }
    if (b.basis === 'rank') rows.filter((x) => x.brand === b.name).sort((x, y) => Number(y.reviews) - Number(x.reviews)).slice(0, 120).forEach((x, i) => { x.bestseller_rank = i + 1; });
  }
  const seen = new Set<string>();
  for (const p of products) {
    if (!p.onSite || seen.has(p.image)) continue;
    seen.add(p.image);
    const word = p.name.split(' ')[0], cut = Math.round((1 - p.price / p.mrp) * 1000) / 10, on = r.chance(0.35);
    rows.push({ brand: 'Ritvaa', sub_brand: p.silver ? 'Veedika' : 'Ritvaa', name: p.name, design_key: 50000 + seen.size, sku: p.sku, category: CAT[p.category], site_category: p.category, segment: p.silver ? 'Silver' : 'Gold look', metal: p.silver ? '925 silver' : 'Copper alloy', stone: r.pick(['No stone', 'No stone', 'Cubic zirconia', 'Pearl', 'Coloured stone / beads']), colour: p.silver ? 'Silver' : 'Gold', audience: p.gender === 'Men' ? 'Men' : 'Women / not stated', motif: ({ Peacock: 'Peacock', Marigold: 'Floral', Lotus: 'Floral', Jasmine: 'Floral', Temple: 'Spiritual', Crown: 'Crown', Mango: 'Leaf', Willow: 'Leaf', Maple: 'Leaf', Feather: 'Animal' } as Record<string, string>)[word] ?? null, occasion: p.collection === 'Khoobsurat' ? 'Everyday, Office' : p.collection === 'Saubhagya' ? 'Wedding' : 'Party, Wedding',
      price: p.price, price_max: p.price, mrp: on ? p.mrp : null, discount_pct: on ? cut : 0, offers: null, in_stock: r.chance(0.94), variants: p.size ? 3 : 1, photos: r.int(2, 6), description_words: r.int(50, 120), has_size_details: r.chance(0.85), weight_g: p.weight, rating: null, reviews: 0, units_sold: null, bestseller_rank: null, listed_on: p.listed > READ ? READ : p.listed, image_url: p.image, product_url: p.url });
  }
  const coded = ['brand', 'sub_brand', 'category', 'site_category', 'segment', 'metal', 'stone', 'colour', 'audience', 'motif', 'occasion', 'offers'], codes: Record<string, unknown[]> = {}, columns: Record<string, unknown[]> = {};
  for (const k of Object.keys(rows[0])) {
    if (!coded.includes(k)) { columns[k] = rows.map((x) => x[k]); continue; }
    codes[k] = [...new Set(rows.map((x) => x[k]).filter((v) => v !== null))]; columns[k] = rows.map((x) => (x[k] === null ? -1 : codes[k].indexOf(x[k])));
  }
  const source = (brand: string, website: string, basis: string | null, reviews: boolean, offers: boolean) => { const l = rows.filter((x) => x.brand === brand); return { brand, website, read_on: READ, products: l.length, jewellery: l.length, variants: l.reduce((t, x) => t + Number(x.variants), 0), status: 'Completed', pages_read: true, has_reviews: reviews, has_offers: offers, bestseller_basis: basis, source_file: 'Competitor_Products.xlsx', loaded_at: `${READ} 09:00` }; };
  return { count: rows.length, sources: [...RIVALS.map((b) => source(b.name, b.site, b.basis, b.reviews, !!b.offers.length)), source('Ritvaa', 'https://ritvaa.in', null, false, false)], codes, columns };
}
