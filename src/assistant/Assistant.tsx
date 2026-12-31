import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Mic, Sparkles, X, CalendarClock } from 'lucide-react';
import { Robot, RobotHead, preloadPoses, type Pose } from './Robot';
import { loadSettings, saveSettings, greetedToday } from './settings';
import { dailyInsights } from './insights';
import { stopSpeaking } from './voice';
import { queueAction } from './session';
import type { BotState } from './types';

interface Props {
  user: string;
  ready: boolean;
  /** Opens the assistant page. */
  onOpen: () => void;
}

/**
 * The floating robot on every page. Clicking it opens the assistant page;
 * once a day it says hello with a short welcome card.
 */
export function Assistant({ user, ready, onOpen }: Props) {
  const [settings, setSettings] = useState(() => loadSettings(user));
  const [welcome, setWelcome] = useState(false);
  const [state, setState] = useState<BotState>('greeting');
  const [pose, setPose] = useState<Pose>('hi');
  const [count, setCount] = useState(0);

  useEffect(() => { preloadPoses(); }, []);
  useEffect(() => {
    if (!ready) return;
    try { setCount(dailyInsights().insights.length); } catch { /* */ }
    if (!settings.welcome || greetedToday(user, true)) return;
    const t = setTimeout(() => { setWelcome(true); setState('greeting'); setPose('hi'); }, 900);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, user]);

  const go = (a?: 'listen' | 'report') => {
    stopSpeaking();
    setWelcome(false);
    if (a === 'listen') queueAction(user, { kind: 'listen' });
    if (a === 'report') queueAction(user, { kind: 'ask', text: "How was yesterday's business?" });
    onOpen();
  };
  const h = new Date().getHours();
  const hello = `${h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'}, ${user.charAt(0).toUpperCase() + user.slice(1)}!`;

  return (
    <>
      <button onClick={() => go()} className="group fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-full sm:bottom-6 sm:right-6" aria-label={`Open ${settings.name}`} title={`Talk to ${settings.name}`}>
        {/* Floats beside the robot without taking space, so the button is only as big as the
            robot and never covers what sits next to it (e.g. the chart-filter Reset button). */}
        <span className="pointer-events-none absolute right-full top-1/2 mr-2 hidden -translate-y-1/2 whitespace-nowrap rounded-full bg-slate-900/85 px-3 py-1.5 text-xs font-semibold text-amber-100 opacity-0 shadow-lg transition-opacity group-hover:opacity-100 sm:block">Ask {settings.name}</span>
        <span className="bot-fab-float relative inline-flex">
          <span className="bot-fab-pulse absolute inset-0 rounded-full" />
          <RobotHead size={62} className="shadow-xl ring-2 ring-amber-200/70" />
          {count > 0 && settings.insights && (
            <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white shadow">{count}</span>
          )}
        </span>
      </button>

      {welcome && createPortal(
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-slate-950/60 backdrop-blur-sm animate-fade-in" onClick={() => setWelcome(false)} />
          <div role="dialog" aria-label="Welcome" className="relative w-full max-w-md overflow-hidden rounded-3xl border border-amber-200/20 bg-gradient-to-b from-slate-900 to-slate-950 p-6 text-center shadow-2xl animate-scale-in">
            <div className="pointer-events-none absolute inset-x-0 -top-24 h-56 opacity-60 blur-3xl" style={{ background: 'radial-gradient(circle, rgba(240,169,75,0.6), transparent 65%)' }} />
            <button onClick={() => setWelcome(false)} className="absolute right-3 top-3 rounded-lg p-1.5 text-white/50 hover:bg-white/10 hover:text-white" aria-label="Close"><X className="h-4 w-4" /></button>
            <div className="bot-enter relative mx-auto flex justify-center"><Robot state={state} pose={pose} size={200} /></div>
            <p className="relative mt-2 font-display text-xl font-bold text-white">{hello}</p>
            <p className="relative mt-2 text-sm text-white/65">I've read today's numbers. Want me to walk you through yesterday's business?</p>
            <div className="relative mt-5 grid grid-cols-2 gap-2">
              <button onClick={() => go('report')} className="col-span-2 flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-400 to-rose-500 px-3 py-2.5 text-sm font-semibold text-white shadow-lg hover:opacity-95"><CalendarClock className="h-4 w-4" /> Yesterday's business</button>
              <button onClick={() => go('listen')} className="flex items-center justify-center gap-1.5 rounded-xl border border-amber-200/30 bg-white/5 px-3 py-2.5 text-sm font-semibold text-amber-100 hover:bg-white/10"><Mic className="h-4 w-4" /> Talk to me</button>
              <button onClick={() => go()} className="flex items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-sm font-medium text-white/80 hover:bg-white/10"><Sparkles className="h-4 w-4" /> Open assistant</button>
            </div>
            <button onClick={() => { const s = { ...settings, welcome: false }; setSettings(s); saveSettings(user, s); setWelcome(false); }} className="relative mt-3 text-[11px] text-white/40 underline-offset-2 hover:text-white/70 hover:underline">
              Don't greet me every day
            </button>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
