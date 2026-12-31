import { useEffect, useMemo, useRef, useState } from 'react';
import { round, useExportTable } from '@/lib/excelExport';
import { ArrowLeft, Crown, MapPin, Navigation } from 'lucide-react';
import { chartClickHandler } from '@/lib/clickIntent';
import { formatCurrency, formatNumber } from '@/lib/format';
import {
  canonState, loadDetail, loadStates, locateCity, normKey, titleCase,
  type DetailData, type StatesData,
} from '@/lib/geo';

// ---------------------------------------------------------------------------
//  Types
// ---------------------------------------------------------------------------

export type RampName = 'violet' | 'emerald' | 'rose' | 'amber' | 'cyan';

export interface MapMetric {
  key: string;
  /** "Orders" */
  label: string;
  /** "Most orders" — the highlight tile. */
  topLabel: string;
  format: 'number' | 'currency';
  ramp: RampName;
  /** Also show it as a rate of `base` (e.g. RTO % of all orders). */
  rate?: boolean;
}

/** One order / bill. `v` lines up with `metrics`; `base` is what rates are taken of (1 per order). */
export interface MapRow {
  state: string;
  city: string;
  pincode?: string;
  v: number[];
  base: number;
}

interface IndiaMapProps {
  rows: MapRow[];
  metrics: MapMetric[];
  /** The dashboard's state / city filter — the map zooms to that state. */
  selectedState?: string;
  selectedCity?: string;
  onSelectState: (state: string) => void;
  onOpenState?: (state: string) => void;
  onSelectCity: (city: string, state: string) => void;
  onOpenCity?: (city: string, state: string) => void;
  /** Back to the whole of India (clears the state / city filter). */
  onBack: () => void;
  /** What one row is called, for rates: "orders" / "bills". */
  baseLabel?: string;
  height?: number;
}

// ---------------------------------------------------------------------------
//  Colour ramps — one hue each, light -> dark (light mode). Dark mode runs the
//  same ramp the other way so bigger numbers glow brighter.
// ---------------------------------------------------------------------------

const RAMPS: Record<RampName, string[]> = {
  violet: ['#ede9fe', '#ddd6fe', '#c4b5fd', '#a78bfa', '#8b5cf6', '#7c3aed', '#6d28d9', '#4c1d95'],
  emerald: ['#d1fae5', '#a7f3d0', '#6ee7b7', '#34d399', '#10b981', '#059669', '#047857', '#064e3b'],
  rose: ['#ffe4e6', '#fecdd3', '#fda4af', '#fb7185', '#f43f5e', '#e11d48', '#be123c', '#881337'],
  amber: ['#fef3c7', '#fde68a', '#fcd34d', '#fbbf24', '#f59e0b', '#d97706', '#b45309', '#78350f'],
  cyan: ['#cffafe', '#a5f3fc', '#67e8f9', '#22d3ee', '#06b6d4', '#0891b2', '#0e7490', '#164e63'],
};
const MAIN: Record<RampName, string> = { violet: '#8b5cf6', emerald: '#10b981', rose: '#f43f5e', amber: '#f59e0b', cyan: '#06b6d4' };

function hexRgb(h: string): [number, number, number] {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rampColor(stops: string[], t: number): string {
  const x = Math.max(0, Math.min(1, t)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  const f = x - i;
  const a = hexRgb(stops[i]), b = hexRgb(stops[i + 1]);
  const c = a.map((v, j) => Math.round(v + (b[j] - v) * f));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}
function luminance(rgb: string): number {
  const m = rgb.match(/\d+/g);
  if (!m) return 1;
  const [r, g, b] = m.map((v) => {
    const c = Number(v) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function useIsDark(): boolean {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  useEffect(() => {
    const obs = new MutationObserver(() => setDark(document.documentElement.classList.contains('dark')));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);
  return dark;
}

const SHORT: Record<string, string> = {
  'Andaman and Nicobar Islands': 'Andaman & Nicobar',
  'Dadra and Nagar Haveli and Daman and Diu': 'DNH & DD',
  'Jammu and Kashmir': 'Jammu & Kashmir',
};
const short = (s: string) => SHORT[s] ?? s;

const easeOut = (t: number) => 1 - (1 - t) ** 3;

interface Agg { key: string; name: string; v: number[]; base: number }
interface CityAgg extends Agg { pins: string[]; pos: [number, number] | null }

type Hover = { kind: 'state' | 'city'; key: string } | null;

// ---------------------------------------------------------------------------

export function IndiaMap({
  rows, metrics, selectedState, selectedCity, onSelectState, onOpenState, onSelectCity, onOpenCity, onBack,
  baseLabel = 'orders', height: fullHeight = 600,
}: IndiaMapProps) {
  const dark = useIsDark();
  // Shorter map on phones / tablets so it isn't a tall empty box.
  const [vw, setVw] = useState(() => window.innerWidth);
  useEffect(() => {
    const on = () => setVw(window.innerWidth);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  const height = vw < 640 ? Math.min(fullHeight, 420) : vw < 1280 ? Math.min(fullHeight, 520) : fullHeight;
  const [geo, setGeo] = useState<StatesData | null>(null);
  const [detail, setDetail] = useState<DetailData | null>(null);
  const [mi, setMi] = useState(0);
  const [hover, setHover] = useState<Hover>(null);
  const metric = metrics[mi] ?? metrics[0];
  const zoomState = canonState(selectedState);
  const fmt = (v: number, m: MapMetric = metric) => (m.format === 'currency' ? formatCurrency(v, true) : formatNumber(v));

  // Map shapes: India now, districts + towns a moment later (or straight away when zooming).
  useEffect(() => {
    let alive = true;
    loadStates().then((g) => alive && setGeo(g));
    const t = setTimeout(() => loadDetail().then((d) => alive && setDetail(d)), 900);
    return () => { alive = false; clearTimeout(t); };
  }, []);
  useEffect(() => {
    if (zoomState && !detail) loadDetail().then(setDetail);
  }, [zoomState, detail]);

  // ---- numbers per state ----
  const { byState, unknown } = useMemo(() => {
    const m = new Map<string, Agg>();
    let unknown = 0;
    for (const r of rows) {
      const s = canonState(r.state);
      if (!s) { unknown += r.base; continue; }
      let a = m.get(s);
      if (!a) m.set(s, (a = { key: s, name: s, v: metrics.map(() => 0), base: 0 }));
      for (let i = 0; i < metrics.length; i++) a.v[i] += r.v[i] ?? 0;
      a.base += r.base;
    }
    return { byState: m, unknown };
  }, [rows, metrics]);

  // ---- numbers per city of the zoomed state ----
  const cityAggs = useMemo(() => {
    if (!zoomState) return [] as (Agg & { pins: string[]; spell: Map<string, number> })[];
    const m = new Map<string, Agg & { pins: string[]; spell: Map<string, number> }>();
    for (const r of rows) {
      if (canonState(r.state) !== zoomState) continue;
      const key = normKey(r.city) || '-';
      let a = m.get(key);
      if (!a) m.set(key, (a = { key, name: '', v: metrics.map(() => 0), base: 0, pins: [], spell: new Map() }));
      for (let i = 0; i < metrics.length; i++) a.v[i] += r.v[i] ?? 0;
      a.base += r.base;
      const raw = (r.city ?? '').trim();
      if (raw) a.spell.set(raw, (a.spell.get(raw) ?? 0) + 1);
      if (r.pincode && a.pins.length < 80) a.pins.push(r.pincode);
    }
    for (const a of m.values()) {
      const best = [...a.spell.entries()].sort((x, y) => y[1] - x[1])[0];
      a.name = best ? titleCase(best[0]) : 'City not given';
    }
    return [...m.values()];
  }, [rows, zoomState, metrics]);

  const cities: CityAgg[] = useMemo(
    () => cityAggs.map((c) => ({
      ...c,
      pos: detail && zoomState && c.key !== '-' ? locateCity(detail, zoomState, c.name, c.pins) : null,
    })),
    [cityAggs, detail, zoomState],
  );

  // Excel export: the states (or the cities of the zoomed state) with every measure
  const exportList = zoomState ? cityAggs : [...byState.values()];
  useExportTable([...exportList].sort((x, y) => y.base - x.base).map((g) => {
    const row: Record<string, string | number> = zoomState ? { State: zoomState, City: g.name } : { State: g.name };
    row[baseLabel.charAt(0).toUpperCase() + baseLabel.slice(1)] = g.base;
    metrics.forEach((m, i) => {
      row[m.label] = round(g.v[i]);
      if (m.rate) row[`${m.label} % of ${baseLabel}`] = round((g.v[i] / (g.base || 1)) * 100, 1);
    });
    return row;
  }), { chart: true });

  // ---- size of the map box ----
  const boxRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 800, h: height });
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      const { width, height: h } = e.contentRect;
      if (width > 0 && h > 0) setSize({ w: width, h });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ---- camera: whole of India, or the picked state ----
  const target = useMemo<[number, number, number, number]>(() => {
    if (!geo) return [0, 0, 1000, 1131];
    let [x0, y0, x1, y1] = [0, 0, geo.w, geo.h];
    const st = zoomState ? geo.states.find((s) => s.n === zoomState) : null;
    if (st) {
      [x0, y0, x1, y1] = st.bb;
      const pad = Math.max(x1 - x0, y1 - y0) * 0.1;
      x0 -= pad; y0 -= pad; x1 += pad; y1 += pad;
    }
    let w = x1 - x0, h = y1 - y0;
    const ar = size.w / size.h;
    const minW = geo.w / 28; // don't zoom closer than ~28x (tiny UTs)
    if (w < minW && h * ar < minW) {
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      w = minW; h = minW / ar; x0 = cx - w / 2; y0 = cy - h / 2;
    }
    if (w / h < ar) { const nw = h * ar; x0 -= (nw - w) / 2; w = nw; } else { const nh = w / ar; y0 -= (nh - h) / 2; h = nh; }
    return [x0, y0, w, h];
  }, [geo, zoomState, size]);

  const svgRef = useRef<SVGSVGElement>(null);
  const vbRef = useRef(target);
  const firstRef = useRef(true);
  const [zooming, setZooming] = useState(false);
  useEffect(() => {
    if (!geo) return;
    const svg = svgRef.current;
    const from = vbRef.current;
    const same = from.every((v, i) => Math.abs(v - target[i]) < 0.01);
    if (firstRef.current || same || !svg) {
      firstRef.current = false;
      vbRef.current = target;
      svg?.setAttribute('viewBox', target.join(' '));
      return;
    }
    const start = performance.now();
    const dur = 520;
    let raf = 0;
    setZooming(true);
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / dur);
      const e = easeOut(t);
      const next = from.map((v, i) => v + (target[i] - v) * e) as [number, number, number, number];
      vbRef.current = next;
      svg.setAttribute('viewBox', next.join(' '));
      if (t < 1) raf = requestAnimationFrame(tick);
      else setZooming(false);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); setZooming(false); };
  }, [target, geo]);

  const scale = size.w / target[2]; // screen px per map unit once the zoom has settled

  // ---- colours ----
  const stops = RAMPS[metric.ramp]; // light = low, dark = high (both themes)
  const maxState = Math.max(0, ...[...byState.values()].map((a) => a.v[mi]));
  const fillFor = (v: number) => (v > 0 && maxState > 0 ? rampColor(stops, 0.12 + 0.88 * Math.sqrt(v / maxState)) : dark ? 'rgba(255,255,255,0.06)' : '#eef1f6');
  const border = dark ? '#0b1120' : '#ffffff';
  const ink = dark ? '#ffffff' : '#0f172a';
  const halo = dark ? 'rgba(2,6,23,0.85)' : 'rgba(255,255,255,0.9)';

  // ---- side panel lists ----
  const level: Agg[] = zoomState ? cities : [...byState.values()];
  const levelTotal = level.reduce((s, a) => s + a.v[mi], 0);
  const ranked = [...level].filter((a) => a.v[mi] > 0).sort((a, b) => b.v[mi] - a.v[mi]);
  const rankMax = ranked[0]?.v[mi] ?? 0;
  const tops = metrics.map((m, i) => [...level].filter((a) => a.v[i] > 0).sort((a, b) => b.v[i] - a.v[i])[0] ?? null);
  const unplaced = zoomState && detail ? cities.filter((c) => !c.pos && c.base > 0 && c.key !== '-') : [];
  const noCity = zoomState ? cities.find((c) => c.key === '-')?.base ?? 0 : 0;

  // Small states / UTs in the top 10 get a callout label (max 4).
  const calloutStates = new Map<string, number>();
  if (geo) {
    for (const a of ranked.slice(0, 10)) {
      const s = geo.states.find((x) => x.n === a.key);
      if (s && (s.lw * scale < short(s.n).length * 5.6 + 6 || s.lh * scale < 28) && calloutStates.size < 4) calloutStates.set(s.n, calloutStates.size);
    }
  }

  // ---- city bubbles (zoomed) ----
  const maxCity = Math.max(0, ...cities.map((c) => c.v[mi]));
  const bubbles = cities
    .filter((c) => c.pos)
    .map((c) => {
      const v = c.v[mi];
      const rPx = v > 0 && maxCity > 0 ? 5 + 21 * Math.sqrt(v / maxCity) : 2.5;
      return { ...c, r: rPx / scale, rPx, v };
    })
    .sort((a, b) => b.v - a.v);
  const top3 = new Set(bubbles.filter((b) => b.v > 0).slice(0, 3).map((b) => b.key));
  // Nudge overlapping bubbles apart (on screen), keeping a thin line to the real spot.
  const bubbleSig = bubbles.map((b) => `${b.key}:${b.rPx.toFixed(1)}:${b.pos![0]},${b.pos![1]}`).join('|');
  const spots = useMemo(() => {
    const pts = bubbles.map((b) => ({ key: b.key, x: b.pos![0] * scale, y: b.pos![1] * scale, r: b.rPx + 2 }));
    for (let it = 0; it < 90; it++) {
      let moved = false;
      for (let i = 0; i < pts.length; i++) {
        for (let j = i + 1; j < pts.length; j++) {
          const a = pts[i], c = pts[j];
          let dx = c.x - a.x, dy = c.y - a.y;
          let d = Math.hypot(dx, dy);
          const min = a.r + c.r;
          if (d >= min) continue;
          if (d < 0.01) { const ang = (j * 2.399) % (Math.PI * 2); dx = Math.cos(ang); dy = Math.sin(ang); d = 1; }
          const gap = min - d, ux = dx / d, uy = dy / d, w = a.r + c.r;
          a.x -= ux * gap * (c.r / w); a.y -= uy * gap * (c.r / w);
          c.x += ux * gap * (a.r / w); c.y += uy * gap * (a.r / w);
          moved = true;
        }
      }
      if (!moved) break;
    }
    return new Map(pts.map((p) => [p.key, [p.x / scale, p.y / scale] as [number, number]]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bubbleSig, scale]);
  const spotOf = (b: { key: string; pos: [number, number] | null }) => spots.get(b.key) ?? b.pos!;
  // Labels for the biggest cities, skipping any that would overlap.
  const cityLabels = useMemo(() => {
    const placed: { x0: number; y0: number; x1: number; y1: number }[] = [];
    const out: { key: string; x: number; y: number; anchor: 'start' | 'end'; name: string; value: string }[] = [];
    const circles = bubbles.filter((b) => b.v > 0).map((b) => {
      const [x, y] = spotOf(b);
      return { key: b.key, x, y, r: (b.rPx + 1) / scale };
    });
    const hitsBubble = (box: { x0: number; y0: number; x1: number; y1: number }, own: string) =>
      circles.some((c) => c.key !== own && c.x + c.r > box.x0 && c.x - c.r < box.x1 && c.y + c.r > box.y0 && c.y - c.r < box.y1);
    for (const b of bubbles.filter((b) => b.v > 0).slice(0, 14)) {
      const [cx, cy] = spotOf(b);
      const wPx = Math.max(b.name.length * 7.2, 46) + 6;
      const hPx = 26;
      const boxes = (['start', 'end'] as const).map((side) => {
        const gap = (b.rPx + 5) / scale;
        const x = side === 'start' ? cx + gap : cx - gap;
        const bx0 = side === 'start' ? x : x - wPx / scale;
        return { side, x, box: { x0: bx0, y0: cy - hPx / 2 / scale, x1: bx0 + wPx / scale, y1: cy + hPx / 2 / scale } };
      });
      const free = (bx: { x0: number; y0: number; x1: number; y1: number }) =>
        !placed.some((p) => bx.x0 < p.x1 && bx.x1 > p.x0 && bx.y0 < p.y1 && bx.y1 > p.y0);
      // Best: a side clear of labels and other bubbles; else just clear of labels.
      const pick = boxes.find((o) => free(o.box) && !hitsBubble(o.box, b.key)) ?? boxes.find((o) => free(o.box));
      if (pick) {
        placed.push(pick.box);
        out.push({ key: b.key, x: pick.x, y: cy, anchor: pick.side, name: b.name, value: fmt(b.v) });
      }
      if (out.length >= 9) break;
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bubbles.map((b) => `${b.key}:${b.v}`).join('|'), scale, mi, spots]);

  // ---- tooltip content ----
  const hoverAgg: Agg | undefined = hover
    ? hover.kind === 'state'
      ? byState.get(hover.key) ?? { key: hover.key, name: hover.key, v: metrics.map(() => 0), base: 0 }
      : cities.find((c) => c.key === hover.key)
    : undefined;
  const totalsAll = metrics.map((_, i) => (hover?.kind === 'city' ? cities : [...byState.values()]).reduce((s, a) => s + a.v[i], 0));

  // Tooltip follows the mouse without re-drawing the map: only entering a new
  // state / city re-renders; the position is written straight to the tooltip.
  const tipRef = useRef<HTMLDivElement>(null);
  const tipPos = useRef({ x: 0, y: 0 });
  const placeTip = () => {
    const el = tipRef.current;
    if (!el) return;
    el.style.left = `${Math.min(tipPos.current.x + 16, size.w - 236)}px`;
    el.style.top = `${Math.max(8, Math.min(tipPos.current.y + 12, size.h - 190))}px`;
  };
  const moveTip = (kind: 'state' | 'city', key: string) => (e: React.MouseEvent) => {
    const r = boxRef.current?.getBoundingClientRect();
    if (!r) return;
    tipPos.current = { x: e.clientX - r.left, y: e.clientY - r.top };
    if (hover?.kind !== kind || hover.key !== key) setHover({ kind, key });
    else placeTip();
  };
  useEffect(placeTip);

  const stateClick = (name: string) =>
    chartClickHandler(0, { onSelect: () => onSelectState(name), onOpen: onOpenState ? () => onOpenState(name) : undefined });
  const cityClick = (name: string) =>
    chartClickHandler(0, {
      onSelect: () => onSelectCity(name, zoomState!),
      onOpen: onOpenCity ? () => onOpenCity(name, zoomState!) : undefined,
    });
  const keyActivate = (fn: (e: { detail: number }) => void) => (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn({ detail: 0 }); }
  };

  const zoomed = !!zoomState;
  const stateCount = [...byState.values()].filter((a) => a.base > 0).length;

  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
      {/* ================= MAP ================= */}
      <div
        ref={boxRef}
        className="relative overflow-hidden rounded-2xl border border-ink-200/70 dark:border-white/10"
        style={{
          height,
          background: dark
            ? 'radial-gradient(120% 90% at 30% 20%, rgba(139,92,246,0.10), transparent 60%), radial-gradient(90% 70% at 85% 90%, rgba(6,182,212,0.08), transparent 60%), rgba(2,6,23,0.35)'
            : 'radial-gradient(120% 90% at 30% 20%, rgba(139,92,246,0.07), transparent 60%), radial-gradient(90% 70% at 85% 90%, rgba(6,182,212,0.07), transparent 60%), #fbfcfe',
        }}
        onMouseLeave={() => setHover(null)}
      >
        {/* dotted backdrop */}
        <div
          className="pointer-events-none absolute inset-0 opacity-60"
          style={{
            backgroundImage: `radial-gradient(${dark ? 'rgba(255,255,255,0.07)' : 'rgba(15,23,42,0.07)'} 1px, transparent 1px)`,
            backgroundSize: '18px 18px',
          }}
        />

        {geo && (
          <svg
            ref={svgRef}
            className="relative h-full w-full select-none"
            viewBox={vbRef.current.join(' ')}
            preserveAspectRatio="xMidYMid meet"
            role="img"
            aria-label={zoomed ? `Map of ${zoomState} by city` : 'Map of India by state'}
          >
            {/* click on the sea = back to India */}
            <rect
              x={-5000} y={-5000} width={11000} height={11000}
              fill="transparent"
              onClick={() => zoomed && onBack()}
              style={{ cursor: zoomed ? 'zoom-out' : 'default' }}
            />

            {/* States */}
            <g>
              {geo.states.map((s) => {
                const a = byState.get(s.n);
                const isSel = zoomState === s.n;
                const fill = zoomed
                  ? isSel ? (dark ? 'rgba(255,255,255,0.05)' : '#ffffff') : dark ? 'rgba(255,255,255,0.035)' : '#e9edf3'
                  : fillFor(a?.v[mi] ?? 0);
                const click = stateClick(s.n);
                return (
                  <path
                    key={s.n}
                    d={s.d}
                    className="map-in"
                    role="button"
                    tabIndex={0}
                    aria-label={`${s.n}${a ? `: ${fmt(a.v[mi])} ${metric.label.toLowerCase()}` : ''}`}
                    stroke={border}
                    strokeWidth={zoomed ? 1 : 0.9}
                    strokeLinejoin="round"
                    vectorEffect="non-scaling-stroke"
                    style={{
                      fill,
                      opacity: zoomed && !isSel ? 0.75 : 1,
                      transition: 'fill 0.35s ease, opacity 0.3s ease',
                      animationDelay: `${Math.round((s.ly / geo.h) * 180 + (s.lx / geo.w) * 80)}ms`,
                      cursor: 'pointer',
                      outline: 'none',
                    }}
                    onMouseMove={moveTip('state', s.n)}
                    onMouseLeave={() => setHover(null)}
                    onClick={click}
                    onKeyDown={keyActivate(click)}
                  />
                );
              })}
            </g>

            {/* Zoomed state: districts + glow outline */}
            {zoomed && detail && (
              <g key={`dist-${zoomState}`} className="map-fade" style={{ animationDelay: '0.1s', pointerEvents: 'none' }}>
                {(detail.districts[zoomState!] ?? []).map((d, i) => (
                  <path
                    key={d.n + i}
                    d={d.d}
                    fill={i % 2 ? (dark ? 'rgba(255,255,255,0.025)' : 'rgba(139,92,246,0.035)') : 'transparent'}
                    stroke={dark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.13)'}
                    strokeWidth={0.8}
                    strokeDasharray="3 3"
                    vectorEffect="non-scaling-stroke"
                  />
                ))}
                {(detail.districts[zoomState!] ?? []).length <= 45 &&
                  (detail.districts[zoomState!] ?? []).map((d, i) => (
                    <text
                      key={`dl-${d.n}${i}`}
                      x={d.lx}
                      y={d.ly}
                      textAnchor="middle"
                      dominantBaseline="central"
                      className="map-label"
                      style={{ fontSize: 9 / scale, fontWeight: 500, letterSpacing: 0.4 / scale, textTransform: 'uppercase' }}
                      fill={dark ? 'rgba(255,255,255,0.28)' : 'rgba(15,23,42,0.3)'}
                    >
                      {d.n}
                    </text>
                  ))}
              </g>
            )}
            {zoomed && (() => {
              const s = geo.states.find((x) => x.n === zoomState);
              return s ? (
                <g pointerEvents="none">
                  <path d={s.d} fill="none" stroke={MAIN[metric.ramp]} strokeOpacity={0.25} strokeWidth={8} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
                  <path d={s.d} fill="none" stroke={MAIN[metric.ramp]} strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
                </g>
              ) : null;
            })()}

            {/* Hovered state outline on top */}
            {hover?.kind === 'state' && (() => {
              const s = geo.states.find((x) => x.n === hover.key);
              return s ? (
                <path
                  d={s.d}
                  fill="none"
                  stroke={ink}
                  strokeWidth={2}
                  vectorEffect="non-scaling-stroke"
                  strokeLinejoin="round"
                  pointerEvents="none"
                />
              ) : null;
            })()}

            {/* State labels (India view) */}
            <g style={{ opacity: zoomed ? 0 : 1, transition: 'opacity 0.4s ease', pointerEvents: 'none' }}>
              {!zoomed && geo.states.map((s, i) => {
                const a = byState.get(s.n);
                const name = short(s.n);
                const hasVal = !!a && a.v[mi] > 0;
                const fits = s.lw * scale >= name.length * 5.6 + 6 && s.lh * scale >= 28;
                if (!fits) {
                  // Small state / UT among the leaders: a callout with a leader line.
                  if (!hasVal || !calloutStates.has(s.n)) return null;
                  const k = calloutStates.get(s.n)!;
                  const dx = (s.lx < geo.w * 0.28 ? -1 : 1) * (40 + (k % 2) * 14) / scale, dy = -24 / scale;
                  const tx = s.lx + dx, ty = s.ly + dy;
                  return (
                    <g key={`lb-${s.n}`} className="map-fade" style={{ animationDelay: `${250 + i * 4}ms` }}>
                      <line x1={s.lx} y1={s.ly} x2={tx} y2={ty + 8 / scale} stroke={ink} strokeOpacity={0.5} strokeWidth={1} vectorEffect="non-scaling-stroke" />
                      <circle cx={s.lx} cy={s.ly} r={3 / scale} fill={MAIN[metric.ramp]} stroke={border} strokeWidth={1.2} vectorEffect="non-scaling-stroke" />
                      <text x={tx} y={ty - 4 / scale} textAnchor={dx > 0 ? 'start' : 'end'} dominantBaseline="central" className="map-label"
                        fill={ink} stroke={halo} strokeWidth={3 / scale} style={{ fontSize: 10.5 / scale, fontWeight: 600 }}>
                        {name}
                      </text>
                      <text x={tx} y={ty + 8 / scale} textAnchor={dx > 0 ? 'start' : 'end'} dominantBaseline="central" className="map-label"
                        fill={ink} stroke={halo} strokeWidth={3 / scale} style={{ fontSize: 11.5 / scale, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>
                        {fmt(a!.v[mi])}
                      </text>
                    </g>
                  );
                }
                const fill = fillFor(a?.v[mi] ?? 0);
                const light = hasVal ? luminance(fill) < 0.32 : dark;
                const col = light ? '#ffffff' : '#0f172a';
                const hal = !hasVal ? 'transparent' : light ? 'rgba(2,6,23,0.35)' : 'rgba(255,255,255,0.65)';
                return (
                  <g key={`lb-${s.n}`} className="map-fade" style={{ animationDelay: `${200 + i * 4}ms` }}>
                    <text
                      x={s.lx}
                      y={s.ly - (hasVal ? 6 / scale : 0)}
                      textAnchor="middle"
                      dominantBaseline="central"
                      className="map-label"
                      fill={col}
                      stroke={hal}
                      strokeWidth={2.4 / scale}
                      style={{ fontSize: 10.5 / scale, fontWeight: hasVal ? 600 : 500, opacity: hasVal ? 0.95 : 0.4 }}
                    >
                      {name}
                    </text>
                    {hasVal && (
                      <text
                        x={s.lx}
                        y={s.ly + 7 / scale}
                        textAnchor="middle"
                        dominantBaseline="central"
                        className="map-label"
                        fill={col}
                        stroke={hal}
                        strokeWidth={2.4 / scale}
                        style={{ fontSize: 11.5 / scale, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}
                      >
                        {fmt(a!.v[mi])}
                      </text>
                    )}
                  </g>
                );
              })}
            </g>

            {/* City bubbles (zoomed) */}
            {zoomed && !zooming && (
              <g key={`cities-${zoomState}-${metric.key}`}>
                {bubbles.map((b, i) => {
                  const [cx, cy] = spotOf(b);
                  const [ox, oy] = b.pos!;
                  const shifted = Math.hypot(cx - ox, cy - oy) * scale > 3;
                  const sel = selectedCity ? normKey(selectedCity) === b.key : false;
                  const dim = !!selectedCity && !sel;
                  const col = b.v > 0 ? rampColor(RAMPS[metric.ramp], 0.45 + 0.55 * Math.sqrt(b.v / (maxCity || 1))) : dark ? 'rgba(255,255,255,0.35)' : 'rgba(15,23,42,0.3)';
                  const click = cityClick(b.name);
                  return (
                    <g key={b.key} style={{ opacity: dim ? 0.3 : 1, transition: 'opacity 0.3s' }}>
                      {shifted && (
                        <g className="map-fade" style={{ animationDelay: '0.15s' }} pointerEvents="none">
                          <line x1={ox} y1={oy} x2={cx} y2={cy} stroke={ink} strokeOpacity={0.45} strokeWidth={1} vectorEffect="non-scaling-stroke" />
                          <circle cx={ox} cy={oy} r={2.2 / scale} fill={ink} fillOpacity={0.7} />
                        </g>
                      )}
                      {top3.has(b.key) && (
                        <circle
                          cx={cx} cy={cy} r={b.r}
                          fill="none" stroke={MAIN[metric.ramp]} strokeWidth={1.5}
                          vectorEffect="non-scaling-stroke"
                          className="map-pulse"
                          style={{ animationDelay: `${0.4 + i * 0.3}s` }}
                          pointerEvents="none"
                        />
                      )}
                      <circle
                        cx={cx} cy={cy} r={b.r}
                        className="map-pop"
                        role="button"
                        tabIndex={0}
                        aria-label={`${b.name}: ${fmt(b.v)} ${metric.label.toLowerCase()}`}
                        fill={col}
                        fillOpacity={b.v > 0 ? 0.82 : 0.6}
                        stroke={sel ? ink : dark ? '#0b1120' : '#ffffff'}
                        strokeWidth={sel ? 2.5 : 1.5}
                        vectorEffect="non-scaling-stroke"
                        style={{
                          animationDelay: `${Math.min(i, 20) * 15}ms`,
                          cursor: 'pointer',
                          outline: 'none',
                          strokeWidth: hover?.kind === 'city' && hover.key === b.key ? 3 : undefined,
                        }}
                        onMouseMove={moveTip('city', b.key)}
                        onMouseLeave={() => setHover(null)}
                        onClick={click}
                        onKeyDown={keyActivate(click)}
                      />
                    </g>
                  );
                })}
                {cityLabels.map((l, i) => (
                  <g key={`cl-${l.key}`} className="map-fade" style={{ animationDelay: `${120 + i * 30}ms`, opacity: selectedCity && normKey(selectedCity) !== l.key ? 0.35 : 1 }}>
                    <text
                      x={l.x} y={l.y - 6.5 / scale}
                      textAnchor={l.anchor}
                      dominantBaseline="central"
                      className="map-label"
                      fill={ink}
                      stroke={halo}
                      strokeWidth={3 / scale}
                      style={{ fontSize: 12 / scale, fontWeight: 700 }}
                    >
                      {l.name}
                    </text>
                    <text
                      x={l.x} y={l.y + 7.5 / scale}
                      textAnchor={l.anchor}
                      dominantBaseline="central"
                      className="map-label"
                      fill={dark ? 'rgba(255,255,255,0.7)' : '#475569'}
                      stroke={halo}
                      strokeWidth={3 / scale}
                      style={{ fontSize: 10.5 / scale, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}
                    >
                      {l.value}
                    </text>
                  </g>
                ))}
              </g>
            )}
          </svg>
        )}

        {!geo && (
          <div className="absolute inset-0 flex items-center justify-center text-sm text-ink-400 dark:text-white/40">Loading map…</div>
        )}
        {geo && rows.length === 0 && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <p className="rounded-xl bg-white/80 dark:bg-slate-900/80 px-4 py-2 text-sm text-ink-600 dark:text-white/70 shadow">No {baseLabel} in this period</p>
          </div>
        )}

        {/* Breadcrumb */}
        <div className="absolute left-3 top-3 flex items-center gap-2">
          {zoomed ? (
            <>
              <button
                onClick={onBack}
                className="flex items-center gap-1.5 rounded-full border border-ink-200 dark:border-white/15 bg-white/90 dark:bg-slate-900/80 px-3 py-1.5 text-xs font-semibold text-ink-700 dark:text-white/80 shadow-sm backdrop-blur hover:bg-white dark:hover:bg-slate-800 transition-colors"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> India
              </button>
              <span
                className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold text-white shadow-md animate-fade-in"
                style={{ background: `linear-gradient(135deg, ${MAIN[metric.ramp]}, ${rampColor(RAMPS[metric.ramp], 0.9)})` }}
              >
                <MapPin className="h-3.5 w-3.5" /> {zoomState}
                {selectedCity && <span className="font-medium opacity-90">› {titleCase(selectedCity)}</span>}
              </span>
            </>
          ) : (
            <span className="flex items-center gap-1.5 rounded-full border border-ink-200 dark:border-white/15 bg-white/90 dark:bg-slate-900/80 px-3 py-1.5 text-xs font-semibold text-ink-700 dark:text-white/80 shadow-sm backdrop-blur">
              <Navigation className="h-3.5 w-3.5" style={{ color: MAIN[metric.ramp] }} /> All India · {stateCount} {stateCount === 1 ? 'state' : 'states'}
            </span>
          )}
        </div>

        {/* Legend */}
        <div className="absolute bottom-3 left-3 rounded-xl border border-ink-200 dark:border-white/10 bg-white/90 dark:bg-slate-900/80 px-3 py-2 shadow-sm backdrop-blur">
          <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-ink-500 dark:text-white/50">
            {metric.label} {zoomed ? 'by city' : 'by state'}
          </p>
          {zoomed ? (
            <div className="flex items-center gap-3 text-[11px] text-ink-600 dark:text-white/70">
              <span className="flex items-center gap-1"><span className="inline-block h-2 w-2 rounded-full" style={{ background: MAIN[metric.ramp] }} /> small</span>
              <span className="flex items-center gap-1"><span className="inline-block h-4 w-4 rounded-full" style={{ background: MAIN[metric.ramp] }} /> {fmt(maxCity)}</span>
            </div>
          ) : (
            <>
              <div className="h-2 w-40 rounded-full" style={{ background: `linear-gradient(90deg, ${[0.12, 0.35, 0.6, 0.8, 1].map((t) => rampColor(stops, t)).join(',')})` }} />
              <div className="mt-1 flex justify-between text-[10px] tabular-nums text-ink-500 dark:text-white/50">
                <span>0</span>
                <span>{fmt(maxState)}</span>
              </div>
            </>
          )}
        </div>

        {/* Hint */}
        <p className="pointer-events-none absolute bottom-3 right-3 hidden rounded-lg bg-white/80 dark:bg-slate-900/70 px-2.5 py-1 text-[10.5px] text-ink-500 dark:text-white/50 backdrop-blur sm:block">
          {zoomed ? 'Click a city to filter · double-click for products · click the sea to go back' : 'Click a state to zoom in & filter · double-click for products'}
        </p>

        {/* Tooltip */}
        {hover && hoverAgg && (
          <div
            ref={tipRef}
            className="pointer-events-none absolute z-10 w-56 rounded-xl border border-ink-200 dark:border-white/10 bg-white/95 dark:bg-slate-900/95 p-3 shadow-xl"
            style={{
              left: Math.min(tipPos.current.x + 16, size.w - 236),
              top: Math.max(8, Math.min(tipPos.current.y + 12, size.h - 190)),
            }}
          >
            <p className="font-display text-sm font-bold text-ink-900 dark:text-white">{hoverAgg.name}</p>
            {hover.kind === 'city' && <p className="text-[10.5px] text-ink-500 dark:text-white/50">{zoomState}</p>}
            {hoverAgg.base === 0 ? (
              <p className="mt-1 text-xs text-ink-500 dark:text-white/50">No {baseLabel} from here yet</p>
            ) : (
              <div className="mt-2 space-y-1">
                {metrics.map((m, i) => (
                  <div key={m.key} className="flex items-center justify-between gap-3 text-xs">
                    <span className="flex items-center gap-1.5 text-ink-500 dark:text-white/60">
                      <span className="h-2 w-2 rounded-full" style={{ background: MAIN[m.ramp] }} />
                      {m.label}
                    </span>
                    <span className={`tabular-nums ${i === mi ? 'font-bold text-ink-900 dark:text-white' : 'font-semibold text-ink-700 dark:text-white/80'}`}>
                      {fmt(hoverAgg.v[i], m)}
                      <span className="ml-1 font-normal text-ink-400 dark:text-white/40">
                        {m.rate
                          ? `${((hoverAgg.v[i] / (hoverAgg.base || 1)) * 100).toFixed(1)}%`
                          : totalsAll[i] > 0 ? `${((hoverAgg.v[i] / totalsAll[i]) * 100).toFixed(1)}%` : ''}
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ================= SIDE PANEL ================= */}
      <div className="flex min-w-0 flex-col gap-4" style={{ maxHeight: vw >= 1280 ? height : undefined }}>
        {/* Metric switch */}
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-ink-100/70 dark:bg-white/5 p-1 sm:grid-cols-4">
          {metrics.map((m, i) => (
            <button
              key={m.key}
              onClick={() => setMi(i)}
              className={`rounded-lg px-2 py-1.5 text-xs font-semibold transition-all ${
                i === mi ? 'text-white shadow-md' : 'text-ink-500 dark:text-white/60 hover:text-ink-900 dark:hover:text-white'
              }`}
              style={i === mi ? { background: `linear-gradient(135deg, ${MAIN[m.ramp]}, ${rampColor(RAMPS[m.ramp], 0.85)})` } : undefined}
            >
              {m.label}
            </button>
          ))}
        </div>

        {/* Highlight tiles */}
        <div className="grid grid-cols-2 gap-2">
          {metrics.map((m, i) => {
            const t = tops[i];
            return (
              <button
                key={m.key}
                onClick={() => setMi(i)}
                className={`group rounded-xl border px-3 py-2.5 text-left transition-all ${
                  i === mi ? 'border-transparent bg-white dark:bg-white/[0.07] shadow-md' : 'border-ink-200 dark:border-white/10 bg-ink-50/70 dark:bg-white/[0.03] hover:bg-white dark:hover:bg-white/[0.06]'
                }`}
                style={{ boxShadow: i === mi ? `0 0 0 1.5px ${MAIN[m.ramp]}, 0 6px 20px -8px ${MAIN[m.ramp]}` : undefined }}
              >
                <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-ink-500 dark:text-white/50">
                  <span className="h-1.5 w-1.5 rounded-full" style={{ background: MAIN[m.ramp] }} />
                  {m.topLabel}
                </p>
                <p className="mt-1 truncate font-display text-sm font-bold text-ink-900 dark:text-white">{t ? t.name : '—'}</p>
                <p className="text-xs tabular-nums text-ink-600 dark:text-white/60">
                  {t ? (
                    <>
                      {fmt(t.v[i], m)}
                      {m.rate && <span className="text-ink-400 dark:text-white/40"> · {((t.v[i] / (t.base || 1)) * 100).toFixed(1)}% of {baseLabel}</span>}
                    </>
                  ) : (
                    'none'
                  )}
                </p>
              </button>
            );
          })}
        </div>

        {/* Ranking */}
        <div className="flex min-h-0 max-h-[440px] flex-1 flex-col rounded-xl border border-ink-200 dark:border-white/10 bg-white/60 dark:bg-white/[0.02] xl:max-h-none">
          <div className="flex items-center justify-between border-b border-ink-200/70 dark:border-white/10 px-3 py-2">
            <p className="text-xs font-semibold text-ink-800 dark:text-white/90">
              {zoomed ? `Cities in ${zoomState}` : 'States'} by {metric.label.toLowerCase()}
            </p>
            <p className="text-[11px] tabular-nums text-ink-400 dark:text-white/40">{ranked.length} {zoomed ? (ranked.length === 1 ? 'city' : 'cities') : ranked.length === 1 ? 'state' : 'states'}</p>
          </div>
          <div className="scrollbar-thin min-h-[160px] flex-1 overflow-y-auto px-1.5 py-1.5">
            {ranked.length === 0 && (
              <p className="px-2 py-6 text-center text-xs text-ink-400 dark:text-white/40">Nothing to show for {metric.label.toLowerCase()}.</p>
            )}
            {ranked.map((a, i) => {
              const sel = zoomed ? !!selectedCity && normKey(selectedCity) === a.key : false;
              const click = zoomed ? cityClick(a.name) : stateClick(a.name);
              return (
                <div
                  key={a.key}
                  role="button"
                  tabIndex={0}
                  onClick={click}
                  onKeyDown={keyActivate(click)}
                  onMouseEnter={() => !zoomed && setHover(null)}
                  className={`group flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 transition-colors animate-fade-in ${
                    sel ? 'bg-ink-100 dark:bg-white/10' : 'hover:bg-ink-50 dark:hover:bg-white/5'
                  }`}
                  style={{ animationDelay: `${Math.min(i, 15) * 15}ms` }}
                >
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[10px] font-bold tabular-nums ${
                      i < 3 ? 'text-white' : 'bg-ink-100 dark:bg-white/10 text-ink-500 dark:text-white/50'
                    }`}
                    style={i < 3 ? { background: rampColor(RAMPS[metric.ramp], 0.95 - i * 0.18) } : undefined}
                  >
                    {i === 0 ? <Crown className="h-3 w-3" /> : i + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-xs font-semibold text-ink-800 dark:text-white/90">{a.name}</span>
                      <span className="shrink-0 text-xs font-bold tabular-nums text-ink-900 dark:text-white">{fmt(a.v[mi])}</span>
                    </div>
                    <div className="mt-1 flex items-center gap-2">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-ink-100 dark:bg-white/5">
                        <div
                          className="h-full rounded-full transition-all duration-700 ease-out"
                          style={{
                            width: `${rankMax > 0 ? Math.max(3, (a.v[mi] / rankMax) * 100) : 0}%`,
                            background: `linear-gradient(90deg, ${rampColor(RAMPS[metric.ramp], 0.4)}, ${MAIN[metric.ramp]})`,
                          }}
                        />
                      </div>
                      <span className="w-12 shrink-0 text-right text-[10.5px] tabular-nums text-ink-400 dark:text-white/40">
                        {metric.rate
                          ? `${((a.v[mi] / (a.base || 1)) * 100).toFixed(1)}%`
                          : levelTotal > 0 ? `${((a.v[mi] / levelTotal) * 100).toFixed(1)}%` : ''}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          {((!zoomed && unknown > 0) || unplaced.length > 0 || noCity > 0) && (
            <p className="border-t border-ink-200/70 dark:border-white/10 px-3 py-2 text-[10.5px] leading-snug text-ink-400 dark:text-white/40">
              {!zoomed && unknown > 0 && <>{formatNumber(unknown)} {unknown === 1 ? baseLabel.replace(/s$/, '') : baseLabel} without a known state {unknown === 1 ? 'is' : 'are'} not on the map. </>}
              {zoomed && unplaced.length > 0 && (
                <>
                  Not on the map (town not recognised): {unplaced.slice(0, 4).map((c) => c.name).join(', ')}
                  {unplaced.length > 4 ? ` +${unplaced.length - 4} more` : ''} — still counted in the list.{' '}
                </>
              )}
              {zoomed && noCity > 0 && <>{formatNumber(noCity)} {noCity === 1 ? baseLabel.replace(/s$/, '') : baseLabel} without a city.</>}
            </p>
          )}
          {metric.rate && (
            <p className="border-t border-ink-200/70 dark:border-white/10 px-3 py-1.5 text-[10.5px] text-ink-400 dark:text-white/40">
              % = share of that {zoomed ? 'city' : 'state'}'s {baseLabel}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
