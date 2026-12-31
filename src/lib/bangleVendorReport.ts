/**
 * Reports -> Bangles (sidebar, Dec 2026): vendor wise, every bangle that sold. ZIP with one PDF
 * per vendor, the vendor with the most pieces sold first. A vendor without a sold bangle is not in it.
 *
 * Bangles = SKU characters 4-5 "BG" (Kada, "KD", is its own category and not in here).
 * SKU: 8-9 vendor, 10-11 size (22 = 2/2, 24 = 2/4 ...), 12-14 design. One page per design: all its
 * sizes together, with the pieces sold per size. Most sold first.
 *
 * Sold = everything in the dashboard: online (cancelled / RTO left out) + store (returns taken off).
 * A design whose sales all came back is not in it.
 * Stock = Ritvaa HO + Central, every size of the design. Price = Ritvaa HO MRP, else Store Sales Price.
 */
import { getSkuImage } from './analytics';
import { pdf, type Line, type Page } from './categoryReport';
import { vendorOf } from './picksReport';
import { save, webImage } from './skuWorkbook';
import { loadStock, priceAt } from './stock';
import { makeZip } from './zipLite';

type Months = Record<string, Record<string, number>>;
interface Design { key: string; sizes: Map<string, { on: number; st: number }>; on: number; st: number }

const n = (v: number) => v.toLocaleString('en-IN');
const isBangle = (sku: string) => /^O[A-Z]{2}BGFG\d{7}$/.test(sku);
const designOf = (sku: string) => sku.slice(0, 9) + sku.slice(11);
const sizeOf = (sku: string) => (sku[9] === '2' ? `2/${sku[10]}` : sku.slice(9, 11));
const monthName = (ym: string) => new Date(`${ym}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });

export async function downloadBangleVendors(onStep?: (s: string) => void): Promise<void> {
  onStep?.('Reading the sales and stock…');
  const [stock, sold] = await Promise.all([
    loadStock(),
    fetch('/api/reports/monthly-sold', { credentials: 'same-origin', cache: 'no-store' }).then(async (r) => {
      if (!r.ok) throw new Error((await r.json().catch(() => null))?.detail || `Server error ${r.status}`);
      return r.json() as Promise<{ online?: Months; store?: Months }>;
    }),
  ]);
  const every = stock.views.all.bySku;

  // sold per design and size
  const designs = new Map<string, Design>();
  const add = (list: Months, side: 'on' | 'st') => {
    let first = '';
    for (const [raw, per] of Object.entries(list)) {
      for (const ym of Object.keys(per)) if (!first || ym < first) first = ym;
      const sku = raw.trim().toUpperCase();
      if (!isBangle(sku)) continue;
      const q = Object.values(per).reduce((a, b) => a + (b || 0), 0);
      let d = designs.get(designOf(sku));
      if (!d) designs.set(designOf(sku), (d = { key: designOf(sku), sizes: new Map(), on: 0, st: 0 }));
      const s = d.sizes.get(sku) ?? { on: 0, st: 0 };
      s[side] += q; d[side] += q;
      d.sizes.set(sku, s);
    }
    return first;
  };
  const from = { on: add(sold.online ?? {}, 'on'), st: add(sold.store ?? {}, 'st') };   // first month of sales data

  // every size of a design that the dashboard knows, for its stock, name, price and photo
  const known = new Map<string, string[]>();
  for (const sku of every.keys()) if (isBangle(sku)) known.set(designOf(sku), [...(known.get(designOf(sku)) ?? []), sku]);

  const vendors = new Map<string, Design[]>();
  for (const d of designs.values()) if (d.on + d.st > 0) vendors.set(d.key.slice(7, 9), [...(vendors.get(d.key.slice(7, 9)) ?? []), d]);
  if (!vendors.size) throw new Error('No sold bangles found.');
  const total = (l: Design[]) => l.reduce((a, d) => a + d.on + d.st, 0);

  const page = (d: Design, i: number, vendor: string): Page => {
    const soldSkus = [...d.sizes].map(([sku, s]) => ({ sku, qty: s.on + s.st })).filter((s) => s.qty > 0).sort((a, b) => a.sku.localeCompare(b.sku));
    const all = [...new Set([...[...soldSkus].sort((a, b) => b.qty - a.qty).map((s) => s.sku), ...(known.get(d.key) ?? [])])];
    const items = all.map((s) => every.get(s)).filter((k) => !!k);
    // store names carry the SKU: taken out
    const names = all.map((s) => getSkuImage(s)?.title || '').concat(all.map((s) => (every.get(s)?.name ?? '')
      .replace(new RegExp(`\\[?${s}\\]?`, 'gi'), '').replace(/^[\s-]+|[\s-]+$/g, '').replace(/\s+/g, ' ')));
    const photo = all.find((s) => webImage(s)) ?? all.find((s) => getSkuImage(s)?.image) ?? all[0];
    const price = items.map((k) => priceAt(k!, 'ho')).find((p) => p > 0) ?? 0;
    const left = items.reduce((a, k) => a + Math.max(0, k!.loc.ho.available ?? 0) + Math.max(0, k!.loc.central.available ?? 0), 0);
    return {
      l: { sku: photo, name: names.find((x) => x && x !== 'Unknown') || 'Bangles', image: webImage(photo) } as Line, red: false,
      banner: `${vendor.toUpperCase()} · BANGLES #${i + 1}   ·   ONLINE ${n(d.on)} · STORE ${n(d.st)}`,
      line2: `SKU: ${soldSkus.map((s) => s.sku).join(' · ')}`,
      boxes: [['SIZES SOLD', soldSkus.map((s) => `${sizeOf(s.sku)}: ${n(s.qty)}`).join(', ')], ['PRICE', price ? `Rs ${n(Math.round(price))}` : '-'],
        ['QTY SOLD', n(d.on + d.st)], ['AVAILABLE STOCK', n(left)]],
    };
  };

  const note = [from.on && `online from ${monthName(from.on)} (cancelled / RTO left out)`, from.st && `store from ${monthName(from.st)} (returns taken off)`].filter(Boolean).join(' + ');
  const files: { name: string; data: Blob }[] = [];
  for (const [code, list] of [...vendors].sort((a, b) => total(b[1]) - total(a[1]) || a[0].localeCompare(b[0]))) {
    const vendor = vendorOf(list[0].key) === 'Other' ? `Vendor code ${code}` : vendorOf(list[0].key);
    list.sort((a, b) => b.on + b.st - (a.on + a.st) || a.key.localeCompare(b.key));
    const file = vendor.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '');
    files.push({
      name: `${String(files.length + 1).padStart(2, '0')}_${file}_${list.length}_design${list.length === 1 ? '' : 's'}_${total(list)}_sold.pdf`,
      data: await pdf(`${vendor} - Bangles sold`, list.map((d, i) => page(d, i, vendor)), `Sold ${note}.`, onStep),
    });
  }
  onStep?.('Making ZIP…');
  const t = new Date();
  save(await makeZip(files), `Bangles_Sold_Vendor_Wise_${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}.zip`);
}
