import { useMemo } from 'react';
import { Mail as MailIcon, ShoppingBag, PhoneCall, PackageCheck, Truck, Store, PenLine, Loader2, Inbox } from 'lucide-react';
import { CRM_OUTCOME_LABEL, crmOutcome, crmSentMail, journeyOf, mailsForOrder, teamColor, titleCase, useMailDesk, type Mail, type MailKind } from '@/lib/mailDesk';

const KIND_ICON: Record<MailKind, typeof MailIcon> = {
  ecommerce: ShoppingBag, crm: PhoneCall, inventory: PackageCheck, delivered: Truck, marketplace: Store, custom: PenLine,
};
const day = (iso: string | null) =>
  iso ? new Date(iso.slice(0, 10) + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const when = (d: Date) =>
  d.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

/** Short coloured result for a mail: CONFIRMED, QC PASSED, DELIVERED … */
export function mailResult(m: Mail): { text: string; tone: 'good' | 'bad' | 'info' } | null {
  if (m.kind === 'crm') {
    const oc = crmOutcome(m);
    if (oc !== 'pending') return { text: CRM_OUTCOME_LABEL[oc], tone: oc === 'confirmed' ? 'good' : oc === 'cancelled' ? 'bad' : 'info' };
  }
  if (m.kind === 'inventory' && m.qc) return { text: `QC ${titleCase(m.qc)}`, tone: m.qc.startsWith('PASS') ? 'good' : 'bad' };
  if (m.kind === 'delivered' && m.deliveryStatus) {
    return { text: titleCase(m.deliveryStatus), tone: m.deliveryStatus.startsWith('NOT') ? 'bad' : 'good' };
  }
  return null;
}

const toneCls = {
  good: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  bad: 'bg-rose-500/15 text-rose-600 dark:text-rose-300',
  info: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
};
const statusCls: Record<string, string> = {
  sent: 'text-emerald-600 dark:text-emerald-400',
  drafted: 'text-amber-600 dark:text-amber-400',
  not_found: 'text-rose-600 dark:text-rose-400',
  failed: 'text-rose-600 dark:text-rose-400',
  discarded: 'text-ink-400 dark:text-white/40',
};
const statusText: Record<string, string> = {
  sent: 'Sent', drafted: 'Draft (not sent yet)', not_found: 'Mail thread not found', failed: 'Failed', discarded: 'Draft deleted',
};

/** Extra facts about one order from the team mails (dispatch date etc.). */
export function orderMailFacts(mails: Mail[]) {
  const j = journeyOf(mails);
  const crmSent = crmSentMail(mails);
  return {
    journey: j,
    ecommerceOn: j.ecommerce?.at ?? null,
    // CRM confirmation = the date the CRM mail was sent from MailDesk
    crmResult: crmSent ? CRM_OUTCOME_LABEL[crmOutcome(crmSent)] : null,
    crmOn: crmSent?.at ?? null,
    crmDay: crmSent?.day ?? null,
    crmDraftOnly: !crmSent && mails.some((m) => m.kind === 'crm' && m.status === 'drafted'),
    confirmedOn: crmSent && crmOutcome(crmSent) === 'confirmed' ? crmSent.at : null,
    qc: j.inventory?.qc ? `QC ${titleCase(j.inventory.qc)}` : null,
    dispatchStatus: j.inventory?.dispatchStatus ? titleCase(j.inventory.dispatchStatus) : null,
    dispatchDate: j.inventory?.dispatchDate ?? null,
    deliveryStatus: j.delivered?.deliveryStatus ? titleCase(j.delivered.deliveryStatus) : null,
    deliveredDate: j.delivered?.deliveredDate ?? null,
    rto: j.delivered?.rtoStatus ?? null,
  };
}

/** Hook: an order's mails (loads the MailDesk data the first time). */
export function useOrderMails(orderId: string | null | undefined): { mails: Mail[]; loading: boolean; available: boolean } {
  const { data, error } = useMailDesk();
  const mails = useMemo(() => (data && orderId ? mailsForOrder(orderId) : []), [data, orderId]);
  return { mails, loading: !data && !error, available: !!data && data.mails.length > 0 };
}

/** Every MailDesk mail of one order as a vertical timeline. */
export function MailTimeline({ mails, compact = false }: { mails: Mail[]; compact?: boolean }) {
  return (
    <ol className="relative space-y-3">
      <span className="absolute bottom-3 left-[15px] top-3 w-px bg-ink-200 dark:bg-white/10" />
      {mails.map((m) => {
        const Icon = KIND_ICON[m.kind];
        const color = teamColor(m.team);
        const res = mailResult(m);
        const extra: string[] = [];
        if (m.kind === 'inventory') {
          if (m.dispatchStatus) extra.push(`${titleCase(m.dispatchStatus)}${m.dispatchDate ? ` · ${day(m.dispatchDate)}` : ''}`);
          else if (m.dispatchDate) extra.push(`Dispatch ${day(m.dispatchDate)}`);
        }
        if (m.kind === 'delivered') {
          if (m.deliveredDate) extra.push(`Delivered ${day(m.deliveredDate)}`);
          if (m.rtoStatus) extra.push(m.rtoStatus);
        }
        if (m.kind === 'ecommerce' && m.paymentType) extra.push(m.paymentType);
        if (m.reason) extra.push(m.reason);
        if (!compact && m.remark) extra.push(`“${m.remark}”`);
        return (
          <li key={m.id} className="relative flex gap-3">
            <span className="relative z-[1] flex h-8 w-8 shrink-0 items-center justify-center rounded-full ring-4 ring-white dark:ring-slate-900"
              style={{ background: m.done ? color : 'transparent', border: m.done ? 'none' : `2px dashed ${color}` }}>
              <Icon className="h-4 w-4" style={{ color: m.done ? '#fff' : color }} />
            </span>
            <div className="min-w-0 flex-1 pb-0.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="text-sm font-semibold text-ink-900 dark:text-white">{m.kindLabel}</span>
                {res && <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${toneCls[res.tone]}`}>{res.text}</span>}
              </div>
              <p className="text-[11px] text-ink-500 dark:text-white/50">
                {m.team} · {m.employee} · {when(m.at)} · <span className={statusCls[m.status] ?? ''}>{statusText[m.status] ?? m.status}</span>
              </p>
              {extra.length > 0 && <p className={`mt-0.5 text-xs text-ink-700 dark:text-white/75 ${compact ? 'truncate' : ''}`}>{extra.join(' · ')}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** Small "no mails / loading" line. */
export function MailState({ loading, available }: { loading: boolean; available: boolean }) {
  if (loading) return <p className="flex items-center gap-2 text-sm text-ink-500 dark:text-white/50"><Loader2 className="h-4 w-4 animate-spin" /> Loading team mails…</p>;
  return (
    <p className="flex items-center gap-2 rounded-xl border border-dashed border-ink-200 p-3 text-sm text-ink-500 dark:border-white/15 dark:text-white/50">
      <Inbox className="h-4 w-4" />
      {available ? 'No MailDesk mails for this order yet.' : 'MailDesk data is not connected yet.'}
    </p>
  );
}
