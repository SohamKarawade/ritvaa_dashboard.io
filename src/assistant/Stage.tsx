import { useEffect, useRef, type MutableRefObject } from 'react';
import type { BotState } from './types';
import { POSES, type Pose } from './Robot';

const SRC = (p: Pose) => `${import.meta.env.BASE_URL}robot/${p}.webp`;

const COLORS: Record<BotState, [number, number, number][]> = {
  idle: [[240, 190, 110], [196, 120, 60]],
  greeting: [[240, 190, 110], [236, 72, 153]],
  listening: [[90, 215, 225], [59, 130, 246]],
  thinking: [[167, 139, 250], [236, 72, 153]],
  speaking: [[246, 190, 80], [236, 90, 70]],
  success: [[95, 211, 141], [240, 190, 110]],
  error: [[245, 158, 116], [244, 63, 94]],
};

interface StageProps {
  state: BotState;
  pose: Pose;
  /** 0..1 live loudness: microphone while listening, word pulses while speaking. */
  levelRef: MutableRefObject<number>;
  size: number;
}

/**
 * The talking circle: a ring of sound waves around a glowing disc with the
 * robot inside. Waves follow your voice while listening, pulse with every
 * word while the robot talks, orbit while it thinks and breathe when idle.
 * The robot bobs, leans, tilts and bounces on each word.
 */
export function Stage({ state, pose, levelRef, size }: StageProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = size * dpr;
    cv.height = size * dpr;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    let raf = 0;
    let shown = 0;
    let t0 = performance.now();
    let colA = COLORS[stateRef.current][0].slice() as number[];
    let colB = COLORS[stateRef.current][1].slice() as number[];
    const N = 120;
    const cx = size / 2, cy = size / 2;
    const R = size * 0.335;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const draw = (now: number) => {
      const t = (now - t0) / 1000;
      const st = stateRef.current;
      let target = levelRef.current;
      // speaking: word pulses + a soft "voice" wobble so it never looks frozen
      if (st === 'speaking') { target = Math.max(target, 0.28 + 0.18 * Math.sin(t * 9.3) * Math.sin(t * 3.1)); levelRef.current *= 0.86; }
      if (st === 'thinking') target = 0.35;
      if (st === 'idle' || st === 'greeting') target = Math.max(target, 0.08 + 0.05 * Math.sin(t * 1.4));
      shown += (target - shown) * (target > shown ? 0.4 : 0.1);
      rootRef.current?.style.setProperty('--lvl', shown.toFixed(3));
      rootRef.current?.style.setProperty('--tilt', st === 'thinking' ? String(Math.sin(t * 1.3) * 3) : st === 'listening' ? '2' : '0');

      // ease colours to the state's palette
      const [ta, tb] = COLORS[st];
      colA = colA.map((c, i) => c + (ta[i] - c) * 0.06);
      colB = colB.map((c, i) => c + (tb[i] - c) * 0.06);
      const rgba = (c: number[], a: number) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;

      ctx.clearRect(0, 0, size, size);
      // soft outer glow
      const g = ctx.createRadialGradient(cx, cy, R * 0.7, cx, cy, R * 1.55);
      g.addColorStop(0, rgba(colA, 0.18 + shown * 0.25));
      g.addColorStop(1, rgba(colB, 0));
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(cx, cy, R * 1.55, 0, Math.PI * 2); ctx.fill();

      // wave bars around the circle
      ctx.lineCap = 'round';
      for (let i = 0; i < N; i++) {
        const a = (i / N) * Math.PI * 2 - Math.PI / 2;
        let amp: number;
        if (st === 'thinking') {
          const head = (t * 2.2) % (Math.PI * 2);
          const d = Math.abs(((a + Math.PI / 2 - head + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
          amp = 0.15 + 0.85 * Math.max(0, 1 - d / 1.1);
        } else {
          const w = Math.sin(a * 3 + t * 2.1) * 0.5 + Math.sin(a * 7 - t * 3.7) * 0.3 + Math.sin(a * 13 + t * 5.3) * 0.2;
          amp = 0.25 + 0.75 * Math.abs(w);
        }
        const len = size * (0.012 + (reduce ? 0.02 : 0.11) * shown * amp + 0.012 * amp);
        const r1 = R + size * 0.012;
        const mix = (Math.sin(a + t * 0.6) + 1) / 2;
        const c = colA.map((v, k) => v + (colB[k] - v) * mix);
        ctx.strokeStyle = rgba(c, 0.55 + 0.4 * amp * Math.min(1, shown * 2 + 0.2));
        ctx.lineWidth = Math.max(1.6, size * 0.0095);
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
        ctx.lineTo(cx + Math.cos(a) * (r1 + len), cy + Math.sin(a) * (r1 + len));
        ctx.stroke();
      }
      // two thin orbit rings
      for (let k = 0; k < 2; k++) {
        const rr = R * (1.32 + k * 0.12) + shown * size * 0.02;
        ctx.strokeStyle = rgba(k ? colB : colA, 0.18 + shown * 0.25);
        ctx.lineWidth = 1.2;
        ctx.setLineDash(k ? [3, 7] : []);
        ctx.beginPath();
        const start = t * (k ? -0.4 : 0.25);
        ctx.arc(cx, cy, rr, start, start + Math.PI * (k ? 2 : 1.4));
        ctx.stroke();
      }
      ctx.setLineDash([]);
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(raf); t0 = 0; };
  }, [size, levelRef]);

  return (
    <div ref={rootRef} className={`ai-stage st-${state}`} style={{ width: size, height: size }} aria-hidden="true">
      <span className="ai-halo" />
      <canvas ref={canvasRef} />
      <span className="ai-disc" />
      <div className="ai-robot">
        <div className="ai-robot-idle" key={state === 'success' ? 'hop' : 'still'}>
          <div className="ai-robot-move">
            {POSES.map((p) => (
              <img key={p} src={SRC(p)} alt="" draggable={false} className="ai-pose"
                style={{ opacity: p === pose ? 1 : 0, transform: p === pose ? 'none' : 'scale(0.94) translateY(6px)' }} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
