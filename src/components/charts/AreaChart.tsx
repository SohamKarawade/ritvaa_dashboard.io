import { chartClickHandler } from '@/lib/clickIntent';
import { shareRows, useExportTable, valueHeader, round } from '@/lib/excelExport';
import { useState, useMemo, useId, useRef, useEffect } from 'react';
import { labelIndexes, useElementWidth, useRevealProgress } from '@/lib/anim';
import { formatCurrency, formatNumber } from '@/lib/format';

interface LineDatum {
  label: string;
  value: number;
}

interface AreaChartProps {
  data: LineDatum[];
  height?: number;
  color?: string;
  color2?: string;
  valueFormat?: 'currency' | 'number';
  animateKey?: string;
  showTrendline?: boolean;
  /** Single click on a point: filter by it. Double click: products for it. */
  onSelect?: (index: number) => void;
  onOpen?: (index: number) => void;
  /** Index of the point the dashboard is filtered by (drawn highlighted). */
  activeIndex?: number;
}

export function AreaChart({
  data,
  height = 240,
  color = '#8b5cf6',
  color2 = '#06b6d4',
  valueFormat = 'currency',
  showTrendline = false,
  onSelect,
  onOpen,
  activeIndex,
}: AreaChartProps) {
  useExportTable(data.map((d) => ({ Period: d.label, [valueHeader(valueFormat)]: round(d.value) })), { chart: true });
  const [ref, progress] = useRevealProgress<HTMLDivElement>(600);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  // SVG element ids must be simple tokens. animateKey is a JSON string (with
  // quotes/braces/colons) that is invalid inside url(#...) — using it there is
  // what made the fill silently fail and render black. useId gives a unique,
  // safe token per chart instance so Revenue and Orders don't collide either.
  const revealKey = useId().replace(/[^a-zA-Z0-9_-]/g, '');

  // Drawn at the real on-screen width, so nothing is squeezed on phones.
  const [boxRef, width] = useElementWidth<HTMLDivElement>(800);
  const narrow = width < 520;
  const pad = { top: 20, right: narrow ? 10 : 20, bottom: 30, left: narrow ? 40 : 50 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;

  const rawMax = Math.max(...data.map((d) => d.value), 1);
  // Small counts: an axis of 0..4 so the labels are whole numbers.
  const max = valueFormat === 'number' && rawMax < 4 ? 4 : rawMax;
  const min = 0;

  const points = useMemo(() => {
    if (data.length === 0) return [];
    return data.map((d, i) => {
      const x = pad.left + (data.length === 1 ? innerW / 2 : (i / (data.length - 1)) * innerW);
      const y = pad.top + innerH - ((d.value - min) / (max - min)) * innerH;
      return { x, y, ...d };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, max, innerW, innerH, pad.left, pad.top, min]);

  // Smooth path using Catmull-Rom → Bezier
  const linePath = useMemo(() => {
    if (points.length === 0) return '';
    if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
    let path = `M ${points[0].x} ${points[0].y}`;
    for (let i = 0; i < points.length - 1; i++) {
      const p0 = points[i === 0 ? 0 : i - 1];
      const p1 = points[i];
      const p2 = points[i + 1];
      const p3 = points[i + 2 < points.length ? i + 2 : i + 1];
      const cp1x = p1.x + (p2.x - p0.x) / 6;
      const floor = pad.top + innerH;
      const cp1y = Math.min(floor, p1.y + (p2.y - p0.y) / 6);
      const cp2x = p2.x - (p3.x - p1.x) / 6;
      const cp2y = Math.min(floor, p2.y - (p3.y - p1.y) / 6);
      path += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${p2.x} ${p2.y}`;
    }
    return path;
  }, [points]);

  const areaPath = useMemo(() => {
    if (linePath === '' || points.length === 0) return '';
    return `${linePath} L ${points[points.length - 1].x} ${pad.top + innerH} L ${points[0].x} ${pad.top + innerH} Z`;
  }, [linePath, points, pad.top, innerH]);

  // Measure the real line length so the draw-in animation ends exactly at the
  // last point instead of using a fixed guess.
  const lineRef = useRef<SVGPathElement>(null);
  const [pathLen, setPathLen] = useState(2000);
  useEffect(() => {
    if (lineRef.current) {
      const len = lineRef.current.getTotalLength();
      if (len && Math.abs(len - pathLen) > 1) setPathLen(len);
    }
  }, [linePath, pathLen]);
  const totalLen = pathLen;
  const dashOffset = totalLen * (1 - progress);

  // Linear-regression trendline across the points
  const trend = useMemo(() => {
    if (!showTrendline || points.length < 2) return null;
    const n = points.length;
    const xs = points.map((_, i) => i);
    const ys = points.map((p) => p.value);
    const sumX = xs.reduce((a, b) => a + b, 0);
    const sumY = ys.reduce((a, b) => a + b, 0);
    const sumXY = xs.reduce((a, x, i) => a + x * ys[i], 0);
    const sumXX = xs.reduce((a, x) => a + x * x, 0);
    const slope = (n * sumXY - sumX * sumY) / (n * sumXX - sumX * sumX);
    const intercept = (sumY - slope * sumX) / n;
    const y1 = pad.top + innerH - ((intercept - min) / (max - min)) * innerH;
    const y2 = pad.top + innerH - ((intercept + slope * (n - 1) - min) / (max - min)) * innerH;
    return { x1: pad.left, y1, x2: pad.left + innerW, y2 };
  }, [showTrendline, points, innerH, innerW, pad.left, pad.top, min, max]);

  const gridLines = [0, 0.25, 0.5, 0.75, 1].map((t) => pad.top + innerH - t * innerH);
  const gridValues = [0, 0.25, 0.5, 0.75, 1].map((t) => max * t);

  const handleMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * width;
    let closest = 0;
    let closestDist = Infinity;
    points.forEach((p, i) => {
      const dist = Math.abs(p.x - x);
      if (dist < closestDist) {
        closestDist = dist;
        closest = i;
      }
    });
    setHoverIdx(closest);
  };

  const xShown = labelIndexes(points.length, innerW, narrow ? 58 : 70);

  const fmt = (v: number, compact = true) =>
    valueFormat === 'currency' ? formatCurrency(v, compact) : formatNumber(v);

  return (
    <div ref={ref} className="w-full relative" style={{ height }}>
      <div ref={boxRef} className="h-full w-full">
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className="block"
        onMouseMove={handleMove}
        onMouseLeave={() => setHoverIdx(null)}
        onClick={(e) => {
          if (hoverIdx !== null) chartClickHandler(hoverIdx, { onSelect, onOpen })(e);
        }}
        style={{ cursor: (onSelect || onOpen) && hoverIdx !== null ? 'pointer' : 'default' }}
      >
        <defs>
          <linearGradient id={`area-grad-${revealKey}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.65" />
            <stop offset="45%" stopColor={color2} stopOpacity="0.35" />
            <stop offset="100%" stopColor={color2} stopOpacity="0.05" />
          </linearGradient>
          <linearGradient id={`line-grad-${revealKey}`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor={color} />
            <stop offset="100%" stopColor={color2} />
          </linearGradient>
          <linearGradient id={`trend-grad-${revealKey}`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#f59e0b" />
            <stop offset="50%" stopColor="#ec4899" />
            <stop offset="100%" stopColor="#8b5cf6" />
          </linearGradient>
          <filter id={`glow-${revealKey}`}>
            <feGaussianBlur stdDeviation="3" result="coloredBlur" />
            <feMerge>
              <feMergeNode in="coloredBlur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Grid lines */}
        {gridLines.map((y, i) => (
          <g key={i}>
            <line
              x1={pad.left}
              y1={y}
              x2={width - pad.right}
              y2={y}
              stroke="currentColor"
              className="text-ink-200 dark:text-white/15"
              strokeWidth="1"
              strokeDasharray="4 4"
              opacity={0.5}
            />
            <text
              x={pad.left - 8}
              y={y + 4}
              textAnchor="end"
              className="fill-ink-400 dark:fill-white/40"
              fontSize="10"
            >
              {fmt(gridValues[i])}
            </text>
          </g>
        ))}

        {/* Area fill */}
        {areaPath && (
          <path
            d={areaPath}
            fill={`url(#area-grad-${revealKey})`}
            opacity={progress}
            style={{ transition: 'opacity 0.5s' }}
          />
        )}

        {/* Line */}
        {linePath && (
          <path
            ref={lineRef}
            d={linePath}
            fill="none"
            stroke={`url(#line-grad-${revealKey})`}
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray={totalLen}
            strokeDashoffset={dashOffset}
            filter={`url(#glow-${revealKey})`}
          />
        )}

        {/* Trendline */}
        {trend && (
          <line
            x1={trend.x1}
            y1={trend.y1}
            x2={trend.x2}
            y2={trend.y2}
            stroke={`url(#trend-grad-${revealKey})`}
            strokeWidth="2"
            strokeDasharray="6 4"
            opacity={progress * 0.7}
            strokeLinecap="round"
          />
        )}

        {/* Selected (filtered) point */}
        {activeIndex !== undefined && points[activeIndex] && (
          <g>
            <line
              x1={points[activeIndex].x}
              y1={pad.top}
              x2={points[activeIndex].x}
              y2={pad.top + innerH}
              stroke={color2}
              strokeWidth="2"
              opacity="0.8"
            />
            <circle cx={points[activeIndex].x} cy={points[activeIndex].y} r="7" fill={color2} opacity="0.35" />
            <circle cx={points[activeIndex].x} cy={points[activeIndex].y} r="4.5" fill="white" stroke={color2} strokeWidth="2.5" />
          </g>
        )}

        {/* Hover marker */}
        {hoverIdx !== null && points[hoverIdx] && (
          <g>
            <circle cx={points[hoverIdx].x} cy={points[hoverIdx].y} r="6" fill={color} opacity="0.3" />
            <circle cx={points[hoverIdx].x} cy={points[hoverIdx].y} r="4" fill="white" stroke={color} strokeWidth="2" />
            <line
              x1={points[hoverIdx].x}
              y1={pad.top}
              x2={points[hoverIdx].x}
              y2={pad.top + innerH}
              stroke={color}
              strokeWidth="1"
              strokeDasharray="3 3"
              opacity="0.4"
            />
          </g>
        )}

        {/* X labels — only as many as fit */}
        {points.map((p, i) => {
          if (!xShown.has(i)) return null;
          return (
            <text
              key={i}
              x={p.x}
              y={height - 8}
              textAnchor={i === 0 && narrow ? 'start' : i === points.length - 1 ? 'end' : 'middle'}
              className="fill-ink-400 dark:fill-white/40"
              fontSize="10"
            >
              {p.label}
            </text>
          );
        })}
      </svg>
      </div>

      {/* Tooltip */}
      {hoverIdx !== null && points[hoverIdx] && (
        <div
          className="absolute rounded-lg border border-ink-200 dark:border-white/10 bg-white dark:bg-slate-800 px-3 py-2 shadow-lg pointer-events-none z-20 animate-fade-in"
          style={{
            left: `${(points[hoverIdx].x / width) * 100}%`,
            top: 0,
            transform: points[hoverIdx].x / width < 0.2 ? 'none' : points[hoverIdx].x / width > 0.8 ? 'translateX(-100%)' : 'translateX(-50%)',
          }}
        >
          <p className="text-xs font-semibold text-ink-900 dark:text-white">{points[hoverIdx].label}</p>
          <p className="text-sm font-bold gradient-text">{fmt(points[hoverIdx].value)}</p>
        </div>
      )}
    </div>
  );
}
