import { exportDataSheets } from '@/lib/excelExport';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ShieldCheck, UserPlus, Users, Activity, KeyRound, Trash2, Ban, CheckCircle2, RefreshCw, Download,
  AlertTriangle, Search, Wand2, Eye, EyeOff, Loader2, LogIn, Crown,
} from 'lucide-react';
import { adminFetch, type SessionUser } from '@/lib/auth';

interface UserRow {
  username: string; role: 'developer' | 'user' | 'sales' | 'carts' | 'stock' | 'online'; active: boolean; note: string | null;
  created_at: string; created_by: string | null; last_login: string | null;
  login_count: number; password_changed_at: string | null; online: number;
}
interface ActivityRow { at: string; username: string | null; action: string; detail: string | null; ip: string | null; user_agent: string | null }
interface ActivityResp { rows: ActivityRow[]; total: number; summary: { logins_today: number; failed_today: number; active_users_7d: number } }

const ACTIONS: Record<string, { label: string; cls: string }> = {
  login: { label: 'Logged in', cls: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300' },
  logout: { label: 'Logged out', cls: 'bg-slate-500/15 text-slate-600 dark:text-slate-300' },
  login_failed: { label: 'Failed login', cls: 'bg-rose-500/15 text-rose-600 dark:text-rose-300' },
  login_blocked: { label: 'Blocked (too many tries)', cls: 'bg-rose-500/25 text-rose-700 dark:text-rose-200' },
  page_view: { label: 'Opened page', cls: 'bg-brand-500/15 text-brand-600 dark:text-brand-300' },
  open_order: { label: 'Opened order', cls: 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-300' },
  open_products: { label: 'Opened products', cls: 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-300' },
  filters: { label: 'Changed filters', cls: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300' },
  search: { label: 'Searched', cls: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300' },
  export: { label: 'Exported', cls: 'bg-amber-500/15 text-amber-600 dark:text-amber-300' },
  password_changed: { label: 'Changed own password', cls: 'bg-amber-500/15 text-amber-600 dark:text-amber-300' },
  password_change_failed: { label: 'Password change failed', cls: 'bg-rose-500/15 text-rose-600 dark:text-rose-300' },
  password_reset: { label: 'Reset a password', cls: 'bg-amber-500/15 text-amber-600 dark:text-amber-300' },
  user_created: { label: 'Created user', cls: 'bg-violet-500/15 text-violet-600 dark:text-violet-300' },
  user_updated: { label: 'Changed user', cls: 'bg-violet-500/15 text-violet-600 dark:text-violet-300' },
  user_deleted: { label: 'Deleted user', cls: 'bg-rose-500/15 text-rose-600 dark:text-rose-300' },
};

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';

function browserOf(ua: string | null): string {
  if (!ua) return '—';
  const b = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : ua.split(' ')[0];
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone/iPad' : /Mac OS/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
  return os ? `${b} · ${os}` : b;
}

function randomPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789@#$%';
  const a = new Uint32Array(12);
  crypto.getRandomValues(a);
  return Array.from(a, (x) => chars[x % chars.length]).join('');
}

const inputCls = 'w-full rounded-lg border border-ink-200 dark:border-white/15 bg-ink-50 dark:bg-white/5 px-3 py-2 text-sm text-ink-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-400 dark:[color-scheme:dark]';

export function Developer({ me }: { me: SessionUser }) {
  const [tab, setTab] = useState<'users' | 'activity'>('users');
  return (
    <div className="px-3 py-4 sm:px-6 sm:py-6 space-y-4 sm:space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-accent-500 shadow-glow">
            <ShieldCheck className="h-5 w-5 text-white" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-ink-900 dark:text-white">Developer</h2>
            <p className="text-xs text-ink-500 dark:text-white/50">Logins, passwords and the activity log · only developers see this page</p>
          </div>
        </div>
        <div className="inline-flex rounded-xl bg-ink-100 dark:bg-white/5 p-1 text-sm font-medium">
          {([['users', 'Users', Users], ['activity', 'Activity log', Activity]] as const).map(([k, label, Icon]) => (
            <button key={k} onClick={() => setTab(k)}
              className={`flex items-center gap-2 rounded-lg px-4 py-2 transition-all ${tab === k ? 'bg-gradient-to-r from-brand-500 to-accent-500 text-white shadow' : 'text-ink-600 dark:text-white/60 hover:text-ink-900 dark:hover:text-white'}`}>
              <Icon className="h-4 w-4" />{label}
            </button>
          ))}
        </div>
      </div>
      {tab === 'users' ? <UsersTab me={me} /> : <ActivityTab />}
    </div>
  );
}

// ---------------------------------------------------------------------------
//  Users
// ---------------------------------------------------------------------------

function UsersTab({ me }: { me: SessionUser }) {
  const [users, setUsers] = useState<UserRow[] | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [resetFor, setResetFor] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { setUsers(await adminFetch<UserRow[]>('/api/admin/users')); }
    catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const act = async (key: string, fn: () => Promise<unknown>, okText: string) => {
    setBusy(key); setMsg(null);
    try { await fn(); setMsg({ ok: true, text: okText }); await load(); }
    catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    finally { setBusy(null); }
  };

  const hasTemp = users?.some((u) => u.username.toLowerCase() === 'temp');
  const devs = users?.filter((u) => u.role === 'developer' && u.active).length ?? 0;

  return (
    <div className="space-y-6">
      {hasTemp && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-5 py-4 text-sm text-amber-800 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <b>The temporary login temp is still active.</b> Create your own developer account below, log in with it,
            then delete <b>temp</b> here. Anyone who knows temp / temp can open the dashboard until you do.
          </div>
        </div>
      )}

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          ['Users', users?.length ?? '—', Users],
          ['Developers', devs, Crown],
          ['Online now', users?.filter((u) => u.online > 0).length ?? '—', CheckCircle2],
          ['Disabled', users?.filter((u) => !u.active).length ?? '—', Ban],
        ].map(([label, value, Icon]) => {
          const I = Icon as typeof Users;
          return (
            <div key={label as string} className="glass-card rounded-2xl p-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium uppercase tracking-wider text-ink-500 dark:text-white/55">{label as string}</p>
                <I className="h-4 w-4 text-brand-500" />
              </div>
              <p className="mt-2 text-2xl font-bold text-ink-900 dark:text-white">{value as string | number}</p>
            </div>
          );
        })}
      </div>

      <CreateUser onCreated={(name) => { setMsg({ ok: true, text: `User ${name} created.` }); void load(); }} />

      {msg && (
        <p className={`rounded-xl px-4 py-2.5 text-sm ${msg.ok ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'bg-rose-500/10 text-rose-700 dark:text-rose-300'}`}>{msg.text}</p>
      )}

      {/* Table */}
      <div className="glass-card rounded-2xl p-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-ink-900 dark:text-white">All logins</h3>
          <button onClick={() => void load()} className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs text-ink-600 dark:text-white/60 hover:bg-ink-100 dark:hover:bg-white/10"><RefreshCw className="h-3.5 w-3.5" />Refresh</button>
        </div>
        {!users ? (
          <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-brand-500" /></div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-sm">
              <thead>
                <tr className="border-b border-ink-200 dark:border-white/10 text-left text-[11px] uppercase tracking-wider text-ink-500 dark:text-white/50">
                  <th className="px-3 py-2">User</th><th className="px-3 py-2">Role</th><th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Last login</th><th className="px-3 py-2 text-right">Logins</th>
                  <th className="px-3 py-2">Created</th><th className="px-3 py-2">Password set</th><th className="px-3 py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => {
                  const self = u.username.toLowerCase() === me.username.toLowerCase();
                  return (
                    <tr key={u.username} className="border-b border-ink-100 dark:border-white/5 align-top">
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-2">
                          <span className={`h-2 w-2 rounded-full ${u.online ? 'bg-emerald-500' : 'bg-ink-300 dark:bg-white/20'}`} title={u.online ? 'Online now' : 'Offline'} />
                          <span className="font-semibold text-ink-900 dark:text-white">{u.username}</span>
                          {self && <span className="rounded-full bg-brand-500/15 px-2 py-0.5 text-[10px] font-semibold text-brand-600 dark:text-brand-300">YOU</span>}
                        </div>
                        {u.note && <p className="mt-0.5 max-w-[240px] text-xs text-ink-500 dark:text-white/45">{u.note}</p>}
                      </td>
                      <td className="px-3 py-3">
                        <span className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${u.role === 'developer' ? 'bg-violet-500/15 text-violet-600 dark:text-violet-300' : u.role === 'sales' ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300' : u.role === 'carts' ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300' : u.role === 'stock' ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : u.role === 'online' ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300' : 'bg-ink-100 dark:bg-white/10 text-ink-700 dark:text-white/80'}`}>
                          {u.role === 'developer' ? 'Developer' : u.role === 'sales' ? 'Online Sales only' : u.role === 'carts' ? 'Abandoned Cart & Alerts only' : u.role === 'stock' ? 'Stock pages only' : u.role === 'online' ? 'Online only' : 'User'}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        <span className={`text-xs font-semibold ${u.active ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>{u.active ? 'Active' : 'Disabled'}</span>
                      </td>
                      <td className="px-3 py-3 text-ink-600 dark:text-white/70 whitespace-nowrap">{when(u.last_login)}</td>
                      <td className="px-3 py-3 text-right tabular-nums text-ink-700 dark:text-white/80">{u.login_count}</td>
                      <td className="px-3 py-3 text-xs text-ink-500 dark:text-white/50 whitespace-nowrap">{when(u.created_at)}<br />by {u.created_by ?? '—'}</td>
                      <td className="px-3 py-3 text-xs text-ink-500 dark:text-white/50 whitespace-nowrap">{when(u.password_changed_at)}</td>
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          <Btn icon={KeyRound} label="Reset password" onClick={() => setResetFor(resetFor === u.username ? null : u.username)} />
                          {!self && (
                            <Btn icon={Crown} label={u.role === 'user' ? 'Make developer' : 'Make user'} busy={busy === `role-${u.username}`}
                              onClick={() => act(`role-${u.username}`, () => adminFetch(`/api/admin/users/${encodeURIComponent(u.username)}`, { method: 'PATCH', body: JSON.stringify({ role: u.role === 'user' ? 'developer' : 'user' }) }), `${u.username} is now a ${u.role === 'user' ? 'developer' : 'user'}.`)} />
                          )}
                          {!self && (
                            <Btn icon={u.active ? Ban : CheckCircle2} label={u.active ? 'Disable' : 'Enable'} busy={busy === `act-${u.username}`}
                              onClick={() => act(`act-${u.username}`, () => adminFetch(`/api/admin/users/${encodeURIComponent(u.username)}`, { method: 'PATCH', body: JSON.stringify({ active: !u.active }) }), `${u.username} ${u.active ? 'disabled — logged out everywhere' : 'enabled'}.`)} />
                          )}
                          {!self && (confirmDelete === u.username ? (
                            <>
                              <Btn icon={Trash2} label="Yes, delete" danger busy={busy === `del-${u.username}`}
                                onClick={() => act(`del-${u.username}`, () => adminFetch(`/api/admin/users/${encodeURIComponent(u.username)}`, { method: 'DELETE' }), `${u.username} deleted.`).then(() => setConfirmDelete(null))} />
                              <Btn label="Cancel" onClick={() => setConfirmDelete(null)} />
                            </>
                          ) : (
                            <Btn icon={Trash2} label="Delete" danger onClick={() => setConfirmDelete(u.username)} />
                          ))}
                        </div>
                        {resetFor === u.username && (
                          <ResetPassword username={u.username} onDone={(text) => { setResetFor(null); setMsg({ ok: true, text }); void load(); }} onError={(text) => setMsg({ ok: false, text })} />
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-3 text-xs text-ink-500 dark:text-white/40">
          You can create as many logins as you like. Passwords are stored only as one-way hashes — nobody can read them,
          so a forgotten password is reset, never shown. Disabling or resetting a user logs them out on every computer at once.
        </p>
      </div>
    </div>
  );
}

function Btn({ icon: Icon, label, onClick, danger, busy }: { icon?: typeof Users; label: string; onClick: () => void; danger?: boolean; busy?: boolean }) {
  return (
    <button onClick={onClick} disabled={busy}
      className={`flex items-center gap-1 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ${danger
        ? 'border-rose-500/30 text-rose-600 dark:text-rose-300 hover:bg-rose-500/10'
        : 'border-ink-200 dark:border-white/10 text-ink-700 dark:text-white/75 hover:bg-ink-100 dark:hover:bg-white/10'}`}>
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : Icon && <Icon className="h-3.5 w-3.5" />}{label}
    </button>
  );
}

function CreateUser({ onCreated }: { onCreated: (name: string) => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'user' | 'developer' | 'sales' | 'carts' | 'stock' | 'online'>('user');
  const [note, setNote] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const create = async () => {
    setError('');
    if (!username.trim() || !password) return setError('Enter a username and a password.');
    setBusy(true);
    try {
      await adminFetch('/api/admin/users', { method: 'POST', body: JSON.stringify({ username: username.trim(), password, role, note }) });
      onCreated(username.trim());
      setUsername(''); setPassword(''); setNote(''); setRole('user'); setShow(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="glass-card rounded-2xl p-5">
      <div className="mb-4 flex items-center gap-2">
        <UserPlus className="h-4 w-4 text-brand-500" />
        <h3 className="text-sm font-semibold text-ink-900 dark:text-white">Create a login</h3>
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-[1fr_1.2fr_170px_1fr_auto] xl:items-end">
        <label className="text-xs font-medium text-ink-500 dark:text-white/60">Username
          <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="e.g. ravi or ravi@ritvaa.in" className={`mt-1 ${inputCls}`} autoComplete="off" />
        </label>
        <label className="text-xs font-medium text-ink-500 dark:text-white/60">Password (at least 6 characters)
          <div className="relative mt-1">
            <input type={show ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} className={`${inputCls} pr-20`} autoComplete="new-password" />
            <div className="absolute right-1.5 top-1/2 flex -translate-y-1/2 gap-0.5">
              <button type="button" onClick={() => { setPassword(randomPassword()); setShow(true); }} title="Make a strong password" className="rounded p-1.5 text-ink-400 hover:text-brand-500"><Wand2 className="h-4 w-4" /></button>
              <button type="button" onClick={() => setShow((v) => !v)} title={show ? 'Hide' : 'Show'} className="rounded p-1.5 text-ink-400 hover:text-ink-700 dark:hover:text-white">{show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button>
            </div>
          </div>
        </label>
        <label className="text-xs font-medium text-ink-500 dark:text-white/60">Role
          <select value={role} onChange={(e) => setRole(e.target.value as 'user' | 'developer' | 'sales' | 'carts' | 'stock' | 'online')} className={`mt-1 ${inputCls}`}>
            <option value="user">User — sees the dashboard</option>
            <option value="developer">Developer — also this page</option>
            <option value="sales">Online Sales only — just that page</option>
            <option value="carts">Abandoned Cart &amp; Alerts only — just those two pages</option>
            <option value="stock">Stock pages only — Stock pages + Store Stock Changes</option>
            <option value="online">Online only — no base price, store, Vendor, EOD, Stock Changes or Teams</option>
          </select>
        </label>
        <label className="text-xs font-medium text-ink-500 dark:text-white/60">Note (optional)
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Accounts team" className={`mt-1 ${inputCls}`} />
        </label>
        <button onClick={create} disabled={busy}
          className="flex h-[38px] items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-brand-500 to-accent-500 px-5 text-sm font-semibold text-white shadow-glow disabled:opacity-60">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}Create
        </button>
      </div>
      {error && <p className="mt-3 text-xs text-rose-500">{error}</p>}
      <p className="mt-3 text-xs text-ink-500 dark:text-white/40">Tip: use the wand to make a strong password, copy it, and give it to the person — they can change it later with “Change password”.</p>
    </div>
  );
}

function ResetPassword({ username, onDone, onError }: { username: string; onDone: (t: string) => void; onError: (t: string) => void }) {
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (pw.length < 6) return onError('The new password needs at least 6 characters.');
    setBusy(true);
    try {
      await adminFetch(`/api/admin/users/${encodeURIComponent(username)}/password`, { method: 'POST', body: JSON.stringify({ password: pw }) });
      onDone(`New password set for ${username} — they were logged out everywhere.`);
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-2 flex justify-end gap-1.5">
      <input type="text" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="New password" className={`${inputCls} max-w-[200px] py-1.5 text-xs`} autoFocus onKeyDown={(e) => e.key === 'Enter' && save()} />
      <Btn icon={Wand2} label="Make" onClick={() => setPw(randomPassword())} />
      <Btn icon={KeyRound} label="Save" busy={busy} onClick={save} />
    </div>
  );
}

// ---------------------------------------------------------------------------
//  Activity log
// ---------------------------------------------------------------------------

function ActivityTab() {
  const [users, setUsers] = useState<string[]>([]);
  const [f, setF] = useState({ user: '', action: '', from: '', to: '', search: '' });
  const [data, setData] = useState<ActivityResp | null>(null);
  const [rows, setRows] = useState<ActivityRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const query = useMemo(() => {
    const p = new URLSearchParams();
    Object.entries(f).forEach(([k, v]) => { if (v.trim()) p.set(k, v.trim()); });
    return p;
  }, [f]);

  const load = useCallback(async (offset = 0) => {
    setLoading(true); setError('');
    try {
      const p = new URLSearchParams(query);
      p.set('limit', '200'); p.set('offset', String(offset));
      const d = await adminFetch<ActivityResp>(`/api/admin/activity?${p}`);
      setData(d);
      setRows((r) => (offset ? [...r, ...d.rows] : d.rows));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [query]);

  useEffect(() => { const t = setTimeout(() => void load(0), 250); return () => clearTimeout(t); }, [load]);
  useEffect(() => { adminFetch<UserRow[]>('/api/admin/users').then((u) => setUsers(u.map((x) => x.username))).catch(() => undefined); }, []);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {[
          ['Logins in the last 24 h', data?.summary.logins_today, LogIn, 'text-emerald-500'],
          ['Failed logins in the last 24 h', data?.summary.failed_today, AlertTriangle, 'text-rose-500'],
          ['People active in the last 7 days', data?.summary.active_users_7d, Users, 'text-brand-500'],
        ].map(([label, value, Icon, cls]) => {
          const I = Icon as typeof Users;
          return (
            <div key={label as string} className="glass-card rounded-2xl p-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium uppercase tracking-wider text-ink-500 dark:text-white/55">{label as string}</p>
                <I className={`h-4 w-4 ${cls as string}`} />
              </div>
              <p className="mt-2 text-2xl font-bold text-ink-900 dark:text-white">{(value as number | undefined) ?? '—'}</p>
            </div>
          );
        })}
      </div>

      <div className="glass-card rounded-2xl p-5">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3 xl:grid-cols-[1fr_1fr_150px_150px_1.4fr_auto] xl:items-end">
          <label className="text-xs font-medium text-ink-500 dark:text-white/60">User
            <select value={f.user} onChange={(e) => setF({ ...f, user: e.target.value })} className={`mt-1 ${inputCls}`}>
              <option value="">Everyone</option>
              {users.map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
          </label>
          <label className="text-xs font-medium text-ink-500 dark:text-white/60">What
            <select value={f.action} onChange={(e) => setF({ ...f, action: e.target.value })} className={`mt-1 ${inputCls}`}>
              <option value="">Everything</option>
              {Object.entries(ACTIONS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </label>
          <label className="text-xs font-medium text-ink-500 dark:text-white/60">From
            <input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} className={`mt-1 ${inputCls}`} />
          </label>
          <label className="text-xs font-medium text-ink-500 dark:text-white/60">To
            <input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} className={`mt-1 ${inputCls}`} />
          </label>
          <label className="text-xs font-medium text-ink-500 dark:text-white/60">Search (page, order, IP…)
            <div className="relative mt-1">
              <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
              <input value={f.search} onChange={(e) => setF({ ...f, search: e.target.value })} className={`${inputCls} pl-8`} />
            </div>
          </label>
          <div className="flex gap-2">
            <button onClick={() => void load(0)} className="flex h-[38px] items-center gap-1.5 rounded-lg border border-ink-200 dark:border-white/10 px-3 text-sm text-ink-700 dark:text-white/75 hover:bg-ink-100 dark:hover:bg-white/10">
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button onClick={() => void adminFetch<{ rows: { at: string; username: string; action: string; detail: string; ip: string }[] }>(`/api/admin/activity?${query}&limit=5000`).then((d) => exportDataSheets('Activity', [{ name: 'Activity', title: 'Activity', lines: [], rows: d.rows.map((x) => ({ Time: new Date(x.at).toLocaleString('en-IN'), User: x.username, Action: x.action, Detail: x.detail, IP: x.ip })), empty: 'No activity' }]))}
              className="flex h-[38px] items-center gap-1.5 rounded-lg bg-gradient-to-r from-brand-500 to-accent-500 px-4 text-sm font-semibold text-white shadow-glow">
              <Download className="h-4 w-4" />Excel
            </button>
          </div>
        </div>
      </div>

      <div className="glass-card rounded-2xl p-5">
        <p className="mb-3 text-xs text-ink-500 dark:text-white/50">
          {data ? `${data.total.toLocaleString('en-IN')} entries` : 'Loading…'} · newest first · also saved as monthly text files in dashboard\logs on the server PC
        </p>
        {error && <p className="mb-3 text-sm text-rose-500">{error}</p>}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead>
              <tr className="border-b border-ink-200 dark:border-white/10 text-left text-[11px] uppercase tracking-wider text-ink-500 dark:text-white/50">
                <th className="px-3 py-2">Date &amp; time</th><th className="px-3 py-2">User</th><th className="px-3 py-2">What</th>
                <th className="px-3 py-2">Detail</th><th className="px-3 py-2">Computer (IP)</th><th className="px-3 py-2">Browser</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const a = ACTIONS[r.action] ?? { label: r.action, cls: 'bg-ink-100 dark:bg-white/10 text-ink-700 dark:text-white/80' };
                return (
                  <tr key={`${r.at}-${i}`} className="border-b border-ink-100 dark:border-white/5">
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums text-ink-600 dark:text-white/70">
                      {new Date(r.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                    </td>
                    <td className="px-3 py-2 font-medium text-ink-900 dark:text-white">{r.username ?? '—'}</td>
                    <td className="px-3 py-2"><span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${a.cls}`}>{a.label}</span></td>
                    <td className="max-w-[360px] px-3 py-2 text-ink-600 dark:text-white/70"><span className="line-clamp-2 break-words" title={r.detail ?? ''}>{r.detail || '—'}</span></td>
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-xs text-ink-500 dark:text-white/55">{r.ip || '—'}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-xs text-ink-500 dark:text-white/55" title={r.user_agent ?? ''}>{browserOf(r.user_agent)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {data && rows.length === 0 && !loading && <p className="py-8 text-center text-sm text-ink-500 dark:text-white/50">Nothing found.</p>}
          {data && rows.length < data.total && (
            <div className="mt-3 text-center">
              <button onClick={() => void load(rows.length)} disabled={loading} className="rounded-xl px-4 py-2 text-xs font-semibold text-brand-600 dark:text-brand-300 hover:bg-brand-500/10">
                {loading ? 'Loading…' : `Show more (${(data.total - rows.length).toLocaleString('en-IN')} older)`}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
