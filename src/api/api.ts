/**
 * The dashboard's REST API, answered inside the browser so the site can be hosted as static files.
 * Same paths and the same JSON as the FastAPI + PostgreSQL backend it was built for.
 */
import { bySku, products } from './catalog';
import { TODAY, daysOf, plus } from './clock';
import { cartsAnswer, imagesAnswer, linesAnswer, mailsAnswer, monthlyAnswer, ordersAnswer, saleAnswer, workbook } from './online';
import { rivalsAnswer } from './rivals';
import { bills } from './sales';
import { rng } from './random';
import { level, stockAnswer } from './stock';
import { billsAnswer, changesAnswer, eodAnswer, feedbackAnswer, marks, monthsAnswer, storeAnswer, storeTeamAnswer } from './store';
import { statusAnswer, detailsAnswer, tasksAnswer } from './office';

type Body = Record<string, unknown>;
const once = <T,>(f: () => T) => { let v: { x: T } | null = null; return () => (v ??= { x: f() }).x; };
const stamp = () => new Date().toISOString();
let signedIn = true;
const user = { username: 'admin', role: 'developer' };

const reviews: Body[] = [];
let templates = [
  { id: 1, name: 'Cart reminder', body: 'Hi {name}, you left {products} in your cart at Ritvaa. Shall we keep it for you? {link}' },
  { id: 2, name: 'Festive offer', body: 'Hi {name}, your {products} is waiting. Order today and get free gift wrapping: {link}' },
  { id: 3, name: 'Need help?', body: 'Hello {name}, can we help you with size or delivery for {products}? Reply here and our team will call you.' },
];
const people = [['admin', 'developer', 'Owner'], ['meera.crm', 'user', 'CRM team'], ['stock.desk', 'stock', 'Inventory team'], ['online.team', 'online', 'Website team'], ['sales.view', 'sales', 'Sales reports'], ['cart.followup', 'carts', 'Cart follow-up']];
let users = people.map(([username, role, note], i) => ({ username, role, active: true, note, created_at: `2026-0${5 + (i % 4)}-12T10:00:00`, created_by: 'admin', last_login: `${plus(TODAY, -(i % 3))}T${String(9 + i).padStart(2, '0')}:1${i}:00`, login_count: 214 - i * 31, password_changed_at: '2026-09-02T10:00:00', online: i < 2 ? 1 : 0 }));
const activity = once(() => {
  const r = rng(60), PAGES = ['Overview', 'Products (online + store)', 'Map', 'Abandoned Cart', 'Stock Analysis', 'Vendor', 'Calendar', 'Alerts', 'Teams', 'Product Status', 'Smart Pricing', 'Competitor'], out: Body[] = [];
  for (const day of daysOf(plus(TODAY, -20), TODAY)) for (const [name] of people) {
    if (r.chance(0.3)) continue;
    let m = r.int(9, 12) * 60 + r.int(0, 59);
    const add = (action: string, detail = '') => { m += r.int(1, 16); if (day === TODAY && m > 18 * 60 + 30) return; out.push({ at: `${day}T${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00`, username: name, action, detail, ip: `192.0.2.${10 + people.findIndex((x) => x[0] === name)}`, user_agent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/143.0' }); };
    add('login'); for (let k = r.int(3, 9); k > 0; k--) add('page_view', r.pick(PAGES)); if (r.chance(0.4)) add('export', 'Excel downloaded'); if (r.chance(0.5)) add('logout');
  }
  return out.sort((a, b) => String(b.at).localeCompare(String(a.at)));
});
const log = (action: string, detail: string) => { if (action === 'page_view' || action === 'export' || action === 'login' || action === 'logout') activity().unshift({ at: stamp(), username: user.username, action, detail, ip: '192.0.2.10', user_agent: navigator.userAgent }); };

const picture = (src: string, px: number) => new Promise<string | null>((ok) => {
  const im = new Image();
  im.onload = () => { const c = document.createElement('canvas'), s = Math.min(px, im.naturalWidth || px); c.width = c.height = s; const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, s, s); g.drawImage(im, 0, 0, s, s); ok(c.toDataURL('image/jpeg', 0.86)); };
  im.onerror = () => ok(null); im.src = src;
});

const mails = once(mailsAnswer), mailMeta = () => ({ ...mails().meta, checked_at: stamp() });
const GET: Record<string, () => unknown> = {
  '/api/health': () => ({ status: 'ok' }),
  '/api/orders': once(ordersAnswer), '/api/product-lines': once(linesAnswer), '/api/sku-images': once(imagesAnswer), '/api/mailDesk': () => ({ ...mails(), meta: mailMeta() }), '/api/mailDesk/version': () => mailMeta(),
  '/api/stock': once(stockAnswer), '/api/base-prices': once(() => ({ prices: Object.fromEntries(products.map((p) => [p.sku, p.cost])), files: 'Base_Price.xlsx', loaded_at: `${TODAY}T09:15:00` })),
  '/api/store/data': once(storeAnswer), '/api/store/orders-summary': once(billsAnswer), '/api/abandoned': once(cartsAnswer), '/api/competitors': once(rivalsAnswer), '/api/product-status': once(statusAnswer), '/api/product-status/details': once(detailsAnswer),
  '/api/alerts/reviews': () => ({ items: reviews }), '/api/storeDesk/feedback': once(feedbackAnswer), '/api/teams/store': once(storeTeamAnswer), '/api/teams/ho': once(tasksAnswer), '/api/storeDesk/eod': once(eodAnswer), '/api/sale/black-friday': once(saleAnswer),
  '/api/reports/monthly-sold': once(() => monthlyAnswer(bills.flatMap((b) => b.lines.map((l) => ({ sku: l.p.sku, day: b.day, q: l.ret ? -l.qty : l.qty }))))),
  '/api/reports/sku-workbook': once(() => ({ file: 'SKU_Report.xlsx', products: workbook() })), '/api/reports/sku-workbook/table': once(() => ({ file: 'SKU_Report.xlsx', columns: ['Product', 'SKU', 'Rank', 'Units'], sku_col: 1, name_col: 0, rows: workbook().map((p) => ({ sku: p.sku, vendor: p.vendor, cells: [p.name, p.sku, String(p.rank), String(p.units)] })) })),
  '/api/store/stock-changes': changesAnswer, '/api/store/stock-months': once(monthsAnswer), '/api/wa-templates': () => ({ items: templates }), '/api/admin/users': () => users,
};

async function answer(path: string, q: URLSearchParams, method: string, body: Body): Promise<{ status?: number; data: unknown }> {
  if (path === '/api/auth/me') return signedIn ? { data: { user } } : { status: 401, data: { detail: 'Not signed in' } };
  if (path === '/api/auth/login') { signedIn = true; log('login', ''); return { data: { user } }; }
  if (path === '/api/auth/logout') { signedIn = false; log('logout', ''); return { data: { ok: true } }; }
  if (path === '/api/auth/change-password') return { data: { ok: true } };
  if (path === '/api/activity') { log(String(body.action), String(body.detail ?? '')); return { data: { ok: true } }; }
  if (path === '/api/stock/history') {
    const l = level.get(String(q.get('sku')).toUpperCase()), r = rng([...String(q.get('sku'))].reduce((t, c) => t * 31 + c.charCodeAt(0), 7));
    if (!l) return { data: [] };
    let { ho, store, central } = l;
    const out = [...daysOf(plus(TODAY, -45), TODAY)].reverse().map((day) => { const x = { day, ho, store, central: l.central ? central : null }; ho = Math.max(0, ho + (r.chance(0.22) ? 1 : r.chance(0.04) ? -r.int(1, 4) : 0)); store = Math.max(0, store + (r.chance(0.1) ? 1 : r.chance(0.03) ? -1 : 0)); central = Math.max(0, central + (r.chance(0.05) ? 1 : 0)); return x; });
    return { data: out.reverse() };
  }
  if (path === '/api/alerts/review') { const i = reviews.findIndex((x) => x.order_no === body.order_no); if (i >= 0) reviews.splice(i, 1); if (body.action !== 'clear') reviews.push({ order_no: body.order_no, action: body.action, note: body.note || null, level: body.level ?? null, reviewed_by: user.username, reviewed_at: stamp() }); return { data: { items: [...reviews] } }; }
  if (path === '/api/wa-templates' && method === 'POST') {
    if (body.delete) templates = templates.filter((t) => t.id !== Number(body.id));
    else if (body.id) templates = templates.map((t) => (t.id === Number(body.id) ? { ...t, name: String(body.name), body: String(body.body) } : t));
    else templates = [...templates, { id: Math.max(0, ...templates.map((t) => t.id)) + 1, name: String(body.name), body: String(body.body) }];
    return { data: { items: templates } };
  }
  if (path === '/api/store/stock-missing') { marks.set(`${body.day}|${body.sku}`, { day: String(body.day), sku: String(body.sku), qty: Number(body.qty) || 1, reason: String(body.reason), note: body.note ? String(body.note) : null, marked_by: user.username, marked_at: stamp().slice(0, 16).replace('T', ' '), times: 1 }); return { data: { ok: true } }; }
  if (path === '/api/reports/photos') { const photos: Record<string, string> = {}; await Promise.all(Object.keys((body.skus as object) ?? {}).map(async (sku) => { const p = bySku.get(sku.toUpperCase()), u = p && (await picture(p.image, Number(body.px) || 520)); if (u) photos[sku] = u; })); return { data: { photos } }; }
  if (path === '/api/admin/users' && method === 'POST') { if (users.some((u) => u.username === body.username)) return { status: 409, data: { detail: 'This username already exists' } }; users = [...users, { username: String(body.username), role: String(body.role ?? 'user'), active: true, note: String(body.note ?? ''), created_at: stamp(), created_by: user.username, last_login: '', login_count: 0, password_changed_at: stamp(), online: 0 }]; return { data: { ok: true } }; }
  if (path.startsWith('/api/admin/users/')) { const name = decodeURIComponent(path.split('/')[4]); if (method === 'DELETE') users = users.filter((u) => u.username !== name); else if (method === 'PATCH') users = users.map((u) => (u.username === name ? { ...u, ...body } : u)); return { data: { ok: true } }; }
  if (path === '/api/admin/activity') {
    const text = (q.get('q') ?? q.get('search') ?? '').toLowerCase(), who = q.get('username') ?? q.get('user') ?? '', act = q.get('action') ?? '', from = q.get('start') ?? q.get('from') ?? '', to = q.get('end') ?? q.get('to') ?? '';
    const all = activity().filter((x) => (!who || x.username === who) && (!act || x.action === act) && (!from || String(x.at).slice(0, 10) >= from) && (!to || String(x.at).slice(0, 10) <= to) && (!text || `${x.username} ${x.action} ${x.detail}`.toLowerCase().includes(text))), off = Number(q.get('offset') ?? 0), n = Number(q.get('limit') ?? 200);
    return { data: { rows: all.slice(off, off + n), total: all.length, summary: { logins_today: activity().filter((x) => x.action === 'login' && String(x.at).startsWith(TODAY)).length, failed_today: 0, active_users_7d: users.length } } };
  }
  const f = GET[path];
  return f ? { data: f() } : { status: 404, data: { detail: 'Not found' } };
}

const network = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, url = new URL(raw, location.origin);
  if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) return network(input, init);
  await new Promise((r) => setTimeout(r, 40));
  let body: Body = {};
  try { body = init?.body ? JSON.parse(String(init.body)) : {}; } catch { /* no JSON */ }
  const { status = 200, data } = await answer(url.pathname, url.searchParams, (init?.method ?? 'GET').toUpperCase(), body);
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
};
