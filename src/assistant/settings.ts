/** Assistant settings, kept in this browser (per user). */
export interface BotSettings {
  name: string;
  welcome: boolean;
  insights: boolean;
  voiceOn: boolean;
  voiceURI: string;
  rate: number;
  pitch: number;
  volume: number;
  defaultMode: 'onpoint' | 'detailed';
  autoListen: boolean;
  lang: 'en-IN' | 'en-US' | 'en-GB';
  gender: 'male' | 'female' | 'any';
  /** Glow on the part of the answer being explained. */
  focusGlow: boolean;
  /** Settings version (older saved settings get the new voice defaults). */
  v?: number;
}

export const VOICE_PRESETS: { key: string; label: string; rate: number; pitch: number }[] = [
  { key: 'natural', label: 'Natural', rate: 1.0, pitch: 1.0 },
  { key: 'bright', label: 'Bright & friendly', rate: 1.06, pitch: 1.12 },
  { key: 'calm', label: 'Calm', rate: 0.92, pitch: 0.95 },
  { key: 'fast', label: 'Quick', rate: 1.2, pitch: 1.0 },
  { key: 'robot', label: 'Robot', rate: 1.0, pitch: 1.55 },
];

export const DEFAULT_SETTINGS: BotSettings = {
  name: 'Ritvaa Bot',
  welcome: false,
  insights: true,
  voiceOn: true,
  voiceURI: '',
  rate: 1.0,
  pitch: 1.0,
  volume: 1,
  defaultMode: 'detailed',
  autoListen: false,
  lang: 'en-IN',
  gender: 'any',
  focusGlow: true,
  v: 2,
};

const key = (user: string) => `ritvaa-bot-settings:${user}`;

export function loadSettings(user: string): BotSettings {
  try {
    const raw = localStorage.getItem(key(user));
    if (raw) {
      const saved = JSON.parse(raw) as Partial<BotSettings>;
      // New voice defaults for settings saved by the old assistant
      if (!saved.v) { delete saved.rate; delete saved.pitch; delete saved.voiceURI; }
      return { ...DEFAULT_SETTINGS, ...saved, v: 2 };
    }
  } catch { /* private mode etc. */ }
  return { ...DEFAULT_SETTINGS };
}

export function saveSettings(user: string, s: BotSettings): void {
  try { localStorage.setItem(key(user), JSON.stringify(s)); } catch { /* ignore */ }
}

/** Has this user already been greeted today (in this browser)? Marks it when asked to. */
export function greetedToday(user: string, mark = false): boolean {
  const d = new Date();
  const today = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  const k = `ritvaa-bot-greeted:${user}`;
  try {
    const seen = localStorage.getItem(k) === today;
    if (!seen && mark) localStorage.setItem(k, today);
    return seen;
  } catch {
    // No storage: use the session only, so a refresh doesn't greet again in this tab.
    const w = window as unknown as { __botGreeted?: string };
    const seen = w.__botGreeted === today;
    if (mark) w.__botGreeted = today;
    return seen;
  }
}
