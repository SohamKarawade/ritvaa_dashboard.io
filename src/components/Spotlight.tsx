// ---------------------------------------------------------------------------
//  Spotlight — a full-screen photo viewer for a list of products (Trending and
//  Smart Pricing pages). Big photo, its numbers, a strip of the other
//  products; ← / → to move, Esc or ✕ to close. "Stock & details" opens the
//  usual SKU popup.
// ---------------------------------------------------------------------------

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, ExternalLink, Gem, PackageSearch, X } from 'lucide-react';
import { shopifyImage } from '@/lib/analytics';
import { openSkuDetail } from '@/components/StockDetail';

/** A photo that can't load is hidden (the gem placeholder behind it shows). */
export const hideBroken = (e: { currentTarget: HTMLImageElement }) => { e.currentTarget.style.visibility = 'hidden'; };

export interface SpotStat { label: string; value: string; tone?: 'good' | 'bad' | 'brand' }
export interface SpotItem {
  key: string;
  sku: string;
  name: string;
  image: string | null;
  url: string | null;
  subtitle: string;
  badge?: { text: string; from: string; to: string };
  stats: SpotStat[];
  note?: string;
  /** Small bar sparkline (e.g. demand per week) */
  bars?: { values: number[]; label: string };
}

const TONE: Record<string, string> = {
  good: 'text-emerald-600 dark:text-emerald-300',
  bad: 'text-rose-600 dark:text-rose-300',
  brand: 'text-brand-600 dark:text-brand-200',
};

export function Spotlight({ items, index, onIndex, onClose }: { items: SpotItem[]; index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const it = items[index];
  const [zoom, setZoom] = useState<{ x: number; y: number } | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') onIndex((index + 1) % items.length);
      else if (e.key === 'ArrowLeft') onIndex((index - 1 + items.length) % items.length);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [index, items.length, onClose, onIndex]);
  useEffect(() => {
    strip.current?.querySelector<HTMLElement>(`[data-i="${index}"]`)?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    setZoom(null);
  }, [index]);
  if (!it) return null;
  const maxBar = Math.max(1, ...(it.bars?.values ?? [0]));

  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-center justify-center p-2 sm:p-6 animate-fade-in" role="dialog" aria-modal="true" aria-label={it.name}>
      <div className="absolute inset-0 bg-ink-950/80 backdrop-blur-md" onClick={onClose} />
      <div className="relative flex h-full max-h-[880px] w-full max-w-6xl flex-col overflow-hidden rounded-3xl border border-white/10 bg-white dark:bg-ink-900 shadow-2xl">
        <button onClick={onClose} className="absolute right-3 top-3 z-20 rounded-full bg-black/50 p-2 text-white hover:bg-black/70" aria-label="Close"><X className="h-5 w-5" /></button>
        <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[1.25fr_1fr]">
          {/* photo */}
          <div
            className="relative min-h-[260px] overflow-hidden bg-gradient-to-br from-brand-500/10 via-transparent to-cyan-500/10"
            onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setZoom({ x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 }); }}
            onMouseLeave={() => setZoom(null)}
          >
            <div className="absolute inset-0 flex items-center justify-center"><Gem className="h-20 w-20 text-brand-400/50" /></div>
            {it.image && (
              <img
                onError={hideBroken}
                key={it.key}
                src={shopifyImage(it.image, 1100)}
                alt={it.name}
                className="absolute inset-0 h-full w-full object-contain transition-transform duration-300 animate-fade-in"
                style={zoom ? { transform: 'scale(1.9)', transformOrigin: `${zoom.x}% ${zoom.y}%` } : undefined}
              />
            )}
            {it.badge && (
              <span className="absolute left-4 top-4 rounded-full px-3 py-1 text-xs font-bold text-white shadow-lg" style={{ background: `linear-gradient(135deg, ${it.badge.from}, ${it.badge.to})` }}>{it.badge.text}</span>
            )}
            <button onClick={() => onIndex((index - 1 + items.length) % items.length)} className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full bg-black/45 p-2.5 text-white hover:bg-black/70" aria-label="Previous"><ChevronLeft className="h-5 w-5" /></button>
            <button onClick={() => onIndex((index + 1) % items.length)} className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full bg-black/45 p-2.5 text-white hover:bg-black/70" aria-label="Next"><ChevronRight className="h-5 w-5" /></button>
            <span className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-black/50 px-3 py-1 text-[11px] text-white/90">{index + 1} / {items.length} · hover to zoom</span>
          </div>
          {/* details */}
          <div className="flex min-h-0 flex-col overflow-y-auto p-5 sm:p-7">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-brand-600 dark:text-brand-300">{it.subtitle}</p>
            <h2 className="mt-1 font-display text-xl sm:text-2xl font-bold leading-tight text-ink-900 dark:text-white">{it.name}</h2>
            {it.sku && <p className="mt-1 font-mono text-xs text-ink-500 dark:text-white/50">{it.sku}</p>}
            <div className="mt-5 grid grid-cols-2 gap-2.5">
              {it.stats.map((s) => (
                <div key={s.label} className="rounded-2xl border border-ink-200/70 dark:border-white/10 bg-ink-50/70 dark:bg-white/[0.04] px-3.5 py-2.5">
                  <p className="text-[10px] uppercase tracking-wider text-ink-500 dark:text-white/45">{s.label}</p>
                  <p className={`mt-0.5 text-lg font-bold ${s.tone ? TONE[s.tone] : 'text-ink-900 dark:text-white'}`}>{s.value}</p>
                </div>
              ))}
            </div>
            {it.bars && it.bars.values.length > 1 && (
              <div className="mt-5">
                <p className="text-[10px] uppercase tracking-wider text-ink-500 dark:text-white/45">{it.bars.label}</p>
                <div className="mt-2 flex h-16 items-end gap-1">
                  {it.bars.values.map((v, i) => (
                    <div key={i} className="flex-1 rounded-t-md bg-gradient-to-t from-brand-500 to-cyan-400" style={{ height: `${Math.max(4, (v / maxBar) * 100)}%`, opacity: 0.45 + 0.55 * (i / (it.bars!.values.length - 1)) }} title={`${Math.round(v * 10) / 10}`} />
                  ))}
                </div>
              </div>
            )}
            {it.note && <p className="mt-5 rounded-2xl bg-brand-500/10 px-4 py-3 text-sm leading-relaxed text-ink-700 dark:text-white/80">{it.note}</p>}
            <div className="mt-auto flex flex-wrap gap-2 pt-5">
              {it.sku && (
                <button onClick={() => openSkuDetail(it.sku, items.map((x) => x.sku).filter(Boolean))} className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-brand-500 to-cyan-500 px-4 py-2 text-sm font-semibold text-white shadow-glow">
                  <PackageSearch className="h-4 w-4" /> Stock & details
                </button>
              )}
              {it.url && (
                <a href={it.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-xl border border-ink-200 dark:border-white/15 px-4 py-2 text-sm font-medium text-ink-700 dark:text-white/80 hover:bg-ink-100 dark:hover:bg-white/10">
                  <ExternalLink className="h-4 w-4" /> View on website
                </a>
              )}
            </div>
          </div>
        </div>
        {/* strip */}
        <div ref={strip} className="flex gap-2 overflow-x-auto border-t border-ink-200/70 dark:border-white/10 bg-ink-50/80 dark:bg-black/30 p-2.5">
          {items.map((x, i) => (
            <button key={x.key} data-i={i} onClick={() => onIndex(i)} title={x.name}
              className={`relative h-14 w-14 shrink-0 overflow-hidden rounded-xl border-2 transition-all ${i === index ? 'border-brand-500 scale-105' : 'border-transparent opacity-60 hover:opacity-100'}`}>
              <Gem className="absolute inset-0 m-auto h-6 w-6 text-brand-400" />{x.image && <img onError={hideBroken} src={shopifyImage(x.image, 120)} alt="" loading="lazy" className="relative h-full w-full object-cover" />}
            </button>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}
