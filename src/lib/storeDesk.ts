// ---------------------------------------------------------------------------
//  StoreDesk (the store app) — customer feedback + EOD reports, read from the
//  StoreDesk database by the dashboard server (/api/storeDesk/*, read-only).
// ---------------------------------------------------------------------------

export interface FeedbackRow {
  id: string;
  store_name: string;
  business_date: string;
  customer_name: string | null;
  customer_phone: string | null;
  customer_source: string | null;
  customer_gender: string | null;
  customer_age: string | null;
  smartgold_explained: string | null;
  collection_shown: string | null;
  tryon_demo: string | null;
  looking_for: string | null;
  collection_browsed: string | null;
  browsing_occasion: string | null;
  made_purchase: string | null;
  liked_reason: string | null;
  not_purchase_reason: string | null;
  submitted_at: string | null;
}

export type FeedbackField = keyof Pick<FeedbackRow,
  'customer_source' | 'customer_gender' | 'customer_age' | 'looking_for' | 'collection_browsed' | 'browsing_occasion' |
  'made_purchase' | 'liked_reason' | 'not_purchase_reason' | 'smartgold_explained' | 'collection_shown' | 'tryon_demo'>;

// ---- answer labels, exactly as in StoreDesk's form (src/data/formConfig.ts) ----
const plain = (list: string[]) => Object.fromEntries(list.map((v) => [v.toLowerCase().replace(/\s+/g, '_'), v]));
const ageKey = (v: string) => v.toLowerCase().replace(/[–+\s]/g, (m) => (m === '–' ? '_' : m === '+' ? 'p' : '_'));
const LABELS: Partial<Record<FeedbackField, Record<string, string>>> = {
  customer_source: plain(['Instagram', 'Facebook', 'Google', 'Website', 'Walk-in', 'Referral', 'Existing Customer', 'Advertisement', 'Influencer', 'WhatsApp', 'Other']),
  customer_gender: plain(['Male', 'Female', 'Other', 'Prefer not to say']),
  customer_age: Object.fromEntries(['Below 18', '18–25', '26–35', '36–45', '46–55', '56+'].map((v) => [ageKey(v), v])),
  smartgold_explained: plain(['Yes', 'No', 'Partially', 'Not Applicable']),
  collection_shown: plain(['Yes', 'No', 'Partially', 'Not Applicable']),
  tryon_demo: plain(['Yes', 'No', 'Not Applicable']),
  looking_for: plain(['Ring', 'Necklace', 'Earrings', 'Bracelet', 'Bangle', 'Mangalsutra', 'Pendant', 'Chain', 'Diamond Jewellery', 'Gold Jewellery', 'Bridal Jewellery', 'Other']),
  collection_browsed: plain(['Saubhagya', 'Kangana', 'Utsav', 'Khoobsurat', 'Karigari', 'Other']),
  browsing_occasion: plain(['Wedding / Bridal', 'Festival', 'Anniversary', 'Birthday', 'Engagement', 'Gifting', 'Daily Wear', 'Investment', 'Just Browsing', 'Other']),
  made_purchase: { yes: 'Purchased', no: "Didn't buy" },
  liked_reason: plain(['Design', 'Price', 'Collection', 'Quality', 'Product Finish', 'Brand', 'Offer', 'Staff Explanation', 'SmartGold', 'Try-On Experience', 'Other']),
  not_purchase_reason: plain(['Price was high', 'Product out of budget', 'Did not like the design', 'Wanted to compare with other brands', 'Was only browsing',
    'Not ready to purchase', 'Decision maker was not present', 'Product unavailable', 'Wanted a different product', 'Offer/price concern', 'Other']),
};
/** "walk_in" → "Walk In" (StoreDesk's prettify), or the form's own label when known */
export function answerLabel(field: FeedbackField, v: string | null | undefined): string {
  if (!v) return '—';
  const known = LABELS[field]?.[v] ?? LABELS[field]?.[v.toLowerCase()];
  if (known) return known;
  return v.split('_').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}
/** Order of the answers in the form (for age groups etc.) */
export function answerOrder(field: FeedbackField): string[] {
  return Object.keys(LABELS[field] ?? {});
}

let fbCache: Promise<{ ok: boolean; rows: FeedbackRow[]; error?: string }> | null = null;
export function loadFeedback(force = false) {
  if (fbCache && !force) return fbCache;
  fbCache = fetch('/api/storeDesk/feedback', { credentials: 'same-origin', cache: 'no-store' })
    .then(async (r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); });
  fbCache.catch(() => { fbCache = null; });
  return fbCache;
}

// ---------------------------------------------------------------------------
//  EOD reports
// ---------------------------------------------------------------------------
export interface EodDoc { id: string; name: string; size: number; type: string; link: string | null; stored: boolean }
export interface EodRow {
  id: string; store_id: string | null; store_name: string; region: string | null; business_date: string;
  manager_name: string | null;
  gross_sales: number; transaction_count: number; sales_confirmed: boolean | null; final_confirmed: boolean | null;
  collection_cash: number; collection_card: number; collection_pine_labs: number; collection_icici_pos: number; collection_upi: number;
  collection_voucher: number; collection_credit_note: number; collection_other: number; collection_other_remark: string | null;
  collection_difference: number; collection_difference_reason: string | null;
  opening_cash: number; approved_cash_expenses: number; cash_expense_remark: string | null; cash_deposited: number;
  actual_closing_cash: number; cash_difference: number; cash_difference_reason: string | null;
  additional_remarks: string | null;
  eod_status: string; finance_status: string | null;
  correction_note: string | null; correction_stage: string | null; correction_by: string | null; correction_at: string | null;
  mis_system_sales: number | null; mis_remark: string | null; mis_by: string | null; mis_at: string | null;
  acc_upi: string | null; acc_card: string | null; acc_pine_labs: string | null; acc_icici_pos: string | null; acc_cash_deposit: string | null;
  acc_remark: string | null; acc_by: string | null; acc_at: string | null;
  submitted_at: string | null;
  documents: EodDoc[];
}

let eodCache: Promise<{ ok: boolean; reports: EodRow[]; error?: string }> | null = null;
export function loadEod(force = false) {
  if (eodCache && !force) return eodCache;
  eodCache = fetch('/api/storeDesk/eod', { credentials: 'same-origin', cache: 'no-store' })
    .then(async (r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
    .then((d) => ({ ...d, reports: (d.reports ?? []).map(normEod) }));
  eodCache.catch(() => { eodCache = null; });
  return eodCache;
}
const N = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0);
function normEod(r: EodRow): EodRow {
  const out = { ...r } as Record<string, unknown>;
  for (const k of ['gross_sales', 'transaction_count', 'collection_cash', 'collection_card', 'collection_pine_labs', 'collection_icici_pos', 'collection_upi',
    'collection_voucher', 'collection_credit_note', 'collection_other', 'collection_difference', 'opening_cash', 'approved_cash_expenses',
    'cash_deposited', 'actual_closing_cash', 'cash_difference']) out[k] = N(out[k]);
  out.eod_status = r.eod_status || 'Submitted';
  out.documents = r.documents ?? [];
  return out as unknown as EodRow;
}

export const PAYMENT_MODES: { key: keyof EodRow; label: string; bank?: keyof EodRow }[] = [
  { key: 'collection_cash', label: 'Cash' },
  { key: 'collection_card', label: 'Card', bank: 'acc_card' },
  { key: 'collection_pine_labs', label: 'Pine Labs POS', bank: 'acc_pine_labs' },
  { key: 'collection_icici_pos', label: 'ICICI Bank POS', bank: 'acc_icici_pos' },
  { key: 'collection_upi', label: 'UPI', bank: 'acc_upi' },
  { key: 'collection_voucher', label: 'Voucher' },
  { key: 'collection_credit_note', label: 'Credit Note' },
  { key: 'collection_other', label: 'Other' },
];
export const totalCollection = (r: EodRow) => PAYMENT_MODES.reduce((s, m) => s + N(r[m.key]), 0);
/** Same formula as StoreDesk: opening + cash sales − approved expenses − cash deposited */
export const expectedClosing = (r: EodRow) => r.opening_cash + r.collection_cash - r.approved_cash_expenses - r.cash_deposited;

/** Bank checks Accounts has to tick (only modes with an amount), as in StoreDesk */
export function bankItems(r: EodRow): { label: string; amount: number; ok: boolean }[] {
  const items: { label: string; amount: number; ok: boolean }[] = [];
  for (const m of PAYMENT_MODES) if (m.bank && N(r[m.key]) > 0) items.push({ label: m.label, amount: N(r[m.key]), ok: r[m.bank] === 'yes' });
  if (r.cash_deposited > 0) items.push({ label: 'Cash Deposited', amount: r.cash_deposited, ok: r.acc_cash_deposit === 'yes' });
  return items;
}

export type ReconStep = 'done' | 'active' | 'todo' | 'flag';
/** Submitted → Sales Reconciled (MIS) → Verified (Accounts), as in StoreDesk */
export function reconSteps(r: EodRow): { mis: ReconStep; acc: ReconStep; label: string; tone: 'good' | 'warn' | 'bad' | 'info' } {
  const s = r.eod_status;
  const flagged = s === 'Correction Required';
  const misDone = s === 'Sales Reconciled' || s === 'Verified';
  const accDone = s === 'Verified';
  const mis: ReconStep = misDone ? 'done' : flagged && r.correction_stage !== 'accounts' ? 'flag' : s === 'Submitted' ? 'active' : 'todo';
  const acc: ReconStep = accDone ? 'done' : flagged && r.correction_stage === 'accounts' ? 'flag' : s === 'Sales Reconciled' ? 'active' : 'todo';
  const label = accDone ? 'Verified' : s === 'Sales Reconciled' ? 'Waiting for Accounts' : flagged ? `Correction required (${r.correction_stage === 'accounts' ? 'Accounts' : 'MIS'})`
    : s === 'Rejected' ? 'Rejected' : 'Waiting for MIS';
  const tone = accDone ? 'good' : flagged || s === 'Rejected' ? 'bad' : s === 'Sales Reconciled' ? 'info' : 'warn';
  return { mis, acc, label, tone };
}
