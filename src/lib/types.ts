export type OrderStatus =
  | 'placed'
  | 'pending'
  | 'confirmed'
  | 'in_transit'
  | 'delivered'
  | 'rto'
  | 'cancelled'
  | 'returned';

export type PaymentMode = 'COD' | 'Prepaid';

export type Channel = 'Website' | 'Amazon' | 'Flipkart' | 'Myntra' | 'Instagram';

export type DeliveryPartner = 'Amazon' | 'Flipkart' | 'Delhivery' | 'Bluedart' | 'DTDC';

export type Category = 'Necklaces' | 'Earrings' | 'Rings' | 'Bracelets' | 'Anklets' | 'Bangles';

export type Collection = 'Bridal' | 'Festive' | 'Everyday' | 'Heritage' | 'Contemporary';

export type Brand = 'Ritvaa' | 'Ritvaa Luxe' | 'Ritvaa Essentials';

export interface Order {
  id: string;
  date: string; // ISO
  /** Time the order was placed, 'HH:MM' (from Order_Detail's Order Date, Dec 2026); null when not known. */
  time?: string | null;
  customer: string;
  city: string;
  state: string;
  value: number;
  paymentMode: PaymentMode;
  channel: Channel;
  deliveryPartner: DeliveryPartner;
  status: OrderStatus;
  category: Category;
  collection: Collection;
  brand: Brand;
  deliveryDays: number;
  /** The day the order closed: Delivered_Date for delivered orders, RTO_Date
   *  for RTO orders; null when not closed yet. Drives the "Delivered" counts. */
  deliveredDate: string | null;
  isRepeatCustomer: boolean;
  /** Everything else from Order_Detail, shown in the order search panel. */
  details?: OrderDetails;
}

export interface OrderDetails {
  phone: string;
  email: string;
  pincode: string;
  awb: string;
  replacedOrderId: string;
  orderType: string;
  omsStatus: string;
  finalStatus: string;
  deliveryRtoStatus: string;
  reason: string;
  remark: string;
  discount: number;
  tax: number;
  shipping: number;
  quantity: number;
  customerType: string;
  /** Order_Detail's separate dates ('' when blank). */
  dispatchedDate?: string;
  deliveredOn?: string;
  rtoDate?: string;
}

export type DateRangeKey =
  | 'today'
  | 'yesterday'
  | 'this_month'
  | 'last_month'
  | 'custom'
  | 'full';

export interface Filters {
  dateRange: DateRangeKey;
  channel: string;
  category: string;
  collection: string;
  brand: string;
  paymentMode: string;
  deliveryPartner: string;
  status: string;
  /** YYYY-MM-DD, used only when dateRange === 'custom'. */
  customStart?: string;
  customEnd?: string;
  /** From Product_Detail's Gender / Vendor columns ('All' = no filter). */
  gender: string;
  vendor: string;
  /** Set only by clicking a chart (Orders by State / City). */
  state?: string;
  city?: string;
  /** Set only for the product page opened from one order in Recent Orders. */
  orderId?: string;
  /** Set by clicking the delivery charts: days from order to delivery/RTO, "lo-hi". */
  deliveryDays?: string;
  /** Days since the order was placed, "lo-hi" (Delivery page aging chart). */
  ageDays?: string;
  /** Delivered/RTO date between these (YYYY-MM-DD), from the deliveries line chart. */
  deliveredStart?: string;
  deliveredEnd?: string;
  /** Price of one piece, "lo-hi" in ₹ (from the price heatmap). */
  price?: string;
  /** Delivery page: orders on the road to the customer / RTO coming back (lib/transit.ts). Replaces the status filter. */
  transit?: 'to_customer' | 'rto';
}

export type ThemeMode = 'dark' | 'light';

export type PageKey =
  | 'overview'
  | 'search'
  | 'abandoned'
  | 'smart-pricing'
  | 'trending'
  | 'vendors'
  | 'competitor'
  | 'product-status'
  | 'alerts'
  | 'online-sales'
  | 'stock-search'
  | 'stock-analysis'
  | 'stock-health'
  | 'stock-intel'
  | 'stock-dead'
  | 'teams'
  | 'store'
  | 'store-overview'
  | 'store-products'
  | 'store-feedback'
  | 'store-eod'
  | 'store-stock'
  | 'black-friday'
  | 'top-products'
  | 'map'
  | 'calendar'
  | 'team-ecommerce'
  | 'team-crm'
  | 'team-inventory'
  | 'team-marketplace'
  | 'assistant'
  | 'delivery'
  | 'delivery-partners'
  | 'crm'
  | 'products'
  | 'customers'
  | 'developer';

/** One product line from Product_Detail (via /api/product-lines). */
export interface ProductLine {
  orderId: string;
  sku: string;
  name: string;
  category: string;
  collection: string;
  brand: string;
  qty: number;
  amount: number;
  /** Amount exactly as typed in Product_Detail (differs only where it was corrected). */
  amountInExcel: number;
  /** Status of this product line in Product_Detail. */
  lineStatus: string;
  /** "Final Status" column of Product_Detail (Delivered / RTO / Cancelled …). */
  finalStatus: string;
  gender: string;
  vendor: string;
}

/** the website product match for a SKU (via /api/sku-images). */
export interface SkuImage {
  title?: string | null;
  url?: string | null;
  image?: string | null;
  match?: string;
}
