import { useState } from 'react';
import { Check, FileSpreadsheet } from 'lucide-react';
import { exportPage } from '@/lib/excelExport';

/**
 * Downloads everything on the current page (KPIs, charts, tables — as filtered
 * right now) as one Excel file. See lib/excelExport.ts.
 */
export function ExportButton({ pageName, notes, className = '' }: { pageName: string; notes?: string[]; className?: string }) {
  const [done, setDone] = useState(false);
  const run = () => {
    exportPage(pageName, notes);
    setDone(true);
    setTimeout(() => setDone(false), 1800);
  };
  return (
    <button
      onClick={run}
      title="Download this page's KPIs, charts and tables as an Excel file"
      className={`flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium transition-all glass-card text-ink-700 hover:border-emerald-400/60 hover:text-emerald-600 dark:text-white/80 dark:hover:text-emerald-300 ${className}`}
    >
      {done ? <Check className="h-4 w-4 text-emerald-500" /> : <FileSpreadsheet className="h-4 w-4 text-emerald-500" />}
      <span className="hidden sm:inline">{done ? 'Downloaded' : 'Export Excel'}</span>
    </button>
  );
}
