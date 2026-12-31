import type { Order } from './types';

/**
 * Filter dropdown values, derived from whatever orders actually loaded — so
 * the dropdowns only ever show channels, partners, cities etc. that exist in
 * the real data. Rebuilt once after the fetch (see App), replacing the old
 * hard-coded mock lists.
 */
export interface FilterOptions {
  channels: string[];
  categories: string[];
  collections: string[];
  brands: string[];
  paymentModes: string[];
  deliveryPartners: string[];
  statuses: string[];
}

const STATUS_ORDER = ['placed', 'confirmed', 'in_transit', 'delivered', 'rto', 'cancelled', 'returned'];

function uniqueSorted(values: string[]): string[] {
  return Array.from(new Set(values.filter(Boolean))).sort();
}

/** `lineBrands`: brands from Product_Detail (an order can hold more than one). */
export function buildFilterOptions(orders: Order[], lineBrands: string[] = []): FilterOptions {
  return {
    channels: ['All', ...uniqueSorted(orders.map((o) => o.channel))],
    categories: ['All', ...uniqueSorted(orders.map((o) => o.category))],
    collections: ['All', ...uniqueSorted(orders.map((o) => o.collection))],
    brands: ['All', ...uniqueSorted([...orders.map((o) => o.brand), ...lineBrands])],
    paymentModes: ['All', 'COD', 'Prepaid'],
    deliveryPartners: ['All', ...uniqueSorted(orders.map((o) => o.deliveryPartner))],
    statuses: [
      'All',
      ...uniqueSorted(orders.map((o) => o.status)).sort(
        (a, b) => STATUS_ORDER.indexOf(a) - STATUS_ORDER.indexOf(b)
      ),
    ],
  };
}

// Sensible empty default so the bar renders before data arrives.
export const emptyFilterOptions: FilterOptions = {
  channels: ['All'],
  categories: ['All'],
  collections: ['All'],
  brands: ['All'],
  paymentModes: ['All', 'COD', 'Prepaid'],
  deliveryPartners: ['All'],
  statuses: ['All'],
};

// Mutable holder the FilterBar reads from.
export let filterOptions: FilterOptions = emptyFilterOptions;

export function setFilterOptions(opts: FilterOptions): void {
  filterOptions = opts;
}
