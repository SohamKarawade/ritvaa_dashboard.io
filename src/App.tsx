import { useState, useEffect, useRef, lazy, Suspense } from 'react';
import { pageAllowed, usePagesOn } from '@/lib/pageSettings';
import { OverviewSwitch } from '@/components/OverviewSwitch';
import { Menu, X, Loader2, AlertCircle } from 'lucide-react';

import { Sidebar, type StoreView } from '@/components/Sidebar';
import { FilterBar } from '@/components/FilterBar';
import { ComingSoon } from '@/components/ComingSoon';
import { GradientBackground } from '@/components/GradientBackground';
import { Overview } from '@/pages/Overview';
import { CrossFilterReset } from '@/components/CrossFilterReset';
import { OrderDrawer } from '@/components/OrderDrawer';
import { StoreDashboard } from '@/pages/StoreDashboard';
import { DeliveryPartners } from '@/pages/DeliveryPartners';
import { Delivery } from '@/pages/Delivery';
import { Calendar } from '@/pages/Calendar';
import { SearchPage } from '@/pages/Search';
import { onlineHidden, setAccessRole } from '@/lib/access';
import type { RecordRef } from '@/components/RecordPage';
import { EcommerceTeam } from '@/pages/teams/EcommerceTeam';
import { OnlineSales } from '@/pages/OnlineSales';
import { Products } from '@/pages/Products';
import { StoreOverview } from '@/pages/StoreOverview';
import { StoreProducts } from '@/pages/StoreProducts';
import { StoreBillSearch } from '@/components/StoreBillSearch';
import { useCrossFilters } from '@/lib/useCrossFilters';
import { defaultStoreFilters, loadStoreData, storeFilterOptions, STORE_FILTER_FIELDS, type StoreFilters } from '@/lib/storeData';
import { StockSearch } from '@/pages/stock/StockSearch';
import { StockAnalysis } from '@/pages/stock/StockAnalysis';
import { StockHealth } from '@/pages/stock/StockHealth';
import { StockIntelligence } from '@/pages/stock/StockIntelligence';
import { DeadStock } from '@/pages/stock/DeadStock';
import { SkuDetailHost } from '@/components/StockDetail';
import { CrmTeam } from '@/pages/teams/CrmTeam';
import { InventoryTeam } from '@/pages/teams/InventoryTeam';
import { MarketplaceTeam } from '@/pages/teams/MarketplaceTeam';
import { Teams } from '@/pages/Teams';
import { Assistant } from '@/assistant/Assistant';
import { AssistantPage } from '@/assistant/AssistantPage';
import { useTheme } from '@/lib/hooks';
import type { Filters, PageKey } from '@/lib/types';
import { Truck, Users, UserCircle, Package } from 'lucide-react';
import { fetchOrders, fetchProductLines, fetchSkuImages, fetchStoreBills } from '@/lib/api';
import { setOrders, setProductLines, setSkuImages, setStoreBills } from '@/lib/analytics';
import { buildFilterOptions, setFilterOptions, filterOptions } from '@/lib/filterOptions';
import {
  readShared, writeShared, onSharedChange, resolvePreset, pickKnown,
  type SharedFilters, type SharedPreset,
} from '@/lib/sharedFilters';
import { Login } from '@/components/Login';
import { currentUser, logout, logActivity, watchForLogout, type SessionUser } from '@/lib/auth';
import { Developer } from '@/pages/Developer';
import { ChangePassword } from '@/components/ChangePassword';
import { AbandonedCart } from '@/pages/AbandonedCart';
import { SmartPricing } from '@/pages/SmartPricing';
import { Trending } from '@/pages/Trending';
import { Vendors } from '@/pages/Vendors';
import { Competitor } from '@/pages/Competitor';
import { ProductStatus } from '@/pages/ProductStatus';
import { StoreFeedback } from '@/pages/StoreFeedback';
import { StoreEod } from '@/pages/StoreEod';
import { StoreStock } from '@/pages/StoreStock';
import { BlackFriday } from '@/pages/BlackFriday';
import { TopProducts } from '@/pages/TopProducts';
import { Alerts } from '@/pages/Alerts';
import { AlertBell } from '@/components/AlertBell';
import { loadReviews, useAlerts } from '@/lib/alerts';
// Map page (MapLibre + India PIN data) is only downloaded when opened
const MapPage = lazy(() => import('@/pages/MapPage'));

const defaultFilters: Filters = {
  dateRange: 'full',
  channel: 'All',
  category: 'All',
  collection: 'All',
  brand: 'All',
  paymentMode: 'All',
  deliveryPartner: 'All',
  status: 'All',
  gender: 'All',
  vendor: 'All',
};

// Stock pages pick their own filters (no dates), so the top filter bar is hidden there.
const STOCK_PAGES: PageKey[] = ['stock-search', 'stock-analysis', 'stock-health', 'stock-intel', 'stock-dead'];
const TEAM_PAGES: PageKey[] = ['team-ecommerce', 'team-crm', 'team-inventory', 'team-marketplace', 'teams'];
const TEAM_PAGE_NAMES: Record<string, string> = { teams: 'Teams', 'team-ecommerce': 'Ecommerce Team', 'team-crm': 'CRM Team', 'team-inventory': 'Inventory Team', 'team-marketplace': 'Marketplace Team' };

// Store Dashboard pages built from the store (Odoo) data, with their own filters.
const STORE_PAGES: PageKey[] = ['store-overview', 'store-products', 'store-feedback', 'store-eod', 'store-stock'];
// Store pages that wait for the Odoo store data (Customer Feedback / EOD Reports read StoreDesk and show at once)
const STORE_DATA_PAGES: PageKey[] = ['store-overview', 'store-products'];
// The "Abandoned Cart & Alerts" login (role "carts") can only open these
const CARTS_PAGES: PageKey[] = ['abandoned', 'alerts'];
// The "Stock" login (role "stock") can only open the stock pages + Store Stock Changes
const STOCK_LOGIN_PAGES: PageKey[] = ['stock-analysis', 'stock-search', 'stock-health', 'stock-intel', 'stock-dead', 'store-stock'];
const STORE_CHIP_NAMES: Record<string, string> = {
  store: 'Store', category: 'Category', collection: 'Collection', brand: 'Brand', gender: 'Gender', vendor: 'Vendor',
  billType: 'Bill type', salesperson: 'Salesperson', customerType: 'Customer', state: 'State', city: 'City', price: 'Price',
  weekday: 'Day', hour: 'Hour',
};

const comingSoonPages: Record<Exclude<PageKey, 'search' | 'overview' | 'abandoned' | 'smart-pricing' | 'trending' | 'vendors' | 'competitor' | 'product-status' | 'alerts' | 'store' | 'store-overview' | 'store-products' | 'store-feedback' | 'store-eod' | 'store-stock' | 'black-friday' | 'top-products' | 'map' | 'developer' | 'calendar' | 'online-sales' | 'stock-search' | 'stock-analysis' | 'stock-health' | 'stock-intel' | 'stock-dead' | 'team-ecommerce' | 'team-crm' | 'team-inventory' | 'team-marketplace' | 'teams' | 'assistant'>, { title: string; icon: typeof Truck; description: string }> = {
  delivery: {
    title: 'Delivery',
    icon: Truck,
    description: 'Track every shipment in real time — from dispatch to doorstep. Live courier tracking, delivery SLAs, and exception management will live here.',
  },
  'delivery-partners': {
    title: 'Delivery Partners',
    icon: Users,
    description: 'Compare courier performance side by side — delivery rates, average transit times, RTO rates, and cost analysis across all your logistics partners.',
  },
  crm: {
    title: 'CRM',
    icon: UserCircle,
    description: 'Manage customer relationships with a full 360-degree view — purchase history, communication logs, loyalty tiers, and repeat purchase insights.',
  },
  products: {
    title: 'Products',
    icon: Package,
    description: 'Catalog management with deep product analytics — best sellers, slow movers, margin analysis, inventory health, and collection performance.',
  },
  customers: {
    title: 'Customers',
    icon: Users,
    description: 'Segment and understand your buyers — demographics, purchase patterns, lifetime value, churn risk, and repeat purchase behaviour.',
  },
};

type LoadState = 'loading' | 'ready' | 'error';

// ---- Filters shared with the Store Dashboard (date, category, collection, brand) ----
const ONLINE_PRESETS: SharedPreset[] = ['today', 'yesterday', 'this_month', 'last_month', 'custom', 'full'];
const known = (list: string[]) => list.filter((v) => v !== 'All');

/** Online filters -> shared format. */
function toShared(f: Filters): SharedFilters {
  const preset = f.dateRange as SharedPreset;
  const { start, end } = resolvePreset(preset, f.customStart, f.customEnd);
  return {
    date: { preset, start, end },
    category: f.category,
    collection: f.collection,
    brand: f.brand,
    source: 'online',
  };
}

/** Shared format -> online filters (other online-only filters are kept). */
function fromShared(s: SharedFilters, current: Filters): Filters {
  const next: Filters = {
    ...current,
    category: pickKnown(s.category, known(filterOptions.categories)),
    collection: pickKnown(s.collection, known(filterOptions.collections)),
    brand: pickKnown(s.brand, known(filterOptions.brands)),
  };
  if (ONLINE_PRESETS.includes(s.date.preset) && s.date.preset !== 'custom') {
    next.dateRange = s.date.preset as Filters['dateRange'];
  } else {
    // A range the online dashboard has no button for (e.g. 7 / 30 / 90 days) -> same dates as Custom
    next.dateRange = 'custom';
    next.customStart = s.date.start;
    next.customEnd = s.date.end;
  }
  return next;
}

function App() {
  const { theme, setTheme } = useTheme();
  // Logged-in user, checked with the server (undefined = still checking).
  const [user, setUser] = useState<SessionUser | null | undefined>(undefined);
  const authed = !!user;
  const [changingPassword, setChangingPassword] = useState(false);
  const [activePage, setActivePage] = useState<PageKey>('overview');
  const [pagesOn] = usePagesOn();   // Settings → Pages (hidden pages switched on)
  // Customer or Product Analysis inside the Store Dashboard (sidebar dropdown).
  const [storeView, setStoreView] = useState<StoreView>('customer');
  const [calSide, setCalSide] = useState<'ho' | 'store'>('ho');
  const [searchTarget, setSearchTarget] = useState<RecordRef | null>(null);
  // SKU open on the Stock · SKU Search page (other stock pages open it there).
  const [stockSku, setStockSku] = useState<string | null>(null);
  // ---- Store Dashboard (Overview / Products): own filters and data ----
  const store = useCrossFilters<StoreFilters>(defaultStoreFilters);
  const [storeLoad, setStoreLoad] = useState<LoadState | 'idle'>('idle');
  const [storeError, setStoreError] = useState('');
  const [storeTick, setStoreTick] = useState(0);
  const [storeOpenBill, setStoreOpenBill] = useState<string | null>(null);
  const loadStore = async () => {
    setStoreLoad('loading');
    try {
      await loadStoreData();
      setStoreLoad('ready');
      setStoreTick((t) => t + 1);
    } catch (err) {
      setStoreError(err instanceof Error ? err.message : 'Could not load the store data');
      setStoreLoad('error');
    }
  };
  const [filters, setFilters] = useState<Filters>(() => {
    const shared = readShared();
    return shared ? fromShared(shared, defaultFilters) : defaultFilters;
  });

  // Today / Yesterday / This Month / Last Month / Custom: one date for Ritvaa HO and Store.
  // Whichever side changed its dates last is copied to the other.
  const dateKey = (f: { dateRange: string; customStart?: string; customEnd?: string }) => `${f.dateRange}|${f.customStart ?? ''}|${f.customEnd ?? ''}`;
  const lastDates = useRef<{ o: string | null; s: string | null }>({ o: null, s: null });
  const onlineDates = dateKey(filters), storeDates = dateKey(store.filters);
  useEffect(() => {
    const changedOnline = onlineDates !== lastDates.current.o, changedStore = storeDates !== lastDates.current.s;
    lastDates.current = { o: onlineDates, s: storeDates };
    if (onlineDates === storeDates) return;
    const pick = <T extends { dateRange: Filters['dateRange']; customStart?: string; customEnd?: string }>(f: T) => ({ dateRange: f.dateRange, customStart: f.customStart, customEnd: f.customEnd });
    if (changedOnline) store.setFilters((f) => ({ ...f, ...pick(filters) }));
    else if (changedStore) setFilters((f) => ({ ...f, ...pick(store.filters) }));
  }, [onlineDates, storeDates]); // eslint-disable-line react-hooks/exhaustive-deps
  // True while applying a change that came from the Store Dashboard, so it isn't echoed back.
  const applyingShared = useRef(false);

  // ---- Click-to-filter on charts ----
  // Values the filters had before a chart click changed them, so Reset can put
  // exactly those back (and clicking the same thing again undoes it).
  const [clickPrev, setClickPrev] = useState<Partial<Filters>>({});
  // Order picked in the top-bar search box (shows the order panel).
  const [openOrderId, setOpenOrderId] = useState<string | null>(null);
  const sameValue = (a: unknown, b: unknown) => (a ?? '') === (b ?? '');

  const applyCrossFilter = (patch: Partial<Filters>) => {
    const keys = Object.keys(patch) as (keyof Filters)[];
    const already = keys.every((k) => sameValue(filters[k], patch[k]));
    if (already) {
      // Second click on the same item: undo just that.
      const undo = new Set<keyof Filters>(keys);
      if (undo.has('dateRange')) {
        undo.add('customStart');
        undo.add('customEnd');
      }
      const restore: Record<string, unknown> = {};
      const nextPrev: Record<string, unknown> = { ...clickPrev };
      for (const k of undo) {
        if (k in clickPrev) {
          restore[k] = clickPrev[k];
          delete nextPrev[k];
        }
      }
      setFilters((f) => ({ ...f, ...(restore as Partial<Filters>) }));
      setClickPrev(nextPrev as Partial<Filters>);
      return;
    }
    const nextPrev: Record<string, unknown> = { ...clickPrev };
    for (const k of keys) {
      if (!(k in nextPrev)) nextPrev[k] = filters[k];
    }
    setClickPrev(nextPrev as Partial<Filters>);
    setFilters((f) => ({ ...f, ...patch }));
  };

  // Click filters still in effect (one changed by hand in the panel is no longer "clicked").
  const clickedKeys = (Object.keys(clickPrev) as (keyof Filters)[]).filter(
    (k) => !sameValue(filters[k], clickPrev[k])
  );
  const resetCrossFilters = () => {
    setFilters((f) => ({ ...f, ...clickPrev }));
    setClickPrev({});
  };
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [errorMsg, setErrorMsg] = useState('');
  // Bumped after data loads to force the Overview (and its animations) to
  // recompute against the freshly populated store.
  const [dataVersion, setDataVersion] = useState(0);

  const loadData = async () => {
    setLoadState('loading');
    try {
      // Product lines + images power the Units Sold chart and product gallery.
      // If either fails, the rest of the dashboard still loads.
      // The Online Sales login only gets orders, product lines and images.
      const salesOnly = user?.role === 'sales' || user?.role === 'carts';
      const [orders, lines, images, storeBills] = await Promise.all([
        fetchOrders(),
        fetchProductLines().catch(() => []),
        fetchSkuImages().catch(() => ({})),
        salesOnly || user?.role === 'online' ? Promise.resolve([]) : fetchStoreBills().catch(() => []),
      ]);
      setStoreBills(storeBills);
      setOrders(orders);
      setProductLines(lines);
      setSkuImages(images);
      setFilterOptions(buildFilterOptions(orders, lines.map((l) => l.brand)));
      setDataVersion((v) => v + 1);
      setLoadState('ready');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to reach the API');
      setLoadState('error');
    }
  };

  // Order alerts (bell, sidebar badge, Alerts page) — worked out from the loaded orders
  const alertState = useAlerts(dataVersion);
  useEffect(() => { if (user && user.role !== 'sales' && user.role !== 'stock') loadReviews(); }, [user?.username]); // eslint-disable-line react-hooks/exhaustive-deps

  // Is someone already logged in (session cookie)? Then load the data.
  useEffect(() => {
    currentUser().then((u) => setUser(u));
  }, []);
  useEffect(() => {
    if (user) loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.username]);
  // Session ended on the server (12 h idle, password reset, account disabled) -> back to login.
  useEffect(() => watchForLogout(() => setUser(null)), []);

  // ---- Activity log: pages opened, orders opened, filters used ----
  const PAGE_NAMES: Record<PageKey, string> = {
    search: 'Search', overview: 'Overview', abandoned: 'Abandoned Cart', 'smart-pricing': 'Smart Pricing', trending: 'Trending', vendors: 'Vendor', competitor: 'Competitor', 'product-status': 'Product Status', alerts: 'Alerts', map: 'Map', 'store-overview': 'Store · Overview', 'store-products': 'Store · Products', 'store-feedback': 'Store · Customer Feedback', 'store-eod': 'Store · EOD Reports', 'store-stock': 'Store · Stock Changes', 'black-friday': 'Black Friday Sale', 'top-products': 'Products (online + store)', 'online-sales': 'Online Sales', 'stock-search': 'SKU Search', 'stock-analysis': 'Stock Analysis', 'stock-health': 'Restock Status', 'stock-intel': 'Stock Intelligence', 'stock-dead': 'Slow & Dead Stock', store: 'Store Dashboard', calendar: 'Calendar', 'team-ecommerce': 'Ecommerce Team', 'team-crm': 'CRM Team', 'team-inventory': 'Inventory Team', 'team-marketplace': 'Marketplace Team', teams: 'Teams', assistant: 'AI Assistant', delivery: 'Delivery', 'delivery-partners': 'Delivery Partners',
    crm: 'CRM', products: 'Products', customers: 'Customers', developer: 'Developer',
  };
  useEffect(() => {
    if (user) logActivity('page_view', user.role === 'sales' ? 'Online Sales'
      : activePage === 'store' ? `Store Dashboard · ${storeView === 'calendar' ? 'Calendar' : storeView === 'product' ? 'Product Analysis' : 'Customer Analysis'}` : PAGE_NAMES[activePage]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePage, storeView, user?.username]);
  useEffect(() => {
    if (user && openOrderId) logActivity('open_order', `Order ${openOrderId}`);
  }, [openOrderId, user]);
  // Only log real changes (not the starting filters after login).
  const loggedFilters = useRef<string | null>(null);
  useEffect(() => { loggedFilters.current = null; }, [user?.username]);
  useEffect(() => {
    if (!user) return;
    const key = JSON.stringify(filters);
    if (loggedFilters.current === null) { loggedFilters.current = key; return; }
    if (loggedFilters.current === key) return;
    const t = setTimeout(() => {
      loggedFilters.current = key;
      const parts: string[] = [];
      if (filters.dateRange !== 'full') {
        parts.push(filters.dateRange === 'custom' ? `Dates ${filters.customStart ?? '…'} to ${filters.customEnd ?? '…'}` : `Dates ${filters.dateRange.replace('_', ' ')}`);
      }
      for (const [k, v] of Object.entries(filters)) {
        if (['dateRange', 'customStart', 'customEnd'].includes(k) || v === undefined || v === '' || v === 'All') continue;
        parts.push(`${k}: ${v}`);
      }
      logActivity('filters', `${PAGE_NAMES[activePage]} · ${parts.length ? parts.join(', ') : 'all filters cleared'}`);
    }, 2500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters]);

  // Send date / category / collection / brand to the Store Dashboard.
  useEffect(() => {
    if (applyingShared.current) {
      applyingShared.current = false;
      return;
    }
    writeShared(toShared(filters));
  }, [filters]);

  // Receive them from the Store Dashboard.
  useEffect(
    () =>
      onSharedChange((shared) => {
        if (shared.source !== 'store') return;
        setFilters((current) => {
          const next = fromShared(shared, current);
          if (JSON.stringify(next) === JSON.stringify(current)) return current;
          applyingShared.current = true;
          return next;
        });
      }),
    []
  );

  // Once the real dropdown values are loaded, drop any shared value this data doesn't have.
  useEffect(() => {
    if (loadState !== 'ready') return;
    setFilters((f) => ({
      ...f,
      category: pickKnown(f.category, known(filterOptions.categories)),
      collection: pickKnown(f.collection, known(filterOptions.collections)),
      brand: pickKnown(f.brand, known(filterOptions.brands)),
    }));
  }, [loadState]);

  // Store data: loaded the first time a Store page is opened.
  useEffect(() => {
    if (user && user.role !== 'stock' && user.role !== 'online' && (STORE_PAGES.includes(activePage) || activePage === 'overview' || activePage === 'calendar' || activePage === 'search' || activePage === 'map' || activePage === 'smart-pricing' || activePage === 'trending' || activePage === 'vendors' || activePage === 'top-products') && storeLoad === 'idle') loadStore();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePage, user?.username]);

  // "online" login: no base price, store side, Vendor or Teams (lib/access.ts)
  setAccessRole(user?.role);
  const onlineLogin = user?.role === 'online';

  // Hidden pages can't stay open (Settings → Pages, lib/pageSettings.ts)
  useEffect(() => {
    if (!pageAllowed(activePage, pagesOn) || onlineHidden(activePage)) setActivePage('overview');
  }, [activePage, pagesOn, user?.role]);
  useEffect(() => { if (onlineLogin && calSide !== 'ho') setCalSide('ho'); }, [onlineLogin, calSide]);

  // Abandoned Cart & Alerts login: only those two pages
  useEffect(() => {
    if (user?.role === 'carts' && !CARTS_PAGES.includes(activePage)) setActivePage('abandoned');
    if (user?.role === 'stock' && !STOCK_LOGIN_PAGES.includes(activePage)) setActivePage('stock-analysis');
  }, [user?.role, activePage]);

  const toggleTheme = () => setTheme(theme === 'dark' ? 'light' : 'dark');

  const handleNavigate = (page: PageKey, view?: StoreView) => {
    if (user?.role === 'carts' && !CARTS_PAGES.includes(page)) return;
    if (user?.role === 'stock' && !STOCK_LOGIN_PAGES.includes(page)) return;
    if (!pageAllowed(page, pagesOn)) return;      // hidden (Settings → Pages)
    if (onlineHidden(page)) { if (page === 'store-overview' || page === 'store') setActivePage('overview'); return; }
    // one Products page now (online + store, Top sellers / Top consistent)
    if (page === 'products' || page === 'store-products') page = 'top-products';
    // Delivery and SKU Search are now inside the one Search page; one Calendar for both sides
    if (page === 'delivery') page = 'search';
    if (page === 'store' || page === 'calendar') { page = 'calendar'; view = undefined; }
    if (page === 'search') setSearchTarget(null);
    if (page === 'team-ecommerce' || page === 'team-crm' || page === 'team-inventory' || page === 'team-marketplace') page = 'overview';
    setActivePage(page);
    if (view) setStoreView(view);
    setMobileNavOpen(false);
  };

  const handleLogout = async () => {
    await logout();
    setUser(null);
    setActivePage('overview');
    setLoadState('loading');
  };

  if (user === undefined) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950">
        <Loader2 className="h-8 w-8 animate-spin text-brand-500" />
      </div>
    );
  }
  if (!authed) {
    return <Login onSuccess={(u) => setUser(u)} />;
  }

  // Online Sales login: only that page — no other pages, filter bar, store
  // dashboard or assistant (the server also refuses their data).
  if (user.role === 'sales') {
    const nav = (mobile: boolean) => (
      <Sidebar
        activePage="online-sales"
        onNavigate={() => setMobileNavOpen(false)}
        theme={theme}
        onToggleTheme={toggleTheme}
        onLogout={handleLogout}
        user={user}
        onChangePassword={() => { setChangingPassword(true); setMobileNavOpen(false); }}
        mobile={mobile}
      />
    );
    return (
      <div className="flex min-h-screen relative" style={{ background: 'transparent' }}>
        <GradientBackground theme={theme} />
        {nav(false)}
        {mobileNavOpen && (
          <div className="lg:hidden fixed inset-0 z-50 flex">
            <div className="absolute inset-0 bg-black/50 backdrop-blur-sm animate-fade-in" onClick={() => setMobileNavOpen(false)} />
            <div className="relative animate-slide-in-left">{nav(true)}</div>
            <button className="absolute top-4 right-4 text-white" onClick={() => setMobileNavOpen(false)} aria-label="Close menu">
              <X className="h-6 w-6" />
            </button>
          </div>
        )}
        <div className="flex-1 min-w-0 flex flex-col relative z-10">
          <div className="lg:hidden flex items-center justify-between glass border-b border-white/10 px-4 py-3">
            <button onClick={() => setMobileNavOpen(true)} aria-label="Open menu">
              <Menu className="h-6 w-6 text-ink-800 dark:text-white" />
            </button>
            <span className="font-display text-lg font-bold gradient-text">Ritvaa</span>
            <div className="w-6" />
          </div>
          <main className="flex-1 overflow-y-auto scrollbar-thin">
            {loadState === 'loading' && (
              <div className="flex flex-col items-center justify-center h-full gap-4 text-center px-6">
                <Loader2 className="h-10 w-10 text-brand-500 animate-spin" />
                <p className="text-ink-600 dark:text-white/70">Loading online sales…</p>
              </div>
            )}
            {loadState === 'error' && (
              <div className="flex flex-col items-center justify-center h-full gap-4 text-center px-6">
                <AlertCircle className="h-10 w-10 text-rose-500" />
                <p className="text-ink-900 dark:text-white font-semibold">Couldn't load the sales data</p>
                <p className="text-ink-500 dark:text-white/60 text-sm max-w-md">{errorMsg}</p>
                <button onClick={loadData} className="mt-2 px-4 py-2 rounded-lg bg-brand-500/20 text-brand-600 dark:text-brand-200 hover:bg-brand-500/30 transition-colors text-sm font-medium">Retry</button>
              </div>
            )}
            {loadState === 'ready' && <OnlineSales key={dataVersion} />}
          </main>
          {changingPassword && <ChangePassword onClose={() => setChangingPassword(false)} />}
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen relative" style={{ background: 'transparent' }}>
      <GradientBackground theme={theme} />
      {/* Desktop Sidebar */}
      <Sidebar
        activePage={activePage}
        storeView={storeView}
        onNavigate={handleNavigate}
        theme={theme}
        onToggleTheme={toggleTheme}
        onLogout={handleLogout}
        user={user}
        onChangePassword={() => setChangingPassword(true)}
        alertCounts={loadState === 'ready' ? { red: alertState.red, yellow: alertState.yellow } : undefined}
      />

      {/* Mobile nav overlay */}
      {mobileNavOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm animate-fade-in" onClick={() => setMobileNavOpen(false)} />
          <div className="relative animate-slide-in-left">
            <Sidebar
              activePage={activePage}
              storeView={storeView}
              onNavigate={handleNavigate}
              theme={theme}
              onToggleTheme={toggleTheme}
              onLogout={handleLogout}
              user={user}
              onChangePassword={() => { setChangingPassword(true); setMobileNavOpen(false); }}
              mobile
              alertCounts={loadState === 'ready' ? { red: alertState.red, yellow: alertState.yellow } : undefined}
            />
          </div>
          <button
            className="absolute top-4 right-4 text-white"
            onClick={() => setMobileNavOpen(false)}
          >
            <X className="h-6 w-6" />
          </button>
        </div>
      )}

      {/* Main content */}
      <div className="flex-1 min-w-0 flex flex-col relative z-10">
        {/* Mobile header */}
        <div className="lg:hidden flex items-center justify-between glass border-b border-white/10 px-4 py-3">
          <button onClick={() => setMobileNavOpen(true)}>
            <Menu className="h-6 w-6 text-ink-800 dark:text-white" />
          </button>
          <span className="font-display text-lg font-bold gradient-text">Ritvaa</span>
          {loadState === 'ready' && user.role !== 'stock' ? <AlertBell compact red={alertState.red} yellow={alertState.yellow} onOpen={() => handleNavigate('alerts')} /> : <div className="w-6" />}
        </div>

        {/* Store Overview / Products: the same top bar with the store's filters */}
        {STORE_PAGES.includes(activePage) && (
          <FilterBar<StoreFilters>
            key={`store-bar-${storeTick}`}
            filters={store.filters}
            onChange={store.setFilters}
            pageName={activePage === 'store-overview' ? 'Store - Overview' : activePage === 'store-feedback' ? 'Store - Customer Feedback' : activePage === 'store-eod' ? 'Store - EOD Reports' : activePage === 'store-stock' ? 'Store - Stock Changes' : 'Store - Products'}
            fields={STORE_FILTER_FIELDS.map((f) => ({ key: f.key, label: f.label, options: storeFilterOptions()[f.key] ?? ['All'] }))}
            search={storeLoad === 'ready' ? <StoreBillSearch onOpen={(id) => { setStoreOpenBill(id); setActivePage('store-overview'); }} /> : null}
            onReset={() => store.resetAll(defaultStoreFilters)}
            bell={loadState === 'ready' && user.role !== 'stock' ? <AlertBell red={alertState.red} yellow={alertState.yellow} onOpen={() => handleNavigate('alerts')} /> : null}
          />
        )}

        {/* Calendar, Store side: the store's filters (no search, no Visitors) */}
        {activePage === 'calendar' && calSide === 'store' && (
          <FilterBar<StoreFilters>
            key={`store-cal-bar-${storeTick}`}
            filters={store.filters}
            onChange={store.setFilters}
            pageName="Calendar"
            hideDates
            fields={STORE_FILTER_FIELDS.map((f) => ({ key: f.key, label: f.label, options: storeFilterOptions()[f.key] ?? ['All'] }))}
            search={<></>}
            onReset={() => store.resetAll(defaultStoreFilters)}
            bell={loadState === 'ready' && user.role !== 'stock' ? <AlertBell red={alertState.red} yellow={alertState.yellow} onOpen={() => handleNavigate('alerts')} /> : null}
          />
        )}

        {/* Filter bar — not shown on the store page, which has its own filters */}
        {activePage !== 'competitor' && activePage !== 'product-status' && activePage !== 'store' && activePage !== 'search' && !(activePage === 'calendar' && calSide === 'store') && !STORE_PAGES.includes(activePage) && activePage !== 'developer' && activePage !== 'assistant' && activePage !== 'black-friday' && (activePage !== 'alerts' || user.role === 'carts') && !STOCK_PAGES.includes(activePage) && (
          <FilterBar
            searchOnly={activePage === 'alerts'}
            filters={filters}
            onChange={setFilters}
            bell={loadState === 'ready' ? <AlertBell red={alertState.red} yellow={alertState.yellow} onOpen={() => handleNavigate('alerts')} /> : null}
            pageName={activePage === 'overview' ? 'Overview' : activePage === 'alerts' ? 'Alerts' : activePage === 'abandoned' ? 'Abandoned Cart' : activePage === 'smart-pricing' ? 'Smart Pricing' : activePage === 'trending' ? 'Trending' : activePage === 'vendors' ? 'Vendor' : activePage === 'products' ? 'Products' : activePage === 'top-products' ? 'Products - Online + Store' : activePage === 'map' ? 'Map' : activePage === 'calendar' ? 'Calendar' : TEAM_PAGES.includes(activePage) ? TEAM_PAGE_NAMES[activePage] : comingSoonPages[activePage as keyof typeof comingSoonPages].title}
            hideDates={activePage === 'calendar'}
            search={activePage === 'calendar' ? <></> : undefined}
            onOpenOrder={loadState === 'ready' && activePage !== 'calendar' ? setOpenOrderId : undefined}
          />
        )}

        {/* Page content */}
        <main className="flex-1 overflow-y-auto scrollbar-thin">
          {/* One Overview: slider between Ritvaa HO (online) and Store */}
          {(activePage === 'overview' || activePage === 'store-overview') && (
            !onlineLogin && <OverviewSwitch side={activePage === 'store-overview' ? 'store' : 'ho'} onChange={(s) => handleNavigate(s === 'store' ? 'store-overview' : 'overview')} />
          )}
          {/* One Calendar: the same slider */}
          {activePage === 'calendar' && !onlineLogin && <OverviewSwitch side={calSide} onChange={setCalSide} label="Calendar" />}
          {/* The assistant's latest answer, on top of whichever page is open */}
          {/* Store page doesn't use the online order API, so it shows straight away */}
          {activePage === 'store' && <StoreDashboard theme={theme} view={storeView} onViewChange={setStoreView} />}

          {STORE_DATA_PAGES.includes(activePage) && storeLoad !== 'ready' && storeLoad !== 'error' && (
            <div className="flex flex-col items-center justify-center h-full gap-4 text-center px-6">
              <Loader2 className="h-10 w-10 text-brand-500 animate-spin" />
              <p className="text-ink-600 dark:text-white/70">Loading the store data…</p>
            </div>
          )}
          {STORE_DATA_PAGES.includes(activePage) && storeLoad === 'error' && (
            <div className="flex flex-col items-center justify-center h-full gap-4 text-center px-6">
              <AlertCircle className="h-10 w-10 text-rose-500" />
              <p className="text-ink-900 dark:text-white font-semibold">Couldn't load the store data</p>
              <p className="text-ink-500 dark:text-white/60 text-sm max-w-md">{storeError}</p>
              <button onClick={loadStore} className="mt-2 px-4 py-2 rounded-lg bg-brand-500/20 text-brand-600 dark:text-brand-200 hover:bg-brand-500/30 transition-colors text-sm font-medium">Retry</button>
            </div>
          )}
          {storeLoad === 'ready' && activePage === 'store-overview' && (
            <StoreOverview key={storeTick} filters={store.filters} onCrossFilter={store.apply}
              openBillId={storeOpenBill} onBillShown={() => setStoreOpenBill(null)} />
          )}
          {storeLoad === 'ready' && activePage === 'store-products' && (
            <StoreProducts key={storeTick} filters={store.filters} onFiltersChange={store.setFilters} />
          )}
          {activePage === 'store-feedback' && <StoreFeedback filters={store.filters} />}
          {activePage === 'store-eod' && <StoreEod filters={store.filters} storeReady={storeLoad === 'ready'} />}
          {activePage === 'store-stock' && <StoreStock filters={store.filters} />}
          {storeLoad === 'ready' && STORE_DATA_PAGES.includes(activePage) && (
            <CrossFilterReset<StoreFilters> filters={store.filters} keys={store.clickedKeys} onReset={store.reset} names={STORE_CHIP_NAMES} />
          )}

          {activePage !== 'store' && !STORE_PAGES.includes(activePage) && activePage !== 'developer' && loadState === 'loading' && (
            <div className="flex flex-col items-center justify-center h-full gap-4 text-center px-6">
              <Loader2 className="h-10 w-10 text-brand-500 animate-spin" />
              <p className="text-ink-600 dark:text-white/70">Loading your order data…</p>
            </div>
          )}

          {activePage !== 'store' && !STORE_PAGES.includes(activePage) && activePage !== 'developer' && loadState === 'error' && (
            <div className="flex flex-col items-center justify-center h-full gap-4 text-center px-6">
              <AlertCircle className="h-10 w-10 text-rose-500" />
              <div>
                <p className="text-white font-semibold mb-1">Couldn't reach the dashboard API</p>
                <p className="text-white/60 text-sm max-w-md">{errorMsg}</p>
                <p className="text-white/40 text-xs mt-3 max-w-md">
                  Make sure the backend is running on port 8080 (run_dashboard.bat) and the watcher has loaded a sheet.
                </p>
              </div>
              <button
                onClick={loadData}
                className="mt-2 px-4 py-2 rounded-lg bg-brand-500/20 text-brand-200 hover:bg-brand-500/30 transition-colors text-sm font-medium"
              >
                Retry
              </button>
            </div>
          )}

          {loadState === 'ready' && activePage === 'overview' && (
            <>
              <Overview key={dataVersion} filters={filters} onCrossFilter={applyCrossFilter} />
            </>
          )}
          {loadState === 'ready' && activePage === 'delivery-partners' && (
            <>
              <DeliveryPartners key={dataVersion} filters={filters} onCrossFilter={applyCrossFilter} />
            </>
          )}
          {loadState === 'ready' && activePage === 'delivery' && (
            <>
              <Delivery key={dataVersion} filters={filters} onCrossFilter={applyCrossFilter} onOpenOrder={setOpenOrderId} />
            </>
          )}
          {loadState === 'ready' && activePage === 'map' && (
            <Suspense fallback={<div className="flex h-full items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-brand-500" /></div>}>
              <MapPage key={dataVersion} filters={filters} theme={theme} storeReady={storeLoad === 'ready'} storeLoading={storeLoad === 'loading'} onOpenOrder={setOpenOrderId} />
            </Suspense>
          )}
          {loadState === 'ready' && activePage === 'calendar' && (
            <Calendar key={`${dataVersion}-${calSide}`} side={calSide} filters={filters} onFiltersChange={setFilters}
              storeFilters={store.filters} onStoreFiltersChange={store.setFilters} storeReady={storeLoad === 'ready'} storeLoading={storeLoad === 'loading'} />
          )}
          {loadState === 'ready' && activePage === 'search' && (
            <SearchPage storeReady={storeLoad === 'ready'} storeLoading={storeLoad === 'loading'} target={searchTarget} onTargetChange={setSearchTarget} />
          )}
          {loadState === 'ready' && activePage === 'products' && (
            <Products key={dataVersion} filters={filters} onFiltersChange={setFilters} />
          )}
          {loadState === 'ready' && activePage === 'abandoned' && (
            <AbandonedCart key={dataVersion} filters={filters} onCrossFilter={applyCrossFilter} />
          )}
          {loadState === 'ready' && activePage === 'smart-pricing' && (
            <SmartPricing key={dataVersion} filters={filters} onCrossFilter={applyCrossFilter} storeReady={storeLoad === 'ready'} />
          )}
          {loadState === 'ready' && activePage === 'trending' && (
            <Trending key={dataVersion} filters={filters} onCrossFilter={applyCrossFilter} storeReady={storeLoad === 'ready'} />
          )}
          {loadState === 'ready' && activePage === 'vendors' && (
            <Vendors key={dataVersion} filters={filters} onCrossFilter={applyCrossFilter} storeReady={storeLoad === 'ready'} />
          )}
          {loadState === 'ready' && activePage === 'competitor' && <Competitor />}
          {loadState === 'ready' && activePage === 'product-status' && <ProductStatus />}
          {loadState === 'ready' && activePage === 'alerts' && (
            <Alerts dataVersion={dataVersion} onOpenOrder={setOpenOrderId} />
          )}
          {/* Chart-click filters are shared by every Online Dashboard page, so the
              Reset button (and what was clicked) shows on all of them. */}
          {loadState === 'ready' && activePage === 'stock-search' && <StockSearch sku={stockSku} onPick={setStockSku} />}
          {loadState === 'ready' && activePage === 'stock-analysis' && <StockAnalysis />}
          {loadState === 'ready' && activePage === 'stock-health' && <StockHealth />}
          {loadState === 'ready' && activePage === 'stock-intel' && <StockIntelligence />}
          {loadState === 'ready' && activePage === 'stock-dead' && <DeadStock />}
          {loadState === 'ready' && activePage === 'black-friday' && <BlackFriday />}
          {loadState === 'ready' && activePage === 'top-products' && <TopProducts key={dataVersion} filters={filters} onFiltersChange={setFilters} storeReady={storeLoad === 'ready'} />}
          {loadState === 'ready' && activePage !== 'store' && activePage !== 'search' && !STORE_PAGES.includes(activePage) && activePage !== 'assistant' && activePage !== 'developer' && activePage !== 'alerts' && activePage !== 'black-friday' && activePage !== 'competitor' && activePage !== 'product-status' && !STOCK_PAGES.includes(activePage) && (
            <CrossFilterReset filters={filters} keys={clickedKeys} onReset={resetCrossFilters} />
          )}
          {pagesOn.has('assistant') && activePage === 'assistant' && user && (
            <AssistantPage
              key={user.username}
              user={user.username}
              ready={loadState === 'ready'}
              onOpenOrder={setOpenOrderId}
              onNavigate={(page, patch) => { if (patch) setFilters((f) => ({ ...f, ...patch })); handleNavigate(page); }}
            />
          )}
          {loadState === 'ready' && activePage === 'team-ecommerce' && <EcommerceTeam key={dataVersion} filters={filters} onOpenOrder={setOpenOrderId} />}
          {loadState === 'ready' && activePage === 'team-crm' && <CrmTeam key={dataVersion} filters={filters} onOpenOrder={setOpenOrderId} />}
          {loadState === 'ready' && activePage === 'team-inventory' && <InventoryTeam key={dataVersion} filters={filters} onOpenOrder={setOpenOrderId} />}
          {loadState === 'ready' && activePage === 'team-marketplace' && <MarketplaceTeam key={dataVersion} filters={filters} onOpenOrder={setOpenOrderId} />}
          {loadState === 'ready' && activePage === 'teams' && <Teams filters={filters} />}
          {activePage === 'developer' && user?.role === 'developer' && <Developer me={user} />}
          {loadState === 'ready' && activePage !== 'overview' && activePage !== 'search' && activePage !== 'store' && !STORE_PAGES.includes(activePage) && activePage !== 'developer'
            && activePage !== 'calendar' && activePage !== 'map' && activePage !== 'products' && activePage !== 'black-friday' && activePage !== 'top-products' && !STOCK_PAGES.includes(activePage) && !TEAM_PAGES.includes(activePage) && activePage !== 'assistant' && activePage !== 'delivery' && activePage !== 'delivery-partners' && activePage !== 'abandoned' && activePage !== 'smart-pricing' && activePage !== 'trending' && activePage !== 'vendors' && activePage !== 'competitor' && activePage !== 'product-status' && activePage !== 'alerts' && (
            <ComingSoon
              title={comingSoonPages[activePage as keyof typeof comingSoonPages].title}
              icon={comingSoonPages[activePage as keyof typeof comingSoonPages].icon}
              description={comingSoonPages[activePage as keyof typeof comingSoonPages].description}
            />
          )}
        </main>
      {openOrderId && <OrderDrawer orderId={openOrderId} onClose={() => setOpenOrderId(null)} />}
      {pagesOn.has('assistant') && user && activePage !== 'assistant' && user.role !== 'carts' && user.role !== 'stock' && (
        <Assistant
          key={user.username}
          user={user.username}
          ready={loadState === 'ready'}
          onOpen={() => handleNavigate('assistant')}
        />
      )}
      {changingPassword && <ChangePassword onClose={() => setChangingPassword(false)} />}
      {/* Pop-up with everything about a SKU (product pages, stock tables, store dashboard) */}
      <SkuDetailHost />
      </div>
    </div>
  );
}

export default App;
