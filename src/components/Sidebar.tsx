import { createPortal } from 'react-dom';
import { useEffect, useState } from 'react';
import { Map as MapIcon, BellRing, ShoppingBasket, MessageSquareHeart, FileCheck2, ArrowLeftRight, Flame, BadgeIndianRupee, Factory, Archive, Boxes, Brain, HeartPulse, PackageSearch, PieChart, BarChart3, ShoppingBag, PhoneCall, PackageCheck, ShoppingCart, Bot, CalendarDays, ChevronDown, Globe, LayoutDashboard, Truck, Users, Package, Gem, Moon, Sun, LogOut, Scale, ListChecks, Store, ShieldCheck, KeyRound, FileDown, Loader2, Sparkles, Settings, X, Search } from 'lucide-react';
import type { PageKey, ThemeMode } from '@/lib/types';
import type { SessionUser } from '@/lib/auth';
import { OPTIONAL_PAGES, pageAllowed, usePagesOn } from '@/lib/pageSettings';
import { downloadBangleVendors } from '@/lib/bangleVendorReport';
import { downloadCategoryReports, downloadVeedikaReports } from '@/lib/categoryReports';
import { downloadNavrangKada } from '@/lib/vendorListReport';

/** Which half of the store dashboard is shown. */
export type StoreView = 'customer' | 'product' | 'calendar';

interface SidebarProps {
  activePage: PageKey;
  /** `view` is set for the two Store Dashboard entries. */
  onNavigate: (page: PageKey, view?: StoreView) => void;
  /** Customer or Product Analysis, while the store page is open. */
  storeView?: StoreView;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onLogout?: () => void;
  /** Logged-in user (the Developer page shows only for developers). */
  user?: SessionUser | null;
  onChangePassword?: () => void;
  /** Shown inside the phone menu (the desktop sidebar is hidden on small screens). */
  mobile?: boolean;
  /** Order alerts still to check (badge on "Alerts"). */
  alertCounts?: { red: number; yellow: number };
}

interface NavLeaf { key: PageKey; label: string; icon: typeof LayoutDashboard; view?: StoreView }
interface NavGroup { id: string; label: string; icon: typeof LayoutDashboard; items: NavLeaf[] }

const ASSISTANT: NavLeaf = { key: 'assistant', label: 'AI Assistant', icon: Bot };
// Overview of Ritvaa HO (online) and Store together - a slider on the page switches between them
const OVERVIEW: NavLeaf = { key: 'overview', label: 'Overview', icon: LayoutDashboard };
// One search box for everything: online orders, store bills, products (SKU)
const SEARCH: NavLeaf = { key: 'search', label: 'Search', icon: Search };
// One calendar: Ritvaa HO and Store (slider)
const CALENDAR: NavLeaf = { key: 'calendar', label: 'Calendar', icon: CalendarDays };
// India map down to PIN codes (online orders + store bills)
const MAP: NavLeaf = { key: 'map', label: 'Map', icon: MapIcon };
// Online + store: top 20 products as cards
const TOP_PRODUCTS: NavLeaf = { key: 'top-products', label: 'Products', icon: Gem };
// Online + store + carts together, right below Map
const TRENDING: NavLeaf = { key: 'trending', label: 'Trending', icon: Flame };
const SMART_PRICING: NavLeaf = { key: 'smart-pricing', label: 'Smart Pricing', icon: BadgeIndianRupee };
// Online + store together, vendor-wise
const VENDORS: NavLeaf = { key: 'vendors', label: 'Vendor', icon: Factory };
// Lunessa, Kavora, BRISCA and how Ritvaa compares
// every website product: Selected / Removed / Pending, from the Excel
const PRODUCT_STATUS: NavLeaf = { key: 'product-status', label: 'Product Status', icon: ListChecks };
const COMPETITOR: NavLeaf = { key: 'competitor', label: 'Competitor', icon: Scale };
// Store sales persons (StoreDesk) + Ritvaa HO teams (work tracker)
const TEAMS: NavLeaf = { key: 'teams', label: 'Teams', icon: Users };
// The "Abandoned Cart & Alerts" login (role "carts") sees only these two
const ABANDONED: NavLeaf = { key: 'abandoned', label: 'Abandoned Cart', icon: ShoppingBasket };
// Only for the Online Sales login (role "sales"), which sees nothing else.
const ONLINE_SALES: NavLeaf = { key: 'online-sales', label: 'Online Sales', icon: BarChart3 };
const DEVELOPER: NavLeaf = { key: 'developer', label: 'Developer', icon: ShieldCheck };
// Pending orders that may end in RTO / cancellation (bell in the top bar too)
const ALERTS: NavLeaf = { key: 'alerts', label: 'Alerts', icon: BellRing };

const GROUPS: NavGroup[] = [
  {
    id: 'online', label: 'Ritvaa HO', icon: Globe, items: [
      { key: 'abandoned', label: 'Abandoned Cart', icon: ShoppingBasket },
      { key: 'delivery-partners', label: 'Delivery Partners', icon: Users },
    ],
  },
  {
    id: 'store', label: 'Store', icon: Store, items: [
      { key: 'store-feedback', label: 'Customer Feedback', icon: MessageSquareHeart },
      { key: 'store-eod', label: 'EOD Reports', icon: FileCheck2 },
      { key: 'store-stock', label: 'Stock Changes', icon: ArrowLeftRight },
    ],
  },
  {
    id: 'stock', label: 'Stock', icon: Boxes, items: [
      { key: 'stock-analysis', label: 'Stock Analysis', icon: PieChart },
      { key: 'stock-health', label: 'Restock Status', icon: HeartPulse },
      { key: 'stock-intel', label: 'Stock Intelligence', icon: Brain },
      { key: 'stock-dead', label: 'Slow & Dead Stock', icon: Archive },
    ],
  },
];
// Sales events (above Alerts)
const SALES_GROUP: NavGroup = { id: 'sales', label: 'Sales', icon: Sparkles, items: [{ key: 'black-friday', label: 'Black Friday Sale', icon: Sparkles }] };
// The Stock login keeps its SKU Search page
const STOCK_SKU_SEARCH: NavLeaf = { key: 'stock-search', label: 'SKU Search', icon: PackageSearch };

const OPEN_KEY = 'ritvaa-nav-open';
function readOpen(): Record<string, boolean> {
  try { return JSON.parse(localStorage.getItem(OPEN_KEY) || '{}') || {}; } catch { return {}; }
}

import { isOnlineOnly } from '@/lib/access';

export function Sidebar({ activePage, onNavigate, storeView = 'customer', theme, onToggleTheme, onLogout, user, onChangePassword, mobile = false, alertCounts }: SidebarProps) {
  const isSales = user?.role === 'sales';
  const onlineOnly = user?.role === 'online' || isOnlineOnly();
  const isActive = (n: NavLeaf) => (n.key === 'overview' ? activePage === 'overview' || activePage === 'store-overview' : activePage === n.key && (!n.view || n.view === storeView));
  const [pagesOn, setPageOn] = usePagesOn();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const shown = (n: NavLeaf) => pageAllowed(n.key, pagesOn);
  const groupOf = (page: PageKey) => [...GROUPS, SALES_GROUP].find((g) => g.items.some((n) => n.key === page))?.id;

  // Which dropdowns are open. Both start open; the one holding the open page
  // always opens. Remembered on this computer.
  const [open, setOpen] = useState<Record<string, boolean>>(() => ({ online: true, store: true, stock: true, sales: true, ...readOpen(), reports: false }));
  useEffect(() => {
    const g = groupOf(activePage);
    if (g && !open[g]) setOpen((o) => ({ ...o, [g]: true }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePage]);
  const toggle = (id: string) => setOpen((o) => {
    const next = { ...o, [id]: !o[id] };
    try { localStorage.setItem(OPEN_KEY, JSON.stringify(next)); } catch { /* not saved */ }
    return next;
  });

  const leaf = (item: NavLeaf, nested = false, badge?: { n: number; red: boolean }) => {
    const active = isActive(item);
    return (
      <button
        key={`${item.key}-${item.view ?? ''}`}
        onClick={() => onNavigate(item.key, item.view)}
        aria-current={active ? 'page' : undefined}
        className={`group relative flex w-full items-center gap-3 rounded-xl ${nested ? 'py-2 pl-9 pr-3' : 'px-3 py-2.5'} text-sm font-medium transition-all duration-300 ${
          active
            ? 'text-ink-900 dark:text-white'
            : 'text-ink-600 dark:text-white/60 hover:text-ink-900 dark:hover:text-white'
        }`}
      >
        {active && (
          <div className="absolute inset-0 rounded-xl bg-gradient-to-r from-brand-500/15 to-accent-500/10 border border-brand-400/30 animate-fade-in" />
        )}
        {active && (
          <div className="absolute left-0 top-1/2 -translate-y-1/2 h-6 w-1 rounded-r-full bg-gradient-to-b from-brand-400 to-accent-500 animate-fade-in" />
        )}
        <item.icon className={`relative transition-colors ${active ? 'text-brand-500' : ''}`} style={{ width: nested ? 16 : 18, height: nested ? 16 : 18 }} />
        <span className="relative">{item.label}</span>
        {badge && badge.n > 0 && (
          <span className={`relative ml-auto flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[10px] font-bold text-white ${badge.red ? 'bg-rose-500' : 'bg-amber-500'}`}>
            {badge.n > 99 ? '99+' : badge.n}
          </span>
        )}
      </button>
    );
  };

  const group = (g: NavGroup) => {
    const items = g.items.filter(shown);
    if (!items.length) return null;
    const isOpen = !!open[g.id];
    const holdsActive = items.some(isActive);
    return (
      <div key={g.id} className="pt-1">
        <button
          onClick={() => toggle(g.id)}
          aria-expanded={isOpen}
          className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition-colors hover:bg-ink-100/70 dark:hover:bg-white/5 ${
            holdsActive ? 'text-ink-900 dark:text-white' : 'text-ink-700 dark:text-white/75'
          }`}
        >
          <g.icon className={holdsActive ? 'text-brand-500' : ''} style={{ width: 18, height: 18 }} />
          <span className="flex-1 text-left">{g.label}</span>
          <ChevronDown className={`h-4 w-4 text-ink-400 dark:text-white/40 transition-transform duration-300 ${isOpen ? 'rotate-180' : ''}`} />
        </button>
        {isOpen && (
          <div className="relative mt-0.5 space-y-0.5 animate-fade-in">
            <div className="pointer-events-none absolute left-[21px] top-1 bottom-1 w-px bg-ink-200 dark:bg-white/10" />
            {items.map((n) => (n.key === 'black-friday'
              ? <div key="bf" className="pl-6"><BlackFridayLink active={activePage === 'black-friday'} onClick={() => onNavigate('black-friday')} /></div>
              : leaf(n, true)))}
          </div>
        )}
      </div>
    );
  };

  return (
    <aside
      className={`${mobile ? 'flex w-72 max-w-[85vw] h-[100dvh] bg-white dark:bg-slate-950 shadow-2xl' : 'hidden lg:flex w-64 h-screen sticky top-0 glass'} shrink-0 flex-col border-r border-ink-200/50 dark:border-white/10 relative z-10`}
    >
      {/* Logo — public/logo.png; falls back to the Gem + "Ritvaa" wordmark if the image is missing */}
      <div className="flex items-center justify-center px-6 py-5 border-b border-ink-200/50 dark:border-white/10">
        <img
          src={`${import.meta.env.BASE_URL}logo.png`}
          alt="Company logo"
          className="max-h-14 max-w-[180px] object-contain brightness-0 dark:brightness-100"
          onError={(e) => {
            e.currentTarget.style.display = 'none';
            const fallback = e.currentTarget.nextElementSibling as HTMLElement | null;
            if (fallback) fallback.style.display = 'flex';
          }}
        />
        <div className="hidden items-center gap-3" style={{ display: 'none' }}>
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 via-brand-600 to-accent-500 shadow-glow">
            <Gem className="h-5 w-5 text-white" strokeWidth={2.5} />
          </div>
          <div>
            <h1 className="font-display text-lg font-bold gradient-text leading-none">Ritvaa</h1>
            <p className="text-[10px] text-ink-400 dark:text-white/50 mt-0.5 uppercase tracking-widest">Analytics Suite</p>
          </div>
        </div>
      </div>

      {/* Nav: AI Assistant, the two dashboards (dropdowns), Developer */}
      <nav className="flex-1 overflow-y-auto scrollbar-thin px-3 py-4 space-y-1">
        {isSales ? leaf(ONLINE_SALES) : user?.role === 'stock' ? (
          <>
            {leaf(STOCK_SKU_SEARCH)}
            {GROUPS.find((g) => g.id === 'stock')!.items.filter(shown).map((n) => leaf(n))}
            {leaf(GROUPS.find((g) => g.id === 'store')!.items.find((n) => n.key === 'store-stock')!)}
          </>
        ) : user?.role === 'carts' ? (
          <>
            {leaf(ABANDONED)}
            {leaf(ALERTS, false, alertCounts ? { n: alertCounts.red + alertCounts.yellow, red: alertCounts.red > 0 } : undefined)}
          </>
        ) : (
          <>
            {leaf(OVERVIEW)}
            {leaf(SEARCH)}
            {leaf(STOCK_SKU_SEARCH)}
            {pagesOn.has('assistant') && leaf(ASSISTANT)}
            {leaf(MAP)}
            {leaf(TOP_PRODUCTS)}
            {shown(TRENDING) && leaf(TRENDING)}
            {!onlineOnly && leaf(SMART_PRICING)}
            {!onlineOnly && leaf(VENDORS)}
            {leaf(COMPETITOR)}
            {leaf(PRODUCT_STATUS)}
            {leaf(CALENDAR)}
            {GROUPS.filter((g) => !onlineOnly || g.id !== 'store').map(group)}
            {!onlineOnly && <div className="pt-1">{leaf(TEAMS)}</div>}
            {!onlineOnly && group(SALES_GROUP)}
            <div className="pt-1">{leaf(ALERTS, false, alertCounts ? { n: alertCounts.red + alertCounts.yellow, red: alertCounts.red > 0 } : undefined)}</div>
            {/* Reports dropdown (closed until opened) */}
            <div className="pt-1">
              <button onClick={() => toggle('reports')} aria-expanded={!!open.reports}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold text-ink-700 transition-colors hover:bg-ink-100/70 dark:text-white/75 dark:hover:bg-white/5">
                <FileDown style={{ width: 18, height: 18 }} />
                <span className="flex-1 text-left">Reports</span>
                <ChevronDown className={`h-4 w-4 text-ink-400 dark:text-white/40 transition-transform duration-300 ${open.reports ? 'rotate-180' : ''}`} />
              </button>
              {open.reports && (
                <div className="relative mt-0.5 space-y-0.5 pl-4 animate-fade-in">
                  <div className="pointer-events-none absolute left-[21px] top-1 bottom-1 w-px bg-ink-200 dark:bg-white/10" />
                  <TempDownload kind="ZIP" label="All Categories" title="ZIP: a folder for every category, each with 3 PDFs - top 10 consistent, top 5 recommendation (sold + abandoned) and best sellers of the last 60 days" run={downloadCategoryReports} />
                  <TempDownload kind="ZIP" label="Veedika" title="ZIP: Veedika only - top 10 consistent, top 10 recommendation (sold + abandoned) and top 10 best sellers of the last 60 days (online + store), all together and for every category" run={downloadVeedikaReports} />
                  {/* a vendor's list: hidden from "Online only", like the Vendor page */}
                  {!onlineOnly && <TempDownload kind="ZIP" label="Bangles" title="ZIP: bangles sold, vendor wise - one PDF per vendor, one page per design with the sizes sold (online + store)" run={downloadBangleVendors} />}
                  {!onlineOnly && <TempDownload kind="PDF" label="Navrang Kada" title="PDF: all Kada products of Navrang Bangles - photo, name and SKU only" run={downloadNavrangKada} />}
                </div>
              )}
            </div>
            {user?.role === 'developer' && <div className="pt-1">{leaf(DEVELOPER)}</div>}
          </>
        )}
      </nav>

      {/* Theme toggle + log out */}
      <div className="border-t border-ink-200/50 dark:border-white/10 p-3 space-y-1">
        {user && (
          <div className="mb-1 flex items-center gap-2.5 rounded-xl bg-ink-100/60 dark:bg-white/5 px-3 py-2">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-brand-500 to-accent-500 text-xs font-bold uppercase text-white">
              {user.username.slice(0, 1)}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold text-ink-900 dark:text-white" title={user.username}>{user.username}</p>
              <p className="text-[10px] uppercase tracking-wider text-ink-500 dark:text-white/45">{user.role === 'sales' ? 'Online Sales' : user.role === 'carts' ? 'Abandoned Cart & Alerts' : user.role === 'stock' ? 'Stock pages' : user.role === 'online' ? 'Online only' : user.role}</p>
            </div>
          </div>
        )}
        {onChangePassword && (
          <button
            onClick={onChangePassword}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-ink-600 dark:text-white/60 hover:bg-ink-100 dark:hover:bg-white/10 hover:text-ink-900 dark:hover:text-white transition-colors"
          >
            <KeyRound style={{ width: 18, height: 18 }} />
            <span>Change password</span>
          </button>
        )}
        {user && user.role !== 'sales' && user.role !== 'carts' && (
          <button
            onClick={() => setSettingsOpen(true)}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-ink-600 dark:text-white/60 hover:bg-ink-100 dark:hover:bg-white/10 hover:text-ink-900 dark:hover:text-white transition-colors"
          >
            <Settings style={{ width: 18, height: 18 }} />
            <span>Settings</span>
          </button>
        )}
        <button
          onClick={onToggleTheme}
          className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-ink-600 dark:text-white/60 hover:bg-ink-100 dark:hover:bg-white/10 hover:text-ink-900 dark:hover:text-white transition-colors"
        >
          {theme === 'dark' ? <Sun className="h-4.5 w-4.5" style={{ width: 18, height: 18 }} /> : <Moon style={{ width: 18, height: 18 }} />}
          <span>{theme === 'dark' ? 'Light Mode' : 'Dark Mode'}</span>
        </button>
        {onLogout && (
          <button
            onClick={onLogout}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-ink-600 dark:text-white/60 hover:bg-rose-500/10 hover:text-rose-500 dark:hover:text-rose-300 transition-colors"
          >
            <LogOut style={{ width: 18, height: 18 }} />
            <span>Log out</span>
          </button>
        )}
      </div>
      {settingsOpen && createPortal(
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm" onClick={() => setSettingsOpen(false)}>
          <div className="glass-card w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl dark:bg-slate-900" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-base font-bold text-ink-900 dark:text-white"><Settings className="h-5 w-5 text-brand-500" /> Settings · Pages</h2>
              <button onClick={() => setSettingsOpen(false)} className="rounded-lg p-1 text-ink-400 hover:bg-ink-100 hover:text-ink-900 dark:hover:bg-white/10 dark:hover:text-white"><X className="h-4 w-4" /></button>
            </div>
            <p className="mt-1 text-xs text-ink-500 dark:text-white/50">These pages are hidden to keep the menu short. Switch one on to show it in the menu (on this computer).</p>
            <div className="mt-4 space-y-2">
              {OPTIONAL_PAGES.map((p) => {
                const on = pagesOn.has(p.key);
                return (
                  <button key={p.key} onClick={() => setPageOn(p.key, !on)}
                    className="flex w-full items-center gap-3 rounded-xl border border-ink-200/70 px-3 py-2.5 text-left transition-colors hover:bg-ink-50 dark:border-white/10 dark:hover:bg-white/5">
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-ink-900 dark:text-white">{p.label}</span>
                      <span className="block text-[11px] text-ink-500 dark:text-white/45">{p.note}</span>
                    </span>
                    <span className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${on ? 'bg-gradient-to-r from-brand-500 to-accent-500' : 'bg-ink-200 dark:bg-white/15'}`}>
                      <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? 'left-[22px]' : 'left-0.5'}`} />
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>,
        document.body,
      )}
    </aside>
  );
}

/** Temporary: downloads the "Top 20 products" Excel (by sale / abandoned cart / both, category wise). */
function BlackFridayLink({ active, onClick }: { active: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} aria-current={active ? 'page' : undefined}
      className={`relative mt-0.5 flex w-full items-center gap-3 overflow-hidden rounded-xl border px-3 py-2.5 text-sm font-bold transition-all duration-300 ${
        active ? 'border-amber-300/70 bg-black text-amber-300 shadow-[0_0_22px_-6px_rgba(250,204,21,0.7)]' : 'border-amber-400/30 bg-gradient-to-r from-black via-[#140d22] to-[#0b1024] text-amber-200 hover:border-amber-300/60'
      }`}>
      <span className="pointer-events-none absolute -right-6 -top-6 h-16 w-16 rounded-full bg-purple-600/30 blur-2xl" />
      <Sparkles className="relative h-[18px] w-[18px] text-amber-300" />
      <span className="relative bg-gradient-to-r from-amber-200 via-amber-400 to-purple-300 bg-clip-text text-transparent">Black Friday Sale</span>
      <span className="relative ml-auto rounded-full bg-amber-400 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wide text-black">Sale</span>
    </button>
  );
}

/** Temporary report download (sidebar). */
function TempDownload({ kind, label, title, run }: { kind: 'Excel' | 'PDF' | 'ZIP'; label: string; title: string; run: (onStep?: (s: string) => void) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState('');
  const [err, setErr] = useState('');
  const go = () => {
    if (busy) return;
    setBusy(true); setErr(''); setStep('');
    run(setStep).catch((e) => setErr(e instanceof Error ? e.message : String(e))).finally(() => setBusy(false));
  };
  return (
    <>
      <button onClick={go} disabled={busy} title={title}
        className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-ink-600 transition-all duration-300 hover:bg-ink-100 hover:text-ink-900 disabled:opacity-70 dark:text-white/60 dark:hover:bg-white/10 dark:hover:text-white">
        {busy ? <Loader2 className="animate-spin text-brand-500" style={{ width: 18, height: 18 }} /> : <FileDown style={{ width: 18, height: 18 }} />}
        <span className="min-w-0 flex-1 truncate text-left">{busy ? step || `Making ${kind}…` : label}</span>
        <span className="shrink-0 rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-amber-700 dark:text-amber-300">{kind}</span>
      </button>
      {err && <p className="px-3 pb-1 text-[11px] text-rose-600 dark:text-rose-300">{err}</p>}
    </>
  );
}
