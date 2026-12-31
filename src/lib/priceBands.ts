/**
 * Price ranges for the price heatmap and the "price" click filter.
 * Price = selling price of ONE piece (line amount ÷ qty).
 * Key = "lo-hi" in rupees (hi empty = no upper limit); lo included, hi not.
 */
export interface PriceBand { key: string; label: string; lo: number; hi: number }

export const PRICE_BANDS: PriceBand[] = [
  { key: '0-10', label: 'Free gift', lo: 0, hi: 10 },
  { key: '10-3000', label: 'Under ₹3K', lo: 10, hi: 3000 },
  { key: '3000-5000', label: '₹3K–5K', lo: 3000, hi: 5000 },
  { key: '5000-7500', label: '₹5K–7.5K', lo: 5000, hi: 7500 },
  { key: '7500-10000', label: '₹7.5K–10K', lo: 7500, hi: 10000 },
  { key: '10000-15000', label: '₹10K–15K', lo: 10000, hi: 15000 },
  { key: '15000-20000', label: '₹15K–20K', lo: 15000, hi: 20000 },
  { key: '20000-30000', label: '₹20K–30K', lo: 20000, hi: 30000 },
  { key: '30000-50000', label: '₹30K–50K', lo: 30000, hi: 50000 },
  { key: '50000-', label: '₹50K+', lo: 50000, hi: Infinity },
];

export function bandIndex(price: number): number {
  const p = Math.max(0, price || 0);
  const i = PRICE_BANDS.findIndex((b) => p >= b.lo && p < b.hi);
  return i < 0 ? PRICE_BANDS.length - 1 : i;
}

export function inPriceBand(price: number, key: string): boolean {
  const [lo, hi] = key.split('-');
  const p = price || 0;
  return p >= Number(lo || 0) && (hi === '' || hi === undefined || p < Number(hi));
}

export function priceBandLabel(key: string): string {
  return PRICE_BANDS.find((b) => b.key === key)?.label ?? key;
}
