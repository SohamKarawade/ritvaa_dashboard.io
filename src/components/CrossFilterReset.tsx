import { X, MousePointerClick } from 'lucide-react';
import type { Filters } from '@/lib/types';
import { priceBandLabel } from '@/lib/priceBands';

const NAMES: Partial<Record<keyof Filters, string>> = {
  channel: 'Channel', category: 'Category', collection: 'Collection', brand: 'Brand',
  paymentMode: 'Payment', deliveryPartner: 'Courier', status: 'Status',
  state: 'State', city: 'City', gender: 'Gender', vendor: 'Vendor',
  deliveryDays: 'Days to deliver', ageDays: 'Days since order', price: 'Price',
};
const STATUS: Record<string, string> = {
  placed: 'Placed', pending: 'Pending', confirmed: 'Confirmed', in_transit: 'In Transit',
  delivered: 'Delivered', rto: 'RTO', cancelled: 'Cancelled', returned: 'Returned',
};

interface CrossFilterResetProps<F = Filters> {
  filters: F;
  /** Keys that were changed by clicking a chart. */
  keys: (keyof F)[];
  onReset: () => void;
  /** Chip names for the keys (default: the online dashboard's). */
  names?: Record<string, string>;
}

/** Floating button shown while the page is filtered by clicking a chart. */
export function CrossFilterReset<F = Filters>({ filters: ff, keys: kk, onReset, names }: CrossFilterResetProps<F>) {
  const filters = ff as unknown as Filters & Record<string, string | undefined>;
  const keys = kk as unknown as (keyof Filters)[];
  if (keys.length === 0) return null;
  const NAMES_: Record<string, string | undefined> = names ?? NAMES;

  const chips: string[] = [];
  if (keys.includes('dateRange') || keys.includes('customStart')) {
    const d = filters.customStart;
    chips.push(
      d ? `Date: ${new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}` : 'Date'
    );
  }
  if (keys.includes('deliveredStart') || keys.includes('deliveredEnd')) {
    const f = (d?: string) => (d ? new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '…');
    chips.push(`Delivered: ${filters.deliveredStart === filters.deliveredEnd ? f(filters.deliveredStart) : `${f(filters.deliveredStart)} – ${f(filters.deliveredEnd)}`}`);
  }
  for (const k of keys) {
    const name = NAMES_[k];
    const v = filters[k];
    if (!name || !v) continue;
    if (k === 'deliveryDays' || k === 'ageDays') {
      const [lo, hi] = String(v).split('-');
      chips.push(`${name}: ${Number(hi) >= 999 ? `${lo}+` : `${lo}–${hi}`} days`);
      continue;
    }
    chips.push(`${name}: ${k === 'status' ? STATUS[v as string] ?? v : k === 'price' ? priceBandLabel(String(v)) : v}`);
  }

  return (
    <div className="fixed bottom-6 right-24 z-40 flex items-center gap-2 animate-fade-in-up">
      <div className="hidden md:flex items-center gap-1.5 max-w-[520px] overflow-hidden rounded-xl border border-ink-200 dark:border-white/10 bg-white dark:bg-slate-900 px-3 py-2 shadow-2xl">
        <MousePointerClick className="h-4 w-4 shrink-0 text-brand-500" />
        <span className="truncate text-xs font-medium text-ink-700 dark:text-white/80" title={chips.join(' · ')}>
          {chips.join(' · ')}
        </span>
      </div>
      <button
        onClick={onReset}
        className="flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-rose-500 to-pink-500 px-4 py-2.5 text-sm font-semibold text-white shadow-2xl hover:opacity-95 transition-opacity"
        title="Undo the filters set by clicking charts"
      >
        <X className="h-4 w-4" />
        Reset
      </button>
    </div>
  );
}
