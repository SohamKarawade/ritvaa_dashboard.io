import { useMemo, useState } from 'react';
import { round, useExportTable } from '@/lib/excelExport';
import { chartClickHandler } from '@/lib/clickIntent';
import { formatCurrency, formatNumber } from '@/lib/format';
import { PRICE_BANDS, bandIndex } from '@/lib/priceBands';

// ---------------------------------------------------------------------------
//  Price heatmap: rows = category / collection / brand / … (switch tiles),
//  columns = price range of one piece, colour = the chosen measure.
//  Light = low, dark = high. Click filters, double-click opens products.
// ---------------------------------------------------------------------------

type Ramp = 'violet' | 'emerald' | 'rose' | 'amber' | 'cyan';
export const RAMPS: Record<Ramp, string[]> = {
  violet: ['#f5f3ff', '#ede9fe', '#ddd6fe', '#c4b5fd', '#a78bfa', '#8b5cf6', '#7c3aed', '#6d28d9', '#4c1d95'],
  emerald: ['#ecfdf5', '#d1fae5', '#a7f3d0', '#6ee7b7', '#34d399', '#10b981', '#059669', '#047857', '#064e3b'],
  rose: ['#fff1f2', '#ffe4e6', '#fecdd3', '#fda4af', '#fb7185', '#f43f5e', '#e11d48', '#be123c', '#881337'],
  amber: ['#fffbeb', '#fef3c7', '#fde68a', '#fcd34d', '#fbbf24', '#f59e0b', '#d97706', '#b45309', '#78350f'],
  cyan: ['#ecfeff', '#cffafe', '#a5f3fc', '#67e8f9', '#22d3ee', '#06b6d4', '#0891b2', '#0e7490', '#164e63'],
};
export const MAIN: Record<Ramp, string> = { violet: '#8b5cf6', emerald: '#10b981', rose: '#f43f5e', amber: '#f59e0b', cyan: '#06b6d4' };

export function rampColor(stops: string[], t: number): [number, number, number] {
  const x = Math.max(0, Math.min(1, t)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  const f = x - i;
  const a = parseInt(stops[i].slice(1), 16), b = parseInt(stops[i + 1].slice(1), 16);
  const ca = [(a >> 16) & 255, (a >> 8) & 255, a & 255], cb = [(b >> 16) & 255, (b >> 8) & 255, b & 255];
  return ca.map((v, j) => Math.round(v + (cb[j] - v) * f)) as [number, number, number];
}
export function isDarkFill([r, g, b]: [number, number, number]): boolean {
  const lin = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b) < 0.36;
}

export interface HeatItem {
  /** Row value per dimension, e.g. { category: 'Rings', brand: 'Ritvaa', … } */
  dims: Record<string, string>;
  /** Price of one piece. */
  price: number;
  /** One value per measure. */
  v: number[];
  /** What rates are taken of (e.g. all pieces ordered). */
  base: number;
}
export interface HeatDim { key: string; label: string }
export interface HeatMeasure {
  key: string;
  label: string;
  format: 'number' | 'currency';
  ramp: Ramp;
  /** Also show as % of `base` (RTO / cancelled / returns). */
  rate?: boolean;
}
export interface HeatSelection { dim?: string; value?: string; band?: string }

interface Props {
  items: HeatItem[];
  dims: HeatDim[];
  measures: HeatMeasure[];
  /** Current filter value of a dimension (to highlight that row). */
  activeValue: (dim: string) => string | undefined;
  /** Current price filter ("lo-hi"). */
  activeBand?: string;
  onSelect: (sel: HeatSelection) => void;
  onOpen?: (sel: HeatSelection, title: string, label: string) => void;
  /** What `base` counts, for the % text: "pieces ordered". */
  baseLabel?: string;
}

const ROW_LIMIT = 12;

export function PriceHeatmap({ items, dims, measures, activeValue, activeBand, onSelect, onOpen, baseLabel = 'pieces' }: Props) {
  const [dim, setDim] = useState(dims[0].key);
  const [mi, setMi] = useState(0);
  const [showAll, setShowAll] = useState(false);
  const [hover, setHover] = useState<{ r: number; c: number } | null>(null);
  const m = measures[mi];
  const fmt = (v: number, mm: HeatMeasure = m) => (mm.format === 'currency' ? formatCurrency(v, true) : formatNumber(v));
  const dimLabel = dims.find((d) => d.key === dim)?.label ?? dim;
  const dimPlural = dimLabel.toLowerCase().replace(/y$/, 'ie') + 's';

  // ---- grid ----
  const grid = useMemo(() => {
    const nM = measures.length, nB = PRICE_BANDS.length;
    const rows = new Map<string, { v: number[][]; base: number[]; tv: number[]; tb: number }>();
    const usedBand = new Array(nB).fill(false);
    for (const it of items) {
      const name = (it.dims[dim] || '').trim() || 'Unmapped';
      const b = bandIndex(it.price);
      usedBand[b] = true;
      let r = rows.get(name);
      if (!r) rows.set(name, (r = { v: PRICE_BANDS.map(() => new Array(nM).fill(0)), base: new Array(nB).fill(0), tv: new Array(nM).fill(0), tb: 0 }));
      for (let k = 0; k < nM; k++) { r.v[b][k] += it.v[k] ?? 0; r.tv[k] += it.v[k] ?? 0; }
      r.base[b] += it.base;
      r.tb += it.base;
    }
    const bands = PRICE_BANDS.map((band, i) => ({ ...band, i })).filter((b) => usedBand[b.i]);
    const list = [...rows.entries()].map(([name, r]) => ({ name, ...r }));
    return { list, bands };
  }, [items, dim, measures]);

  const rowsSorted = useMemo(
    // Rows with nothing for the chosen measure are left out.
    () => grid.list.filter((r) => r.tv[mi] > 0).sort((a, b) => b.tv[mi] - a.tv[mi] || b.tb - a.tb),
    [grid, mi],
  );
  const rows = showAll ? rowsSorted : rowsSorted.slice(0, ROW_LIMIT);
  const bands = grid.bands;
  const colTotals = bands.map((b) => ({
    v: measures.map((_, k) => grid.list.reduce((s, r) => s + r.v[b.i][k], 0)),
    base: grid.list.reduce((s, r) => s + r.base[b.i], 0),
  }));
  const grand = measures.map((_, k) => grid.list.reduce((s, r) => s + r.tv[k], 0));
  const grandBase = grid.list.reduce((s, r) => s + r.tb, 0);
  const cellMax = Math.max(0, ...rows.flatMap((r) => bands.map((b) => r.v[b.i][mi])));
  const stops = RAMPS[m.ramp];
  const rate = (v: number, base: number) => (base > 0 ? (v > 0 ? `${((v / base) * 100).toFixed(base >= 20 ? 0 : 1)}%` : '0%') : '');

  // Excel export: every row × price band for the chosen measure, plus the total
  useExportTable(rowsSorted.map((r) => ({
    [dimLabel]: r.name,
    ...Object.fromEntries(bands.map((b) => [b.label, round(r.v[b.i][mi])])),
    [`Total ${m.label}`]: round(r.tv[mi]),
  })), { chart: true });

  const act = activeValue(dim);
  const animKey = `${dim}-${m.key}`;

  const click = (sel: HeatSelection, title: string, label: string) =>
    chartClickHandler(0, { onSelect: () => onSelect(sel), onOpen: onOpen ? () => onOpen(sel, title, label) : undefined });
  const keys = (fn: (e: { detail: number }) => void) => (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn({ detail: 0 }); }
  };

  const hoverInfo = hover && rows[hover.r] && bands[hover.c] ? { row: rows[hover.r], band: bands[hover.c] } : null;

  return (
    <div>
      {/* ---- switches ---- */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {dims.map((d) => (
            <button
              key={d.key}
              onClick={() => { setDim(d.key); setShowAll(false); setHover(null); }}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-all ${
                dim === d.key
                  ? 'border-transparent bg-ink-900 text-white shadow-md dark:bg-white dark:text-ink-900'
                  : 'border-ink-200 bg-white/60 text-ink-600 hover:border-ink-300 hover:text-ink-900 dark:border-white/10 dark:bg-white/[0.03] dark:text-white/60 dark:hover:text-white'
              }`}
            >
              {d.label}
            </button>
          ))}
        </div>
        <div className="flex gap-1 rounded-xl bg-ink-100/70 p-1 dark:bg-white/5">
          {measures.map((mm, i) => (
            <button
              key={mm.key}
              onClick={() => { setMi(i); setHover(null); }}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                i === mi ? 'text-white shadow-md' : 'text-ink-500 hover:text-ink-900 dark:text-white/60 dark:hover:text-white'
              }`}
              style={i === mi ? { background: MAIN[mm.ramp] } : undefined}
            >
              {mm.label}
            </button>
          ))}
        </div>
      </div>

      {rows.length === 0 || bands.length === 0 ? (
        <div className="flex h-[160px] items-center justify-center text-sm text-ink-500 dark:text-white/50">Nothing for {m.label.toLowerCase()} in this period.</div>
      ) : (
        <>
          <div className="relative overflow-x-auto scrollbar-thin" onMouseLeave={() => setHover(null)}>
            <div
              className="grid min-w-[720px] gap-[3px]"
              style={{ gridTemplateColumns: `minmax(130px, 1.3fr) repeat(${bands.length}, minmax(64px, 1fr)) minmax(78px, 0.9fr)` }}
            >
              {/* header row */}
              <div className="flex items-end px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-ink-400 dark:text-white/40">
                {dimLabel} ↓ · Price →
              </div>
              {bands.map((b, c) => {
                const on = activeBand === b.key;
                const fn = click({ band: b.key }, 'Price', b.label);
                return (
                  <div
                    key={b.key}
                    role="button"
                    tabIndex={0}
                    onClick={fn}
                    onKeyDown={keys(fn)}
                    title={`${b.label} — click to filter, double-click for products`}
                    className={`cursor-pointer rounded-md px-1 pb-1.5 pt-1 text-center text-[11px] font-bold tabular-nums transition-colors ${
                      on ? 'bg-ink-900 text-white dark:bg-white dark:text-ink-900'
                        : hover?.c === c ? 'text-ink-900 dark:text-white' : 'text-ink-600 dark:text-white/70 hover:text-ink-900 dark:hover:text-white'
                    }`}
                  >
                    {b.label}
                  </div>
                );
              })}
              <div className="px-1 pb-1.5 pt-1 text-center text-[11px] font-bold text-ink-900 dark:text-white">Total</div>

              {/* body */}
              {rows.map((r, ri) => {
                const rowOn = act === r.name;
                const rowFn = click({ dim, value: r.name }, dimLabel, r.name);
                return (
                  <div key={`${animKey}-${r.name}`} className="contents">
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={rowFn}
                      onKeyDown={keys(rowFn)}
                      title={`${r.name} — click to filter, double-click for products`}
                      className={`flex cursor-pointer items-center truncate rounded-md px-2 text-xs font-semibold transition-colors ${
                        rowOn ? 'bg-ink-900 text-white dark:bg-white dark:text-ink-900'
                          : hover?.r === ri ? 'text-ink-900 dark:text-white' : 'text-ink-700 dark:text-white/80 hover:text-ink-900 dark:hover:text-white'
                      }`}
                    >
                      <span className="truncate">{r.name}</span>
                    </div>
                    {bands.map((b, c) => {
                      const v = r.v[b.i][mi];
                      const base = r.base[b.i];
                      const has = v > 0;
                      const rgb = has && cellMax > 0 ? rampColor(stops, 0.08 + 0.92 * Math.sqrt(v / cellMax)) : null;
                      const darkText = rgb ? !isDarkFill(rgb) : true;
                      const dimmed = (act && !rowOn) || (activeBand && activeBand !== b.key);
                      const cellFn = click({ dim, value: r.name, band: b.key }, `${dimLabel} · Price`, `${r.name} · ${b.label}`);
                      return (
                        <div
                          key={b.key}
                          role="button"
                          tabIndex={0}
                          onClick={cellFn}
                          onKeyDown={keys(cellFn)}
                          onMouseEnter={() => setHover({ r: ri, c })}
                          className={`heat-cell flex h-11 cursor-pointer flex-col items-center justify-center rounded-md text-center leading-tight outline-none transition-[opacity,transform,box-shadow] duration-150 hover:z-10 hover:scale-[1.06] hover:shadow-lg focus-visible:ring-2 focus-visible:ring-brand-400 ${
                            rgb ? '' : 'bg-ink-50 dark:bg-white/[0.03]'
                          }`}
                          style={{
                            background: rgb ? `rgb(${rgb.join(',')})` : undefined,
                            opacity: dimmed ? 0.35 : 1,
                            animationDelay: `${Math.min(ri * 18 + c * 12, 320)}ms`,
                          }}
                        >
                          {has ? (
                            <>
                              <span className={`text-[12px] font-bold tabular-nums ${darkText ? 'text-ink-900' : 'text-white'}`}>{fmt(v)}</span>
                              {m.rate && base > 0 && (
                                <span className={`text-[9.5px] font-medium tabular-nums ${darkText ? 'text-ink-600' : 'text-white/80'}`}>{rate(v, base)}</span>
                              )}
                            </>
                          ) : (
                            <span className="text-[11px] text-ink-300 dark:text-white/15">–</span>
                          )}
                        </div>
                      );
                    })}
                    <div className="flex flex-col items-center justify-center rounded-md border border-ink-200/70 text-center leading-tight dark:border-white/10">
                      <span className="text-[12px] font-bold tabular-nums text-ink-900 dark:text-white">{fmt(r.tv[mi])}</span>
                      {m.rate && r.tb > 0 && <span className="text-[9.5px] tabular-nums text-ink-500 dark:text-white/50">{rate(r.tv[mi], r.tb)}</span>}
                    </div>
                  </div>
                );
              })}

              {/* totals row */}
              <div className="flex items-center px-2 pt-1 text-xs font-bold text-ink-900 dark:text-white">All {dimPlural}</div>
              {bands.map((b, c) => (
                <div key={`t-${b.key}`} className="flex flex-col items-center justify-center rounded-md border border-ink-200/70 py-1.5 text-center leading-tight dark:border-white/10">
                  <span className="text-[12px] font-bold tabular-nums text-ink-900 dark:text-white">{fmt(colTotals[c].v[mi])}</span>
                  <span className="text-[9.5px] tabular-nums text-ink-500 dark:text-white/50">
                    {m.rate ? rate(colTotals[c].v[mi], colTotals[c].base) : grand[mi] > 0 ? `${((colTotals[c].v[mi] / grand[mi]) * 100).toFixed(0)}%` : ''}
                  </span>
                </div>
              ))}
              <div className="flex flex-col items-center justify-center rounded-md py-1.5 text-center leading-tight text-white" style={{ background: MAIN[m.ramp] }}>
                <span className="text-[12px] font-bold tabular-nums">{fmt(grand[mi])}</span>
                {m.rate && <span className="text-[9.5px] tabular-nums text-white/85">{rate(grand[mi], grandBase)}</span>}
              </div>
            </div>
          </div>

          {/* footer: legend + hover readout */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-[10.5px] text-ink-500 dark:text-white/50">
              <span>Low</span>
              <span className="h-2 w-32 rounded-full" style={{ background: `linear-gradient(90deg, ${[0.08, 0.35, 0.6, 0.8, 1].map((t) => `rgb(${rampColor(stops, t).join(',')})`).join(',')})` }} />
              <span>High</span>
              {m.rate && <span className="ml-2">· small % = share of {baseLabel} in that cell</span>}
              {!m.rate && <span className="ml-2">· bottom % = share of all {m.label.toLowerCase()}</span>}
            </div>
            <div className="min-h-[18px] text-[11px] text-ink-600 dark:text-white/70">
              {hoverInfo ? (
                <span>
                  <b className="text-ink-900 dark:text-white">{hoverInfo.row.name}</b> · {hoverInfo.band.label}:{' '}
                  {measures.map((mm, k) => (
                    <span key={mm.key} className="ml-1.5 tabular-nums">
                      <span className="inline-block h-1.5 w-1.5 rounded-full align-middle" style={{ background: MAIN[mm.ramp] }} /> {mm.label}{' '}
                      <b className="text-ink-900 dark:text-white">{fmt(hoverInfo.row.v[hoverInfo.band.i][k], mm)}</b>
                      {mm.rate && hoverInfo.row.base[hoverInfo.band.i] > 0 && ` (${rate(hoverInfo.row.v[hoverInfo.band.i][k], hoverInfo.row.base[hoverInfo.band.i])})`}
                    </span>
                  ))}
                </span>
              ) : (
                <span className="text-ink-400 dark:text-white/40">Click a cell, row or price to filter · double-click for products</span>
              )}
            </div>
          </div>

          {rowsSorted.length > ROW_LIMIT && (
            <button
              onClick={() => setShowAll((s) => !s)}
              className="mt-2 text-xs font-semibold text-brand-500 hover:text-brand-600 dark:text-brand-400"
            >
              {showAll ? 'Show top 12' : `Show all ${rowsSorted.length} ${dimPlural}`}
            </button>
          )}
        </>
      )}
    </div>
  );
}
