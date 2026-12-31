/**
 * The Map page's look: a street map (roads, street names, areas, water,
 * parks, buildings, hill shading) drawn in Ritvaa colours, with the business
 * layers (states, cities, PIN points) slotted in between — the coloured
 * states sit UNDER the roads and names, so streets stay readable.
 *
 * Free sources, no keys:
 *   streets   OpenFreeMap (OpenStreetMap data, OpenMapTiles schema)
 *   relief    AWS Open Data terrain tiles (Mapzen terrarium)
 */
import type { ExpressionSpecification, LayerSpecification, StyleSpecification } from 'maplibre-gl';
import type { MapGeo } from '@/lib/mapData';

export const OFM = 'https://tiles.openfreemap.org';
const TERRAIN = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';

export type MapMetricKey = 'orders' | 'revenue' | 'customers' | 'rto' | 'cancelled' | 'returns' | 'exchange';

/**
 * Colours, same as the Overview's "Orders across India": one colour family per
 * measure, light = less, deep = more (both themes). Circles and PIN points use
 * a CONTRAST colour, so they stand out from the coloured states under them.
 */
const VIOLET = ['#ede9fe', '#ddd6fe', '#c4b5fd', '#a78bfa', '#8b5cf6', '#7c3aed', '#6d28d9', '#4c1d95'];
const EMERALD = ['#d1fae5', '#a7f3d0', '#6ee7b7', '#34d399', '#10b981', '#059669', '#047857', '#064e3b'];
const CYAN = ['#cffafe', '#a5f3fc', '#67e8f9', '#22d3ee', '#06b6d4', '#0891b2', '#0e7490', '#164e63'];
const ROSE = ['#ffe4e6', '#fecdd3', '#fda4af', '#fb7185', '#f43f5e', '#e11d48', '#be123c', '#881337'];
const AMBER = ['#fef3c7', '#fde68a', '#fcd34d', '#fbbf24', '#f59e0b', '#d97706', '#b45309', '#78350f'];
const PINK = ['#fce7f3', '#fbcfe8', '#f9a8d4', '#f472b6', '#ec4899', '#db2777', '#be185d', '#831843'];
const INDIGO = ['#e0e7ff', '#c7d2fe', '#a5b4fc', '#818cf8', '#6366f1', '#4f46e5', '#4338ca', '#312e81'];

export interface MetricLook {
  /** state shading, light -> deep */
  fill: string[];
  /** the family's main colour (selected-state outline, India glow, buttons) */
  main: string;
  /** circles / PIN points, small -> big (a contrasting colour) */
  point: string[];
}
export const LOOK: Record<MapMetricKey, MetricLook> = {
  orders: { fill: VIOLET, main: '#8b5cf6', point: ['#fcd34d', '#fbbf24', '#f59e0b', '#d97706'] },     // violet  · amber points
  revenue: { fill: EMERALD, main: '#10b981', point: ['#fda4af', '#fb7185', '#f43f5e', '#e11d48'] },   // emerald · rose points
  customers: { fill: CYAN, main: '#06b6d4', point: ['#fdba74', '#fb923c', '#f97316', '#ea580c'] },   // cyan    · orange points
  rto: { fill: ROSE, main: '#f43f5e', point: ['#67e8f9', '#22d3ee', '#06b6d4', '#0891b2'] },         // rose    · cyan points
  cancelled: { fill: AMBER, main: '#f59e0b', point: ['#a5b4fc', '#818cf8', '#6366f1', '#4f46e5'] },  // amber   · indigo points
  returns: { fill: PINK, main: '#ec4899', point: ['#6ee7b7', '#34d399', '#10b981', '#059669'] },     // pink    · emerald points
  exchange: { fill: INDIGO, main: '#6366f1', point: ['#fde047', '#facc15', '#eab308', '#ca8a04'] },  // indigo  · yellow points
};

/** Kept for older callers: the state shading per measure (same in both themes). */
export const RAMPS: Record<MapMetricKey, { dark: string[]; light: string[] }> = Object.fromEntries(
  Object.entries(LOOK).map(([k, v]) => [k, { dark: v.fill, light: v.fill }]),
) as Record<MapMetricKey, { dark: string[]; light: string[] }>;

export function palette(dark: boolean) {
  return dark
    ? {
        bg: '#070d1a', land: '#0b1324', ink: '#f8fafc', muted: '#94a3b8', empty: 'rgba(255,255,255,0.06)',
        mask: '#02050d', outline: 'rgba(226,232,240,0.85)', stateLine: 'rgba(7,13,26,0.9)', district: 'rgba(203,213,225,0.35)',
        ring: '#ffffff', pointStroke: 'rgba(255,255,255,0.92)',
        water: '#0a2647', waterLine: '#12406e', waterLabel: '#6fb4f0',
        wood: '#0c1f1c', grass: '#0e2120', park: '#0f2a22', residential: '#0e1729', industrial: '#111a2b',
        building: '#16203a', buildingLine: '#1f2b4a',
        motorway: '#a07c3e', motorwayCase: '#1c1608', primary: '#56627e', primaryCase: '#0d1322',
        secondary: '#414c66', secondaryCase: '#0d1322', minor: '#273149', minorCase: '#0b1120', path: '#34405c', rail: '#36415c',
        roadLabel: '#a8b6cc', placeLabel: '#e8edf5', suburbLabel: '#9fb1c9', poiLabel: '#7d8ba3', halo: '#070d1a',
        shadow: '#000000', highlight: '#33415e', accent: '#0b1324',
      }
    : {
        bg: '#f4f1ea', land: '#f7f4ee', ink: '#0f172a', muted: '#64748b', empty: '#eef1f6',
        mask: '#eae6dd', outline: 'rgba(51,41,30,0.7)', stateLine: '#ffffff', district: 'rgba(60,50,40,0.32)',
        ring: '#0f172a', pointStroke: '#ffffff',
        water: '#9fd0f5', waterLine: '#86c2ef', waterLabel: '#2f6fae',
        wood: '#d5e8cf', grass: '#dfeed6', park: '#c9e7c1', residential: '#efebe3', industrial: '#ebe5f0',
        building: '#e4ddd2', buildingLine: '#d5ccbe',
        motorway: '#f6cf8f', motorwayCase: '#e2ac5e', primary: '#fbe3b4', primaryCase: '#e3c690',
        secondary: '#fff6dc', secondaryCase: '#e2d5b4', minor: '#ffffff', minorCase: '#ded6c8', path: '#c4b8a4', rail: '#b9b0a2',
        roadLabel: '#4f463b', placeLabel: '#1c1917', suburbLabel: '#6b5a48', poiLabel: '#7a6c5b', halo: '#ffffff',
        shadow: '#5c4b37', highlight: '#ffffff', accent: '#8b7a63',
      };
}

const NAME: ExpressionSpecification = ['coalesce', ['get', 'name_en'], ['get', 'name:en'], ['get', 'name:latin'], ['get', 'name']];
const REG = ['Noto Sans Regular'];
const BOLD = ['Noto Sans Bold'];
const ITAL = ['Noto Sans Italic'];

const zw = (...stops: number[]): ExpressionSpecification =>
  ['interpolate', ['exponential', 1.4], ['zoom'], ...stops] as unknown as ExpressionSpecification;
const cls = (...classes: string[]): ExpressionSpecification => ['match', ['get', 'class'], classes, true, false] as unknown as ExpressionSpecification;
const notTunnel: ExpressionSpecification = ['!=', ['get', 'brunnel'], 'tunnel'];
const isLine: ExpressionSpecification = ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false] as unknown as ExpressionSpecification;

/** Street map layers, in two parts: under the coloured states, and on top of them (roads, names). */
function streetLayers(dark: boolean): { under: LayerSpecification[]; over: LayerSpecification[]; labels: LayerSpecification[] } {
  const p = palette(dark);
  const src = { source: 'omt' } as const;
  const under: LayerSpecification[] = [
    { id: 'bm-landcover-wood', type: 'fill', ...src, 'source-layer': 'landcover', filter: cls('wood', 'forest'), paint: { 'fill-color': p.wood, 'fill-opacity': 0.9 } },
    { id: 'bm-landcover-grass', type: 'fill', ...src, 'source-layer': 'landcover', filter: cls('grass', 'farmland', 'wetland'), paint: { 'fill-color': p.grass, 'fill-opacity': 0.7 } },
    { id: 'bm-landuse', type: 'fill', ...src, 'source-layer': 'landuse', minzoom: 9,
      filter: cls('residential', 'suburb', 'neighbourhood', 'commercial', 'retail', 'industrial', 'railway', 'hospital', 'school', 'college', 'university'),
      paint: { 'fill-color': ['match', ['get', 'class'], ['industrial', 'railway', 'commercial', 'retail'], p.industrial, p.residential] as unknown as ExpressionSpecification,
        'fill-opacity': ['interpolate', ['linear'], ['zoom'], 9, 0, 11, 0.9] } },
    { id: 'bm-park', type: 'fill', ...src, 'source-layer': 'park', paint: { 'fill-color': p.park, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 6, 0.4, 12, 0.95] } },
    { id: 'bm-water', type: 'fill', ...src, 'source-layer': 'water', filter: notTunnel, paint: { 'fill-color': p.water } },
    { id: 'bm-waterway', type: 'line', ...src, 'source-layer': 'waterway', filter: notTunnel, minzoom: 8,
      paint: { 'line-color': p.waterLine, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, ['match', ['get', 'class'], ['river', 'canal'], 0.8, 0.3], 14, ['match', ['get', 'class'], ['river', 'canal'], 4, 1.5]] as unknown as ExpressionSpecification } },
    { id: 'bm-aeroway', type: 'fill', ...src, 'source-layer': 'aeroway', minzoom: 11, filter: ['match', ['geometry-type'], ['Polygon', 'MultiPolygon'], true, false] as unknown as ExpressionSpecification,
      paint: { 'fill-color': p.industrial, 'fill-opacity': 0.9 } },
  ];

  const road = (id: string, classes: string[], minzoom: number, color: string, casing: string, w: number[], cw: number[], extra: Partial<{ dash: number[] }> = {}): LayerSpecification[] => {
    const filter = ['all', isLine, cls(...classes)] as unknown as ExpressionSpecification;
    const tunnelFade: ExpressionSpecification = ['case', ['==', ['get', 'brunnel'], 'tunnel'], 0.45, 1];
    const out: LayerSpecification[] = [];
    if (cw.length) out.push({ id: `bm-${id}-case`, type: 'line', ...src, 'source-layer': 'transportation', minzoom, filter,
      layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': casing, 'line-width': zw(...cw), 'line-opacity': tunnelFade } });
    out.push({ id: `bm-${id}`, type: 'line', ...src, 'source-layer': 'transportation', minzoom, filter,
      layout: { 'line-cap': extra.dash ? 'butt' : 'round', 'line-join': 'round' },
      paint: { 'line-color': color, 'line-width': zw(...w), 'line-opacity': tunnelFade, ...(extra.dash ? { 'line-dasharray': extra.dash } : {}) } });
    return out;
  };
  const over: LayerSpecification[] = [
    ...road('path', ['path', 'track'], 14, p.path, '', [14, 0.6, 18, 2.5], [], { dash: [2, 1.5] }),
    ...road('minor', ['minor', 'service'], 12, p.minor, p.minorCase, [12, 0.4, 14, 2.2, 16, 6, 18, 15], [12, 0.8, 14, 3.6, 16, 8, 18, 18]),
    ...road('secondary', ['secondary', 'tertiary'], 8, p.secondary, p.secondaryCase, [8, 0.5, 12, 2, 14, 4.5, 16, 9, 18, 20], [8, 0.9, 12, 3, 14, 6, 16, 11, 18, 23]),
    ...road('primary', ['primary', 'trunk'], 5, p.primary, p.primaryCase, [5, 0.5, 8, 1.2, 12, 3, 14, 6, 16, 11, 18, 24], [5, 0.9, 8, 2, 12, 4.4, 14, 8, 16, 13.5, 18, 27]),
    ...road('motorway', ['motorway'], 4, p.motorway, p.motorwayCase, [4, 0.6, 8, 1.6, 12, 3.6, 14, 7, 16, 12, 18, 26], [4, 1, 8, 2.6, 12, 5, 14, 9, 16, 14.5, 18, 29]),
    { id: 'bm-rail', type: 'line', ...src, 'source-layer': 'transportation', minzoom: 10, filter: ['all', isLine, cls('rail', 'transit')] as unknown as ExpressionSpecification,
      paint: { 'line-color': p.rail, 'line-width': zw(10, 0.6, 16, 2), 'line-dasharray': [3, 2] } },
    { id: 'bm-building', type: 'fill', ...src, 'source-layer': 'building', minzoom: 13,
      paint: { 'fill-color': p.building, 'fill-outline-color': p.buildingLine, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 13, 0, 14.5, 0.95] } },
  ];

  const halo = { 'text-halo-color': p.halo, 'text-halo-width': 1.4, 'text-halo-blur': 0.4 };
  const labels: LayerSpecification[] = [
    ...(['point', 'line'] as const).map((placement): LayerSpecification => ({
      id: `bm-water-label-${placement}`, type: 'symbol', ...src, 'source-layer': 'water_name', minzoom: 4,
      filter: placement === 'line' ? isLine : ['!', isLine] as unknown as ExpressionSpecification,
      layout: { 'text-field': NAME, 'text-font': ITAL, 'text-size': ['interpolate', ['linear'], ['zoom'], 4, 11, 12, 14], 'text-letter-spacing': 0.12, 'text-max-width': 8,
        'symbol-placement': placement },
      paint: { 'text-color': p.waterLabel, ...halo, 'text-halo-color': dark ? p.water : 'rgba(255,255,255,0.7)' } })),
    { id: 'bm-road-label-minor', type: 'symbol', ...src, 'source-layer': 'transportation_name', minzoom: 14.5, filter: ['all', isLine, cls('minor', 'service', 'track', 'path')] as unknown as ExpressionSpecification,
      layout: { 'symbol-placement': 'line', 'text-field': NAME, 'text-font': REG, 'text-size': ['interpolate', ['linear'], ['zoom'], 14.5, 10, 18, 13], 'text-rotation-alignment': 'map' },
      paint: { 'text-color': p.roadLabel, ...halo } },
    { id: 'bm-road-label-major', type: 'symbol', ...src, 'source-layer': 'transportation_name', minzoom: 11.5, filter: ['all', isLine, cls('motorway', 'trunk', 'primary', 'secondary', 'tertiary')] as unknown as ExpressionSpecification,
      layout: { 'symbol-placement': 'line', 'text-field': NAME, 'text-font': REG, 'text-size': ['interpolate', ['linear'], ['zoom'], 11.5, 10.5, 18, 14], 'text-rotation-alignment': 'map', 'symbol-spacing': 320 },
      paint: { 'text-color': p.roadLabel, ...halo } },
    { id: 'bm-poi', type: 'symbol', ...src, 'source-layer': 'poi', minzoom: 15.5, filter: ['<=', ['get', 'rank'], 20],
      layout: { 'text-field': NAME, 'text-font': ITAL, 'text-size': 11, 'text-max-width': 8, 'text-padding': 4 },
      paint: { 'text-color': p.poiLabel, ...halo } },
    { id: 'bm-place-neighbourhood', type: 'symbol', ...src, 'source-layer': 'place', minzoom: 12.5, filter: cls('neighbourhood', 'quarter', 'hamlet', 'isolated_dwelling', 'locality'),
      layout: { 'text-field': NAME, 'text-font': REG, 'text-size': ['interpolate', ['linear'], ['zoom'], 12.5, 10, 16, 12.5], 'text-transform': 'uppercase', 'text-letter-spacing': 0.12, 'text-max-width': 7 },
      paint: { 'text-color': p.suburbLabel, ...halo } },
    { id: 'bm-place-suburb', type: 'symbol', ...src, 'source-layer': 'place', minzoom: 10.5, filter: cls('suburb'),
      layout: { 'text-field': NAME, 'text-font': BOLD, 'text-size': ['interpolate', ['linear'], ['zoom'], 10.5, 10, 15, 13], 'text-transform': 'uppercase', 'text-letter-spacing': 0.14, 'text-max-width': 7 },
      paint: { 'text-color': p.suburbLabel, ...halo } },
    { id: 'bm-place-village', type: 'symbol', ...src, 'source-layer': 'place', minzoom: 10.5, filter: cls('village'),
      layout: { 'text-field': NAME, 'text-font': REG, 'text-size': ['interpolate', ['linear'], ['zoom'], 10.5, 10.5, 15, 13], 'text-max-width': 8 },
      paint: { 'text-color': p.placeLabel, ...halo } },
    { id: 'bm-place-town', type: 'symbol', ...src, 'source-layer': 'place', minzoom: 8, filter: cls('town'),
      layout: { 'text-field': NAME, 'text-font': REG, 'text-size': ['interpolate', ['linear'], ['zoom'], 8, 11, 14, 15], 'text-max-width': 8 },
      paint: { 'text-color': p.placeLabel, ...halo } },
    { id: 'bm-place-city', type: 'symbol', ...src, 'source-layer': 'place', minzoom: 6.5, filter: cls('city'),
      layout: { 'text-field': NAME, 'text-font': BOLD, 'text-size': ['interpolate', ['linear'], ['zoom'], 6.5, 12, 12, 18], 'text-max-width': 8 },
      paint: { 'text-color': p.placeLabel, ...halo, 'text-halo-width': 1.8 } },
  ];
  return { under, over, labels };
}

// radius by zoom: [zoom, × r] pairs, plus `add` px (selection rings / glows sit outside)
export const radius = (stops: [number, number][], add = 0, mul = 1): ExpressionSpecification =>
  ['interpolate', ['linear'], ['zoom'], ...stops.flatMap(([z, k]) => [z, ['+', ['*', ['get', 'r'], k * mul], add]])] as unknown as ExpressionSpecification;
export const CITY_STOPS: [number, number][] = [[4.5, 0.5], [7, 1], [11, 1.15]];
export const PIN_STOPS: [number, number][] = [[7, 0.45], [11, 1], [15, 1.35]];

/** The whole map style: street map (optional) + our business layers. */
export function buildMapStyle(geo: MapGeo, dark: boolean, streets: boolean): StyleSpecification {
  const p = palette(dark);
  const empty = { type: 'FeatureCollection', features: [] } as GeoJSON.FeatureCollection;
  const st = streets ? streetLayers(dark) : { under: [], over: [], labels: [] };

  const ours = {
    under: [
      { id: 'ov-mask', type: 'fill', source: 'ov-mask', paint: { 'fill-color': p.mask, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 3, 0.78, 7, 0.5, 10, 0.25] } },
      { id: 'ov-state-fill', type: 'fill', source: 'ov-states', paint: { 'fill-color': ['get', 'c'], 'fill-opacity': 0.85, 'fill-antialias': true } },
      { id: 'ov-district-line', type: 'line', source: 'ov-districts', filter: ['==', ['get', 's'], '—'],
        paint: { 'line-color': p.district, 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 0.5, 9, 1, 12, 1.6], 'line-dasharray': [3, 2] } },
    ] as LayerSpecification[],
    lines: [
      { id: 'ov-state-line', type: 'line', source: 'ov-states', layout: { 'line-join': 'round' },
        paint: { 'line-color': p.stateLine, 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 0.8, 6, 1.4, 10, 2.2], 'line-opacity': ['interpolate', ['linear'], ['zoom'], 8, 1, 11, 0.5] } },
      { id: 'ov-india-glow', type: 'line', source: 'ov-outline', layout: { 'line-join': 'round' },
        paint: { 'line-color': dark ? '#3c9dd0' : '#086ca2', 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 6, 7, 12], 'line-blur': ['interpolate', ['linear'], ['zoom'], 3, 5, 7, 10],
          'line-opacity': ['interpolate', ['linear'], ['zoom'], 3, dark ? 0.45 : 0.35, 7, 0.2, 9, 0] } },
      { id: 'ov-india-line', type: 'line', source: 'ov-outline', layout: { 'line-join': 'round' },
        paint: { 'line-color': p.outline, 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 1.1, 6, 1.7, 10, 2.4],
          // the outline is simplified for speed: close in, the street map's own coastline leads
          'line-opacity': ['interpolate', ['linear'], ['zoom'], 8, 1, 11, 0.3] } },
      { id: 'ov-state-hover', type: 'line', source: 'ov-states', filter: ['==', ['get', 's'], '—'], layout: { 'line-join': 'round' },
        paint: { 'line-color': p.ink, 'line-opacity': 0.6, 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 1.4, 8, 2.4] } },
      { id: 'ov-state-sel', type: 'line', source: 'ov-states', filter: ['==', ['get', 's'], '—'], layout: { 'line-join': 'round' },
        paint: { 'line-color': dark ? '#3c9dd0' : '#1c3464', 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 2, 8, 3.2, 12, 3.5],
          'line-blur': 0.4, 'line-opacity': ['interpolate', ['linear'], ['zoom'], 8.5, 1, 12, 0.45] } },
    ] as LayerSpecification[],
    points: [
      // soft glow under every bubble / point
      { id: 'ov-city-glow', type: 'circle', source: 'ov-cities',
        paint: { 'circle-radius': radius(CITY_STOPS, 2, 1.7), 'circle-color': ['get', 'c'], 'circle-blur': 1, 'circle-opacity': 0 } },
      { id: 'ov-city-circle', type: 'circle', source: 'ov-cities',
        paint: { 'circle-radius': radius(CITY_STOPS), 'circle-color': ['get', 'c'], 'circle-stroke-color': p.pointStroke, 'circle-stroke-width': 1.6, 'circle-opacity': 0 } },
      { id: 'ov-city-sel', type: 'circle', source: 'ov-cities', filter: ['==', ['get', 'id'], '—'],
        paint: { 'circle-radius': radius(CITY_STOPS, 4), 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': p.ring, 'circle-stroke-width': 2.5,
          'circle-stroke-opacity': ['interpolate', ['linear'], ['zoom'], 4.6, 0, 5.3, 1, 11, 1, 11.8, 0] } },
      { id: 'ov-pin-glow', type: 'circle', source: 'ov-pins', layout: { 'circle-sort-key': ['get', 'sort'] },
        paint: { 'circle-radius': radius(PIN_STOPS, 2, 1.8), 'circle-color': ['get', 'c'], 'circle-blur': 1, 'circle-opacity': 0 } },
      { id: 'ov-pin-circle', type: 'circle', source: 'ov-pins', layout: { 'circle-sort-key': ['get', 'sort'] },
        paint: { 'circle-radius': radius(PIN_STOPS), 'circle-color': ['get', 'c'], 'circle-stroke-color': p.pointStroke, 'circle-stroke-width': 1.5, 'circle-opacity': 0 } },
      { id: 'ov-pin-sel', type: 'circle', source: 'ov-pins', filter: ['==', ['get', 'pin'], '—'],
        paint: { 'circle-radius': radius(PIN_STOPS, 4), 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': p.ring, 'circle-stroke-width': 2.5,
          'circle-stroke-opacity': ['interpolate', ['linear'], ['zoom'], 6.6, 0, 7.8, 1] } },
    ] as LayerSpecification[],
  };

  const sources: StyleSpecification['sources'] = {
    'ov-mask': { type: 'geojson', data: geo.mask },
    'ov-outline': { type: 'geojson', data: geo.outline },
    'ov-states': { type: 'geojson', data: empty },
    'ov-districts': { type: 'geojson', data: geo.districts as GeoJSON.FeatureCollection },
    'ov-cities': { type: 'geojson', data: empty },
    'ov-pins': { type: 'geojson', data: empty },
  };
  const layers: LayerSpecification[] = [
    { id: 'bg', type: 'background', paint: { 'background-color': streets ? p.land : p.bg } },
  ];
  if (streets) {
    sources.omt = { type: 'vector', url: `${OFM}/planet`, attribution: '<a href="https://openfreemap.org" target="_blank" rel="noreferrer">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank" rel="noreferrer">OpenMapTiles</a> © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>' };
    sources.relief = { type: 'raster-dem', tiles: [TERRAIN], encoding: 'terrarium', tileSize: 256, maxzoom: 12, attribution: 'Relief: Mapzen terrain tiles (AWS Open Data)' };
    layers.push(st.under[0], st.under[1]);
    layers.push({ id: 'bm-relief', type: 'hillshade', source: 'relief',
      paint: { 'hillshade-shadow-color': p.shadow, 'hillshade-highlight-color': p.highlight, 'hillshade-accent-color': p.accent,
        'hillshade-exaggeration': dark ? 0.55 : 0.4, 'hillshade-illumination-direction': 315 } });
    layers.push(...st.under.slice(2));
  }
  layers.push(...ours.under, ...st.over, ...ours.lines, ...st.labels, ...ours.points);
  return {
    version: 8,
    glyphs: `${OFM}/fonts/{fontstack}/{range}.pbf`,
    sources,
    layers,
  };
}

/** Our layers (the ones the page restyles when you pick a state / city / PIN). */
export const OUR_LAYER_IDS = ['ov-mask', 'ov-state-fill', 'ov-district-line', 'ov-state-line', 'ov-india-glow', 'ov-india-line', 'ov-state-hover', 'ov-state-sel',
  'ov-city-glow', 'ov-city-circle', 'ov-city-sel', 'ov-pin-glow', 'ov-pin-circle', 'ov-pin-sel'];
