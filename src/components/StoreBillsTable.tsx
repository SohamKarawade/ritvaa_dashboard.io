import { useMemo, useState } from 'react';
import { useExportTable } from '@/lib/excelExport';
import { ArrowUp, ArrowDown, ArrowUpDown, ChevronLeft, ChevronRight } from 'lucide-react';
import type { StoreBill, BillStage } from '@/lib/storeData';
import { formatCurrency, formatDate } from '@/lib/format';
import { useRevealProgress } from '@/lib/anim';
import { chartClickHandler } from '@/lib/clickIntent';

/**
 * Store bills table — the Store Overview's "Recent Orders", same design as the
 * online OrdersTable. Click a store / salesperson / type to filter, double-click
 * a row for the bill's products.
 */
export type BillCellField = 'store' | 'salesperson' | 'billType';

interface StoreBillsTableProps {
  bills: StoreBill[];
  animateKey?: string;
  onSelectCell?: (field: BillCellField, value: string) => void;
  onOpenBill?: (bill: StoreBill) => void;
}

type SortKey = 'id' | 'date' | 'customer' | 'store' | 'value' | 'salesperson' | 'type';
type SortDir = 'asc' | 'desc';

const statusStyles: Record<BillStage, { label: string; className: string; dot: string }> = {
  Sale: { label: 'Sale', className: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-300 border-emerald-500/20 dark:border-emerald-400/30', dot: 'bg-emerald-500 dark:bg-emerald-400' },
  'Sale + Return': { label: 'Sale + Return', className: 'bg-amber-500/10 text-amber-600 dark:text-amber-300 border-amber-500/20 dark:border-amber-400/30', dot: 'bg-amber-500 dark:bg-amber-400' },
  'Partial Return + Replace': { label: 'Partial Return + Replace', className: 'bg-violet-500/10 text-violet-600 dark:text-violet-300 border-violet-500/20 dark:border-violet-400/30', dot: 'bg-violet-500 dark:bg-violet-400' },
  Return: { label: 'Return', className: 'bg-rose-500/10 text-rose-600 dark:text-rose-300 border-rose-500/20 dark:border-rose-400/30', dot: 'bg-rose-500 dark:bg-rose-400' },
};
const timeText = (h: number | null) => (h == null ? '' : `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'am' : 'pm'}`);

const PAGE_SIZES = [10, 20, 50, 100];

export function StoreBillsTable({ bills: orders, animateKey, onSelectCell, onOpenBill: onOpenOrder }: StoreBillsTableProps) {
  // Single click on a filterable cell filters; double click anywhere opens the bill's products.
  const cellClick = (order: StoreBill, field?: BillCellField) =>
    chartClickHandler(0, {
      onSelect: field && onSelectCell ? () => onSelectCell(field, field === 'billType' ? order.stage : String(order[field])) : undefined,
      onOpen: onOpenOrder ? () => onOpenOrder(order) : undefined,
    });
  const filterable = 'cursor-pointer hover:underline underline-offset-2 decoration-dotted';
  const [ref] = useRevealProgress<HTMLDivElement>(600);
  const revealKey = animateKey ?? '';
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(0);
  const [sortKey, setSortKey] = useState<SortKey | null>(null);
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  // Excel export: every bill in the list (all pages)
  useExportTable(useMemo(() => orders.map((o) => ({
    'Bill ID': o.id, Date: o.date, Time: timeText(o.hour), Customer: o.customer, Phone: o.phone, Email: o.email, Store: o.store, Salesperson: o.salesperson,
    Type: o.stage, 'Replaced by bill(s)': o.replacedBy.join(', '), 'Pieces sold': o.saleQty, 'Pieces returned': o.returnQty,
    'Sale (₹)': Math.round(o.saleAmt * 100) / 100, 'Return (₹)': Math.round(o.returnAmt * 100) / 100, 'Net (₹)': Math.round(o.net * 100) / 100,
  })), [orders]), { fallbackTitle: 'Bills', ref });

  const sorted = useMemo(() => {
    if (!sortKey) return orders;
    const copy = [...orders];
    copy.sort((a, b) => {
      let av: string | number = sortKey === 'value' ? a.net : sortKey === 'type' ? a.stage : (a[sortKey] as string);
      let bv: string | number = sortKey === 'value' ? b.net : sortKey === 'type' ? b.stage : (b[sortKey] as string);
      if (sortKey === 'value') {
        // numbers as they are
      } else if (sortKey === 'date') {
        av = `${a.date} ${String(a.hour ?? 0).padStart(2, '0')}`;
        bv = `${b.date} ${String(b.hour ?? 0).padStart(2, '0')}`;
      } else {
        av = String(av).toLowerCase();
        bv = String(bv).toLowerCase();
      }
      if (av < bv) return sortDir === 'asc' ? -1 : 1;
      if (av > bv) return sortDir === 'asc' ? 1 : -1;
      return 0;
    });
    return copy;
  }, [orders, sortKey, sortDir]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
    setPage(0);
  };

  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, totalPages - 1);
  const visibleOrders = useMemo(
    () => sorted.slice(safePage * pageSize, safePage * pageSize + pageSize),
    [sorted, safePage, pageSize]
  );
  const from = sorted.length === 0 ? 0 : safePage * pageSize + 1;
  const to = Math.min(safePage * pageSize + pageSize, sorted.length);

  const SortHeader = ({
    label,
    sortKey: key,
    align = 'left',
    width,
  }: {
    label: string;
    sortKey: SortKey;
    align?: 'left' | 'right';
    width?: string;
  }) => (
    <th className={`${align === 'right' ? 'text-right' : 'text-left'} py-3 px-4 ${width ?? ''}`}>
      <button
        onClick={() => toggleSort(key)}
        className={`inline-flex items-center gap-1 text-xs font-semibold uppercase tracking-wider transition-colors ${
          align === 'right' ? 'flex-row-reverse' : ''
        } ${
          sortKey === key
            ? 'text-brand-500 dark:text-brand-300'
            : 'text-ink-400 dark:text-white/40 hover:text-ink-600 dark:hover:text-white/70'
        }`}
      >
        {label}
        {sortKey === key ? (
          sortDir === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />
        ) : (
          <ArrowUpDown className="h-3 w-3 opacity-40" />
        )}
      </button>
    </th>
  );

  return (
    <div ref={ref}>
      <div className="overflow-x-auto scrollbar-thin">
        <table data-export-skip className="w-full text-sm">
          <thead>
            <tr className="border-b border-ink-200/50 dark:border-white/10">
              <SortHeader label="Bill ID" sortKey="id" width="w-[130px]" />
              <SortHeader label="Date" sortKey="date" />
              <SortHeader label="Customer" sortKey="customer" />
              <SortHeader label="Store" sortKey="store" />
              <SortHeader label="Value" sortKey="value" align="right" />
              <SortHeader label="Salesperson" sortKey="salesperson" />
              <th className="text-left py-3 px-4 text-xs font-semibold uppercase tracking-wider text-ink-400 dark:text-white/40">Pieces</th>
              <SortHeader label="Type" sortKey="type" />
            </tr>
          </thead>
          <tbody>
            {visibleOrders.map((order, i) => {
              const s = statusStyles[order.stage];
              return (
                <tr
                  key={`${revealKey}-${order.id}-${i}`}
                  className={`border-b border-ink-100/50 dark:border-white/5 hover:bg-brand-500/5 transition-colors animate-fade-in ${onOpenOrder ? 'cursor-pointer' : ''}`}
                  style={{ animationDelay: `${i * 0.02}s` }}
                  onClick={cellClick(order)}
                  title={onOpenOrder ? 'Double-click to see this bill\'s products' : undefined}
                >
                  <td className="py-3 px-4 font-mono text-xs font-medium text-ink-700 dark:text-white/80">
                    <span className="block max-w-[110px] truncate" title={order.id}>{order.id}</span>
                  </td>
                  <td className="py-3 px-4 text-xs text-ink-500 dark:text-white/50">{formatDate(order.date)}{order.hour != null && <span className="ml-1 text-ink-400 dark:text-white/35">· {timeText(order.hour)}</span>}</td>
                  <td className="py-3 px-4 text-xs font-medium text-ink-800 dark:text-white/90">{order.customer}</td>
                  <td className={`py-3 px-4 text-xs text-ink-500 dark:text-white/50 ${onSelectCell ? filterable : ''}`} onClick={cellClick(order, 'store')} title="Click to filter by this store">{order.store}</td>
                  <td className={`py-3 px-4 text-right text-xs font-bold ${order.net < 0 ? 'text-rose-600 dark:text-rose-300' : 'text-ink-900 dark:text-white'}`}>
                    {formatCurrency(order.net, true)}
                  </td>
                  <td className={`py-3 px-4 text-xs text-ink-500 dark:text-white/50 ${onSelectCell ? filterable : ''}`} onClick={cellClick(order, 'salesperson')} title="Click to filter by this salesperson">{order.salesperson}</td>
                  <td className="py-3 px-4 text-xs text-ink-500 dark:text-white/50 tabular-nums">
                    {order.saleQty > 0 && <span>{order.saleQty} sold</span>}
                    {order.saleQty > 0 && order.returnQty > 0 && ' · '}
                    {order.returnQty > 0 && <span className="text-rose-500 dark:text-rose-300">{order.returnQty} returned</span>}
                  </td>
                  <td className="py-3 px-4" onClick={cellClick(order, 'billType')} title={order.replacedBy.length ? `Replaced by bill ${order.replacedBy.join(', ')} (same customer, bought on the return day) — click to filter by this bill type` : 'Click to filter by this bill type'}>
                    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${s.className}`}>
                      <span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} />
                      {s.label}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-4 mt-1 border-t border-ink-200/50 dark:border-white/10">
        <div className="flex items-center gap-2 text-xs text-ink-500 dark:text-white/50">
          <span>Rows per page:</span>
          <select
            value={pageSize}
            onChange={(e) => {
              setPageSize(Number(e.target.value));
              setPage(0);
            }}
            className="bg-transparent border border-ink-200/60 dark:border-white/15 rounded-md px-2 py-1 text-xs text-ink-700 dark:text-white/80 focus:outline-none focus:ring-1 focus:ring-brand-500"
          >
            {PAGE_SIZES.map((n) => (
              <option key={n} value={n} className="bg-white dark:bg-slate-800">
                {n}
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-3 text-xs text-ink-500 dark:text-white/50">
          <span>
            {from}–{to} of {sorted.length}
          </span>
          <div className="flex items-center gap-1">
            <button
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={safePage === 0}
              className="p-1.5 rounded-md border border-ink-200/60 dark:border-white/15 disabled:opacity-30 disabled:cursor-not-allowed hover:bg-brand-500/10 transition-colors"
              aria-label="Previous page"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="px-2 font-medium text-ink-700 dark:text-white/70">
              {safePage + 1} / {totalPages}
            </span>
            <button
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              disabled={safePage >= totalPages - 1}
              className="p-1.5 rounded-md border border-ink-200/60 dark:border-white/15 disabled:opacity-30 disabled:cursor-not-allowed hover:bg-brand-500/10 transition-colors"
              aria-label="Next page"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
