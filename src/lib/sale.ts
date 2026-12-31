/**
 * Black Friday Sale: its days and its STRICT product list (/api/sale/black-friday,
 * loaded from the "Black Friday Sale" folder). Loaded once after login so every
 * page can tag sale products ("In Black Friday Sale").
 */
import { useEffect, useState } from 'react';

export interface SaleProduct {
  sku: string; brand: string | null; category: string | null; collection: string | null; vendor: string | null;
  base_cost: number | null; mrp: number | null; sale_mrp: number | null; discount: number | null; discount_pct: number | null;
}
export interface SaleInfo {
  loaded: boolean; name: string; start: string; end: string; files?: string; loaded_at?: string;
  products: SaleProduct[]; bySku: Map<string, SaleProduct>;
}

const EMPTY: SaleInfo = { loaded: false, name: 'Black Friday Sale', start: '2026-11-27', end: '2026-11-30', products: [], bySku: new Map() };
let cache: SaleInfo | null = null;
let pending: Promise<SaleInfo> | null = null;
const listeners = new Set<(s: SaleInfo) => void>();

export function loadSale(force = false): Promise<SaleInfo> {
  if (cache && !force) return Promise.resolve(cache);
  if (pending && !force) return pending;
  pending = fetch('/api/sale/black-friday', { credentials: 'same-origin', cache: 'no-store' })
    .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
    .then((d) => {
      const products: SaleProduct[] = (d?.products ?? []).map((p: SaleProduct) => ({ ...p, sku: String(p.sku).trim().toUpperCase() }));
      cache = d?.loaded
        ? { loaded: true, name: d.name || EMPTY.name, start: d.start || EMPTY.start, end: d.end || EMPTY.end, files: d.files, loaded_at: d.loaded_at, products, bySku: new Map(products.map((p) => [p.sku, p])) }
        : EMPTY;
      listeners.forEach((l) => l(cache!));
      return cache;
    })
    .catch(() => {                                   // not cached, so the next visit tries again
      listeners.forEach((l) => l(EMPTY));
      return EMPTY;
    })
    .finally(() => { pending = null; });
  return pending;
}

/** The sale product of a SKU (undefined when not in the sale or not loaded yet). */
export function saleOf(sku: string | null | undefined): SaleProduct | undefined {
  return sku ? cache?.bySku.get(sku.trim().toUpperCase()) : undefined;
}

export function useSale(): SaleInfo | null {
  const [s, setS] = useState<SaleInfo | null>(cache);
  useEffect(() => {
    listeners.add(setS);
    if (!cache) loadSale();
    return () => { listeners.delete(setS); };
  }, []);
  return s;
}
