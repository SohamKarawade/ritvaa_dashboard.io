/**
 * Product pick reports (sidebar), each as a PDF (one A4 page per product, big photo) and an Excel
 * (photo, SKU, name, category, collection, vendor, price, online pieces sold per month May - now,
 * total sold, available stock Ritvaa HO / Central / total = Ritvaa HO + Central):
 *
 *   1. Top 50       ranks 1 - 50 of the "Rank" column in the SKU workbook's "Shopify SKUs" sheet
 *   2. Consistent   our online sales: the 25 products sold in the most months since May
 *                   (ties: more pieces first); none of the Top 50 above
 *   3. Out of stock our online sales: the 25 best sellers since May with no stock in Ritvaa HO + Central
 *                   (the website sells from that stock, so these have stopped selling online)
 *
 * Online pieces = online orders, cancelled / RTO left out (server: report_top.monthly_sold).
 * Price = Ritvaa HO MRP, else the Store Sales Price. Vendor = SKU characters 8-9 (the SWITCH list).
 * Colour: Pantone 7622 C.
 */
import { getSkuImage } from './analytics';
import { loadStock, priceAt, type StockItem } from './stock';
import { A4, PdfDoc, toJpeg, wrap } from './pdfLite';
import { logoJpeg, products, save, webImage } from './skuWorkbook';

const START = '2026-05';
const VENDORS: Record<string, string> = {
  '11': 'Aarohi Jewel Craft',
  '12': 'Golden Thread Creations',
  '13': 'Navrang Bangles',
  '14': 'Shubham Kala Art',
  '15': 'Lotus Leaf Imitation',
  '16': 'Kesar Mangal House',
  '17': 'Pearl and Petal Studio',
  '18': 'Moti Design Works',
  '19': 'Sterling Leaf Silver',
  '20': 'Bluebell Silver Co',
  '21': 'In-house Atelier',
  '22': 'Zari Gold Exports',
};
export const vendorOf = (sku: string) => VENDORS[sku.trim().toUpperCase().slice(7, 9)] ?? 'Other';

type RGB = [number, number, number];
const BRAND: RGB = [147, 39, 44];          // Pantone 7622 C  #93272C
const BRAND_HEX = '#93272c';
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const longDate = (d: Date | string) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const known = (v: string | undefined | null) => (v && v !== 'Unmapped' && v !== 'Unknown' && v !== 'Other' ? v : '');

function monthsSince(start: string): string[] {
  const now = new Date();
  const end = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const out: string[] = [];
  let [y, m] = start.split('-').map(Number);
  for (;;) {
    const ym = `${y}-${String(m).padStart(2, '0')}`;
    if (ym > end) break;
    out.push(ym);
    if (++m > 12) { m = 1; y++; }
  }
  return out;
}

interface PickRow {
  rank: number; sku: string; name: string; category: string; collection: string; vendor: string; price: number;
  months: Record<string, number>; sold: number; monthsSold: number;
  stockHo: number; stockCentral: number; stock: number; lastSold: string | null;
}

interface Base {
  months: string[];
  monthly: Record<string, Record<string, number>>;     // online pieces: sku -> ym -> qty
  stock: Map<string, StockItem>;
  top50: { sku: string; name: string; rank: number }[];
}

async function base(onStep?: (s: string) => void): Promise<Base> {
  onStep?.('Reading sales and stock…');
  const [wb, stock, monthly] = await Promise.all([
    products(),
    loadStock(),
    fetch('/api/reports/monthly-sold', { credentials: 'same-origin', cache: 'no-store' }).then(async (r) => {
      if (!r.ok) throw new Error((await r.json().catch(() => null))?.detail || `Server error ${r.status}`);
      return r.json();
    }),
  ]);
  const top50 = wb.products
    .filter((p) => p.rank != null && p.rank > 0)
    .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0))
    .slice(0, 50)
    .map((p) => ({ sku: p.sku, name: p.name, rank: p.rank as number }));
  return { months: monthsSince(START), monthly: monthly.online ?? {}, stock: stock.views.all.bySku, top50 };
}

function row(b: Base, sku: string, rank: number, sheetName = ''): PickRow {
  const k = b.stock.get(sku);
  const per = b.monthly[sku] ?? {};
  const months: Record<string, number> = {};
  let sold = 0, monthsSold = 0;
  for (const ym of b.months) { const q = per[ym] ?? 0; months[ym] = q; sold += q; if (q > 0) monthsSold++; }
  const stockHo = Math.max(0, k?.loc.ho.available ?? 0), stockCentral = Math.max(0, k?.loc.central.available ?? 0);
  return {
    rank, sku,
    name: sheetName || (k && k.name !== sku ? k.name : '') || getSkuImage(sku)?.title || sku,
    category: known(k?.category), collection: known(k?.collection), vendor: vendorOf(sku),
    price: k ? priceAt(k, 'ho') : 0, months, sold, monthsSold, stockHo, stockCentral, stock: stockHo + stockCentral,
    lastSold: k?.online.last ?? null,
  };
}

const skip = (sku: string) => !sku || sku.startsWith('TEST') || sku === 'OSLSCFG1900001';

function pickTop50(b: Base): PickRow[] {
  return b.top50.map((p) => row(b, p.sku, p.rank, p.name));
}

function pickConsistent(b: Base, n = 25): PickRow[] {
  const not = new Set(b.top50.map((p) => p.sku));
  return Object.keys(b.monthly)
    .filter((sku) => !skip(sku) && !not.has(sku))
    .map((sku) => row(b, sku, 0))
    .filter((r) => r.sold > 0)
    .sort((a, c) => c.monthsSold - a.monthsSold || c.sold - a.sold || a.sku.localeCompare(c.sku))
    .slice(0, n)
    .map((r, i) => ({ ...r, rank: i + 1 }));
}

function pickOutOfStock(b: Base, n = 25): PickRow[] {
  return Object.keys(b.monthly)
    .filter((sku) => !skip(sku))
    .map((sku) => row(b, sku, 0))
    .filter((r) => r.sold > 0 && r.stock <= 0)
    .sort((a, c) => c.sold - a.sold || c.monthsSold - a.monthsSold || a.sku.localeCompare(c.sku))
    .slice(0, n)
    .map((r, i) => ({ ...r, rank: i + 1 }));
}

interface Report { key: string; title: string; subtitle: (b: Base) => string; layout: string; pick: (b: Base) => PickRow[]; note: string }
const monthSpan = (b: Base) => `${MONTH_NAMES[Number(b.months[0].slice(5)) - 1]} - ${MONTH_NAMES[Number(b.months[b.months.length - 1].slice(5)) - 1]} ${b.months[b.months.length - 1].slice(0, 4)}`;

const REPORTS: Record<'top50' | 'consistent' | 'oos', Report> = {
  top50: {
    key: 'Top_50', title: 'Top 50 Shopify SKUs', layout: 'picks',
    subtitle: () => 'Ranks 1 - 50 of the Rank column in the "Shopify SKUs" sheet',
    pick: pickTop50,
    note: 'Qty sold: online pieces since May (cancelled, RTO left out) · Available: Ritvaa HO + Central stock',
  },
  consistent: {
    key: 'Consistent_Top_25', title: 'Top 25 consistent online sellers', layout: 'picks_consistent',
    subtitle: (b) => `Our online sales, ${monthSpan(b)}: sold in the most months (then most pieces) · none of the Top 50 SKUs`,
    pick: pickConsistent,
    note: 'Qty sold: online pieces since May (cancelled, RTO left out) · Available: Ritvaa HO + Central stock',
  },
  oos: {
    key: 'Out_of_Stock_Top_25', title: 'Top 25 sellers out of stock', layout: 'picks_oos',
    subtitle: (b) => `Our online sales, ${monthSpan(b)}: best sellers with no stock in Ritvaa HO + Central (stopped selling online)`,
    pick: pickOutOfStock,
    note: 'Qty sold: online pieces since May (cancelled, RTO left out) · Available: Ritvaa HO + Central stock',
  },
};

export type PickReport = keyof typeof REPORTS;

async function rows(which: PickReport, onStep?: (s: string) => void) {
  const b = await base(onStep);
  const rep = REPORTS[which];
  const list = rep.pick(b);
  if (!list.length) throw new Error(which === 'top50' ? 'No ranked SKUs in the "Shopify SKUs" sheet (Rank column).' : 'No products found.');
  return { b, rep, list };
}

/** Excel: photo, SKU, name, category, collection, vendor, price, pieces per month, total sold, stock. */
export async function downloadPicksExcel(which: PickReport, onStep?: (s: string) => void): Promise<void> {
  const { b, rep, list } = await rows(which, onStep);
  onStep?.('Making Excel…');
  const payload = {
    layout: rep.layout,
    note: 'Sold = online pieces (cancelled / RTO left out). Price = Ritvaa HO MRP, else Store Sales Price. Vendor from the SKU code.',
    sheets: [{
      name: rep.title.slice(0, 31), title: rep.title, subtitle: rep.subtitle(b), layout: rep.layout, months: b.months,
      rows: list.map((r) => ({
        rank: r.rank, sku: r.sku, name: r.name, category: r.category, collection: r.collection, vendor: r.vendor,
        price: r.price || null, sold: r.sold, monthsSold: r.monthsSold, stockHo: r.stockHo, stockCentral: r.stockCentral, stock: r.stock,
        lastSold: r.lastSold ? longDate(r.lastSold) : '', image: webImage(r.sku),
        ...Object.fromEntries(b.months.map((ym) => [`m:${ym}`, r.months[ym] || null])),
      })),
    }],
  };
  const res = await fetch('/api/reports/temp', {
    method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.detail || `Server error ${res.status}`);
  save(await res.blob(), `${rep.key}_${ymd(new Date())}.xlsx`);
}

/** PDF: one A4 page per product - big photo, then name, SKU, rank, vendor, qty sold, price, available stock. */
export async function downloadPicksPdf(which: PickReport, onStep?: (s: string) => void): Promise<void> {
  const { rep, list } = await rows(which, onStep);
  const doc = new PdfDoc();
  const pics = new Map<string, ReturnType<typeof doc.addJpeg>>();
  const BATCH = 20;
  for (let i = 0; i < list.length; i += BATCH) {
    onStep?.(`Getting photos ${Math.min(i + BATCH, list.length)} / ${list.length}…`);
    const want: Record<string, string | null> = {};
    for (const p of list.slice(i, i + BATCH)) want[p.sku] = webImage(p.sku);
    const res = await fetch('/api/reports/photos', {
      method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ skus: want, px: 900 }),
    }).catch(() => null);
    const got: Record<string, string> = res?.ok ? (await res.json())?.photos ?? {} : {};
    for (const [sku, src] of Object.entries(got)) {
      const j = await toJpeg(src, 900);
      if (j) pics.set(sku, doc.addJpeg(j.bytes, j.w, j.h));
    }
  }

  onStep?.('Making PDF…');
  const INK: RGB = [33, 24, 25], MUTED: RGB = [112, 100, 101], LINE: RGB = [234, 224, 224];
  const SOFT: RGB = [250, 246, 246], WHITE: RGB = [255, 255, 255], RED: RGB = [200, 30, 30], TINT: RGB = [240, 214, 215];
  const lj = await logoJpeg(BRAND_HEX);
  const logo = lj ? doc.addJpeg(lj.bytes, lj.w, lj.h) : null;
  const M = 28, W = A4.w - M * 2, today = longDate(new Date());
  const HEAD = 52, IMG_TOP = M + HEAD + 10, FOOT_TOP = A4.h - M - 118;

  list.forEach((p, n) => {
    const pg = doc.addPage();
    pg.rect(M, M, W, HEAD, BRAND);
    if (logo) { const h = HEAD - 12, w = (logo.w / logo.h) * h; pg.image(logo, M + 10, M + 6, w, h); }
    else pg.text('RITVAA', M + 14, M + 32, 16, WHITE, true, 'left', 3);
    pg.text(rep.title, A4.w - M - 14, M + 24, 13, WHITE, true, 'right');
    pg.text(today, A4.w - M - 14, M + 40, 8.5, TINT, false, 'right');

    const boxH = FOOT_TOP - IMG_TOP - 10;
    pg.rect(M, IMG_TOP, W, boxH, SOFT);
    const im = pics.get(p.sku);
    if (im) {
      const s = Math.min((W - 8) / im.w, (boxH - 8) / im.h), w = im.w * s, h = im.h * s;
      pg.image(im, M + (W - w) / 2, IMG_TOP + (boxH - h) / 2, w, h);
    } else pg.text('No photo', A4.w / 2, IMG_TOP + boxH / 2, 14, MUTED, false, 'center');

    let y = FOOT_TOP + 14;
    for (const line of wrap(p.name, 15, W, 1, true)) { pg.text(line, M, y, 15, BRAND, true); y += 17; }
    const extra = which === 'consistent' ? `   ·   Sold in ${p.monthsSold} of ${Object.keys(p.months).length} months`
      : which === 'oos' && p.lastSold ? `   ·   Last sold online ${longDate(p.lastSold)}` : '';
    pg.text(`SKU: ${p.sku}   ·   Rank #${p.rank}${extra}`, M, y + 2, 9.5, MUTED, true, 'left', 0.4);
    const bx = FOOT_TOP + 46, bh = 50, gap = 8, bw = (W - gap * 3) / 4;
    const boxes: [string, string, RGB][] = [
      ['VENDOR', p.vendor, INK],
      ['QTY SOLD', p.sold.toLocaleString('en-IN'), BRAND],
      ['PRICE', p.price ? `Rs ${Math.round(p.price).toLocaleString('en-IN')}` : '-', INK],
      ['AVAILABLE STOCK', p.stock.toLocaleString('en-IN'), p.stock ? INK : RED],
    ];
    boxes.forEach(([label, value, c], i) => {
      const x = M + i * (bw + gap);
      pg.rect(x, bx, bw, bh, WHITE, LINE, 0.8);
      pg.rect(x, bx, 3, bh, BRAND);
      pg.text(label, x + 12, bx + 16, 7, MUTED, true, 'left', 0.6);
      if (i === 0) {
        const lines = wrap(value, 9, bw - 18, 2, true);
        lines.forEach((l, j) => pg.text(l, x + 12, bx + (lines.length > 1 ? 30 : 36) + j * 11, 9, c, true));
      } else pg.text(value, x + 12, bx + 37, 15, c, true);
    });
    pg.line(M, A4.h - M - 12, A4.w - M, A4.h - M - 12, LINE);
    pg.text(rep.note, M, A4.h - M, 6.8, MUTED);
    pg.text(`${n + 1} / ${list.length}`, A4.w - M, A4.h - M, 7, MUTED, false, 'right');
  });

  save(doc.save(rep.title), `${rep.key}_${ymd(new Date())}.pdf`);
}
