import type { PageKey } from './types';

/**
 * The "online" login (Developer → Users): the online dashboard without
 *   - base price (and Smart Pricing / Black Friday profit, which are worked out from it)
 *   - the store side: store overview, the Store side of the Calendar and Products, store bills,
 *     Customer Feedback, EOD Reports, Stock Changes
 *   - the Vendor page and Teams.
 * The server refuses that data too (dashboard/backend/auth.py ONLINE_BLOCKED); this only keeps
 * the pages and switches out of sight.
 */
let role: string | null = null;
export function setAccessRole(r: string | null | undefined) { role = r ?? null; }
export function isOnlineOnly(): boolean { return role === 'online'; }

export const ONLINE_HIDDEN_PAGES: PageKey[] = [
  'store', 'store-overview', 'store-products', 'store-feedback', 'store-eod', 'store-stock',
  'vendors', 'teams', 'smart-pricing', 'black-friday',
];
export const onlineHidden = (page: PageKey) => isOnlineOnly() && ONLINE_HIDDEN_PAGES.includes(page);
