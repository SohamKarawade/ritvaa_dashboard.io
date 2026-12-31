import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search } from 'lucide-react';

export interface MultiOption {
  value: string;
  /** e.g. number of products, shown on the right. */
  count?: number;
}

interface MultiSelectProps {
  label: string;
  options: MultiOption[];
  /** Ticked values. */
  selected: Set<string>;
  onChange: (next: Set<string>) => void;
}

/** Dropdown of tick boxes with "Select all" / "Clear" — for quickly hiding or showing groups. */
export function MultiSelect({ label, options, selected, onChange }: MultiSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? options.filter((o) => o.value.toLowerCase().includes(q)) : options;
  }, [options, query]);

  const ticked = options.filter((o) => selected.has(o.value)).length;
  const all = ticked === options.length;
  const summary = all ? 'All' : ticked === 0 ? 'None' : ticked === 1 ? options.find((o) => selected.has(o.value))!.value : `${ticked} of ${options.length}`;

  const toggle = (v: string) => {
    const next = new Set(selected);
    if (next.has(v)) next.delete(v);
    else next.add(v);
    onChange(next);
  };

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
          all
            ? 'border-ink-200 dark:border-white/10 bg-ink-50 dark:bg-white/5 text-ink-700 dark:text-white/80'
            : 'border-brand-400/60 bg-brand-500/10 text-ink-900 dark:text-white'
        }`}
      >
        <span className="text-ink-500 dark:text-white/50">{label}:</span>
        <span className="max-w-[140px] truncate">{summary}</span>
        <ChevronDown className={`h-3.5 w-3.5 text-ink-400 dark:text-white/40 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-2 z-[70] w-72 rounded-xl border border-ink-200 dark:border-white/10 bg-white dark:bg-slate-800 shadow-2xl animate-fade-in">
          <div className="flex items-center justify-between gap-2 border-b border-ink-200 dark:border-white/10 px-3 py-2">
            <button
              onClick={() => onChange(new Set(options.map((o) => o.value)))}
              className="rounded-lg px-2.5 py-1 text-xs font-semibold text-brand-600 dark:text-brand-300 hover:bg-brand-500/10"
            >
              Select all
            </button>
            <span className="text-[11px] text-ink-500 dark:text-white/50">{ticked} of {options.length}</span>
            <button
              onClick={() => onChange(new Set())}
              className="rounded-lg px-2.5 py-1 text-xs font-semibold text-rose-500 dark:text-rose-300 hover:bg-rose-500/10"
            >
              Clear
            </button>
          </div>
          {options.length > 8 && (
            <div className="relative px-3 pt-2">
              <Search className="absolute left-5 top-1/2 mt-1 -translate-y-1/2 h-3.5 w-3.5 text-ink-400 dark:text-white/40" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={`Find ${label.toLowerCase()}…`}
                className="w-full rounded-lg border border-ink-200 dark:border-white/10 bg-ink-50 dark:bg-white/5 pl-8 pr-2 py-1.5 text-xs text-ink-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-400/60"
              />
            </div>
          )}
          <div className="max-h-64 overflow-y-auto p-1.5">
            {shown.map((o) => {
              const on = selected.has(o.value);
              return (
                <button
                  key={o.value}
                  onClick={() => toggle(o.value)}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-ink-100 dark:hover:bg-white/10"
                >
                  <span
                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                      on ? 'border-brand-500 bg-brand-500' : 'border-ink-300 dark:border-white/25'
                    }`}
                  >
                    {on && <Check className="h-3 w-3 text-white" strokeWidth={3} />}
                  </span>
                  <span className={`flex-1 truncate ${on ? 'text-ink-900 dark:text-white' : 'text-ink-500 dark:text-white/50'}`}>{o.value}</span>
                  {o.count !== undefined && <span className="text-[11px] text-ink-400 dark:text-white/40 tabular-nums">{o.count}</span>}
                </button>
              );
            })}
            {shown.length === 0 && <div className="px-2.5 py-2 text-xs text-ink-500 dark:text-white/50">No match.</div>}
          </div>
        </div>
      )}
    </div>
  );
}
