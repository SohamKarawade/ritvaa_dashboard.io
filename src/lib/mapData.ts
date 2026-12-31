/**
 * Data behind the Map page: India boundaries (states + districts), every
 * Indian PIN code with its location, and the orders / store bills grouped
 * by state -> city -> PIN code.
 *
 * Boundaries:  Datameet (official Survey of India outline), simplified.
 * PIN codes:   India Post directory with latitude / longitude
 *              (a PIN whose location falls outside its own state is put at its
 *              district centre and marked "approximate").
 */
import { feature, merge } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import type { Feature, FeatureCollection, MultiPolygon, Polygon, Position } from 'geojson';
import type { Filters, Order } from '@/lib/types';
import { getFilteredOrders } from '@/lib/analytics';
import { canonState, cityKey, cityLookupKeys, normKey, titleCase } from '@/lib/geo';
import { defaultStoreFilters, filterBills, type StoreBill, type StoreFilters } from '@/lib/storeData';

export type LngLat = [number, number];
type Bbox = [number, number, number, number]; // west, south, east, north

// ---------------------------------------------------------------------------
// Geography (loaded on demand)
// ---------------------------------------------------------------------------

/** [lng, lat, state index, district index, area names, approximate (1) or exact (0)] */
type PinRow = [number, number, number, number, string, number];
interface PinFile { s: string[]; d: string[]; p: Record<string, PinRow> }

export interface StateShape { name: string; bbox: Bbox; label: LngLat; area: number }

export interface MapGeo {
  states: FeatureCollection<Polygon | MultiPolygon, { s: string; id: number }>;
  districts: FeatureCollection<Polygon | MultiPolygon, { s: string; d: string }>;
  /** Everything outside India, dimmed (a world box with India cut out). */
  mask: Feature<Polygon>;
  outline: Feature<MultiPolygon>;
  stateInfo: Map<string, StateShape>;
  india: Bbox;
  pins: PinFile;
  places: Record<string, Record<string, LngLat>>;
  /** town key -> states that have a town of that name */
  towns: Map<string, string[]>;
  /** pins sorted, for "nearest PIN" look-ups */
  pinList: string[];
}

let geoP: Promise<MapGeo> | null = null;

export function loadMapGeo(): Promise<MapGeo> {
  geoP ??= Promise.all([
    import('@/data/map/map-india.json'),
    import('@/data/map/map-pins.json'),
    import('@/data/map/map-places.json'),
  ]).then(([t, p, pl]) => buildGeo(
    ((t as { default?: unknown }).default ?? t) as unknown as Topology,
    ((p as { default?: unknown }).default ?? p) as unknown as PinFile,
    ((pl as { default?: unknown }).default ?? pl) as unknown as Record<string, Record<string, LngLat>>,
  ));
  geoP.catch(() => { geoP = null; });
  return geoP;
}

function ringArea(r: Position[]): number {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]);
  return a / 2;
}

function bboxOf(polys: Position[][][]): Bbox {
  let w = 180, s = 90, e = -180, n = -90;
  for (const p of polys) for (const [x, y] of p[0]) {
    if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y;
  }
  return [w, s, e, n];
}

function polysOf(g: Polygon | MultiPolygon): Position[][][] {
  return g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
}

/** Distance from a point to a polygon's edges (negative when outside). */
function pointToPolygon(x: number, y: number, rings: Position[][]): number {
  let inside = false, best = Infinity;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i], b = ring[j];
      if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
      let px = a[0], py = a[1];
      let dx = b[0] - px, dy = b[1] - py;
      if (dx !== 0 || dy !== 0) {
        const t = ((x - px) * dx + (y - py) * dy) / (dx * dx + dy * dy);
        if (t > 1) { px = b[0]; py = b[1]; } else if (t > 0) { px += dx * t; py += dy * t; }
      }
      dx = x - px; dy = y - py;
      best = Math.min(best, dx * dx + dy * dy);
    }
  }
  return (inside ? 1 : -1) * Math.sqrt(best);
}

/** Point deepest inside a polygon, where its name fits best ("pole of inaccessibility"). */
function labelPoint(rings: Position[][]): LngLat {
  const [w, s, e, n] = bboxOf([rings]);
  const size = Math.min(e - w, n - s);
  if (!size) return [w, s];
  let h = size / 2;
  type Cell = { x: number; y: number; h: number; d: number; max: number };
  const cell = (x: number, y: number, hh: number): Cell => {
    const d = pointToPolygon(x, y, rings);
    return { x, y, h: hh, d, max: d + hh * Math.SQRT2 };
  };
  const queue: Cell[] = [];
  for (let x = w; x < e; x += size) for (let y = s; y < n; y += size) queue.push(cell(x + h, y + h, h));
  let best = cell((w + e) / 2, (s + n) / 2, 0);
  const precision = Math.max(size / 200, 0.005);
  let guard = 0;
  while (queue.length && guard++ < 4000) {
    queue.sort((a, b) => a.max - b.max);
    const c = queue.pop()!;
    if (c.d > best.d) best = c;
    if (c.max - best.d <= precision) continue;
    h = c.h / 2;
    queue.push(cell(c.x - h, c.y - h, h), cell(c.x + h, c.y - h, h), cell(c.x - h, c.y + h, h), cell(c.x + h, c.y + h, h));
  }
  return [Math.round(best.x * 1e4) / 1e4, Math.round(best.y * 1e4) / 1e4];
}

function buildGeo(topo: Topology, pins: PinFile, places: Record<string, Record<string, LngLat>>): MapGeo {
  const stObj = topo.objects.states as GeometryCollection<{ s: string }>;
  const states = feature(topo, stObj) as unknown as FeatureCollection<Polygon | MultiPolygon, { s: string; id: number }>;
  states.features.forEach((f, i) => { f.properties.id = i; f.id = i; });
  const districts = feature(topo, topo.objects.districts as GeometryCollection<{ s: string; d: string }>) as unknown as FeatureCollection<Polygon | MultiPolygon, { s: string; d: string }>;

  const stateInfo = new Map<string, StateShape>();
  for (const f of states.features) {
    const polys = polysOf(f.geometry);
    let big = polys[0], bigA = 0, total = 0;
    for (const p of polys) { const a = Math.abs(ringArea(p[0])); total += a; if (a > bigA) { bigA = a; big = p; } }
    stateInfo.set(f.properties.s, { name: f.properties.s, bbox: bboxOf(polys), label: labelPoint(big), area: total });
  }

  const outlineGeom = merge(topo, stObj.geometries as never) as MultiPolygon;
  const outline: Feature<MultiPolygon> = { type: 'Feature', properties: {}, geometry: outlineGeom };
  const box: Position[] = [[30, -25], [130, -25], [130, 60], [30, 60], [30, -25]];
  const boxSign = Math.sign(ringArea(box));
  const holes = outlineGeom.coordinates.map((p) => {
    const r = p[0].slice();
    return Math.sign(ringArea(r)) === boxSign ? r.reverse() : r;
  });
  const mask: Feature<Polygon> = { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [box, ...holes] } };

  const towns = new Map<string, string[]>();
  for (const [st, list] of Object.entries(places)) for (const k of Object.keys(list)) towns.set(k, [...(towns.get(k) ?? []), st]);

  return {
    states, districts, mask, outline, stateInfo,
    india: bboxOf(outlineGeom.coordinates),
    pins, places, towns,
    pinList: Object.keys(pins.p).sort(),
  };
}

// ---------------------------------------------------------------------------
// PIN codes
// ---------------------------------------------------------------------------

/** "400053", 400053, "400 053", "400053.0" -> "400053"; anything else -> "" */
export function cleanPin(raw: unknown): string {
  const t = String(raw ?? '').trim().replace(/\.0+$/, '').replace(/[\s-]/g, '');
  return /^[1-9]\d{5}$/.test(t) ? t : '';
}

export interface PinInfo {
  pin: string;
  lngLat: LngLat;
  state: string;
  district: string;
  areas: string;
  /** 0 exact, 1 district centre, 2 near a neighbouring PIN, 3 the city's location */
  approx: 0 | 1 | 2 | 3;
}

export function pinInfo(geo: MapGeo, pin: string): PinInfo | null {
  const r = geo.pins.p[pin];
  if (!r) return null;
  return { pin, lngLat: [r[0], r[1]], state: geo.pins.s[r[2]] ?? '', district: geo.pins.d[r[3]] ?? '', areas: r[4], approx: r[5] ? 1 : 0 };
}

/** A PIN missing from the directory: the closest-numbered PIN of the same sorting district (first 4 digits). */
function neighbourPin(geo: MapGeo, pin: string): PinInfo | null {
  const list = geo.pinList;
  let lo = 0, hi = list.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (list[m] < pin) lo = m + 1; else hi = m; }
  let best: string | null = null, bestD = Infinity;
  for (const i of [lo - 2, lo - 1, lo, lo + 1]) {
    const c = list[i];
    if (!c || c.slice(0, 4) !== pin.slice(0, 4)) continue;
    const d = Math.abs(Number(c) - Number(pin));
    if (d < bestD) { bestD = d; best = c; }
  }
  const info = best ? pinInfo(geo, best) : null;
  return info ? { ...info, pin, areas: '', approx: 2 } : null;
}

// ---------------------------------------------------------------------------
// Orders and store bills -> one list of located records
// ---------------------------------------------------------------------------

export type MapSource = 'all' | 'online' | 'store';
/** orders / revenue / customers count every sale; RTO + cancelled are online
 *  orders, returns + exchange (return & replace) are store bills. */
export type MapMetricKey = 'orders' | 'revenue' | 'customers' | 'rto' | 'cancelled' | 'returns' | 'exchange';
/** Measures that only one side has (the other side adds nothing to them). */
export const ONLINE_ONLY: MapMetricKey[] = ['rto', 'cancelled'];
export const STORE_ONLY: MapMetricKey[] = ['returns', 'exchange'];

export interface GeoRec {
  src: 'online' | 'store';
  id: string;
  date: string;
  customer: string;
  custKey: string;
  /** Counts as an order (cancelled / RTO / return bills don't, unless that status was picked) */
  counted: boolean;
  revenue: number;
  value: number;
  /** Store bills: amount of the pieces returned (0 for online) */
  returnAmt: number;
  status: string;
  category: string;
  channel: string;
  state: string;
  city: string;
  cityKey: string;
  /** Valid 6-digit PIN, or '' */
  pin: string;
  /** What was typed in the PIN column (when it isn't a valid PIN) */
  rawPin: string;
  /** Store bill with no customer address: placed at the store's town */
  atStore: boolean;
}

export const ONLINE_STATUS: Record<string, string> = {
  placed: 'Placed', pending: 'Pending', confirmed: 'Confirmed', in_transit: 'In transit',
  delivered: 'Delivered', rto: 'RTO', cancelled: 'Cancelled', returned: 'Returned',
};

function stateFor(geo: MapGeo, state: string, city: string, pin: string): string {
  const s = canonState(state);
  if (s) return s;
  const p = pin ? geo.pins.p[pin] : undefined;
  if (p) return geo.pins.s[p[2]] ?? '';
  const k = cityKey(city);
  for (const key of cityLookupKeys(k)) {
    const sts = geo.towns.get(key);
    if (sts && sts.length === 1) return sts[0];
  }
  return '';
}

function cityFor(geo: MapGeo, city: string, pin: string): string {
  const c = titleCase(String(city ?? '').replace(/\s+/g, ' ').trim());
  if (c) return c;
  const p = pin ? geo.pins.p[pin] : undefined;
  return p ? titleCase(geo.pins.d[p[3]] ?? '') : '';
}

/** Online orders with the page filters (the map picks state / city itself). */
function onlineRecords(geo: MapGeo, filters: Filters): GeoRec[] {
  const orders: Order[] = getFilteredOrders({ ...filters, state: undefined, city: undefined });
  const pickedStatus = filters.status !== 'All';
  return orders.map((o) => {
    const rawPin = String(o.details?.pincode ?? '').trim();
    const pin = cleanPin(rawPin);
    const city = cityFor(geo, o.city, pin);
    const phone = String(o.details?.phone ?? '').replace(/\D/g, '').slice(-10);
    const counted = pickedStatus || (o.status !== 'cancelled' && o.status !== 'rto');
    return {
      src: 'online', id: o.id, date: o.date.slice(0, 10), customer: o.customer,
      custKey: phone.length === 10 ? `p${phone}` : `n${normKey(o.customer)}`,
      counted,
      revenue: o.status !== 'cancelled' && o.status !== 'rto' && o.status !== 'returned' ? o.value : 0,
      value: o.value, returnAmt: 0,
      status: ONLINE_STATUS[o.status] ?? o.status,
      category: o.category, channel: o.channel,
      state: stateFor(geo, o.state, o.city, pin),
      city, cityKey: cityKey(city), pin, rawPin: pin ? '' : rawPin, atStore: false,
    };
  });
}

/** Online filters -> the store's (dates and product filters; channel / payment / courier / status are online-only). */
export function storeFiltersFrom(f: Filters): StoreFilters {
  return {
    ...defaultStoreFilters,
    dateRange: f.dateRange, customStart: f.customStart, customEnd: f.customEnd,
    category: f.category, collection: f.collection, brand: f.brand, gender: f.gender, vendor: f.vendor,
    price: f.price,
  };
}

function storeRecords(geo: MapGeo, filters: Filters): GeoRec[] {
  let bills: StoreBill[] = [];
  try { bills = filterBills(storeFiltersFrom(filters)); } catch { bills = []; }
  return bills.map((b) => {
    const hasAddress = !!(b.city || b.state || b.pincode);
    const town = b.store && b.store !== 'Store' ? b.store : '';
    const pin = hasAddress ? cleanPin(b.pincode) : '';
    const city = hasAddress ? cityFor(geo, b.city, pin) : titleCase(town);
    const counted = b.type !== 'Return';
    return {
      src: 'store', id: b.id, date: b.date, customer: b.customer,
      custKey: `s${b.custKey || normKey(b.customer)}`,
      counted, revenue: counted ? b.net : 0, value: b.net, returnAmt: b.returnAmt,
      status: b.type, category: '', channel: b.store || 'Store',
      state: hasAddress ? stateFor(geo, b.state, b.city, pin) : stateFor(geo, '', town, ''),
      city, cityKey: cityKey(city), pin, rawPin: hasAddress && !pin ? String(b.pincode ?? '') : '', atStore: !hasAddress,
    };
  });
}

export function buildRecords(geo: MapGeo, filters: Filters, source: MapSource, storeReady: boolean): GeoRec[] {
  const out: GeoRec[] = [];
  if (source !== 'store') out.push(...onlineRecords(geo, filters));
  if (source !== 'online' && storeReady) out.push(...storeRecords(geo, filters));
  return out;
}

// ---------------------------------------------------------------------------
// Grouping: state -> city -> PIN
// ---------------------------------------------------------------------------

export class Agg {
  orders = 0;
  revenue = 0;
  online = 0;
  store = 0;
  onlineRev = 0;
  storeRev = 0;
  /** Online: RTO and cancelled orders (count + order value) */
  rto = 0; rtoValue = 0;
  cancelled = 0; cancelledValue = 0;
  /** Store: fully returned bills, and return & replace (Sale + Return) bills —
   *  value = amount of the pieces returned; exchangeKept = what stayed sold. */
  returns = 0; returnsValue = 0;
  exchange = 0; exchangeValue = 0; exchangeKept = 0;
  readonly custs = new Set<string>();
  readonly recs: GeoRec[] = [];
  add(r: GeoRec) {
    this.recs.push(r);
    if (r.src === 'online') {
      if (r.status === 'RTO') { this.rto += 1; this.rtoValue += r.value; }
      else if (r.status === 'Cancelled') { this.cancelled += 1; this.cancelledValue += r.value; }
    } else if (r.status === 'Return') { this.returns += 1; this.returnsValue += r.returnAmt; }
    else if (r.status === 'Sale + Return') { this.exchange += 1; this.exchangeValue += r.returnAmt; this.exchangeKept += r.value; }
    if (!r.counted) return;
    this.orders += 1;
    this.revenue += r.revenue;
    this.custs.add(r.custKey);
    if (r.src === 'online') { this.online += 1; this.onlineRev += r.revenue; } else { this.store += 1; this.storeRev += r.revenue; }
  }
  get customers() { return this.custs.size; }
  get aov() { return this.orders ? this.revenue / this.orders : 0; }
  metric(m: MapMetricKey): number {
    switch (m) {
      case 'orders': return this.orders;
      case 'revenue': return this.revenue;
      case 'customers': return this.custs.size;
      default: return this[m];
    }
  }
  /** ₹ value behind a count measure (RTO / cancelled order value, returned amount); 0 for the rest. */
  value(m: MapMetricKey): number {
    return m === 'rto' ? this.rtoValue : m === 'cancelled' ? this.cancelledValue : m === 'returns' ? this.returnsValue : m === 'exchange' ? this.exchangeValue : 0;
  }
}

export interface CityNode {
  id: string;
  state: string;
  key: string;
  name: string;
  lngLat: LngLat | null;
  agg: Agg;
  pins: Set<string>;
  /** spellings seen, for the city's display name */
  names: Map<string, number>;
}

export interface PinNode {
  pin: string;
  info: PinInfo;
  /** where it is drawn (PINs sharing one spot are fanned out a little) */
  draw: LngLat;
  agg: Agg;
  /** state from the PIN directory differs from the state typed on the orders */
  states: Map<string, number>;
  cities: Map<string, number>;
  /** city node id with most orders */
  cityId: string;
}

export interface MapModel {
  total: Agg;
  states: Map<string, Agg>;
  cities: Map<string, CityNode>;
  pins: Map<string, PinNode>;
  issues: {
    noState: number;     // orders whose state couldn't be worked out
    noCity: number;      // known state, no city and no PIN
    noPin: number;       // no PIN typed
    badPin: number;      // something typed that isn't a 6-digit PIN
    approxPin: number;   // PIN placed approximately
    atStore: number;     // store bills with no customer address
  };
}

export function buildModel(geo: MapGeo, recs: GeoRec[]): MapModel {
  const total = new Agg();
  const states = new Map<string, Agg>();
  const cities = new Map<string, CityNode>();
  const pins = new Map<string, PinNode>();
  const issues = { noState: 0, noCity: 0, noPin: 0, badPin: 0, approxPin: 0, atStore: 0 };

  for (const r of recs) {
    total.add(r);
    // data notes count orders the same way as the totals (cancelled / RTO / return bills left out)
    if (r.counted) {
      if (r.atStore) issues.atStore++;
      else if (!r.pin) { if (r.rawPin) issues.badPin++; else issues.noPin++; }
      if (!r.state) issues.noState++;
    }
    if (!r.state) continue;
    let sa = states.get(r.state);
    if (!sa) states.set(r.state, (sa = new Agg()));
    sa.add(r);
    if (!r.cityKey) { if (r.counted) issues.noCity++; continue; }
    const cid = `${r.state}|${r.cityKey}`;
    let c = cities.get(cid);
    if (!c) cities.set(cid, (c = { id: cid, state: r.state, key: r.cityKey, name: r.city, lngLat: null, agg: new Agg(), pins: new Set(), names: new Map() }));
    c.agg.add(r);
    c.names.set(r.city, (c.names.get(r.city) ?? 0) + 1);
    if (r.pin) c.pins.add(r.pin);
  }

  // City names and locations
  for (const c of cities.values()) {
    c.name = [...c.names].sort((a, b) => b[1] - a[1])[0]?.[0] ?? c.name;
    const pl = geo.places[c.state];
    if (pl) for (const k of cityLookupKeys(c.key)) if (pl[k]) { c.lngLat = pl[k]; break; }
  }

  // PIN codes
  for (const r of recs) {
    if (!r.pin) continue;
    let p = pins.get(r.pin);
    if (!p) {
      let info = pinInfo(geo, r.pin);
      if (!info) {
        const city = r.state && r.cityKey ? cities.get(`${r.state}|${r.cityKey}`) : undefined;
        info = city?.lngLat
          ? { pin: r.pin, lngLat: city.lngLat, state: r.state, district: '', areas: '', approx: 3 }
          : neighbourPin(geo, r.pin);
      }
      if (!info) continue;
      pins.set(r.pin, (p = { pin: r.pin, info, draw: info.lngLat, agg: new Agg(), states: new Map(), cities: new Map(), cityId: '' }));
    }
    p.agg.add(r);
    if (r.state) p.states.set(r.state, (p.states.get(r.state) ?? 0) + 1);
    if (r.state && r.cityKey) p.cities.set(`${r.state}|${r.cityKey}`, (p.cities.get(`${r.state}|${r.cityKey}`) ?? 0) + 1);
  }
  for (const p of pins.values()) {
    p.cityId = [...p.cities].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
    if (p.info.approx) issues.approxPin += p.agg.orders;
  }

  // Cities without a known town location: the middle of their PINs
  for (const c of cities.values()) {
    if (c.lngLat) continue;
    let x = 0, y = 0, n = 0;
    for (const pin of c.pins) {
      const p = pins.get(pin);
      if (p && p.info.state === c.state) { x += p.info.lngLat[0]; y += p.info.lngLat[1]; n++; }
    }
    if (!n) for (const pin of c.pins) { const p = pins.get(pin); if (p) { x += p.info.lngLat[0]; y += p.info.lngLat[1]; n++; } }
    if (n) c.lngLat = [x / n, y / n];
  }

  // PINs drawn on the same spot (district centres, shared coordinates): fan them out a little
  const spots = new Map<string, PinNode[]>();
  for (const p of pins.values()) {
    const k = `${p.info.lngLat[0].toFixed(4)},${p.info.lngLat[1].toFixed(4)}`;
    spots.set(k, [...(spots.get(k) ?? []), p]);
  }
  for (const group of spots.values()) {
    if (group.length < 2) continue;
    group.sort((a, b) => a.pin.localeCompare(b.pin));
    group.forEach((p, i) => {
      if (!i) return;
      const ang = i * 2.39996; // golden angle
      const r = 0.0022 * Math.sqrt(i); // ~250 m steps
      const [x, y] = p.info.lngLat;
      p.draw = [x + (r * Math.cos(ang)) / Math.cos((y * Math.PI) / 180), y + r * Math.sin(ang)];
    });
  }

  return { total, states, cities, pins, issues };
}

/** Bounds around a set of points, padded so a single point still gives a sensible view. */
export function boundsAround(points: LngLat[], minSpan = 0.06): Bbox | null {
  if (!points.length) return null;
  let w = 180, s = 90, e = -180, n = -90;
  for (const [x, y] of points) { if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y; }
  if (e - w < minSpan) { const m = (e + w) / 2; w = m - minSpan / 2; e = m + minSpan / 2; }
  if (n - s < minSpan) { const m = (n + s) / 2; s = m - minSpan / 2; n = m + minSpan / 2; }
  return [w, s, e, n];
}
