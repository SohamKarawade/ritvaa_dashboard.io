import type { LucideIcon } from 'lucide-react';
import { Sparkles } from 'lucide-react';

interface ComingSoonProps {
  title: string;
  icon: LucideIcon;
  description: string;
}

export function ComingSoon({ title, icon: Icon, description }: ComingSoonProps) {
  return (
    <div className="flex flex-col items-center justify-center min-h-[70vh] animate-fade-in-up">
      <div className="relative">
        <div className="absolute inset-0 rounded-3xl bg-gradient-to-br from-brand-500/20 to-accent-500/20 blur-2xl animate-pulse-glow" />
        <div className="relative flex h-24 w-24 items-center justify-center rounded-3xl bg-gradient-to-br from-brand-500 via-brand-600 to-accent-500 shadow-glow-lg">
          <Icon className="h-10 w-10 text-white" strokeWidth={2} />
        </div>
      </div>
      <h2 className="mt-8 font-display text-3xl font-bold gradient-text">{title}</h2>
      <p className="mt-3 max-w-md text-center text-ink-500 dark:text-white/60">{description}</p>
      <div className="mt-6 flex items-center gap-2 rounded-full glass-card px-4 py-2 text-sm text-ink-500 dark:text-white/60">
        <Sparkles className="h-4 w-4 text-brand-500 dark:text-brand-400" />
        <span>Coming soon</span>
      </div>
    </div>
  );
}
