/** Orders, team mails, carts, sale list and the other online answers. */
import { products, type Product } from './catalog';
import { TODAY, at, between, daysOf, plus } from './clock';
import { person } from './people';
import { SALE, orders, saleOff, sold, type OnlineOrder } from './sales';
import { rng } from './random';

const OMS: Record<OnlineOrder['status'], string> = { Delivered: 'Shipped complete', RTO: 'Shipped & Returned', Cancelled: 'Cancelled', 'In Transit': 'Shipped complete', Confirmed: 'Allocated', Pending: 'Allocated', Returned: 'Delivered Return' };
export const ordersAnswer = () => orders.map((o) => {
  const l = o.lines[0].p, closed = o.delivered || o.rto;
  return {
    'Order ID': o.id, 'Order Date': o.day, 'Order Time': o.time, 'Customer Name': o.who.name, Phone: o.who.phone, Email: o.who.email, City: o.who.city, State: o.who.state, Pincode: o.who.pin, Channel: o.channel,
    SKU: l.sku, 'Product Name': l.name, Category: l.category, Collection: l.collection, 'Sub Category': l.collection, Brand: l.brand, Quantity: o.lines.reduce((t, x) => t + x.qty, 0), 'Line Count': o.lines.length, 'Unit Price': l.price,
    'Order Value': o.value, COGS: o.lines.reduce((t, x) => t + x.p.cost * x.qty, 0), 'Gross Margin': 0, Tax: Math.round(o.value * 0.029), Discount: o.discount, 'Shipping Charges': o.ship, 'Payment Mode': o.cod ? 'COD' : 'Prepaid', 'Order Status': o.status,
    'OMS Status': OMS[o.status], 'Final Status': o.status === 'Confirmed' ? 'Pending' : o.status, 'Order Type': o.cod ? 'COD' : 'Prepaid', 'Replaced Order ID': o.replaced, 'Delivery Partner': o.courier, 'AWB No.': o.awb,
    'Delivery/RTO Status': o.status === 'In Transit' ? (o.back ? 'RTO initiated' : 'Dispatched') : o.status === 'Confirmed' ? 'Pending' : o.status, 'Dispatched Date': o.dispatched, 'Delivered Date': o.delivered, 'RTO Date': o.rto, 'Closed Date': closed,
    Reason: o.reason, Remark: '', 'Return Qty': o.status === 'Returned' ? 1 : 0, 'Customer Type': o.repeat ? 'Repeat' : 'New',
  };
});
export const linesAnswer = () => orders.flatMap((o) => o.lines.map((l) => ({
  'Order ID': o.id, SKU: l.p.sku, 'Product Name': l.p.name, Category: l.p.category, Collection: l.p.collection, Brand: l.p.brand, Gender: l.p.gender, Vendor: l.p.vendor, Quantity: l.qty, 'Line Amount': l.amount, 'Line Amount In Excel': l.amount, 'Line Status': o.status, 'Line Final Status': o.status,
})));
export const imagesAnswer = () => ({ generatedAt: `${TODAY}T06:00:00`, items: Object.fromEntries(products.map((p) => [p.sku, { title: p.name, handle: p.sku.toLowerCase(), url: p.url || null, image: p.image, match: 'catalog' }])) });

// ---- mails of the teams ----
const MAILERS = { Ecommerce: ['Sejal', 'Vivek'], CRM: ['Prerna', 'Lavanya', 'Ojas'], Inventory: ['Dhruv', 'Hetal'], Marketplace: ['Vivek'] };
export function mailsAnswer() {
  const r = rng(31), mails: Record<string, unknown>[] = [], market: Record<string, unknown>[] = [];
  let id = 1;
  const stamp = (day: string, h: number, m: number) => `${day}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`;
  const last = `${TODAY}T18:20:00`;
  for (const o of orders) {
    if (o.day < '2026-09-15') continue;
    const mk = o.channel !== 'Ritvaa_HO', late = Number(o.time.slice(0, 2)) >= 17;
    let day = late ? plus(o.day, 1) : o.day, h = late ? r.int(10, 12) : Math.min(18, Math.max(10, Number(o.time.slice(0, 2)) + r.int(0, 2)));
    const push = (team: keyof typeof MAILERS, type: string, extra: Record<string, unknown> = {}, status = 'sent') => {
      const t = stamp(day, h, r.int(0, 59));
      if (t > last) return false;
      const drafted = r.chance(0.2), made = drafted ? stamp(day, Math.max(9, h - 1), r.int(0, 40)) : t;
      mails.push({ id: id++, team, mail_type: type, status, order_ref: `#${o.id}`, order_no: o.id, oms_number: o.id, shopify_number: `#${o.id}`, customer_name: o.who.name, employee: r.pick(MAILERS[team]), mailbox: `${team.toLowerCase()}@example.com`, mail_at: t, created_at: made, sent_at: status === 'sent' ? t : null,
        order_date: o.day, payment_type: o.cod ? 'COD' : 'Prepaid', gender: 'Female', attempts: r.chance(0.06) ? 2 : 1, order_group: o.id, source: mk ? 'marketplace' : 'website', match_type: 'shopify', mail_from: `${team.toLowerCase()}@example.com`, ...extra });
      return true;
    };
    if (mk) {
      const l = o.lines[0], info = { marketplace: o.channel, product_name: l.p.name, sku: l.p.sku, qty: l.qty, dispatch_due_date: plus(o.day, 2), delivery_location: `${o.who.city}, ${o.who.state}` };
      const waiting = o.day >= plus(TODAY, -1) && r.chance(0.6), ok = !waiting && push('Marketplace', 'Marketplace order', info);
      market.push({ order_id: `${o.channel.slice(0, 2).toUpperCase()}-${o.id}`, order_no: o.id, payment_mode: o.cod ? 'COD' : 'Prepaid', customer_name: o.who.name, order_date: o.day, mail_status: ok ? 'Y' : 'N', first_seen: stamp(o.day, 11, 5), mailed_at: ok ? mails[mails.length - 1].mail_at : null, ...info });
      if (!ok) continue;
    } else {
      if (o.day === TODAY && r.chance(0.35)) continue;
      if (!push('Ecommerce', 'New order', {}, r.chance(0.02) ? 'drafted' : 'sent')) continue;
      h += r.int(1, 4); if (h > 18) { day = plus(day, 1); h = r.int(10, 13); }
      if (o.status === 'Pending' && r.chance(0.75)) continue;
      if (!push('CRM', 'CRM verification', { crm_status: o.status === 'Cancelled' ? 'CANCELLED' : r.chance(0.025) ? 'REPLACEMENT' : 'CONFIRMED', reason: o.status === 'Cancelled' ? o.reason : null })) continue;
    }
    if (o.status === 'Cancelled' || o.status === 'Pending') continue;
    if (o.status === 'Confirmed' && r.chance(0.6)) continue;
    if (o.dispatched && o.dispatched >= day) { if (o.dispatched > day) h = r.int(11, 17); else h = Math.min(18, h + 1); day = o.dispatched; } else h = Math.min(18, h + 2);
    const fail = r.chance(0.035);
    if (!push('Inventory', 'QC & dispatch', { quality_status: fail ? 'FAILED' : 'PASSED', reason: fail ? r.pick(['Stone missing', 'Colour not even', 'Lock loose']) : null, dispatch_status: o.dispatched ? 'DISPATCHED' : 'PENDING', dispatch_date: o.dispatched || null })) continue;
    if (o.delivered && !mk) { day = o.delivered; h = r.int(12, 18); push('CRM', 'Delivery update', { delivery_status: 'DELIVERED', delivered_date: o.delivered }); }
    if (o.rto) { day = o.rto; h = r.int(12, 18); push('Inventory', 'Delivery update', { delivery_status: 'NOT DELIVERED', rto_status: 'RTO RECEIVED', reason: o.reason }); }
  }
  const meta = { source: 'MailDesk', mails: mails.length, matched: mails.length, loaded_at: last, checked_at: last, last_mail_at: mails.map((m) => String(m.mail_at)).sort().pop(), method: 'live', error: null, marketplace_orders: market.length, version: '1' };
  return { meta, mails, marketplace_orders: market };
}

// ---- abandoned carts ----
export function cartsAnswer() {
  const r = rng(8118), carts: Record<string, unknown>[] = [], items: Record<string, unknown>[] = [], seen = new Map<string, ReturnType<typeof person>>();
  let n = 1;
  for (const day of daysOf('2026-09-01', TODAY)) {
    const busy = day >= '2026-10-28' && day <= '2026-11-08' ? 1.7 : day >= SALE.start && day <= SALE.end ? 2.6 : 1;
    for (let k = r.poisson((9 + between('2026-09-01', day) / 24) * busy * (at(day).getDay() === 0 ? 1.25 : 1)); k > 0; k--) {
      const cart_id = `C${String(n++).padStart(5, '0')}`, type = r.weighted(['checkout', 'session', 'cart'], (t) => ({ checkout: 6, session: 3, cart: 2 })[t] ?? 1), repeat = seen.size > 40 && r.chance(0.13);
      const who = repeat ? r.pick([...seen.values()].slice(-120)) : person(r); if (!repeat) seen.set(cart_id, who);
      const src = r.weighted(['Instagram', 'Facebook', 'Google', 'Direct', 'WhatsApp', 'Email'], (t) => ({ Instagram: 34, Facebook: 26, Google: 18, Direct: 12, WhatsApp: 7, Email: 3 })[t] ?? 1);
      const stage = type === 'session' ? 'browse' : type === 'cart' ? 'cart' : r.weighted(['contact', 'address', 'payment', 'checkout_summary'], (t) => ({ contact: 30, address: 24, payment: 28, checkout_summary: 18 })[t] ?? 1);
      const list: { p: Product; q: number }[] = [];
      for (let c = r.weighted([1, 2, 3, 4], (x) => [0, 60, 26, 10, 4][x]); c > 0; c--) { const p = r.weighted(products, (x) => (x.listed > day || !x.onSite ? 0 : x.pull + 0.12)); if (!list.some((x) => x.p.sku === p.sku)) list.push({ p, q: r.chance(0.05) ? 2 : 1 }); }
      const mrp = list.reduce((t, x) => t + x.p.price * x.q, 0), offer = Math.round(mrp * 0.95), back = r.chance(0.12), paid = src === 'Instagram' || src === 'Facebook' || src === 'Google';
      const hour = r.weighted(Array.from({ length: 24 }, (_, h) => h), (h) => (h < 7 ? 0.6 : h < 11 ? 3 : h < 19 ? 5 : 8));
      carts.push({
        cart_id, checkout_id: `CH-${10000 + n}`, created_at: `${day}T${String(day === TODAY ? Math.min(17, hour) : hour).padStart(2, '0')}:${String(r.int(0, 59)).padStart(2, '0')}:${String(r.int(1, 59)).padStart(2, '0')}`, cart_type: type, drop_stage: stage, status: back ? 'Converted' : 'Abandoned', recovered: back, customer_name: type === 'session' && r.chance(0.6) ? null : who.name,
        email: type === 'session' ? null : who.email, phone: type === 'session' && r.chance(0.6) ? null : who.phone, channel: src, utm_source: src.toLowerCase(), utm_medium: paid ? 'paid' : 'organic', utm_campaign: paid ? r.pick(['Festive Edit', 'Bridal Season', 'Everyday Gold Look', 'New Arrivals', 'Retargeting 14 days']) : null, sms_consent: r.chance(0.7), email_consent: r.chance(0.6), whatsapp_consent: r.chance(0.75),
        products_count: list.length, total_qty: list.reduce((t, x) => t + x.q, 0), mrp_total: mrp, offer_total: offer, cart_value: mrp, has_products: true, repeat_cart: repeat, is_test: false,
      });
      list.forEach((x, i) => items.push({ cart_id, line_no: i + 1, product_name: x.p.name, name_in_cart: x.p.name, sku: x.p.sku, collection: x.p.collection, category: x.p.category, brand: x.p.brand, vendor: x.p.vendor, variant: x.p.size, quantity: x.q, unit_mrp: x.p.price, unit_offer: Math.round(x.p.price * 0.95), line_mrp: x.p.price * x.q, line_offer: Math.round(x.p.price * 0.95) * x.q, is_free: false, image_url: x.p.image, is_test: false }));
    }
  }
  return { loaded: { files: 'Abandoned_Carts.xlsx', loaded_at: `${TODAY} 09:20` }, carts, items };
}

export const saleAnswer = () => {
  const list = products.filter((p) => saleOff.has(p.sku));
  return { loaded: true, name: 'Black Friday Sale', start: SALE.start, end: SALE.end, files: 'Black_Friday_Sale.xlsx', skus: list.length, loaded_at: '2026-11-26 18:00', products: list.map((p) => { const d = saleOff.get(p.sku)!, s = Math.round(p.price * (1 - d)); return { sku: p.sku, brand: p.brand, category: p.category, collection: p.collection, vendor: p.vendor, base_cost: p.cost, mrp: p.price, sale_mrp: s, discount: p.price - s, discount_pct: d }; }) };
};

export function monthlyAnswer(storeLines: { sku: string; day: string; q: number }[]) {
  const make = (l: { sku: string; day: string; q: number }[]) => { const out: Record<string, Record<string, number>> = {}; for (const x of l) { const m = (out[x.sku] ??= {}), k = x.day.slice(0, 7); m[k] = (m[k] ?? 0) + x.q; } return out; };
  return { online: make(orders.filter((o) => sold(o)).flatMap((o) => o.lines.map((l) => ({ sku: l.p.sku, day: o.day, q: l.qty })))), store: make(storeLines) };
}

export function workbook() {
  const n = new Map<string, number>();
  for (const o of orders) if (sold(o)) for (const l of o.lines) n.set(l.p.sku, (n.get(l.p.sku) ?? 0) + l.qty);
  return [...n].sort((a, b) => b[1] - a[1]).map(([sku, units], i) => { const p = products.find((x) => x.sku === sku)!; return { sku, name: p.name, vendor: p.vendor, rank: i + 1, category: p.category, units }; });
}
