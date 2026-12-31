/** Products: SKU = O + collection (2) + category (2) + FG + vendor (2) + number (bangles: size 24/26/28 + design). */
import PHOTOS from './photos.json';
import { rng } from './random';
import { plus } from './clock';

export interface Product {
  sku: string; name: string; category: string; collection: string; brand: string; vendor: string; vendorCode: string; gender: string;
  mrp: number; price: number; cost: number; silver: boolean; image: string; url: string; listed: string; size: string | null;
  /** how often it sells, and how that changes over the months (above 1 = rising) */
  pull: number; trend: number; weight: number; onSite: boolean;
}
const VENDOR: Record<string, string> = {
  '11': 'Aarohi Jewel Craft', '12': 'Golden Thread Creations', '13': 'Navrang Bangles', '14': 'Shubham Kala Art', '15': 'Lotus Leaf Imitation', '16': 'Kesar Mangal House',
  '17': 'Pearl and Petal Studio', '18': 'Moti Design Works', '19': 'Sterling Leaf Silver', '20': 'Bluebell Silver Co', '21': 'In-house Atelier', '22': 'Zari Gold Exports',
};
const COLL: Record<string, string> = { EV: 'Khoobsurat', HT: 'Kangana', FS: 'Utsav', BR: 'Saubhagya', AR: 'Karigari', SL: 'Veedika', SG: 'Veedika Lab Grown' };
interface Cat { name: string; code: string; lo: number; hi: number; pull: number; vendors: string[]; noun: string[]; gram: [number, number] }
const CATS: Cat[] = [
  { name: 'Necklace Set', code: 'NS', lo: 5499, hi: 15999, pull: 1.5, vendors: ['11', '12', '14', '18', '22'], noun: ['Necklace Set', 'Temple Necklace Set', 'Garland Necklace Set'], gram: [38, 82] },
  { name: 'Mangalsutra', code: 'MS', lo: 4899, hi: 11999, pull: 1.7, vendors: ['16', '16', '11', '21'], noun: ['Mangalsutra', 'Vati Mangalsutra', 'Long Mangalsutra'], gram: [14, 46] },
  { name: 'Bangles', code: 'BG', lo: 5299, hi: 8999, pull: 0.65, vendors: ['13', '13', '15', '22'], noun: ['Bangles', 'Carved Bangles', 'Filigree Bangles'], gram: [36, 64] },
  { name: 'Earrings', code: 'ER', lo: 1799, hi: 4799, pull: 1.1, vendors: ['17', '18', '14'], noun: ['Jhumkas', 'Drop Earrings', 'Chandbalis', 'Studs'], gram: [6, 24] },
  { name: 'Ring', code: 'RG', lo: 1499, hi: 3999, pull: 0.9, vendors: ['17', '15', '21'], noun: ['Ring', 'Cocktail Ring', 'Band Ring'], gram: [3, 11] },
  { name: 'Long Set', code: 'LS', lo: 8999, hi: 18999, pull: 1.0, vendors: ['11', '12', '14'], noun: ['Long Set', 'Rani Haar Set'], gram: [52, 98] },
  { name: 'Chain', code: 'CN', lo: 3999, hi: 8499, pull: 1.8, vendors: ['12', '21', '22'], noun: ['Chain', 'Rope Chain', 'Link Chain'], gram: [12, 34] },
  { name: 'Bracelet', code: 'BL', lo: 3299, hi: 7499, pull: 1.1, vendors: ['15', '21', '18'], noun: ['Bracelet', 'Charm Bracelet', "Men's Bracelet"], gram: [9, 28] },
  { name: 'Kada', code: 'KD', lo: 4999, hi: 8999, pull: 0.8, vendors: ['13', '22'], noun: ['Kada', 'Broad Kada'], gram: [28, 58] },
  { name: 'Mala', code: 'ML', lo: 5999, hi: 11999, pull: 0.7, vendors: ['12', '14'], noun: ['Mala', 'Bead Mala'], gram: [24, 52] },
  { name: 'Pendant Set', code: 'PS', lo: 2999, hi: 6999, pull: 0.8, vendors: ['17', '18'], noun: ['Pendant Set'], gram: [10, 26] },
  { name: 'Hand Mangalsutra', code: 'HM', lo: 2799, hi: 5999, pull: 1.0, vendors: ['16', '21'], noun: ['Mangalsutra Bracelet', 'Hand Mangalsutra'], gram: [6, 16] },
  { name: 'Choker Set', code: 'CS', lo: 7999, hi: 14999, pull: 0.9, vendors: ['11', '22'], noun: ['Choker Set', 'Bridal Choker Set'], gram: [44, 88] },
  { name: 'Chain with Pendant', code: 'CL', lo: 3499, hi: 6999, pull: 0.7, vendors: ['12', '17'], noun: ['Pendant Chain'], gram: [9, 22] },
  { name: 'Maang Tikka', code: 'TK', lo: 1799, hi: 3299, pull: 1.3, vendors: ['14', '18'], noun: ['Maang Tikka'], gram: [6, 14] },
  { name: 'U Haar', code: 'UH', lo: 11999, hi: 19999, pull: 0.5, vendors: ['11'], noun: ['U Haar Set'], gram: [70, 120] },
  { name: 'Anklet', code: 'AK', lo: 1999, hi: 3999, pull: 0.6, vendors: ['15'], noun: ['Anklet'], gram: [14, 32] },
];
const WORDS = ['Marigold', 'Moonlit', 'Peacock Dance', 'Lotus Pond', 'Jasmine', 'Temple Bell', 'Monsoon Cloud', 'Twilight', 'Saffron Dawn', 'Ivory Court', 'Royal Garden', 'Blue Lagoon', 'Desert Rose', 'River Pearl', 'Morning Raga',
  'Golden Hour', 'Velvet Night', 'Mango Leaf', 'Sunbeam', 'Starfall', 'Coral Bay', 'Palace Gate', 'Willow', 'Firefly', 'Honeycomb', 'Silk Route', 'Autumn Vine', 'Snow Lily', 'Hidden Lake', 'Emerald Path', 'Ruby Trail', 'Festival Lamp',
  'Dancing Deer', 'Swan Lake', 'Little Bloom', 'Queen\u2019s Court', 'Mirror Hall', 'Old Fort', 'Paper Kite', 'Wild Fern', 'Ocean Mist', 'Rain Drop', 'Copper Sky', 'Tulip Row', 'Spice Market', 'Banyan', 'Lantern', 'Orchid', 'Feather', 'Harvest Moon',
  'Garden Swing', 'Silver Birch', 'Sea Shell', 'Cherry Bough', 'Evening Star', 'Crown Jewel', 'Maple', 'Opal Wave', 'Sundial', 'Daisy Chain', 'Meadow', 'Halo', 'Ribbon', 'Cascade', 'Aurora', 'Trellis'];

const r = rng(20260501);
export const products: Product[] = [];
for (const c of CATS) {
  const words = [...WORDS].sort(() => r.next() - 0.5);
  (PHOTOS as string[][]).filter((x) => x[1] === c.code).forEach(([photo, , coll], i) => {
    const silver = coll === 'SL' || coll === 'SG', vendorCode = silver ? r.pick(['19', '20']) : r.pick(c.vendors);
    const price = Math.round((c.lo + (c.hi - c.lo) * Math.pow(r.next(), 1.9)) / 100) * 100 - 1;
    const pull = c.pull * (0.05 + 0.95 * Math.pow(r.next(), 2.6)) * (silver ? 0.55 : 1);
    const trend = r.weighted([0.55, 0.85, 1, 1.15, 1.45], (x) => (x === 1 ? 4 : 1.6));
    const weight = Math.round((c.gram[0] + r.next() * (c.gram[1] - c.gram[0])) * 100) / 100;
    const listed = plus('2026-01-20', Math.floor(Math.pow(r.next(), 0.8) * 325));
    const onSite = !r.chance(0.035), gender = c.name === 'Bracelet' && !silver && r.chance(0.4) ? 'Men' : 'Women';
    const noun = gender === 'Men' ? "Men's Bracelet" : r.pick(c.noun.filter((x) => !x.startsWith('Men')));
    const base = { name: `${words[i % words.length]}${i >= words.length ? ' II' : ''} ${noun}`, category: c.name, collection: COLL[coll], brand: silver ? 'Veedika' : 'Ritvaa', vendor: VENDOR[vendorCode], vendorCode, gender, image: new URL(`products/${photo}`, document.baseURI).href,
      mrp: Math.round((price * (1.18 + r.next() * 0.22)) / 100) * 100 - 1, price, cost: Math.round(price * (0.3 + r.next() * 0.16)), silver, listed, trend, weight, onSite };
    const make = (tail: string, size: string | null, k: number) => {
      const sku = `O${coll}${c.code}FG${vendorCode}${tail}`;
      products.push({ ...base, sku, size, pull: pull * k, url: onSite ? `./?product=${sku}` : '' });
    };
    const no = String(i + 1).padStart(3, '0');
    if (c.name === 'Bangles') { make(`24${no}`, '2.4', 0.8); make(`26${no}`, '2.6', 1); make(`28${no}`, '2.8', 0.55); } else make(`0${String(i + 1).padStart(4, '0')}`, null, 1);
  });
}
export const bySku = new Map(products.map((p) => [p.sku, p]));
