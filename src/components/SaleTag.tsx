import { Sparkles } from 'lucide-react';
import { useSale } from '@/lib/sale';

/** "In Black Friday Sale" tag, shown next to any product that is in the sale file. */
export function SaleTag({ sku, className = '', showOff = true }: { sku: string | null | undefined; className?: string; showOff?: boolean }) {
  const sale = useSale();
  const p = sku ? sale?.bySku.get(sku.trim().toUpperCase()) : undefined;
  if (!p) return null;
  const off = showOff && p.discount_pct ? ` · ${Math.round(p.discount_pct * 100)}% off` : '';
  return (
    <span title={`In the Black Friday Sale${p.sale_mrp ? ` · sale price ₹${Math.round(p.sale_mrp).toLocaleString('en-IN')}` : ''}${p.mrp ? ` (MRP ₹${Math.round(p.mrp).toLocaleString('en-IN')})` : ''}`}
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-amber-400/60 bg-gradient-to-r from-black to-[#1a1030] px-1.5 py-px align-middle text-[10px] font-bold text-amber-300 ${className}`}>
      <Sparkles className="h-2.5 w-2.5" />In Black Friday Sale{off}
    </span>
  );
}
