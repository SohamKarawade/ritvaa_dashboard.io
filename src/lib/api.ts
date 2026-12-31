import type { ProductLine, SkuImage,
  Order, OrderStatus, PaymentMode, Channel,
  DeliveryPartner, Category, Collection, Brand,
} from './types';

/**
 * Talks to the OMS FastAPI backend and converts each raw order row into
 * the `Order` shape the dashboard already understands.
 *
 * The backend returns objects keyed by human labels with spaces
 * (e.g. "Order ID", "Order Value") — see queries.py ORDERS. Everything below
 * maps those onto our typed fields. Product fields (SKU/Category/Collection/
 * Brand/COGS) are currently empty in the backend because only Order_Detail is
 * loaded, so we default them sensibly instead of assuming they exist.
 */

// In dev, Vite proxies /api to http://127.0.0.1:8080 (see vite.config.ts), so
// a relative path works both in the browser and when served by the backend.
const API_BASE = import.meta.env.VITE_API_BASE ?? '';

interface RawOrder {
  [key: string]: string | number | null;
}

// ---- value mappers -------------------------------------------------------

function mapStatus(orderStatus: string | null): OrderStatus {
  switch ((orderStatus ?? '').toLowerCase()) {
    case 'delivered': return 'delivered';
    case 'rto': return 'rto';
    case 'cancelled': return 'cancelled';
    case 'in transit': return 'in_transit';
    case 'confirmed': return 'confirmed';
    case 'returned': return 'returned';
    case 'pending': return 'pending';
    default: return 'placed';
  }
}

function mapPayment(mode: string | null): PaymentMode {
  return (mode ?? '').toLowerCase() === 'prepaid' ? 'Prepaid' : 'COD';
}

function num(v: string | number | null): number {
  if (v === null || v === undefined || v === '') return 0;
  const n = typeof v === 'number' ? v : parseFloat(String(v).replace(/[^0-9.-]/g, ''));
  return Number.isFinite(n) ? n : 0;
}

function str(v: string | number | null, fallback = ''): string {
  if (v === null || v === undefined) return fallback;
  const s = String(v).trim();
  return s === '' ? fallback : s;
}

/** Days between order date and delivery/RTO/cancellation date, 0 if unknown. */
function deliveryDays(orderDate: string | null, endDate: string | number | null): number {
  if (!orderDate || !endDate) return 0;
  const start = new Date(String(orderDate));
  const end = new Date(String(endDate));
  if (isNaN(start.getTime()) || isNaN(end.getTime())) return 0;
  const days = Math.round((end.getTime() - start.getTime()) / 86_400_000);
  return days >= 0 && days < 120 ? days : 0;
}

/** Delivered date (delivered orders) / RTO date (RTO orders) from the server.
 *  "Delivered/RTO/Cancellation Date" is the older server's name for it. */
function closedDate(raw: RawOrder): string | number | null {
  const v = raw['Closed Date'] ?? raw['Delivered/RTO/Cancellation Date'];
  return v === undefined ? null : v;
}

export function mapApiOrder(raw: RawOrder): Order {
  const orderDate = str(raw['Order Date']) || new Date().toISOString().slice(0, 10);

  return {
    id: str(raw['Order ID'], 'unknown'),
    // analytics.ts does new Date(o.date); a plain YYYY-MM-DD parses fine.
    date: new Date(orderDate).toISOString(),
    time: /^\d{1,2}:\d{2}/.test(str(raw['Order Time'])) ? str(raw['Order Time']).slice(0, 5) : null,
    customer: str(raw['Customer Name'], 'Guest'),
    city: str(raw['City'], 'Unknown'),
    state: str(raw['State'], 'Unknown'),
    value: num(raw['Order Value']),
    paymentMode: mapPayment(str(raw['Payment Mode'])),
    // Channel/product fields are free-text from the sheet; the app's union
    // types are just hints, so we cast. Empty product data falls back to a
    // single "Unknown" bucket rather than breaking the breakdown charts.
    channel: (str(raw['Channel'], 'Website')) as Channel,
    deliveryPartner: courierName(str(raw['Delivery Partner'])) as DeliveryPartner,
    status: mapStatus(str(raw['Order Status'])),
    category: (str(raw['Category'], 'Uncategorised')) as Category,
    collection: (str(raw['Collection'], 'Uncategorised')) as Collection,
    brand: (str(raw['Brand'], 'Ritvaa')) as Brand,
    deliveryDays: deliveryDays(orderDate, closedDate(raw)),
    // Used by the "Delivered Orders / Delivered Amount" KPIs, which count by
    // the day an order was delivered rather than the day it was placed.
    deliveredDate: str(closedDate(raw)) || null,
    isRepeatCustomer: str(raw['Customer Type']).toLowerCase() === 'repeat',
    details: {
      phone: str(raw['Phone']),
      email: str(raw['Email']),
      pincode: str(raw['Pincode']),
      awb: str(raw['AWB No.']).replace(/^-$/, ''),
      replacedOrderId: str(raw['Replaced Order ID']),
      orderType: str(raw['Order Type']),
      omsStatus: str(raw['OMS Status']),
      finalStatus: str(raw['Final Status']),
      deliveryRtoStatus: str(raw['Delivery/RTO Status']).replace(/^-$/, ''),
      reason: str(raw['Reason']),
      remark: str(raw['Remark']),
      discount: num(raw['Discount']),
      tax: num(raw['Tax']),
      shipping: num(raw['Shipping Charges']),
      quantity: num(raw['Quantity']),
      customerType: str(raw['Customer Type']),
      dispatchedDate: str(raw['Dispatched Date']),
      deliveredOn: str(raw['Delivered Date']),
      rtoDate: str(raw['RTO Date']),
    },
  };
}

// ---- fetching ------------------------------------------------------------

/**
 * Courier name as one consistent label. Blank / "-" means no courier was
 * assigned (it used to be shown as "Delhivery", which inflated that courier),
 * and spelling variants of the same courier are merged.
 */
function courierName(raw: string): string {
  const v = raw.trim();
  if (!v || v === '-') return 'Not assigned';
  const k = v.toLowerCase().replace(/\s+/g, ' ');
  if (k === 'bluedart' || k === 'blue dart') return 'Blue Dart';
  if (k === 'bluedart air' || k === 'blue dart air') return 'Blue Dart Air';
  return v;
}

export async function fetchOrders(): Promise<Order[]> {
  const res = await fetch(`${API_BASE}/api/orders`);
  if (!res.ok) throw new Error(`API ${res.status}: ${res.statusText}`);
  const rows: RawOrder[] = await res.json();
  return rows
    .map(mapApiOrder)
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
}

export async function checkHealth(): Promise<{ status: string; orders: number }> {
  const res = await fetch(`${API_BASE}/api/health`);
  if (!res.ok) throw new Error(`API ${res.status}`);
  return res.json();
}

/** Product lines for the Units Sold chart and the product gallery. */
export async function fetchProductLines(): Promise<ProductLine[]> {
  const res = await fetch(`${API_BASE}/api/product-lines`);
  if (!res.ok) throw new Error(`/api/product-lines returned ${res.status}`);
  const rows: Record<string, unknown>[] = await res.json();
  return rows.map((r) => ({
    orderId: String(r['Order ID'] ?? ''),
    sku: String(r['SKU'] ?? '').trim().toUpperCase(),
    name: String(r['Product Name'] ?? 'Unknown'),
    category: String(r['Category'] ?? 'Unmapped'),
    collection: String(r['Collection'] ?? 'Unmapped'),
    brand: String(r['Brand'] ?? 'Unmapped'),
    qty: Number(r['Quantity'] ?? 0) || 0,
    amount: Number(r['Line Amount'] ?? 0) || 0,
    amountInExcel: Number(r['Line Amount In Excel'] ?? r['Line Amount'] ?? 0) || 0,
    lineStatus: String(r['Line Status'] ?? ''),
    finalStatus: String(r['Line Final Status'] ?? ''),
    gender: String(r['Gender'] ?? 'Not specified'),
    vendor: String(r['Vendor'] ?? 'Not specified'),
  }));
}

/** Store (Odoo) bills with their store name, for "By Stores" on the Overview. */
export async function fetchStoreBills(): Promise<import('./analytics').StoreBill[]> {
  const res = await fetch(`${API_BASE}/api/store/orders-summary`);
  if (!res.ok) return [];
  const rows: Record<string, unknown>[] = await res.json();
  return rows.map((r) => ({
    id: String(r['id'] ?? ''),
    date: String(r['date'] ?? ''),
    store: String(r['store'] ?? 'Store'),
    net: Number(r['net'] ?? 0) || 0,
    confirmed: !!r['confirmed'],
  }));
}

/** SKU -> the website image/page, shared with the store dashboard. */
export async function fetchSkuImages(): Promise<Record<string, SkuImage>> {
  const res = await fetch(`${API_BASE}/api/sku-images`);
  if (!res.ok) return {};
  const data = await res.json();
  return (data && data.items) || {};
}
