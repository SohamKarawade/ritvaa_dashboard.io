import { useState } from 'react';

/**
 * Filters with "click a chart to filter" (click the same thing again to undo,
 * Reset puts back what was there before the clicks). Same rules as the online
 * dashboard's filters in App.tsx; used by the Store pages.
 */
export function useCrossFilters<F extends object>(initial: F) {
  const [filters, setFilters] = useState<F>(initial);
  const [clickPrev, setClickPrev] = useState<Partial<F>>({});
  const same = (a: unknown, b: unknown) => (a ?? '') === (b ?? '');

  const apply = (patch: Partial<F>) => {
    const keys = Object.keys(patch) as (keyof F)[];
    if (keys.every((k) => same(filters[k], patch[k]))) {
      // Second click on the same item: undo just that.
      const undo = new Set<keyof F>(keys);
      if (undo.has('dateRange' as keyof F)) { undo.add('customStart' as keyof F); undo.add('customEnd' as keyof F); }
      const restore: Partial<F> = {};
      const nextPrev: Partial<F> = { ...clickPrev };
      for (const k of undo) {
        if (k in clickPrev) { restore[k] = clickPrev[k]; delete nextPrev[k]; }
      }
      setFilters((f) => ({ ...f, ...restore }));
      setClickPrev(nextPrev);
      return;
    }
    const nextPrev: Partial<F> = { ...clickPrev };
    for (const k of keys) if (!(k in nextPrev)) nextPrev[k] = filters[k];
    setClickPrev(nextPrev);
    setFilters((f) => ({ ...f, ...patch }));
  };

  const clickedKeys = (Object.keys(clickPrev) as (keyof F)[]).filter((k) => !same(filters[k], clickPrev[k]));
  const reset = () => { setFilters((f) => ({ ...f, ...clickPrev })); setClickPrev({}); };
  const resetAll = (to: F) => { setFilters(to); setClickPrev({}); };
  return { filters, setFilters, apply, clickedKeys, reset, resetAll };
}
