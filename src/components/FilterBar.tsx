import { createPortal } from 'react-dom';
import { OrderSearch } from './OrderSearch';
import { getProductFilterOptions as productOptions } from '@/lib/analytics';
import { useState, useRef, useEffect, type ReactNode } from 'react';
import { Calendar, ChevronDown, Check, SlidersHorizontal, X, Filter } from 'lucide-react';
import type { Filters, DateRangeKey } from '@/lib/types';
import { filterOptions } from '@/lib/filterOptions';
import { ExportButton } from './ExportButton';

/** The date part every filter set has (online Filters, store filters). */
interface DateFilters { dateRange: DateRangeKey; customStart?: string; customEnd?: string }
export interface FilterField { key: string; label: string; options: string[] }

interface FilterBarProps<F extends DateFilters = Filters> {
  filters: F;
  onChange: (filters: F) => void;
  /** Dropdowns in the filter panel (default: the online dashboard's). */
  fields?: FilterField[];
  /** Search box in the top bar (default: the online order search). */
  search?: ReactNode;
  /** Extra button(s) before Export (e.g. the store's Visitors). */
  extra?: ReactNode;
  /** Reset all (default: the online dashboard's starting filters). */
  onReset?: () => void;
  /** Shown in the header as "Insights - <pageName>". */
  pageName?: string;
  /** Opens the order panel for an order picked in the search box. */
  onOpenOrder?: (orderId: string) => void;
  /** Hide the date buttons (the Calendar page picks its own month). */
  hideDates?: boolean;
  /** Order-alert bell, at the right end of the bar. */
  bell?: ReactNode;
  /** Only the order search, Export and the bell (Alerts page of the Abandoned Cart & Alerts login). */
  searchOnly?: boolean;
}

const dateRangeLabels: Record<DateRangeKey, string> = {
  today: 'Today',
  yesterday: 'Yesterday',
  this_month: 'This Month',
  last_month: 'Last Month',
  custom: 'Custom',
  full: 'Full Period',
};

const dateRangeKeys: DateRangeKey[] = ['today', 'yesterday', 'this_month', 'last_month', 'custom', 'full'];

// Built at render time (not module load) so it reflects the options derived
// from the live data once it has arrived.
function getFilterFields(): { key: keyof Omit<Filters, 'dateRange' | 'customStart' | 'customEnd' | 'state' | 'city' | 'orderId' | 'deliveryDays' | 'ageDays' | 'deliveredStart' | 'deliveredEnd' | 'price'>; label: string; options: string[] }[] {
  return [
    { key: 'channel', label: 'Channel', options: filterOptions.channels },
    { key: 'category', label: 'Category', options: filterOptions.categories },
    { key: 'collection', label: 'Collection', options: filterOptions.collections },
    { key: 'brand', label: 'Brand', options: filterOptions.brands },
    { key: 'paymentMode', label: 'Payment', options: filterOptions.paymentModes },
    { key: 'deliveryPartner', label: 'Partner', options: filterOptions.deliveryPartners },
    { key: 'status', label: 'Status', options: filterOptions.statuses },
    // From Product_Detail's Gender / Vendor columns (shown once that data is loaded)
    ...(productOptions().genders.length > 2 ? [{ key: 'gender' as const, label: 'Gender', options: productOptions().genders }] : []),
    ...(productOptions().vendors.length > 2 ? [{ key: 'vendor' as const, label: 'Vendor', options: productOptions().vendors }] : []),
  ];
}

function Dropdown({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (v: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  const formatValue = (v: string) => (v === 'All' ? 'All' : v.replace(/_/g, ' '));

  return (
    <div ref={ref} className="relative">
      <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-500 dark:text-white/50">{label}</p>
      <button
        onClick={() => setOpen(!open)}
        className={`flex w-full items-center justify-between gap-1.5 rounded-xl px-3 py-2.5 text-sm font-medium transition-all border ${
          value !== 'All'
            ? 'border-brand-400/60 bg-brand-500/10 text-ink-900 dark:text-white'
            : 'border-ink-200 dark:border-white/10 bg-ink-50 dark:bg-white/5 text-ink-700 dark:text-white/80 hover:border-brand-400/50'
        }`}
      >
        <span className="truncate capitalize">{formatValue(value)}</span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-ink-400 dark:text-white/40 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        // Solid background so the dashboard behind never shows through
        <div className="absolute top-full mt-1 left-0 right-0 z-[70] max-h-60 overflow-y-auto rounded-xl border border-ink-200 dark:border-white/10 bg-white dark:bg-slate-800 p-1.5 shadow-2xl animate-fade-in">
          {options.map((opt) => (
            <button
              key={opt}
              onClick={() => {
                onChange(opt);
                setOpen(false);
              }}
              className={`flex items-center justify-between w-full rounded-lg px-3 py-2 text-xs font-medium transition-colors capitalize ${
                value === opt
                  ? 'bg-brand-500/15 text-brand-600 dark:text-brand-300'
                  : 'text-ink-700 dark:text-white/80 hover:bg-ink-100 dark:hover:bg-white/10'
              }`}
            >
              <span className="truncate">{formatValue(opt)}</span>
              {value === opt && <Check className="h-3.5 w-3.5 shrink-0 text-brand-500 dark:text-brand-400" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function FilterBar<F extends DateFilters = Filters>({ filters, onChange, pageName, onOpenOrder, hideDates: hideDatesIn = false, fields, search, extra, onReset, bell, searchOnly = false }: FilterBarProps<F>) {
  const hideDates = hideDatesIn || searchOnly;
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const filterFields: FilterField[] = fields ?? getFilterFields();
  const val = (k: string) => String((filters as unknown as Record<string, unknown>)[k] ?? 'All');

  const datesOn = !hideDates && filters.dateRange !== 'full';
  const hasActiveFilters = filterFields.some((f) => val(f.key) !== 'All') || datesOn;
  const activeCount = filterFields.filter((f) => val(f.key) !== 'All').length + (datesOn ? 1 : 0);

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (
        panelRef.current && !panelRef.current.contains(e.target as Node) &&
        buttonRef.current && !buttonRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }
    if (open) {
      document.addEventListener('mousedown', handleClick);
      return () => document.removeEventListener('mousedown', handleClick);
    }
  }, [open]);

  const resetAll = () => onReset ? onReset() :
    onChange({
      dateRange: 'full',
      channel: 'All',
      category: 'All',
      collection: 'All',
      brand: 'All',
      paymentMode: 'All',
      deliveryPartner: 'All',
      status: 'All',
      gender: 'All',
      vendor: 'All',
    } as unknown as F);

  return (
    <>
      {/* Top bar: page title on the left, date pills + filter button on the right */}
      <div className="sticky top-0 z-30 glass border-b border-white/10 px-3 py-2.5 sm:px-6 sm:py-3">
        <div className="flex items-center justify-between gap-3">
<div className="flex flex-1 items-center gap-4 min-w-0">
                    <span
            className="hidden sm:inline text-sm font-semibold text-ink-800 dark:text-white/85 tracking-tight whitespace-nowrap"
            style={{ fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif' }}
          >
            Insights{pageName ? ` - ${pageName}` : ''}
          </span>
          {search ?? (onOpenOrder && <OrderSearch onOpen={onOpenOrder} />)}
          </div>

          <div className="flex items-center gap-2">
            {/* Quick date pills — always visible */}
            <div className={hideDates ? 'hidden' : 'hidden xl:flex items-center gap-1.5'}>
              <Calendar className="h-4 w-4 text-brand-400" />
              <div className="flex items-center gap-1 rounded-lg bg-white/5 p-0.5">
                {dateRangeKeys.map((key) => (
                  <button
                    key={key}
                    onClick={() => onChange({ ...filters, dateRange: key })}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-all ${
                      filters.dateRange === key
                        ? 'bg-gradient-to-r from-brand-500 to-accent-500 text-white shadow-glow'
                        : 'text-ink-500 hover:text-ink-900 dark:text-white/50 dark:hover:text-white'
                    }`}
                  >
                    {dateRangeLabels[key]}
                  </button>
                ))}
              </div>

              {/* Custom range pickers */}
              {filters.dateRange === 'custom' && (
                <div className="flex items-center gap-1.5 ml-1 animate-fade-in">
                  <input
                    type="date"
                    value={filters.customStart ?? ''}
                    onChange={(e) => onChange({ ...filters, dateRange: 'custom', customStart: e.target.value })}
                    className="rounded-md border border-ink-200 bg-white px-2 py-1 text-xs text-ink-800 focus:outline-none focus:ring-1 focus:ring-brand-400 dark:border-white/15 dark:bg-white/10 dark:text-white/90 dark:[color-scheme:dark]"
                  />
                  <span className="text-ink-400 dark:text-white/40 text-xs">→</span>
                  <input
                    type="date"
                    value={filters.customEnd ?? ''}
                    onChange={(e) => onChange({ ...filters, dateRange: 'custom', customEnd: e.target.value })}
                    className="rounded-md border border-ink-200 bg-white px-2 py-1 text-xs text-ink-800 focus:outline-none focus:ring-1 focus:ring-brand-400 dark:border-white/15 dark:bg-white/10 dark:text-white/90 dark:[color-scheme:dark]"
                  />
                </div>
              )}
            </div>

            {hasActiveFilters && !searchOnly && (
              <button
                onClick={resetAll}
                className="flex items-center gap-1 rounded-lg bg-rose-500/15 px-2.5 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/25 transition-colors"
              >
                <X className="h-3.5 w-3.5" />
                Reset
              </button>
            )}

            {extra}

            <ExportButton pageName={pageName || 'Dashboard'} notes={[
              `Period: ${hideDates ? 'month shown on the page' : filters.dateRange === 'custom' ? `${filters.customStart ?? '…'} to ${filters.customEnd ?? '…'}` : dateRangeLabels[filters.dateRange]}`,
              `Filters: ${filterFields.filter((f) => val(f.key) !== 'All').map((f) => `${f.label} = ${val(f.key)}`).join(', ') || 'none'}`,
            ]} />

            {!searchOnly && <button
              ref={buttonRef}
              onClick={() => setOpen(!open)}
              className={`flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition-all ${
                open || hasActiveFilters
                  ? 'bg-gradient-to-r from-brand-500 to-accent-500 text-white shadow-glow'
                  : 'glass-card text-ink-700 dark:text-white/80 hover:border-brand-400/50'
              }`}
            >
              <Filter className="h-4 w-4" />
              <span>Filters</span>
              {activeCount > 0 && (
                <span className={`flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[10px] font-bold ${
                  open || hasActiveFilters ? 'bg-white/25' : 'bg-brand-500 text-white'
                }`}>
                  {activeCount}
                </span>
              )}
            </button>}
            {bell}
          </div>
        </div>
      </div>

      {/* Floating filter panel — 16:9, centred, not full screen (rendered at page level) */}
      {open && createPortal(
        <>
          <div
            className="fixed inset-0 z-40 bg-black/50 backdrop-blur-sm animate-fade-in"
            onClick={() => setOpen(false)}
          />
          <div
            ref={panelRef}
            role="dialog"
            aria-label="Filters"
            className="fixed left-1/2 top-1/2 z-50 flex w-[min(960px,92vw)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-2xl border border-ink-200 dark:border-white/10 bg-white dark:bg-slate-900 shadow-2xl animate-fade-in sm:aspect-video"
            style={{ maxHeight: '90vh' }}
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-ink-200 dark:border-white/10 px-6 py-4">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-accent-500">
                  <SlidersHorizontal className="h-4 w-4 text-white" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-ink-900 dark:text-white">Filters</h3>
                  <p className="text-xs text-ink-500 dark:text-white/50">
                    {activeCount > 0 ? `${activeCount} active` : 'Showing everything'}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setOpen(false)}
                className="rounded-lg p-2 text-ink-400 dark:text-white/50 hover:bg-ink-100 dark:hover:bg-white/10 transition-colors"
                aria-label="Close filters"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Body: dates on the left, filters on the right */}
            <div className={`flex-1 grid grid-cols-1 ${hideDates ? '' : 'md:grid-cols-[260px_1fr]'} gap-6 px-6 py-5 overflow-visible`}>
              <div className={hideDates ? 'hidden' : 'md:border-r md:border-ink-200 md:dark:border-white/10 md:pr-6'}>
                <p className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-ink-500 dark:text-white/50">Date range</p>
                <div className="grid grid-cols-2 gap-2">
                  {dateRangeKeys.map((key) => (
                    <button
                      key={key}
                      onClick={() => onChange({ ...filters, dateRange: key })}
                      className={`rounded-xl px-3 py-2 text-xs font-medium transition-all ${
                        filters.dateRange === key
                          ? 'bg-gradient-to-r from-brand-500 to-accent-500 text-white shadow-glow'
                          : 'bg-ink-50 dark:bg-white/5 border border-ink-200 dark:border-white/10 text-ink-600 dark:text-white/70 hover:border-brand-400/50'
                      }`}
                    >
                      {dateRangeLabels[key]}
                    </button>
                  ))}
                </div>
                {filters.dateRange === 'custom' && (
                  <div className="mt-4 space-y-2 animate-fade-in">
                    <label className="block text-[11px] font-medium text-ink-500 dark:text-white/50">
                      From
                      <input
                        type="date"
                        value={filters.customStart ?? ''}
                        onChange={(e) => onChange({ ...filters, dateRange: 'custom', customStart: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-ink-200 dark:border-white/15 bg-ink-50 dark:bg-white/5 px-3 py-2 text-sm text-ink-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-400 dark:[color-scheme:dark]"
                      />
                    </label>
                    <label className="block text-[11px] font-medium text-ink-500 dark:text-white/50">
                      To
                      <input
                        type="date"
                        value={filters.customEnd ?? ''}
                        onChange={(e) => onChange({ ...filters, dateRange: 'custom', customEnd: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-ink-200 dark:border-white/15 bg-ink-50 dark:bg-white/5 px-3 py-2 text-sm text-ink-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-400 dark:[color-scheme:dark]"
                      />
                    </label>
                  </div>
                )}
              </div>

              <div>
                <p className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-ink-500 dark:text-white/50">Refine</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-4">
                  {filterFields.map((f) => (
                    <Dropdown
                      key={f.key}
                      label={f.label}
                      value={val(f.key)}
                      options={f.options}
                      onChange={(v) => onChange({ ...filters, [f.key]: v })}
                    />
                  ))}
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between gap-3 border-t border-ink-200 dark:border-white/10 px-6 py-4">
              <button
                onClick={resetAll}
                disabled={!hasActiveFilters}
                className="flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-medium text-rose-500 dark:text-rose-300 hover:bg-rose-500/10 transition-colors disabled:opacity-40 disabled:hover:bg-transparent"
              >
                <X className="h-4 w-4" />
                Reset all
              </button>
              <button
                onClick={() => setOpen(false)}
                className="rounded-xl bg-gradient-to-r from-brand-500 to-accent-500 px-6 py-2 text-sm font-semibold text-white shadow-glow hover:opacity-95 transition-opacity"
              >
                Done
              </button>
            </div>
          </div>
        </>,
        document.body,
      )}
    </>
  );
}
