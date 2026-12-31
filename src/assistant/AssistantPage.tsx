import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Mic, MicOff, Send, Settings, Square, Sparkles, RotateCcw, Volume2, VolumeX, X, Brain as BrainIcon, ChevronDown,
  TrendingUp, Truck, Trophy, Users, CalendarClock, Play, Star,
} from 'lucide-react';
import type { Filters, PageKey } from '@/lib/types';
import { loadMailDesk } from '@/lib/mailDesk';
import { Stage } from './Stage';
import { BoardView, type Focus } from './BoardView';
import { preloadPoses, type Pose } from './Robot';
import { getSession, msgId, type ChatMsg } from './session';
import { loadSettings, saveSettings, VOICE_PRESETS, type BotSettings } from './settings';
import { listen, micAllowedHere, micLevel, speakLines, stopSpeaking, sttSupported, ttsSupported, rankedVoices, pickVoice, type Listener } from './voice';
import type { Board, BotReply, ScriptLine } from './board';
import type { BotState } from './types';
import type { Mode } from './brain';

interface Props {
  user: string;
  ready: boolean;
  onNavigate: (page: PageKey, patch?: Partial<Filters>) => void;
  onOpenOrder: (id: string) => void;
}

const QUICK: { label: string; ask: string; icon: typeof Sparkles }[] = [
  { label: "Yesterday's business", ask: "How was yesterday's business?", icon: CalendarClock },
  { label: 'This month vs last', ask: 'Compare this month with last month', icon: TrendingUp },
  { label: 'Deliveries', ask: 'How are deliveries?', icon: Truck },
  { label: 'Best sellers', ask: "What's selling this month?", icon: Trophy },
  { label: 'Team performance', ask: 'Team performance this month', icon: Users },
  { label: 'What stands out?', ask: 'What stands out?', icon: Sparkles },
];

const STATUS: Record<BotState, string> = {
  idle: 'Ask me anything about the business',
  greeting: 'Hello!',
  listening: 'Listening…',
  thinking: 'Thinking…',
  speaking: 'Explaining',
  success: 'Done',
  error: 'Hmm…',
};

export function AssistantPage({ user, ready, onNavigate, onOpenOrder }: Props) {
  const session = getSession(user);
  const brain = session.brain;
  const [settings, setSettingsState] = useState<BotSettings>(() => loadSettings(user));
  const setSettings = (s: BotSettings) => { setSettingsState(s); saveSettings(user, s); };
  const [mode, setMode] = useState<Mode>(settings.defaultMode);
  const [messages, setMessages] = useState<ChatMsg[]>(session.messages);
  const [board, setBoard] = useState<Board | null>(session.board);
  const [state, setState] = useState<BotState>('idle');
  const [pose, setPose] = useState<Pose>('explain');
  const [thinking, setThinking] = useState<string[] | null>(null);
  const [active, setActive] = useState<{ msg: string; line: number } | null>(null);
  const [focus, setFocus] = useState<Focus>({});
  const [input, setInput] = useState('');
  const [listening, setListening] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [stageSize, setStageSize] = useState(300);
  const [, setFilterTick] = useState(0);
  const levelRef = useRef(0);
  const listRef = useRef<HTMLDivElement>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const listenerRef = useRef<Listener | null>(null);
  const stopMicRef = useRef<(() => void) | null>(null);
  const run = useRef(0);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const firstName = user.charAt(0).toUpperCase() + user.slice(1).replace(/[^a-z0-9].*$/i, '');

  // keep the conversation when leaving the page
  useEffect(() => { session.messages = messages; }, [messages, session]);
  useEffect(() => { session.board = board; }, [board, session]);
  useEffect(() => { preloadPoses(); loadMailDesk().catch(() => undefined); }, []);
  // For checking answers from the browser console: __ritvaaBot.ask("how was yesterday's business")
  useEffect(() => {
    (window as unknown as Record<string, unknown>).__ritvaaBot = {
      ask: (t: string, m?: Mode) => brain.respond(t, m ?? 'detailed'),
      reset: () => brain.reset(),
      say: (t: string) => ask(t),
    };
  });
  useEffect(() => () => { stopSpeaking(); timers.current.forEach(clearTimeout); listenerRef.current?.abort(); stopMicRef.current?.(); }, []);
  // voices arrive late in Chrome
  const [, setVoicesTick] = useState(0);
  useEffect(() => {
    if (!ttsSupported()) return;
    const on = () => setVoicesTick((n) => n + 1);
    window.speechSynthesis.addEventListener('voiceschanged', on);
    return () => window.speechSynthesis.removeEventListener('voiceschanged', on);
  }, []);
  // stage size from the screen
  useEffect(() => {
    const fit = () => {
      const w = window.innerWidth, h = window.innerHeight;
      setStageSize(w < 640 ? 210 : w < 1024 ? 260 : Math.round(Math.max(230, Math.min(330, h * 0.5 - 150))));
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);
  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' }); }, [messages, thinking, active]);

  const later = (fn: () => void, ms: number) => { const t = setTimeout(fn, ms); timers.current.push(t); return t; };
  const clearTimers = () => { timers.current.forEach(clearTimeout); timers.current = []; };

  // ------------------------------------------------------------------
  //  Saying the script (with gold focus on each part)
  // ------------------------------------------------------------------
  const perform = useCallback((msgKey: string, lines: ScriptLine[], endPose: Pose, token: number, after?: () => void) => {
    const s = settingsRef.current;
    const done = () => {
      if (token !== run.current) return;
      levelRef.current = 0;
      setActive(null);
      later(() => token === run.current && setFocus({}), 1400);
      setState('success');
      setPose(endPose);
      later(() => { if (token === run.current) { setState('idle'); setPose('explain'); } }, 1800);
      after?.();
    };
    if (!lines.length) { done(); return; }
    const show = (i: number) => {
      if (token !== run.current) return;
      setActive({ msg: msgKey, line: i });
      setFocus({ section: lines[i].focus, item: lines[i].item });
      levelRef.current = 1;
    };
    // without voice: move through the lines on a timer so the glow still follows
    const timed = (from: number) => {
      setState('speaking');
      let t = 0;
      for (let i = from; i < lines.length; i++) {
        later(() => show(i), t);
        t += Math.max(1300, Math.min(6000, lines[i].text.length * 55));
      }
      later(done, t);
    };
    if (!s.voiceOn || !ttsSupported()) { timed(0); return; }
    let started = false;
    let current = 0;
    const noStart = later(() => { if (!started && token === run.current) { stopSpeaking(); timed(0); } }, 2600);
    // safety: never stay "speaking" forever
    const total = lines.reduce((n, l) => n + (l.say ?? l.text).length, 0);
    const maxT = later(() => { if (token === run.current) { stopSpeaking(); done(); } }, 6000 + total * 120);
    speakLines(lines.map((l) => l.say ?? l.text), {
      voiceURI: s.voiceURI, lang: s.lang, rate: s.rate, pitch: s.pitch, volume: s.volume, gender: s.gender,
      onStart: () => { started = true; clearTimeout(noStart); setState('speaking'); },
      onLine: (i) => { current = i; show(i); },
      onWord: () => { levelRef.current = 1; },
      onEnd: () => {
        clearTimeout(maxT);
        clearTimeout(noStart);
        if (token !== run.current) return;
        // the voice failed before saying anything (no voices installed, blocked): show it without sound
        if (!started) { timed(0); return; }
        void current;
        done();
      },
    });
  }, []);

  // ------------------------------------------------------------------
  //  Showing a reply
  // ------------------------------------------------------------------
  const present = useCallback((r: BotReply, token: number, opts: { greet?: string; fromVoice?: boolean } = {}) => {
    if (token !== run.current) return;
    if (r.mode) setMode(r.mode);
    if (r.navigate) {
      onNavigate(r.navigate.page, r.navigate.patch);
    }
    let lines: ScriptLine[] = [];
    if (r.board) {
      setBoard(r.board);
      boardRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      lines = r.board.script;
      if (modeRef.current === 'onpoint') {
        const head = r.board.headline ? [{ text: r.board.headline, focus: r.board.sections[0]?.id }] : [];
        lines = [...lines.slice(0, 1), ...head].slice(0, 2);
        if (!lines.length) lines = r.board.script.slice(0, 2);
      }
    } else if (r.say) {
      lines = r.say;
    }
    if (opts.greet) lines = [{ text: opts.greet }, ...lines];
    const key = msgId();
    const thoughts = r.board?.thoughts ?? r.thoughts;
    const bot: ChatMsg = {
      id: key, from: 'bot', lines: lines.map((l) => l.text), thoughts, options: r.options ?? r.followUps,
      headline: r.board && !r.board.empty ? r.board.headline : undefined, error: r.error,
    };
    setMessages((m) => [...m, bot]);
    setThinking(null);
    const endPose: Pose = r.error ? 'idea' : r.board?.mood === 'good' ? 'thumbs' : r.board?.pose === 'jewellery' ? 'jewellery' : r.pose ?? 'thumbs';
    setPose(r.board?.pose ?? r.pose ?? 'explain');
    perform(key, lines, endPose, token, () => {
      if (opts.fromVoice && settingsRef.current.autoListen && !r.error) later(() => startListening(), 700);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onNavigate, perform]);

  const ask = useCallback((text: string, fromVoice = false) => {
    const t = text.trim();
    if (!t) return;
    const token = ++run.current;
    stopSpeaking();
    clearTimers();
    setInput('');
    setActive(null);
    setFocus({});
    setMessages((m) => [...m, { id: msgId(), from: 'user', text: t }]);
    setState('thinking');
    setPose('idea');
    setThinking([]);
    // work it out straight away; reveal the reasoning steps quickly while "thinking"
    let reply: BotReply;
    try {
      reply = brain.respond(t, modeRef.current);
    } catch (e) {
      console.error(e);
      reply = { say: [{ text: "Sorry — something went wrong while I was reading the data. Try asking another way." }], error: true };
    }
    const steps = (reply.board?.thoughts ?? reply.thoughts ?? []).slice(0, 6);
    const per = steps.length > 4 ? 120 : 170;
    steps.forEach((s, i) => later(() => token === run.current && setThinking((x) => [...(x ?? []), s]), 60 + i * per));
    later(() => present(reply, token, { fromVoice }), 120 + steps.length * per + 140);
  }, [brain, present]);

  // ------------------------------------------------------------------
  //  Listening
  // ------------------------------------------------------------------
  const stopListening = useCallback(() => {
    listenerRef.current?.stop();
    listenerRef.current = null;
    stopMicRef.current?.();
    stopMicRef.current = null;
    setListening(false);
  }, []);

  const botSays = (text: string, error = false) => setMessages((m) => [...m, { id: msgId(), from: 'bot', lines: [text], error }]);

  const startListening = useCallback(async () => {
    stopSpeaking();
    run.current++;
    clearTimers();
    if (listenerRef.current) { stopListening(); setState('idle'); return; }
    if (!sttSupported()) { botSays('Voice input works in Chrome or Edge. You can type your question instead.', true); setState('error'); return; }
    if (!micAllowedHere()) { botSays('The browser only allows the microphone on the main computer (localhost) or an https address. Please type here.', true); setState('error'); return; }
    setListening(true);
    setState('listening');
    setPose('explain');
    setFocus({});
    stopMicRef.current = await micLevel((v) => { levelRef.current = v; });
    const l = listen(settingsRef.current.lang, {
      onInterim: (t) => setInput(t),
      onFinal: (t) => { stopListening(); ask(t, true); },
      onError: (msg) => { stopListening(); botSays(msg, true); setState('error'); },
      onEnd: () => {
        stopMicRef.current?.();
        stopMicRef.current = null;
        listenerRef.current = null;
        setListening(false);
        setState((s) => (s === 'listening' ? 'idle' : s));
      },
    });
    if (!l) { stopListening(); setState('error'); return; }
    listenerRef.current = l;
  }, [ask, stopListening]);

  const stopAll = () => {
    run.current++;
    stopSpeaking();
    clearTimers();
    levelRef.current = 0;
    setActive(null);
    setThinking(null);
    setState('idle');
    setPose('explain');
  };

  // ------------------------------------------------------------------
  //  Opening the page: greet once, or do what the floating robot asked
  // ------------------------------------------------------------------
  useEffect(() => {
    if (!ready) return;
    const p = session.pending;
    session.pending = undefined;
    if (p?.kind === 'ask') { later(() => ask(p.text), 250); return; }
    if (p?.kind === 'listen') { later(() => startListening(), 300); return; }
    if (session.greeted) return;
    session.greeted = true;
    const token = ++run.current;
    setState('greeting');
    setPose('hi');
    const h = new Date().getHours();
    const part = h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
    let r: BotReply;
    try { r = brain.respond("how was yesterday's business", 'onpoint'); } catch { r = { say: [] }; }
    later(() => {
      const prev = modeRef.current;
      modeRef.current = 'onpoint';
      present(r, token, { greet: `${part}, ${firstName}! I'm ${settingsRef.current.name}. Here's a quick look at the latest day — ask me anything below.` });
      modeRef.current = prev;
    }, 500);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  const openBoard = () => {
    const o = board?.open;
    if (!o) return;
    const oid = (o.patch as { orderId?: string } | undefined)?.orderId;
    if (oid) { onOpenOrder(oid); return; }
    onNavigate(o.page, o.patch);
  };

  const newChat = () => {
    stopAll();
    brain.reset();
    setMessages([{ id: msgId(), from: 'bot', lines: ['Fresh start! What would you like to know?'] }]);
    setBoard(null);
  };

  const speaking = state === 'speaking';
  const pill = state === 'listening' ? 'bg-cyan-400' : state === 'thinking' ? 'bg-violet-400' : state === 'speaking' ? 'bg-amber-400' : state === 'error' ? 'bg-rose-400' : 'bg-emerald-400';

  return (
    <div className="flex flex-col lg:h-[100dvh] lg:overflow-hidden">
      {/* ================= Top half: robot + chat ================= */}
      <section className="grid shrink-0 gap-3 px-3 pt-3 sm:px-6 sm:pt-5 lg:h-[50vh] lg:min-h-[380px] lg:grid-cols-[minmax(300px,0.85fr)_minmax(0,1.15fr)] lg:gap-5">
        {/* robot */}
        <div className="relative flex min-h-0 flex-col overflow-hidden rounded-3xl border border-amber-200/20 bg-gradient-to-b from-white/80 to-amber-50/60 dark:from-slate-900/80 dark:to-slate-950/90 animate-fade-in-up">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-48 opacity-60 blur-3xl" style={{ background: 'radial-gradient(circle at 50% 30%, rgba(240,169,75,0.35), transparent 70%)' }} />
          <div className="relative flex items-center justify-between gap-2 px-4 pt-3">
            <div className="min-w-0">
              <p className="truncate font-display text-sm font-bold text-ink-900 dark:text-white">{settings.name}</p>
              <p className="flex items-center gap-1.5 text-[11px] text-ink-500 dark:text-white/55" aria-live="polite">
                <span className={`h-1.5 w-1.5 rounded-full ${pill} ${state !== 'idle' ? 'animate-pulse' : ''}`} /> {STATUS[state]}
              </p>
            </div>
            <div className="flex items-center gap-1">
              <div className="flex rounded-lg bg-ink-100 p-0.5 dark:bg-white/5" role="group" aria-label="Answer style">
                {(['onpoint', 'detailed'] as Mode[]).map((m) => (
                  <button key={m} onClick={() => setMode(m)} aria-pressed={mode === m}
                    className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-all ${mode === m ? 'bg-gradient-to-r from-amber-400 to-rose-500 text-white shadow' : 'text-ink-500 hover:text-ink-900 dark:text-white/55 dark:hover:text-white'}`}>
                    {m === 'onpoint' ? 'On Point' : 'Detailed'}
                  </button>
                ))}
              </div>
              <button onClick={() => setSettings({ ...settings, voiceOn: !settings.voiceOn })} className="rounded-lg p-1.5 text-ink-500 hover:bg-ink-100 dark:text-white/60 dark:hover:bg-white/10" aria-label={settings.voiceOn ? 'Mute voice' : 'Turn voice on'} title={settings.voiceOn ? 'Mute voice' : 'Turn voice on'}>
                {settings.voiceOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              </button>
              <button onClick={() => setShowSettings(true)} className="rounded-lg p-1.5 text-ink-500 hover:bg-ink-100 dark:text-white/60 dark:hover:bg-white/10" aria-label="Assistant settings"><Settings className="h-4 w-4" /></button>
            </div>
          </div>
          <div className="relative flex flex-1 items-center justify-center py-1">
            <Stage state={state} pose={pose} levelRef={levelRef} size={stageSize} />
          </div>
          {/* thinking steps / current line */}
          <div className="relative min-h-[44px] px-4 pb-2 text-center">
            {thinking ? (
              <div className="mx-auto max-w-md space-y-0.5 text-left">
                {thinking.slice(-3).map((t, i) => (
                  <p key={t + i} className="ai-step flex items-start gap-1.5 text-[11px] text-violet-700 dark:text-violet-200/90"><BrainIcon className="mt-0.5 h-3 w-3 shrink-0" />{t}</p>
                ))}
              </div>
            ) : active ? (
              <p className="mx-auto line-clamp-2 max-w-md text-xs font-medium text-amber-800 dark:text-amber-100/90">{messages.find((m) => m.id === active.msg)?.lines?.[active.line]}</p>
            ) : (
              <p className="text-[11px] text-ink-400 dark:text-white/40">Tap the mic and talk, or type on the right</p>
            )}
          </div>
          <div className="relative flex items-center justify-center gap-3 pb-4">
            <button onClick={startListening}
              className={`relative flex h-12 w-12 items-center justify-center rounded-full text-white transition-all ${listening ? 'bg-cyan-500 shadow-[0_0_0_8px_rgba(34,211,238,0.2)]' : 'bg-gradient-to-br from-amber-400 to-rose-500 shadow-lg hover:scale-105'}`}
              aria-label={listening ? 'Stop listening' : 'Talk'} title={listening ? 'Stop listening' : 'Tap and talk'}>
              {listening ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
            </button>
            {(speaking || state === 'thinking') && (
              <button onClick={stopAll} className="flex h-10 items-center gap-1.5 rounded-full bg-ink-900/80 px-4 text-xs font-semibold text-white hover:bg-ink-900 dark:bg-white/10 dark:hover:bg-white/20" aria-label="Stop">
                <Square className="h-3.5 w-3.5" /> Stop
              </button>
            )}
          </div>
        </div>

        {/* chat */}
        <div className="flex min-h-0 flex-col overflow-hidden rounded-3xl border border-ink-200/70 bg-white/80 dark:border-white/10 dark:bg-slate-900/70 animate-fade-in-up max-lg:h-[380px]" style={{ animationDelay: '0.05s' }}>
          <div className="flex items-center justify-between border-b border-ink-200/70 px-4 py-2.5 dark:border-white/10">
            <p className="text-sm font-semibold text-ink-900 dark:text-white">Chat</p>
            <button onClick={newChat} className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-ink-500 hover:bg-ink-100 dark:text-white/55 dark:hover:bg-white/10"><RotateCcw className="h-3 w-3" /> New chat</button>
          </div>
          <div ref={listRef} className="scrollbar-thin flex-1 space-y-3 overflow-y-auto px-4 py-3">
            {messages.map((m) => <Bubble key={m.id} m={m} activeLine={active?.msg === m.id ? active.line : undefined} onAsk={ask} />)}
            {thinking && (
              <div className="flex justify-start">
                <div className="rounded-2xl rounded-bl-md border border-violet-300/30 bg-violet-500/10 px-3.5 py-2.5">
                  <span className="inline-flex gap-1">{[0, 1, 2].map((i) => <span key={i} className="bot-dot h-1.5 w-1.5 rounded-full bg-violet-400" style={{ animationDelay: `${i * 0.15}s` }} />)}</span>
                </div>
              </div>
            )}
          </div>
          <div className="scrollbar-thin flex shrink-0 gap-1.5 overflow-x-auto px-4 pb-2 pt-1">
            {QUICK.map((q) => (
              <button key={q.label} onClick={() => ask(q.ask)} className="flex shrink-0 items-center gap-1 rounded-full border border-ink-200 bg-white/70 px-2.5 py-1 text-[11px] font-medium text-ink-700 hover:border-amber-400/60 dark:border-white/10 dark:bg-white/5 dark:text-white/75">
                <q.icon className="h-3 w-3 text-amber-500" /> {q.label}
              </button>
            ))}
          </div>
          {brain.activeFilters().length > 0 && (
            <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-t border-ink-200/70 px-4 pt-2 text-[11px] dark:border-white/10">
              <span className="text-ink-500 dark:text-white/50">Keeping:</span>
              {brain.activeFilters().map((f) => (
                <button key={f.key} onClick={() => { brain.dropFilter(f.key); setFilterTick((n) => n + 1); }}
                  className="flex items-center gap-1 rounded-full bg-amber-400/15 px-2 py-0.5 font-semibold text-amber-800 hover:bg-amber-400/25 dark:text-amber-200" title="Remove this filter">
                  {f.label} <X className="h-3 w-3" />
                </button>
              ))}
            </div>
          )}
          <form className="flex shrink-0 items-center gap-2 border-t border-ink-200/70 px-3 py-3 dark:border-white/10" onSubmit={(e) => { e.preventDefault(); ask(input); }}>
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={listening ? 'Listening…' : "Ask anything — e.g. how was yesterday's business?"}
              className="min-w-0 flex-1 rounded-xl border border-ink-200 bg-white px-3 py-2.5 text-sm text-ink-900 placeholder-ink-400 focus:outline-none focus:ring-2 focus:ring-amber-300/60 dark:border-white/10 dark:bg-white/5 dark:text-white dark:placeholder-white/35"
              aria-label="Type your question"
            />
            <button type="button" onClick={startListening} className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${listening ? 'bg-cyan-500 text-white' : 'bg-ink-100 text-ink-700 hover:bg-ink-200 dark:bg-white/10 dark:text-white dark:hover:bg-white/20'}`} aria-label="Speak">
              {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
            <button type="submit" disabled={!input.trim()} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-amber-400 to-rose-500 text-white disabled:opacity-40" aria-label="Send">
              <Send className="h-4 w-4" />
            </button>
          </form>
        </div>
      </section>

      {/* ================= Bottom half: the answer ================= */}
      <section ref={boardRef} className="scrollbar-thin relative px-3 pb-24 pt-4 sm:px-6 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
        {board ? (
          <BoardView board={board} focus={focus} glow={settings.focusGlow} onAsk={ask} onOpenOrder={onOpenOrder} onOpen={board.open ? openBoard : undefined} scrollRef={boardRef} />
        ) : (
          <div className="flex flex-col items-center justify-center gap-2 py-16 text-center text-ink-500 dark:text-white/50">
            <Sparkles className="h-8 w-8 text-amber-400" />
            <p className="text-sm">The numbers, charts and tables behind each answer show up here.</p>
          </div>
        )}
      </section>

      {showSettings && <SettingsDrawer settings={settings} onChange={setSettings} mode={mode} onMode={setMode} onClose={() => setShowSettings(false)} onClear={() => { newChat(); setShowSettings(false); }} />}
    </div>
  );
}

// ---------------------------------------------------------------------------

function Bubble({ m, activeLine, onAsk }: { m: ChatMsg; activeLine?: number; onAsk: (q: string) => void }) {
  const [open, setOpen] = useState(false);
  if (m.from === 'user') {
    return (
      <div className="flex justify-end animate-fade-in">
        <div className="max-w-[85%] rounded-2xl rounded-br-md bg-gradient-to-r from-amber-500 to-rose-500 px-3.5 py-2 text-sm text-white shadow">{m.text}</div>
      </div>
    );
  }
  const lines = m.lines ?? [];
  const upto = activeLine === undefined ? lines.length - 1 : activeLine;
  return (
    <div className="flex justify-start animate-fade-in">
      <div className={`max-w-[92%] rounded-2xl rounded-bl-md border px-3.5 py-2.5 text-sm ${m.error ? 'border-rose-400/30 bg-rose-500/10 text-rose-700 dark:text-rose-100' : 'border-ink-200/70 bg-ink-50/80 text-ink-800 dark:border-white/10 dark:bg-white/[0.05] dark:text-white/90'}`}>
        {m.headline && <p className="mb-1 font-display text-[13px] font-bold text-amber-700 dark:text-amber-200">{m.headline}</p>}
        {lines.slice(0, upto + 1).map((l, i) => (
          <p key={i} className={`${i ? 'mt-1' : ''} transition-colors ${activeLine === i ? 'text-amber-700 dark:text-amber-200' : ''}`}>
            {l}{activeLine === i && <span className="ai-caret" />}
          </p>
        ))}
        {m.thoughts && m.thoughts.length > 0 && (
          <div className="mt-2">
            <button onClick={() => setOpen(!open)} className="flex items-center gap-1 text-[11px] font-medium text-violet-600 hover:underline dark:text-violet-300">
              <BrainIcon className="h-3 w-3" /> How I worked this out <ChevronDown className={`h-3 w-3 transition-transform ${open ? 'rotate-180' : ''}`} />
            </button>
            {open && (
              <ol className="mt-1 space-y-0.5 border-l border-violet-300/40 pl-2.5">
                {m.thoughts.map((t, i) => <li key={i} className="text-[11px] text-ink-500 dark:text-white/55">{t}</li>)}
              </ol>
            )}
          </div>
        )}
        {m.options && m.options.length > 0 && activeLine === undefined && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {m.options.slice(0, 4).map((o) => (
              <button key={o} onClick={() => onAsk(o)} className="rounded-full border border-amber-300/50 bg-white/60 px-2.5 py-1 text-[11px] text-amber-800 hover:bg-amber-50 dark:border-amber-200/25 dark:bg-white/5 dark:text-amber-100 dark:hover:bg-white/10">{o}</button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <div className="min-w-0">
        <p className="text-sm text-ink-900 dark:text-white/90">{label}</p>
        {hint && <p className="text-[11px] text-ink-500 dark:text-white/45">{hint}</p>}
      </div>
      {children}
    </div>
  );
}
function Toggle({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return (
    <button type="button" onClick={onClick} role="switch" aria-checked={on} aria-label={label}
      className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${on ? 'bg-gradient-to-r from-amber-400 to-rose-500' : 'bg-ink-200 dark:bg-white/15'}`}>
      <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? 'left-[22px]' : 'left-0.5'}`} />
    </button>
  );
}

function SettingsDrawer({ settings, onChange, mode, onMode, onClose, onClear }: {
  settings: BotSettings; onChange: (s: BotSettings) => void; mode: Mode; onMode: (m: Mode) => void; onClose: () => void; onClear: () => void;
}) {
  const set = <K extends keyof BotSettings>(k: K, v: BotSettings[K]) => onChange({ ...settings, [k]: v });
  const ranked = rankedVoices(settings.lang, settings.gender);
  const current = pickVoice(settings.voiceURI, settings.lang, settings.gender);
  const best = ranked[0]?.voice;
  const natural = ranked.filter((r) => r.score >= 60).length;
  const sel = 'rounded-lg border border-ink-200 bg-white px-2 py-1.5 text-xs text-ink-900 focus:outline-none focus:ring-2 focus:ring-amber-300/40 dark:border-white/10 dark:bg-slate-900 dark:text-white';
  const test = (uri?: string) => {
    stopSpeaking();
    speakLines([`Hi! I'm ${settings.name}. Yesterday you got 24 orders worth 2.4 lakh rupees, up 12 percent.`], {
      voiceURI: uri ?? settings.voiceURI, lang: settings.lang, rate: settings.rate, pitch: settings.pitch, volume: settings.volume, gender: settings.gender,
    });
  };
  return (
    <div className="fixed inset-0 z-[80] flex justify-end">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px] animate-fade-in" onClick={onClose} />
      <aside className="relative flex h-full w-[420px] max-w-[100vw] flex-col border-l border-ink-200 bg-white shadow-2xl animate-fade-in dark:border-white/10 dark:bg-slate-950" role="dialog" aria-label="Assistant settings">
        <div className="flex items-center justify-between border-b border-ink-200 px-4 py-3 dark:border-white/10">
          <p className="font-display text-sm font-bold text-ink-900 dark:text-white">Assistant settings</p>
          <button onClick={onClose} className="rounded-lg p-1.5 text-ink-500 hover:bg-ink-100 dark:text-white/60 dark:hover:bg-white/10" aria-label="Close"><X className="h-4 w-4" /></button>
        </div>
        <div className="scrollbar-thin flex-1 divide-y divide-ink-100 overflow-y-auto px-4 dark:divide-white/5">
          <Row label="Assistant name"><input value={settings.name} onChange={(e) => set('name', e.target.value.slice(0, 24) || 'Ritvaa Bot')} className={`${sel} w-36`} /></Row>
          <Row label="Answer style" hint="On Point: key numbers · Detailed: walks through everything">
            <select value={mode} onChange={(e) => { onMode(e.target.value as Mode); set('defaultMode', e.target.value as Mode); }} className={sel}>
              <option value="detailed">Detailed</option>
              <option value="onpoint">On Point</option>
            </select>
          </Row>
          <Row label="Gold glow while explaining" hint="Lights up the part being talked about"><Toggle on={settings.focusGlow} onClick={() => set('focusGlow', !settings.focusGlow)} label="Gold glow" /></Row>
          <Row label="Voice replies" hint={ttsSupported() ? 'Free voice built into your browser' : 'Not available in this browser'}><Toggle on={settings.voiceOn} onClick={() => set('voiceOn', !settings.voiceOn)} label="Voice replies" /></Row>

          <div className="py-3">
            <p className="text-sm text-ink-900 dark:text-white/90">Voice style</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {VOICE_PRESETS.map((p) => {
                const on = Math.abs(settings.rate - p.rate) < 0.01 && Math.abs(settings.pitch - p.pitch) < 0.01;
                return (
                  <button key={p.key} onClick={() => onChange({ ...settings, rate: p.rate, pitch: p.pitch })}
                    className={`rounded-full px-3 py-1 text-xs font-semibold ${on ? 'bg-gradient-to-r from-amber-400 to-rose-500 text-white' : 'border border-ink-200 text-ink-700 hover:border-amber-400/60 dark:border-white/10 dark:text-white/75'}`}>{p.label}</button>
                );
              })}
            </div>
          </div>
          <Row label="Voice type">
            <select value={settings.gender} onChange={(e) => onChange({ ...settings, gender: e.target.value as BotSettings['gender'], voiceURI: '' })} className={sel}>
              <option value="any">Best available</option>
              <option value="male">Male</option>
              <option value="female">Female</option>
            </select>
          </Row>
          <div className="py-3">
            <div className="flex items-center justify-between">
              <p className="text-sm text-ink-900 dark:text-white/90">Voice</p>
              <button onClick={() => test()} className="flex items-center gap-1 rounded-lg bg-amber-400/15 px-2 py-1 text-[11px] font-semibold text-amber-700 hover:bg-amber-400/25 dark:text-amber-200"><Play className="h-3 w-3" /> Test voice</button>
            </div>
            <p className="mt-0.5 text-[11px] text-ink-500 dark:text-white/45">Now: {current?.name ?? 'browser default'}</p>
            <div className="mt-2 max-h-56 space-y-1 overflow-y-auto pr-1 scrollbar-thin">
              <button onClick={() => set('voiceURI', '')} className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs ${!settings.voiceURI ? 'bg-amber-400/15 font-semibold text-amber-800 dark:text-amber-100' : 'text-ink-700 hover:bg-ink-50 dark:text-white/75 dark:hover:bg-white/5'}`}>
                Automatic — always the best one{best ? ` (${best.name})` : ''}
              </button>
              {ranked.map(({ voice, score }) => (
                <div key={voice.voiceURI} className={`flex items-center gap-1 rounded-lg ${settings.voiceURI === voice.voiceURI ? 'bg-amber-400/15' : 'hover:bg-ink-50 dark:hover:bg-white/5'}`}>
                  <button onClick={() => set('voiceURI', voice.voiceURI)} className="flex min-w-0 flex-1 items-center gap-1.5 px-2.5 py-1.5 text-left text-xs text-ink-700 dark:text-white/80">
                    {score >= 60 && <Star className="h-3 w-3 shrink-0 fill-amber-400 text-amber-400" />}
                    <span className="truncate">{voice.name}</span>
                    <span className="shrink-0 text-[10px] text-ink-400 dark:text-white/35">{voice.lang}</span>
                  </button>
                  <button onClick={() => test(voice.voiceURI)} className="rounded p-1.5 text-ink-400 hover:text-amber-600 dark:text-white/40" aria-label={`Test ${voice.name}`}><Play className="h-3 w-3" /></button>
                </div>
              ))}
            </div>
            {natural === 0 && (
              <p className="mt-2 rounded-lg bg-amber-400/10 px-2.5 py-2 text-[11px] leading-relaxed text-amber-800 dark:text-amber-100/80">
                Tip: open the dashboard in <b>Microsoft Edge</b> for free "Natural" voices that sound like a real person (★). Chrome's Google voices are the next best.
              </p>
            )}
          </div>
          <Row label="Speed" hint={`${settings.rate.toFixed(2)}×`}><input type="range" min={0.7} max={1.5} step={0.02} value={settings.rate} onChange={(e) => set('rate', Number(e.target.value))} className="w-32 accent-amber-400" /></Row>
          <Row label="Pitch" hint={settings.pitch.toFixed(2)}><input type="range" min={0.7} max={1.8} step={0.05} value={settings.pitch} onChange={(e) => set('pitch', Number(e.target.value))} className="w-32 accent-amber-400" /></Row>
          <Row label="Volume"><input type="range" min={0} max={1} step={0.05} value={settings.volume} onChange={(e) => set('volume', Number(e.target.value))} className="w-32 accent-amber-400" /></Row>
          <Row label="Accent">
            <select value={settings.lang} onChange={(e) => onChange({ ...settings, lang: e.target.value as BotSettings['lang'], voiceURI: '' })} className={sel}>
              <option value="en-IN">English (India)</option>
              <option value="en-GB">English (UK)</option>
              <option value="en-US">English (US)</option>
            </select>
          </Row>
          <Row label="Keep listening after I answer" hint="After you've used the mic"><Toggle on={settings.autoListen} onClick={() => set('autoListen', !settings.autoListen)} label="Keep listening" /></Row>
          <Row label="Daily welcome pop-up"><Toggle on={settings.welcome} onClick={() => set('welcome', !settings.welcome)} label="Daily welcome" /></Row>
          <div className="py-3">
            <button onClick={onClear} className="flex items-center gap-1.5 rounded-xl border border-ink-200 px-3 py-2 text-xs font-semibold text-ink-700 hover:bg-ink-50 dark:border-white/10 dark:text-white/80 dark:hover:bg-white/10"><RotateCcw className="h-3.5 w-3.5" /> Clear conversation</button>
          </div>
          <p className="py-3 text-[11px] leading-relaxed text-ink-500 dark:text-white/40">
            Everything is free and stays on this computer: the assistant reads the dashboard's own data in your browser, and the voice is your browser's built-in voice. Voice input works in Chrome / Edge.
          </p>
        </div>
      </aside>
    </div>
  );
}
