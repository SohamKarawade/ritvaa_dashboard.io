/**
 * SKU Search -> PDF: one A4 page per product, same look as the report PDFs (logo, borders,
 * Pantone 7622 C): big photo, name, SKU, category, collection, vendor, price, pieces sold online
 * since May (cancelled / RTO left out) and available stock (Ritvaa HO + Central).
 */
import { gather, pdf, type Page } from './categoryReport';
import { save } from './skuWorkbook';

type Data = Awaited<ReturnType<typeof gather>>;
let cache: { at: number; data: Promise<Data> } | null = null;
/** Sales, carts and stock are read once and kept 10 minutes, so the next PDF is quick. */
function data(onStep?: (s: string) => void): Promise<Data> {
  if (!cache || Date.now() - cache.at > 10 * 60_000) {
    const p = gather(onStep);
    cache = { at: Date.now(), data: p };
    p.catch(() => { cache = null; });
  }
  return cache.data;
}

const n = (v: number) => v.toLocaleString('en-IN');
const rs = (v: number) => (v ? `Rs ${Math.round(v).toLocaleString('en-IN')}` : '-');
const known = (v: string | undefined | null) => (v && v !== 'Unmapped' && v !== 'Unknown' && v !== 'Other' && v !== 'Not specified' ? v : '');

export async function downloadSkuPdf(skus: string[], onStep?: (s: string) => void): Promise<void> {
  const list = [...new Set(skus.map((s) => s.trim().toUpperCase()).filter(Boolean))];
  if (!list.length) return;
  onStep?.('Reading sales and stock…');
  const d = await data(onStep);
  const pages: Page[] = list.map((sku) => {
    const cat = d.catOf(sku) || known(d.every.get(sku)?.category) || '';
    const l = d.line(sku, cat);
    return {
      l, red: false,
      banner: [cat.toUpperCase(), l.collection.toUpperCase()].filter(Boolean).join('  ·  ') || 'PRODUCT',
      line2: `SKU: ${l.sku}${cat ? `   ·   ${cat}` : ''}${l.collection ? ` · ${l.collection}` : ''}`,
      boxes: [['VENDOR', l.vendor], ['PRICE', rs(l.price)], ['QTY SOLD', n(l.sold)], ['AVAILABLE STOCK', n(l.stock)]],
    };
  });
  const title = list.length === 1 ? list[0] : `${list.length} products`;
  const blob = await pdf(title, pages, 'Qty sold = online pieces since May (cancelled / RTO left out). Available stock = Ritvaa HO + Central. Price = Ritvaa HO MRP, else Store Sales Price.', onStep);
  save(blob, list.length === 1 ? `${list[0]}.pdf` : `SKU_Search_${list.length}_products.pdf`);
}
