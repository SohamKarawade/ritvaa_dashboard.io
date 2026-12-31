/**
 * Reports (sidebar, Dec 2026): ZIP with a folder for every category (list below), each with
 * 3 PDFs, one page per product (same page as the other report PDFs: logo, borders, Pantone 7622 C):
 *
 *   1 Top 10 consistent      sold online in the most months since May (ties: more pieces, then carts)
 *   2 Top 5 recommendation   most pieces sold online since May + abandoned carts, not in the top 10
 *   3 Top 10 best sellers    most pieces sold in the last 60 days, online (cancelled / RTO left out)
 *                            + store (returns taken off)
 *
 * Veedika report: the same three lists for the Veedika brand only (SKU characters 2-3 = VD or VL),
 * with 10 recommendations instead of 5. First folder = all categories together, then one per
 * category.
 *
 * Category = SKU characters 4-5. Stock = Ritvaa HO + Central. Price = Ritvaa HO MRP, else Store Sales Price.
 */
import { getAllOrders, getProductLines, getSkuImage } from './analytics';
import { gather, pdf, type Line, type Page } from './categoryReport';
import { save } from './skuWorkbook';
import { isOnlineOnly } from './access';
import { getAllStoreBills, getAllStoreLines, loadStoreData } from './storeData';
import { makeZip } from './zipLite';

// Every category (SKU characters 4-5). One without any sale or cart gets no folder.
const CATS: { name: string; codes: string[] }[] = [
  { name: 'Chain', codes: ['CN'] },
  { name: 'Rings', codes: ['RG'] },
  { name: 'Earrings', codes: ['ER'] },
  { name: 'Hand Mangalsutra', codes: ['HM'] },
  { name: 'Pendant Set', codes: ['PL', 'PS'] },
  { name: 'Choker Set', codes: ['CS'] },
  { name: 'Mangalsutra', codes: ['MS'] },
  { name: 'Necklace Set', codes: ['NS'] },
  { name: 'Long Set', codes: ['LS'] },
  { name: 'Bangles', codes: ['BG'] },
  { name: 'Bracelet', codes: ['BL'] },
  { name: 'Kada', codes: ['KD'] },
  { name: 'Mala', codes: ['ML'] },
  { name: 'Chain with Pendant', codes: ['CL'] },
  { name: 'Pendant', codes: ['PD'] },
  { name: 'U Haar', codes: ['UH'] },
  { name: 'Maang Tikka', codes: ['TK'] },
  { name: 'Anklet', codes: ['AK'] },
];
const EXCLUDED = new Set<string>();   // vendor codes left out
const DAYS = 60;
const up = (s: string) => s.trim().toUpperCase();
const catCode = (sku: string) => up(sku).slice(3, 5);
const noProduct = (sku: string) => !sku || sku.startsWith('TEST');
const catName = (sku: string) => CATS.find((c) => c.codes.includes(catCode(sku)))?.name ?? 'Other';

interface Plan {
  /** Which SKUs belong in the report. */
  want: (sku: string) => boolean;
  recommend: number;
  /** In front of the category in titles, e.g. "Veedika ". */
  prefix: string;
  /** First folder with every category together. */
  overall?: string;
  /** Name of the best seller list. */
  best: string;
  zip: string;
}
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const n = (v: number) => v.toLocaleString('en-IN');
const rs = (v: number) => (v ? `Rs ${Math.round(v).toLocaleString('en-IN')}` : '-');

export const downloadCategoryReports = (onStep?: (s: string) => void) =>
  makeReports({ want: (s) => !EXCLUDED.has(up(s).slice(7, 9)), recommend: 5, prefix: '', best: `Best sellers last ${DAYS} days`, zip: 'All_Category_Reports' }, onStep);

export const downloadVeedikaReports = (onStep?: (s: string) => void) =>
  makeReports({ want: (s) => /^OS[LG]/.test(up(s)), recommend: 10, prefix: 'Veedika ', overall: 'All categories', best: `Top 10 best sellers last ${DAYS} days`, zip: 'Veedika_Report' }, onStep);

async function makeReports(plan: Plan, onStep?: (s: string) => void): Promise<void> {
  const [d] = await Promise.all([
    gather(onStep),
    getAllStoreBills().length || isOnlineOnly() ? Promise.resolve() : loadStoreData().catch(() => undefined),
  ]);
  const span = Math.max(1, (new Date().getFullYear() - 2026) * 12 + new Date().getMonth() - 4 + 1);   // months since May

  // pieces sold in the last 60 days (today + the 59 days before), online and store
  const today = new Date();
  const from = ymd(new Date(today.getFullYear(), today.getMonth(), today.getDate() - (DAYS - 1)));
  const to = ymd(today);
  const ok = new Map<string, boolean>();
  for (const o of getAllOrders()) { const day = o.date.slice(0, 10); ok.set(o.id, day >= from && day <= to && o.status !== 'cancelled' && o.status !== 'rto'); }
  const on60 = new Map<string, number>(), st60 = new Map<string, number>();
  for (const l of getProductLines()) if (ok.get(l.orderId)) { const s = up(l.sku); on60.set(s, (on60.get(s) ?? 0) + l.qty); }
  for (const l of getAllStoreLines()) if (l.date >= from && l.date <= to) st60.set(up(l.sku), (st60.get(up(l.sku)) ?? 0) + (l.isReturn ? -l.qty : l.qty));

  const pool = [...new Set([...d.sold.keys(), ...d.cartsBy.keys(), ...on60.keys(), ...st60.keys()])].filter((s) => !noProduct(s) && plan.want(s));
  const range = `${new Date(from).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} - ${today.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`;
  const line2 = (l: Line, cat: string, extra = '') => `SKU: ${l.sku}   ·   ${cat}${l.collection ? ` · ${l.collection}` : ''}${extra}`;
  const files: { name: string; data: Blob }[] = [];

  // store names carry the SKU ("Veedika NECK CHAIN-OSLCNFG1900024"): website name instead, else without the SKU
  const lineOf = (s: string) => {
    const l = d.line(s, catName(s));
    if (!l.name.toUpperCase().includes(s)) return l;
    const clean = l.name.replace(new RegExp(`\\[?${s}\\]?`, 'gi'), '').replace(/^[\s-]+|[\s-]+$/g, '').replace(/\s+/g, ' ');
    return { ...l, name: getSkuImage(s)?.title || clean || `${plan.prefix}${catName(s)}` };
  };
  const groups = CATS.map((c) => ({ name: plan.prefix + c.name, skus: pool.filter((s) => c.codes.includes(catCode(s))) }));
  if (plan.overall) groups.unshift({ name: plan.prefix + plan.overall, skus: pool });
  const R = plan.recommend;
  let ci = 0;   // folder number
  for (const cat of groups) {
    const rows = cat.skus.map((s) => ({ l: lineOf(s), months: d.months.get(s) ?? 0, on: on60.get(s) ?? 0, st: st60.get(s) ?? 0 }));

    const consistent = rows.filter((r) => r.months > 0)
      .sort((a, b) => b.months - a.months || b.l.sold - a.l.sold || b.l.carts - a.l.carts || a.l.sku.localeCompare(b.l.sku)).slice(0, 10);
    const top10 = new Set(consistent.map((r) => r.l.sku));
    const recommend = rows.filter((r) => !top10.has(r.l.sku) && r.l.both > 0)
      .sort((a, b) => b.l.both - a.l.both || b.l.sold - a.l.sold || b.l.carts - a.l.carts || a.l.sku.localeCompare(b.l.sku)).slice(0, R);
    const best = rows.map((r) => ({ ...r, total: r.on + r.st })).filter((r) => r.total > 0)
      .sort((a, b) => b.total - a.total || b.on - a.on || a.l.sku.localeCompare(b.l.sku)).slice(0, 10);

    if (!consistent.length && !recommend.length && !best.length) continue;   // nothing sold or left in a cart
    ci += 1;

    const C = cat.name.toUpperCase();
    const p1: Page[] = consistent.map((r, i) => ({
      l: r.l, red: false, line2: line2(r.l, r.l.category),
      banner: `${C} · TOP 10 CONSISTENT #${i + 1}   ·   SOLD IN ${r.months} OF ${span} MONTHS`,
      boxes: [['VENDOR', r.l.vendor], ['PRICE', rs(r.l.price)], ['QTY SOLD', n(r.l.sold)], ['AVAILABLE STOCK', n(r.l.stock)]],
    }));
    const p2: Page[] = recommend.map((r, i) => ({
      l: r.l, red: false, line2: line2(r.l, r.l.category),
      banner: `${C} · TOP ${R} RECOMMENDATION #${i + 1}   ·   SOLD + ABANDONED ${n(r.l.both)}`,
      boxes: [['VENDOR', r.l.vendor], ['PRICE', rs(r.l.price)], ['QTY SOLD', n(r.l.sold)], ['ABANDONED', n(r.l.carts)], ['AVAILABLE STOCK', n(r.l.stock)]],
    }));
    const p3: Page[] = best.map((r, i) => ({
      l: r.l, red: false, line2: line2(r.l, r.l.category, `   ·   Online ${n(r.on)} · Store ${n(r.st)}`),
      banner: `${C} · BEST SELLER #${i + 1}   ·   LAST ${DAYS} DAYS`,
      boxes: [['VENDOR', r.l.vendor], ['PRICE', rs(r.l.price)], [`SOLD (${DAYS} DAYS)`, n(r.total)], ['AVAILABLE STOCK', n(r.l.stock)]],
    }));

    const folder = `${String(ci).padStart(2, '0')}_${cat.name.replace(/ /g, '_')}`;
    files.push({ name: `${folder}/1 ${cat.name} - Top 10 consistent.pdf`,
      data: await pdf(`${cat.name} - Top 10 consistent`, p1, 'Sold online in the most months since May (cancelled / RTO left out). Stock = Ritvaa HO + Central.', onStep) });
    files.push({ name: `${folder}/2 ${cat.name} - Top ${R} recommendation.pdf`,
      data: await pdf(`${cat.name} - Top ${R} recommendation`, p2, 'Most pieces sold online since May + abandoned carts, not in the top 10 consistent.', onStep) });
    files.push({ name: `${folder}/3 ${cat.name} - ${plan.best}.pdf`,
      data: await pdf(`${cat.name} - ${plan.best}`, p3, `Sold ${range}: online (cancelled / RTO left out) + store (returns taken off).`, onStep) });
  }
  if (!files.length) throw new Error('No sales or carts found for this report.');
  onStep?.('Making ZIP…');
  save(await makeZip(files), `${plan.zip}_${to}.zip`);
}
