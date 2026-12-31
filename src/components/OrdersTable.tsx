import { useMemo, useState } from 'react';
import { useExportTable } from '@/lib/excelExport';
import { ArrowUp, ArrowDown, ArrowUpDown, ChevronLeft, ChevronRight } from 'lucide-react';
import type { Order, OrderStatus } from '@/lib/types';
import { formatCurrency, formatDate } from '@/lib/format';
import { useRevealProgress } from '@/lib/anim';
import { chartClickHandler } from '@/lib/clickIntent';

export type OrderCellField = 'city' | 'paymentMode' | 'deliveryPartner' | 'status';

interface OrdersTableProps {
  orders: Order[];
  animateKey?: string;
  /** Single click on a City / Payment / Partner / Status cell: filter by that value. */
  onSelectCell?: (field: OrderCellField, value: string) => void;
  /** Double click anywhere on a row: products in that order. */
  onOpenOrder?: (order: Order) => void;
}

type SortKey = 'id' | 'date' | 'customer' | 'city' | 'value' | 'paymentMode' | 'deliveryPartner' | 'status';
type SortDir = 'asc' | 'desc';

const statusStyles: Record<OrderStatus, { label: string; className: string; dot: string }> = {
  placed: { label: 'Placed', className: 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 border-indigo-500/20 dark:border-indigo-400/30', dot: 'bg-indigo-500 dark:bg-indigo-400' },
  pending: { label: 'Pending', className: 'bg-slate-500/10 text-slate-600 dark:text-slate-300 border-slate-500/20 dark:border-slate-400/30', dot: 'bg-slate-500 dark:bg-slate-400' },
  confirmed: { label: 'Confirmed', className: 'bg-sky-500/10 text-sky-600 dark:text-sky-300 border-sky-500/20 dark:border-sky-400/30', dot: 'bg-sky-500 dark:bg-sky-400' },
  in_transit: { label: 'In Transit', className: 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-300 border-cyan-500/20 dark:border-cyan-400/30', dot: 'bg-cyan-500 dark:bg-cyan-400' },
  delivered: { label: 'Delivered', className: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-300 border-emerald-500/20 dark:border-emerald-400/30', dot: 'bg-emerald-500 dark:bg-emerald-400' },
  rto: { label: 'RTO', className: 'bg-amber-500/10 text-amber-600 dark:text-amber-300 border-amber-500/20 dark:border-amber-400/30', dot: 'bg-amber-500 dark:bg-amber-400' },
  cancelled: { label: 'Cancelled', className: 'bg-rose-500/10 text-rose-600 dark:text-rose-300 border-rose-500/20 dark:border-rose-400/30', dot: 'bg-rose-500 dark:bg-rose-400' },
  returned: { label: 'Returned', className: 'bg-orange-500/10 text-orange-600 dark:text-orange-300 border-orange-500/20 dark:border-orange-400/30', dot: 'bg-orange-500 dark:bg-orange-400' },
};

const PAGE_SIZES = [10, 20, 50, 100];

export function OrdersTable({ orders, animateKey, onSelectCell, onOpenOrder }: OrdersTableProps) {
  // Single click on a filterable cell filters; double click anywhere opens the order's products.
  const cellClick = (order: Order, field?: OrderCellField) =>
    chartClickHandler(0, {
      onSelect: field && onSelectCell ? () => onSelectCell(field, String(order[field])) : undefined,
      onOpen: onOpenOrder ? () => onOpenOrder(order) : undefined,
    });
  const filterable = 'cursor-pointer hover:underline underline-offset-2 decoration-dotted';
  const [ref] = useRevealProgress<HTMLDivElement>(600);
  const revealKey = animateKey ?? '';
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(0);
  const [sortKey, setSortKey] = useState<SortKey | null>(null);
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  // Excel export: every order in the list (all pages)
  useExportTable(useMemo(() => orders.map((o) => ({
    'Order ID': o.id, Date: o.date.slice(0, 10), Customer: o.customer, City: o.city, State: o.state,
    'Value (₹)': Math.round(o.value * 100) / 100, Payment: o.paymentMode, Channel: o.channel, 'Delivery partner': o.deliveryPartner,
    Status: statusStyles[o.status]?.label ?? o.status, Category: o.category, Collection: o.collection, Brand: o.brand,
    'Dispatched on': o.details?.dispatchedDate ?? '', 'Delivered on': o.details?.deliveredOn ?? '', 'RTO on': o.details?.rtoDate ?? '',
    'Delivered / closed': o.deliveredDate ? o.deliveredDate.slice(0, 10) : '', 'Delivery days': o.deliveryDays || '',
    AWB: o.details?.awb ?? '', Pincode: o.details?.pincode ?? '',
  })), [orders]), { fallbackTitle: 'Orders', ref });

  const sorted = useMemo(() => {
    if (!sortKey) return orders;
    const copy = [...orders];
    copy.sort((a, b) => {
      let av: string | number = a[sortKey] as string | number;
      let bv: string | number = b[sortKey] as string | number;
      if (sortKey === 'value') {
        av = a.value;
        bv = b.value;
      } else if (sortKey === 'date') {
        av = new Date(a.date).getTime();
        bv = new Date(b.date).getTime();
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
              <SortHeader label="Order ID" sortKey="id" width="w-[130px]" />
              <SortHeader label="Date" sortKey="date" />
              <SortHeader label="Customer" sortKey="customer" />
              <SortHeader label="City" sortKey="city" />
              <SortHeader label="Value" sortKey="value" align="right" />
              <SortHeader label="Payment" sortKey="paymentMode" />
              <SortHeader label="Partner" sortKey="deliveryPartner" />
              <SortHeader label="Status" sortKey="status" />
            </tr>
          </thead>
          <tbody>
            {visibleOrders.map((order, i) => {
              const s = statusStyles[order.status];
              return (
                <tr
                  key={`${revealKey}-${order.id}-${i}`}
                  className={`border-b border-ink-100/50 dark:border-white/5 hover:bg-brand-500/5 transition-colors animate-fade-in ${onOpenOrder ? 'cursor-pointer' : ''}`}
                  style={{ animationDelay: `${i * 0.02}s` }}
                  onClick={cellClick(order)}
                  title={onOpenOrder ? 'Double-click to see this order\'s products' : undefined}
                >
                  <td className="py-3 px-4 font-mono text-xs font-medium text-ink-700 dark:text-white/80">
                    <span className="block max-w-[110px] truncate" title={order.id}>{order.id}</span>
                  </td>
                  <td className="py-3 px-4 text-xs text-ink-500 dark:text-white/50">{formatDate(order.date)}</td>
                  <td className="py-3 px-4 text-xs font-medium text-ink-800 dark:text-white/90">{order.customer}</td>
                  <td className={`py-3 px-4 text-xs text-ink-500 dark:text-white/50 ${onSelectCell ? filterable : ''}`} onClick={cellClick(order, 'city')} title="Click to filter by this city">{order.city}</td>
                  <td className="py-3 px-4 text-right text-xs font-bold text-ink-900 dark:text-white">
                    {formatCurrency(order.value, true)}
                  </td>
                  <td className="py-3 px-4" onClick={cellClick(order, 'paymentMode')} title="Click to filter by this payment mode">
                    <span
                      className={`text-xs font-medium px-2 py-0.5 rounded-md ${onSelectCell ? 'cursor-pointer' : ''} ${
                        order.paymentMode === 'COD'
                          ? 'bg-amber-500/10 text-amber-600 dark:text-amber-300'
                          : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-300'
                      }`}
                    >
                      {order.paymentMode}
                    </span>
                  </td>
                  <td className={`py-3 px-4 text-xs text-ink-500 dark:text-white/50 ${onSelectCell ? filterable : ''}`} onClick={cellClick(order, 'deliveryPartner')} title="Click to filter by this courier">{order.deliveryPartner}</td>
                  <td className="py-3 px-4" onClick={cellClick(order, 'status')} title="Click to filter by this status">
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
