import type { Filters, PageKey } from '@/lib/types';
import type { Period } from './dates';

export type MetricKey =
  | 'orders' | 'revenue' | 'aov' | 'units' | 'customers'
  | 'delivered' | 'rto' | 'cancelled' | 'returned' | 'pending' | 'in_transit'
  | 'rto_rate' | 'cancel_rate' | 'delivery_rate' | 'cod_share' | 'delivery_days';

export type DimKey =
  | 'category' | 'collection' | 'brand' | 'vendor' | 'gender' | 'product'
  | 'state' | 'city' | 'channel' | 'deliveryPartner' | 'paymentMode' | 'status'
  | 'day' | 'week' | 'month' | 'weekday';

/** Filter keys the assistant may set on the dashboard (allow-list). */
export type FilterKey = 'channel' | 'category' | 'collection' | 'brand' | 'paymentMode' | 'deliveryPartner' | 'status' | 'gender' | 'vendor' | 'state' | 'city';
export const FILTER_KEYS: FilterKey[] = ['channel', 'category', 'collection', 'brand', 'paymentMode', 'deliveryPartner', 'status', 'gender', 'vendor', 'state', 'city'];

export interface Query {
  metric: MetricKey;
  dim?: DimKey;
  topN?: number;
  order: 'desc' | 'asc';
  /** Date range of the question (null = the dashboard's current range). */
  period: Period | null;
  /** Second period to compare with. */
  compare?: Period;
  /** Compare a few values of one dimension ("Mumbai and Delhi"). */
  compareValues?: { key: FilterKey; values: string[] };
  /** Leave out one status (the dashboard can only pick one, not exclude). */
  excludeStatus?: string;
  why?: boolean;
  /** "show me …" over several days -> trend chart. */
  trend?: boolean;
  share?: boolean;
}

export type Intent =
  | { kind: 'query'; query: Query; patch: Partial<Filters>; ack: AckKind }
  | { kind: 'reset' }
  | { kind: 'remove'; keys: (FilterKey | 'date')[] }
  | { kind: 'navigate'; page: PageKey; label: string }
  | { kind: 'mode'; mode: 'onpoint' | 'detailed' }
  | { kind: 'insights' }
  | { kind: 'clarify'; key: FilterKey; question: string; options: string[] }
  | { kind: 'help' }
  | { kind: 'smalltalk'; reply: string }
  | { kind: 'unsupported'; reply: string }
  | { kind: 'unknown' };

export type AckKind = 'show' | 'compare' | 'why' | 'top' | 'filter' | 'number' | 'breakdown';

export interface Kpi { label: string; value: string; sub?: string; tone?: 'up' | 'down' | 'neutral' }
export interface TableData { columns: string[]; rows: (string | number)[][]; align?: ('left' | 'right')[] }

export type VizFormat = 'currency' | 'number' | 'percent' | 'days';
export interface VizPoint { label: string; value: number; color?: string; note?: string }

export type Viz =
  /** Horizontal bars, one colour; `highlight` rows in the accent, rest grey. */
  | { kind: 'bars'; title: string; data: VizPoint[]; format: VizFormat; highlight?: number[]; avg?: boolean; share?: boolean }
  /** Vertical bars over time / buckets; `highlight` = gold column. */
  | { kind: 'columns'; title: string; data: VizPoint[]; format: VizFormat; highlight?: number; avg?: boolean }
  /** One line over time, optional moving average and labelled extremes. */
  | { kind: 'line'; title: string; data: VizPoint[]; format: VizFormat; ma?: number; avg?: boolean; extremes?: boolean; partialLast?: boolean; forecastFrom?: number; target?: { value: number; label: string } }
  | { kind: 'compareLine'; title: string; labels: string[]; values: number[]; compare: number[]; valueLabel: string; compareLabel: string; format: VizFormat }
  /** Part-to-whole — drawn as one 100% stacked bar with a legend. */
  | { kind: 'donut'; title: string; data: VizPoint[]; format: 'currency' | 'number' }
  /** Change per item around zero (▲ green / ▼ red). */
  | { kind: 'diverging'; title: string; data: VizPoint[]; format: VizFormat }
  /** Start → steps (+/−) → end. */
  | { kind: 'waterfall'; title: string; start: VizPoint; steps: VizPoint[]; end: VizPoint; format: VizFormat }
  /** Ordered stages with the drop between them. */
  | { kind: 'funnel'; title: string; stages: VizPoint[] }
  /** Calendar heatmap: one cell per day (YYYY-MM-DD). */
  | { kind: 'heat'; title: string; days: { date: string; value: number }[]; format: VizFormat }
  /** Concentration curve: share of the total from the top x% of items. */
  | { kind: 'lorenz'; title: string; values: number[]; unit: string }
  /** Rates against a benchmark (0–100). */
  | { kind: 'meter'; title: string; items: { label: string; value: number; benchmark?: number; benchLabel?: string; goodHigh?: boolean }[] };

export interface Answer {
  title: string;
  question: string;
  /** Numbers only (On Point mode). */
  onPoint: string;
  /** Spoken form of onPoint. */
  onPointSpeech: string;
  /** Detailed mode: short paragraphs / bullet lines ("• …"). */
  detailed: string[];
  detailedSpeech: string;
  kpis: Kpi[];
  viz?: Viz;
  table?: TableData;
  /** Text about the scope: "Yesterday · Mumbai · excl. cancelled & RTO". */
  scope: string;
  empty?: boolean;
  /** Clicking a row of the chart / table runs this follow-up. */
  drillKey?: FilterKey;
}

export interface Insight {
  id: string;
  text: string;
  tone: 'good' | 'bad' | 'info';
  /** Shown when the insight is clicked. */
  query: Query;
  /** Dashboard filters to set when clicked. */
  patch: Partial<Filters>;
}

export interface ChatMessage {
  id: string;
  from: 'user' | 'bot';
  text: string;
  /** Big number(s) for On Point answers. */
  big?: string;
  lines?: string[];
  insights?: Insight[];
  options?: string[];
  error?: boolean;
}

export type BotState = 'idle' | 'greeting' | 'listening' | 'thinking' | 'speaking' | 'success' | 'error';
