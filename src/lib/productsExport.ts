/**
 * Products page exports (Top sellers / Top consistent), for the products on screen:
 *   Excel  photo and every detail: sales, carts, stock pace and stock (Ritvaa HO, Central, Store,
 *          and the available stock of the places picked on the page)
 *   PDF    one A4 page per product: Ritvaa logo, border, photo on ~90 % of the page,
 *          SKU, product name, vendor, price and available stock at the bottom.
 * Colour: Pantone 7622 C.
 */
import { A4, PdfDoc, toJpeg, wrap } from './pdfLite';
import { exportDataSheets } from './excelExport';
import { logoJpeg, save } from './skuWorkbook';
import { STATUS_LABEL, type StockStatus } from './stock';

export interface ProductOut {
  rank: number; sku: string; name: string; category: string; collection: string; brand: string; vendor: string;
  price: number; sold: number; online: number; store: number; value: number; orders: number;
  monthsSold: string; lastSold: string; carts: number; sold30: number; sold90: number; daysLeft: number | null; status: string; up60: number;
  stockHo: number; stockCentral: number; stockStore: number; stock: number;
  image: string | null;
}

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const longDate = (d: Date) => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const fileName = (title: string) => title.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '');

export async function exportProductsExcel(title: string, subtitle: string, rows: ProductOut[], stockLabel = 'Ritvaa HO + Central'): Promise<void> {
  exportDataSheets(`${fileName(title)}`, [{
    name: title.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31), title, empty: 'No products.',
    lines: [subtitle, `Pieces, value and orders: online orders (cancelled, RTO, returns left out) and / or store bills, for the dates and filters picked. Available stock = ${stockLabel}.`],
    rows: rows.map((r) => ({
      Rank: r.rank, SKU: r.sku, Product: r.name, Category: r.category, Collection: r.collection, Brand: r.brand, Vendor: r.vendor, 'Price (₹)': r.price || '', 'Pieces sold': r.sold, Online: r.online, Store: r.store, 'Value (₹)': Math.round(r.value), Orders: r.orders,
      'Months sold': r.monthsSold, 'Last sold': r.lastSold, 'Abandoned carts': r.carts, 'Sold 30 days': r.sold30, 'Sold 90 days': r.sold90, 'Stock lasts (days)': r.daysLeft ?? '', Status: STATUS_LABEL[r.status as StockStatus] ?? r.status, 'Order for 60 days': r.up60 || '',
      'Stock HO': r.stockHo, 'Stock Central': r.stockCentral, 'Stock Store': r.stockStore, 'Available stock': r.stock,
    })),
  }]);
}

type RGB = [number, number, number];

export async function exportProductsPdf(title: string, rows: ProductOut[], onStep?: (s: string) => void, stockLabel = 'Ritvaa HO + Central'): Promise<void> {
  const doc = new PdfDoc();
  const pics = new Map<string, ReturnType<typeof doc.addJpeg>>();
  for (let i = 0; i < rows.length; i += 20) {
    onStep?.(`Photos ${Math.min(i + 20, rows.length)} / ${rows.length}…`);
    const want: Record<string, string | null> = {};
    for (const r of rows.slice(i, i + 20)) want[r.sku] = r.image && /^https?:/.test(r.image) ? r.image : null;
    const res = await fetch('/api/reports/photos', {
      method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ skus: want, px: 1000 }),
    }).catch(() => null);
    const got: Record<string, string> = res?.ok ? (await res.json())?.photos ?? {} : {};
    for (const [sku, src] of Object.entries(got)) { const j = await toJpeg(src, 1000); if (j) pics.set(sku, doc.addJpeg(j.bytes, j.w, j.h)); }
  }
  onStep?.('Making PDF…');
  const BRAND: RGB = [147, 39, 44];   // Pantone 7622 C
  const INK: RGB = [33, 24, 25], MUTED: RGB = [112, 100, 101], LINE: RGB = [234, 224, 224];
  const WHITE: RGB = [255, 255, 255], TINT: RGB = [240, 214, 215], RED: RGB = [200, 30, 30];
  const lj = await logoJpeg('#93272c');
  const logo = lj ? doc.addJpeg(lj.bytes, lj.w, lj.h) : null;
  const B = 14, M = 24, W = A4.w - M * 2, today = longDate(new Date());
  const HEAD = 44, IMG_TOP = M + HEAD + 8, FOOT_H = 96, FOOT_TOP = A4.h - M - FOOT_H - 10;

  rows.forEach((r, n) => {
    const pg = doc.addPage();
    // borders: brand frame + thin inner line
    pg.rect(B, B, A4.w - B * 2, A4.h - B * 2, undefined, BRAND, 2);
    pg.rect(B + 4, B + 4, A4.w - (B + 4) * 2, A4.h - (B + 4) * 2, undefined, TINT, 0.6);
    // header: logo + title
    pg.rect(M, M, W, HEAD, BRAND);
    if (logo) { const h = HEAD - 10, w = (logo.w / logo.h) * h; pg.image(logo, M + 10, M + 5, w, h); }
    else pg.text('RITVAA', M + 12, M + 28, 15, WHITE, true, 'left', 3);
    pg.text(title, A4.w - M - 12, M + 20, 11.5, WHITE, true, 'right');
    pg.text(`#${r.rank} · ${today}`, A4.w - M - 12, M + 34, 8, TINT, false, 'right');
    // photo (about 90 % of the page between header and details)
    const boxH = FOOT_TOP - IMG_TOP - 8;
    pg.rect(M, IMG_TOP, W, boxH, WHITE, LINE, 0.8);
    const im = pics.get(r.sku);
    if (im) { const s = Math.min((W - 10) / im.w, (boxH - 10) / im.h), w = im.w * s, h = im.h * s; pg.image(im, M + (W - w) / 2, IMG_TOP + (boxH - h) / 2, w, h); }
    else pg.text('No photo', A4.w / 2, IMG_TOP + boxH / 2, 14, MUTED, false, 'center');
    // details
    let y = FOOT_TOP + 12;
    for (const t of wrap(r.name, 14.5, W, 1, true)) { pg.text(t, M, y, 14.5, BRAND, true); y += 16; }
    const gap = 7, bw = (W - gap * 3) / 4, bx = FOOT_TOP + 30, bh = 48;
    const boxes: [string, string, RGB][] = [
      ['SKU CODE', r.sku, INK],
      ['VENDOR', r.vendor || '-', INK],
      ['PRICE', r.price ? `Rs ${Math.round(r.price).toLocaleString('en-IN')}` : '-', INK],
      ['AVAILABLE STOCK', r.stock.toLocaleString('en-IN'), r.stock ? INK : RED],
    ];
    boxes.forEach(([label, value, c], i) => {
      const x = M + i * (bw + gap);
      pg.rect(x, bx, bw, bh, WHITE, LINE, 0.8);
      pg.rect(x, bx, 3, bh, BRAND);
      pg.text(label, x + 10, bx + 15, 6.8, MUTED, true, 'left', 0.5);
      if (i < 2) {
        const ls = wrap(value, 9, bw - 16, 2, true);
        ls.forEach((t, j) => pg.text(t, x + 10, bx + (ls.length > 1 ? 29 : 34) + j * 10.5, 9, c, true));
      } else pg.text(value, x + 10, bx + 35, 14, c, true);
    });
    pg.text(`Available stock: ${stockLabel} · Price: Ritvaa HO MRP, else Store Sales Price`, M, A4.h - M - 2, 6.6, MUTED);
    pg.text(`${n + 1} / ${rows.length}`, A4.w - M, A4.h - M - 2, 7, MUTED, false, 'right');
  });
  save(doc.save(title), `${fileName(title)}_${ymd(new Date())}.pdf`);
}
