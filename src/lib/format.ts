export function formatCurrency(value: number, compact = false): string {
  if (compact) {
    if (value >= 10000000) return `₹${(value / 10000000).toFixed(2)}Cr`;
    if (value >= 100000) return `₹${(value / 100000).toFixed(2)}L`;
    if (value >= 1000) return `₹${(value / 1000).toFixed(1)}K`;
  }
  return `₹${Math.round(value).toLocaleString('en-IN')}`;
}

export function formatNumber(value: number): string {
  return Math.round(value).toLocaleString('en-IN');
}

export function formatPercent(value: number): string {
  return `${value.toFixed(1)}%`;
}

/**
 * A part's share of the total, for bar labels: "12.3%" ("<0.1%" for tiny parts).
 * Empty when there is no total.
 */
export function shareText(value: number, total: number): string {
  if (!(total > 0)) return '';
  const p = (value / total) * 100;
  if (p > 0 && p < 0.1) return '<0.1%';
  return `${p.toFixed(1)}%`;
}

/** Total to divide by: the number given, or the sum of the bars. */
export function shareTotal(share: number | boolean | undefined, values: number[]): number {
  if (typeof share === 'number') return share;
  return share ? values.reduce((s, v) => s + v, 0) : 0;
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}
