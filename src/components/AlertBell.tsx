import { useEffect, useRef, useState } from 'react';
import { Bell, BellRing } from 'lucide-react';

/**
 * Bell in the top bar: number of order alerts still to check (red + yellow),
 * pulsing red while there is a red one. Click = open the Alerts page.
 * The number counts up when it changes.
 */
export function AlertBell({ red, yellow, onOpen, compact = false }: { red: number; yellow: number; onOpen: () => void; compact?: boolean }) {
  const total = red + yellow;
  const shown = useCountUp(total);
  const Icon = total ? BellRing : Bell;
  return (
    <button
      onClick={onOpen}
      title={total ? `${red} red · ${yellow} yellow order alert${total === 1 ? '' : 's'} to check — click to open` : 'Order alerts — nothing to check'}
      aria-label={`Order alerts: ${total} to check`}
      className={`relative flex items-center justify-center rounded-xl transition-all ${compact ? 'h-9 w-9' : 'h-10 w-10'} ${
        red ? 'bg-rose-500/15 text-rose-500 hover:bg-rose-500/25' : yellow ? 'bg-amber-500/15 text-amber-500 hover:bg-amber-500/25' : 'glass-card text-white/70 hover:text-white'
      }`}
    >
      {red > 0 && <span className="absolute inset-0 rounded-xl animate-ping bg-rose-500/20" style={{ animationDuration: '2.2s' }} />}
      <Icon className={`relative h-[18px] w-[18px] ${total ? 'origin-top animate-[bell-swing_2.4s_ease-in-out_infinite]' : ''}`} />
      {total > 0 && (
        <span className={`absolute -top-1.5 -right-1.5 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[10px] font-bold text-white shadow ${red ? 'bg-rose-500' : 'bg-amber-500'}`}>
          {shown > 99 ? '99+' : shown}
        </span>
      )}
      <style>{`@keyframes bell-swing { 0%, 70%, 100% { transform: rotate(0) } 75% { transform: rotate(14deg) } 80% { transform: rotate(-12deg) } 85% { transform: rotate(8deg) } 90% { transform: rotate(-5deg) } }`}</style>
    </button>
  );
}

function useCountUp(target: number): number {
  const [v, setV] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    const start = from.current;
    if (start === target) return;
    const t0 = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / 700);
      setV(Math.round(start + (target - start) * (1 - (1 - k) ** 3)));
      if (k < 1) raf = requestAnimationFrame(step);
      else from.current = target;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target]);
  return v;
}
