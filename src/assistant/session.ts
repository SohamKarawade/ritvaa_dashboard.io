/**
 * The conversation lives here (not inside the page), so leaving the
 * assistant page and coming back keeps the chat, the board and the
 * robot's memory of what you were talking about.
 */
import { Brain } from './brain';
import type { Board } from './board';

export interface ChatMsg {
  id: string;
  from: 'user' | 'bot';
  /** User text, or the bot's lines. */
  text?: string;
  lines?: string[];
  thoughts?: string[];
  options?: string[];
  headline?: string;
  error?: boolean;
}

export interface Session {
  user: string;
  brain: Brain;
  messages: ChatMsg[];
  board: Board | null;
  /** Something to do as soon as the page opens ("listen", or a question). */
  pending?: { kind: 'listen' } | { kind: 'ask'; text: string };
  greeted: boolean;
}

let session: Session | null = null;
let seq = 0;
export const msgId = () => `c${++seq}`;

export function getSession(user: string): Session {
  if (!session || session.user !== user) session = { user, brain: new Brain(), messages: [], board: null, greeted: false };
  return session;
}

/** Ask the page to do something when it opens (used by the floating robot). */
export function queueAction(user: string, a: Session['pending']): void {
  getSession(user).pending = a;
}
