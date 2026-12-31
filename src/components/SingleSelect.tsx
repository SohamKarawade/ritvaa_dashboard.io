import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export interface SingleOption {
  value: string;
  /** e.g. number of products, shown on the right. */
  count?: number;
}

interface SingleSelectProps {
  label: string;
  /** Word for the "All …" row, e.g. "vendors". */
  allLabel: string;
  options: SingleOption[];
  /** Picked value, or undefined for all. */
  value: string | undefined;
  onChange: (next: string | undefined) => void;
  /** Count shown on the "All …" row. */
  totalCount?: number;
  icon?: LucideIcon;
}

/**
 * One-pick dropdown in the same look as MultiSelect: a button showing the pick,
 * a panel with a search box, "All …" on top and every option with its count.
 * One click picks and closes; the ✕ on the button clears it.
 */
export function SingleSelect({ label, allLabel, options, value, onChange, totalCount, icon: Icon }: SingleSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, []);
  useEffect(() => {
    if (open) { setQuery(''); setTimeout(() => searchRef.current?.focus(), 30); }
  }, [open]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? options.filter((o) => o.value.toLowerCase().includes(q)) : options;
  }, [options, query]);

  const pick = (v: string | undefined) => { onChange(v); setOpen(false); };
  const on = value !== undefined;

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        title={on ? `${label}: ${value}` : `Pick a ${label.toLowerCase()}`}
        className={`flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-medium transition-all duration-200 ${
          on
            ? 'border-brand-400/60 bg-brand-500/10 text-ink-900 shadow-glow dark:text-white'
            : 'border-ink-200 bg-white/70 text-ink-700 hover:border-brand-400/40 dark:border-white/10 dark:bg-white/5 dark:text-white/80'
        }`}
      >
        {Icon && <Icon className={`h-3.5 w-3.5 ${on ? 'text-brand-500' : 'text-ink-400 dark:text-white/40'}`} />}
        <span className="text-ink-500 dark:text-white/50">{label}:</span>
        <span className="max-w-[150px] truncate">{on ? value : 'All'}</span>
        {on ? (
          <span role="button" tabIndex={0} aria-label={`Clear ${label}`}
            onClick={(e) => { e.stopPropagation(); pick(undefined); }}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); pick(undefined); } }}
            className="-mr-1 rounded-full p-0.5 text-ink-400 hover:bg-rose-500/15 hover:text-rose-500 dark:text-white/50">
            <X className="h-3 w-3" />
          </span>
        ) : (
          <ChevronDown className={`h-3.5 w-3.5 text-ink-400 transition-transform dark:text-white/40 ${open ? 'rotate-180' : ''}`} />
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-full z-[70] mt-2 w-72 rounded-xl border border-ink-200 bg-white shadow-2xl animate-fade-in dark:border-white/10 dark:bg-slate-800">
          {options.length > 6 && (
            <div className="relative border-b border-ink-200 px-3 py-2 dark:border-white/10">
              <Search className="absolute left-5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400 dark:text-white/40" />
              <input
                ref={searchRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && shown.length === 1) pick(shown[0].value); }}
                placeholder={`Find ${label.toLowerCase()}…`}
                className="w-full rounded-lg border border-ink-200 bg-ink-50 py-1.5 pl-8 pr-2 text-xs text-ink-900 focus:outline-none focus:ring-2 focus:ring-brand-400/60 dark:border-white/10 dark:bg-white/5 dark:text-white"
              />
            </div>
          )}
          <div className="max-h-72 overflow-y-auto p-1.5">
            {!query && (
              <Row label={`All ${allLabel}`} count={totalCount} active={!on} onClick={() => pick(undefined)} strong />
            )}
            {shown.map((o) => (
              <Row key={o.value} label={o.value} count={o.count} active={o.value === value} onClick={() => pick(o.value)} />
            ))}
            {shown.length === 0 && <div className="px-2.5 py-2 text-xs text-ink-500 dark:text-white/50">No match.</div>}
          </div>
        </div>
      )}
    </div>
  );
}

function Row({ label, count, active, onClick, strong }: { label: string; count?: number; active: boolean; onClick: () => void; strong?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors ${
        active ? 'bg-brand-500/15 text-ink-900 dark:text-white' : 'text-ink-600 hover:bg-ink-100 dark:text-white/70 dark:hover:bg-white/10'
      } ${strong ? 'font-semibold' : ''}`}
    >
      <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-colors ${active ? 'border-brand-500 bg-brand-500' : 'border-ink-300 dark:border-white/25'}`}>
        {active && <Check className="h-3 w-3 text-white" strokeWidth={3} />}
      </span>
      <span className="flex-1 truncate" title={label}>{label}</span>
      {count !== undefined && <span className="text-[11px] tabular-nums text-ink-400 dark:text-white/40">{count}</span>}
    </button>
  );
}
