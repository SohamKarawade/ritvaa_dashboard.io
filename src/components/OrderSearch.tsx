import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { searchOrders } from '@/lib/analytics';
import { formatCurrency, formatDate } from '@/lib/format';

const STATUS_LABEL: Record<string, string> = {
  placed: 'Placed', pending: 'Pending', confirmed: 'Confirmed', in_transit: 'In Transit',
  delivered: 'Delivered', rto: 'RTO', cancelled: 'Cancelled', returned: 'Returned',
};

/** Search box in the top bar: find an order by Order ID, AWB or Replaced Order ID. */
export function OrderSearch({ onOpen }: { onOpen: (orderId: string) => void }) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const ref = useRef<HTMLDivElement>(null);

  const results = useMemo(() => searchOrders(query, 8), [query]);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  useEffect(() => setActive(0), [query]);

  const choose = (id: string) => {
    onOpen(id);
    setOpen(false);
    setQuery('');
  };

  return (
    <div ref={ref} className="relative w-full max-w-[280px]">
      <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-400 dark:text-white/40 pointer-events-none" />
      <input
        value={query}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, results.length - 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
          else if (e.key === 'Enter' && results[active]) choose(results[active].order.id);
          else if (e.key === 'Escape') { setQuery(''); setOpen(false); }
        }}
        placeholder="Search order ID / AWB…"
        aria-label="Search orders"
        className="w-full rounded-xl border border-ink-200 dark:border-white/10 bg-ink-50 dark:bg-white/5 pl-9 pr-8 py-2 text-sm text-ink-900 dark:text-white placeholder-ink-400 dark:placeholder-white/40 focus:outline-none focus:ring-2 focus:ring-brand-400/60"
      />
      {query && (
        <button
          onClick={() => { setQuery(''); setOpen(false); }}
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-ink-400 hover:text-ink-700 dark:text-white/40 dark:hover:text-white"
          aria-label="Clear search"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}

      {open && query.trim() && (
        <div className="absolute top-full mt-2 left-0 z-[60] w-[380px] max-w-[90vw] rounded-xl border border-ink-200 dark:border-white/10 bg-white dark:bg-slate-800 p-1.5 shadow-2xl animate-fade-in">
          {results.length === 0 ? (
            <div className="px-3 py-3 text-xs text-ink-500 dark:text-white/50">No order matches “{query.trim()}”.</div>
          ) : (
            results.map(({ order, matchedOn }, i) => (
              <button
                key={order.id}
                onMouseEnter={() => setActive(i)}
                onClick={() => choose(order.id)}
                className={`w-full text-left rounded-lg px-3 py-2 transition-colors ${
                  i === active ? 'bg-brand-500/15' : 'hover:bg-ink-100 dark:hover:bg-white/10'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-ink-900 dark:text-white truncate">#{order.id}</span>
                  <span className="text-xs font-semibold text-ink-900 dark:text-white shrink-0">{formatCurrency(order.value, false)}</span>
                </div>
                <div className="mt-0.5 text-[11px] text-ink-500 dark:text-white/50 truncate">
                  {order.customer} · {formatDate(order.date)} · {STATUS_LABEL[order.status] ?? order.status}
                  {matchedOn !== 'Order ID' && <> · matched {matchedOn}</>}
                </div>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
