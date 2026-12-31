/**
 * Shopify SKUs reports (sidebar buttons), from the SKU workbook in the project\SKU Report
 * (newest .xlsx there; sheet "Shopify SKUs"):
 *
 *   Excel  the sheet as it is, with an Image column in front (server: sku_workbook.py)
 *   PDF    one A4 page per SKU: big photo, then name, SKU, vendor, qty sold, price and
 *          available stock - the dashboard's numbers (vendor: from the SKU, see below):
 *            Qty sold   online orders, cancelled / RTO / returned left out (all dates)
 *            Price      Ritvaa HO MRP, else the Store Sales Price
 *            Available  Ritvaa HO stock file only (store stock not included)
 *   ZIP    one PDF per vendor: that vendor's rows of the sheet, every column, photo in front.
 *          Vendor = SKU characters 8-9 (01 CENTRAL ... 99 INHOUSE, else Other; server: sku_workbook.VENDORS)
 * Photos: the picture saved in the database first, else the product's the website picture.
 */
import { getSkuImage } from './analytics';
import { loadStock, priceAt } from './stock';
import { A3_LANDSCAPE, A4, PdfDoc, textWidth, toJpeg, wrap } from './pdfLite';   // inside the main file: no extra file to download
import { makeZip } from './zipLite';

export interface Product { sku: string; name: string; vendor: string; rank: number | null; category?: string; units?: number | null }

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const longDate = (d: Date) => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const known = (v: string | undefined | null) => (v && v !== 'Unmapped' && v !== 'Unknown' && v !== 'Other' ? v : '');
export const webImage = (sku: string) => { const u = getSkuImage(sku)?.image; return u && /^https?:/.test(u) ? u : null; };

export async function products(): Promise<{ file: string; products: Product[] }> {
  const res = await fetch('/api/reports/sku-workbook', { credentials: 'same-origin', cache: 'no-store' });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.detail || `Server error ${res.status}`);
  return res.json();
}

export function save(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
}

/** Excel: the "Shopify SKUs" sheet with a photo in front of every row. */
export async function downloadShopifySkusExcel(): Promise<void> {
  const { products: list } = await products();
  const images: Record<string, string | null> = {};
  for (const p of list) images[p.sku] = webImage(p.sku);
  const res = await fetch('/api/reports/sku-workbook/xlsx', {
    method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ images }),
  });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.detail || `Server error ${res.status}`);
  const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '')?.[1] || `Shopify_SKUs_with_photos_${ymd(new Date())}.xlsx`;
  save(await res.blob(), name);
}

/** The white logo on the plum header colour, as JPEG (PDF pictures have no see-through parts). */
export function logoJpeg(bg: string, maxH = 160): Promise<{ bytes: Uint8Array; w: number; h: number } | null> {
  return new Promise((resolve) => {
    const im = new Image();
    im.onload = () => {
      const s = maxH / im.naturalHeight;
      const w = Math.round(im.naturalWidth * s), h = maxH;
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const g = c.getContext('2d');
      if (!g) return resolve(null);
      g.fillStyle = bg; g.fillRect(0, 0, w, h);
      g.drawImage(im, 0, 0, w, h);
      const bin = atob(c.toDataURL('image/jpeg', 0.92).split(',')[1]);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      resolve({ bytes, w, h });
    };
    im.onerror = () => resolve(null);
    im.src = `${import.meta.env.BASE_URL}logo.png`;
  });
}

/** PDF: one page per SKU of the "Shopify SKUs" sheet. */
export function downloadShopifySkusPdf(onStep?: (s: string) => void): Promise<void> {
  return catalogue(onStep);
}

/** PDF: the top 50 SKUs by the sheet's Rank column, one page each (same page as the catalogue). */
export function downloadTop50CataloguePdf(onStep?: (s: string) => void): Promise<void> {
  return catalogue(onStep, 50);
}

async function catalogue(onStep?: (s: string) => void, top?: number): Promise<void> {
  onStep?.('Reading the SKU list…');
  const [{ products: all }, stock] = await Promise.all([products(), loadStock()]);
  const list = top
    ? all.filter((p) => p.rank != null && p.rank > 0).sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0)).slice(0, top)
    : all;
  if (!list.length) throw new Error(top ? 'No ranked SKUs in the "Shopify SKUs" sheet (Rank column).' : 'No SKUs found in the "Shopify SKUs" sheet.');
  const title = top ? `Top ${top} Shopify SKUs` : 'Shopify SKUs - Product catalogue';
  const every = stock.views.all.bySku;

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
  type RGB = [number, number, number];
  const INK: RGB = [29, 23, 38], MUTED: RGB = [108, 101, 120], LINE: RGB = [232, 226, 238], PLUM: RGB = [74, 29, 92];
  const GOLD: RGB = [176, 131, 43], SOFT: RGB = [248, 245, 250], WHITE: RGB = [255, 255, 255], RED: RGB = [220, 38, 38];
  const lj = await logoJpeg('#4a1d5c');
  const logo = lj ? doc.addJpeg(lj.bytes, lj.w, lj.h) : null;
  const M = 28, W = A4.w - M * 2, today = longDate(new Date());
  const HEAD = 52, IMG_TOP = M + HEAD + 10, FOOT_TOP = A4.h - M - 118;

  list.forEach((p, n) => {
    const k = every.get(p.sku);
    const name = p.name || (k && k.name !== p.sku ? k.name : '') || getSkuImage(p.sku)?.title || p.sku;
    const vendor = p.vendor || known(k?.vendor) || '-';
    const sold = k?.online.all ?? 0;
    const price = k ? priceAt(k, 'ho') : 0;
    const avail = k?.loc.ho.available ?? 0;
    const pg = doc.addPage();

    // header: logo + title
    pg.rect(M, M, W, HEAD, PLUM);
    if (logo) { const h = HEAD - 12, w = (logo.w / logo.h) * h; pg.image(logo, M + 10, M + 6, w, h); }
    else pg.text('RITVAA', M + 14, M + 32, 16, WHITE, true, 'left', 3);
    pg.text(title, A4.w - M - 14, M + 24, 13, WHITE, true, 'right');
    pg.text(today, A4.w - M - 14, M + 40, 8.5, [225, 210, 232], false, 'right');

    // photo
    const boxH = FOOT_TOP - IMG_TOP - 10;
    pg.rect(M, IMG_TOP, W, boxH, SOFT);
    const im = pics.get(p.sku);
    if (im) {
      const s = Math.min((W - 8) / im.w, (boxH - 8) / im.h), w = im.w * s, h = im.h * s;
      pg.image(im, M + (W - w) / 2, IMG_TOP + (boxH - h) / 2, w, h);
    } else pg.text('No photo', A4.w / 2, IMG_TOP + boxH / 2, 14, MUTED, false, 'center');

    // footer: name, SKU, then the numbers
    let y = FOOT_TOP + 14;
    for (const line of wrap(name, 15, W, 1, true)) { pg.text(line, M, y, 15, PLUM, true); y += 17; }
    pg.text(`SKU: ${p.sku}${top && p.rank ? `   ·   Rank #${p.rank}` : ''}`, M, y + 2, 9.5, MUTED, true, 'left', 0.4);
    const bx = FOOT_TOP + 46, bh = 50, gap = 8, bw = (W - gap * 3) / 4;
    const boxes: [string, string, RGB][] = [
      ['VENDOR', vendor, INK],
      ['QTY SOLD', sold.toLocaleString('en-IN'), PLUM],
      ['PRICE', price ? `Rs ${Math.round(price).toLocaleString('en-IN')}` : '-', INK],
      ['AVAILABLE STOCK', avail.toLocaleString('en-IN'), avail ? INK : RED],
    ];
    boxes.forEach(([label, value, c], i) => {
      const x = M + i * (bw + gap);
      pg.rect(x, bx, bw, bh, WHITE, LINE, 0.8);
      pg.rect(x, bx, 3, bh, GOLD);
      pg.text(label, x + 12, bx + 16, 7, MUTED, true, 'left', 0.6);
      if (i === 0) {
        const lines = wrap(value, 9, bw - 18, 2, true);
        lines.forEach((l, j) => pg.text(l, x + 12, bx + (lines.length > 1 ? 30 : 36) + j * 11, 9, c, true));
      } else pg.text(value, x + 12, bx + 37, 15, c, true);
    });
    pg.line(M, A4.h - M - 12, A4.w - M, A4.h - M - 12, LINE);
    pg.text('Qty sold: online orders (cancelled, RTO, returned left out) · Available: Ritvaa HO stock (store not included)', M, A4.h - M, 6.8, MUTED);
    pg.text(`${n + 1} / ${list.length}`, A4.w - M, A4.h - M, 7, MUTED, false, 'right');
  });

  save(doc.save(title), top ? `Top_${top}_Shopify_SKUs_${ymd(new Date())}.pdf` : `Shopify_SKUs_Catalogue_${ymd(new Date())}.pdf`);
}

interface Table { file: string; columns: string[]; sku_col: number; name_col: number | null; rows: { sku: string; vendor: string; cells: string[] }[] }

/** ZIP: one PDF per vendor with that vendor's rows of the "Shopify SKUs" sheet (all columns, photo first). */
export async function downloadVendorPdfsZip(onStep?: (s: string) => void): Promise<void> {
  onStep?.('Reading the SKU list…');
  const res = await fetch('/api/reports/sku-workbook/table', { credentials: 'same-origin', cache: 'no-store' });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.detail || `Server error ${res.status}`);
  const t: Table = await res.json();
  if (!t.rows.length) throw new Error('No SKUs found in the "Shopify SKUs" sheet.');

  // photos once (small), reused by the vendor's PDF
  const jpg = new Map<string, { bytes: Uint8Array; w: number; h: number }>();
  const BATCH = 100;
  for (let i = 0; i < t.rows.length; i += BATCH) {
    onStep?.(`Getting photos ${Math.min(i + BATCH, t.rows.length)} / ${t.rows.length}…`);
    const want: Record<string, string | null> = {};
    for (const r of t.rows.slice(i, i + BATCH)) want[r.sku] = webImage(r.sku);
    const pr = await fetch('/api/reports/photos', {
      method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ skus: want, px: 200 }),
    }).catch(() => null);
    const got: Record<string, string> = pr?.ok ? (await pr.json())?.photos ?? {} : {};
    for (const [sku, src] of Object.entries(got)) { const j = await toJpeg(src, 160); if (j) jpg.set(sku, j); }
  }

  type RGB = [number, number, number];
  const INK: RGB = [29, 23, 38], MUTED: RGB = [108, 101, 120], LINE: RGB = [232, 226, 238], PLUM: RGB = [74, 29, 92];
  const SOFT: RGB = [249, 247, 251], WHITE: RGB = [255, 255, 255];
  const lj = await logoJpeg('#4a1d5c');
  const P = A3_LANDSCAPE, M = 24, W = P.w - M * 2, today = longDate(new Date());

  // column widths: photo, then the sheet's columns (text columns wider, numbers share the rest)
  const cols = t.columns;
  const low = cols.map((c) => c.toLowerCase());
  const fixed = new Map<number, number>([[t.sku_col, 72]]);
  if (t.name_col != null) fixed.set(t.name_col, 130);
  low.forEach((c, i) => {
    if (c === 'category') fixed.set(i, 60);
    else if (c.includes('best month')) fixed.set(i, 40);
    else if (c.includes('under 90')) fixed.set(i, 62);
  });
  const PHOTO = 34;
  const rest = (W - PHOTO - [...fixed.values()].reduce((a, b) => a + b, 0)) / Math.max(1, cols.length - fixed.size);
  const widths = cols.map((_, i) => fixed.get(i) ?? rest);
  const textCol = cols.map((_, i) => fixed.has(i));
  const HFS = 5.8, FS = 6.8;
  const headLines = cols.map((c, i) => wrap(c.replace(/₹/g, 'Rs'), HFS, widths[i] - 4, 8, true));
  const HEAD_H = Math.max(...headLines.map((l) => l.length)) * 7 + 8;
  const ROW = 30, TOP = M + 46 + 26, BOTTOM = P.h - M - 16;
  const PER = Math.floor((BOTTOM - TOP - HEAD_H) / ROW);
  const iUnits = low.findIndex((c) => c === 'shopify lifetime units');
  const num = (s: string) => Number(s.replace(/,/g, '')) || 0;

  const groups = new Map<string, Table['rows']>();
  for (const r of t.rows) { const g = groups.get(r.vendor); if (g) g.push(r); else groups.set(r.vendor, [r]); }
  const vendors = [...groups.keys()].sort((a, b) => (a === 'Other' ? 1 : b === 'Other' ? -1 : a.localeCompare(b)));

  const files: { name: string; data: Blob }[] = [];
  let vi = 0;
  for (const v of vendors) {
    onStep?.(`Making PDF ${++vi} / ${vendors.length}…`);
    await new Promise((r) => setTimeout(r, 0));
    const rows = groups.get(v)!;
    const doc = new PdfDoc();
    const logo = lj ? doc.addJpeg(lj.bytes, lj.w, lj.h) : null;
    const pics = new Map<string, ReturnType<typeof doc.addJpeg>>();
    for (const r of rows) { const j = jpg.get(r.sku); if (j) pics.set(r.sku, doc.addJpeg(j.bytes, j.w, j.h)); }
    const pages = Math.ceil(rows.length / PER);
    const units = iUnits >= 0 ? rows.reduce((s, r) => s + num(r.cells[iUnits]), 0) : null;
    for (let pn = 0; pn < pages; pn++) {
      const pg = doc.addPage(P);
      pg.rect(M, M, W, 46, PLUM);
      if (logo) { const h = 34, w = (logo.w / logo.h) * h; pg.image(logo, M + 10, M + 6, w, h); }
      pg.text(v, M + 100, M + 22, 14, WHITE, true);
      pg.text(`Shopify SKUs - vendor wise · ${t.file}`, M + 100, M + 36, 7.5, [225, 210, 232]);
      pg.text(today, P.w - M - 12, M + 28, 8.5, [225, 210, 232], false, 'right');
      pg.text(`${rows.length} products${units != null ? ` · ${units.toLocaleString('en-IN')} Shopify lifetime units` : ''}`, M, M + 62, 9, INK, true);
      // table header
      let x = M, y = TOP;
      pg.rect(M, y, W, HEAD_H, PLUM);
      pg.text('Image', x + PHOTO / 2, y + HEAD_H / 2 + 2, HFS, WHITE, true, 'center');
      x += PHOTO;
      headLines.forEach((lines, i) => {
        const top = y + (HEAD_H - lines.length * 7) / 2 + 5.5;
        lines.forEach((l, j) => pg.text(l, x + widths[i] / 2, top + j * 7, HFS, WHITE, true, 'center'));
        x += widths[i];
      });
      y += HEAD_H;
      rows.slice(pn * PER, pn * PER + PER).forEach((r, k) => {
        if (k % 2) pg.rect(M, y, W, ROW, SOFT);
        const im = pics.get(r.sku);
        if (im) { const s = Math.min((PHOTO - 6) / im.w, (ROW - 4) / im.h), w = im.w * s, h = im.h * s; pg.image(im, M + (PHOTO - w) / 2, y + (ROW - h) / 2, w, h); }
        let cx = M + PHOTO;
        r.cells.forEach((c, i) => {
          const w = widths[i];
          if (textCol[i]) {
            const bold = i === t.name_col;
            const lines = wrap(c, FS, w - 6, 2, bold);
            const top = y + ROW / 2 - (lines.length - 1) * 4 + 2.5;
            lines.forEach((l, j) => pg.text(l, cx + 3, top + j * 8, FS, i === t.sku_col ? MUTED : INK, bold));
          } else if (c) {
            const s = textWidth(c, FS) > w - 6 ? (wrap(c, FS, w - 6, 1)[0] ?? c) : c;
            pg.text(s, cx + w - 3, y + ROW / 2 + 2.5, FS, INK, false, 'right');
          }
          cx += w;
        });
        pg.line(M, y + ROW, M + W, y + ROW, LINE, 0.4);
        y += ROW;
      });
      pg.text('Vendor from the SKU code (characters 8-9). Data as in the Shopify SKUs sheet.', M, P.h - M, 7, MUTED);
      pg.text(`Page ${pn + 1} of ${pages}`, P.w - M, P.h - M, 7, MUTED, false, 'right');
    }
    const safe = v.replace(/[^A-Za-z0-9&()' .-]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/ /g, '_');
    files.push({ name: `${String(vi).padStart(2, '0')}_${safe}_(${rows.length}).pdf`, data: doc.save(`${v} - Shopify SKUs`) });
  }
  onStep?.('Making ZIP…');
  save(await makeZip(files), `Shopify_SKUs_Vendor_wise_${ymd(new Date())}.zip`);
}
