/**
 * Free browser voice: speech-to-text (Web Speech API, Chrome / Edge) and
 * text-to-speech (speechSynthesis). No paid services and no keys.
 */

// ---------------------------------------------------------------------------
//  Speaking
// ---------------------------------------------------------------------------

export function ttsSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function listVoices(): SpeechSynthesisVoice[] {
  if (!ttsSupported()) return [];
  return window.speechSynthesis.getVoices().filter((v) => /^en|^hi/i.test(v.lang));
}

/**
 * How natural a voice sounds (higher = better). The "Online (Natural)" voices
 * in Microsoft Edge and the Google voices in Chrome are free and sound close
 * to a real person; the old desktop voices (David, Zira, Ravi …) sound robotic.
 */
export function voiceScore(v: SpeechSynthesisVoice, lang: string, gender: 'male' | 'female' | 'any' = 'any'): number {
  const n = v.name.toLowerCase();
  const l = v.lang.replace('_', '-').toLowerCase();
  let s = 0;
  if (/natural|neural|online/.test(n)) s += 60;
  if (/google/.test(n)) s += 35;
  if (/premium|enhanced|siri/.test(n)) s += 30;
  if (l === lang.toLowerCase()) s += 20;
  else if (l.startsWith('en-in')) s += 14;
  else if (l.startsWith('en-gb') || l.startsWith('en-us')) s += 10;
  else if (l.startsWith('en')) s += 6;
  if (/neerja|prabhat|aria|jenny|guy|ryan|sonia|libby|andrew|emma|brian|ava|christopher|eric|steffan|michelle|natasha|william|samantha|daniel|karen|rishi|veena/.test(n)) s += 8;
  if (/\b(david|zira|mark|hazel|heera|ravi|george|susan)\b/.test(n) && !/natural|online/.test(n)) s -= 25;
  if (/espeak|festival|mbrola/.test(n)) s -= 50;
  const male = /\b(male|guy|ryan|brian|andrew|christopher|eric|prabhat|daniel|rishi|william|steffan|david|mark|ravi|george|alex|fred|tom)\b/.test(n);
  const female = /\b(female|aria|jenny|sonia|libby|emma|ava|neerja|samantha|karen|veena|zira|heera|hazel|susan|michelle|natasha|moira|tessa|fiona)\b/.test(n);
  if (gender === 'male' && male) s += 15;
  if (gender === 'female' && female) s += 15;
  if (gender === 'male' && female) s -= 10;
  if (gender === 'female' && male) s -= 10;
  if (v.localService === false) s += 2;
  return s;
}

/** Best voice on this computer, or the one picked in settings. */
export function pickVoice(uri: string, lang: string, gender: 'male' | 'female' | 'any' = 'any'): SpeechSynthesisVoice | null {
  const all = listVoices();
  if (!all.length) return null;
  if (uri) {
    const v = all.find((x) => x.voiceURI === uri);
    if (v) return v;
  }
  return [...all].sort((a, b) => voiceScore(b, lang, gender) - voiceScore(a, lang, gender))[0] ?? null;
}

/** Voices sorted best first (for the settings list). */
export function rankedVoices(lang: string, gender: 'male' | 'female' | 'any' = 'any'): { voice: SpeechSynthesisVoice; score: number }[] {
  return listVoices().map((voice) => ({ voice, score: voiceScore(voice, lang, gender) })).sort((a, b) => b.score - a.score);
}

export interface SpeakOpts {
  voiceURI: string;
  lang: string;
  rate: number;
  pitch: number;
  volume: number;
  gender?: 'male' | 'female' | 'any';
  onStart?: () => void;
  /** A new line started (index into `lines`). */
  onLine?: (i: number) => void;
  onWord?: () => void;
  onEnd?: () => void;
}

let speakToken = 0;

/** Speak lines one after another; onLine fires as each one starts. */
export function speakLines(lines: string[], o: SpeakOpts): void {
  if (!ttsSupported()) { o.onEnd?.(); return; }
  const synth = window.speechSynthesis;
  synth.cancel();
  const token = ++speakToken;
  const clean = lines.map(cleanForSpeech);
  if (!clean.some(Boolean)) { o.onEnd?.(); return; }
  const voice = pickVoice(o.voiceURI, o.lang, o.gender);
  let started = false;
  const lastIdx = clean.map((t, i) => (t ? i : -1)).filter((i) => i >= 0).pop()!;
  clean.forEach((text, i) => {
    if (!text) return;
    const u = new SpeechSynthesisUtterance(text);
    if (voice) u.voice = voice;
    u.lang = voice?.lang ?? o.lang;
    u.rate = o.rate;
    u.pitch = o.pitch;
    u.volume = o.volume;
    u.onstart = () => {
      if (token !== speakToken) return;
      if (!started) { started = true; o.onStart?.(); }
      o.onLine?.(i);
    };
    u.onboundary = () => { if (token === speakToken) o.onWord?.(); };
    if (i === lastIdx) {
      u.onend = () => { if (token === speakToken) o.onEnd?.(); };
      u.onerror = () => { if (token === speakToken) o.onEnd?.(); };
    }
    synth.speak(u);
  });
  // Chrome stops long queues when the tab is idle; keep it awake.
  const keep = setInterval(() => {
    if (token !== speakToken || !synth.speaking) { clearInterval(keep); return; }
    if (synth.paused) synth.resume();
  }, 5000);
}

/** Old helper kept for small replies. */
export function speak(parts: string[], o: SpeakOpts): void {
  speakLines(parts, o);
}

export function stopSpeaking(): void {
  speakToken++;
  if (ttsSupported()) window.speechSynthesis.cancel();
}

/** Indian way of saying rupees: 241500 -> "2 lakh 41 thousand 500 rupees". */
function inrWords(n: number): string {
  const v = Math.round(n);
  if (v >= 10_000_000) return `${(v / 10_000_000).toFixed(2).replace(/\.?0+$/, '')} crore`;
  if (v >= 100_000) {
    const l = Math.floor(v / 100_000), t = Math.round((v % 100_000) / 1000);
    return t ? `${l} lakh ${t} thousand` : `${l} lakh`;
  }
  return v.toLocaleString('en-IN');
}

export function cleanForSpeech(s: string): string {
  return s
    .replace(/₹\s?([\d.,]+)\s?(Cr|L|K)\b/g, (_m, n, u) => `${n.replace(/,/g, '')} ${u === 'Cr' ? 'crore' : u === 'L' ? 'lakh' : 'thousand'} rupees`)
    .replace(/₹\s?([\d,]+(?:\.\d+)?)/g, (_m, n) => `${inrWords(Number(n.replace(/,/g, '')))} rupees`)
    .replace(/−/g, 'minus ')
    .replace(/▲/g, 'up ').replace(/▼/g, 'down ')
    .replace(/(\d)%/g, '$1 percent')
    .replace(/\bvs\.?\b/gi, 'versus')
    .replace(/\s–\s/g, ' to ')
    .replace(/\s-\s/g, ', ')
    .replace(/(\d)\s?–\s?(\d)/g, '$1 to $2')
    .replace(/[•→·—|]/g, ', ')
    .replace(/#(\d)/g, 'number $1')
    .replace(/\bRTOs\b/g, 'R.T.O.s')
    .replace(/\bRTO\b/g, 'R.T.O.')
    .replace(/\bAOV\b/g, 'average order value')
    .replace(/\bCOD\b/g, 'C.O.D.')
    .replace(/\bQC\b/g, 'Q.C.')
    .replace(/\bCRM\b/g, 'C.R.M.')
    .replace(/\bSKUs?\b/g, (m) => (m.endsWith('s') ? 'S.K.U.s' : 'S.K.U.'))
    .replace(/\bAWB\b/g, 'A.W.B.')
    .replace(/\bMailDesk\b/g, 'Mail Gen')
    .replace(/\bOdoo\b/g, 'Oddo')
    .replace(/\b(\d+(?:\.\d+)?) d\b/g, '$1 days')
    .replace(/["“”*_]/g, '')
    .replace(/\s+,/g, ',')
    .replace(/,\s*,/g, ',')
    .replace(/\s+/g, ' ')
    .trim();
}

// ---------------------------------------------------------------------------
//  Listening
// ---------------------------------------------------------------------------

type Rec = {
  lang: string; interimResults: boolean; continuous: boolean; maxAlternatives: number;
  start(): void; stop(): void; abort(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  onspeechstart: (() => void) | null;
};

export function sttSupported(): boolean {
  const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
  return !!(w.SpeechRecognition || w.webkitSpeechRecognition);
}

/** Needs https or localhost (browsers block the mic on plain http over the network). */
export function micAllowedHere(): boolean {
  return window.isSecureContext;
}

export interface Listener { stop(): void; abort(): void }

export function listen(lang: string, h: {
  onInterim: (text: string) => void;
  onFinal: (text: string) => void;
  onError: (msg: string) => void;
  onEnd: () => void;
}): Listener | null {
  const w = window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec };
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!Ctor) return null;
  const rec = new Ctor();
  rec.lang = lang;
  rec.interimResults = true;
  rec.continuous = false;
  rec.maxAlternatives = 1;
  let finalText = '';
  rec.onresult = (e) => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) finalText += r[0].transcript;
      else interim += r[0].transcript;
    }
    h.onInterim((finalText + ' ' + interim).trim());
  };
  rec.onerror = (e) => {
    const msg: Record<string, string> = {
      'not-allowed': 'Microphone permission was blocked. Allow the mic for this site in the browser, or type instead.',
      'service-not-allowed': 'Voice input is not allowed here. You can type your question instead.',
      'no-speech': "I didn't hear anything. Tap the mic and try again.",
      'audio-capture': 'No microphone was found.',
      network: 'Voice recognition needs internet. You can type your question instead.',
      aborted: '',
    };
    const m = msg[e.error] ?? `Voice input stopped (${e.error}).`;
    if (m) h.onError(m);
  };
  rec.onend = () => {
    if (finalText.trim()) h.onFinal(finalText.trim());
    h.onEnd();
  };
  try { rec.start(); } catch { return null; }
  return { stop: () => { try { rec.stop(); } catch { /* */ } }, abort: () => { try { rec.abort(); } catch { /* */ } } };
}

/** Live microphone loudness 0..1 (for the orb). Returns a stop function. */
export async function micLevel(onLevel: (v: number) => void): Promise<() => void> {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    const src = ctx.createMediaStreamSource(stream);
    const an = ctx.createAnalyser();
    an.fftSize = 512;
    src.connect(an);
    const buf = new Uint8Array(an.fftSize);
    let raf = 0;
    const tick = () => {
      an.getByteTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) { const x = (buf[i] - 128) / 128; sum += x * x; }
      onLevel(Math.min(1, Math.sqrt(sum / buf.length) * 4));
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      cancelAnimationFrame(raf);
      stream.getTracks().forEach((t) => t.stop());
      ctx.close().catch(() => undefined);
      onLevel(0);
    };
  } catch {
    return () => onLevel(0);
  }
}
