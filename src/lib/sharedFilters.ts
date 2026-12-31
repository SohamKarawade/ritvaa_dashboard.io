/**
 * Filters shared between the online (OMS) dashboard and the store (Odoo)
 * dashboard. The SAME file is in both projects — keep them identical.
 *
 * Only the filters both dashboards have are shared:
 *   date range, category, collection, brand
 *
 * How: each dashboard writes its current values to sessionStorage; the other
 * one (the store page runs inside the online page) gets a "storage" event and
 * applies them. sessionStorage resets when the browser tab is closed.
 */

export type SharedPreset =
  | 'today' | 'yesterday' | '7d' | '30d' | '90d'
  | 'this_month' | 'last_month' | 'custom' | 'full';

export interface SharedFilters {
  /** Preset as chosen, plus the actual dates it means (YYYY-MM-DD; '' = open). */
  date: { preset: SharedPreset; start: string; end: string };
  /** 'All' or an exact value. */
  category: string;
  collection: string;
  brand: string;
  /** Which dashboard wrote it last. */
  source: 'online' | 'store';
}

const KEY = 'ritvaa.sharedFilters';

function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Actual start / end dates (local calendar, today = real today) for a preset. */
export function resolvePreset(preset: SharedPreset, customStart = '', customEnd = ''): { start: string; end: string } {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const minus = (n: number) => { const d = new Date(today); d.setDate(d.getDate() - n); return d; };
  switch (preset) {
    case 'today': return { start: ymd(today), end: ymd(today) };
    case 'yesterday': return { start: ymd(minus(1)), end: ymd(minus(1)) };
    case '7d': return { start: ymd(minus(6)), end: ymd(today) };
    case '30d': return { start: ymd(minus(29)), end: ymd(today) };
    case '90d': return { start: ymd(minus(89)), end: ymd(today) };
    case 'this_month': return { start: ymd(new Date(today.getFullYear(), today.getMonth(), 1)), end: ymd(today) };
    case 'last_month': return {
      start: ymd(new Date(today.getFullYear(), today.getMonth() - 1, 1)),
      end: ymd(new Date(today.getFullYear(), today.getMonth(), 0)),
    };
    case 'custom': return { start: customStart, end: customEnd };
    case 'full':
    default: return { start: '', end: '' };
  }
}

export function readShared(): SharedFilters | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as SharedFilters) : null;
  } catch {
    return null;
  }
}

export function writeShared(f: SharedFilters): void {
  try {
    const next = JSON.stringify(f);
    if (sessionStorage.getItem(KEY) !== next) sessionStorage.setItem(KEY, next);
  } catch {
    /* storage unavailable — dashboards just won't be linked */
  }
}

/** Calls `cb` when the OTHER dashboard changes the shared filters. */
export function onSharedChange(cb: (f: SharedFilters) => void): () => void {
  const handler = (e: StorageEvent) => {
    if (e.key !== KEY || !e.newValue) return;
    try {
      cb(JSON.parse(e.newValue) as SharedFilters);
    } catch {
      /* ignore bad data */
    }
  };
  window.addEventListener('storage', handler);
  return () => window.removeEventListener('storage', handler);
}

/** Use `value` only if this dashboard actually has it, otherwise 'All'. */
export function pickKnown(value: string, known: string[]): string {
  if (!value || value === 'All') return 'All';
  if (known.length === 0) return value; // options not loaded yet — keep it
  return known.includes(value) ? value : 'All';
}
