// ---------------------------------------------------------------------------
//  WhatsApp messages (Abandoned Cart page)
//   • "Messages" button → make / edit / delete saved messages (shared by the
//     whole team, saved on the server).
//   • WhatsApp button on a customer → pick one of the saved messages; it opens
//     WhatsApp with the text already typed, filled in for that customer.
//  Fill-ins: {name} {products} {first_product} {value} {link}
// ---------------------------------------------------------------------------

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { MessageCircle, Plus, Pencil, Trash2, X, Send, Loader2, MessageSquarePlus, ExternalLink } from 'lucide-react';

export interface WaTemplate { id: number; name: string; body: string; created_by: string | null; updated_by: string | null; updated_at: string }
export interface WaCustomer { name: string; phone: string; products: string[]; value: number; link: string | null }

// ---- shared list (loaded once, updated after every save) ----
let cache: WaTemplate[] | null = null;
const listeners = new Set<(t: WaTemplate[]) => void>();
const publish = (t: WaTemplate[]) => { cache = t; listeners.forEach((l) => l(t)); };

async function call(body?: object): Promise<WaTemplate[]> {
  const res = await fetch('/api/wa-templates', body
    ? { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
    : { credentials: 'same-origin' });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(d.detail || `HTTP ${res.status}`);
  publish(d.items ?? []);
  return d.items ?? [];
}

export function useWaTemplates(): { items: WaTemplate[] | null; error: string } {
  const [items, setItems] = useState<WaTemplate[] | null>(cache);
  const [error, setError] = useState('');
  useEffect(() => {
    listeners.add(setItems);
    if (!cache) call().catch((e) => setError(e instanceof Error ? e.message : String(e)));
    return () => { listeners.delete(setItems); };
  }, []);
  return { items, error };
}

export const FILL_INS: { key: string; label: string }[] = [
  { key: '{name}', label: 'First name' },
  { key: '{products}', label: 'Products in the cart' },
  { key: '{first_product}', label: 'First product' },
  { key: '{value}', label: 'Cart value (₹)' },
  { key: '{link}', label: 'Product link on the website' },
];

const firstName = (n: string) => {
  const f = (n || '').trim().split(/\s+/)[0] ?? '';
  return f ? f[0].toUpperCase() + f.slice(1).toLowerCase() : '';
};
/** The message with the customer's details filled in. */
export function fillMessage(body: string, c: WaCustomer): string {
  const prods = c.products.filter(Boolean);
  return body
    .replace(/\{name\}/gi, firstName(c.name) || 'there')
    .replace(/\{products\}/gi, prods.length ? prods.join(', ') : 'your selected pieces')
    .replace(/\{first_product\}/gi, prods[0] ?? 'your selected piece')
    .replace(/\{value\}/gi, `₹${Math.round(c.value).toLocaleString('en-IN')}`)
    .replace(/\{link\}/gi, c.link || 'https://ritvaa.in');
}

export function waLink(phone: string, text?: string): string {
  const d = phone.replace(/\D/g, '');
  const num = d.length === 10 ? `91${d}` : d;
  return `https://wa.me/${num}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}

function Modal({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-center justify-center p-3" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-black/55 backdrop-blur-sm animate-fade-in" onClick={onClose} />
      <div className={`relative flex max-h-[88vh] w-full ${wide ? 'max-w-3xl' : 'max-w-xl'} flex-col overflow-hidden rounded-2xl border border-ink-200 dark:border-white/10 bg-white dark:bg-slate-900 shadow-2xl animate-fade-in`}>
        <div className="flex items-center justify-between border-b border-ink-200 dark:border-white/10 px-5 py-3.5">
          <h3 className="flex items-center gap-2 font-semibold text-ink-900 dark:text-white"><MessageCircle className="h-5 w-5 text-emerald-500" />{title}</h3>
          <button onClick={onClose} className="rounded-lg p-1.5 text-ink-500 hover:bg-ink-100 dark:text-white/60 dark:hover:bg-white/10" aria-label="Close"><X className="h-4 w-4" /></button>
        </div>
        <div className="overflow-y-auto p-5">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

// ---------------------------------------------------------------------------
//  Make / edit messages
// ---------------------------------------------------------------------------
export function WaTemplatesButton() {
  const [open, setOpen] = useState(false);
  const { items } = useWaTemplates();
  return (
    <>
      <button onClick={() => setOpen(true)} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/15 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25">
        <MessageSquarePlus className="h-3.5 w-3.5" /> WhatsApp messages{items ? ` (${items.length})` : ''}
      </button>
      {open && <WaTemplatesManager onClose={() => setOpen(false)} />}
    </>
  );
}

const SAMPLE: WaCustomer = { name: 'Priya Sharma', phone: '', products: ['Moonlit Mangalsutra', 'Palace Gate Kada'], value: 18500, link: 'https://ritvaa.in' };

export function WaTemplatesManager({ onClose }: { onClose: () => void }) {
  const { items, error } = useWaTemplates();
  const [edit, setEdit] = useState<{ id?: number; name: string; body: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const save = async (payload: object, done: string) => {
    setBusy(true); setMsg('');
    try { await call(payload); setMsg(done); setEdit(null); } catch (e) { setMsg(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  const insert = (k: string) => setEdit((e) => (e ? { ...e, body: `${e.body}${e.body && !e.body.endsWith(' ') ? ' ' : ''}${k}` } : e));
  return (
    <Modal title="WhatsApp messages" onClose={onClose} wide>
      <p className="mb-4 text-xs text-ink-500 dark:text-white/55">
        Saved messages for following up abandoned carts — the whole team sees the same list. When you click WhatsApp on a customer you pick one,
        and the fill-ins are replaced with that customer's details.
      </p>
      {error && <p className="mb-3 rounded-lg bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-300">{error}</p>}
      {msg && <p className="mb-3 rounded-lg bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">{msg}</p>}

      {edit ? (
        <div className="space-y-3">
          <div>
            <label className="text-[11px] font-semibold uppercase tracking-wider text-ink-500 dark:text-white/50">Name (only your team sees this)</label>
            <input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} maxLength={80} placeholder="e.g. Gentle reminder"
              className="mt-1 w-full rounded-xl border border-ink-200 dark:border-white/10 bg-ink-50 dark:bg-white/5 px-3 py-2 text-sm text-ink-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40" />
          </div>
          <div>
            <label className="text-[11px] font-semibold uppercase tracking-wider text-ink-500 dark:text-white/50">Message</label>
            <textarea value={edit.body} onChange={(e) => setEdit({ ...edit, body: e.target.value })} rows={6} maxLength={2000}
              placeholder="Hi {name}, you left {products} in your cart at Ritvaa…"
              className="mt-1 w-full rounded-xl border border-ink-200 dark:border-white/10 bg-ink-50 dark:bg-white/5 px-3 py-2 text-sm text-ink-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40" />
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {FILL_INS.map((f) => (
                <button key={f.key} onClick={() => insert(f.key)} title={f.label}
                  className="rounded-full bg-emerald-500/10 px-2 py-0.5 font-mono text-[11px] text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20">+ {f.key}</button>
              ))}
            </div>
          </div>
          {edit.body && (
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-500 dark:text-white/50">Preview (sample customer)</p>
              <p className="mt-1 whitespace-pre-wrap rounded-2xl rounded-tl-sm bg-[#dcf8c6] px-3.5 py-2.5 text-sm text-[#111b21] shadow-sm">{fillMessage(edit.body, SAMPLE)}</p>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <button onClick={() => setEdit(null)} className="rounded-xl px-4 py-2 text-sm text-ink-600 dark:text-white/70 hover:bg-ink-100 dark:hover:bg-white/10">Cancel</button>
            <button disabled={busy || !edit.name.trim() || !edit.body.trim()} onClick={() => save({ id: edit.id, name: edit.name, body: edit.body }, edit.id ? 'Message updated.' : 'Message added.')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
              {busy && <Loader2 className="h-4 w-4 animate-spin" />} Save message
            </button>
          </div>
        </div>
      ) : (
        <>
          <button onClick={() => { setMsg(''); setEdit({ name: '', body: '' }); }}
            className="mb-3 inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 px-4 py-2 text-sm font-semibold text-white shadow">
            <Plus className="h-4 w-4" /> New message
          </button>
          {items === null ? (
            <p className="py-6 text-center text-sm text-ink-500"><Loader2 className="mr-2 inline h-4 w-4 animate-spin" />Loading…</p>
          ) : items.length === 0 ? (
            <p className="py-6 text-center text-sm text-ink-500 dark:text-white/50">No messages yet — make your first one.</p>
          ) : (
            <div className="space-y-2.5">
              {items.map((t) => (
                <div key={t.id} className="rounded-xl border border-ink-200/70 dark:border-white/10 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-ink-900 dark:text-white">{t.name}</p>
                      <p className="text-[10px] text-ink-400 dark:text-white/40">by {t.updated_by || t.created_by || '—'} · {t.updated_at.replace('T', ' ').slice(0, 16)}</p>
                    </div>
                    <div className="flex shrink-0 gap-1">
                      <button onClick={() => { setMsg(''); setEdit({ id: t.id, name: t.name, body: t.body }); }} className="rounded-lg p-1.5 text-ink-500 hover:bg-ink-100 dark:text-white/60 dark:hover:bg-white/10" title="Edit"><Pencil className="h-4 w-4" /></button>
                      <button disabled={busy} onClick={() => { if (window.confirm(`Delete the message "${t.name}"?`)) save({ id: t.id, delete: true }, 'Message deleted.'); }}
                        className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-500/10" title="Delete"><Trash2 className="h-4 w-4" /></button>
                    </div>
                  </div>
                  <p className="mt-1.5 whitespace-pre-wrap text-xs text-ink-600 dark:text-white/65">{t.body}</p>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------------------
//  Pick a message for one customer
// ---------------------------------------------------------------------------
export function WaSendButton({ customer }: { customer: WaCustomer }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)} className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-2 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25">
        <MessageCircle className="h-3 w-3" /> WhatsApp
      </button>
      {open && <WaPicker customer={customer} onClose={() => setOpen(false)} />}
    </>
  );
}

function WaPicker({ customer, onClose }: { customer: WaCustomer; onClose: () => void }) {
  const { items, error } = useWaTemplates();
  const [manage, setManage] = useState(false);
  const send = (text?: string) => { window.open(waLink(customer.phone, text), '_blank', 'noopener,noreferrer'); onClose(); };
  if (manage) return <WaTemplatesManager onClose={() => setManage(false)} />;
  return (
    <Modal title={`WhatsApp ${customer.name || customer.phone}`} onClose={onClose}>
      <p className="mb-3 text-xs text-ink-500 dark:text-white/55">
        {customer.phone} · {customer.products.length ? customer.products.join(', ') : 'no product details'} · ₹{Math.round(customer.value).toLocaleString('en-IN')}
      </p>
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-500 dark:text-white/50">Which message?</p>
      {error && <p className="mb-3 rounded-lg bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-300">{error}</p>}
      {items === null ? (
        <p className="py-6 text-center text-sm text-ink-500"><Loader2 className="mr-2 inline h-4 w-4 animate-spin" />Loading…</p>
      ) : (
        <div className="space-y-2.5">
          {items.map((t) => {
            const text = fillMessage(t.body, customer);
            return (
              <button key={t.id} onClick={() => send(text)}
                className="group block w-full rounded-xl border border-ink-200/70 dark:border-white/10 p-3 text-left transition-all hover:border-emerald-400 hover:shadow-glow">
                <span className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-ink-900 dark:text-white">{t.name}</span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500 px-2.5 py-0.5 text-[11px] font-semibold text-white opacity-80 group-hover:opacity-100"><Send className="h-3 w-3" /> Send</span>
                </span>
                <span className="mt-1.5 block whitespace-pre-wrap rounded-2xl rounded-tl-sm bg-[#dcf8c6] px-3 py-2 text-xs text-[#111b21]">{text}</span>
              </button>
            );
          })}
          {items.length === 0 && <p className="py-3 text-center text-sm text-ink-500 dark:text-white/50">No saved messages yet.</p>}
        </div>
      )}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-ink-200 dark:border-white/10 pt-3">
        <button onClick={() => setManage(true)} className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:underline"><MessageSquarePlus className="h-3.5 w-3.5" /> Make / edit messages</button>
        <button onClick={() => send()} className="inline-flex items-center gap-1 text-xs text-ink-500 dark:text-white/55 hover:underline">Open chat without a message <ExternalLink className="h-3 w-3" /></button>
      </div>
    </Modal>
  );
}
