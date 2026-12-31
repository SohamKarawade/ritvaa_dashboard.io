import { useMemo, useState } from 'react';
import { ExternalLink, Gem, IndianRupee, Layers, Package, ShoppingBag, Tag } from 'lucide-react';
import type { Filters } from '@/lib/types';
import { buildSkuGallery, countSoldLineOrders, getProductFilterOptions, shopifyImage, type GalleryItem } from '@/lib/analytics';
import { filterOptions } from '@/lib/filterOptions';
import { formatCurrency, formatNumber } from '@/lib/format';
import { KPICard } from '@/components/KPICard';
import { ChartCard } from '@/components/ChartCard';
import { ExportRows, round } from '@/lib/excelExport';
import { FilterTile } from '@/pages/Calendar';
import { SaleTag } from '@/components/SaleTag';
import { SkuGallery } from '@/components/SkuGallery';
import { openSkuDetail } from '@/components/StockDetail';
import { chartClickHandler } from '@/lib/clickIntent';
import { periodLabel } from '@/pages/Overview';

/**
 * Products page (Online Dashboard): KPIs, the same filter tiles as the
 * Calendar, and the top 20 products. Uses the dashboard's filters and dates;
 * like the Overview's product charts, cancelled, RTO and returned orders are
 * left out unless a status is picked.
 */

type TileKey = 'category' | 'collection' | 'brand' | 'vendor' | 'gender' | 'channel' | 'paymentMode' | 'deliveryPartner';
type RankBy = 'qty' | 'revenue';

function Thumb({ item }: { item: GalleryItem }) {
  const [broken, setBroken] = useState(false);
  const letters = (item.name.replace(/^ritvaa\s+/i, '').match(/[A-Za-z0-9]+/g) ?? ['?']).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
  return (
    <span data-export-ignore className="relative flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-ink-200/70 bg-gradient-to-br from-brand-500/15 to-accent-500/15 text-xs font-bold text-brand-600 dark:border-white/10 dark:text-brand-200">
      {letters}
      {item.image && !broken && (
        <img src={shopifyImage(item.image, 160)} alt="" loading="lazy" onError={() => setBroken(true)} className="absolute inset-0 h-full w-full bg-white object-contain" />
      )}
    </span>
  );
}

export function Products({ filters, onFiltersChange }: { filters: Filters; onFiltersChange: (f: Filters) => void }) {
  const [rankBy, setRankBy] = useState<RankBy>('qty');
  const [photo, setPhoto] = useState<GalleryItem | null>(null);
  const gallery = useMemo(() => buildSkuGallery(filters), [filters]);
  const orders = useMemo(() => countSoldLineOrders(filters), [filters]);
  const key = JSON.stringify(filters);

  const top = useMemo(
    () => [...gallery.items].sort((a, b) => (rankBy === 'revenue' ? b.revenue - a.revenue || b.qty - a.qty : b.qty - a.qty || b.revenue - a.revenue)).slice(0, 20),
    [gallery, rankBy],
  );
  const maxUnits = Math.max(1, ...top.map((x) => x.qty));
  // Excel export: every product sold (not just the top 20 on screen)
  const exportAll = useMemo(() => [...gallery.items]
    .sort((a, b) => (rankBy === 'revenue' ? b.revenue - a.revenue || b.qty - a.qty : b.qty - a.qty || b.revenue - a.revenue))
    .map((p, i) => ({
      Rank: i + 1, SKU: p.sku, Product: p.onlineTitle || p.name, Category: p.category, Collection: p.collection, Vendor: p.vendor,
      Units: p.qty, 'Revenue (₹)': round(p.revenue), Orders: p.orders, 'Last sold': p.lastSold, Website: p.productUrl ?? '',
    })), [gallery, rankBy]);
  const avgPiece = gallery.totalQty > 0 ? gallery.totalRevenue / gallery.totalQty : 0;

  // ---- filter tiles (same as the Calendar) ----
  const po = getProductFilterOptions();
  const tiles: { key: TileKey; label: string; options: string[] }[] = [
    { key: 'category', label: 'Category', options: filterOptions.categories },
    { key: 'collection', label: 'Collection', options: filterOptions.collections },
    { key: 'brand', label: 'Brand', options: po.brands.length > 1 ? po.brands : filterOptions.brands },
    { key: 'vendor', label: 'Vendor', options: po.vendors },
    { key: 'gender', label: 'Gender', options: po.genders },
    { key: 'channel', label: 'Channel', options: filterOptions.channels },
    { key: 'paymentMode', label: 'Payment', options: filterOptions.paymentModes },
    { key: 'deliveryPartner', label: 'Courier', options: filterOptions.deliveryPartners },
  ];
  const anyTile = tiles.some((t) => (filters[t.key] ?? 'All') !== 'All');
  const th = 'px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-ink-500 dark:text-white/50';

  // double-click on a product: its photo page
  if (photo) {
    return (
      <div className="px-3 py-4 sm:px-6 sm:py-6">
        <SkuGallery title="Product" value={photo.onlineTitle || photo.name} note="online orders (cancelled, RTO and returns left out)"
          gallery={{ items: [photo], totalQty: photo.qty, totalRevenue: photo.revenue, imagesFound: photo.image ? 1 : 0 }}
          periodLabel={periodLabel(filters)} onBack={() => setPhoto(null)} backLabel="Back to Products" />
      </div>
    );
  }

  return (
    <div className="space-y-4 px-3 py-4 sm:space-y-6 sm:px-6 sm:py-6">
      {/* KPIs */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5">
        <KPICard icon={ShoppingBag} label="Orders" value={orders} format="number" gradientFrom="#3b82f6" gradientTo="#6366f1" delay={0.05} animateKey={key} sublabel="Orders with these products" />
        <KPICard icon={Package} label="Units sold" value={gallery.totalQty} format="number" gradientFrom="#10b981" gradientTo="#14b8a6" delay={0.1} animateKey={key} sublabel="Pieces sold" />
        <KPICard icon={IndianRupee} label="Value" value={gallery.totalRevenue} format="currency" compact gradientFrom="#8b5cf6" gradientTo="#06b6d4" delay={0.15} animateKey={key} sublabel="Revenue of the pieces sold" />
        <KPICard icon={Layers} label="Products sold" value={gallery.items.length} format="number" gradientFrom="#f59e0b" gradientTo="#f97316" delay={0.2} animateKey={key} sublabel="Different products (SKUs)" />
        <KPICard icon={Tag} label="Avg value of a product" value={avgPiece} format="currency" gradientFrom="#ec4899" gradientTo="#8b5cf6" delay={0.25} animateKey={key} sublabel="Value ÷ units sold" />
      </div>

      {/* Filter tiles */}
      <div className="glass-card rounded-2xl p-3">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-8">
          {tiles.map((t) => (
            <FilterTile key={t.key} label={t.label} value={(filters[t.key] as string) ?? 'All'} options={t.options}
              onChange={(v) => onFiltersChange({ ...filters, [t.key]: v })} />
          ))}
        </div>
        {anyTile && (
          <button onClick={() => onFiltersChange({ ...filters, ...Object.fromEntries(tiles.map((t) => [t.key, 'All'])) } as Filters)}
            className="mt-2 text-xs font-semibold text-rose-500 hover:text-rose-600">
            Clear these filters
          </button>
        )}
      </div>

      {/* Top 20 products */}
      <ChartCard
        title={`Top ${Math.min(20, top.length)} products`}
        subtitle={`Out of ${formatNumber(gallery.items.length)} products · ranked by ${rankBy === 'qty' ? 'units sold' : 'revenue'}`}
        icon={<Gem className="h-4 w-4 text-brand-500" />}
        delay={0.3}
        actions={
          <div className="flex items-center gap-1 rounded-xl bg-ink-100/70 p-1 dark:bg-white/5">
            {(['qty', 'revenue'] as RankBy[]).map((r) => (
              <button key={r} onClick={() => setRankBy(r)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-all ${rankBy === r
                  ? 'bg-gradient-to-r from-brand-500 to-accent-500 text-white shadow-glow'
                  : 'text-ink-500 hover:text-ink-900 dark:text-white/60 dark:hover:text-white'}`}>
                {r === 'qty' ? 'Units sold' : 'Revenue'}
              </button>
            ))}
          </div>
        }
      >
        {top.length === 0 ? (
          <div className="flex h-[160px] items-center justify-center text-sm text-ink-500 dark:text-white/50">No products sold for these filters.</div>
        ) : (
          <div className="-mx-1 overflow-x-auto scrollbar-thin">
            <ExportRows rows={exportAll} title="All products sold" />
            <table data-export-skip className="w-full min-w-[820px] text-sm">
              <thead>
                <tr className="border-b border-ink-200 dark:border-white/10">
                  <th className={th}>#</th>
                  <th className={th}>Product</th>
                  <th className={th}>Category</th>
                  <th className={th}>Collection</th>
                  <th className={`${th} text-right`}>Units</th>
                  <th className={`${th} text-right`}>Revenue</th>
                  <th className={`${th} text-right`}>Orders</th>
                  <th className={th}>Website</th>
                </tr>
              </thead>
              <tbody>
                {top.map((p, i) => (
                  <tr key={p.sku} onClick={chartClickHandler(i, { onSelect: () => openSkuDetail(p.sku, top.map((x) => x.sku)), onOpen: () => setPhoto(p) })}
                    title="Click for stock and where it sold · double-click for its photo"
                    className="cursor-pointer border-b border-ink-100 transition-colors hover:bg-ink-50/70 dark:border-white/5 dark:hover:bg-white/[0.03]">
                    <td className="px-3 py-3 text-sm font-semibold text-ink-400 dark:text-white/40">{i + 1}</td>
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-3">
                        <Thumb item={p} />
                        <div className="min-w-0">
                          <p className="max-w-[260px] truncate font-semibold text-ink-900 dark:text-white" title={p.onlineTitle || p.name}>{p.onlineTitle || p.name}</p>
                          <p className="text-xs text-ink-500 dark:text-white/45">{p.sku} <SaleTag sku={p.sku} className="ml-1" showOff={false} /></p>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3"><span className="whitespace-nowrap rounded-full bg-ink-100 px-2.5 py-0.5 text-xs font-medium text-ink-700 dark:bg-white/10 dark:text-white/80">{p.category}</span></td>
                    <td className="px-3 py-3 text-ink-600 dark:text-white/65">{p.collection || '—'}</td>
                    <td className="px-3 py-3 text-right">
                      <div className="flex items-center justify-end gap-3">
                        <span className="h-1.5 rounded-full bg-gradient-to-r from-brand-500 to-accent-500" style={{ width: Math.max(6, Math.round((p.qty / maxUnits) * 110)) }} />
                        <span className="w-8 tabular-nums font-bold text-ink-900 dark:text-white">{formatNumber(p.qty)}</span>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-ink-800 dark:text-white/85">{formatCurrency(p.revenue)}</td>
                    <td className="px-3 py-3 text-right tabular-nums text-ink-800 dark:text-white/85">{formatNumber(p.orders)}</td>
                    <td className="px-3 py-3">
                      {p.productUrl ? (
                        <a href={p.productUrl} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-semibold text-brand-600 hover:underline dark:text-brand-300">
                          View <ExternalLink className="h-3 w-3" />
                        </a>
                      ) : (
                        <span className="whitespace-nowrap rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">Not on the website</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </ChartCard>
    </div>
  );
}
