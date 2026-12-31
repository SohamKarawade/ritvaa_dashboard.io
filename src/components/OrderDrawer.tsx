import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, ExternalLink, ImageOff, Package, User, Truck, Receipt, MailCheck } from 'lucide-react';
import { MailState, MailTimeline, orderMailFacts, useOrderMails } from '@/components/MailTimeline';
import { getOrderById, getOrderProducts, ritvaaSearchUrl, shopifyImage } from '@/lib/analytics';
import { SaleTag } from '@/components/SaleTag';
import { ZoomImg } from '@/components/ZoomImg';

// Whole rupees without decimals, otherwise always 2 decimals (₹25,758.90).
export const inr = (v: number) => {
  const a = Math.round(Math.abs(v) * 100) / 100;
  const digits = Number.isInteger(a) ? 0 : 2;
  return `${v < 0 ? '-' : ''}₹${a.toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
};
export const niceDate = (d?: string | null) => {
  if (!d) return '';
  const x = new Date(d.length <= 10 ? d + 'T00:00:00' : d);
  return isNaN(x.getTime()) ? d : x.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};
/** "3 days" from the order date to a later date ('' when either is missing). */
export const daysBetween = (from?: string | null, to?: string | null) => {
  if (!from || !to) return '';
  const a = new Date(from.slice(0, 10) + 'T00:00:00').getTime(), b = new Date(to.slice(0, 10) + 'T00:00:00').getTime();
  if (isNaN(a) || isNaN(b)) return '';
  const n = Math.round((b - a) / 86_400_000);
  return n >= 0 && n < 180 ? `${n} day${n === 1 ? '' : 's'}` : '';
};

export const STATUS: Record<string, { label: string; cls: string }> = {
  placed: { label: 'Placed', cls: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300' },
  pending: { label: 'Pending', cls: 'bg-slate-500/15 text-slate-600 dark:text-slate-300' },
  confirmed: { label: 'Confirmed', cls: 'bg-blue-500/15 text-blue-600 dark:text-blue-300' },
  in_transit: { label: 'In Transit', cls: 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-300' },
  delivered: { label: 'Delivered', cls: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300' },
  rto: { label: 'RTO', cls: 'bg-amber-500/15 text-amber-600 dark:text-amber-300' },
  cancelled: { label: 'Cancelled', cls: 'bg-rose-500/15 text-rose-600 dark:text-rose-300' },
  returned: { label: 'Returned', cls: 'bg-pink-500/15 text-pink-600 dark:text-pink-300' },
};

export function lineStatusCls(s: string): string {
  const v = s.toLowerCase();
  if (v.includes('cancel')) return STATUS.cancelled.cls;
  if (v.includes('rto') || v.includes('return')) return STATUS.rto.cls;
  if (v.includes('deliver')) return STATUS.delivered.cls;
  if (v.includes('ship') || v.includes('transit')) return STATUS.in_transit.cls;
  return STATUS.pending.cls;
}

/** Right-hand panel with everything about one online order. */
export function OrderDrawer({ orderId, onClose }: { orderId: string; onClose: () => void }) {
  const order = useMemo(() => getOrderById(orderId), [orderId]);
  const products = useMemo(() => getOrderProducts(orderId), [orderId]);
  const [broken, setBroken] = useState<Set<string>>(new Set());
  const { mails, loading: mailsLoading, available: mailsAvailable } = useOrderMails(orderId);
  const facts = useMemo(() => orderMailFacts(mails), [mails]);
  const when = (dt: Date | null) => (dt ? niceDate(dt.toISOString()) : '');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (!order) return null;
  const d = order.details;
  const st = STATUS[order.status] ?? STATUS.pending;
  const productsTotal = products.reduce((s, p) => s + p.amount, 0);
  const units = products.reduce((s, p) => s + p.qty, 0) || d?.quantity || 0;
  const corrected = products.some((p) => Math.abs(p.amount - p.amountInExcel) >= 1);

  return createPortal(
    <>
      <div className="fixed inset-0 z-[80] bg-black/40 backdrop-blur-[2px] animate-fade-in" onClick={onClose} />
      <aside
        role="dialog"
        aria-label={`Order ${order.id}`}
        className="fixed right-0 top-0 z-[90] h-full w-[620px] max-w-[100vw] flex flex-col bg-white dark:bg-slate-900 border-l border-ink-200 dark:border-white/10 shadow-2xl animate-fade-in"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-6 py-5 border-b border-ink-200 dark:border-white/10">
          <div className="min-w-0">
            <p className="text-xs font-medium text-ink-500 dark:text-white/50">Online order</p>
            <h2 className="mt-1 text-2xl font-bold text-ink-900 dark:text-white break-all">{order.id}</h2>
            <div className="mt-3 flex flex-wrap gap-1.5">
              <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${st.cls}`}>{st.label}</span>
              <span className="rounded-full px-2.5 py-1 text-xs font-medium bg-ink-100 dark:bg-white/10 text-ink-700 dark:text-white/80">{order.channel}</span>
              <span className="rounded-full px-2.5 py-1 text-xs font-medium bg-ink-100 dark:bg-white/10 text-ink-700 dark:text-white/80">{order.paymentMode}</span>
              {d?.customerType && (
                <span className="rounded-full px-2.5 py-1 text-xs font-medium bg-brand-500/15 text-brand-600 dark:text-brand-300">{d.customerType} customer</span>
              )}
            </div>
          </div>
          <button
            onClick={onClose}
            className="shrink-0 rounded-full border border-ink-200 dark:border-white/15 p-2 text-ink-500 dark:text-white/60 hover:bg-ink-100 dark:hover:bg-white/10"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          <Section icon={<Receipt className="h-4 w-4" />} title="Order">
            <Field label="Date" value={niceDate(order.date)} />
            <Field label="Order value" value={`${inr(order.value)} · ${units} ${units === 1 ? 'unit' : 'units'}`} strong />
            <Field label="Channel" value={order.channel} />
            <Field label="Payment" value={`${order.paymentMode}${d?.orderType && d.orderType !== order.paymentMode ? ` (${d.orderType})` : ''}`} />
            <Field label="Status" value={st.label} />
            <Field label="Status in sheet" value={[d?.finalStatus, d?.omsStatus].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(' · ')} />
            <Field label="Discount" value={d?.discount ? inr(d.discount) : ''} />
            <Field label="Tax" value={d?.tax ? inr(d.tax) : ''} />
            <Field label="Shipping" value={d?.shipping ? inr(d.shipping) : ''} />
            <Field label="Replaced order" value={d?.replacedOrderId ?? ''} />
          </Section>

          <Section icon={<User className="h-4 w-4" />} title="Customer">
            <Field label="Name" value={order.customer} />
            <Field label="Phone" value={d?.phone ?? ''} />
            <Field label="Email" value={d?.email ?? ''} wide />
            <Field label="Location" value={[order.city, order.state].filter((v) => v && v !== 'Unknown').join(', ')} />
            <Field label="Pincode" value={d?.pincode ?? ''} />
          </Section>

          <Section icon={<Truck className="h-4 w-4" />} title="Delivery">
            <Field label="Courier" value={String(order.deliveryPartner) !== '-' ? String(order.deliveryPartner) : ''} />
            <Field label="AWB No." value={d?.awb ?? ''} />
            <Field label="Delivery / RTO status" value={d?.deliveryRtoStatus ?? ''} />
            <Field label="Dispatched on" value={niceDate(d?.dispatchedDate || null)} />
            <Field label="Delivered on" value={niceDate(d?.deliveredOn || null)} />
            <Field label="RTO on" value={niceDate(d?.rtoDate || null)} />
            <Field label="Days to dispatch" value={daysBetween(order.date, d?.dispatchedDate)} />
            <Field label="Days to deliver" value={order.status === 'delivered' && order.deliveryDays > 0 ? `${order.deliveryDays} days` : ''} />
            <Field label="Reason" value={d?.reason ?? ''} />
            <Field label="Remark" value={d?.remark ?? ''} wide />
          </Section>

          <div>
            <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-ink-900 dark:text-white">
              <span className="text-brand-500"><MailCheck className="h-4 w-4" /></span>
              Team mails (MailDesk){mails.length > 0 && <span className="text-xs font-normal text-ink-500 dark:text-white/50">· {mails.length}</span>}
            </h3>
            {mails.length === 0 ? (
              <MailState loading={mailsLoading} available={mailsAvailable} />
            ) : (
              <>
                <div className="mb-4 grid grid-cols-2 gap-x-6 gap-y-3 rounded-xl bg-ink-50 dark:bg-white/[0.03] p-4">
                  <Field label="New order mail" value={facts.ecommerceOn ? `${when(facts.ecommerceOn)} · ${facts.journey.ecommerce!.employee}` : ''} />
                  <Field label="CRM confirmation" value={facts.crmOn ? `${when(facts.crmOn)}${facts.crmResult && facts.crmResult !== 'Confirmed' ? ` · ${facts.crmResult}` : ''}${facts.journey.crm?.employee ? ` · ${facts.journey.crm.employee}` : ''}` : facts.crmDraftOnly ? 'Draft only — not sent yet' : ''} strong />
                  <Field label="Quality check" value={facts.qc ?? ''} />
                  <Field label="Dispatched from our side" value={facts.dispatchDate ? `${niceDate(facts.dispatchDate)}${facts.dispatchStatus ? ` · ${facts.dispatchStatus}` : ''}` : facts.dispatchStatus ?? ''} strong />
                  <Field label="Delivery update" value={facts.deliveryStatus ? `${facts.deliveryStatus}${facts.deliveredDate ? ` · ${niceDate(facts.deliveredDate)}` : ''}` : ''} />
                  <Field label="RTO" value={facts.rto ?? ''} />
                </div>
                <MailTimeline mails={mails} />
              </>
            )}
          </div>

          <div>
            <div className="mb-3 flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-ink-900 dark:text-white">
                <Package className="h-4 w-4 text-brand-500" />
                Products ({products.length})
              </h3>
              {products.length > 0 && (
                <span className="text-xs text-ink-500 dark:text-white/50">Total {inr(productsTotal)}</span>
              )}
            </div>
            {products.length === 0 ? (
              <p className="rounded-xl border border-dashed border-ink-200 dark:border-white/15 p-4 text-sm text-ink-500 dark:text-white/50">
                No product lines for this order in Product_Detail.xlsx.
              </p>
            ) : (
              <div className="space-y-3">
                {products.map((p, i) => {
                  const showImg = !!p.image && !broken.has(p.sku);
                  const fixed = Math.abs(p.amount - p.amountInExcel) >= 1;
                  return (
                    <div key={`${p.sku}-${i}`} className="flex gap-4 rounded-xl border border-ink-200 dark:border-white/10 p-3">
                      <a
                        href={p.productUrl || ritvaaSearchUrl(p.sku)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-28 w-28 shrink-0 overflow-hidden rounded-lg bg-ink-50 dark:bg-white/5 flex items-center justify-center"
                        title="Open on the website"
                      >
                        {showImg ? (
                          <ZoomImg
                            src={shopifyImage(p.image!, 600)}
                            alt={p.onlineTitle || p.name}
                            loading="lazy"
                            onError={() => setBroken((b) => new Set(b).add(p.sku))}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <ImageOff className="h-7 w-7 text-ink-300 dark:text-white/30" />
                        )}
                      </a>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-semibold text-ink-900 dark:text-white leading-snug">{p.onlineTitle || p.name}</div>
                        {p.onlineTitle && p.onlineTitle.toLowerCase() !== p.name.toLowerCase() && (
                          <div className="text-[11px] text-ink-500 dark:text-white/40 truncate">OMS: {p.name}</div>
                        )}
                        <div className="mt-1 text-xs text-ink-500 dark:text-white/50">
                          <span className="font-mono">{p.sku}</span> · {p.category} · {p.collection} · {p.brand} <SaleTag sku={p.sku} className="ml-1" />
                          <br />
                          Vendor: {p.vendor} · Gender: {p.gender}
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm">
                          <span className="text-ink-700 dark:text-white/80">Qty <b className="text-ink-900 dark:text-white">{p.qty}</b></span>
                          <span className="font-semibold text-ink-900 dark:text-white">{inr(p.amount)}</span>
                          {(p.finalStatus || p.lineStatus) && (
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${lineStatusCls(p.finalStatus || p.lineStatus)}`}
                              title={p.finalStatus && p.lineStatus && p.finalStatus !== p.lineStatus ? `Status: ${p.lineStatus} · Final status: ${p.finalStatus}` : undefined}
                            >
                              {p.finalStatus || p.lineStatus}
                            </span>
                          )}
                          <a
                            href={p.productUrl || ritvaaSearchUrl(p.sku)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 dark:text-brand-300 hover:underline"
                          >
                            {p.productUrl ? 'View on website' : 'Search on website'}
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        </div>
                        {fixed && (
                          <div className="mt-1.5 text-[11px] text-amber-600 dark:text-amber-300">
                            Product_Detail shows {inr(p.amountInExcel)} — corrected to match the order amount.
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            {corrected && (
              <p className="mt-3 text-[11px] text-ink-500 dark:text-white/40">
                This order's amounts in Product_Detail.xlsx don't add up to its Order_Detail amount, so they were shared out to match it.
              </p>
            )}
          </div>
        </div>
      </aside>
    </>,
    document.body
  );
}

export function Section({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-ink-900 dark:text-white">
        <span className="text-brand-500">{icon}</span>
        {title}
      </h3>
      <div className="grid grid-cols-2 gap-x-6 gap-y-3 rounded-xl bg-ink-50 dark:bg-white/[0.03] p-4">{children}</div>
    </div>
  );
}

export function Field({ label, value, strong, wide }: { label: string; value: string; strong?: boolean; wide?: boolean }) {
  return (
    <div className={wide ? 'col-span-2' : ''}>
      <div className="text-[11px] font-medium text-ink-500 dark:text-white/50">{label}</div>
      <div className={`mt-0.5 text-sm break-words ${strong ? 'font-semibold' : ''} ${value ? 'text-ink-900 dark:text-white' : 'text-ink-400 dark:text-white/30'}`}>
        {value || '—'}
      </div>
    </div>
  );
}
