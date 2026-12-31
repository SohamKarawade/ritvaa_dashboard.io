/**
 * India map helpers: state / city name matching and the map data.
 *
 * Map shapes come from src/data/geo (states + districts of India, official
 * boundary, already projected to SVG coordinates). Cities are placed using a
 * list of ~7,000 Indian towns (GeoNames) and, when a city name is unknown,
 * the order pincodes. The big files load only when the map is shown.
 */

export interface MapState { n: string; d: string; lx: number; ly: number; lw: number; lh: number; bb: [number, number, number, number] }
export interface StatesData { w: number; h: number; k: number; tx: number; ty: number; states: MapState[] }
export interface MapDistrict { n: string; d: string; lx: number; ly: number }
export interface DetailData {
  districts: Record<string, MapDistrict[]>;
  places: Record<string, Record<string, [number, number]>>;
  pins: { states: string[]; pins: Record<string, [number, number, number]> };
}

/** lower-case letters only, accents removed: "Thāne " -> "pune" */
export function normKey(s: string | null | undefined): string {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z]/g, '');
}

export const MAP_STATES = [
  'Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh', 'Chhattisgarh',
  'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir',
  'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya',
  'Mizoram', 'Nagaland', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura',
  'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
];

const STATE_ALIAS: Record<string, string> = {};
for (const s of MAP_STATES) STATE_ALIAS[normKey(s)] = s;
const extra: [string, string[]][] = [
  ['Andaman and Nicobar Islands', ['andamannicobar', 'andamanandnicobar', 'andaman', 'an']],
  ['Andhra Pradesh', ['ap', 'andhra']],
  ['Arunachal Pradesh', ['ar', 'arunachal']],
  ['Assam', ['as']],
  ['Bihar', ['br']],
  ['Chandigarh', ['ch']],
  ['Chhattisgarh', ['cg', 'ct', 'chattisgarh', 'chhatisgarh', 'chattishgarh']],
  ['Dadra and Nagar Haveli and Daman and Diu', ['dadranagarhaveli', 'dadraandnagarhaveli', 'damananddiu', 'damandiu', 'daman', 'diu', 'dn', 'dd', 'dnhdd', 'dadranagarhavelianddamananddiu']],
  ['Delhi', ['dl', 'newdelhi', 'nctofdelhi', 'delhinct', 'nct', 'nationalcapitalterritoryofdelhi']],
  ['Goa', ['ga']],
  ['Gujarat', ['gj', 'gujrat']],
  ['Haryana', ['hr']],
  ['Himachal Pradesh', ['hp', 'himachal']],
  ['Jammu and Kashmir', ['jk', 'jandk', 'jammukashmir', 'jammu', 'kashmir']],
  ['Jharkhand', ['jh', 'jharkand']],
  ['Karnataka', ['ka', 'karnatak']],
  ['Kerala', ['kl']],
  ['Ladakh', ['la', 'ladak']],
  ['Lakshadweep', ['ld']],
  ['Madhya Pradesh', ['mp']],
  ['Maharashtra', ['mh', 'maharastra', 'maharashtr']],
  ['Manipur', ['mn']],
  ['Meghalaya', ['ml']],
  ['Mizoram', ['mz']],
  ['Nagaland', ['nl']],
  ['Odisha', ['or', 'od', 'orissa', 'odissa']],
  ['Puducherry', ['py', 'pondicherry', 'pondichery', 'puduchery']],
  ['Punjab', ['pb']],
  ['Rajasthan', ['rj']],
  ['Sikkim', ['sk']],
  ['Tamil Nadu', ['tn', 'tamilnadu', 'tamilnad']],
  ['Telangana', ['ts', 'tg', 'telengana', 'telagana']],
  ['Tripura', ['tr']],
  ['Uttar Pradesh', ['up']],
  ['Uttarakhand', ['uk', 'ut', 'uttaranchal', 'uttrakhand']],
  ['West Bengal', ['wb', 'bengal', 'westbangal']],
];
for (const [s, keys] of extra) for (const k of keys) STATE_ALIAS[k] = s;

/** Map name of a state as typed in the data ("MAHARASHTRA", "Jammu & Kashmir", "Orissa", "MH"…), or null. */
export function canonState(raw: string | null | undefined): string | null {
  const k = normKey(raw);
  return k ? STATE_ALIAS[k] ?? null : null;
}

/** Same state, however it is spelt. */
export function sameState(a: string | null | undefined, b: string | null | undefined): boolean {
  const ca = canonState(a), cb = canonState(b);
  return ca && cb ? ca === cb : normKey(a) === normKey(b);
}

/** Same city, ignoring case, spaces and dots ("MUMBAI" = "Mumbai"). */
export function sameCity(a: string | null | undefined, b: string | null | undefined): boolean {
  return normKey(a) === normKey(b);
}

/** "NAVI MUMBAI" -> "Navi Mumbai" */
export function titleCase(s: string): string {
  const t = s.trim().replace(/\s+/g, ' ');
  if (!t) return t;
  const lower = t === t.toUpperCase() || t === t.toLowerCase();
  return lower ? t.toLowerCase().replace(/(^|[\s\-(/.])([a-z])/g, (_m, p, c) => p + c.toUpperCase()) : t;
}

// Old / other names for the same city (each group = one city).
const CITY_GROUPS: string[][] = [
  ['bengaluru', 'bangalore', 'bangaluru', 'bengalore', 'bangalur', 'bengaluruurban', 'bangaloreurban'],
  ['gurugram', 'gurgaon'], ['mumbai', 'bombay', 'mumbaicity', 'greatermumbai'], ['kolkata', 'calcutta'],
  ['chennai', 'madras'], ['kochi', 'cochin', 'ernakulam'], ['visakhapatnam', 'vizag', 'vishakhapatnam', 'vishakapatnam'],
  ['thiruvananthapuram', 'trivandrum'], ['mysuru', 'mysore'], ['mangaluru', 'mangalore'], ['belagavi', 'belgaum'],
  ['kalaburagi', 'gulbarga'], ['hubballi', 'hubli', 'hublidharwad'], ['vadodara', 'baroda'], ['pune', 'poona'],
  ['puducherry', 'pondicherry'], ['prayagraj', 'allahabad'], ['varanasi', 'banaras', 'benaras', 'benares'],
  ['kozhikode', 'calicut'], ['tiruchirappalli', 'trichy', 'tiruchirapalli'], ['thrissur', 'trichur'],
  ['delhi', 'newdelhi'], ['shimla', 'simla'], ['panaji', 'panjim'], ['kanpur', 'cawnpore'], ['vijayawada', 'bezawada'],
  ['ahmedabad', 'amdavad', 'ahmadabad'], ['bhubaneswar', 'bhubaneshwar'], ['thane', 'thana'], ['aurangabad', 'chhatrapatisambhajinagar', 'sambhajinagar'],
  ['osmanabad', 'dharashiv'], ['ahmednagar', 'ahilyanagar', 'ahmadnagar'], ['gurgaon', 'gurugram'], ['nashik', 'nasik'],
  ['vasaivirar', 'vasai', 'virar'], ['mirabhayandar', 'miraroad', 'bhayandar'], ['kalyandombivli', 'kalyan', 'dombivli'],
  ['navimumbai', 'newbombay'], ['tuticorin', 'thoothukudi'], ['ooty', 'udhagamandalam'], ['kurnool', 'karnool'],
];
const CITY_ALT: Record<string, string[]> = {};
for (const g of CITY_GROUPS) for (const k of g) CITY_ALT[k] = [...(CITY_ALT[k] ?? []), ...g.filter((x) => x !== k)];
const SUFFIXES = ['district', 'dist', 'city', 'urban', 'rural', 'suburban', 'cantonment', 'west', 'east', 'north', 'south', 'nagar'];
const CITY_CANON: Record<string, string> = {};
for (const g of CITY_GROUPS) for (const k of g) CITY_CANON[k] ??= g[0];
/** One key per city however it is spelt ("BOMBAY", "Mumbai" -> "mumbai"). */
export function cityKey(name: string | null | undefined): string {
  const k = normKey(name);
  return CITY_CANON[k] ?? k;
}
/** Keys to look a city up by: itself, its other names, and without "district" / "city"… */
export function cityLookupKeys(key: string): string[] {
  const out = [key, ...(CITY_ALT[key] ?? [])];
  for (const suf of SUFFIXES) if (key.endsWith(suf) && key.length > suf.length + 2) out.push(key.slice(0, -suf.length));
  return out;
}

// ---- data (loaded on demand) ----
let statesP: Promise<StatesData> | null = null;
let detailP: Promise<DetailData> | null = null;
let detailNow: DetailData | null = null;

export function loadStates(): Promise<StatesData> {
  statesP ??= import('@/data/geo/india-states.json').then((m) => (m.default ?? m) as unknown as StatesData);
  return statesP;
}

export function loadDetail(): Promise<DetailData> {
  detailP ??= Promise.all([
    import('@/data/geo/india-districts.json'),
    import('@/data/geo/india-places.json'),
    import('@/data/geo/india-pincodes.json'),
  ]).then(([d, p, z]) => ({
    districts: (d.default ?? d) as unknown as DetailData['districts'],
    places: (p.default ?? p) as unknown as DetailData['places'],
    pins: (z.default ?? z) as unknown as DetailData['pins'],
  })).then((d) => (detailNow = d));
  return detailP;
}

let townIndex: Map<string, string[]> | null = null;
/**
 * The state of a place when the data has no (valid) state: from the pincode,
 * else from the town name when only one state has a town of that name.
 * Needs loadDetail() to have finished; returns null otherwise.
 */
export function resolveState(state: string, city: string, pincode = ''): string | null {
  const s = canonState(state);
  if (s) return s;
  const d = detailNow;
  if (!d) return null;
  const pin = d.pins.pins[String(pincode).replace(/\D/g, '').slice(0, 6)];
  if (pin) return d.pins.states[pin[2]] ?? null;
  if (!townIndex) {
    townIndex = new Map();
    for (const [st, towns] of Object.entries(d.places)) for (const k of Object.keys(towns)) townIndex.set(k, [...(townIndex.get(k) ?? []), st]);
  }
  const key = normKey(city);
  for (const k of [key, ...(CITY_ALT[key] ?? [])]) {
    const sts = townIndex.get(k);
    if (sts && sts.length === 1) return sts[0];
  }
  return null;
}

/**
 * Where to draw a city inside its state (SVG map coordinates), or null.
 * Tries the town list (with old names), then the order pincodes, then a
 * close spelling.
 */
export function locateCity(detail: DetailData, state: string, city: string, pincodes: string[] = []): [number, number] | null {
  const places = detail.places[state];
  const key = normKey(city);
  if (places && key) {
    const tries = [key, ...(CITY_ALT[key] ?? [])];
    for (const suf of SUFFIXES) if (key.endsWith(suf) && key.length > suf.length + 2) tries.push(key.slice(0, -suf.length));
    for (const k of tries) if (places[k]) return places[k];
  }
  // Pincodes of the orders from this city (only ones inside this state)
  const si = detail.pins.states.indexOf(state);
  let sx = 0, sy = 0, n = 0;
  for (const pin of pincodes) {
    const p = detail.pins.pins[String(pin).replace(/\D/g, '').slice(0, 6)];
    if (p && p[2] === si) { sx += p[0]; sy += p[1]; n++; }
  }
  if (n) return [Math.round((sx / n) * 10) / 10, Math.round((sy / n) * 10) / 10];
  // Close spelling: one name starts with the other (min 5 letters)
  if (places && key.length >= 5) {
    for (const [k, v] of Object.entries(places)) {
      if (k.length >= 5 && (k.startsWith(key) || key.startsWith(k))) return v;
    }
  }
  return null;
}
