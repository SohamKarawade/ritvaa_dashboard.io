import { useRef, type ReactNode } from 'react';
import { ExportCardContext } from '@/lib/excelExport';

interface ChartCardProps {
  title: string;
  subtitle?: string;
  children: ReactNode;
  className?: string;
  delay?: number;
  icon?: ReactNode;
  /** Controls shown on the right of the title (e.g. a toggle). */
  actions?: ReactNode;
  /** Let the chart stretch to the full card height (cards in a row share one height). */
  fill?: boolean;
}

export function ChartCard({ title, subtitle, children, className = '', delay = 0, icon, actions, fill = false }: ChartCardProps) {
  // The charts / tables inside register their numbers for the Excel export under this title.
  const ref = useRef<HTMLDivElement>(null);
  return (
    <ExportCardContext.Provider value={{ title, subtitle, ref }}>
    <div
      ref={ref}
      data-export-title={title}
      data-export-subtitle={subtitle}
      className={`glass-card rounded-2xl p-4 sm:p-5 transition-all duration-300 hover:shadow-card dark:hover:shadow-card-dark animate-fade-in-up ${fill ? 'flex flex-col' : ''} ${className}`}
      style={{ animationDelay: `${delay}s` }}
    >
      <div className="flex items-start justify-between gap-3 flex-wrap mb-4">
        <div>
          <div className="flex items-center gap-2">
            {icon}
            <h3 className="text-sm font-semibold text-ink-900 dark:text-white">{title}</h3>
          </div>
          {subtitle && <p className="mt-0.5 text-xs text-ink-500 dark:text-white/50">{subtitle}</p>}
        </div>
        {actions && <div className="flex items-center gap-2 flex-wrap">{actions}</div>}
      </div>
      {fill ? <div className="flex min-h-0 flex-1 flex-col">{children}</div> : children}
    </div>
    </ExportCardContext.Provider>
  );
}
