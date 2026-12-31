/**
 * The robot's charts. Drawn here (SVG/HTML) so every answer uses the same
 * rules: one validated palette (light & dark), thin marks with rounded ends,
 * solid hairline grids, the one thing that matters in gold and the rest in
 * grey, selective labels, and a tooltip on every mark.
 */
import { useMemo, useState, type ReactNode } from 'react';
import { useElementWidth, labelIndexes } from '@/lib/anim';
import { formatCurrency, formatNumber } from '@/lib/format';
import type { Viz, VizFormat, VizPoint } from './types';

export function fmtV(format: VizFormat, v: number, compact = true): string {
  if (!Number.isFinite(v)) return '—';
  switch (format) {
    case 'currency': return formatCurrency(v, compact);
    case 'percent': return `${v.toFixed(1)}%`;
    case 'days': return `${v.toFixed(1)} d`;
    default: return compact && Math.abs(v) >= 10000 ? formatCurrency(v, true).replace('₹', '') : formatNumber(Math.round(v * 10) / 10);
  }
}
const signed = (format: VizFormat, v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmtV(format, Math.abs(v))}`;

/** Clean axis ticks (0, 25K, 50K …). */
function ticks(max: number, count = 4): number[] {
  if (max <= 0) return [0, 1];
  const raw = max / count;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const m = raw / p;
  const step = (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
  const out: number[] = [];
  for (let v = 0; v <= max + step * 0.001; v += step) out.push(v);
  if (out[out.length - 1] < max) out.push(out[out.length - 1] + step);
  return out;
}

// ---- tooltip ---------------------------------------------------------------
interface Tip { x: number; y: number; lines: ReactNode[] }
function useTip() {
  const [tip, setTip] = useState<Tip | null>(null);
  const node = tip ? (
    <div className="viz-tip" style={{ left: tip.x, top: tip.y, transform: 'translate(-50%, calc(-100% - 10px))' }}>
      {tip.lines.map((l, i) => <div key={i} className={i === 0 ? 'font-semibold' : 'opacity-80'}>{l}</div>)}
    </div>
  ) : null;
  return { node, show: (x: number, y: number, lines: ReactNode[]) => setTip({ x, y, lines }), hide: () => setTip(null) };
}

export function Chart({ viz }: { viz: Viz }) {
  switch (viz.kind) {
    case 'bars': return <Bars data={viz.data} format={viz.format} highlight={viz.highlight} avg={viz.avg} share={viz.share} />;
    case 'columns': return <Columns data={viz.data} format={viz.format} highlight={viz.highlight} avg={viz.avg} />;
    case 'line': return <Line data={viz.data} format={viz.format} ma={viz.ma} avg={viz.avg} extremes={viz.extremes ?? true} partialLast={viz.partialLast} forecastFrom={viz.forecastFrom} target={viz.target} />;
    case 'compareLine': return <Compare labels={viz.labels} a={viz.values} b={viz.compare} aLabel={viz.valueLabel} bLabel={viz.compareLabel} format={viz.format} />;
    case 'donut': return <Parts data={viz.data} format={viz.format} />;
    case 'diverging': return <Diverging data={viz.data} format={viz.format} />;
    case 'waterfall': return <Waterfall start={viz.start} steps={viz.steps} end={viz.end} format={viz.format} />;
    case 'funnel': return <Funnel stages={viz.stages} />;
    case 'heat': return <Heat days={viz.days} format={viz.format} />;
    case 'lorenz': return <Lorenz values={viz.values} unit={viz.unit} />;
    case 'meter': return <Meters items={viz.items} />;
  }
}

// ---- horizontal bars -------------------------------------------------------
function Bars({ data, format, highlight, avg, share }: { data: VizPoint[]; format: VizFormat; highlight?: number[]; avg?: boolean; share?: boolean }) {
  const rows = data.slice(0, 12);
  const max = Math.max(...rows.map((d) => d.value), 0) || 1;
  const total = data.reduce((s, d) => s + Math.max(0, d.value), 0);
  const mean = rows.reduce((s, d) => s + d.value, 0) / Math.max(1, rows.length);
  const { node, show, hide } = useTip();
  return (
    <div className="viz relative">
      <div className="space-y-1.5">
        {rows.map((d, i) => {
          const hi = !highlight || highlight.includes(i);
          return (
            <div key={d.label + i} className="grid grid-cols-[minmax(70px,34%)_1fr_auto] items-center gap-2 text-xs"
              onMouseMove={(e) => { const r = (e.currentTarget.parentElement!.parentElement as HTMLElement).getBoundingClientRect(); show(e.clientX - r.left, e.clientY - r.top, [d.label, fmtV(format, d.value, false), ...(total && share !== false ? [`${((d.value / total) * 100).toFixed(1)}% of total`] : []), ...(d.note ? [d.note] : [])]); }}
              onMouseLeave={hide}>
              <span className="truncate text-[color:var(--ink2)]" title={d.label}>{d.label}</span>
              <span className="relative h-3.5">
                <span className="viz-grow absolute inset-y-0 left-0 rounded-r-[4px]" style={{ width: `${Math.max(0.5, (Math.max(0, d.value) / max) * 100)}%`, background: hi ? 'var(--s1)' : 'var(--rest)', animationDelay: `${i * 40}ms` }} />
                {avg && i === 0 && <span className="pointer-events-none absolute -bottom-1 -top-1 w-px bg-[color:var(--muted)]" style={{ left: `${(mean / max) * 100}%`, height: `${rows.length * 20}px` }} />}
              </span>
              <span className="whitespace-nowrap text-right font-semibold tabular-nums text-[color:var(--ink)]">
                {fmtV(format, d.value)}
                {share && total ? <span className="ml-1 font-normal text-[color:var(--muted)]">{((d.value / total) * 100).toFixed(0)}%</span> : null}
              </span>
            </div>
          );
        })}
      </div>
      {avg && <p className="mt-2 text-[10px] text-[color:var(--muted)]">Thin line = average ({fmtV(format, mean)})</p>}
      {data.length > rows.length && <p className="mt-1 text-[10px] text-[color:var(--muted)]">+ {data.length - rows.length} more</p>}
      {node}
    </div>
  );
}

// ---- vertical columns ------------------------------------------------------
function Columns({ data, format, highlight, avg }: { data: VizPoint[]; format: VizFormat; highlight?: number; avg?: boolean }) {
  const [ref, W] = useElementWidth<HTMLDivElement>(600);
  const H = 220, padL = 40, padR = 8, padT = 18, padB = 24;
  const pw = Math.max(40, W - padL - padR), ph = H - padT - padB;
  const max = Math.max(...data.map((d) => d.value), 0);
  const tk = ticks(max || 1);
  const top = tk[tk.length - 1] || 1;
  const slot = pw / Math.max(1, data.length);
  const bw = Math.max(3, Math.min(24, slot * 0.66));
  const show = labelIndexes(data.length, pw, 54);
  const mean = data.reduce((s, d) => s + d.value, 0) / Math.max(1, data.length);
  const maxI = data.findIndex((d) => d.value === max);
  const { node, show: tipShow, hide } = useTip();
  const y = (v: number) => padT + ph - (v / top) * ph;
  return (
    <div ref={ref} className="viz relative w-full">
      <svg width={W} height={H} className="block overflow-visible">
        {tk.map((t) => (
          <g key={t}>
            <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} stroke={t ? 'var(--grid)' : 'var(--axis)'} strokeWidth={1} />
            <text x={padL - 6} y={y(t) + 3} textAnchor="end" fontSize={10} fill="var(--muted)">{fmtV(format, t)}</text>
          </g>
        ))}
        {data.map((d, i) => {
          const x = padL + slot * i + (slot - bw) / 2;
          const h = Math.max(d.value > 0 ? 1.5 : 0, (d.value / top) * ph);
          const hi = highlight === undefined || highlight === i;
          const r = Math.min(4, bw / 2, h);
          const path = `M${x},${padT + ph} V${padT + ph - h + r} Q${x},${padT + ph - h} ${x + r},${padT + ph - h} H${x + bw - r} Q${x + bw},${padT + ph - h} ${x + bw},${padT + ph - h + r} V${padT + ph} Z`;
          const label = (highlight !== undefined && i === highlight) || (highlight === undefined && i === maxI);
          return (
            <g key={i} onMouseMove={() => tipShow(x + bw / 2, y(d.value), [d.label, fmtV(format, d.value, false), ...(d.note ? [d.note] : [])])} onMouseLeave={hide}>
              <rect x={padL + slot * i} y={padT} width={slot} height={ph} fill="transparent" />
              {h > 0 && <path d={path} fill={hi ? 'var(--s1)' : 'var(--rest)'} className="viz-rise" style={{ animationDelay: `${i * 15}ms` }} />}
              {label && d.value > 0 && <text x={x + bw / 2} y={y(d.value) - 5} textAnchor="middle" fontSize={10.5} fontWeight={700} fill="var(--ink)">{fmtV(format, d.value)}</text>}
              {(show.has(i) || i === highlight) && <text x={padL + slot * i + slot / 2} y={H - 6} textAnchor="middle" fontSize={10} fontWeight={i === highlight ? 700 : 400} fill={i === highlight ? 'var(--ink)' : 'var(--muted)'}>{d.label}</text>}
            </g>
          );
        })}
        {avg && mean > 0 && (
          <g className="viz-fade">
            <line x1={padL} x2={W - padR} y1={y(mean)} y2={y(mean)} stroke="var(--ink2)" strokeWidth={1} opacity={0.6} />
            <text x={W - padR} y={y(mean) - 4} textAnchor="end" fontSize={10} fill="var(--ink2)">avg {fmtV(format, mean)}</text>
          </g>
        )}
      </svg>
      {node}
    </div>
  );
}

// ---- line over time --------------------------------------------------------
function movingAvg(xs: number[], n: number): (number | null)[] {
  return xs.map((_, i) => (i + 1 < n ? null : xs.slice(i + 1 - n, i + 1).reduce((s, x) => s + x, 0) / n));
}
function Line({ data, format, ma, avg, extremes, partialLast, forecastFrom, target }: { data: VizPoint[]; format: VizFormat; ma?: number; avg?: boolean; extremes?: boolean; partialLast?: boolean; forecastFrom?: number; target?: { value: number; label: string } }) {
  const [ref, W] = useElementWidth<HTMLDivElement>(600);
  const [hover, setHover] = useState<number | null>(null);
  const H = 230, padL = 44, padR = 14, padT = 22, padB = 24;
  const pw = Math.max(40, W - padL - padR), ph = H - padT - padB;
  const vals = data.map((d) => d.value);
  // a half-loaded last day: drawn dashed, left out of the average / extremes
  const cut = forecastFrom !== undefined && forecastFrom > 0 && forecastFrom < data.length ? forecastFrom : partialLast && data.length > 3 ? data.length - 1 : data.length;
  const fc = forecastFrom !== undefined && cut === forecastFrom;
  const full = vals.slice(0, cut);
  const mav = ma && cut > ma + 2 ? movingAvg(full, ma) : null;
  const max = Math.max(...vals, target?.value ?? 0, 0);
  const tk = ticks(max || 1);
  const top = tk[tk.length - 1] || 1;
  const x = (i: number) => padL + (data.length <= 1 ? pw / 2 : (i / (data.length - 1)) * pw);
  const y = (v: number) => padT + ph - (v / top) * ph;
  const pts = data.slice(0, cut).map((d, i) => `${x(i)},${y(d.value)}`).join(' ');
  const maPts = mav ? mav.map((v, i) => (v === null ? null : `${x(i)},${y(v)}`)).filter(Boolean).join(' ') : '';
  const fmax = Math.max(...full, 0);
  const iMax = full.indexOf(fmax), iMin = full.indexOf(Math.min(...full));
  const mean = full.reduce((s, v) => s + v, 0) / Math.max(1, full.length);
  const show = labelIndexes(data.length, pw, 58);
  const len = polyLen(data.slice(0, cut).map((d, i) => [x(i), y(d.value)])) + 10;
  const maLen = mav ? polyLen(mav.map((v, i) => (v === null ? null : [x(i), y(v)])).filter(Boolean) as [number, number][]) + 10 : 0;
  return (
    <div ref={ref} className="viz relative w-full">
      {mav && (
        <div className="mb-1 flex flex-wrap gap-3 text-[10px] text-[color:var(--ink2)]">
          <span className="flex items-center gap-1"><span className="h-0.5 w-4 rounded" style={{ background: 'var(--s1)' }} />Daily</span>
          <span className="flex items-center gap-1"><span className="h-0.5 w-4 rounded" style={{ background: 'var(--s2)' }} />{ma}-day average</span>
        </div>
      )}
      <svg width={W} height={H} className="block overflow-visible"
        onMouseMove={(e) => { const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect(); const i = Math.round(((e.clientX - r.left - padL) / pw) * (data.length - 1)); setHover(Math.max(0, Math.min(data.length - 1, i))); }}
        onMouseLeave={() => setHover(null)}>
        <defs>
          <linearGradient id="vizArea" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="var(--s1)" stopOpacity="0.18" /><stop offset="100%" stopColor="var(--s1)" stopOpacity="0" /></linearGradient>
        </defs>
        {tk.map((t) => (
          <g key={t}>
            <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} stroke={t ? 'var(--grid)' : 'var(--axis)'} strokeWidth={1} />
            <text x={padL - 6} y={y(t) + 3} textAnchor="end" fontSize={10} fill="var(--muted)">{fmtV(format, t)}</text>
          </g>
        ))}
        {cut > 1 && <polygon points={`${x(0)},${padT + ph} ${pts} ${x(cut - 1)},${padT + ph}`} fill="url(#vizArea)" className="viz-fade" />}
        {target && (
          <g className="viz-fade">
            <line x1={padL} x2={W - padR} y1={y(target.value)} y2={y(target.value)} stroke="var(--ink2)" strokeWidth={1} strokeDasharray="2 3" />
            <text x={padL + 4} y={y(target.value) - 4} fontSize={10} fontWeight={600} fill="var(--ink2)">{target.label}</text>
          </g>
        )}
        {fc && (
          <g className="viz-fade" style={{ animationDelay: '0.8s' }}>
            <polyline points={data.slice(cut - 1).map((d, i) => `${x(cut - 1 + i)},${y(d.value)}`).join(' ')} fill="none" stroke="var(--s1)" strokeWidth={2} strokeDasharray="5 4" opacity={0.75} />
            <circle cx={x(data.length - 1)} cy={y(vals[data.length - 1])} r={4.5} fill="var(--surface)" stroke="var(--s1)" strokeWidth={2} />
            <text x={Math.min(W - padR - 2, x(data.length - 1))} y={y(vals[data.length - 1]) - 10} textAnchor="end" fontSize={10.5} fontWeight={700} fill="var(--ink)">≈ {fmtV(format, vals[data.length - 1])} · {data[data.length - 1].label}</text>
          </g>
        )}
        {!fc && cut < data.length && (
          <g className="viz-fade" style={{ animationDelay: '0.7s' }}>
            <line x1={x(cut - 1)} y1={y(vals[cut - 1])} x2={x(cut)} y2={y(vals[cut])} stroke="var(--muted)" strokeWidth={2} strokeDasharray="4 4" />
            <circle cx={x(cut)} cy={y(vals[cut])} r={4} fill="var(--surface)" stroke="var(--muted)" strokeWidth={2} />
            <text x={Math.min(W - padR - 2, x(cut))} y={y(vals[cut]) - 9} textAnchor="end" fontSize={10} fill="var(--muted)">partly loaded</text>
          </g>
        )}
        <polyline points={pts} fill="none" stroke="var(--s1)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" className="viz-draw" style={{ ['--len' as string]: len }} />
        {mav && <polyline points={maPts} fill="none" stroke="var(--s2)" strokeWidth={2} strokeLinejoin="round" className="viz-draw" style={{ ['--len' as string]: maLen, animationDelay: '0.3s' }} />}
        {avg && <g className="viz-fade"><line x1={padL} x2={W - padR} y1={y(mean)} y2={y(mean)} stroke="var(--ink2)" strokeWidth={1} opacity={0.5} /><text x={padL + 4} y={y(mean) - 4} fontSize={10} fill="var(--ink2)">avg {fmtV(format, mean)}</text></g>}
        {extremes && full.length > 2 && fmax > 0 && (
          <g className="viz-fade" style={{ animationDelay: '0.6s' }}>
            <circle cx={x(iMax)} cy={y(fmax)} r={4.5} fill="var(--s1)" stroke="var(--surface)" strokeWidth={2} />
            <text x={Math.min(W - padR - 40, Math.max(padL + 30, x(iMax)))} y={y(fmax) - 9} textAnchor="middle" fontSize={10.5} fontWeight={700} fill="var(--ink)">▲ {fmtV(format, fmax)} · {data[iMax].label}</text>
            {iMin !== iMax && full[iMin] > 0 && <>
              <circle cx={x(iMin)} cy={y(full[iMin])} r={4} fill="var(--surface)" stroke="var(--s1)" strokeWidth={2} />
              <text x={Math.min(W - padR - 2, Math.max(padL + 30, x(iMin)))} y={Math.min(padT + ph - 4, y(full[iMin]) + 16)} textAnchor="middle" fontSize={10} fill="var(--ink2)">▼ {fmtV(format, full[iMin])}</text>
            </>}
          </g>
        )}
        {data.map((d, i) => show.has(i) && <text key={i} x={x(i)} y={H - 6} textAnchor="middle" fontSize={10} fill="var(--muted)">{d.label}</text>)}
        {hover !== null && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={padT} y2={padT + ph} stroke="var(--axis)" strokeWidth={1} />
            <circle cx={x(hover)} cy={y(vals[hover])} r={4.5} fill="var(--s1)" stroke="var(--surface)" strokeWidth={2} />
          </g>
        )}
      </svg>
      {hover !== null && (
        <div className="viz-tip" style={{ left: x(hover), top: y(vals[hover]), transform: 'translate(-50%, calc(-100% - 12px))' }}>
          <div className="font-semibold">{data[hover].label}</div>
          <div>{fmtV(format, vals[hover], false)}</div>
          {data[hover].note && <div className="opacity-80">{data[hover].note}</div>}
          {hover >= cut && <div className="opacity-80">{fc ? 'Estimate' : 'Day may still be loading'}</div>}
          {mav && hover < cut && mav[hover] !== null && <div className="opacity-80">{ma}-day avg {fmtV(format, mav[hover]!)}</div>}
        </div>
      )}
    </div>
  );
}

// ---- two periods -----------------------------------------------------------
function Compare({ labels, a, b, aLabel, bLabel, format }: { labels: string[]; a: number[]; b: number[]; aLabel: string; bLabel: string; format: VizFormat }) {
  const [ref, W] = useElementWidth<HTMLDivElement>(600);
  const [hover, setHover] = useState<number | null>(null);
  const H = 230, padL = 44, padR = 14, padT = 14, padB = 24;
  const pw = Math.max(40, W - padL - padR), ph = H - padT - padB;
  const n = Math.max(a.length, b.length);
  const tk = ticks(Math.max(...a, ...b, 0) || 1);
  const top = tk[tk.length - 1] || 1;
  const x = (i: number) => padL + (n <= 1 ? pw / 2 : (i / (n - 1)) * pw);
  const y = (v: number) => padT + ph - (v / top) * ph;
  const show = labelIndexes(n, pw, 58);
  const line = (xs: number[]) => xs.map((v, i) => `${x(i)},${y(v)}`).join(' ');
  return (
    <div ref={ref} className="viz relative w-full">
      <div className="mb-1 flex flex-wrap gap-3 text-[10px] text-[color:var(--ink2)]">
        <span className="flex items-center gap-1"><span className="h-0.5 w-4 rounded" style={{ background: 'var(--s1)' }} />{aLabel}</span>
        <span className="flex items-center gap-1"><span className="h-0.5 w-4 rounded" style={{ background: 'var(--s2)' }} />{bLabel}</span>
      </div>
      <svg width={W} height={H} className="block overflow-visible"
        onMouseMove={(e) => { const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect(); const i = Math.round(((e.clientX - r.left - padL) / pw) * (n - 1)); setHover(Math.max(0, Math.min(n - 1, i))); }}
        onMouseLeave={() => setHover(null)}>
        {tk.map((t) => <g key={t}><line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} stroke={t ? 'var(--grid)' : 'var(--axis)'} strokeWidth={1} /><text x={padL - 6} y={y(t) + 3} textAnchor="end" fontSize={10} fill="var(--muted)">{fmtV(format, t)}</text></g>)}
        <polyline points={line(b)} fill="none" stroke="var(--s2)" strokeWidth={2} strokeLinejoin="round" className="viz-draw" style={{ ['--len' as string]: polyLen(line(b)) + 10 }} />
        <polyline points={line(a)} fill="none" stroke="var(--s1)" strokeWidth={2} strokeLinejoin="round" className="viz-draw" style={{ ['--len' as string]: polyLen(line(a)) + 10 }} />
        {labels.map((l, i) => show.has(i) && <text key={i} x={x(i)} y={H - 6} textAnchor="middle" fontSize={10} fill="var(--muted)">{l}</text>)}
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={padT} y2={padT + ph} stroke="var(--axis)" strokeWidth={1} />}
      </svg>
      {hover !== null && (
        <div className="viz-tip" style={{ left: x(hover), top: padT + 10, transform: 'translate(-50%, 0)' }}>
          <div className="font-semibold">{labels[hover]}</div>
          <div>{aLabel}: {fmtV(format, a[hover] ?? 0, false)}</div>
          <div className="opacity-80">{bLabel}: {fmtV(format, b[hover] ?? 0, false)}</div>
        </div>
      )}
    </div>
  );
}

// ---- part-to-whole (100% bar) ----------------------------------------------
const CAT = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)', 'var(--s5)'];
function Parts({ data, format }: { data: VizPoint[]; format: VizFormat }) {
  const rows = useMemo(() => {
    const pos = data.filter((d) => d.value > 0);
    if (pos.length <= 6) return pos;
    const head = pos.slice(0, 5);
    return [...head, { label: `Other (${pos.length - 5})`, value: pos.slice(5).reduce((s, d) => s + d.value, 0), color: 'var(--rest)' }];
  }, [data]);
  const total = rows.reduce((s, d) => s + d.value, 0) || 1;
  const { node, show, hide } = useTip();
  return (
    <div className="viz relative">
      <div className="flex h-5 w-full gap-[2px] overflow-hidden rounded-[4px]">
        {rows.map((d, i) => (
          <div key={d.label} className="viz-grow h-full" style={{ width: `${(d.value / total) * 100}%`, background: d.color ?? CAT[i % CAT.length], animationDelay: `${i * 60}ms` }}
            onMouseMove={(e) => { const r = (e.currentTarget.parentElement!.parentElement as HTMLElement).getBoundingClientRect(); show(e.clientX - r.left, e.clientY - r.top, [d.label, fmtV(format, d.value, false), `${((d.value / total) * 100).toFixed(1)}%`]); }}
            onMouseLeave={hide} />
        ))}
      </div>
      <div className="mt-3 grid grid-cols-1 gap-x-4 gap-y-1.5 sm:grid-cols-2">
        {rows.map((d, i) => (
          <div key={d.label} className="flex items-center gap-2 text-xs">
            <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: d.color ?? CAT[i % CAT.length] }} />
            <span className="min-w-0 flex-1 truncate text-[color:var(--ink2)]">{d.label}</span>
            <span className="font-semibold tabular-nums text-[color:var(--ink)]">{fmtV(format, d.value)}</span>
            <span className="w-11 text-right tabular-nums text-[color:var(--muted)]">{((d.value / total) * 100).toFixed(1)}%</span>
          </div>
        ))}
      </div>
      {node}
    </div>
  );
}

// ---- change per item -------------------------------------------------------
function Diverging({ data, format }: { data: VizPoint[]; format: VizFormat }) {
  const rows = data.slice(0, 10);
  const max = Math.max(...rows.map((d) => Math.abs(d.value)), 1);
  const { node, show, hide } = useTip();
  return (
    <div className="viz relative space-y-1.5">
      {rows.map((d, i) => {
        const w = (Math.abs(d.value) / max) * 34; // leave room for the label
        const up = d.value >= 0;
        const bad = d.color === 'bad' ? true : d.color === 'good' ? false : !up;
        return (
          <div key={d.label + i} className="grid grid-cols-[minmax(70px,30%)_1fr] items-center gap-2 text-xs"
            onMouseMove={(e) => { const r = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect(); show(e.clientX - r.left, e.clientY - r.top, [d.label, signed(format, d.value), ...(d.note ? [d.note] : [])]); }}
            onMouseLeave={hide}>
            <span className="truncate text-[color:var(--ink2)]" title={d.label}>{d.label}</span>
            <span className="relative h-4">
              <span className="absolute inset-y-[-3px] left-1/2 w-px bg-[color:var(--axis)]" />
              <span className={`${up ? 'viz-grow' : 'viz-grow-r'} absolute inset-y-0.5 ${up ? 'rounded-r-[4px]' : 'rounded-l-[4px]'}`}
                style={{ [up ? 'left' : 'right']: '50%', width: `${Math.max(0.6, w)}%`, background: bad ? 'var(--bad)' : 'var(--good)', animationDelay: `${i * 40}ms` }} />
              <span className="absolute top-1/2 -translate-y-1/2 whitespace-nowrap text-[10.5px] font-bold tabular-nums"
                style={{ [up ? 'left' : 'right']: `calc(50% + ${w}% + 4px)`, color: bad ? 'var(--bad-ink)' : 'var(--good-ink)' }}>
                {up ? '▲' : '▼'} {signed(format, d.value)}
              </span>
            </span>
          </div>
        );
      })}
      {node}
    </div>
  );
}

// ---- waterfall ---------------------------------------------------------------
function Waterfall({ start, steps, end, format }: { start: VizPoint; steps: VizPoint[]; end: VizPoint; format: VizFormat }) {
  const [ref, W] = useElementWidth<HTMLDivElement>(600);
  const H = 240, padL = 46, padR = 8, padT = 20, padB = 34;
  const pw = Math.max(40, W - padL - padR), ph = H - padT - padB;
  const bars: { label: string; from: number; to: number; kind: 'total' | 'up' | 'down' | 'end'; v: number }[] = [];
  let run = start.value;
  bars.push({ label: start.label, from: 0, to: run, kind: 'total', v: run });
  for (const s of steps) { bars.push({ label: s.label, from: run, to: run + s.value, kind: s.value >= 0 ? 'up' : 'down', v: s.value }); run += s.value; }
  bars.push({ label: end.label, from: 0, to: end.value, kind: 'end', v: end.value });
  const hiV = Math.max(...bars.map((b) => Math.max(b.from, b.to)), 1);
  // zoom in on the part that changes (totals get a break mark), so small steps stay visible
  const levels = bars.flatMap((b) => (b.kind === 'total' || b.kind === 'end' ? [b.to] : [b.from, b.to]));
  const minLevel = Math.min(...levels);
  const zoom = minLevel > 0 && (hiV - minLevel) / hiV < 0.5;
  const lo = zoom ? Math.max(0, minLevel - (hiV - minLevel) * 1.5) : Math.min(0, ...bars.map((b) => Math.min(b.from, b.to)));
  const span = hiV - lo || 1;
  const y = (v: number) => padT + ph - ((v - lo) / span) * ph;
  const slot = pw / bars.length;
  const bw = Math.min(40, slot * 0.6);
  const { node, show, hide } = useTip();
  const tk = (() => { const span2 = hiV - lo; const st = ticks(span2, 4)[1] || 1; const out: number[] = []; for (let v = Math.ceil(lo / st) * st; v <= hiV + st * 0.01; v += st) out.push(v); return out; })();
  return (
    <div ref={ref} className="viz relative w-full">
      {zoom && <p className="mb-1 text-[10px] text-[color:var(--muted)]">Axis starts at {fmtV(format, lo)} to show the changes clearly (break mark on the totals).</p>}
      <svg width={W} height={H} className="block overflow-visible">
        {tk.map((t) => <g key={t}><line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} stroke={t ? 'var(--grid)' : 'var(--axis)'} strokeWidth={1} /><text x={padL - 6} y={y(t) + 3} textAnchor="end" fontSize={10} fill="var(--muted)">{fmtV(format, t)}</text></g>)}
        {bars.map((b, i) => {
          const x = padL + slot * i + (slot - bw) / 2;
          const yt = y(Math.max(b.from, b.to)), yb = y(Math.max(lo, Math.min(b.from, b.to)));
          const fill = b.kind === 'total' ? 'var(--s2)' : b.kind === 'end' ? 'var(--s1)' : b.kind === 'up' ? 'var(--good)' : 'var(--bad)';
          return (
            <g key={i} onMouseMove={() => show(x + bw / 2, yt, [b.label, b.kind === 'up' || b.kind === 'down' ? signed(format, b.v) : fmtV(format, b.v, false)])} onMouseLeave={hide}>
              <rect x={x} y={yt} width={bw} height={Math.max(1.5, yb - yt)} rx={3} fill={fill} className="viz-rise" style={{ animationDelay: `${i * 90}ms` }} />
              {zoom && (b.kind === 'total' || b.kind === 'end') && <path d={`M${x - 2},${yb - 10} l${bw / 4 + 1},-4 l${bw / 4},4 l${bw / 4},-4 l${bw / 4 + 1},4`} fill="none" stroke="var(--surface)" strokeWidth={2.5} />}
              {i < bars.length - 1 && <line x1={x + bw} x2={x + slot} y1={y(b.to)} y2={y(b.to)} stroke="var(--axis)" strokeWidth={1} />}
              <text x={x + bw / 2} y={yt - 5} textAnchor="middle" fontSize={10.5} fontWeight={700} fill={b.kind === 'up' ? 'var(--good-ink)' : b.kind === 'down' ? 'var(--bad-ink)' : 'var(--ink)'}>
                {b.kind === 'up' || b.kind === 'down' ? signed(format, b.v) : fmtV(format, b.v)}
              </text>
              <text x={x + bw / 2} y={H - 18} textAnchor="middle" fontSize={10} fill="var(--ink2)">{b.label.length > 14 ? `${b.label.slice(0, 13)}…` : b.label}</text>
            </g>
          );
        })}
      </svg>
      {node}
    </div>
  );
}

// ---- funnel ------------------------------------------------------------------
const ORD = ['var(--q6)', 'var(--q5)', 'var(--q4)', 'var(--q3)', 'var(--q3)'];
function Funnel({ stages }: { stages: VizPoint[] }) {
  const first = stages[0]?.value || 1;
  return (
    <div className="viz space-y-1">
      {stages.map((s, i) => {
        const prev = i ? stages[i - 1].value : s.value;
        const drop = prev - s.value;
        return (
          <div key={s.label}>
            {i > 0 && drop > 0 && (
              <p className="py-0.5 text-center text-[10px] text-[color:var(--bad-ink)]">▼ {formatNumber(drop)} dropped{stages[i].note ? ` · ${stages[i].note}` : ''}</p>
            )}
            <div className="grid grid-cols-[minmax(90px,28%)_1fr_auto] items-center gap-2 text-xs">
              <span className="truncate text-[color:var(--ink2)]">{s.label}</span>
              <span className="relative flex h-6 justify-center">
                <span className="viz-fade h-full rounded-[4px]" style={{ width: `${Math.max(2, (s.value / first) * 100)}%`, background: ORD[Math.min(i, ORD.length - 1)], animationDelay: `${i * 120}ms` }} />
              </span>
              <span className="w-24 whitespace-nowrap text-right tabular-nums">
                <b className="text-[color:var(--ink)]">{formatNumber(s.value)}</b>
                <span className="ml-1 text-[color:var(--muted)]">{((s.value / first) * 100).toFixed(0)}%</span>
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Length of a polyline (for the draw-in animation), from points or an SVG points string. */
function polyLen(p: [number, number][] | string): number {
  const pts: [number, number][] = typeof p === 'string' ? p.trim().split(/\s+/).map((xy) => xy.split(',').map(Number) as [number, number]) : p;
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return L || 1;
}

// ---- calendar heatmap ----------------------------------------------------------
function Heat({ days, format }: { days: { date: string; value: number }[]; format: VizFormat }) {
  const { node, show, hide } = useTip();
  const [ref, W] = useElementWidth<HTMLDivElement>(600);
  if (!days.length) return null;
  const vals = days.map((d) => d.value).filter((v) => v > 0).sort((a, b) => a - b);
  const q = (p: number) => vals[Math.min(vals.length - 1, Math.floor(p * vals.length))] ?? 0;
  const cuts = [q(0.2), q(0.4), q(0.6), q(0.8), q(0.95)];
  const step = (v: number) => (v <= 0 ? -1 : cuts.findIndex((c) => v <= c) === -1 ? 5 : cuts.findIndex((c) => v <= c));
  const shades = ['var(--q1)', 'var(--q2)', 'var(--q3)', 'var(--q4)', 'var(--q5)', 'var(--q6)'];
  const first = new Date(`${days[0].date}T00:00:00`);
  const lead = (first.getDay() + 6) % 7;
  const cells: ({ date: string; value: number } | null)[] = [...new Array(lead).fill(null), ...days];
  const weeks = Math.ceil(cells.length / 7);
  const gap = 3;
  // cells grow to fill the card (12–30px), so short ranges don't leave a big empty space
  const cs = Math.max(12, Math.min(30, Math.floor((W - 36) / weeks) - gap));
  const WD = ['Mon', '', 'Wed', '', 'Fri', '', 'Sun'];
  const ML = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  // month label over the week that holds the 1st (or the first week)
  const months: { col: number; label: string }[] = [];
  for (let w = 0; w < weeks; w++) {
    const wk = cells.slice(w * 7, w * 7 + 7).filter(Boolean) as { date: string }[];
    const firstOf = wk.find((c) => c.date.endsWith('-01')) ?? (w === 0 ? wk[0] : undefined);
    if (firstOf) months.push({ col: w, label: ML[Number(firstOf.date.slice(5, 7)) - 1] });
  }
  return (
    <div ref={ref} className="viz relative overflow-x-auto">
      <div className="relative mb-1 h-3" style={{ marginLeft: 30 }}>
        {months.map((m) => <span key={m.col} className="absolute text-[9px] text-[color:var(--muted)]" style={{ left: m.col * (cs + gap) }}>{m.label}</span>)}
      </div>
      <div className="flex gap-2">
        <div className="flex w-[22px] flex-col" style={{ gap }}>{WD.map((w, i) => <span key={i} className="flex items-center text-[9px] text-[color:var(--muted)]" style={{ height: cs }}>{w}</span>)}</div>
        <div className="grid grid-flow-col" style={{ gridTemplateRows: `repeat(7, ${cs}px)`, gridAutoColumns: `${cs}px`, gap }}>
          {Array.from({ length: weeks * 7 }, (_, k) => {
            const c = cells[k];
            if (!c) return <span key={k} />;
            const s = step(c.value);
            return (
              <span key={k} className="viz-fade rounded-[3px]" style={{ background: s < 0 ? 'var(--grid)' : shades[s], animationDelay: `${k * 6}ms` }}
                onMouseMove={(e) => { const r = (e.currentTarget.closest('.viz') as HTMLElement).getBoundingClientRect(); show(e.clientX - r.left, e.clientY - r.top, [new Date(`${c.date}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }), fmtV(format, c.value, false)]); }}
                onMouseLeave={hide} />
            );
          })}
        </div>
      </div>
      <div className="mt-2 flex items-center gap-1 text-[9px] text-[color:var(--muted)]">
        <span className="h-2.5 w-2.5 rounded-[2px]" style={{ background: 'var(--grid)' }} /> No sales <span className="w-2" /> Less {shades.map((s) => <span key={s} className="h-2.5 w-2.5 rounded-[2px]" style={{ background: s }} />)} More
      </div>
      {node}
    </div>
  );
}

// ---- concentration curve ----------------------------------------------------------
function Lorenz({ values, unit }: { values: number[]; unit: string }) {
  const [ref, W] = useElementWidth<HTMLDivElement>(500);
  const H = 210, pad = 36;
  const sorted = [...values].filter((v) => v > 0).sort((a, b) => b - a);
  const tot = sorted.reduce((s, v) => s + v, 0) || 1;
  let cum = 0;
  const pts = [{ x: 0, y: 0 }, ...sorted.map((v, i) => { cum += v; return { x: (i + 1) / sorted.length, y: cum / tot }; })];
  const pw = W - pad - 10, ph = H - 20 - 24;
  const X = (x: number) => pad + x * pw, Y = (y: number) => 20 + ph - y * ph;
  const at20 = pts.find((p) => p.x >= 0.2) ?? pts[pts.length - 1];
  return (
    <div ref={ref} className="viz w-full">
      <svg width={W} height={H} className="block overflow-visible">
        {[0, 0.25, 0.5, 0.75, 1].map((t) => <g key={t}><line x1={pad} x2={pad + pw} y1={Y(t)} y2={Y(t)} stroke={t ? 'var(--grid)' : 'var(--axis)'} /><text x={pad - 5} y={Y(t) + 3} fontSize={10} textAnchor="end" fill="var(--muted)">{t * 100}%</text></g>)}
        <line x1={X(0)} y1={Y(0)} x2={X(1)} y2={Y(1)} stroke="var(--rest)" strokeWidth={1} />
        <polyline points={pts.map((p) => `${X(p.x)},${Y(p.y)}`).join(' ')} fill="none" stroke="var(--s1)" strokeWidth={2} className="viz-draw" style={{ ['--len' as string]: polyLen(pts.map((p) => [X(p.x), Y(p.y)] as [number, number])) + 10 }} />
        <circle cx={X(at20.x)} cy={Y(at20.y)} r={4.5} fill="var(--s1)" stroke="var(--surface)" strokeWidth={2} />
        <text x={X(at20.x) + 8} y={Y(at20.y) + 14} fontSize={11} fontWeight={700} fill="var(--ink)">Top {Math.round(at20.x * 100)}% of {unit} → {Math.round(at20.y * 100)}%</text>
        <text x={pad + pw} y={H - 6} textAnchor="end" fontSize={10} fill="var(--muted)">% of {unit}, best first →</text>
        <text x={X(0.62)} y={Y(0.55)} fontSize={9.5} fill="var(--muted)" transform={`rotate(${-Math.atan(ph / pw) * 57.3} ${X(0.62)} ${Y(0.55)})`}>equal share</text>
      </svg>
    </div>
  );
}

// ---- meters ------------------------------------------------------------------------
function Meters({ items }: { items: { label: string; value: number; benchmark?: number; benchLabel?: string; goodHigh?: boolean }[] }) {
  return (
    <div className="viz space-y-3">
      {items.map((m, i) => {
        const v = Math.max(0, Math.min(100, m.value));
        const better = m.benchmark === undefined ? null : (m.goodHigh ?? true) ? m.value >= m.benchmark : m.value <= m.benchmark;
        return (
          <div key={m.label} className="text-xs">
            <div className="mb-1 flex items-baseline justify-between gap-2">
              <span className="text-[color:var(--ink2)]">{m.label}</span>
              <span className="tabular-nums">
                <b className="text-[color:var(--ink)]">{Number.isFinite(m.value) ? `${m.value.toFixed(1)}%` : '—'}</b>
                {better !== null && <span className="ml-1.5 font-semibold" style={{ color: better ? 'var(--good-ink)' : 'var(--bad-ink)' }}>{better ? '✓ better' : '✕ worse'} than {m.benchLabel ?? 'usual'}</span>}
              </span>
            </div>
            <div className="relative h-2.5 rounded-full" style={{ background: 'var(--grid)' }}>
              <div className="viz-grow h-full rounded-full" style={{ width: `${v}%`, background: better === null ? 'var(--s1)' : better ? 'var(--good)' : 'var(--bad)', animationDelay: `${i * 80}ms` }} />
              {m.benchmark !== undefined && (
                <span className="absolute -top-1 h-[18px] w-0.5 rounded bg-[color:var(--ink)]" style={{ left: `${Math.max(0, Math.min(100, m.benchmark))}%` }} title={`${m.benchLabel ?? 'Usual'}: ${m.benchmark.toFixed(1)}%`} />
              )}
            </div>
            {m.benchmark !== undefined && <p className="mt-0.5 text-[10px] text-[color:var(--muted)]">Marker = {m.benchLabel ?? 'usual'} {m.benchmark.toFixed(1)}%</p>}
          </div>
        );
      })}
    </div>
  );
}
