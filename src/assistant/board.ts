/**
 * The robot's answer: a "board" of sections (numbers, charts, tables, lists)
 * shown in the bottom half of the assistant page, plus the script it speaks.
 * Every script line can point at a section (and an item in it), which glows
 * gold while that line is being said.
 */
import type { Filters, PageKey } from '@/lib/types';
import type { Viz, TableData } from './types';
import type { Pose } from './Robot';

export type Tone = 'good' | 'bad' | 'neutral';

export interface KpiItem {
  label: string;
  value: string;
  /** "+12.4% vs day before" */
  delta?: string;
  deltaTone?: Tone;
  hint?: string;
  /** Mini trend line under the number. */
  spark?: number[];
  accent?: string;
}

export interface ListItem { text: string; tone?: 'good' | 'bad' | 'info'; ask?: string }

export type Section =
  | { id: string; kind: 'kpis'; title?: string; items: KpiItem[]; cols?: 2 | 3 | 4 | 5 | 6 }
  | { id: string; kind: 'chart'; title: string; note?: string; viz: Viz; wide?: boolean }
  | { id: string; kind: 'table'; title: string; note?: string; table: TableData; wide?: boolean; openOrders?: boolean }
  | { id: string; kind: 'list'; title: string; items: ListItem[]; wide?: boolean }
  | { id: string; kind: 'text'; title?: string; paragraphs: string[]; wide?: boolean }
  | { id: string; kind: 'order'; orderId: string; wide?: boolean };

export interface ScriptLine {
  /** Shown in the chat bubble. */
  text: string;
  /** Said out loud (defaults to text). */
  say?: string;
  /** Section that glows while this line is said. */
  focus?: string;
  /** Item inside that section (KPI tile / list row). */
  item?: number;
}

export interface Board {
  title: string;
  /** "Yesterday · 12 Oct 2026 · all channels" */
  scope?: string;
  question: string;
  /** Big one-line answer (On Point mode, chat header). */
  headline?: string;
  /** A data caveat shown under the headline ("data only runs to 11 Sep…"). */
  caveat?: string;
  sections: Section[];
  script: ScriptLine[];
  /** "How I worked it out" steps. */
  thoughts: string[];
  followUps: string[];
  pose?: Pose;
  /** Mood when done: good news / bad news. */
  mood?: Tone;
  /** "Open this on the dashboard" */
  open?: { page: PageKey; label: string; patch?: Partial<Filters> };
  empty?: boolean;
}

/** A reply that isn't a full board (small talk, questions back, navigation). */
export interface BotReply {
  board?: Board;
  /** Text-only reply (no board). */
  say?: ScriptLine[];
  thoughts?: string[];
  followUps?: string[];
  options?: string[];
  navigate?: { page: PageKey; label: string; patch?: Partial<Filters> };
  pose?: Pose;
  error?: boolean;
  mode?: 'onpoint' | 'detailed';
  /** Keep the board that's on screen (e.g. small talk). */
  keepBoard?: boolean;
}

let n = 0;
export const sid = (p: string) => `${p}-${++n}`;
