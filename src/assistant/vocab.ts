/**
 * Words the assistant recognises as filter values, built from the loaded data
 * (so it knows your real cities, categories, couriers, vendors …).
 */
import { getAllOrders, getProductLines } from '@/lib/analytics';
import { canonState, MAP_STATES, normKey, titleCase } from '@/lib/geo';
import type { FilterKey } from './types';

export interface Vocab {
  /** normalised phrase -> matches */
  index: Map<string, { key: FilterKey; value: string }[]>;
  /** Display values per filter key (most used first). */
  values: Record<FilterKey, string[]>;
  /** Longest phrase in words (for scanning). */
  maxWords: number;
}

let cache: { v: Vocab; o: unknown; l: unknown } | null = null;

const STATUS_WORDS: [string, string][] = [
  ['delivered', 'delivered'], ['rto', 'rto'], ['returned to origin', 'rto'], ['return to origin', 'rto'],
  ['cancelled', 'cancelled'], ['canceled', 'cancelled'], ['cancellation', 'cancelled'], ['cancellations', 'cancelled'],
  ['in transit', 'in_transit'], ['intransit', 'in_transit'], ['on the way', 'in_transit'], ['shipped', 'in_transit'],
  ['pending', 'pending'], ['confirmed', 'confirmed'], ['placed', 'placed'], ['returned', 'returned'], ['returns', 'returned'],
];
const PAYMENT_WORDS: [string, string][] = [
  ['cod', 'COD'], ['cash on delivery', 'COD'], ['prepaid', 'Prepaid'], ['pre paid', 'Prepaid'], ['online payment', 'Prepaid'], ['paid online', 'Prepaid'],
];
const GENDER_WORDS: [string, string][] = [
  ['men', 'Men'], ['mens', 'Men'], ['male', 'Men'], ['gents', 'Men'], ['women', 'Women'], ['womens', 'Women'], ['female', 'Women'], ['ladies', 'Women'],
  ['unisex', 'Unisex'], ['kids', 'Kids'],
];

function topValues(xs: string[]): string[] {
  const m = new Map<string, number>();
  for (const x of xs) if (x && x !== 'Unknown' && x !== 'Unmapped') m.set(x, (m.get(x) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
}

export function getVocab(): Vocab {
  const orders = getAllOrders();
  const lines = getProductLines();
  if (cache && cache.o === orders && cache.l === lines) return cache.v;

  const index = new Map<string, { key: FilterKey; value: string }[]>();
  let maxWords = 1;
  const add = (phrase: string, key: FilterKey, value: string) => {
    const words = phrase.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
    if (!words.length) return;
    const k = words.join(' ');
    if (k.length < 2) return;
    maxWords = Math.max(maxWords, words.length);
    const list = index.get(k) ?? [];
    if (!list.some((x) => x.key === key && x.value === value)) list.push({ key, value });
    index.set(k, list);
    // "bluedart" for "Blue Dart", "navimumbai" for "Navi Mumbai"
    if (words.length > 1 && words.length <= 3) {
      const squashed = words.join('');
      if (squashed.length >= 6) {
        const l3 = index.get(squashed) ?? [];
        if (!l3.some((x) => x.key === key && x.value === value)) { l3.push({ key, value }); index.set(squashed, l3); }
      }
    }
    // plural / singular
    if (k.length > 3) {
      const alt = k.endsWith('s') ? k.slice(0, -1) : `${k}s`;
      const l2 = index.get(alt) ?? [];
      if (!l2.some((x) => x.key === key && x.value === value)) { l2.push({ key, value }); index.set(alt, l2); }
    }
  };

  // cities: one display name per spelling group
  const cityGroups = new Map<string, Map<string, number>>();
  for (const o of orders) {
    const k = normKey(o.city);
    if (!k || k === 'unknown') continue;
    const g = cityGroups.get(k) ?? new Map<string, number>();
    g.set(o.city.trim(), (g.get(o.city.trim()) ?? 0) + 1);
    cityGroups.set(k, g);
  }
  const cities: string[] = [];
  for (const g of cityGroups.values()) {
    const best = [...g.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const name = titleCase(best);
    cities.push(name);
    add(name, 'city', name);
  }
  const ALIAS: [string, string][] = [['bangalore', 'bengaluru'], ['bombay', 'mumbai'], ['gurgaon', 'gurugram'], ['calcutta', 'kolkata'], ['madras', 'chennai'], ['poona', 'pune'], ['mysore', 'mysuru']];
  for (const [a, b] of ALIAS) {
    const hit = cities.find((c) => normKey(c) === a) ?? cities.find((c) => normKey(c) === b);
    if (hit) { add(a, 'city', hit); add(b, 'city', hit); }
  }

  const states = topValues(orders.map((o) => canonState(o.state) ?? ''));
  for (const s of MAP_STATES) add(s, 'state', s);
  for (const [w, s] of [['tamilnadu', 'Tamil Nadu'], ['orissa', 'Odisha'], ['pondicherry', 'Puducherry'], ['j and k', 'Jammu and Kashmir'], ['jammu kashmir', 'Jammu and Kashmir']] as const) add(w, 'state', s);

  const categories = topValues([...orders.map((o) => o.category), ...lines.map((l) => l.category)]);
  const collections = topValues([...orders.map((o) => o.collection), ...lines.map((l) => l.collection)]);
  const brands = topValues(lines.length ? lines.map((l) => l.brand) : orders.map((o) => o.brand));
  const channels = topValues(orders.map((o) => o.channel));
  const partners = topValues(orders.map((o) => o.deliveryPartner)).filter((p) => !/^test/i.test(p));
  const vendors = topValues(lines.map((l) => l.vendor)).filter((v) => v !== 'Not specified');
  const genders = topValues(lines.map((l) => l.gender)).filter((g) => g !== 'Not specified');

  for (const v of categories) add(v, 'category', v);
  for (const v of collections) add(v, 'collection', v);
  for (const v of brands) add(v, 'brand', v);
  for (const v of channels) {
    add(v, 'channel', v);
    const plain = v.replace(/[_-]+/g, ' ').replace(/\bho\b/i, '').trim();
    if (plain && plain.toLowerCase() !== v.toLowerCase()) add(plain, 'channel', v);
    if (/ritvaa/i.test(v)) { add('website', 'channel', v); add('our website', 'channel', v); add('shopify', 'channel', v); }
  }
  for (const v of partners) add(v, 'deliveryPartner', v);
  for (const v of vendors) add(v, 'vendor', v);
  for (const [w, v] of GENDER_WORDS) if (!genders.length || genders.includes(v)) add(w, 'gender', v);
  for (const [w, v] of STATUS_WORDS) add(w, 'status', v);
  for (const [w, v] of PAYMENT_WORDS) add(w, 'paymentMode', v);

  const v: Vocab = {
    index,
    maxWords,
    values: {
      city: topValues(orders.map((o) => titleCase(o.city))).filter((c) => normKey(c) !== 'unknown'),
      state: states,
      category: categories, collection: collections, brand: brands, channel: channels,
      deliveryPartner: partners, vendor: vendors, gender: genders.length ? genders : ['Women', 'Men'],
      status: ['delivered', 'in_transit', 'pending', 'confirmed', 'rto', 'cancelled', 'returned'],
      paymentMode: ['COD', 'Prepaid'],
    },
  };
  cache = { v, o: orders, l: lines };
  return v;
}

export const KEY_LABEL: Record<FilterKey, string> = {
  city: 'city', state: 'state', category: 'category', collection: 'collection', brand: 'brand', channel: 'channel',
  deliveryPartner: 'courier', vendor: 'vendor', gender: 'gender', status: 'status', paymentMode: 'payment mode',
};

export const STATUS_LABEL: Record<string, string> = {
  delivered: 'Delivered', in_transit: 'In transit', pending: 'Pending', confirmed: 'Confirmed', placed: 'Placed',
  rto: 'RTO', cancelled: 'Cancelled', returned: 'Returned',
};

export function displayValue(key: FilterKey, value: string): string {
  return key === 'status' ? STATUS_LABEL[value] ?? value : value;
}
