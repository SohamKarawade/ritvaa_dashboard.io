import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Eye, EyeOff, KeyRound, Loader2, X } from 'lucide-react';
import { changePassword } from '@/lib/auth';

/** "Change password" window — for every user. */
export function ChangePassword({ onClose }: { onClose: () => void }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const save = async () => {
    setError('');
    if (!current || !next) return setError('Fill in all the boxes.');
    if (next.length < 6) return setError('The new password needs at least 6 characters.');
    if (next !== again) return setError('The two new passwords are different.');
    setBusy(true);
    const err = await changePassword(current, next);
    setBusy(false);
    if (err) return setError(err);
    setDone(true);
  };

  const input = 'w-full rounded-lg border border-ink-200 dark:border-white/15 bg-ink-50 dark:bg-white/5 px-3 py-2.5 text-sm text-ink-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-400';

  return createPortal(
    <>
      <div className="fixed inset-0 z-[80] bg-black/50 backdrop-blur-sm animate-fade-in" onClick={onClose} />
      <div className="fixed inset-0 z-[90] flex items-center justify-center p-4 pointer-events-none">
        <div role="dialog" aria-label="Change password" className="pointer-events-auto w-[420px] max-w-full rounded-2xl border border-ink-200 dark:border-white/10 bg-white dark:bg-slate-900 p-6 shadow-2xl animate-scale-in">
          <div className="mb-5 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-accent-500">
                <KeyRound className="h-4 w-4 text-white" />
              </div>
              <h3 className="text-base font-semibold text-ink-900 dark:text-white">Change password</h3>
            </div>
            <button onClick={onClose} className="rounded-lg p-2 text-ink-400 hover:bg-ink-100 dark:hover:bg-white/10" aria-label="Close"><X className="h-5 w-5" /></button>
          </div>

          {done ? (
            <div className="space-y-4 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/15"><Check className="h-6 w-6 text-emerald-500" /></div>
              <p className="text-sm text-ink-700 dark:text-white/80">Password changed. Other computers signed in as you have been logged out.</p>
              <button onClick={onClose} className="w-full rounded-xl bg-gradient-to-r from-brand-500 to-accent-500 py-2.5 text-sm font-semibold text-white">Done</button>
            </div>
          ) : (
            <div className="space-y-3">
              <label className="block text-xs font-medium text-ink-500 dark:text-white/60">Current password
                <input type={show ? 'text' : 'password'} value={current} onChange={(e) => setCurrent(e.target.value)} className={`mt-1 ${input}`} autoComplete="current-password" autoFocus />
              </label>
              <label className="block text-xs font-medium text-ink-500 dark:text-white/60">New password (at least 6 characters)
                <input type={show ? 'text' : 'password'} value={next} onChange={(e) => setNext(e.target.value)} className={`mt-1 ${input}`} autoComplete="new-password" />
              </label>
              <label className="block text-xs font-medium text-ink-500 dark:text-white/60">New password again
                <input type={show ? 'text' : 'password'} value={again} onChange={(e) => setAgain(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} className={`mt-1 ${input}`} autoComplete="new-password" />
              </label>
              <button onClick={() => setShow((v) => !v)} className="flex items-center gap-1.5 text-xs text-ink-500 dark:text-white/50 hover:text-ink-800 dark:hover:text-white">
                {show ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}{show ? 'Hide' : 'Show'} passwords
              </button>
              {error && <p className="text-xs text-rose-500">{error}</p>}
              <button onClick={save} disabled={busy} className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-brand-500 to-accent-500 py-2.5 text-sm font-semibold text-white shadow-glow disabled:opacity-60">
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}Save new password
              </button>
            </div>
          )}
        </div>
      </div>
    </>,
    document.body,
  );
}
