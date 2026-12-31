/** Product status list and the office teams' work tracker. */
import { products } from './catalog';
import { TODAY, at, daysOf } from './clock';
import { rng } from './random';

const slug = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-');
const list = (() => { const seen = new Map<string, typeof products>(); for (const p of products) seen.set(p.image, [...(seen.get(p.image) ?? []), p]); return [...seen.values()]; })();
export function statusAnswer() {
  const r = rng(404);
  let hero = 0;
  const out = list.map((g) => {
    const p = g[0], top = p.pull > 0.75, isHero = top && r.chance(0.62), status = isHero || p.pull > 0.3 || r.chance(0.35) ? 'Selected' : r.chance(0.55) ? 'Removed' : 'Pending', some = g.length > 1 && r.chance(0.3);
    return { key: `${slug(p.name)}-${p.sku.slice(-4)}`, status, raw: status, name: p.name, skus: g.map((x) => x.sku), category: p.category, collection: p.collection, brand: p.brand, price: p.price, price_max: p.price, mrp: p.mrp, stock_status: !p.onSite ? 'Not on website' : some ? 'Some sizes' : r.chance(0.05) ? 'Out of Stock' : 'In Stock',
      sizes: p.size ? '2.4, 2.6, 2.8' : null, sizes_in_stock: p.size ? (some ? '2.6, 2.8' : '2.4, 2.6, 2.8') : null, material: p.silver ? '925 Sterling Silver' : 'Premium Alloy', stone: r.chance(0.2) ? 'Cubic Zirconia' : null, weight: `${p.weight} gm`, photos: r.int(2, 6), listed_on: p.listed, image: p.image, url: p.url || null, hero: isHero, hero_no: isHero ? ++hero : null, own_photo: null };
  });
  return { products: out, file: { file: 'Ritvaa_All_Products.xlsx', read_on: TODAY, loaded_at: `${TODAY} 09:30`, notes: { hero: { file: 'Ritvaa_Hero_Products.xlsx', products: hero, rows: hero, was: {}, added: [], twice: [] }, blank: 0, twice: 0, unknown: {}, conflict: 0, no_column: [] } } };
}
export const detailsAnswer = () => ({ details: Object.fromEntries(list.map((g) => { const p = g[0]; return [`${slug(p.name)}-${p.sku.slice(-4)}`, { 'Website Collections': `${p.category}, ${p.collection}`, 'Weight (grams)': p.weight, 'Base Material': p.silver ? '925 Sterling Silver' : 'Premium Alloy', 'Outer Layer': p.silver ? 'Rhodium finish' : '24K gold finish', 'Service Warranty': '1 year', 'Discount %': Math.round((1 - p.price / p.mrp) * 100), Tags: `${p.category}, ${p.collection}, ${p.brand}`, Description: `${p.name} from the ${p.collection} collection, finished by hand.` }]; })) });

const TEAMS: [string, string[], [string, number, boolean][]][] = [
  ['CRM Team', ['Prerna', 'Lavanya', 'Ojas', 'Minal'], [['Order confirmation calls', 5, true], ['Cart follow-up calls', 4, true], ['Order tracking and delivery calls', 3, true], ['Customer queries on chat', 3, true], ['Sheet updates', 2, false], ['Video call with customer', 1, true]]],
  ['Inventory Team', ['Dhruv', 'Hetal', 'Samar'], [['Order packing', 5, true], ['Quality check', 4, true], ['Returns received', 2, true], ['Stock count', 1, true], ['SKU creation', 1, true], ['Courier handover', 3, true]]],
  ['Social Media Team', ['Naina', 'Kabir', 'Rhea'], [['Posts and stories', 5, true], ['Reel editing', 4, true], ['Ad creatives', 2, true], ['Shoot planning', 1, false]]],
  ['Design Team', ['Tejas', 'Ira'], [['Banner design', 3, true], ['Packaging design', 1, false], ['Catalogue pages', 2, true]]],
  ['AI Team', ['Reyansh', 'Mahi'], [['Product image generation', 5, true], ['Image editing', 3, true], ['Automation work', 2, false]]],
];
export function tasksAnswer() {
  const r = rng(733), rows: Record<string, unknown>[] = [];
  const pace = new Map(TEAMS.flatMap(([, p]) => p).map((n) => [n, 0.8 + r.next() * 0.45]));
  for (const day of daysOf('2026-09-21', TODAY)) {
    const wd = at(day).getDay(); if (wd === 0) continue;
    for (const [team, names, tasks] of TEAMS) for (const employee of names) {
      if (r.chance(0.07)) continue;
      const mine = [...tasks].sort(() => r.next() - 0.5).slice(0, r.int(2, 4));
      for (const [task, , counted] of mine) { const hours = Math.round((0.7 + r.next() * 2.4) * 100) / 100; rows.push({ day, team, employee, task, description: null, qty: counted ? Math.max(1, Math.round(hours * pace.get(employee)! * r.int(4, 9))) : null, hours, status: day === TODAY && r.chance(0.4) ? 'Work In Process' : r.weighted(['Completed', 'Work In Process', 'Not Updated'], (s) => ({ Completed: 88, 'Work In Process': 8, 'Not Updated': 4 })[s] ?? 1), remarks: null, corrected: false }); }
    }
  }
  return { ok: true, meta: { file_name: 'Work_Tracker.xlsx', layout: 'cleaned', rows: rows.length, employees: pace.size, first_day: '2026-09-21', last_day: TODAY, skipped: null, loaded_at: `${TODAY}T18:05:00` }, rows };
}
