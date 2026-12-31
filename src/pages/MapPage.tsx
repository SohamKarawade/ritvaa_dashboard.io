import { useEffect, useMemo, useRef, useState } from 'react';
import { isOnlineOnly } from '@/lib/access';
import maplibregl, { type GeoJSONSource, type ExpressionSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { AlertTriangle, ChevronRight, Globe2, Layers, Loader2, MapPin, Maximize2, RotateCcw, Store, X } from 'lucide-react';
import type { Filters } from '@/lib/types';
import { SegmentedToggle } from '@/components/SegmentedToggle';
import { formatCurrency, formatNumber } from '@/lib/format';
import { useExportTable } from '@/lib/excelExport';
import {
  boundsAround, buildModel, buildRecords, loadMapGeo,
  ONLINE_ONLY, STORE_ONLY, type Agg, type CityNode, type GeoRec, type LngLat, type MapGeo, type MapMetricKey, type MapModel, type MapSource, type PinNode,
} from '@/lib/mapData';
import { buildMapStyle, LOOK, palette } from '@/lib/mapStyle';

interface MapPageProps {
  filters: Filters;
  theme: 'dark' | 'light';
  /** Store bills loaded (they join the online orders when Source is All / Store) */
  storeReady: boolean;
  storeLoading: boolean;
  onOpenOrder?: (id: string) => void;
}

interface Sel { state?: string; city?: string; pin?: string }
type Level = 'india' | 'state' | 'city' | 'pin';

// ---- look ----
const METRIC_LABEL: Record<MapMetricKey, string> = {
  orders: 'Orders', revenue: 'Revenue', customers: 'Customers',
  rto: 'RTO', cancelled: 'Cancelled', returns: 'Store returns', exchange: 'Return & replace',
};
const MAIN_METRICS: MapMetricKey[] = ['orders', 'revenue', 'customers'];
const RISK_METRICS: MapMetricKey[] = ['rto', 'cancelled', 'returns', 'exchange'];
/** What the ₹ value of a count measure is */
const VALUE_NOTE: Partial<Record<MapMetricKey, string>> = {
  rto: 'order value', cancelled: 'order value', returns: 'returned', exchange: 'returned',
};

function hexRgb(h: string): number[] {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function ramp(stops: string[], t: number): string {
  const x = Math.max(0, Math.min(1, t)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  const f = x - i;
  const a = hexRgb(stops[i]), b = hexRgb(stops[i + 1]);
  const c = a.map((v, j) => Math.round(v + (b[j] - v) * f));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const rampOf = (m: MapMetricKey, _dark?: boolean) => LOOK[m].fill;
/** Contrast colour of the circles / PIN points, t = 0 (small) .. 1 (biggest) */
const pointColor = (m: MapMetricKey, t: number) => ramp(LOOK[m].point, t);
/** Is a fill colour light (dark text reads on it)? */
function isLightFill(c: string, dark: boolean): boolean {
  if (c.startsWith('rgba(')) return !dark;
  const n = c.startsWith('#') ? hexRgb(c) : (c.match(/\d+/g) ?? []).slice(0, 3).map(Number);
  if (n.length < 3) return !dark;
  const lin = (v: number) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(n[0]) + 0.7152 * lin(n[1]) + 0.0722 * lin(n[2]) > 0.36;
}
/** "12 · ₹1.2L" for the count measures that carry a value */
const withValue = (a: Agg, m: MapMetricKey) => (VALUE_NOTE[m] ? `${formatNumber(a.metric(m))} · ${formatCurrency(a.value(m), true)}` : fmt(m, a.metric(m)));

const fmt = (m: MapMetricKey, v: number, compact = true) => (m === 'revenue' ? formatCurrency(v, compact) : formatNumber(v));
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const readPrefs = (): { metric?: MapMetricKey; source?: MapSource; streets?: boolean } => {
  try { return JSON.parse(localStorage.getItem('ritvaa-map-prefs') || '{}') || {}; } catch { return {}; }
};

export function MapPage({ filters, theme, storeReady, storeLoading, onOpenOrder }: MapPageProps) {
  const dark = theme === 'dark';
  const prefs = useMemo(readPrefs, []);
  const [geo, setGeo] = useState<MapGeo | null>(null);
  const [geoError, setGeoError] = useState('');
  const [metric, setMetric] = useState<MapMetricKey>(prefs.metric ?? 'orders');
  const [source, setSource] = useState<MapSource>(isOnlineOnly() ? 'online' : prefs.source ?? 'all');
  const [streets, setStreets] = useState<boolean>(prefs.streets ?? true);
  const [baseFailed, setBaseFailed] = useState(false);
  const [sel, setSel] = useState<Sel>({});
  const [hoverKey, setHoverKey] = useState<string | null>(null);
  const [styleTick, setStyleTick] = useState(0);

  useEffect(() => {
    try { localStorage.setItem('ritvaa-map-prefs', JSON.stringify({ metric, source, streets })); } catch { /* ignore */ }
  }, [metric, source, streets]);

  useEffect(() => {
    let live = true;
    loadMapGeo().then((g) => live && setGeo(g)).catch((e) => live && setGeoError(e instanceof Error ? e.message : 'Could not load the map'));
    return () => { live = false; };
  }, []);

  // ---- data ----
  const model = useMemo<MapModel | null>(() => (geo ? buildModel(geo, buildRecords(geo, filters, source, storeReady)) : null), [geo, filters, source, storeReady]);

  // A selection that no longer exists after a filter change steps back a level
  useEffect(() => {
    if (!model) return;
    setSel((s) => {
      if (s.pin && !model.pins.has(s.pin)) return { state: s.state, city: s.city };
      if (s.city && !model.cities.has(s.city)) return { state: s.state };
      return s;
    });
  }, [model]);

  const level: Level = sel.pin ? 'pin' : sel.city ? 'city' : sel.state ? 'state' : 'india';
  const scope: Agg | null = !model ? null
    : sel.pin ? model.pins.get(sel.pin)?.agg ?? null
      : sel.city ? model.cities.get(sel.city)?.agg ?? null
        : sel.state ? model.states.get(sel.state) ?? null
          : model.total;

  // ---- GeoJSON for the layers ----
  const layerData = useMemo(() => {
    if (!geo || !model) return null;
    const stops = rampOf(metric, dark);
    const pal = palette(dark);
    let maxState = 0;
    for (const a of model.states.values()) maxState = Math.max(maxState, a.metric(metric));
    const states = {
      type: 'FeatureCollection' as const,
      features: geo.states.features.map((f) => {
        const v = model.states.get(f.properties.s)?.metric(metric) ?? 0;
        return { ...f, properties: { s: f.properties.s, v, c: v > 0 && maxState > 0 ? ramp(stops, 0.12 + 0.88 * Math.sqrt(v / maxState)) : pal.empty } };
      }),
    };
    // City bubbles: sized against the biggest city in view (the picked state, or all of India)
    const cityList = [...model.cities.values()].filter((c) => c.lngLat && c.agg.recs.length);
    const inScope = (c: CityNode) => !sel.state || c.state === sel.state;
    const maxCity = Math.max(1, ...cityList.filter(inScope).map((c) => c.agg.metric(metric)));
    const cities = {
      type: 'FeatureCollection' as const,
      features: cityList.map((c) => {
        const v = c.agg.metric(metric);
        const t = Math.sqrt(Math.min(1, v / maxCity));
        return {
          type: 'Feature' as const, id: undefined,
          geometry: { type: 'Point' as const, coordinates: c.lngLat as LngLat },
          properties: { id: c.id, state: c.state, name: c.name, v, r: 5 + 17 * t, c: v > 0 ? pointColor(metric, t) : pal.muted },
        };
      }).sort((a, b) => b.properties.v - a.properties.v),
    };
    // PIN points: sized against the biggest PIN in view (picked city, state, or India)
    const pinList = [...model.pins.values()];
    const pinScope = (p: PinNode) => (sel.city ? p.cities.has(sel.city) : sel.state ? p.info.state === sel.state || p.states.has(sel.state) : true);
    const maxPin = Math.max(1, ...pinList.filter(pinScope).map((p) => p.agg.metric(metric)));
    const pins = {
      type: 'FeatureCollection' as const,
      features: pinList.map((p) => {
        const v = p.agg.metric(metric);
        const t = Math.sqrt(Math.min(1, v / maxPin));
        return {
          type: 'Feature' as const,
          geometry: { type: 'Point' as const, coordinates: p.draw },
          properties: {
            pin: p.pin, v, r: 5 + 13 * t, c: v > 0 ? pointColor(metric, t) : pal.muted,
            state: p.info.state, city: p.cityId, cities: `|${[...p.cities.keys()].join('|')}|`, sort: -v,
          },
        };
      }),
    };
    return { states, cities, pins };
  }, [geo, model, metric, dark, sel.state, sel.city]);

  // ---- the map ----
  const boxRef = useRef<HTMLDivElement>(null);

  // Full screen: the map + its side list fill the whole screen; X / Esc closes
  const fullRef = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false);
  const openFull = () => {
    setFull(true);
    // real full screen where the browser allows it (hides the browser bars too);
    // otherwise the map still covers the whole window
    fullRef.current?.requestFullscreen?.().catch(() => {});
  };
  const closeFull = () => {
    setFull(false);
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  };
  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeFull(); };
    // browser's own Esc / exit leaves full screen -> close ours too
    const onChange = () => { if (!document.fullscreenElement) setFull(false); };
    window.addEventListener('keydown', onKey);
    document.addEventListener('fullscreenchange', onChange);
    return () => { window.removeEventListener('keydown', onKey); document.removeEventListener('fullscreenchange', onChange); };
  }, [full]);
  useEffect(() => () => { if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {}); }, []);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const popupRef = useRef<maplibregl.Popup | null>(null);
  const latest = useRef({ geo, model, sel, metric, dark, streets, baseFailed });
  latest.current = { geo, model, sel, metric, dark, streets, baseFailed };

  const padding = () => {
    const w = boxRef.current?.clientWidth ?? 800;
    const p = Math.max(24, Math.min(70, w * 0.06));
    return { top: p + 34, bottom: p, left: p, right: p };
  };

  // Camera moves (smooth flights between the four levels)
  const flyToSel = (s: Sel, instant = false) => {
    const map = mapRef.current, g = latest.current.geo, m = latest.current.model;
    if (!map || !g) return;
    const duration = instant ? 0 : 1300;
    if (s.pin && m?.pins.get(s.pin)) {
      const p = m.pins.get(s.pin)!;
      map.flyTo({ center: p.draw, zoom: Math.max(map.getZoom(), 13.2), duration: instant ? 0 : 1100, essential: true, curve: 1.3 });
      return;
    }
    if (s.city && m?.cities.get(s.city)) {
      const c = m.cities.get(s.city)!;
      const b = cityBounds(c, m);
      if (b) { map.fitBounds(b, { padding: padding(), maxZoom: 12.6, duration, essential: true }); return; }
    }
    if (s.state && g.stateInfo.get(s.state)) {
      const info = g.stateInfo.get(s.state)!;
      map.fitBounds(info.bbox, { padding: padding(), maxZoom: info.area < 0.5 ? 10 : 8.5, duration, essential: true });
      return;
    }
    map.fitBounds(g.india, { padding: padding(), duration, essential: true });
  };

  // Opening / closing full screen changes the map's size: re-frame what's picked
  const firstFull = useRef(true);
  useEffect(() => {
    if (firstFull.current) { firstFull.current = false; return; }
    const t = setTimeout(() => { mapRef.current?.resize(); flyToSel(sel); }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [full]);

  const choose = (s: Sel) => {
    setSel(s);
    popupRef.current?.remove();
    flyToSel(s);
  };
  const chooseRef = useRef(choose);
  chooseRef.current = choose;

  // Which style is on the map (street map on / off, dark / light)
  const styleKey = useRef('');

  // Create the map once the boundaries are in
  useEffect(() => {
    if (!geo || !boxRef.current || mapRef.current) return;
    const { dark: d, streets: st } = latest.current;
    const map = new maplibregl.Map({
      container: boxRef.current,
      style: buildMapStyle(geo, d, st),
      bounds: geo.india,
      fitBoundsOptions: { padding: 40 },
      minZoom: 3.2,
      maxZoom: 17,
      maxBounds: [[52, -2], [112, 42]],
      dragRotate: false,
      pitchWithRotate: false,
      renderWorldCopies: false,
      attributionControl: false,
      fadeDuration: 250,
    });
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
    map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: 'Boundaries © <a href="https://github.com/datameet/maps" target="_blank" rel="noreferrer">DataMeet</a> · PIN locations: India Post directory' }), 'bottom-left');
    // credits folded into the small (i) button
    const foldCredits = () => map.getContainer().querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');
    map.once('load', foldCredits);
    window.setTimeout(foldCredits, 1500);
    mapRef.current = map;
    popupRef.current = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 12, className: 'ritvaa-map-tip', maxWidth: '260px' });

    // Street map that can't be reached (no internet): our layers still show; a note says so
    styleKey.current = `${st}-${d}`;
    map.on('error', (e) => {
      const ev = e as { error?: Error & { url?: string }; sourceId?: string };
      const msg = `${ev.error?.message ?? ''} ${ev.error?.url ?? ''}`;
      if (ev.sourceId === 'omt' || /openfreemap/i.test(msg)) setBaseFailed(true);
      else if (msg.trim() && ev.sourceId !== 'relief') console.debug('[map]', msg);
    });
    map.on('sourcedata', (e) => { if (e.sourceId === 'omt' && e.isSourceLoaded && latest.current.baseFailed) setBaseFailed(false); });
    map.on('style.load', () => setStyleTick((t) => t + 1));

    // Hover: tooltip + outline
    const hitLayers = () => {
      const z = map.getZoom();
      return [...(z >= 7.4 ? ['ov-pin-circle'] : []), ...(z >= 4.9 && z < 11.6 ? ['ov-city-circle'] : []), 'ov-state-fill'].filter((l) => map.getLayer(l));
    };
    const hit = (pt: maplibregl.Point) => {
      const layers = hitLayers();
      if (!layers.length) return null;
      const feats = map.queryRenderedFeatures([[pt.x - 6, pt.y - 6], [pt.x + 6, pt.y + 6]], { layers });
      for (const layer of layers) {
        const f = feats.filter((x) => x.layer.id === layer);
        if (!f.length) continue;
        if (layer === 'ov-state-fill') return { layer, f: f[0] };
        // nearest point to the cursor
        let best = f[0], bd = Infinity;
        for (const x of f) {
          const g = x.geometry as GeoJSON.Point;
          const q = map.project(g.coordinates as LngLat);
          const dd = (q.x - pt.x) ** 2 + (q.y - pt.y) ** 2;
          if (dd < bd) { bd = dd; best = x; }
        }
        return { layer, f: best };
      }
      return null;
    };
    map.on('mousemove', (e) => {
      const h = hit(e.point);
      const m = latest.current.model;
      map.getCanvas().style.cursor = h ? 'pointer' : '';
      if (!h || !m) { popupRef.current?.remove(); setHoverKey(null); return; }
      const p = h.f.properties as Record<string, string>;
      let title = '', sub = '', agg: Agg | undefined;
      if (h.layer === 'ov-pin-circle') {
        const n = m.pins.get(p.pin); agg = n?.agg;
        title = `PIN ${p.pin}`; sub = n ? [n.info.areas.split(',')[0], n.info.district].filter(Boolean).join(' · ') : '';
        setHoverKey(`pin:${p.pin}`);
      } else if (h.layer === 'ov-city-circle') {
        const n = m.cities.get(p.id); agg = n?.agg;
        title = p.name; sub = p.state;
        setHoverKey(`city:${p.id}`);
      } else {
        agg = m.states.get(p.s); title = p.s;
        setHoverKey(`state:${p.s}`);
      }
      const risk = (label: string, n: number, v: number) =>
        n ? `<div class="t-row"><span>${label}</span><b>${formatNumber(n)} · ${formatCurrency(v, true)}</b></div>` : '';
      const rows = agg
        ? `<div class="t-row"><span>Orders</span><b>${formatNumber(agg.orders)}</b></div>
           <div class="t-row"><span>Revenue</span><b>${formatCurrency(agg.revenue)}</b></div>
           <div class="t-row"><span>Customers</span><b>${formatNumber(agg.customers)}</b></div>
           ${risk('RTO', agg.rto, agg.rtoValue)}${risk('Cancelled', agg.cancelled, agg.cancelledValue)}
           ${risk('Store returns', agg.returns, agg.returnsValue)}${risk('Return &amp; replace', agg.exchange, agg.exchangeValue)}`
        : '<div class="t-none">No orders</div>';
      popupRef.current!.setLngLat(e.lngLat).setHTML(`<div class="t-title">${esc(title)}</div>${sub ? `<div class="t-sub">${esc(sub)}</div>` : ''}${rows}`).addTo(map);
    });
    map.getCanvas().addEventListener('mouseleave', () => { popupRef.current?.remove(); setHoverKey(null); });
    map.on('movestart', () => popupRef.current?.remove());
    map.on('click', (e) => {
      const h = hit(e.point);
      const m = latest.current.model, s = latest.current.sel;
      if (!h || !m) return;
      const p = h.f.properties as Record<string, string>;
      if (h.layer === 'ov-pin-circle') {
        const n = m.pins.get(p.pin);
        const cityId = s.city && n?.cities.has(s.city) ? s.city : n?.cityId || undefined;
        chooseRef.current({ state: cityId ? m.cities.get(cityId)?.state : n?.info.state, city: cityId, pin: p.pin });
      } else if (h.layer === 'ov-city-circle') {
        chooseRef.current({ state: p.state, city: p.id });
      } else if (p.s !== s.state) {
        // (a click inside the open state keeps its city / PIN)
        chooseRef.current({ state: p.s });
      }
    });

    return () => {
      popupRef.current?.remove();
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geo]);

  // Street map on / off, light / dark
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const key = `${streets}-${dark}`;
    if (!geo || styleKey.current === key) return;
    styleKey.current = key;
    map.setStyle(buildMapStyle(geo, dark, streets), { diff: false });
  }, [dark, streets, geo]);

  // Keep the map the size of its box
  useEffect(() => {
    const el = boxRef.current, map = mapRef.current;
    if (!el || !map) return;
    const ro = new ResizeObserver(() => map.resize());
    ro.observe(el);
    return () => ro.disconnect();
  }, [geo]);

  // Data into the layers
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !layerData || !map.getSource('ov-states')) return;
    (map.getSource('ov-states') as GeoJSONSource).setData(layerData.states as GeoJSON.FeatureCollection);
    (map.getSource('ov-cities') as GeoJSONSource).setData(layerData.cities as GeoJSON.FeatureCollection);
    (map.getSource('ov-pins') as GeoJSONSource).setData(layerData.pins as GeoJSON.FeatureCollection);
  }, [layerData, styleTick]);

  // Selection / hover styling
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.getLayer('ov-state-fill')) return;
    const stSel = sel.state ?? '';
    const inState: ExpressionSpecification | boolean = stSel ? ['==', ['get', 's'], stSel] : true;
    // Strong colour for all of India; zoomed in, the colour turns into a light tint so the streets show
    // A state picked: it turns into a soft tint (its city bubbles and streets take over), the others dim
    map.setPaintProperty('ov-state-fill', 'fill-opacity', stSel ? [
      'interpolate', ['linear'], ['zoom'],
      3, ['case', inState, 0.24, 0.42],
      7.5, ['case', inState, 0.16, 0.32],
      9.5, ['case', inState, 0.08, 0.2],
      11.5, ['case', inState, 0.03, 0.12],
    ] : ['interpolate', ['linear'], ['zoom'], 3, 0.92, 5.5, 0.8, 7.5, 0.4, 9.5, 0.1, 11.5, 0.03]);
    map.setFilter('ov-district-line', ['==', ['get', 's'], stSel || '—']);
    map.setFilter('ov-state-sel', ['==', ['get', 's'], stSel || '—']);
    map.setPaintProperty('ov-state-sel', 'line-color', LOOK[metric].main);
    map.setPaintProperty('ov-india-glow', 'line-color', LOOK[metric].main);
    const hoverState = hoverKey?.startsWith('state:') ? hoverKey.slice(6) : '—';
    map.setFilter('ov-state-hover', ['==', ['get', 's'], hoverState]);

    const cityIn: ExpressionSpecification | boolean = stSel ? ['==', ['get', 'state'], stSel] : true;
    // With a city open its PIN points take over: the city bubbles step back
    const [cOn, cOff] = sel.city ? [0.22, 0.15] : [0.95, 0.3];
    map.setPaintProperty('ov-city-circle', 'circle-opacity', ['interpolate', ['linear'], ['zoom'], 4.6, 0, 5.3, ['case', cityIn, cOn, cOff], 10.4, ['case', cityIn, cOn, cOff], 11.6, 0]);
    map.setPaintProperty('ov-city-circle', 'circle-stroke-opacity', ['interpolate', ['linear'], ['zoom'], 4.6, 0, 5.3, ['case', cityIn, Math.min(1, cOn + 0.05), cOff], 10.4, ['case', cityIn, Math.min(1, cOn + 0.05), cOff], 11.6, 0]);
    map.setPaintProperty('ov-city-glow', 'circle-opacity', ['interpolate', ['linear'], ['zoom'], 4.6, 0, 5.3, ['case', cityIn, cOn * 0.45, 0], 10.4, ['case', cityIn, cOn * 0.45, 0], 11.6, 0]);
    map.setFilter('ov-city-sel', ['==', ['get', 'id'], hoverKey?.startsWith('city:') ? hoverKey.slice(5) : '—']);

    const pinIn: ExpressionSpecification | boolean = sel.city ? ['in', `|${sel.city}|`, ['get', 'cities']] : stSel ? ['==', ['get', 'state'], stSel] : true;
    map.setPaintProperty('ov-pin-circle', 'circle-opacity', ['interpolate', ['linear'], ['zoom'], 6.6, 0, 7.8, ['case', pinIn, 0.95, 0.28]]);
    map.setPaintProperty('ov-pin-circle', 'circle-stroke-opacity', ['interpolate', ['linear'], ['zoom'], 6.6, 0, 7.8, ['case', pinIn, 1, 0.28]]);
    map.setPaintProperty('ov-pin-glow', 'circle-opacity', ['interpolate', ['linear'], ['zoom'], 6.6, 0, 7.8, ['case', pinIn, 0.45, 0]]);
    map.setFilter('ov-pin-sel', ['==', ['get', 'pin'], sel.pin ?? (hoverKey?.startsWith('pin:') ? hoverKey.slice(4) : '—')]);
  }, [sel, hoverKey, styleTick, metric]);

  // ---- labels (crisp HTML, decluttered) ----
  useMapLabels(mapRef, geo, model, layerData, metric, sel, dark, styleTick, (s) => chooseRef.current(s));

  // ---- side panel lists ----
  const list = useMemo(() => {
    if (!model) return [] as ListRow[];
    if (level === 'india') {
      return [...model.states].map(([name, a]) => ({ key: name, name, sub: '', agg: a, go: { state: name } as Sel }))
        .filter((r) => r.agg.recs.length).sort((a, b) => b.agg.metric(metric) - a.agg.metric(metric) || b.agg.recs.length - a.agg.recs.length);
    }
    if (level === 'state') {
      return [...model.cities.values()].filter((c) => c.state === sel.state)
        .map((c) => ({ key: c.id, name: c.name, sub: c.pins.size ? `${c.pins.size} PIN code${c.pins.size === 1 ? '' : 's'}` : 'no PIN code', agg: c.agg, go: { state: c.state, city: c.id } as Sel }))
        .sort((a, b) => b.agg.metric(metric) - a.agg.metric(metric) || b.agg.recs.length - a.agg.recs.length);
    }
    const city = sel.city ? model.cities.get(sel.city) : undefined;
    if (!city) return [];
    return [...city.pins].map((pin) => model.pins.get(pin)).filter((p): p is PinNode => !!p)
      .map((p) => ({ key: p.pin, name: p.pin, sub: p.info.areas.split(',').slice(0, 2).join(', ') || p.info.district, agg: p.agg, go: { state: city.state, city: city.id, pin: p.pin } as Sel, approx: p.info.approx }))
      .sort((a, b) => b.agg.metric(metric) - a.agg.metric(metric) || a.name.localeCompare(b.name));
  }, [model, level, sel.state, sel.city, metric]);

  const listTitle = level === 'india' ? 'States' : level === 'state' ? `Cities in ${sel.state}` : `PIN codes in ${model?.cities.get(sel.city ?? '')?.name ?? ''}`;
  useExportTable(model ? list.map((r) => ({
    [level === 'india' ? 'State' : level === 'state' ? 'City' : 'PIN code']: r.name,
    ...(level === 'state' || level === 'india' ? {} : { Area: r.sub }),
    Orders: r.agg.orders, Revenue: Math.round(r.agg.revenue), Customers: r.agg.customers,
    'Avg order': Math.round(r.agg.aov), Online: r.agg.online, Store: r.agg.store,
    RTO: r.agg.rto, 'RTO value': Math.round(r.agg.rtoValue),
    Cancelled: r.agg.cancelled, 'Cancelled value': Math.round(r.agg.cancelledValue),
    'Store returns': r.agg.returns, 'Returned value': Math.round(r.agg.returnsValue),
    'Return & replace': r.agg.exchange, 'Return & replace – returned value': Math.round(r.agg.exchangeValue),
  })) : null, { title: `Map – ${listTitle}`, fallbackTitle: 'Map' });

  const crumbs: { label: string; go: Sel }[] = [{ label: 'India', go: {} }];
  if (sel.state) crumbs.push({ label: sel.state, go: { state: sel.state } });
  if (sel.city && model?.cities.get(sel.city)) crumbs.push({ label: model.cities.get(sel.city)!.name, go: { state: sel.state, city: sel.city } });
  if (sel.pin) crumbs.push({ label: sel.pin, go: sel });

  const scopeName = level === 'india' ? 'All of India' : crumbs[crumbs.length - 1].label;
  const unplaced = model ? model.issues : null;

  return (
    <div className="px-3 py-4 sm:px-6 sm:py-6 space-y-4">
      {/* Heading + controls */}
      <div className="flex flex-wrap items-end justify-between gap-3 animate-fade-in-up">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-ink-900 dark:text-white flex items-center gap-2">
            <Globe2 className="h-6 w-6 text-brand-500" /> Map
          </h1>
          <p className="text-xs sm:text-sm text-ink-500 dark:text-white/55 mt-0.5">
            India → state → city → PIN code · click to zoom in, use the path above the map to go back
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <MetricPicker value={metric} onChange={setMetric} groups={[MAIN_METRICS, RISK_METRICS]} />
          {!isOnlineOnly() && <SegmentedToggle value={source} onChange={(v) => setSource(v as MapSource)} options={[['all', 'All'], ['online', 'Online'], ['store', 'Store']]} />}
          <button
            onClick={() => setStreets((s) => !s)}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium transition-colors ${streets
              ? 'bg-brand-500/15 text-brand-700 dark:text-brand-200' : 'bg-ink-100 dark:bg-white/5 text-ink-600 dark:text-white/60'}`}
            title="Show streets, towns and areas under the data"
          >
            <Layers className="h-3.5 w-3.5" /> Streets {streets ? 'on' : 'off'}
          </button>
        </div>
      </div>

      {/* Numbers for what's on screen */}
      {scope && (
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2 sm:gap-3 animate-fade-in-up">
          <Tile label="Showing" value={scopeName} sub={level === 'india' ? `${model?.states.size ?? 0} states / UTs with orders` : level === 'pin' ? 'PIN code' : level === 'city' ? 'City' : 'State'} />
          <Tile label="Orders" value={formatNumber(scope.orders)} sub={source === 'all' ? `${formatNumber(scope.online)} online · ${formatNumber(scope.store)} store` : undefined} />
          <Tile label="Revenue" value={formatCurrency(scope.revenue, true)} sub={formatCurrency(scope.revenue)} />
          <Tile label="Customers" value={formatNumber(scope.customers)} />
          <Tile label="Avg order value" value={formatCurrency(scope.aov, true)} sub="revenue ÷ orders" />
          <Tile label={level === 'india' ? 'PIN codes' : level === 'state' ? 'Cities' : level === 'city' ? 'PIN codes' : 'Cities typed'}
            value={formatNumber(level === 'india' ? model!.pins.size : level === 'state' ? list.length : level === 'city' ? list.length : model!.pins.get(sel.pin!)?.cities.size ?? 0)}
            sub={level === 'india' ? 'with orders' : undefined} />
        </div>
      )}
      {scope && (
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-2 sm:gap-3 animate-fade-in-up">
          {RISK_METRICS.map((m) => (
            <RiskTile key={m} m={m} agg={scope} active={metric === m} onClick={() => setMetric(m)}
              off={(source === 'store' && ONLINE_ONLY.includes(m)) || (source === 'online' && STORE_ONLY.includes(m))} />
          ))}
        </div>
      )}

      <div
        ref={fullRef}
        className={full
          ? 'fixed inset-0 z-[100] grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] lg:grid-rows-[minmax(0,1fr)] gap-3 overflow-y-auto lg:overflow-hidden bg-ink-100 dark:bg-[#050a16] p-2 sm:p-3'
          : 'grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] gap-4'}
      >
        {/* Map */}
        <div className={`glass-card rounded-2xl p-2 relative ${full ? 'lg:h-full' : 'animate-fade-in-up'}`}>
          <div className={`relative overflow-hidden rounded-xl ${full ? 'h-[86vh] lg:h-full' : 'h-[62vh] lg:h-[calc(100vh-300px)] min-h-[460px] lg:min-h-[560px]'}`}>
            <div className="absolute inset-0" style={{ background: palette(dark).bg }}>
              <div ref={boxRef} className="h-full w-full" />
            </div>
            {/* Path: India › State › City › PIN */}
            <nav className="absolute left-2 top-2 z-10 flex max-w-[calc(100%-3.75rem)] flex-wrap items-center gap-0.5 rounded-xl bg-white/90 dark:bg-slate-900/85 px-1.5 py-1 text-xs shadow-lg backdrop-blur" aria-label="Map level">
              {crumbs.map((c, i) => (
                <span key={i} className="flex items-center">
                  {i > 0 && <ChevronRight className="h-3.5 w-3.5 text-ink-400 dark:text-white/35" />}
                  <button
                    onClick={() => choose(c.go)}
                    className={`rounded-lg px-2 py-1 font-medium transition-colors ${i === crumbs.length - 1
                      ? 'text-ink-900 dark:text-white bg-ink-100 dark:bg-white/10' : 'text-brand-600 dark:text-brand-300 hover:bg-brand-500/10'}`}
                  >
                    {c.label}
                  </button>
                </span>
              ))}
              {level !== 'india' && (
                <button onClick={() => choose({})} className="ml-1 rounded-lg p-1 text-ink-500 dark:text-white/50 hover:bg-ink-100 dark:hover:bg-white/10" title="Back to all of India">
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              )}
            </nav>
            {/* Full screen / close */}
            <button
              onClick={full ? closeFull : openFull}
              className={`absolute right-2 top-2 z-20 inline-flex h-9 w-9 items-center justify-center rounded-xl shadow-lg backdrop-blur transition-colors ${full
                ? 'bg-rose-500 text-white hover:bg-rose-600' : 'bg-white/90 dark:bg-slate-900/85 text-ink-700 dark:text-white/80 hover:bg-white dark:hover:bg-slate-800'}`}
              title={full ? 'Close full screen (Esc)' : 'Full screen'}
              aria-label={full ? 'Close full screen' : 'Full screen'}
            >
              {full ? <X className="h-5 w-5" /> : <Maximize2 className="h-4 w-4" />}
            </button>
            {/* Legend */}
            {layerData && <Legend metric={metric} model={model} level={level} sel={sel} dark={dark} />}
            {(!geo || !model) && (
              <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 text-center">
                {geoError ? (
                  <><AlertTriangle className="h-8 w-8 text-rose-500" /><p className="text-sm text-ink-700 dark:text-white/70">{geoError}</p></>
                ) : (
                  <><Loader2 className="h-8 w-8 animate-spin text-brand-500" /><p className="text-sm text-ink-600 dark:text-white/60">Loading the map of India…</p></>
                )}
              </div>
            )}
            {((source === 'store' && ONLINE_ONLY.includes(metric)) || (source === 'online' && STORE_ONLY.includes(metric))) && (
              <div className="absolute left-1/2 top-14 z-10 -translate-x-1/2 rounded-lg bg-white/90 dark:bg-slate-900/85 px-3 py-1.5 text-[11px] text-ink-700 dark:text-white/75 shadow-lg backdrop-blur">
                {METRIC_LABEL[metric]} {ONLINE_ONLY.includes(metric) ? 'is from online orders' : 'is from store bills'} — switch to All or {ONLINE_ONLY.includes(metric) ? 'Online' : 'Store'} to see it
              </div>
            )}
            {streets && baseFailed && (
              <div className="absolute right-2 top-12 sm:right-14 sm:top-2 z-10 rounded-lg bg-amber-500/15 px-2 py-1 text-[11px] text-amber-700 dark:text-amber-300 backdrop-blur">
                Street map not reachable (no internet?) — showing the outline map
              </div>
            )}
          </div>
        </div>

        {/* Side panel */}
        <div className={`glass-card rounded-2xl p-4 flex flex-col min-h-0 ${full ? 'lg:h-full' : 'lg:h-[calc(100vh-284px)] lg:min-h-[576px] animate-fade-in-up'}`}>
          {level === 'pin' && model && sel.pin && model.pins.get(sel.pin) ? (
            <PinDetail node={model.pins.get(sel.pin)!} model={model} metric={metric} onOpenOrder={onOpenOrder} onBack={() => choose({ state: sel.state, city: sel.city })} />
          ) : (
            <>
              <div className="flex items-baseline justify-between gap-2 mb-3">
                <h3 className="text-sm font-semibold text-ink-900 dark:text-white truncate">{listTitle}</h3>
                <span className="text-[11px] text-ink-500 dark:text-white/45 shrink-0">by {METRIC_LABEL[metric].toLowerCase()}</span>
              </div>
              <RankList rows={list} metric={metric} dark={dark} onPick={choose} onHover={(k) => setHoverKey(k ? (level === 'india' ? `state:${k}` : level === 'state' ? `city:${k}` : `pin:${k}`) : null)} />
              {level === 'city' && sel.city && model && (() => {
                const c = model.cities.get(sel.city);
                const noPin = c ? c.agg.recs.filter((r) => !r.pin && r.counted).length : 0;
                return noPin ? <p className="mt-2 text-[11px] text-ink-500 dark:text-white/45">{formatNumber(noPin)} order{noPin === 1 ? '' : 's'} from this city have no PIN code, so they aren't on the map as points.</p> : null;
              })()}
            </>
          )}
          {unplaced && level === 'india' && (
            <div className="mt-3 border-t border-ink-200/60 dark:border-white/10 pt-3 space-y-1 text-[11px] text-ink-500 dark:text-white/45">
              {source !== 'online' && storeLoading && <p className="flex items-center gap-1"><Loader2 className="h-3 w-3 animate-spin" /> Loading store bills…</p>}
              {unplaced.noPin > 0 && <p>{formatNumber(unplaced.noPin)} order{unplaced.noPin === 1 ? '' : 's'} without a PIN code (shown by state / city only)</p>}
              {unplaced.badPin > 0 && <p>{formatNumber(unplaced.badPin)} with a PIN code that isn't 6 digits</p>}
              {unplaced.approxPin > 0 && <p>{formatNumber(unplaced.approxPin)} at a PIN code placed approximately (marked ≈)</p>}
              {unplaced.atStore > 0 && <p className="flex items-start gap-1"><Store className="h-3 w-3 mt-0.5 shrink-0" />{formatNumber(unplaced.atStore)} store bill{unplaced.atStore === 1 ? '' : 's'} with no customer address — counted at the store's town. Add a Pincode column to the store sheet to place them.</p>}
              {unplaced.noState > 0 && <p>{formatNumber(unplaced.noState)} with no state, city or PIN that could be placed</p>}
              {source !== 'store' && (filters.channel !== 'All' || filters.paymentMode !== 'All' || filters.deliveryPartner !== 'All' || filters.status !== 'All') && source === 'all' && (
                <p>Channel / payment / courier / status filters apply to online orders only.</p>
              )}
            </div>
          )}
        </div>
      </div>
      <MapTipStyles />
    </div>
  );
}

// ---------------------------------------------------------------------------

function cityBounds(c: CityNode, m: MapModel): [number, number, number, number] | null {
  const pts: LngLat[] = [];
  if (c.lngLat) pts.push(c.lngLat);
  const centre = c.lngLat;
  for (const pin of c.pins) {
    const p = m.pins.get(pin);
    if (!p) continue;
    // PINs typed with this city but far away (typos) don't stretch the view
    if (centre && (Math.abs(p.draw[0] - centre[0]) > 0.7 || Math.abs(p.draw[1] - centre[1]) > 0.7)) continue;
    pts.push(p.draw);
  }
  return boundsAround(pts, 0.05);
}

// ---------------------------------------------------------------------------
// Labels: HTML chips that stay sharp at any zoom; overlapping ones are hidden
// (the biggest number wins).
// ---------------------------------------------------------------------------

interface Lbl { el: HTMLDivElement; inner: HTMLDivElement; marker: maplibregl.Marker; at: LngLat; prio: number; minZ: number; maxZ: number; r: (z: number) => number; w: number; h: number; on: boolean }

// Short names for long states / UTs on the map (the lists use the full name)
const SHORT: Record<string, string> = {
  'Dadra and Nagar Haveli and Daman and Diu': 'DNH & DD',
  'Andaman and Nicobar Islands': 'Andaman & Nicobar',
  'Jammu and Kashmir': 'Jammu & Kashmir',
};

function useMapLabels(
  mapRef: React.MutableRefObject<maplibregl.Map | null>, geo: MapGeo | null, model: MapModel | null,
  layerData: {
    states: { features: { properties: { s: string; c: string } }[] };
    cities: { features: { properties: { id: string; r: number; c: string } }[] };
    pins: { features: { properties: { pin: string; r: number; c: string } }[] };
  } | null,
  metric: MapMetricKey, sel: Sel, dark: boolean, styleTick: number, pick: (s: Sel) => void,
) {
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !geo || !model || !layerData) return;
    const labels: Lbl[] = [];
    const cityR = new Map(layerData.cities.features.map((f) => [f.properties.id, f.properties.r]));
    const pinR = new Map(layerData.pins.features.map((f) => [f.properties.pin, f.properties.r]));
    const cityC = new Map(layerData.cities.features.map((f) => [f.properties.id, f.properties.c]));
    const pinC = new Map(layerData.pins.features.map((f) => [f.properties.pin, f.properties.c]));
    const stateC = new Map(layerData.states.features.map((f) => [f.properties.s, f.properties.c]));
    // Pill: colour dot (same as the bubble), name, number
    const pill = (dot: string | undefined, name: string, value: string) =>
      `<span class="pill"><i style="background:${dot ?? '#94a3b8'}"></i><b>${name}</b><em>${value}</em></span>`;
    const interp = (z: number, stops: [number, number][]) => {
      if (z <= stops[0][0]) return stops[0][1];
      for (let i = 1; i < stops.length; i++) if (z <= stops[i][0]) {
        const [z0, v0] = stops[i - 1], [z1, v1] = stops[i];
        return v0 + ((v1 - v0) * (z - z0)) / (z1 - z0);
      }
      return stops[stops.length - 1][1];
    };
    const add = (at: LngLat, html: string, prio: number, minZ: number, maxZ: number, r: (z: number) => number, go: Sel, cls: string) => {
      // The marker owns the outer element (and its opacity); we fade the inner one
      const el = document.createElement('div');
      el.style.pointerEvents = 'none';
      const inner = document.createElement('div');
      inner.className = `ritvaa-map-label ${cls}`;
      inner.innerHTML = html;
      inner.style.opacity = '0';
      inner.style.pointerEvents = 'none';
      inner.addEventListener('click', (e) => { e.stopPropagation(); pick(go); });
      el.appendChild(inner);
      const marker = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat(at).addTo(map);
      labels.push({ el, inner, marker, at, prio, minZ, maxZ, r, w: 0, h: 0, on: false });
    };
    const val = (a: Agg) => fmt(metric, a.metric(metric));

    // States (whole-India view)
    for (const [name, info] of geo.stateInfo) {
      const a = model.states.get(name);
      const v = a?.metric(metric) ?? 0;
      if (sel.state === name) continue;
      const html = `<span class="n">${esc(SHORT[name] ?? name)}</span>${v > 0 ? `<span class="v">${val(a!)}</span>` : ''}`;
      // dark text on light shading, white text on deep shading (like the Overview map)
      const tone = isLightFill(stateC.get(name) ?? '', dark) ? ' on-light' : '';
      add(info.label, html, 1e12 + v * 1e3 + info.area, 0, sel.state ? 0 : 6.4, () => -10, { state: name }, a && a.recs.length ? `is-state${tone}` : 'is-state is-empty');
    }
    // Cities of the open state
    if (sel.state) {
      for (const c of model.cities.values()) {
        if (c.state !== sel.state || !c.lngLat || !c.agg.recs.length) continue;
        const r = cityR.get(c.id) ?? 6;
        const v = c.agg.metric(metric);
        add(c.lngLat, pill(cityC.get(c.id), esc(c.name), val(c.agg)), sel.city ? v : 1e9 + v, 5, 11.6,
          (z) => interp(z, [[4.5, r * 0.5], [7, r], [11, r * 1.15]]), { state: c.state, city: c.id }, c.id === sel.city ? 'is-city is-sel' : 'is-city');
      }
    }
    // PIN codes of the open city (or state)
    if (sel.state) {
      const city = sel.city ? model.cities.get(sel.city) : undefined;
      const pins = city ? [...city.pins] : [...model.pins.values()].filter((p) => p.info.state === sel.state).sort((a, b) => b.agg.metric(metric) - a.agg.metric(metric)).slice(0, 250).map((p) => p.pin);
      for (const pin of pins) {
        const p = model.pins.get(pin);
        if (!p) continue;
        const r = pinR.get(pin) ?? 6;
        const v = p.agg.metric(metric);
        add(p.draw, pill(pinC.get(pin), `${p.info.approx ? '≈' : ''}${pin}`, val(p.agg)), 1e6 + v, 9.6, 30,
          (z) => interp(z, [[7, r * 0.45], [11, r], [15, r * 1.35]]),
          { state: city?.state ?? sel.state, city: city?.id ?? (p.cityId || undefined), pin }, pin === sel.pin ? 'is-pin is-sel' : 'is-pin');
      }
    }
    labels.sort((a, b) => b.prio - a.prio);

    let raf = 0;
    const layout = () => {
      raf = 0;
      const z = map.getZoom();
      const W = map.getContainer().clientWidth, H = map.getContainer().clientHeight;
      const taken: [number, number, number, number][] = [];
      for (const l of labels) {
        let show = z >= l.minZ && z < l.maxZ;
        if (show && !l.w) { l.w = l.inner.offsetWidth; l.h = l.inner.offsetHeight; }
        if (show && l.w) {
          const rp = l.r(z);
          const off = rp >= 0 ? -(rp + 3) : (l.h / 2);
          const p = map.project(l.at);
          const box: [number, number, number, number] = [p.x - l.w / 2 - 2, p.y + off - l.h - 2, p.x + l.w / 2 + 2, p.y + off + 2];
          show = box[2] > 0 && box[0] < W && box[3] > 0 && box[1] < H && !taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1]);
          if (show) { taken.push(box); l.marker.setOffset([0, off]); }
        }
        if (show !== l.on) {
          l.on = show;
          l.inner.style.opacity = show ? '1' : '0';
          l.inner.style.pointerEvents = show ? 'auto' : 'none';
        }
      }
    };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(layout); };
    layout();
    map.on('move', schedule);
    map.on('resize', schedule);
    return () => {
      map.off('move', schedule);
      map.off('resize', schedule);
      if (raf) cancelAnimationFrame(raf);
      for (const l of labels) l.marker.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geo, model, layerData, metric, sel.state, sel.city, sel.pin, dark, styleTick]);
}

// ---------------------------------------------------------------------------
// Panel pieces
// ---------------------------------------------------------------------------

interface ListRow { key: string; name: string; sub: string; agg: Agg; go: Sel; approx?: number }

function RankList({ rows, metric, dark, onPick, onHover }: { rows: ListRow[]; metric: MapMetricKey; dark: boolean; onPick: (s: Sel) => void; onHover: (key: string | null) => void }) {
  const max = Math.max(1, ...rows.map((r) => r.agg.metric(metric)));
  if (!rows.length) return <p className="text-xs text-ink-500 dark:text-white/45 py-6 text-center">Nothing here for these filters.</p>;
  return (
    <div className="flex-1 min-h-0 overflow-y-auto scrollbar-thin -mx-1 pr-1 max-h-[60vh] lg:max-h-none">
      {rows.map((r, i) => {
        const v = r.agg.metric(metric);
        return (
          <button
            key={r.key}
            onClick={() => onPick(r.go)}
            onMouseEnter={() => onHover(r.key)}
            onMouseLeave={() => onHover(null)}
            className="group w-full text-left rounded-lg px-2 py-1.5 hover:bg-ink-100/80 dark:hover:bg-white/5 transition-colors"
          >
            <div className="flex items-baseline gap-2">
              <span className="w-5 shrink-0 text-[10px] tabular-nums text-ink-400 dark:text-white/35">{i + 1}</span>
              <span className="min-w-0 flex-1 truncate text-xs font-medium text-ink-800 dark:text-white/90">
                {r.approx ? <span title="Location approximate">≈ </span> : null}{r.name}
              </span>
              <span className="text-xs font-semibold tabular-nums text-ink-900 dark:text-white">{withValue(r.agg, metric)}</span>
            </div>
            <div className="ml-7 mt-1 h-1.5 rounded-full bg-ink-100 dark:bg-white/5 overflow-hidden">
              <div className="h-full rounded-full transition-all duration-500" style={{ width: `${Math.max(2, (v / max) * 100)}%`, background: ramp(rampOf(metric, dark), 0.4 + 0.6 * Math.sqrt(v / max)) }} />
            </div>
            {r.sub && <p className="ml-7 mt-0.5 truncate text-[10px] text-ink-500 dark:text-white/40">{r.sub}</p>}
          </button>
        );
      })}
    </div>
  );
}

const APPROX_NOTE: Record<number, string> = {
  1: "Approximate location: the PIN directory's point for this code lies outside its state, so it's shown at its district's centre.",
  2: 'Not in the PIN directory (new code?) — shown at the nearest PIN code of the same postal district.',
  3: "Not in the PIN directory (new code?) — shown at its city's location.",
};

function PinDetail({ node, model, metric, onOpenOrder, onBack }: { node: PinNode; model: MapModel; metric: MapMetricKey; onOpenOrder?: (id: string) => void; onBack: () => void }) {
  const a = node.agg;
  const statuses = new Map<string, number>();
  for (const r of a.recs) statuses.set(r.status, (statuses.get(r.status) ?? 0) + 1);
  const st = [...statuses].sort((x, y) => y[1] - x[1]);
  const maxSt = Math.max(1, ...st.map((s) => s[1]));
  const typedStates = [...node.states.keys()].filter((s) => s !== node.info.state && node.info.state);
  const cats = new Map<string, number>();
  for (const r of a.recs) if (r.category && r.counted) cats.set(r.category, (cats.get(r.category) ?? 0) + 1);
  const recent = [...a.recs].sort((x, y) => (x.date < y.date ? 1 : -1)).slice(0, 60);
  const areas = node.info.areas.split(',').map((s) => s.trim()).filter(Boolean);
  const [allAreas, setAllAreas] = useState(false);
  return (
    <div className="flex-1 min-h-0 overflow-y-auto scrollbar-thin -mx-1 px-1">
      <button onClick={onBack} className="text-[11px] text-brand-600 dark:text-brand-300 hover:underline mb-2">← PIN codes of this city</button>
      <div className="flex items-start gap-2">
        <div className="rounded-xl p-2 bg-gradient-to-br from-brand-500 to-accent-500"><MapPin className="h-4 w-4 text-white" /></div>
        <div className="min-w-0">
          <h3 className="font-display text-lg font-bold text-ink-900 dark:text-white leading-tight tabular-nums">PIN {node.pin}</h3>
          <p className="text-xs text-ink-500 dark:text-white/55">{[node.info.district, node.info.state].filter(Boolean).join(', ')}</p>
        </div>
      </div>
      {areas.length > 0 && (
        <p className="mt-2 text-[11px] leading-relaxed text-ink-600 dark:text-white/60">
          <span className="font-medium text-ink-700 dark:text-white/75">Areas: </span>
          {(allAreas ? areas : areas.slice(0, 6)).join(', ')}
          {areas.length > 6 && <button className="ml-1 text-brand-600 dark:text-brand-300" onClick={() => setAllAreas((v) => !v)}>{allAreas ? 'less' : `+${areas.length - 6} more`}</button>}
        </p>
      )}
      {node.info.approx > 0 && <p className="mt-2 rounded-lg bg-amber-500/10 px-2 py-1.5 text-[11px] text-amber-700 dark:text-amber-300">≈ {APPROX_NOTE[node.info.approx]}</p>}
      {typedStates.length > 0 && (
        <p className="mt-2 rounded-lg bg-rose-500/10 px-2 py-1.5 text-[11px] text-rose-700 dark:text-rose-300">
          Some orders say {typedStates.join(', ')}, but this PIN code belongs to {node.info.state}. Check the address on those orders.
        </p>
      )}

      <div className="mt-3 grid grid-cols-2 gap-2">
        <Mini label="Orders" value={formatNumber(a.orders)} hi={metric === 'orders'} />
        <Mini label="Revenue" value={formatCurrency(a.revenue)} hi={metric === 'revenue'} />
        <Mini label="Customers" value={formatNumber(a.customers)} hi={metric === 'customers'} />
        <Mini label="Avg order value" value={formatCurrency(a.aov)} />
        <Mini label="Online" value={`${formatNumber(a.online)} · ${formatCurrency(a.onlineRev, true)}`} />
        <Mini label="Store" value={`${formatNumber(a.store)} · ${formatCurrency(a.storeRev, true)}`} />
        <Mini label="RTO" value={`${formatNumber(a.rto)} · ${formatCurrency(a.rtoValue, true)}`} hi={metric === 'rto'} tone="rto" />
        <Mini label="Cancelled" value={`${formatNumber(a.cancelled)} · ${formatCurrency(a.cancelledValue, true)}`} hi={metric === 'cancelled'} tone="cancelled" />
        <Mini label="Store returns" value={`${formatNumber(a.returns)} · ${formatCurrency(a.returnsValue, true)}`} hi={metric === 'returns'} tone="returns" />
        <Mini label="Return & replace" value={`${formatNumber(a.exchange)} · ${formatCurrency(a.exchangeValue, true)}`} hi={metric === 'exchange'} tone="exchange" />
      </div>
      {(a.rto + a.cancelled + a.returns + a.exchange) > 0 && (
        <p className="mt-1.5 text-[10px] text-ink-500 dark:text-white/40">
          RTO / cancelled: count · order value. Store returns, return &amp; replace: bills · value of the pieces returned
          {a.exchange > 0 ? ` (return & replace kept ${formatCurrency(a.exchangeKept, true)} sold)` : ''}.
        </p>
      )}

      {st.length > 0 && (
        <div className="mt-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-500 dark:text-white/45 mb-1">Status</p>
          {st.map(([s, n]) => (
            <div key={s} className="flex items-center gap-2 py-0.5 text-xs">
              <span className="w-24 shrink-0 truncate text-ink-700 dark:text-white/75">{s}</span>
              <div className="flex-1 h-1.5 rounded-full bg-ink-100 dark:bg-white/5 overflow-hidden"><div className="h-full rounded-full bg-brand-500" style={{ width: `${(n / maxSt) * 100}%` }} /></div>
              <span className="w-8 text-right tabular-nums text-ink-900 dark:text-white">{n}</span>
            </div>
          ))}
        </div>
      )}
      {cats.size > 0 && (
        <p className="mt-3 text-[11px] text-ink-600 dark:text-white/60">
          <span className="font-semibold text-ink-700 dark:text-white/75">Categories: </span>
          {[...cats].sort((x, y) => y[1] - x[1]).map(([c, n]) => `${c} (${n})`).join(', ')}
        </p>
      )}
      {node.cities.size > 0 && (
        <p className="mt-1 text-[11px] text-ink-600 dark:text-white/60">
          <span className="font-semibold text-ink-700 dark:text-white/75">City on the orders: </span>
          {[...node.cities].sort((x, y) => y[1] - x[1]).map(([id, n]) => `${model.cities.get(id)?.name ?? id.split('|')[1]} (${n})`).join(', ')}
        </p>
      )}

      <p className="mt-3 text-[11px] font-semibold uppercase tracking-wide text-ink-500 dark:text-white/45 mb-1">Orders ({formatNumber(a.recs.length)})</p>
      <div className="divide-y divide-ink-200/60 dark:divide-white/5">
        {recent.map((r) => <OrderRow key={`${r.src}${r.id}`} r={r} onOpenOrder={onOpenOrder} />)}
      </div>
      {a.recs.length > recent.length && <p className="mt-1 text-[10px] text-ink-500 dark:text-white/40">Newest {recent.length} shown · Export (top bar) has the list</p>}
    </div>
  );
}

function OrderRow({ r, onOpenOrder }: { r: GeoRec; onOpenOrder?: (id: string) => void }) {
  const can = r.src === 'online' && !!onOpenOrder;
  const dim = !r.counted;
  return (
    <button
      disabled={!can}
      onClick={() => can && onOpenOrder!(r.id)}
      className={`w-full text-left py-1.5 px-1 rounded ${can ? 'hover:bg-ink-100/80 dark:hover:bg-white/5' : 'cursor-default'} ${dim ? 'opacity-60' : ''}`}
      title={can ? 'Open this order' : undefined}
    >
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="truncate font-medium text-ink-800 dark:text-white/90">{r.customer || '—'}</span>
        <span className="tabular-nums font-semibold text-ink-900 dark:text-white">{formatCurrency(r.value)}</span>
      </div>
      <div className="flex items-baseline justify-between gap-2 text-[10px] text-ink-500 dark:text-white/45">
        <span className="truncate">{r.src === 'store' ? 'Store' : 'Online'} · {r.id} · {r.date.split('-').reverse().join('-')}</span>
        <span>{r.status}</span>
      </div>
    </button>
  );
}

function Mini({ label, value, hi, tone }: { label: string; value: string; hi?: boolean; tone?: MapMetricKey }) {
  return (
    <div className={`rounded-xl px-2.5 py-2 ${hi ? 'bg-brand-500/10 ring-1 ring-brand-500/30' : 'bg-ink-100/70 dark:bg-white/5'}`}
      style={hi && tone ? { background: `${LOOK[tone].main}1f`, boxShadow: `inset 0 0 0 1px ${LOOK[tone].main}66` } : undefined}>
      <p className="text-[10px] uppercase tracking-wide text-ink-500 dark:text-white/45 flex items-center gap-1">
        {tone && <span className="inline-block h-1.5 w-1.5 rounded-full" style={{ background: LOOK[tone].main }} />}{label}</p>
      <p className="text-sm font-semibold tabular-nums text-ink-900 dark:text-white truncate">{value}</p>
    </div>
  );
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="glass-card rounded-2xl px-3.5 py-3">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-500 dark:text-white/45">{label}</p>
      <p className="mt-0.5 font-display text-lg font-bold text-ink-900 dark:text-white truncate" title={value}>{value}</p>
      {sub && <p className="text-[10px] text-ink-500 dark:text-white/45 truncate">{sub}</p>}
    </div>
  );
}

function RiskTile({ m, agg, active, off, onClick }: { m: MapMetricKey; agg: Agg; active: boolean; off: boolean; onClick: () => void }) {
  const L = LOOK[m];
  return (
    <button onClick={onClick} title={`Show ${METRIC_LABEL[m]} on the map`}
      className={`glass-card rounded-2xl px-3.5 py-3 text-left transition-all hover:-translate-y-0.5 ${off ? 'opacity-50' : ''}`}
      style={active ? { boxShadow: `0 0 0 1.5px ${L.main}, 0 8px 24px -10px ${L.main}` } : undefined}>
      <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-ink-500 dark:text-white/45">
        <span className="inline-block h-2 w-2 rounded-full" style={{ background: L.main }} />{METRIC_LABEL[m]}
        <span className="ml-auto normal-case tracking-normal font-normal text-ink-400 dark:text-white/35">{ONLINE_ONLY.includes(m) ? 'online' : 'store'}</span>
      </p>
      <p className="mt-0.5 font-display text-lg font-bold text-ink-900 dark:text-white">{formatNumber(agg.metric(m))}</p>
      <p className="text-[10px] text-ink-500 dark:text-white/45 truncate">{formatCurrency(agg.value(m))} {VALUE_NOTE[m]}</p>
    </button>
  );
}

function MetricPicker({ value, onChange, groups }: { value: MapMetricKey; onChange: (m: MapMetricKey) => void; groups: MapMetricKey[][] }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {groups.map((g, gi) => (
        <div key={gi} className="inline-flex flex-wrap rounded-xl bg-ink-100 dark:bg-white/5 p-1 text-xs font-medium">
          {g.map((m) => {
            const on = value === m;
            return (
              <button key={m} onClick={() => onChange(m)}
                className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 transition-all ${on ? 'text-white shadow' : 'text-ink-600 dark:text-white/60 hover:text-ink-900 dark:hover:text-white'}`}
                style={on ? { background: `linear-gradient(135deg, ${LOOK[m].main}, ${LOOK[m].fill[6]})` } : undefined}>
                {!on && <span className="inline-block h-1.5 w-1.5 rounded-full" style={{ background: LOOK[m].main }} />}
                {METRIC_LABEL[m]}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function Legend({ metric, model, level, sel, dark }: { metric: MapMetricKey; model: MapModel | null; level: Level; sel: Sel; dark: boolean }) {
  if (!model) return null;
  let max = 0;
  if (level === 'india') for (const a of model.states.values()) max = Math.max(max, a.metric(metric));
  else if (level === 'state') for (const c of model.cities.values()) { if (c.state === sel.state) max = Math.max(max, c.agg.metric(metric)); }
  else { const c = model.cities.get(sel.city ?? ''); if (c) for (const p of c.pins) max = Math.max(max, model.pins.get(p)?.agg.metric(metric) ?? 0); }
  const what = level === 'india' ? 'State' : level === 'state' ? 'City bubble' : 'PIN point';
  const stops = level === 'india' ? rampOf(metric, dark) : LOOK[metric].point;
  return (
    <div className="absolute left-2 bottom-8 z-10 rounded-xl bg-white/90 dark:bg-slate-900/85 px-3 py-2 shadow-lg backdrop-blur text-[10px] text-ink-600 dark:text-white/60">
      <p className="font-semibold text-ink-800 dark:text-white/85 mb-1">{what} · {METRIC_LABEL[metric]}</p>
      <div className="h-2 w-40 rounded-full" style={{ background: `linear-gradient(90deg, ${[0, 0.35, 0.7, 1].map((t) => ramp(stops, level === 'india' ? 0.12 + 0.88 * t : t)).join(',')})` }} />
      <div className="mt-0.5 flex justify-between tabular-nums"><span>{level === 'india' ? '0' : 'small'}</span><span>{fmt(metric, max)}</span></div>
      {level !== 'india' && <p className="mt-0.5">{level === 'state' ? 'Bigger bubble = more' : 'Bigger point = more'} · <span className="inline-block h-2 w-2 rounded-full align-middle" style={{ boxShadow: `0 0 0 1.5px ${dark ? '#ffffff' : '#0f172a'}` }} /> picked</p>}
    </div>
  );
}

function MapTipStyles() {
  return (
    <style>{`
      .ritvaa-map-tip .maplibregl-popup-content { background: rgba(255,255,255,.96); color: #0f172a; border-radius: 12px; padding: 8px 10px; box-shadow: 0 10px 30px -10px rgba(15,23,42,.35); font: 12px/1.35 Inter, system-ui, sans-serif; min-width: 150px; }
      .dark .ritvaa-map-tip .maplibregl-popup-content { background: rgba(15,23,42,.95); color: #f8fafc; box-shadow: 0 10px 30px -10px rgba(0,0,0,.7); border: 1px solid rgba(255,255,255,.08); }
      .ritvaa-map-tip .maplibregl-popup-tip { display: none; }
      .ritvaa-map-tip .t-title { font-weight: 700; font-size: 13px; }
      .ritvaa-map-tip .t-sub { color: #64748b; font-size: 11px; margin-bottom: 4px; }
      .dark .ritvaa-map-tip .t-sub { color: #94a3b8; }
      .ritvaa-map-tip .t-row { display: flex; justify-content: space-between; gap: 16px; }
      .ritvaa-map-tip .t-row span { color: #64748b; } .dark .ritvaa-map-tip .t-row span { color: #94a3b8; }
      .ritvaa-map-tip .t-none { color: #94a3b8; }
      .ritvaa-map-label { display: flex; flex-direction: column; align-items: center; white-space: nowrap; cursor: pointer; transition: opacity .25s ease; font-family: Inter, system-ui, sans-serif; line-height: 1.15; text-align: center; }
      .ritvaa-map-label .n { font-size: 11px; font-weight: 650; color: #ffffff; text-shadow: 0 0 3px #0e2140, 0 0 3px #0e2140, 0 0 6px rgba(14,33,64,.85); letter-spacing: .01em; }
      .ritvaa-map-label .v { font-size: 10px; font-weight: 600; color: #e3f1fa; text-shadow: 0 0 3px #0e2140, 0 0 3px #0e2140; font-variant-numeric: tabular-nums; }
      .dark .ritvaa-map-label .n { color: #f8fafc; text-shadow: 0 0 3px #020617, 0 0 3px #020617, 0 0 6px #020617; }
      .dark .ritvaa-map-label .v { color: #cbd5e1; text-shadow: 0 0 3px #020617, 0 0 3px #020617; }
      .ritvaa-map-label.is-state .n { font-size: 11.5px; }
      .ritvaa-map-label.on-light .n, .dark .ritvaa-map-label.on-light .n { color: #0f172a; text-shadow: 0 0 3px #fff, 0 0 3px #fff, 0 0 6px rgba(255,255,255,.9); }
      .ritvaa-map-label.on-light .v, .dark .ritvaa-map-label.on-light .v { color: #334155; text-shadow: 0 0 3px #fff, 0 0 3px #fff; }
      .ritvaa-map-label.is-empty .n { font-weight: 500; color: #64748b; font-size: 10px; text-shadow: 0 0 3px #fff, 0 0 3px #fff, 0 0 6px #fff; }
      .dark .ritvaa-map-label.is-empty .n { color: #64748b; text-shadow: 0 0 3px #020617, 0 0 3px #020617; }
      .ritvaa-map-label .pill { display: inline-flex; align-items: center; gap: 5px; padding: 3px 8px 3px 6px; border-radius: 999px;
        background: rgba(255,255,255,.92); box-shadow: 0 4px 14px -4px rgba(15,23,42,.35), 0 0 0 1px rgba(15,23,42,.06); backdrop-filter: blur(6px); }
      .dark .ritvaa-map-label .pill { background: rgba(10,16,32,.86); box-shadow: 0 6px 18px -6px rgba(0,0,0,.8), 0 0 0 1px rgba(255,255,255,.09); }
      .ritvaa-map-label .pill i { width: 8px; height: 8px; border-radius: 99px; box-shadow: 0 0 0 1.5px rgba(255,255,255,.9); }
      .ritvaa-map-label .pill b { font-size: 11px; font-weight: 650; color: #0f172a; }
      .ritvaa-map-label .pill em { font-style: normal; font-size: 10.5px; font-weight: 700; color: #475569; font-variant-numeric: tabular-nums; }
      .dark .ritvaa-map-label .pill b { color: #f8fafc; } .dark .ritvaa-map-label .pill em { color: #cbd5e1; }
      .ritvaa-map-label.is-pin .pill b { font-variant-numeric: tabular-nums; font-size: 10.5px; }
      .ritvaa-map-label:hover .pill { transform: translateY(-1px); box-shadow: 0 8px 20px -6px rgba(124,58,237,.55), 0 0 0 1px rgba(124,58,237,.4); }
      .ritvaa-map-label .pill { transition: transform .15s ease, box-shadow .15s ease; }
      .ritvaa-map-label.is-sel .pill { box-shadow: 0 0 0 2px #0f172a, 0 6px 18px -6px rgba(15,23,42,.5); }
      .dark .ritvaa-map-label.is-sel .pill { box-shadow: 0 0 0 2px #ffffff, 0 6px 18px -6px rgba(255,255,255,.4); }
      .ritvaa-map-label.is-state .n { font-size: 12px; font-weight: 700; letter-spacing: .02em; }
      .maplibregl-ctrl-group { border-radius: 10px !important; overflow: hidden; }
      .dark .maplibregl-ctrl-group { background: #0f172a; } .dark .maplibregl-ctrl-group button { filter: invert(1) hue-rotate(180deg); }
      .dark .maplibregl-ctrl-attrib { background: rgba(15,23,42,.8); color: #94a3b8; } .dark .maplibregl-ctrl-attrib a { color: #cbd5e1; }
    `}</style>
  );
}

export default MapPage;
