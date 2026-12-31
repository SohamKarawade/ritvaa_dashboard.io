/** Store pages: bills, customer feedback, end-of-day reports and stock changes. */
import { bySku, products } from './catalog';
import { TODAY, daysOf, plus } from './clock';
import { person } from './people';
import { SALESPEOPLE, STORES, STORE_FROM, bills, type Bill } from './sales';
import { openings, storeDays } from './stock';
import { rng } from './random';

const net = (b: Bill) => b.lines.reduce((t, l) => t + (l.ret ? -l.net : l.net), 0);
const custKey = (b: Bill) => b.who.name.toLowerCase();
const byDay = new Map<string, Bill[]>();
for (const b of bills) byDay.set(`${b.day}|${b.store}`, [...(byDay.get(`${b.day}|${b.store}`) ?? []), b]);

// ---- visitors: everybody who bought + those who only looked ----
const slug = (v: string) => v.toLowerCase().replace(/\s+/g, '_');
const FROM = '2026-09-15';
interface Visit { id: string; day: string; store: string; at: string; bill: Bill | null; row: Record<string, unknown>; staff: string[] }
const visits: Visit[] = [];
{
  const r = rng(611);
  let n = 1;
  for (const day of daysOf(FROM, TODAY)) for (const s of STORES) {
    const bought = (byDay.get(`${day}|${s.name}`) ?? []).filter((b) => b.lines.some((l) => !l.ret)), only = r.poisson(bought.length * 0.8 + 1.6);
    for (const bill of [...bought, ...Array.from({ length: only }, () => null)]) {
      const who = bill?.who ?? person(r, [s.city, '']), hour = bill?.hour ?? r.int(11, 20), t = `${day}T${String(hour).padStart(2, '0')}:${String(r.int(0, 59)).padStart(2, '0')}:00`;
      if (t > `${TODAY}T18:30:00`) continue;
      const team = SALESPEOPLE.filter((x) => x.store === s.name), first = bill?.staff ?? r.weighted(team, (x) => 2 - x.skill).name, second = r.chance(0.18) ? r.pick(team.filter((x) => x.name !== first)).name : null;
      const looking = r.weighted(['Necklace', 'Mangalsutra', 'Bangle', 'Earrings', 'Ring', 'Chain', 'Bracelet', 'Bridal Jewellery', 'Pendant'], (x) => ({ Necklace: 9, Mangalsutra: 9, Bangle: 8, Earrings: 6, Ring: 4, Chain: 5, Bracelet: 4, 'Bridal Jewellery': 5, Pendant: 2 })[x] ?? 1);
      visits.push({ id: `fb${n}`, day, store: s.name, at: t, bill, staff: second ? [first, second] : [first], row: {
        id: `fb${n++}`, store_name: `Ritvaa - ${s.name}`, business_date: day, customer_name: who.name, customer_phone: who.phone,
        customer_source: slug(r.weighted(['Instagram', 'Walk-in', 'Referral', 'Google', 'Existing Customer', 'Facebook', 'WhatsApp', 'Website'], (x) => ({ Instagram: 24, 'Walk-in': 30, Referral: 13, Google: 9, 'Existing Customer': 12, Facebook: 6, WhatsApp: 3, Website: 4 })[x] ?? 1)),
        customer_gender: r.chance(0.83) ? 'female' : 'male', customer_age: r.weighted(['18_25', '26_35', '36_45', '46_55', '56p'], (x) => ({ '18_25': 14, '26_35': 38, '36_45': 27, '46_55': 14, '56p': 7 })[x] ?? 1),
        smartgold_explained: r.weighted(['yes', 'partially', 'no'], (x) => ({ yes: 80, partially: 12, no: 8 })[x] ?? 1), collection_shown: r.weighted(['yes', 'partially'], (x) => (x === 'yes' ? 9 : 1)), tryon_demo: r.chance(bill ? 0.88 : 0.6) ? 'yes' : 'no',
        looking_for: slug(looking), collection_browsed: slug(r.pick(['Saubhagya', 'Kangana', 'Utsav', 'Utsav', 'Khoobsurat', 'Khoobsurat', 'Karigari'])), browsing_occasion: slug(r.weighted(['Wedding / Bridal', 'Festival', 'Anniversary', 'Birthday', 'Gifting', 'Daily Wear', 'Just Browsing'], (x) => ({ 'Wedding / Bridal': 24, Festival: 18, Anniversary: 9, Birthday: 9, Gifting: 14, 'Daily Wear': 20, 'Just Browsing': 6 })[x] ?? 1)),
        made_purchase: bill ? 'yes' : 'no', liked_reason: bill ? slug(r.weighted(['Design', 'Quality', 'Price', 'Collection', 'Product Finish', 'Staff Explanation'], (x) => ({ Design: 40, Quality: 18, Price: 12, Collection: 13, 'Product Finish': 11, 'Staff Explanation': 6 })[x] ?? 1)) : null,
        not_purchase_reason: bill ? null : slug(r.weighted(['Price was high', 'Was only browsing', 'Wanted a different product', 'Not ready to purchase', 'Decision maker was not present', 'Did not like the design', 'Wanted to compare with other brands'], (x) => ({ 'Price was high': 20, 'Was only browsing': 24, 'Wanted a different product': 14, 'Not ready to purchase': 16, 'Decision maker was not present': 12, 'Did not like the design': 6, 'Wanted to compare with other brands': 8 })[x] ?? 1)), submitted_at: t,
      } });
    }
  }
}
export const feedbackAnswer = () => ({ ok: true, rows: visits.map((v) => v.row).reverse() });
export const storeTeamAnswer = () => ({
  ok: true, ready: true, employees: SALESPEOPLE.map((p) => ({ emp_code: p.code, name: p.name, active: true })),
  rows: visits.flatMap((v) => v.staff.map((name) => ({ feedback_id: v.id, date: v.day, store_name: `Ritvaa - ${v.store}`, emp_code: SALESPEOPLE.find((p) => p.name === name)!.code, emp_name: name, bought: !!v.bill, people: v.staff.length, share: v.bill ? Math.max(0, net(v.bill)) / v.staff.length : 0, submitted_at: v.at }))),
});

export function storeAnswer() {
  const lines = bills.flatMap((b) => b.lines.map((l) => ({ orderId: b.id, date: b.day, custKey: custKey(b), salesperson: b.staff, lineType: l.ret ? 'Return' : 'Sale', sku: l.p.sku, name: l.p.name, brand: l.p.brand, collection: l.p.collection, category: l.p.category, qty: l.ret ? -l.qty : l.qty, unitPrice: l.p.price, net: l.ret ? -l.net : l.net, cost: l.p.cost, gender: l.p.gender === 'Men' ? 'Male' : 'Female', vendor: l.p.vendor, store: b.store })));
  const meta: Record<string, { name: string; repeat: boolean; firstVisit: string; lastVisit: string }> = {};
  for (const b of bills) { const k = custKey(b), m = meta[k]; if (m) { m.repeat = true; m.lastVisit = b.day; } else meta[k] = { name: b.who.name, repeat: false, firstVisit: b.day, lastVisit: b.day }; }
  const visitorsDaily: Record<string, number> = {};
  for (const d of daysOf(FROM, TODAY)) visitorsDaily[d] = 0;
  for (const v of visits) if (!v.bill) visitorsDaily[v.day]++;
  return {
    meta: { minDate: STORE_FROM, maxDate: TODAY, currency: 'INR', walkInsPlaceholder: 0, files: 'Store_Data.xlsx', loadedAt: `${TODAY}T09:10:00` },
    orders: bills.map((b) => {
      const s = b.lines.filter((l) => !l.ret), x = b.lines.filter((l) => l.ret), sum = (l: typeof s, k: 'qty' | 'net') => l.reduce((t, y) => t + y[k], 0);
      return { id: b.id, date: b.day, type: s.length && x.length ? 'Sale + Return' : x.length ? 'Return' : 'Sale', customer: b.who.name, billHour: b.hour, custKey: custKey(b), salesperson: b.staff, saleQty: sum(s, 'qty'), returnQty: sum(x, 'qty'), netQty: sum(s, 'qty') - sum(x, 'qty'), saleNet: sum(s, 'net'), returnAmt: sum(x, 'net'), net: net(b), isSale: s.length > 0, store: b.store, city: b.who.city, state: b.who.state, pincode: b.who.pin, email: b.who.email, phone: b.who.phone };
    }),
    lines, customersMeta: meta, rawHourly: bills.map((b) => ({ date: b.day, hour: b.hour, amount: net(b), order: b.id })), visitorsDaily, visitorsInfo: { ok: true, first: FROM, last: TODAY, error: null },
  };
}
export const billsAnswer = () => bills.map((b) => ({ id: b.id, date: b.day, store: b.store, net: net(b), confirmed: b.lines.some((l) => !l.ret) }));

// ---- end-of-day reports ----
type Eod = Record<string, unknown> & { business_date: string; eod_status: string; id: string; store_name: string };
const eods: Eod[] = [];
{
  const r = rng(2718), cash = new Map(STORES.map((s) => [s.name, 5000]));
  for (const day of daysOf(FROM, TODAY)) for (const s of STORES) {
    const list = byDay.get(`${day}|${s.name}`) ?? [], gross = Math.max(0, list.reduce((t, b) => t + net(b), 0)), left = { cash: 0, card: 0, pine: 0, upi: 0, voucher: 0 };
    for (const b of list) { const v = Math.max(0, net(b)); left[r.weighted(['cash', 'card', 'pine', 'upi', 'voucher'] as const, (k) => ({ cash: 15, card: 14, pine: 26, upi: 42, voucher: 3 })[k])] += v; }
    const old = day <= plus(TODAY, -4), status = old ? (r.chance(0.94) ? 'Verified' : 'Sales Reconciled') : day <= plus(TODAY, -2) ? (r.chance(0.6) ? 'Sales Reconciled' : 'Correction Required') : 'Submitted';
    const opening = cash.get(s.name)!, spent = r.chance(0.35) ? r.int(2, 12) * 50 : 0, deposit = left.cash + opening - spent > 25000 ? Math.floor((left.cash + opening - spent - 5000) / 1000) * 1000 : 0, off = r.chance(0.05) ? r.pick([-50, 20, -100]) : 0, closing = opening + left.cash - spent - deposit + off;
    cash.set(s.name, closing);
    const mis = status !== 'Submitted' ? gross : null, yes = (v: number) => (status === 'Verified' && v > 0 ? 'yes' : null), boss = 'Aarti Shelar';
    eods.push({
      id: `eod-${s.name.toLowerCase()}-${day}`, store_id: s.name.toLowerCase(), store_name: `Ritvaa - ${s.name}`, region: 'West', business_date: day, manager_name: boss, gross_sales: gross, transaction_count: list.length, sales_confirmed: true, final_confirmed: true,
      collection_cash: left.cash, collection_card: left.card, collection_pine_labs: left.pine, collection_icici_pos: 0, collection_upi: left.upi, collection_voucher: left.voucher, collection_credit_note: 0, collection_other: 0, collection_other_remark: null, collection_difference: 0, collection_difference_reason: null,
      opening_cash: opening, approved_cash_expenses: spent, cash_expense_remark: spent ? r.pick(['Tea and water', 'Courier charges', 'Cleaning material', 'Stationery']) : null, cash_deposited: deposit, actual_closing_cash: closing, cash_difference: off, cash_difference_reason: off ? 'Small change shortage' : null, additional_remarks: r.chance(0.12) ? r.pick(['Good weekend footfall', 'Two bridal enquiries for next week', 'Display changed to the Utsav collection']) : null,
      eod_status: status, finance_status: status === 'Verified' ? 'Verified' : null, correction_note: status === 'Correction Required' ? 'UPI total does not match the bank message, please check' : null, correction_stage: status === 'Correction Required' ? 'MIS' : null, correction_by: status === 'Correction Required' ? 'MIS Team' : null, correction_at: status === 'Correction Required' ? `${plus(day, 1)}T12:10:00` : null,
      mis_system_sales: mis, mis_remark: null, mis_by: mis === null ? null : 'MIS Team', mis_at: mis === null ? null : `${plus(day, 1)}T11:30:00`, acc_upi: yes(left.upi), acc_card: yes(left.card), acc_pine_labs: yes(left.pine), acc_icici_pos: null, acc_cash_deposit: yes(deposit), acc_remark: null, acc_by: status === 'Verified' ? 'Accounts Team' : null, acc_at: status === 'Verified' ? `${plus(day, 2)}T15:00:00` : null,
      submitted_at: `${day}T21:${String(r.int(5, 55)).padStart(2, '0')}:00`, documents: [{ id: `d-${s.name}-${day}`, name: `Settlement_${s.name}_${day}.pdf`, size: r.int(90, 420) * 1024, type: 'application/pdf', link: null, stored: false }],
    });
  }
}
export const eodAnswer = () => ({ ok: true, reports: [...eods].reverse() });

// ---- stock changes ----
const REASONS = ['Given to customer on approval', 'Sent to head office', 'Sent for repair', 'Damaged', 'Display piece', 'Billing done next day', 'Wrong SKU billed', 'Stock count mistake', 'Transferred to another store', 'Other'];
export interface Mark { day: string; sku: string; qty: number; reason: string; note: string | null; marked_by: string; marked_at: string; times: number }
export const marks = new Map<string, Mark>();
{ const r = rng(12); for (const d of storeDays) for (const m of d.moves.values()) if (m.missing && d.day < plus(TODAY, -3)) marks.set(`${d.day}|${m.sku}`, { day: d.day, sku: m.sku, qty: 1, reason: r.pick(REASONS.slice(0, 6)), note: null, marked_by: 'store.manager', marked_at: `${plus(d.day, 1)} 11:20`, times: 1 }); }
const dm = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const pc = (n: number) => `${n} ${n === 1 ? 'pc' : 'pcs'}`;

export function changesAnswer() {
  const r = rng(909);
  const days = storeDays.map(({ day, moves, before, after }, i) => {
    const list = bills.filter((b) => b.day === day), skus: Record<string, unknown>[] = [], sums = { sold: 0, value: 0, ret: 0, eod: 0, inn: 0, inV: 0, out: 0, outV: 0, short: 0, shortV: 0, open: 0, openV: 0, wrong: 0 }, slip = r.chance(0.1);
    const all = new Set([...moves.keys(), ...list.flatMap((b) => b.lines.map((l) => l.p.sku))]);
    let slipped = false;
    for (const sku of all) {
      const p = bySku.get(sku)!, mine = list.flatMap((b) => b.lines.filter((l) => l.p.sku === sku).map((l) => ({ b, l }))), s = mine.filter((x) => !x.l.ret).reduce((t, x) => t + x.l.qty, 0), back = mine.filter((x) => x.l.ret).reduce((t, x) => t + x.l.qty, 0), value = mine.filter((x) => !x.l.ret).reduce((t, x) => t + x.l.net, 0);
      const m = moves.get(sku), change = m?.change ?? 0, gap = m?.missing ?? 0, mark = marks.get(`${day}|${sku}`) ?? null, miss = slip && !slipped && s > 0; if (miss) slipped = true;
      const eod = miss ? 0 : s, ok = s || eod ? eod === s : null;
      sums.sold += s; sums.value += value; sums.ret += back; sums.eod += eod; if (ok === false) sums.wrong++;
      if (change > 0) { sums.inn += change; sums.inV += change * p.price; } else if (change < 0) { sums.out -= change; sums.outV -= change * p.price; }
      if (gap) { sums.short += gap; sums.shortV += gap * p.price; if (!mark) { sums.open += gap; sums.openV += gap * p.price; } }
      skus.push({ sku, name: p.name, category: p.category, collection: p.collection, vendor: p.vendor, price: p.price, eod, eod_mrp: eod ? p.price : null, mis_match: eod ? 'yes' : null, sold: s, returned: back, sold_value: value, bills: mine.map((x) => x.b.id),
        eod_check: ok === null ? '—' : ok ? 'Matches' : 'In report, not in EOD', eod_ok: ok, before: m?.before ?? null, after: m?.after ?? null, change, value_change: change * p.price, kind: change > 0 ? 'in' : 'out', w_sold: s, w_returned: back, expected: back - s,
        stock_check: gap ? (mark ? `Missing — ${mark.reason}` : 'Missing — stock fell more than sold') : s ? (m && m.refill ? 'Sold, stock refilled the same day' : 'Sold — out of stock correctly') : back ? 'Return back in stock' : 'Restocked', stock_ok: gap ? !!mark : true, missing: gap, mark });
    }
    skus.sort((a, b) => Number(a.eod_ok !== false && a.stock_ok !== false) - Number(b.eod_ok !== false && b.stock_ok !== false) || (b.sold as number) - (a.sold as number));
    const last = i === 0, e = last ? 'wait' : sums.wrong ? 'bad' : 'ok', st = sums.open ? 'bad' : 'ok', moved = `${pc(sums.inn)} added · ${pc(sums.out)} removed`;
    return {
      day, status: e === 'bad' || st === 'bad' ? 'bad' : last ? 'wait' : 'ok', eod_state: e, eod_text: last ? `Waiting for the MIS check · EOD ${sums.eod} pcs` : sums.wrong ? `${sums.wrong} SKU not matching · EOD ${sums.eod} vs report ${sums.sold} pcs` : `Matches · ${sums.eod} pcs`,
      stock_state: st, stock_text: sums.open ? `${pc(sums.open)} missing, no reason marked · ${moved}` : sums.short ? `${pc(sums.short)} missing — reason marked · ${moved}` : `Stock matches · ${moved}`, sold_pcs: sums.sold, sold_value: sums.value, sold_source: 'report', returned_pcs: sums.ret, eod_pcs: sums.eod, bill_pcs: sums.sold,
      restock_pcs: sums.inn, restock_value: sums.inV, out_pcs: sums.out, out_value: sums.outV, short_pcs: sums.short, short_value: sums.shortV, open_missing_pcs: sums.open, open_missing_value: sums.openV,
      stock: { from_day: plus(day, -1), window: [day], prev_file: 'Store.xlsx', prev_time: `${plus(day, -1)} 21:40`, curr_file: 'Store.xlsx', curr_time: `${day} 21:35`, during_hours: false, pieces_before: before, pieces_after: after, new_skus: 0 }, report_in: true,
      eod_reports: eods.filter((x) => x.business_date === day).map((x) => ({ eod_id: x.id, store_name: x.store_name, eod_status: x.eod_status, products_count: 1, products_total: 1, products_difference: 0, products_difference_reason: null, mis_stock_remark: null })), skus,
    };
  });
  const [a, b] = storeDays;
  return { days, snapshots: [{ slot: 'today', file_name: 'Store.xlsx', file_time: `${TODAY} 09:05`, day: a.day, pieces: a.after, note: null }, { slot: 'yesterday', file_name: 'Store.xlsx', file_time: `${b.day} 09:05`, day: b.day, pieces: b.after, note: null }], eod_ok: true, eod_error: null, eod_table: true, report_last: TODAY, eod_first: FROM, missing_reasons: REASONS };
}

export function monthsAnswer() {
  const price = (sku: string) => bySku.get(sku)!;
  return { months: ['2026-12', '2026-11'].map((ym) => {
    const open = openings.get(ym)!, first = `${ym}-01`, list = storeDays.filter((d) => d.day.startsWith(ym) && d.day > first).reverse(), per = new Map<string, { sku: string; open: number; in: number; out: number; in_value: number; out_value: number }>();
    for (const p of products) per.set(p.sku, { sku: p.sku, open: open.get(p.sku) ?? 0, in: 0, out: 0, in_value: 0, out_value: 0 });
    const days = list.map((d) => { const x = { day: d.day, from_day: plus(d.day, -1), in_pcs: 0, in_value: 0, out_pcs: 0, out_value: 0, pieces_after: d.after, new_skus: 0, gone_skus: 0, file: 'Store.xlsx' }; for (const m of d.moves.values()) { const q = per.get(m.sku)!, v = Math.abs(m.change) * price(m.sku).price; if (m.change > 0) { q.in += m.change; q.in_value += v; x.in_pcs += m.change; x.in_value += v; } else if (m.change < 0) { q.out -= m.change; q.out_value += v; x.out_pcs -= m.change; x.out_value += v; } } return x; });
    const rows = [...per.values()].map((x) => ({ ...x, close: x.open + x.in - x.out, name: price(x.sku).name, category: price(x.sku).category, collection: price(x.sku).collection })), sum = (k: 'open' | 'close', w: 'price' | 'cost' | null) => rows.reduce((t, x) => t + x[k] * (w ? price(x.sku)[w] : 1), 0), moved = rows.filter((x) => x.in || x.out).sort((a, b) => b.in + b.out - a.in - a.out);
    const total = (k: 'in' | 'out' | 'in_value' | 'out_value') => moved.reduce((t, x) => t + x[k], 0);
    return { month: first, current: ym === '2026-12', open: { day: first, exact: true, note: null, skus: rows.filter((x) => x.open > 0).length, pieces: sum('open', null), value: sum('open', 'price'), cost_value: sum('open', 'cost'), saved_at: `${first} 09:05` }, close: { day: list[list.length - 1].day, skus: rows.filter((x) => x.close > 0).length, pieces: sum('close', null), value: sum('close', 'price'), cost_value: sum('close', 'cost') }, moves: { in_pcs: total('in'), in_value: total('in_value'), out_pcs: total('out'), out_value: total('out_value'), skus_changed: moved.length, new_skus: 0, gone_skus: 0 }, days, skus: moved };
  }) };
}
