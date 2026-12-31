/**
 * What the robot knows about the dashboard itself: every page, what each
 * number means and how it is counted. Used for "what is RTO?", "how is
 * revenue calculated?", "what does the Delivery page show?", "where can I
 * see cancellations by city?".
 */
import type { PageKey } from '@/lib/types';

export interface Term {
  key: string;
  /** Words that mean this term. */
  match: RegExp;
  name: string;
  meaning: string;
  counted: string;
  where: { page: PageKey; label: string; section: string };
  ask: string;
}

export const GLOSSARY: Term[] = [
  {
    key: 'revenue', match: /\b(revenue|sales|turnover|total revenue)\b/, name: 'Revenue',
    meaning: 'The value of online orders that are still good business — placed, confirmed, shipped or delivered.',
    counted: 'Order value added up for orders placed in the selected dates, leaving out cancelled, RTO and returned orders.',
    where: { page: 'overview', label: 'Overview', section: 'Total Revenue card and the Revenue chart' }, ask: "show revenue for this month",
  },
  {
    key: 'orders', match: /\b(total orders|orders|order count)\b/, name: 'Total orders',
    meaning: 'How many online orders came in.',
    counted: 'Orders placed in the selected dates. On the Overview card cancelled and RTO orders are left out; the Calendar "Orders received" count includes every order.',
    where: { page: 'overview', label: 'Overview', section: 'Total Orders card' }, ask: 'how many orders this month',
  },
  {
    key: 'rto', match: /\b(rto|return to origin|returned to origin)\b/, name: 'RTO (Return to Origin)',
    meaning: 'A shipment the customer did not accept — the courier sends it back to us.',
    counted: 'Orders whose status is RTO. Counted on the RTO date (order date if blank) on the Calendar; by order date on the Overview risk cards.',
    where: { page: 'delivery-partners', label: 'Delivery Partners', section: 'RTO rate per courier, and the Overview RTO cards' }, ask: 'which courier has the most rto',
  },
  {
    key: 'rto_rate', match: /\b(rto rate|rto %|rto percent(age)?)\b/, name: 'RTO rate',
    meaning: 'Out of finished shipments, the share that came back.',
    counted: 'RTO ÷ (Delivered + RTO) × 100.',
    where: { page: 'delivery-partners', label: 'Delivery Partners', section: 'courier table' }, ask: 'rto rate by state',
  },
  {
    key: 'cancelled', match: /\b(cancel+ed|cancel+ation|cancel)\b/, name: 'Cancelled',
    meaning: 'Orders cancelled before shipping (by the customer or after a CRM call).',
    counted: 'Orders with status Cancelled; the Overview also shows the amount.',
    where: { page: 'overview', label: 'Overview', section: 'Cancelled Count and Cancelled Amount cards' }, ask: 'cancelled orders this month by reason',
  },
  {
    key: 'delivered', match: /\b(delivered orders?|deliveries|delivered)\b/, name: 'Delivered orders',
    meaning: 'Orders that reached the customer.',
    counted: 'Counted on the day they were delivered (delivered date), so "delivered yesterday" can include orders placed last week.',
    where: { page: 'overview', label: 'Overview', section: 'Delivered Orders and Delivered Amount cards' }, ask: 'how many orders were delivered yesterday',
  },
  {
    key: 'delivery_rate', match: /\b(delivery rate|success rate|delivery success)\b/, name: 'Delivery rate',
    meaning: 'How many of the orders placed have been delivered.',
    counted: 'On the Overview: delivered ÷ total orders placed in the period. Couriers: delivered ÷ (delivered + RTO).',
    where: { page: 'overview', label: 'Overview', section: 'Delivery Rate card' }, ask: 'delivery rate by courier',
  },
  {
    key: 'aov', match: /\b(aov|average order value|avg order value|average order)\b/, name: 'Average order value (AOV)',
    meaning: 'How much a typical paid order is worth.',
    counted: 'Value of confirmed, in-transit and delivered orders ÷ how many there are.',
    where: { page: 'overview', label: 'Overview', section: 'Avg Order Value card' }, ask: 'average order value this month',
  },
  {
    key: 'cod', match: /\b(cod|cash on delivery|prepaid)\b/, name: 'COD vs Prepaid',
    meaning: 'COD = customer pays the courier in cash at delivery. Prepaid = paid online while ordering.',
    counted: 'From the payment mode of each order. COD orders usually have a higher RTO rate.',
    where: { page: 'overview', label: 'Overview', section: 'Payment Split donut' }, ask: 'cod vs prepaid this month',
  },
  {
    key: 'pending', match: /\b(pending|awaiting dispatch|not dispatched)\b/, name: 'Pending / awaiting dispatch',
    meaning: 'Orders placed but not yet handed to a courier.',
    counted: 'Orders with status pending, placed or confirmed.',
    where: { page: 'delivery', label: 'Delivery', section: 'Awaiting Dispatch card and table' }, ask: 'pending orders by city',
  },
  {
    key: 'in_transit', match: /\b(in transit|on the way)\b/, name: 'In transit',
    meaning: 'Shipped and on the road to the customer.',
    counted: 'Orders with status In Transit, with their age in days since ordering.',
    where: { page: 'delivery', label: 'Delivery', section: 'In Transit Now card, aging chart and table' }, ask: 'orders in transit by courier',
  },
  {
    key: 'repeat', match: /\b(repeat customers?|repeat rate|returning (buyers|customers))\b/, name: 'Repeat customers',
    meaning: 'Orders from customers who had bought before.',
    counted: 'Orders marked Repeat in the order sheet ÷ all orders.',
    where: { page: 'overview', label: 'Overview', section: 'Repeat Customers card' }, ask: 'repeat customer rate this month',
  },
  {
    key: 'delivery_time', match: /\b(avg delivery time|average delivery time|delivery time|days to deliver)\b/, name: 'Average delivery time',
    meaning: 'How many days an order takes from ordering to delivery.',
    counted: 'Order date to delivered date, averaged over delivered orders.',
    where: { page: 'delivery-partners', label: 'Delivery Partners', section: 'Avg days per courier and the delivery time chart' }, ask: 'average delivery days by courier',
  },
  {
    key: 'mails', match: /\b(mailDesk|team mails?|mails)\b/, name: 'Team mails (MailDesk)',
    meaning: 'Mails the Ecommerce, CRM and Inventory teams send from MailDesk for every order (new order → CRM confirmation → QC & dispatch → delivery update).',
    counted: 'Sent mails plus drafts created; each mail is linked to our order by its number.',
    where: { page: 'team-ecommerce', label: 'Team pages', section: 'the Ecommerce, CRM, Inventory and Marketplace pages under Teams' }, ask: 'team performance this month',
  },
  {
    key: 'dispatched', match: /\b(dispatch(ed)?|shipped)\b/, name: 'Dispatched',
    meaning: 'Handed over to the courier.',
    counted: 'Calendar: orders now in transit, delivered or RTO, on their order date. MailDesk: the dispatch date the Inventory team entered.',
    where: { page: 'calendar', label: 'Calendar', section: 'Dispatched tile' }, ask: 'how many orders were dispatched yesterday',
  },
];

export interface PageInfo {
  page: PageKey;
  name: string;
  match: RegExp;
  about: string;
  parts: string[];
}

export const PAGES_INFO: PageInfo[] = [
  {
    page: 'overview', name: 'Overview', match: /\b(overview|home|main)( page| dashboard)?\b/,
    about: 'The big picture of online sales for the dates you pick.',
    parts: ['8 KPI cards: revenue, orders, delivered orders & amount, delivery rate, AOV, repeat customers, delivery time', 'RTO and cancellation risk cards', 'Revenue and orders over time', 'Order status pipeline', 'Delivery partner performance, channel and gender split', 'India map by state and city', 'Price-range heatmap', 'Category, collection, brand and vendor charts', 'Recent orders table'],
  },
  {
    page: 'store-overview', name: 'Store Dashboard', match: /\b(store|odoo|offline)( dashboard| page)?\b/,
    about: 'Your physical store (Odoo POS) sales — laid out like the online Overview, plus a Products page.',
    parts: ['8 KPI cards: revenue, orders, visiting customers, conversion, AOV, repeat customers, visits again, time between purchases', 'Sale + Return and Return cards', 'Revenue and orders over time', 'Bill type pipeline (Sale / Sale + Return / Return)', 'Brand, store and gender split', 'Sales by day and time', 'Category, collection, store and vendor charts', 'Price-range heatmap and India map', 'Recent bills table'],
  },
  {
    page: 'calendar', name: 'Calendar', match: /\bcalendar\b/,
    about: 'One tile per day showing how many orders were received, confirmed, dispatched, delivered, cancelled or went RTO.',
    parts: ['Event tiles to pick what to count', 'Filter tiles (category, brand, courier …)', 'Click a day for its orders, double-click for product photos'],
  },
  {
    page: 'team-ecommerce', name: 'Ecommerce team', match: /\b(e-?commerce|ecom)( team)? page\b/,
    about: 'New order mails by the Ecommerce team in MailDesk.',
    parts: ['Mails today and orders placed today', 'Average time of the mail for today\'s orders, order → mail days, draft → sent time', 'Mails per day with a 7-day average line', 'Website orders placed but the new order mail not sent yet', 'New order mails and mails per person'],
  },
  {
    page: 'team-crm', name: 'CRM team', match: /\bcrm( team)? page\b/,
    about: 'CRM confirmations, cancellations and the orders still waiting for CRM.',
    parts: ['Pending orders stuck at CRM (same as MailDesk\'s CRM queue)', 'Confirmed / cancelled / replacement, with reasons', 'New order mail → CRM days, cancel rate by payment type, gender', 'Mails per day with a 7-day average line', 'Cancelled orders table and mails per person'],
  },
  {
    page: 'team-inventory', name: 'Inventory team', match: /\b(inventory|qc|dispatch)( team)? page\b/,
    about: 'QC & dispatch mails and the orders still waiting at QC & dispatch.',
    parts: ['Orders remaining at QC & dispatch', 'QC passed / failed with reasons, dispatch status', 'Where dispatched orders are now (delivered, in transit, RTO)', 'Mails per day with a 7-day average line', 'Dispatched orders table and mails per person'],
  },
  {
    page: 'team-marketplace', name: 'Marketplace team', match: /\bmarketplace( team)? page\b/,
    about: 'Marketplace orders (Amazon, Flipkart, Myntra …) mailed to Inventory.',
    parts: ['Pick a platform to see only its numbers', 'Dispatch due today and past due', 'Orders by platform, payment mode, top products, states', 'Mails per day with a 7-day average line', 'Marketplace orders table and mails per person'],
  },
  {
    page: 'delivery', name: 'Delivery', match: /\bdelivery( page)?\b/,
    about: 'Live view of what is on the road and an order tracker.',
    parts: ['Track any order by ID or AWB (with team mails beside it)', 'In transit, awaiting dispatch, RTO on the way', 'Aging of shipments, by courier, by state and category', 'Active shipments table'],
  },
  {
    page: 'delivery-partners', name: 'Delivery Partners', match: /\b(delivery partners?|couriers?|partners?)( page)?\b/,
    about: 'Compares couriers: deliveries, success rate, RTO and speed.',
    parts: ['Deliveries completed and average days', 'Best and worst courier', 'Deliveries per day with average line', 'Delivery time buckets, by state and by payment mode', 'Courier table'],
  },
];

export function findTerm(text: string): Term | undefined {
  // most specific first (rto rate before rto)
  const order = ['rto_rate', 'delivery_rate', 'delivery_time', 'repeat', 'aov', 'in_transit', 'pending', 'mails', 'dispatched', 'cod', 'rto', 'cancelled', 'delivered', 'revenue', 'orders'];
  for (const k of order) {
    const t = GLOSSARY.find((g) => g.key === k);
    if (t && t.match.test(text)) return t;
  }
  return undefined;
}

export function findPage(text: string): PageInfo | undefined {
  // delivery partners before delivery
  const order: PageKey[] = ['calendar', 'team-ecommerce', 'team-crm', 'team-inventory', 'team-marketplace', 'delivery-partners', 'delivery', 'store-overview', 'overview'];
  for (const p of order) {
    const info = PAGES_INFO.find((x) => x.page === p);
    if (info && info.match.test(text)) return info;
  }
  return undefined;
}
