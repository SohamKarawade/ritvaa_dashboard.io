/**
 * Single click vs double click on a chart element.
 *
 * Single click -> filter the dashboard by that element.
 * Double click -> open the product (image) page for that element.
 *
 * A double click also fires two single clicks first, so the single-click
 * action waits a moment (DOUBLE_CLICK_MS) and is cancelled if a second click
 * arrives. Keyboard Enter/Space counts as a single click straight away.
 */

const DOUBLE_CLICK_MS = 260;
let pending: ReturnType<typeof setTimeout> | null = null;

export interface ChartClick {
  onSelect?: (index: number) => void;
  onOpen?: (index: number) => void;
}

export function chartClickHandler(index: number, { onSelect, onOpen }: ChartClick) {
  return (e: { detail: number; stopPropagation?: () => void }) => {
    e.stopPropagation?.();
    if (!onSelect && !onOpen) return;
    if (pending) {
      clearTimeout(pending);
      pending = null;
    }
    if (e.detail >= 2) {
      onOpen?.(index);
      return;
    }
    if (e.detail === 0 || !onOpen) {
      onSelect?.(index);
      return;
    }
    pending = setTimeout(() => {
      pending = null;
      onSelect?.(index);
    }, DOUBLE_CLICK_MS);
  };
}

/** Props for anything clickable inside a chart (adds keyboard support). */
export function clickableProps(index: number, handlers: ChartClick, label: string) {
  if (!handlers.onSelect && !handlers.onOpen) return {};
  const click = chartClickHandler(index, handlers);
  return {
    role: 'button' as const,
    tabIndex: 0,
    title: handlers.onOpen ? `${label} — click to filter, double-click to see products` : `${label} — click to filter`,
    onClick: click,
    onKeyDown: (e: { key: string; preventDefault: () => void }) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        click({ detail: 0 });
      }
    },
  };
}
