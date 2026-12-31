import type { ThemeMode } from '@/lib/types';

interface GradientBackgroundProps {
  theme: ThemeMode;
}

export function GradientBackground({ theme }: GradientBackgroundProps) {
  const isDark = theme === 'dark';

  return (
    <div className="fixed inset-0 overflow-hidden pointer-events-none" style={{ zIndex: 0 }}>
      {/* Base gradient — dark for dark mode, light for light mode */}
      <div
        className="absolute inset-0 transition-all duration-700"
        style={{
          background: isDark
            ? 'linear-gradient(135deg, #05070f 0%, #070d20 25%, #0a1730 55%, #0c2140 85%, #10315c 100%)'
            : 'linear-gradient(135deg, #e8f1fb 0%, #d6e8f7 25%, #c0dbf2 55%, #a9cdf0 85%, #92c0ee 100%)',
        }}
      />

      {/* Floating gradient orbs for depth */}
      <div
        className="absolute -top-32 -left-32 h-[600px] w-[600px] rounded-full blur-3xl transition-all duration-700"
        style={{
          background: isDark
            ? 'radial-gradient(circle, #1e3a8a, transparent 70%)'
            : 'radial-gradient(circle, #60a5fa, transparent 70%)',
          opacity: isDark ? 0.3 : 0.35,
        }}
      />
      <div
        className="absolute top-1/3 -right-40 h-[700px] w-[700px] rounded-full blur-3xl transition-all duration-700"
        style={{
          background: isDark
            ? 'radial-gradient(circle, #0e7490, transparent 70%)'
            : 'radial-gradient(circle, #38bdf8, transparent 70%)',
          opacity: isDark ? 0.24 : 0.3,
        }}
      />
      <div
        className="absolute -bottom-40 left-1/4 h-[550px] w-[550px] rounded-full blur-3xl transition-all duration-700"
        style={{
          background: isDark
            ? 'radial-gradient(circle, #6d28d9, transparent 70%)'
            : 'radial-gradient(circle, #818cf8, transparent 70%)',
          opacity: isDark ? 0.2 : 0.25,
        }}
      />
    </div>
  );
}
