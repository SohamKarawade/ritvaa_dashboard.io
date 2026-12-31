/**
 * Settings → Pages: pages that are hidden by default (so the menu stays short) and
 * can be switched on again. Saved on this computer (each browser has its own choice).
 * A hidden page is not in the menu and can't be opened.
 */
import { useEffect, useState } from 'react';
import type { PageKey } from './types';

export type OptionalPage = 'assistant' | 'trending' | 'stock-health' | 'stock-dead';

export const OPTIONAL_PAGES: { key: OptionalPage; label: string; note: string }[] = [
  { key: 'assistant', label: 'AI Assistant', note: 'Ask questions about the data, plus the robot pop-up' },
  { key: 'trending', label: 'Trending', note: 'Now on the Products page as "Trending" and "Rising demand"' },
  { key: 'stock-health', label: 'Restock Status', note: 'Now on the Products page as "Needs restock", "Running low", "Out of stock"' },
  { key: 'stock-dead', label: 'Slow & Dead Stock', note: 'Now on the Products page as "Stop selling"' },
];

const KEY = 'ritvaa-pages-on';
const EVENT = 'ritvaa-pages-on';

function read(): Set<OptionalPage> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '["assistant","trending","stock-health","stock-dead"]');
    return new Set(Array.isArray(v) ? v.filter((x) => OPTIONAL_PAGES.some((p) => p.key === x)) : []);
  } catch { return new Set(); }
}

export function pageOn(key: OptionalPage): boolean { return read().has(key); }

/** Is this page allowed to open (optional pages only when switched on)? */
export function pageAllowed(page: PageKey, on: Set<OptionalPage>): boolean {
  return !OPTIONAL_PAGES.some((p) => p.key === page) || on.has(page as OptionalPage);
}

export function usePagesOn(): [Set<OptionalPage>, (key: OptionalPage, on: boolean) => void] {
  const [on, setOn] = useState<Set<OptionalPage>>(read);
  useEffect(() => {
    const sync = () => setOn(read());
    window.addEventListener(EVENT, sync);
    window.addEventListener('storage', sync);
    return () => { window.removeEventListener(EVENT, sync); window.removeEventListener('storage', sync); };
  }, []);
  const set = (key: OptionalPage, value: boolean) => {
    const next = read();
    if (value) next.add(key); else next.delete(key);
    try { localStorage.setItem(KEY, JSON.stringify([...next])); } catch { /* not saved */ }
    window.dispatchEvent(new Event(EVENT));
  };
  return [on, set];
}
