import { useEffect, useRef } from 'react';
import type { ThemeMode } from '@/lib/types';
import type { StoreView } from '@/components/Sidebar';
import { openSkuDetail } from '@/components/StockDetail';

/**
 * The store (Odoo) dashboard is a separate app. The backend serves its build
 * at /store/ (see dashboard/backend/app.py) and we show it here in a frame.
 *
 * It uses the same theme as this dashboard. The frame is transparent, so this
 * page's background shows straight through, and the Light/Dark choice is sent
 * to it whenever it changes.
 */
export function StoreDashboard({ theme, view, onViewChange }: {
  theme: ThemeMode;
  /** Customer or Product Analysis — picked in the sidebar. */
  view: StoreView;
  /** The store page switched view itself (e.g. Back from a product page). */
  onViewChange?: (view: StoreView) => void;
}) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  // Only the first theme / view go in the URL — later changes are sent as
  // messages, so switching doesn't reload the store page.
  const initialTheme = useRef(theme);
  const initialView = useRef(view);

  const send = (msg: Record<string, string>) => {
    frameRef.current?.contentWindow?.postMessage(msg, window.location.origin);
  };
  const sendTheme = () => send({ type: 'oms-theme', theme });
  const sendView = () => send({ type: 'oms-store-view', view });

  useEffect(sendTheme, [theme]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(sendView, [view]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.source !== frameRef.current?.contentWindow) return;
      const d = e.data as { type?: string; view?: string; sku?: string; list?: string[] };
      // A product clicked on a store product page: show everything about it here (over the frame)
      if (d?.type === 'oms-open-sku' && typeof d.sku === 'string') {
        openSkuDetail(d.sku, Array.isArray(d.list) ? d.list.filter((x) => typeof x === 'string') : undefined);
        return;
      }
      if (d?.type === 'oms-store-view-changed' && (d.view === 'customer' || d.view === 'product' || d.view === 'calendar')) onViewChange?.(d.view);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [onViewChange]);

  return (
    <iframe
      ref={frameRef}
      src={`/store/?theme=${initialTheme.current}&view=${initialView.current}`}
      title="Store Dashboard"
      onLoad={() => { sendTheme(); sendView(); }}
      className="block w-full border-0 bg-transparent"
      style={{ height: '100vh', colorScheme: 'normal' }}
    />
  );
}
