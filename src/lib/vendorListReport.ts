/**
 * Reports (sidebar, Dec 2026): full product lists - photo, name and SKU only, no sold, stock or
 * price. Every product, sold or not, in stock or not:
 *
 *   Navrang Kada        all Kada products of Navrang Bangles, 1 PDF
 *
 * SKU: characters 4-5 category, 8-9 vendor. One page per product.
 * Products come from everywhere the dashboard knows a SKU: website pictures, SKU workbook, online
 * orders, stock database, store bills and abandoned carts. Sorted by SKU.
 */
import { isOnlineOnly } from './access';
import { loadAbandoned } from './abandoned';
import { getProductLines, getSkuImage, skusWithImage } from './analytics';
import { pdf, type Line } from './categoryReport';
import { products, save, webImage, type Product } from './skuWorkbook';
import { loadStock } from './stock';
import { getAllStoreBills, getAllStoreLines, loadStoreData } from './storeData';

const up = (s: string | null | undefined) => (s ?? '').trim().toUpperCase();

/** Every SKU that `want` accepts, with the best name known for it ('' when there is none). */
async function findProducts(want: (sku: string) => boolean, onStep?: (s: string) => void): Promise<Map<string, string>> {
  onStep?.('Finding the products…');
  const [stock, wb, carts] = await Promise.all([
    loadStock(),
    products().then((w) => w.products).catch(() => [] as Product[]),
    loadAbandoned().catch(() => null),
    getAllStoreBills().length || isOnlineOnly() ? undefined : loadStoreData().catch(() => undefined),
  ]);
  const names = new Map<string, string>();   // the first real name found is kept
  const add = (sku: string | null | undefined, name?: string | null) => {
    const s = up(sku);
    if (!/^O[A-Z]{4}FG\d{7}$/.test(s) || !want(s)) return;
    // store names carry the SKU: "[SKU] Veedika CHAIN-SKU"
    const n = (name ?? '').replace(new RegExp(`\\[?${s}\\]?`, 'gi'), '').replace(/^[\s-]+|[\s-]+$/g, '').replace(/\s+/g, ' ');
    if (!names.get(s)) names.set(s, n === 'Unknown' ? '' : n);
  };
  for (const sku of skusWithImage()) add(sku, getSkuImage(sku)?.title);
  for (const p of wb) add(p.sku, p.name);
  for (const l of getProductLines()) add(l.sku, l.name);
  for (const i of carts?.items ?? []) add(i.sku, i.name);
  for (const [sku, k] of stock.views.all.bySku) add(sku, k.name);
  for (const l of getAllStoreLines()) add(l.sku, l.name);
  return names;
}

const pagesOf = (names: Map<string, string>, skus: string[], fallback: string) => skus.sort().map((sku) => ({
  l: { sku, name: names.get(sku) || fallback, image: webImage(sku) } as Line,
  red: false, banner: '', line2: `SKU: ${sku}`, boxes: [] as [string, string][],
}));

export async function downloadNavrangKada(onStep?: (s: string) => void): Promise<void> {
  const names = await findProducts((s) => s.slice(3, 5) === 'KD' && s.slice(7, 9) === '13' || (s.slice(3, 5) === 'KD' && s.slice(7, 9) === '22'), onStep);
  save(await pdf('Navrang Bangles - Kada', pagesOf(names, [...names.keys()], 'Kada'), 'All Kada products of Navrang Bangles.', onStep),
    'Navrang_Bangles_Kada_All_Products.pdf');
}
