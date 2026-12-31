import { useEffect, useRef, useState } from 'react';

/**
 * Generic animated value hook using requestAnimationFrame with easeOutCubic.
 * Animates from previous value to new value whenever `value` changes.
 */
export function useAnimatedValue(value: number, duration = 800): number {
  const [display, setDisplay] = useState(value);
  const fromRef = useRef(value);
  const rafRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    const from = fromRef.current;
    if (from === value) return;
    const start = performance.now();

    function tick(now: number) {
      const elapsed = now - start;
      const t = Math.min(elapsed / duration, 1);
      const eased = 1 - Math.pow(1 - t, 3); // easeOutCubic
      setDisplay(from + (value - from) * eased);
      if (t < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        fromRef.current = value;
      }
    }

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      fromRef.current = value;
    };
  }, [value, duration]);

  return display;
}

/**
 * Returns a progress value (0 → 1) that animates once when the element enters the viewport.
 */
export function useRevealProgress<T extends HTMLElement = HTMLDivElement>(duration = 1000): [React.RefObject<T>, number] {
  const ref = useRef<T>(null);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    let raf = 0;
    let started = false;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && !started) {
          started = true;
          const start = performance.now();
          function tick(now: number) {
            const t = Math.min((now - start) / duration, 1);
            const eased = 1 - Math.pow(1 - t, 3);
            setProgress(eased);
            if (t < 1) raf = requestAnimationFrame(tick);
          }
          raf = requestAnimationFrame(tick);
          observer.disconnect();
        }
      },
      { threshold: 0.15 }
    );
    observer.observe(el);
    return () => {
      observer.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [duration]);

  return [ref, progress];
}

/**
 * Width of an element in screen pixels (follows resizes). Charts draw at the
 * real width, so text and lines are never squeezed or stretched on phones.
 */
export function useElementWidth<T extends HTMLElement = HTMLDivElement>(fallback = 800): [React.RefObject<T>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => {
      const w = Math.round(el.getBoundingClientRect().width);
      if (w > 0) setWidth((prev) => (Math.abs(prev - w) >= 1 ? w : prev));
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

/** Indexes of x-axis labels to show so they never overlap (always keeps the last one). */
export function labelIndexes(count: number, plotWidth: number, minGap = 64): Set<number> {
  const out = new Set<number>();
  if (count <= 0) return out;
  const max = Math.max(2, Math.floor(plotWidth / minGap));
  const step = Math.max(1, Math.ceil(count / max));
  let last = -1;
  for (let i = 0; i < count; i += step) { out.add(i); last = i; }
  if (last !== count - 1) {
    if (count - 1 - last < step * 0.6 && last > 0) out.delete(last);
    out.add(count - 1);
  }
  return out;
}
