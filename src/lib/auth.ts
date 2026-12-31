/**
 * Login is checked by the dashboard server (see dashboard/backend/auth.py).
 *
 * No usernames or passwords live in this code. The server keeps passwords only
 * as one-way hashes and gives the browser an HttpOnly session cookie that
 * JavaScript cannot read. Every data request needs that session.
 */

/** sales / carts / stock = limited logins that see only their own pages; online = no base price,
 *  no store side, no Vendor / Teams (lib/access.ts). */
export type Role = 'developer' | 'user' | 'sales' | 'carts' | 'stock' | 'online';
export interface SessionUser { username: string; role: Role }

const API_BASE = import.meta.env.VITE_API_BASE ?? '';

async function errorText(res: Response, fallback: string): Promise<string> {
  try {
    const j = await res.json();
    if (typeof j?.detail === 'string') return j.detail;
  } catch { /* ignore */ }
  return fallback;
}

/** Who is logged in (null when nobody). */
export async function currentUser(): Promise<SessionUser | null> {
  try {
    const res = await fetch(`${API_BASE}/api/auth/me`, { credentials: 'same-origin', cache: 'no-store' });
    if (!res.ok) return null;
    return (await res.json()).user as SessionUser;
  } catch {
    return null;
  }
}

export async function login(username: string, password: string): Promise<{ user?: SessionUser; error?: string }> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/api/auth/login`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: username.trim(), password }),
    });
  } catch {
    return { error: 'Could not reach the dashboard server.' };
  }
  if (!res.ok) return { error: await errorText(res, 'Incorrect username or password.') };
  return { user: (await res.json()).user as SessionUser };
}

export async function logout(): Promise<void> {
  try {
    await fetch(`${API_BASE}/api/auth/logout`, { method: 'POST', credentials: 'same-origin' });
  } catch { /* ignore */ }
}

export async function changePassword(current: string, next: string): Promise<string | null> {
  const res = await fetch(`${API_BASE}/api/auth/change-password`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ current, new: next }),
  });
  return res.ok ? null : errorText(res, 'Could not change the password.');
}

/** Record what the user does (page opened, order opened…). Never blocks the page. */
export function logActivity(action: 'page_view' | 'open_order' | 'filters' | 'open_products' | 'search' | 'export', detail = ''): void {
  try {
    void fetch(`${API_BASE}/api/activity`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, detail: detail.slice(0, 500) }),
      keepalive: true,
    }).catch(() => undefined);
  } catch { /* ignore */ }
}

/**
 * When the session runs out (12 hours idle, password changed, account
 * disabled), any data request answers 401 — send the user back to the login.
 */
export function watchForLogout(onLoggedOut: () => void): () => void {
  const original = window.fetch.bind(window);
  const wrapped: typeof window.fetch = async (input, init) => {
    const res = await original(input, init);
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (res.status === 401 && url.includes('/api/') && !url.includes('/api/auth/')) onLoggedOut();
    return res;
  };
  window.fetch = wrapped;
  return () => { window.fetch = original; };
}

/** Shared JSON helper for the Developer page. */
export async function adminFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    credentials: 'same-origin',
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  if (!res.ok) throw new Error(await errorText(res, `Request failed (${res.status})`));
  return res.json() as Promise<T>;
}
