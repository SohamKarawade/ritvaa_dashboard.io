import { useEffect, useRef, type MutableRefObject } from 'react';
import type { BotState } from './types';

export type Pose = 'hi' | 'thumbs' | 'jewellery' | 'explain' | 'idea' | 'bye' | 'back';
export const POSES: Pose[] = ['hi', 'thumbs', 'jewellery', 'explain', 'idea', 'bye', 'back'];
const SRC = (p: Pose) => `${import.meta.env.BASE_URL}robot/${p}.webp`;

/** Default pose for each state. */
export function poseFor(state: BotState, hint?: Pose): Pose {
  if (hint) return hint;
  switch (state) {
    case 'greeting': return 'hi';
    case 'listening': return 'explain';
    case 'thinking': return 'idea';
    case 'speaking': return 'explain';
    case 'success': return 'thumbs';
    case 'error': return 'idea';
    default: return 'explain';
  }
}

let preloaded = false;
export function preloadPoses(): void {
  if (preloaded) return;
  preloaded = true;
  for (const p of [...POSES, 'head' as Pose]) { const i = new Image(); i.src = SRC(p); }
}

interface RobotProps {
  state: BotState;
  pose: Pose;
  /** 0..1 live loudness (mic while listening, words while speaking). */
  levelRef?: MutableRefObject<number>;
  /** Height of the robot in px. */
  size?: number;
  className?: string;
}

/**
 * The robot standing in front of a glowing orb. The orb breathes when idle,
 * follows the microphone while listening, swirls while thinking and pulses
 * with each spoken word. The robot floats, sways and pops when a state changes.
 */
export function Robot({ state, pose, levelRef, size = 190, className = '' }: RobotProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const shown = useRef(0);

  // Smooth the live level into a CSS variable (no React re-render per frame).
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const target = levelRef?.current ?? 0;
      shown.current += (target - shown.current) * (target > shown.current ? 0.45 : 0.12);
      if (levelRef && state === 'speaking') levelRef.current *= 0.9; // word pulses fade
      rootRef.current?.style.setProperty('--lvl', shown.current.toFixed(3));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [levelRef, state]);

  const w = Math.round(size * 0.92);
  return (
    <div
      ref={rootRef}
      className={`bot-stage bot-${state} ${className}`}
      style={{ width: w, height: size, ['--lvl' as string]: '0' }}
      aria-hidden="true"
    >
      {/* orb + rings */}
      <div className="bot-orb-wrap" style={{ width: w * 0.92, height: w * 0.92 }}>
        <span className="bot-ring bot-ring-1" />
        <span className="bot-ring bot-ring-2" />
        <span className="bot-ring bot-ring-3" />
        <span className="bot-orb">
          <span className="bot-orb-swirl" />
          <span className="bot-orb-shine" />
        </span>
      </div>
      {/* robot (all poses stacked, cross-fading) */}
      <div className="bot-body" key={state}>
        <div className="bot-float">
          {POSES.map((p) => (
            <img
              key={p}
              src={SRC(p)}
              alt=""
              draggable={false}
              className="bot-pose"
              style={{ opacity: p === pose ? 1 : 0, transform: p === pose ? 'none' : 'scale(0.96)' }}
            />
          ))}
        </div>
      </div>
      <span className="bot-shadow" />
    </div>
  );
}

/** Small round head for the floating button / chat avatar. */
export function RobotHead({ size = 40, className = '' }: { size?: number; className?: string }) {
  return (
    <span className={`bot-head ${className}`} style={{ width: size, height: size }}>
      <img src={`${import.meta.env.BASE_URL}robot/head.webp`} alt="" draggable={false} />
    </span>
  );
}
