/**
 * Category top 10 pack (sidebar ZIP button): 2 Excel + 2 PDF for the categories
 * Mangalsutra, Necklace Set, Chain, Bangles, Long Set and Bracelet.
 *
 *   1 Excel  Category top 10 by the SKU workbook's ranking ("Shopify SKUs" sheet, Rank column):
 *            per category the 10 best ranked products, going past rank 50 as far as needed.
 *            In the Top 50 export of 15 Dec  -> "In Top 50 export"
 *            Not in it                       -> "Recommendation (new)"
 *            Also says when a product was in the earlier "Top 25 consistent" export.
 *   2 PDF    the new products of 1 (recommendations), red RECOMMENDATION on top;
 *            products already in the Top 25 consistent export are left out (they have a page there).
 *   3 Excel  per category: the earlier Top 25 consistent products, the new top 5 by
 *            sold + abandoned carts (our data) and 1 product to push (top 1, see below).
 *   4 PDF    the new top 5 + top 1 of every category, one page each.
 *
 * Top 5 also leaves out the Top 50 export and every product in the category top 10 of 1, so
 * nothing shows twice; a top 5 product that was in the earlier Top 25 is marked.
 *
 * Numbers (our data):  sold = online pieces since May (cancelled / RTO left out);
 *   abandoned = carts with the product that were not recovered (whole Abandoned Cart data);
 *   stock = Ritvaa HO + Central; price = Ritvaa HO MRP, else Store Sales Price.
 *
 * Top 1 ("not selling yet, same pattern as the best seller"): a product of the same category
 * on the website (in the Shopify SKUs sheet), in stock, sold 1 piece or less since May
 * (abandoned or not), whose name shares the most design words with the category's no. 1 of the
 * top 5 (e.g. "Twist Pattern Chain" -> "... Pattern ..."); then same collection, then same vendor;
 * ties: fewer sold, more abandoned carts, more stock. Not in any list above.
 */
import { getSkuImage } from './analytics';
import { loadAbandoned, scope, topProducts } from './abandoned';
import { A4, PdfDoc, toJpeg, wrap } from './pdfLite';
import { vendorOf } from './picksReport';
import { logoJpeg, products, save, webImage, type Product } from './skuWorkbook';
import { loadStock, priceAt, type StockItem } from './stock';
import type { Filters } from './types';
import { makeZip } from './zipLite';

const CATS = ['Mangalsutra', 'Necklace Set', 'Chain', 'Bangles', 'Long Set', 'Bracelet'] as const;
const TOP10 = 10, TOP5 = 5;
const START = '2026-05';
const EXCLUDED: Record<string, string> = {};
const excludedVendor = (sku: string) => sku.trim().toUpperCase().slice(7, 9) in EXCLUDED;

/** The Top 50 export of 15 Dec 2026 (ranks 1 - 50 of the Shopify SKUs sheet). */
const TOP50_EXPORT: string[] = [];
/** The "Top 25 consistent online sellers" export of 15 Dec 2026: [rank, SKU, category]. */
const TOP25_EXPORT: [number, string, string][] = [];
const top50Set = new Set(TOP50_EXPORT);
const top25Rank = new Map(TOP25_EXPORT.map(([n, sku]) => [sku, n]));

type RGB = [number, number, number];
const BRAND: RGB = [147, 39, 44];        // Pantone 7622 C
const RED: RGB = [220, 38, 38];
const ALL: Filters = {
  dateRange: 'full', channel: 'All', category: 'All', collection: 'All', brand: 'All',
  paymentMode: 'All', deliveryPartner: 'All', status: 'All', gender: 'All', vendor: 'All',
};
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const longDate = (d: Date) => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const known = (v: string | undefined | null) => (v && v !== 'Unmapped' && v !== 'Unknown' && v !== 'Other' ? v : '');
const skip = (sku: string) => !sku || sku.startsWith('TEST');

/** Words that say nothing about the design (category / material / filler). */
const STOP = new Set(('ritvaa gold plated goldplated traditional set sets necklace necklaces long chain chains mangalsutra mangalsutras '
  + 'bangle bangles bracelet bracelets with and for men mens women womens the pcs pc of in by matching earrings earring sterling '
  + 'silver vermeil pair kada haar mala jewellery jewelry new piece pieces design 925 24k layered').split(' '));
const designWords = (name: string) => new Set(norm(name).split(' ').filter((w) => w.length >= 3 && !/^\d+$/.test(w) && !STOP.has(w)));

export interface Line {
  category: string; catRank: number; rank: number | null; sku: string; name: string; collection: string; vendor: string;
  price: number; units: number | null; sold: number; carts: number; both: number;
  stockHo: number; stockCentral: number; stock: number; status: string; flag: string; image: string | null;
}

export async function gather(onStep?: (s: string) => void) {
  onStep?.('Reading the ranking, sales, carts and stock…');
  const [wb, stock, monthly, carts] = await Promise.all([
    products(),
    loadStock(),
    fetch('/api/reports/monthly-sold', { credentials: 'same-origin', cache: 'no-store' }).then(async (r) => {
      if (!r.ok) throw new Error((await r.json().catch(() => null))?.detail || `Server error ${r.status}`);
      return r.json();
    }),
    loadAbandoned(),
  ]);
  const every = stock.views.all.bySku;
  const sheet = new Map<string, Product>(wb.products.map((p) => [p.sku, p]));

  // online pieces since May
  const sold = new Map<string, number>();
  const months = new Map<string, number>();   // months since May with at least 1 piece sold online
  for (const [sku, per] of Object.entries((monthly.online ?? {}) as Record<string, Record<string, number>>)) {
    let t = 0, m = 0;
    for (const [ym, q] of Object.entries(per)) if (ym >= START) { t += q || 0; if ((q || 0) > 0) m += 1; }
    if (t) sold.set(sku.toUpperCase(), t);
    if (m) months.set(sku.toUpperCase(), m);
  }
  // abandoned carts (not recovered) per SKU; lines without a SKU matched by product name
  const byName = new Map<string, string>();
  for (const p of wb.products) if (p.name) byName.set(norm(p.name), p.sku);
  for (const [sku, k] of every) if (k.name && k.name !== sku && !byName.has(norm(k.name))) byName.set(norm(k.name), sku);
  const cartsBy = new Map<string, number>();
  for (const p of topProducts(scope(carts, ALL, {}, false), ALL)) {
    const sku = (p.sku || '').trim().toUpperCase() || byName.get(norm(p.name)) || '';
    if (sku) cartsBy.set(sku, (cartsBy.get(sku) ?? 0) + p.carts);
  }

  const line = (sku: string, category: string, extra: Partial<Line> = {}): Line => {
    const k: StockItem | undefined = every.get(sku);
    const p = sheet.get(sku);
    const s = sold.get(sku) ?? 0, c = cartsBy.get(sku) ?? 0;
    const stockHo = Math.max(0, k?.loc.ho.available ?? 0), stockCentral = Math.max(0, k?.loc.central.available ?? 0);
    return {
      category, catRank: 0, rank: p?.rank ?? null, sku,
      name: p?.name || (k && k.name !== sku ? k.name : '') || getSkuImage(sku)?.title || sku,
      collection: known(k?.collection), vendor: vendorOf(sku), price: k ? priceAt(k, 'ho') : 0,
      units: p?.units ?? null, sold: s, carts: c, both: s + c, stockHo, stockCentral, stock: stockHo + stockCentral,
      status: '', flag: '', image: webImage(sku), ...extra,
    };
  };
  // category: the Shopify SKUs sheet first (same as the Excel ranking), else the dashboard's
  const catOf = (sku: string) => sheet.get(sku)?.category || known(every.get(sku)?.category) || '';
  return { wb, every, sheet, sold, months, cartsBy, line, catOf, carts: carts.carts.length };
}

type Data = Awaited<ReturnType<typeof gather>>;

/** 1: category top 10 by the workbook ranking. */
function categoryTop10(d: Data): Map<string, Line[]> {
  const out = new Map<string, Line[]>();
  const ranked = d.wb.products.filter((p) => p.rank != null && p.rank > 0).sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0));
  for (const cat of CATS) {
    const pick = ranked.filter((p) => p.category === cat && !excludedVendor(p.sku) && !skip(p.sku)).slice(0, TOP10);
    out.set(cat, pick.map((p, i) => {
      const t25 = top25Rank.get(p.sku);
      return d.line(p.sku, cat, {
        catRank: i + 1,
        status: top50Set.has(p.sku) ? 'In Top 50 export' : 'Recommendation (new)',
        flag: t25 ? `Yes - #${t25} in Top 25 consistent` : '',
      });
    }));
  }
  return out;
}

/** 3: per category the new top 5 by sold + abandoned, and 1 product to push. */
function top5AndTop1(d: Data, top10: Map<string, Line[]>) {
  const inTop10 = new Set([...top10.values()].flat().map((l) => l.sku));
  const pool = new Set([...d.sold.keys(), ...d.cartsBy.keys()]);
  const top5 = new Map<string, Line[]>();
  for (const cat of CATS) {
    const list = [...pool]
      .filter((sku) => !skip(sku) && !excludedVendor(sku) && !top50Set.has(sku) && !inTop10.has(sku) && d.catOf(sku) === cat)
      .map((sku) => d.line(sku, cat))
      .filter((l) => l.both > 0)
      .sort((a, b) => b.both - a.both || b.sold - a.sold || b.carts - a.carts || a.sku.localeCompare(b.sku))
      .slice(0, TOP5)
      .map((l, i) => {
        const t25 = top25Rank.get(l.sku);
        return { ...l, catRank: i + 1, status: `New Top 5 - sold + abandoned`, flag: t25 ? `Also in earlier Top 25 consistent (#${t25})` : '' };
      });
    top5.set(cat, list);
  }
  const used = new Set([...inTop10, ...top50Set, ...top25Rank.keys(), ...[...top5.values()].flat().map((l) => l.sku)]);
  const top1 = new Map<string, Line>();
  for (const cat of CATS) {
    const best = top5.get(cat)?.[0] ?? top10.get(cat)?.[0];
    if (!best) continue;
    const bw = designWords(best.name);
    const cands = d.wb.products
      .filter((p) => p.category === cat && !skip(p.sku) && !excludedVendor(p.sku) && !used.has(p.sku))
      .map((p) => d.line(p.sku, cat))
      .filter((l) => l.stock > 0);
    if (!cands.length) continue;
    const scored = cands.map((l) => {
      const shared = [...designWords(l.name)].filter((w) => bw.has(w));
      const sameCol = !!l.collection && l.collection === best.collection, sameVen = l.vendor === best.vendor;
      return { l, shared, sameCol, sameVen, score: shared.length * 10 + (sameCol ? 2 : 0) + (sameVen ? 1 : 0) };
    });
    const low = scored.filter((s) => s.l.sold <= 1);
    const from = low.length ? low : scored.filter((s) => s.l.sold === Math.min(...scored.map((x) => x.l.sold)));
    from.sort((a, b) => b.score - a.score || a.l.sold - b.l.sold || b.l.carts - a.l.carts || b.l.stock - a.l.stock || a.l.sku.localeCompare(b.l.sku));
    const w = from[0];
    const why = [
      w.shared.length ? `same pattern ("${w.shared.join('", "')}")` : '',
      w.sameCol ? `same collection (${w.l.collection})` : '',
      w.sameVen ? `same vendor` : '',
    ].filter(Boolean).join(', ') || 'same category';
    top1.set(cat, {
      ...w.l, catRank: 1, status: 'Recommendation - top 1 to push',
      flag: `Not selling yet (${w.l.sold} sold, ${w.l.carts} abandoned). Like #1 "${best.name}": ${why}`,
    });
  }
  return { top5, top1 };
}

// ---------------- files ----------------
async function excel(payload: unknown): Promise<Blob> {
  const res = await fetch('/api/reports/temp', {
    method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.detail || `Server error ${res.status}`);
  return res.blob();
}

const xrow = (l: Line) => ({ ...l, price: l.price || null, units: l.units ?? null });

export interface Page { l: Line; banner: string; red: boolean; line2: string; boxes: [string, string][] }

/** `listNoPhoto`: products without a photo go in a name + SKU list on the last page(s) instead of an empty page each. */
export async function pdf(title: string, allPages: Page[], note: string, onStep?: (s: string) => void, listNoPhoto = false): Promise<Blob> {
  const doc = new PdfDoc();
  const pics = new Map<string, ReturnType<typeof doc.addJpeg>>();
  const skus = [...new Set(allPages.map((p) => p.l.sku))];
  for (let i = 0; i < skus.length; i += 20) {
    onStep?.(`${title}: photos ${Math.min(i + 20, skus.length)} / ${skus.length}…`);
    const want: Record<string, string | null> = {};
    for (const s of skus.slice(i, i + 20)) want[s] = webImage(s);
    const res = await fetch('/api/reports/photos', {
      method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ skus: want, px: 900 }),
    }).catch(() => null);
    const got: Record<string, string> = res?.ok ? (await res.json())?.photos ?? {} : {};
    for (const [sku, src] of Object.entries(got)) { const j = await toJpeg(src, 900); if (j) pics.set(sku, doc.addJpeg(j.bytes, j.w, j.h)); }
  }
  const pages = listNoPhoto ? allPages.filter((p) => pics.has(p.l.sku)) : allPages;
  const noPhoto = listNoPhoto ? allPages.filter((p) => !pics.has(p.l.sku)) : [];
  const PER = 27, total = pages.length + Math.ceil(noPhoto.length / PER);
  const INK: RGB = [33, 24, 25], MUTED: RGB = [112, 100, 101], LINE: RGB = [234, 224, 224];
  const SOFT: RGB = [250, 246, 246], WHITE: RGB = [255, 255, 255], TINT: RGB = [240, 214, 215];
  const lj = await logoJpeg('#93272c');
  const logo = lj ? doc.addJpeg(lj.bytes, lj.w, lj.h) : null;
  const M = 28, W = A4.w - M * 2, today = longDate(new Date());
  const HEAD = 52, BAN = 24, BAN_TOP = M + HEAD + 8;
  // name + SKU only (no boxes on any page, no banner): the photo takes the free space
  const plain = pages.length > 0 && pages.every((p) => !p.boxes.length && !p.banner);
  const IMG_TOP = plain ? BAN_TOP : BAN_TOP + BAN + 8, FOOT_TOP = A4.h - M - (plain ? 82 : 118);
  if (!allPages.length) {
    const pg = doc.addPage();
    pg.rect(M, M, W, HEAD, BRAND);
    pg.text(title, A4.w / 2, M + 30, 13, WHITE, true, 'center');
    pg.text('No products for this list.', A4.w / 2, A4.h / 2, 13, MUTED, false, 'center');
  }
  pages.forEach((p, n) => {
    const pg = doc.addPage();
    pg.rect(M, M, W, HEAD, BRAND);
    if (logo) { const h = HEAD - 12, w = (logo.w / logo.h) * h; pg.image(logo, M + 10, M + 6, w, h); }
    pg.text(title, A4.w - M - 14, M + 24, 12, WHITE, true, 'right');
    pg.text(today, A4.w - M - 14, M + 40, 8.5, TINT, false, 'right');
    if (!plain) {
      pg.rect(M, BAN_TOP, W, BAN, p.red ? RED : BRAND);
      pg.text(wrap(p.banner, 10, W - 20, 1, true)[0] ?? p.banner, A4.w / 2, BAN_TOP + 16, 10, WHITE, true, 'center', 0.6);
    }
    const boxH = FOOT_TOP - IMG_TOP - 8;
    pg.rect(M, IMG_TOP, W, boxH, SOFT);
    const im = pics.get(p.l.sku);
    if (im) { const s = Math.min((W - 8) / im.w, (boxH - 8) / im.h), w = im.w * s, h = im.h * s; pg.image(im, M + (W - w) / 2, IMG_TOP + (boxH - h) / 2, w, h); }
    else pg.text('No photo', A4.w / 2, IMG_TOP + boxH / 2, 14, MUTED, false, 'center');
    let y = FOOT_TOP + 14;
    for (const t of wrap(p.l.name, 15, W, plain ? 2 : 1, true)) { pg.text(t, M, y, 15, p.red ? RED : BRAND, true); y += 17; }
    pg.text(wrap(p.line2, plain ? 11 : 9, W, 1, true)[0] ?? p.line2, M, y + (plain ? 4 : 2), plain ? 11 : 9, MUTED, true, 'left', 0.3);
    const k = p.boxes.length, gap = 7, bw = (W - gap * (k - 1)) / k, bx = FOOT_TOP + 46, bh = 50;
    p.boxes.forEach(([label, value], i) => {
      const x = M + i * (bw + gap);
      pg.rect(x, bx, bw, bh, WHITE, LINE, 0.8);
      pg.rect(x, bx, 3, bh, p.red ? RED : BRAND);
      pg.text(label, x + 10, bx + 16, 6.8, MUTED, true, 'left', 0.5);
      if (label === 'VENDOR' || label === 'SIZES SOLD') {
        const ls = wrap(value, 8.5, bw - 16, 2, true);
        ls.forEach((t, j) => pg.text(t, x + 10, bx + (ls.length > 1 ? 30 : 36) + j * 10.5, 8.5, INK, true));
      } else pg.text(value, x + 10, bx + 37, k > 4 ? 13 : 15, label.startsWith('AVAILABLE') && value === '0' ? RED : INK, true);
    });
    pg.line(M, A4.h - M - 12, A4.w - M, A4.h - M - 12, LINE);
    pg.text(note, M, A4.h - M, 6.6, MUTED);
    pg.text(`${n + 1} / ${total}`, A4.w - M, A4.h - M, 7, MUTED, false, 'right');
  });
  for (let i = 0; i < noPhoto.length; i += PER) {
    const pg = doc.addPage();
    pg.rect(M, M, W, HEAD, BRAND);
    if (logo) { const h = HEAD - 12, w = (logo.w / logo.h) * h; pg.image(logo, M + 10, M + 6, w, h); }
    pg.text(title, A4.w - M - 14, M + 24, 12, WHITE, true, 'right');
    pg.text(today, A4.w - M - 14, M + 40, 8.5, TINT, false, 'right');
    pg.text(`Photo not available yet - ${noPhoto.length} product${noPhoto.length === 1 ? '' : 's'}`, M, M + HEAD + 26, 13, BRAND, true);
    const X2 = M + 34, X3 = M + 150;
    let y = M + HEAD + 48;
    pg.rect(M, y - 13, W, 20, SOFT);
    pg.text('No.', M + 6, y, 8.5, MUTED, true); pg.text('SKU', X2, y, 8.5, MUTED, true); pg.text('Name', X3, y, 8.5, MUTED, true);
    noPhoto.slice(i, i + PER).forEach((p, k) => {
      y += 23;
      pg.text(String(i + k + 1), M + 6, y, 9, MUTED);
      pg.text(p.l.sku, X2, y, 9.5, INK, true);
      const ls = wrap(p.l.name, 9.5, W - (X3 - M) - 6, 2);
      ls.forEach((t, q) => pg.text(t, X3, y + (ls.length > 1 ? q * 10 - 4 : 0), 9.5, INK));
      pg.line(M, y + 9, A4.w - M, y + 9, LINE);
    });
    pg.line(M, A4.h - M - 12, A4.w - M, A4.h - M - 12, LINE);
    pg.text(note, M, A4.h - M, 6.6, MUTED);
    pg.text(`${pages.length + i / PER + 1} / ${total}`, A4.w - M, A4.h - M, 7, MUTED, false, 'right');
  }
  return doc.save(title);
}

const n = (v: number) => v.toLocaleString('en-IN');
const rs = (v: number) => (v ? `Rs ${Math.round(v).toLocaleString('en-IN')}` : '-');

/** ZIP: 2 Excel + 2 PDF (see top of file). */
export async function downloadCategoryPack(onStep?: (s: string) => void): Promise<void> {
  const d = await gather(onStep);
  const top10 = categoryTop10(d);
  const { top5, top1 } = top5AndTop1(d, top10);
  const date = ymd(new Date());
  const excl = `Vendors left out: ${Object.values(EXCLUDED).join(', ')}.`;
  const stockNote = 'Stock = Ritvaa HO + Central. Price = Ritvaa HO MRP, else Store Sales Price.';

  // ---- 1 Excel: category top 10 ----
  onStep?.('Making Excel 1…');
  const counts = CATS.map((c) => {
    const ls = top10.get(c) ?? [];
    const had = ls.filter((l) => l.status === 'In Top 50 export').length;
    return `${c} ${had} + ${ls.length - had}`;
  }).join(' · ');
  const all10 = CATS.flatMap((c) => top10.get(c) ?? []);
  const sheet10 = (name: string, rows: Line[], subtitle: string) => ({ name, title: `Category top 10 - ${name}`, subtitle, layout: 'cat10', rows: rows.map(xrow) });
  const x1 = await excel({
    layout: 'cat10',
    note: `Ranking = Rank column of the "Shopify SKUs" sheet (${d.wb.file}). ${excl} "In Top 50 export" = in the Top 50 export of 15 Dec; "Recommendation (new)" = added to reach 10. ${stockNote} Sold online = our online pieces since May.`,
    sheets: [
      sheet10('All categories', all10, `In Top 50 export + added: ${counts}`),
      ...CATS.map((c) => sheet10(c, top10.get(c) ?? [], `${c}: the 10 best ranked products (vendors above left out)`)),
    ],
  });

  // ---- 2 PDF: the new products of the top 10 (not already in the Top 25 consistent export) ----
  const recos = all10.filter((l) => l.status.startsWith('Recommendation') && !top25Rank.has(l.sku));
  const p2 = await pdf('Category top 10 - recommendations', recos.map((l) => ({
    l, red: true,
    banner: `RECOMMENDATION · ${l.category.toUpperCase()} TOP 10 - #${l.catRank}`,
    line2: `SKU: ${l.sku}   ·   Excel rank #${l.rank ?? '-'}   ·   ${l.category}${l.collection ? ` · ${l.collection}` : ''}`,
    boxes: [['VENDOR', l.vendor], ['QTY SOLD', n(l.sold)], ['PRICE', rs(l.price)], ['AVAILABLE STOCK', n(l.stock)]] as [string, string][],
  })), 'Qty sold: our online pieces since May (cancelled, RTO left out) · Available: Ritvaa HO + Central', onStep);

  // ---- 3 Excel: earlier Top 25 + new top 5 + top 1 per category ----
  onStep?.('Making Excel 3…');
  const block = (c: string): Line[] => {
    const earlier = TOP25_EXPORT.filter(([, , cat]) => cat === c).map(([r, sku]) => d.line(sku, c, {
      catRank: r, status: `Earlier Top 25 consistent #${r}`,
      flag: excludedVendor(sku) ? `Vendor now left out (${vendorOf(sku)})` : '',
    }));
    const t1 = top1.get(c);
    return [...earlier, ...(top5.get(c) ?? []), ...(t1 ? [t1] : [])];
  };
  const x3 = await excel({
    layout: 'cat5',
    note: `Sold = our online pieces since May (cancelled, RTO left out). Abandoned = carts with the product that were not recovered. ${stockNote} New top 5 leaves out the Top 50 export, the category top 10 (Excel 1) and these vendors - ${excl} Top 1 = in stock, sold 1 or less, same pattern as the category's no. 1.`,
    sheets: [
      { name: 'All categories', title: 'Top 25 consistent (earlier) vs new top 5 + top 1', subtitle: CATS.join(' · '), layout: 'cat5', rows: CATS.flatMap(block).map(xrow) },
      ...CATS.map((c) => ({ name: c, title: `${c}: earlier Top 25, new top 5, top 1`, subtitle: 'Earlier Top 25 consistent export (15 Dec), then the new top 5 by sold + abandoned, then 1 product to push', layout: 'cat5', rows: block(c).map(xrow) })),
    ],
  });

  // ---- 4 PDF: new top 5 + top 1 ----
  const pages4: Page[] = [];
  for (const c of CATS) {
    for (const l of top5.get(c) ?? []) pages4.push({
      l, red: false,
      banner: `${c.toUpperCase()} · TOP 5 SOLD + ABANDONED - #${l.catRank}${l.flag ? ' · ALSO IN EARLIER TOP 25' : ''}`,
      line2: `SKU: ${l.sku}   ·   ${c}${l.collection ? ` · ${l.collection}` : ''}`,
      boxes: [['VENDOR', l.vendor], ['SOLD', n(l.sold)], ['ABANDONED', n(l.carts)], ['PRICE', rs(l.price)], ['AVAILABLE STOCK', n(l.stock)]],
    });
    const t = top1.get(c);
    if (t) pages4.push({
      l: t, red: true,
      banner: `RECOMMENDATION · ${c.toUpperCase()} · TOP 1 TO PUSH (SAME PATTERN AS BEST SELLER)`,
      line2: `SKU: ${t.sku}   ·   ${t.flag.replace(/^Not selling yet \([^)]*\)\. /, '')}`,
      boxes: [['VENDOR', t.vendor], ['SOLD', n(t.sold)], ['ABANDONED', n(t.carts)], ['PRICE', rs(t.price)], ['AVAILABLE STOCK', n(t.stock)]],
    });
  }
  const p4 = await pdf('Top 5 sold + abandoned & top 1', pages4,
    'Sold: our online pieces since May · Abandoned: carts not recovered · Available: Ritvaa HO + Central', onStep);

  onStep?.('Making ZIP…');
  save(await makeZip([
    { name: `1_Category_Top10_Excel_Ranking_${date}.xlsx`, data: x1 },
    { name: `2_Category_Top10_Recommendations_${date}.pdf`, data: p2 },
    { name: `3_Top25_vs_New_Top5_and_Top1_${date}.xlsx`, data: x3 },
    { name: `4_New_Top5_and_Top1_${date}.pdf`, data: p4 },
  ]), `Category_Top10_Pack_${date}.zip`);
}
