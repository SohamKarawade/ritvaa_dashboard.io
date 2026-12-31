import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, ArrowDownRight, ExternalLink, Check, X, Package, MessageCircleQuestion, Info } from 'lucide-react';
import { formatCurrency } from '@/lib/format';
import { Chart } from './viz';
import { getOrderById } from '@/lib/analytics';
import { trackStage, TRACK_STEPS, ageDays } from '@/lib/delivery';
import type { Board, KpiItem, Section } from './board';

const GOLD = '#f2b84b';

export interface Focus { section?: string; item?: number }

interface Props {
  board: Board;
  focus: Focus;
  glow: boolean;
  onAsk: (q: string) => void;
  onOpenOrder: (id: string) => void;
  onOpen?: () => void;
  /** Scroll container (the bottom half) for keeping the focused part in view. */
  scrollRef?: React.RefObject<HTMLDivElement>;
}

/** Bottom half of the assistant page: everything behind the answer. */
export function BoardView({ board, focus, glow, onAsk, onOpenOrder, onOpen, scrollRef }: Props) {
  const refs = useRef<Record<string, HTMLDivElement | null>>({});
  // keep the part being explained in view (inside the bottom panel only)
  useEffect(() => {
    if (!focus.section) return;
    const el = refs.current[focus.section];
    const box = scrollRef?.current;
    if (!el) return;
    if (!box || box.scrollHeight <= box.clientHeight + 4) {
      // phones / tablets: the page itself scrolls — bring the part into view if it's off screen
      const r = el.getBoundingClientRect();
      if (r.top < 60 || r.top > window.innerHeight * 0.6) el.scrollIntoView({ behavior: 'smooth', block: r.height > window.innerHeight * 0.7 ? 'start' : 'center' });
      return;
    }
    const top = el.offsetTop - box.offsetTop;
    const visible = top >= box.scrollTop && top + Math.min(el.offsetHeight, box.clientHeight * 0.8) <= box.scrollTop + box.clientHeight;
    if (!visible) box.scrollTo({ top: Math.max(0, top - 16), behavior: 'smooth' });
  }, [focus.section, scrollRef]);

  return (
    <div className="space-y-4">
      {/* header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-amber-600 dark:text-amber-300">Answer board</p>
          <h2 className="font-display text-xl font-bold text-ink-900 dark:text-white sm:text-2xl">{board.title}</h2>
          {board.scope && <p className="text-xs text-ink-500 dark:text-white/50">{board.scope}</p>}
        </div>
        {board.open && onOpen && (
          <button onClick={onOpen} className="flex items-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-xs font-semibold text-amber-700 hover:bg-amber-400/20 dark:text-amber-200">
            {board.open.label} <ExternalLink className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      {board.headline && !board.empty && (
        <p className="rounded-2xl border border-amber-300/30 bg-gradient-to-r from-amber-400/10 via-transparent to-transparent px-4 py-2.5 font-display text-sm font-semibold text-ink-800 dark:text-amber-50 sm:text-base">{board.headline}</p>
      )}

      {board.caveat && !board.empty && (
        <p className="flex items-start gap-2 rounded-xl border border-sky-400/30 bg-sky-400/10 px-3 py-2 text-xs text-ink-700 dark:text-sky-100">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-500" /> <span>{board.caveat}</span>
        </p>
      )}

      {board.sections.length > 0 && (
        <div key={board.question + board.title} className="ai-board-in grid gap-4 lg:grid-cols-2">
          {board.sections.map((s) => (
            <div
              key={s.id}
              ref={(el) => { refs.current[s.id] = el; }}
              className={`ai-sec glass-card min-w-0 rounded-2xl border border-transparent p-4 ${wideOf(s) ? 'lg:col-span-2' : ''} ${glow && focus.section === s.id ? 'gold-focus' : ''}`}
            >
              <SectionView s={s} focusItem={glow && focus.section === s.id ? focus.item : undefined} onAsk={onAsk} onOpenOrder={onOpenOrder} />
            </div>
          ))}
        </div>
      )}

      {board.followUps.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="flex items-center gap-1 text-xs font-semibold text-ink-500 dark:text-white/50"><MessageCircleQuestion className="h-3.5 w-3.5" /> Ask next:</span>
          {board.followUps.map((f) => (
            <button key={f} onClick={() => onAsk(f)} className="rounded-full border border-ink-200 bg-white/70 px-3 py-1.5 text-xs font-medium text-ink-700 transition-colors hover:border-amber-400/60 hover:text-ink-900 dark:border-white/10 dark:bg-white/5 dark:text-white/75 dark:hover:text-white">
              {f}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function wideOf(s: Section): boolean {
  if ('wide' in s && s.wide) return true;
  if (s.kind === 'kpis') return s.items.length >= 3;
  return false;
}

function Title({ children, note }: { children: React.ReactNode; note?: string }) {
  return (
    <div className="mb-3">
      <h3 className="text-sm font-semibold text-ink-900 dark:text-white">{children}</h3>
      {note && <p className="text-[11px] text-ink-500 dark:text-white/45">{note}</p>}
    </div>
  );
}

function SectionView({ s, focusItem, onAsk, onOpenOrder }: { s: Section; focusItem?: number; onAsk: (q: string) => void; onOpenOrder: (id: string) => void }) {
  switch (s.kind) {
    case 'kpis': {
      const cols = s.cols ?? Math.min(5, s.items.length);
      const grid = cols >= 5 ? 'grid-cols-2 sm:grid-cols-3 xl:grid-cols-5' : cols === 4 ? 'grid-cols-2 xl:grid-cols-4' : cols === 3 ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-2';
      return (
        <>
          {s.title && <Title>{s.title}</Title>}
          <div className={`grid gap-2.5 ${grid}`}>
            {s.items.map((k, i) => <Tile key={k.label + i} k={k} pop={focusItem === i} />)}
          </div>
        </>
      );
    }
    case 'chart':
      return (
        <>
          <Title note={s.note}>{s.title}</Title>
          <Chart viz={s.viz} />
        </>
      );
    case 'table':
      return (
        <>
          <Title note={s.note}>{s.title}</Title>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-ink-200 dark:border-white/10">
                  {s.table.columns.map((c, i) => (
                    <th key={c + i} className={`whitespace-nowrap px-1.5 py-2 sm:px-2.5 text-[10px] font-semibold uppercase tracking-wider text-ink-500 dark:text-white/50 ${s.table.align?.[i] === 'right' ? 'text-right' : 'text-left'}`}>{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {s.table.rows.map((r, ri) => (
                  <tr key={ri}
                    onClick={s.openOrders ? () => onOpenOrder(String(r[0])) : undefined}
                    className={`ai-item border-b border-ink-100 last:border-0 dark:border-white/5 ${s.openOrders ? 'cursor-pointer hover:bg-amber-50 dark:hover:bg-white/5' : ''} ${focusItem === ri ? 'gold-pop' : ''}`}>
                    {r.map((c, ci) => (
                      <td key={ci} className={`px-1.5 py-2 tabular-nums text-ink-800 dark:text-white/85 sm:px-2.5 ${s.table.align?.[ci] === 'right' ? 'text-right' : 'text-left'} ${ci === (s.table.columns[0] === '#' ? 1 : 0) ? 'max-w-[130px] truncate font-medium sm:max-w-[260px]' : 'whitespace-nowrap'}`} title={String(c)}>{c}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      );
    case 'list':
      return (
        <>
          <Title>{s.title}</Title>
          <div className="space-y-2">
            {s.items.map((it, i) => (
              <button key={i} disabled={!it.ask} onClick={() => it.ask && onAsk(it.ask)}
                className={`ai-item flex w-full items-start gap-2.5 rounded-xl border border-ink-200/70 bg-white/60 px-3 py-2.5 text-left text-sm text-ink-800 dark:border-white/10 dark:bg-white/[0.03] dark:text-white/85 ${it.ask ? 'hover:border-amber-400/60' : 'cursor-default'} ${focusItem === i ? 'gold-pop' : ''}`}>
                <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${it.tone === 'good' ? 'bg-emerald-500' : it.tone === 'bad' ? 'bg-rose-500' : 'bg-sky-500'}`} />
                <span className="flex-1">{it.text}</span>
                {it.ask && <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-300">Ask →</span>}
              </button>
            ))}
          </div>
        </>
      );
    case 'text':
      return (
        <>
          {s.title && <Title>{s.title}</Title>}
          <div className="space-y-2 text-sm leading-relaxed text-ink-700 dark:text-white/80">
            {s.paragraphs.map((p, i) => <p key={i} className={i === 0 ? 'text-base font-medium text-ink-900 dark:text-white' : ''}>{p}</p>)}
          </div>
        </>
      );
    case 'order':
      return <OrderCard id={s.orderId} onOpen={() => onOpenOrder(s.orderId)} />;
  }
}

function Spark({ data, color }: { data: number[]; color: string }) {
  const max = Math.max(...data, 1);
  const w = 100, h = 26;
  const pts = data.map((v, i) => `${(i / Math.max(1, data.length - 1)) * w},${h - (v / max) * (h - 3) - 1.5}`).join(' ');
  const id = useMemo(() => `sp${Math.random().toString(36).slice(2, 8)}`, []);
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="mt-2 h-6 w-full">
      <defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor={color} stopOpacity="0.35" /><stop offset="100%" stopColor={color} stopOpacity="0" /></linearGradient></defs>
      <polygon points={`0,${h} ${pts} ${w},${h}`} fill={`url(#${id})`} />
      <polyline points={pts} fill="none" stroke={color} strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
      <circle cx={w} cy={h - (data[data.length - 1] / max) * (h - 3) - 1.5} r="2.2" fill={color} />
    </svg>
  );
}

function Tile({ k, pop }: { k: KpiItem; pop: boolean }) {
  const accent = k.accent ?? GOLD;
  return (
    <div className={`ai-item relative min-w-0 overflow-hidden rounded-xl border border-ink-200/70 bg-white/70 px-3 py-2.5 dark:border-white/10 dark:bg-white/[0.04] ${pop ? 'gold-pop' : ''}`}>
      <span className="absolute inset-y-0 left-0 w-1 rounded-l-xl" style={{ background: accent }} />
      <p className="truncate pl-1 text-[10px] font-semibold uppercase tracking-wider text-ink-500 dark:text-white/50">{k.label}</p>
      <p className="truncate pl-1 font-display text-xl font-extrabold tabular-nums text-ink-900 dark:text-white sm:text-2xl" title={k.value}>{k.value}</p>
      {k.delta && (
        <p className={`flex items-center gap-0.5 pl-1 text-[11px] font-semibold ${k.deltaTone === 'good' ? 'text-emerald-600 dark:text-emerald-400' : k.deltaTone === 'bad' ? 'text-rose-600 dark:text-rose-400' : 'text-ink-500 dark:text-white/50'}`}>
          {k.delta.startsWith('▲') && <ArrowUpRight className="h-3 w-3 shrink-0" />}
          {k.delta.startsWith('▼') && <ArrowDownRight className="h-3 w-3 shrink-0" />}
          <span className="truncate">{k.delta.replace(/^[▲▼]\s*/, '')}</span>
        </p>
      )}
      {k.hint && <p className="truncate pl-1 text-[10px] text-ink-400 dark:text-white/40" title={k.hint}>{k.hint}</p>}
      {k.spark && k.spark.some((v) => v > 0) && <Spark data={k.spark} color={accent} />}
    </div>
  );
}

function OrderCard({ id, onOpen }: { id: string; onOpen: () => void }) {
  const o = getOrderById(id);
  const [shown, setShown] = useState(-1);
  const st = o ? trackStage(o) : null;
  useEffect(() => {
    if (!st) return;
    setShown(-1);
    let s = -1;
    const t = setInterval(() => { s += 1; setShown(s); if (s >= st.step) clearInterval(t); }, 260);
    return () => clearInterval(t);
  }, [id, st?.step]);
  if (!o || !st) return null;
  const color = st.failed ? '#f43f5e' : '#10b981';
  const fill = shown < 0 ? 0 : (Math.min(shown, 3) / 3) * 100;
  const cells: [string, string][] = [
    ['Customer', o.customer], ['City', `${o.city}, ${o.state}`], ['Value', formatCurrency(o.value)], ['Payment', o.paymentMode],
    ['Courier', String(o.deliveryPartner)], ['AWB', o.details?.awb || '—'], ['Ordered', new Date(o.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })],
    [o.status === 'delivered' ? 'Delivered' : st.failed ? 'Closed' : 'Days since order', o.deliveredDate ? new Date(o.deliveredDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : `${ageDays(o)} days`],
  ];
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-ink-900 dark:text-white"><Package className="h-4 w-4 text-amber-500" /> Order {o.id}</h3>
        <button onClick={onOpen} className="flex items-center gap-1 rounded-lg bg-gradient-to-r from-amber-400 to-rose-500 px-3 py-1.5 text-xs font-semibold text-white">Full order <ExternalLink className="h-3 w-3" /></button>
      </div>
      <div className="relative mx-auto mb-5 max-w-xl px-2">
        <div className="absolute left-[12%] right-[12%] top-4 h-1 rounded-full bg-ink-200 dark:bg-white/10" />
        <div className="absolute left-[12%] top-4 h-1 rounded-full transition-all duration-300" style={{ width: `${0.76 * fill}%`, background: color, boxShadow: `0 0 10px ${color}` }} />
        <div className="relative grid grid-cols-4">
          {TRACK_STEPS.map((l, i) => (
            <div key={l} className="flex flex-col items-center">
              <span className="flex h-9 w-9 items-center justify-center rounded-full border-2 transition-all duration-300" style={{ borderColor: shown >= i ? color : 'rgba(148,163,184,.5)', background: shown >= i ? color : 'transparent' }}>
                {shown >= i ? (st.failed ? <X className="h-4 w-4 text-white" strokeWidth={3} /> : <Check className="h-4 w-4 text-white" strokeWidth={3} />) : <span className="h-2 w-2 rounded-full bg-ink-300 dark:bg-white/25" />}
              </span>
              <span className={`mt-1.5 text-[11px] font-semibold ${shown >= i ? (st.failed ? 'text-rose-500' : 'text-emerald-600 dark:text-emerald-400') : 'text-ink-400 dark:text-white/40'}`}>{l}</span>
            </div>
          ))}
        </div>
        {st.failed && <p className="mt-2 text-center text-xs font-semibold text-rose-500">{st.failLabel}</p>}
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {cells.map(([k, v]) => (
          <div key={k} className="min-w-0 rounded-lg bg-ink-50 px-2.5 py-1.5 dark:bg-white/[0.04]">
            <p className="text-[9px] font-semibold uppercase tracking-wider text-ink-500 dark:text-white/45">{k}</p>
            <p className="truncate text-xs font-bold text-ink-900 dark:text-white" title={v}>{v}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
