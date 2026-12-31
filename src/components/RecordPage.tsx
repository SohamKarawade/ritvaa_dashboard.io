import { useMemo, useState, type ReactNode } from 'react';
import {
  ArrowLeft, ExternalLink, ImageOff, Package, User, Truck, Receipt, MailCheck, Check, ShoppingBag, BadgeCheck, Send,
  PackageCheck, XCircle, Undo2, Warehouse, Store, ArrowLeftRight,
} from 'lucide-react';
import { MailState, MailTimeline, orderMailFacts, useOrderMails } from '@/components/MailTimeline';
import { getOrderById, getOrderProducts, getSkuImage, ritvaaSearchUrl, shopifyImage } from '@/lib/analytics';
import { getStoreBill, getStoreBillLines, billLocation, isRepeat } from '@/lib/storeData';
import { isRtoOnTheWay } from '@/lib/delivery';
import { openSkuDetail } from '@/components/StockDetail';
import { SaleTag } from '@/components/SaleTag';
import { ZoomImg } from '@/components/ZoomImg';
import { Field, Section, STATUS, daysBetween, inr, lineStatusCls, niceDate } from '@/components/OrderDrawer';

// ---------------------------------------------------------------------------
//  Full page for one online order or one store bill: status on top, then the
//  products with their photos, the order and the customer.
// ---------------------------------------------------------------------------

export type RecordRef = { kind: 'online' | 'store'; id: string };

interface Step { label: string; date?: string; icon: typeof Check; tone: 'done' | 'now' | 'todo' | 'bad' }

function Stepper({ steps, note }: { steps: Step[]; note?: string }) {
  const tone = {
    done: 'bg-emerald-500 text-white',
    now: 'bg-gradient-to-br from-brand-500 to-accent-500 text-white shadow-glow ring-4 ring-brand-500/20',
    todo: 'bg-ink-100 text-ink-400 dark:bg-white/10 dark:text-white/40',
    bad: 'bg-rose-500 text-white ring-4 ring-rose-500/20',
  };
  return (
    <div className="glass-card rounded-2xl p-5 animate-fade-in-up">
      <div className="flex items-start">
        {steps.map((s, i) => (
          <div key={s.label} className="flex min-w-0 flex-1 flex-col items-center text-center">
            <div className="flex w-full items-center">
              <div className={`h-1 flex-1 rounded-full ${i === 0 ? 'opacity-0' : s.tone === 'todo' ? 'bg-ink-200 dark:bg-white/10' : s.tone === 'bad' ? 'bg-rose-400' : 'bg-emerald-400'}`} />
              <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${tone[s.tone]}`}>
                <s.icon className="h-5 w-5" />
              </div>
              <div className={`h-1 flex-1 rounded-full ${i === steps.length - 1 ? 'opacity-0' : steps[i + 1].tone === 'todo' ? 'bg-ink-200 dark:bg-white/10' : steps[i + 1].tone === 'bad' ? 'bg-rose-400' : 'bg-emerald-400'}`} />
            </div>
            <p className={`mt-2 px-1 text-xs font-bold sm:text-sm ${s.tone === 'todo' ? 'text-ink-400 dark:text-white/40' : s.tone === 'bad' ? 'text-rose-600 dark:text-rose-300' : 'text-ink-900 dark:text-white'}`}>{s.label}</p>
            <p className="px-1 text-[11px] text-ink-500 dark:text-white/50">{s.date || '\u00a0'}</p>
          </div>
        ))}
      </div>
      {note && <p className="mt-4 text-center text-xs text-ink-500 dark:text-white/50">{note}</p>}
    </div>
  );
}

function Header({ back, backLabel, kicker, title, chips, value, sub }: { back: () => void; backLabel: string; kicker: string; title: string; chips: ReactNode; value: string; sub: string }) {
  return (
    <div className="space-y-3">
      <button onClick={back} className="inline-flex items-center gap-1.5 rounded-xl border border-ink-200 px-3 py-1.5 text-xs font-semibold text-ink-600 hover:border-brand-400 dark:border-white/15 dark:text-white/70">
        <ArrowLeft className="h-4 w-4" /> {backLabel}
      </button>
      <div className="glass-card flex flex-wrap items-end justify-between gap-4 rounded-2xl p-5 animate-fade-in-up">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-brand-600 dark:text-brand-300">{kicker}</p>
          <h1 className="mt-1 break-all font-display text-2xl font-bold text-ink-900 dark:text-white sm:text-3xl">{title}</h1>
          <div className="mt-3 flex flex-wrap gap-1.5">{chips}</div>
        </div>
        <div className="text-right">
          <p className="font-display text-3xl font-black tabular-nums text-ink-900 dark:text-white">{value}</p>
          <p className="text-xs text-ink-500 dark:text-white/50">{sub}</p>
        </div>
      </div>
    </div>
  );
}

const chip = (text: string, cls = 'bg-ink-100 dark:bg-white/10 text-ink-700 dark:text-white/80') => (
  <span key={text} className={`rounded-full px-2.5 py-1 text-xs font-semibold ${cls}`}>{text}</span>
);

function ProductCard({ sku, title, sub, image, url, children }: { sku: string; title: string; sub: ReactNode; image: string | null; url: string | null; children: ReactNode }) {
  const [broken, setBroken] = useState(false);
  return (
    <div className="glass-card flex gap-4 rounded-2xl p-3 sm:p-4">
      <button onClick={() => openSkuDetail(sku)} title="Stock and sales of this product"
        className="flex h-32 w-32 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-ink-50 dark:bg-white/5 sm:h-40 sm:w-40">
        {image && !broken ? (
          <ZoomImg src={shopifyImage(image, 700)} alt={title} loading="lazy" onError={() => setBroken(true)} className="h-full w-full object-cover" />
        ) : (
          <ImageOff className="h-8 w-8 text-ink-300 dark:text-white/30" />
        )}
      </button>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold leading-snug text-ink-900 dark:text-white sm:text-base">{title}</p>
        <div className="mt-1 text-xs text-ink-500 dark:text-white/50">{sub}</div>
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm">
          {children}
          <a href={url || ritvaaSearchUrl(sku)} target="_blank" rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline dark:text-brand-300">
            {url ? 'View on website' : 'Search on website'} <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>
    </div>
  );
}

// ---- online order ----------------------------------------------------------

export function OnlineOrderPage({ id, onBack, backLabel = 'Back to results' }: { id: string; onBack: () => void; backLabel?: string }) {
  const order = useMemo(() => getOrderById(id), [id]);
  const products = useMemo(() => getOrderProducts(id), [id]);
  const { mails, loading: mailsLoading, available: mailsAvailable } = useOrderMails(id);
  const facts = useMemo(() => orderMailFacts(mails), [mails]);
  if (!order) return <p className="p-10 text-center text-sm text-ink-500">Order {id} is not in the loaded data.</p>;
  const d = order.details;
  const st = STATUS[order.status] ?? STATUS.pending;
  const units = products.reduce((s, p) => s + p.qty, 0) || d?.quantity || 0;
  const placed = `${niceDate(order.date)}${order.time ? ` · ${order.time}` : ''}`;
  const s = order.status;
  const shipped = ['in_transit', 'delivered', 'rto', 'returned'].includes(s);
  const confirmed = shipped || s === 'confirmed';
  const steps: Step[] = s === 'cancelled'
    ? [{ label: 'Placed', date: placed, icon: ShoppingBag, tone: 'done' }, { label: 'Cancelled', date: niceDate(order.deliveredDate), icon: XCircle, tone: 'bad' }]
    : s === 'rto'
      ? [
        { label: 'Placed', date: placed, icon: ShoppingBag, tone: 'done' },
        { label: 'Confirmed', icon: BadgeCheck, tone: 'done' },
        { label: 'Dispatched', date: niceDate(d?.dispatchedDate || null), icon: Send, tone: 'done' },
        { label: 'RTO', date: niceDate(d?.rtoDate || order.deliveredDate), icon: Undo2, tone: 'bad' },
        { label: 'Back at warehouse', icon: Warehouse, tone: isRtoOnTheWay(order) ? 'todo' : 'bad' },
      ]
      : [
        { label: 'Placed', date: placed, icon: ShoppingBag, tone: confirmed ? 'done' : 'now' },
        { label: 'Confirmed', icon: BadgeCheck, tone: shipped ? 'done' : s === 'confirmed' ? 'now' : 'todo' },
        { label: 'Dispatched', date: niceDate(d?.dispatchedDate || null), icon: Send, tone: s === 'in_transit' ? 'now' : shipped ? 'done' : 'todo' },
        { label: s === 'returned' ? 'Returned' : 'Delivered', date: niceDate(d?.deliveredOn || order.deliveredDate), icon: s === 'returned' ? Undo2 : PackageCheck, tone: s === 'delivered' ? 'done' : s === 'returned' ? 'bad' : 'todo' },
      ];
  const courier = String(order.deliveryPartner) !== '-' ? String(order.deliveryPartner) : '';
  const note = [courier && `Courier: ${courier}`, d?.awb && `AWB ${d.awb}`, d?.deliveryRtoStatus && `Status: ${d.deliveryRtoStatus}`].filter(Boolean).join(' · ');

  return (
    <div className="space-y-4 px-3 py-4 sm:space-y-5 sm:px-6 sm:py-6">
      <Header back={onBack} backLabel={backLabel} kicker="Online order · Ritvaa HO" title={`#${order.id}`} value={inr(order.value)} sub={`${units} ${units === 1 ? 'unit' : 'units'} · ${placed}`}
        chips={[chip(st.label, st.cls), chip(String(order.channel)), chip(String(order.paymentMode)), ...(d?.customerType ? [chip(`${d.customerType} customer`, 'bg-brand-500/15 text-brand-600 dark:text-brand-300')] : [])]} />
      <Stepper steps={steps} note={note} />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="space-y-3">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-ink-900 dark:text-white">
            <Package className="h-4 w-4 text-brand-500" /> Products ({products.length})
          </h3>
          {products.length === 0 && <p className="rounded-xl border border-dashed border-ink-200 p-4 text-sm text-ink-500 dark:border-white/15 dark:text-white/50">No product lines for this order in Product_Detail.xlsx.</p>}
          {products.map((p, i) => (
            <ProductCard key={`${p.sku}-${i}`} sku={p.sku} title={p.onlineTitle || p.name} image={p.image} url={p.productUrl}
              sub={<><span className="font-mono">{p.sku}</span> · {p.category} · {p.collection} · {p.brand} <SaleTag sku={p.sku} className="ml-1" /><br />Vendor: {p.vendor} · Gender: {p.gender}</>}>
              <span className="text-ink-700 dark:text-white/80">Qty <b className="text-ink-900 dark:text-white">{p.qty}</b></span>
              <span className="font-semibold text-ink-900 dark:text-white">{inr(p.amount)}</span>
              {(p.finalStatus || p.lineStatus) && <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${lineStatusCls(p.finalStatus || p.lineStatus)}`}>{p.finalStatus || p.lineStatus}</span>}
            </ProductCard>
          ))}
        </div>
        <div className="space-y-5">
          <div className="glass-card rounded-2xl p-4">
            <Section icon={<Receipt className="h-4 w-4" />} title="Order">
              <Field label="Date" value={placed} />
              <Field label="Order value" value={`${inr(order.value)} · ${units} ${units === 1 ? 'unit' : 'units'}`} strong />
              <Field label="Channel" value={String(order.channel)} />
              <Field label="Payment" value={`${order.paymentMode}${d?.orderType && d.orderType !== order.paymentMode ? ` (${d.orderType})` : ''}`} />
              <Field label="Status in sheet" value={[d?.finalStatus, d?.omsStatus].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(' · ')} />
              <Field label="Replaced order" value={d?.replacedOrderId ?? ''} />
              <Field label="Discount" value={d?.discount ? inr(d.discount) : ''} />
              <Field label="Tax" value={d?.tax ? inr(d.tax) : ''} />
              <Field label="Shipping" value={d?.shipping ? inr(d.shipping) : ''} />
            </Section>
          </div>
          <div className="glass-card rounded-2xl p-4">
            <Section icon={<User className="h-4 w-4" />} title="Customer">
              <Field label="Name" value={order.customer} />
              <Field label="Phone" value={d?.phone ?? ''} />
              <Field label="Email" value={d?.email ?? ''} wide />
              <Field label="Location" value={[order.city, order.state].filter((v) => v && v !== 'Unknown').join(', ')} />
              <Field label="Pincode" value={d?.pincode ?? ''} />
            </Section>
          </div>
          <div className="glass-card rounded-2xl p-4">
            <Section icon={<Truck className="h-4 w-4" />} title="Delivery">
              <Field label="Courier" value={courier} />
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
          </div>
          <div className="glass-card rounded-2xl p-4">
            <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-ink-900 dark:text-white">
              <MailCheck className="h-4 w-4 text-brand-500" /> Team mails (MailDesk){mails.length > 0 && <span className="text-xs font-normal text-ink-500 dark:text-white/50">· {mails.length}</span>}
            </h3>
            {mails.length === 0 ? <MailState loading={mailsLoading} available={mailsAvailable} /> : (
              <>
                <div className="mb-4 grid grid-cols-2 gap-x-6 gap-y-3 rounded-xl bg-ink-50 p-4 dark:bg-white/[0.03]">
                  <Field label="CRM confirmation" value={facts.crmOn ? niceDate(facts.crmOn.toISOString()) + (facts.crmResult && facts.crmResult !== 'Confirmed' ? ` · ${facts.crmResult}` : '') : facts.crmDraftOnly ? 'Draft only — not sent yet' : ''} strong />
                  <Field label="Quality check" value={facts.qc ?? ''} />
                  <Field label="Dispatched from our side" value={facts.dispatchDate ? niceDate(facts.dispatchDate) : facts.dispatchStatus ?? ''} />
                  <Field label="Delivery update" value={facts.deliveryStatus ?? ''} />
                </div>
                <MailTimeline mails={mails} />
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ---- store bill ------------------------------------------------------------

export function StoreBillPage({ id, onBack, onOpenBill, backLabel = 'Back to results' }: { id: string; onBack: () => void; onOpenBill?: (id: string) => void; backLabel?: string }) {
  const bill = useMemo(() => getStoreBill(id), [id]);
  const lines = useMemo(() => getStoreBillLines(id), [id]);
  if (!bill) return <p className="p-10 text-center text-sm text-ink-500">Bill {id} is not in the store data (open the Store data first).</p>;
  const loc = billLocation(bill);
  const returnDays = [...new Set(lines.filter((l) => l.isReturn).map((l) => l.date))].sort();
  const when = `${niceDate(bill.date)}${bill.hour != null ? ` · ${String(bill.hour).padStart(2, '0')}:00` : ''}`;
  const typeCls = bill.type === 'Return' ? STATUS.cancelled.cls : bill.type === 'Sale' ? STATUS.delivered.cls : STATUS.rto.cls;
  const steps: Step[] = bill.type === 'Return'
    ? [{ label: 'Returned', date: niceDate(bill.date), icon: Undo2, tone: 'bad' }]
    : [
      { label: 'Sold', date: when, icon: Store, tone: 'done' },
      ...(returnDays.length ? [{ label: bill.saleQty > bill.returnQty ? 'Partly returned' : 'Returned', date: returnDays.map((d) => niceDate(d)).join(', '), icon: Undo2, tone: 'bad' as const }] : []),
      ...(bill.replacedBy.length ? [{ label: 'Replaced', date: bill.replacedBy.join(', '), icon: ArrowLeftRight, tone: 'done' as const }] : []),
    ];
  return (
    <div className="space-y-4 px-3 py-4 sm:space-y-5 sm:px-6 sm:py-6">
      <Header back={onBack} backLabel={backLabel} kicker={`Store bill · ${bill.store || 'Store'}`} title={bill.id} value={inr(bill.net)} sub={`${bill.saleQty} sold${bill.returnQty ? ` · ${bill.returnQty} returned` : ''} · ${when}`}
        chips={[chip(bill.type, typeCls), chip(bill.store || 'Store'), ...(bill.salesperson ? [chip(bill.salesperson)] : []), chip(`${isRepeat(bill.custKey, bill.date) ? 'Repeat' : 'New'} customer`, 'bg-brand-500/15 text-brand-600 dark:text-brand-300')]} />
      <Stepper steps={steps} />
      {bill.replacedBy.length > 0 && onOpenBill && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-ink-500 dark:text-white/50">
          Replacement bills:
          {bill.replacedBy.map((r) => <button key={r} onClick={() => onOpenBill(r)} className="rounded-full bg-brand-500/15 px-2.5 py-1 font-semibold text-brand-600 dark:text-brand-300">{r}</button>)}
        </div>
      )}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="space-y-3">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-ink-900 dark:text-white">
            <Package className="h-4 w-4 text-brand-500" /> Products ({lines.length})
          </h3>
          {lines.length === 0 && <p className="rounded-xl border border-dashed border-ink-200 p-4 text-sm text-ink-500 dark:border-white/15 dark:text-white/50">No product lines for this bill.</p>}
          {lines.map((l, i) => {
            const img = getSkuImage(l.sku);
            return (
              <ProductCard key={`${l.sku}-${i}`} sku={l.sku} title={img?.title || l.name} image={img?.image ?? null} url={img?.url ?? null}
                sub={<><span className="font-mono">{l.sku}</span> · {l.category} · {l.collection} · {l.brand}<br />Vendor: {l.vendor} · Gender: {l.gender}</>}>
                <span className="text-ink-700 dark:text-white/80">Qty <b className="text-ink-900 dark:text-white">{l.qty}</b></span>
                <span className="font-semibold text-ink-900 dark:text-white">{inr(l.amount)}</span>
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${l.isReturn ? STATUS.cancelled.cls : STATUS.delivered.cls}`}>{l.isReturn ? `Returned ${niceDate(l.date)}` : 'Sold'}</span>
              </ProductCard>
            );
          })}
        </div>
        <div className="space-y-5">
          <div className="glass-card rounded-2xl p-4">
            <Section icon={<Receipt className="h-4 w-4" />} title="Bill">
              <Field label="Date" value={when} />
              <Field label="Net amount" value={inr(bill.net)} strong />
              <Field label="Bill type" value={bill.type} />
              <Field label="Store" value={bill.store} />
              <Field label="Salesperson" value={bill.salesperson} />
              <Field label="Pieces sold" value={String(bill.saleQty)} />
              <Field label="Sale amount" value={inr(bill.saleAmt)} />
              <Field label="Return amount" value={bill.returnAmt ? inr(bill.returnAmt) : ''} />
            </Section>
          </div>
          <div className="glass-card rounded-2xl p-4">
            <Section icon={<User className="h-4 w-4" />} title="Customer">
              <Field label="Name" value={bill.customer} />
              <Field label="Phone" value={bill.phone} />
              <Field label="Email" value={bill.email} wide />
              <Field label="Customer type" value={isRepeat(bill.custKey, bill.date) ? 'Repeat' : 'New'} />
              <Field label="Location" value={[loc.city, loc.state].filter(Boolean).join(', ')} />
              <Field label="Pincode" value={bill.pincode} />
            </Section>
          </div>
        </div>
      </div>
    </div>
  );
}

export function RecordPage({ rec, onBack, onOpen, backLabel }: { rec: RecordRef; onBack: () => void; onOpen?: (r: RecordRef) => void; backLabel?: string }) {
  return rec.kind === 'online'
    ? <OnlineOrderPage key={rec.id} id={rec.id} onBack={onBack} backLabel={backLabel} />
    : <StoreBillPage key={rec.id} id={rec.id} onBack={onBack} backLabel={backLabel} onOpenBill={onOpen ? (id) => onOpen({ kind: 'store', id }) : undefined} />;
}
