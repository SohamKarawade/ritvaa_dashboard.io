import { useEffect, useRef, useState } from 'react';
import { Globe, Store } from 'lucide-react';

/**
 * Overview slider: Ritvaa HO (online orders) or Store (store bills). The two
 * dashboards stay separate (own data, own filters); this just moves between them.
 */
export function OverviewSwitch({ side: current, onChange, label = 'Overview' }: { side: 'ho' | 'store'; onChange: (s: 'ho' | 'store') => void; label?: string }) {
  // Slide at once; switch the page after the slide, so the slider never looks stuck
  // while the other side's charts are being worked out.
  const [side, setSide] = useState(current);
  const timer = useRef<number>();
  useEffect(() => { setSide(current); }, [current]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const pick = (s: 'ho' | 'store') => {
    if (s === side) return;
    setSide(s);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => onChange(s), 320);
  };
  const opts = [
    { key: 'ho' as const, label: 'Ritvaa HO', sub: 'Online orders', Icon: Globe },
    { key: 'store' as const, label: 'Store', sub: 'Store bills', Icon: Store },
  ];
  return (
    <div className="px-3 pt-4 sm:px-6 sm:pt-6">
      <div role="tablist" aria-label={`${label}: Ritvaa HO or Store`}
        className="glass-card relative mx-auto grid w-full max-w-xl grid-cols-2 rounded-2xl p-1.5 animate-fade-in-up">
        <span aria-hidden className="absolute bottom-1.5 top-1.5 w-[calc(50%-6px)] rounded-xl bg-gradient-to-r from-brand-500 to-accent-500 shadow-glow transition-all duration-500 ease-out"
          style={{ left: side === 'ho' ? 6 : '50%' }} />
        {opts.map(({ key, label, sub, Icon }) => {
          const on = side === key;
          return (
            <button key={key} role="tab" aria-selected={on} onClick={() => pick(key)}
              className={`relative z-10 flex items-center justify-center gap-2.5 rounded-xl px-3 py-2.5 transition-colors duration-300 ${on ? 'text-white' : 'text-ink-600 hover:text-ink-900 dark:text-white/60 dark:hover:text-white'}`}>
              <Icon className="h-5 w-5" />
              <span className="text-left leading-tight">
                <span className="block text-sm font-bold sm:text-base">{label}</span>
                <span className={`hidden text-[11px] sm:block ${on ? 'text-white/80' : 'text-ink-400 dark:text-white/40'}`}>{sub}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
