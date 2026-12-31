interface SegmentedToggleProps {
  value: string;
  onChange: (v: string) => void;
  options: [string, string][];
}

/** Small pill switch (e.g. Daily / Weekly), same look as the Overview toggles. */
export function SegmentedToggle({ value, onChange, options }: SegmentedToggleProps) {
  return (
    <div className="inline-flex rounded-xl bg-ink-100 dark:bg-white/5 p-1 text-xs font-medium">
      {options.map(([k, label]) => (
        <button
          key={k}
          onClick={() => onChange(k)}
          className={`rounded-lg px-3 py-1.5 transition-all ${value === k
            ? 'bg-gradient-to-r from-brand-500 to-accent-500 text-white shadow'
            : 'text-ink-600 dark:text-white/60 hover:text-ink-900 dark:hover:text-white'}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
