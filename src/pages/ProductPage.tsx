import { useEffect } from 'react';
import { ArrowLeft, ShieldCheck, Truck, Undo2 } from 'lucide-react';
import { bySku, products } from '@/api/catalog';

const inr = (v: number) => `₹${v.toLocaleString('en-IN')}`;

/** The shop page of one product (?product=SKU), opened by the dashboard's "View on website" links. */
export function ProductPage({ sku }: { sku: string }) {
  const p = bySku.get(sku.toUpperCase());
  useEffect(() => { document.title = p ? `${p.name} | Ritvaa` : 'Ritvaa'; }, [p]);
  const more = p ? products.filter((x) => x.category === p.category && x.image !== p.image && x.onSite).slice(0, 40).filter((x, i, a) => a.findIndex((y) => y.image === x.image) === i).slice(0, 4) : [];
  return (
    <div className="min-h-screen bg-white text-slate-900">
      <header className="flex items-center justify-between bg-[#2a1440] px-6 py-4">
        <img src={`${import.meta.env.BASE_URL}logo.png`} alt="Ritvaa" className="h-12" />
        <a href="./" className="inline-flex items-center gap-2 text-sm font-medium text-white/85 hover:text-white"><ArrowLeft className="h-4 w-4" /> Dashboard</a>
      </header>
      {!p ? <p className="p-16 text-center text-slate-600">This product is no longer in the shop.</p> : (
        <main className="mx-auto grid max-w-5xl gap-10 px-6 py-10 md:grid-cols-2">
          <img src={p.image} alt={p.name} className="aspect-square w-full rounded-2xl border border-slate-200 object-cover" />
          <div>
            <p className="text-sm text-slate-500">{p.collection} · {p.category}</p>
            <h1 className="mt-1 font-display text-3xl font-bold">{p.name}</h1>
            <p className="mt-4 text-2xl font-semibold">{inr(p.price)} <s className="ml-2 text-base font-normal text-slate-400">{inr(p.mrp)}</s></p>
            <dl className="mt-6 grid grid-cols-2 gap-y-3 border-y border-slate-200 py-5 text-sm">
              <dt className="text-slate-500">SKU</dt><dd>{p.sku}</dd>
              <dt className="text-slate-500">Weight</dt><dd>{p.weight} g</dd>
              <dt className="text-slate-500">Material</dt><dd>{p.silver ? '925 sterling silver' : 'Premium alloy, 24K gold finish'}</dd>
              {p.size && <><dt className="text-slate-500">Size</dt><dd>{p.size}</dd></>}
            </dl>
            <ul className="mt-6 space-y-3 text-sm text-slate-600">
              <li className="flex items-center gap-2"><Truck className="h-4 w-4" /> Delivered in 3 to 6 days</li>
              <li className="flex items-center gap-2"><Undo2 className="h-4 w-4" /> 7 day exchange</li>
              <li className="flex items-center gap-2"><ShieldCheck className="h-4 w-4" /> 1 year polish warranty</li>
            </ul>
          </div>
          <section className="md:col-span-2">
            <h2 className="mb-4 text-lg font-semibold">More {p.category}</h2>
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
              {more.map((x) => <a key={x.sku} href={x.url} className="group"><img src={x.image} alt={x.name} className="aspect-square w-full rounded-xl border border-slate-200 object-cover transition group-hover:shadow-lg" /><p className="mt-2 text-sm font-medium">{x.name}</p><p className="text-sm text-slate-500">{inr(x.price)}</p></a>)}
            </div>
          </section>
        </main>
      )}
    </div>
  );
}
