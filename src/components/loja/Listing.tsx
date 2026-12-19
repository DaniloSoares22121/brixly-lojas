import Link from 'next/link'
import { IconChevronRight, IconSearch, IconX } from '@/components/icons'
import { formatCents } from '@/lib/format'
import type { ProductCard as Card, PublicCategory } from '@/lib/storefront/data'
import { filtersQuery, SORTS, swatchColor, type ListFilters } from '@/lib/storefront/filters'
import { productPath, storeHref, type StoreRef } from '@/lib/storefront/links'
import ProductCard from './ProductCard'
import SortSelect from './SortSelect'

export default function Listing({ store, f, category, categories, basePath, products, total, pages, facets, pix, title }: {
  store: StoreRef & { name: string }; f: ListFilters; category: PublicCategory | null; categories: PublicCategory[]; basePath: string
  products: Card[]; total: number; pages: number; facets: { colors: string[]; sizes: string[]; minCents: number; maxCents: number }; pix: boolean; title: string
}) {
  const href = (patch: Parameters<typeof filtersQuery>[1]) => storeHref(store, `${basePath}${filtersQuery(f, patch)}`)
  const active = [
    f.cor && { label: `Cor: ${f.cor}`, href: href({ cor: null }) },
    f.tamanho && { label: `Tamanho: ${f.tamanho}`, href: href({ tamanho: null }) },
    (f.minCents != null || f.maxCents != null) && { label: `Preço: ${f.minCents != null ? formatCents(f.minCents) : 'R$ 0'} a ${f.maxCents != null ? formatCents(f.maxCents) : 'mais'}`, href: href({ min: null, max: null }) },
  ].filter(Boolean) as { label: string; href: string }[]
  const chip = (on: boolean) => `inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm ring-1 transition ${on ? 'bg-[var(--loja)] font-semibold text-[var(--loja-fg)] ring-[var(--loja)]' : 'bg-white text-gray-700 ring-gray-300 hover:ring-gray-500'}`

  const filters = (
    <div className="space-y-6 text-sm">
      {categories.length > 0 && (
        <div>
          <p className="mb-2 font-bold text-gray-900">Categorias</p>
          <ul className="space-y-1">
            <li><Link href={storeHref(store, `/busca${filtersQuery({ ...f, categoria: null }, { pagina: null })}`)} className={`block rounded-md px-2 py-1.5 ${!category ? 'bg-gray-100 font-semibold text-gray-900' : 'text-gray-700 hover:bg-gray-50'}`}>Todas</Link></li>
            {categories.map((c) => (
              <li key={c.id}>
                <Link href={storeHref(store, `/c/${c.slug}${filtersQuery({ ...f, categoria: null }, { pagina: null })}`)} className={`flex justify-between rounded-md px-2 py-1.5 ${category?.id === c.id ? 'bg-gray-100 font-semibold text-gray-900' : 'text-gray-700 hover:bg-gray-50'}`}>
                  {c.name}<span className="text-xs text-gray-400">{c.count}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      <form method="get" action={storeHref(store, basePath)}>
        <p className="mb-2 font-bold text-gray-900">Preço</p>
        {f.q && <input type="hidden" name="q" value={f.q} />}
        {f.cor && <input type="hidden" name="cor" value={f.cor} />}
        {f.tamanho && <input type="hidden" name="tamanho" value={f.tamanho} />}
        {f.ordem !== 'relevancia' && <input type="hidden" name="ordem" value={f.ordem} />}
        <div className="flex items-center gap-2">
          <label className="sr-only" htmlFor="preco-min">Preço mínimo</label>
          <input id="preco-min" name="min" inputMode="decimal" defaultValue={f.minCents != null ? String(f.minCents / 100) : ''} placeholder={`R$ ${Math.floor(facets.minCents / 100)}`} className="w-full rounded-lg border-0 px-3 py-2 ring-1 ring-gray-300 outline-none focus:ring-2 focus:ring-[var(--loja)]" />
          <span className="text-gray-400">a</span>
          <label className="sr-only" htmlFor="preco-max">Preço máximo</label>
          <input id="preco-max" name="max" inputMode="decimal" defaultValue={f.maxCents != null ? String(f.maxCents / 100) : ''} placeholder={`R$ ${Math.ceil(facets.maxCents / 100)}`} className="w-full rounded-lg border-0 px-3 py-2 ring-1 ring-gray-300 outline-none focus:ring-2 focus:ring-[var(--loja)]" />
          <button className="grid size-9 shrink-0 place-items-center rounded-lg bg-gray-900 text-white" aria-label="Filtrar preço"><IconChevronRight className="size-4" /></button>
        </div>
      </form>
      {facets.colors.length > 0 && (
        <div>
          <p className="mb-2 font-bold text-gray-900">Cor</p>
          <div className="flex flex-wrap gap-2">
            {facets.colors.map((c) => {
              const sw = swatchColor(c)
              const on = f.cor?.toLowerCase() === c.toLowerCase()
              return (
                <Link key={c} href={href({ cor: on ? null : c })} className={chip(on)} aria-pressed={on}>
                  {sw && <span className="size-3.5 rounded-full ring-1 ring-black/15" style={{ backgroundColor: sw }} aria-hidden />}{c}
                </Link>
              )
            })}
          </div>
        </div>
      )}
      {facets.sizes.length > 0 && (
        <div>
          <p className="mb-2 font-bold text-gray-900">Tamanho</p>
          <div className="flex flex-wrap gap-2">
            {facets.sizes.map((s) => {
              const on = f.tamanho?.toLowerCase() === s.toLowerCase()
              return <Link key={s} href={href({ tamanho: on ? null : s })} className={`${chip(on)} min-w-10 justify-center`} aria-pressed={on}>{s}</Link>
            })}
          </div>
        </div>
      )}
    </div>
  )

  return (
    <div className="mx-auto max-w-7xl px-4 pb-6 sm:px-6">
      <nav aria-label="Você está em" className="flex flex-wrap items-center gap-1 py-4 text-xs text-gray-500">
        <Link href={storeHref(store)} className="hover:text-gray-900 hover:underline">Início</Link>
        <IconChevronRight className="size-3" />
        {category ? <span className="font-medium text-gray-800">{category.name}</span> : f.q ? <span className="font-medium text-gray-800">Busca</span> : <span className="font-medium text-gray-800">Todos os produtos</span>}
      </nav>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-gray-900 sm:text-3xl">{title}</h1>
          <p className="mt-1 text-sm text-gray-500">{total} {total === 1 ? 'produto encontrado' : 'produtos encontrados'}</p>
        </div>
        <div className="flex items-center gap-2">
          <details className="group relative lg:hidden">
            <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg bg-white px-4 py-2.5 text-sm font-semibold ring-1 ring-gray-300">Filtrar{active.length ? ` (${active.length})` : ''}</summary>
            <div className="fixed inset-x-0 bottom-0 z-50 max-h-[80vh] overflow-y-auto rounded-t-2xl bg-white p-5 shadow-2xl ring-1 ring-gray-200">
              <p className="mb-4 text-base font-bold">Filtrar produtos</p>
              {filters}
            </div>
          </details>
          <SortSelect value={f.ordem} options={Object.entries(SORTS).map(([v, l]) => ({ value: v, label: l, href: href({ ordem: v === 'relevancia' ? null : v }) }))} />
        </div>
      </div>
      {active.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-2">
          {active.map((a) => <Link key={a.label} href={a.href} className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-xs font-medium ring-1 ring-gray-300 hover:ring-gray-500">{a.label} <IconX className="size-3.5" /></Link>)}
          <Link href={storeHref(store, `${basePath}${filtersQuery(f, { cor: null, tamanho: null, min: null, max: null, ordem: null })}`)} className="px-2 py-1 text-xs font-semibold text-[var(--loja-ink)] hover:underline">Limpar filtros</Link>
        </div>
      )}

      <div className="mt-6 grid gap-8 lg:grid-cols-[240px_minmax(0,1fr)]">
        <aside className="hidden lg:block" aria-label="Filtros">{filters}</aside>
        <div>
          {products.length === 0 ? (
            <div className="flex flex-col items-center rounded-xl bg-white py-16 text-center ring-1 ring-gray-200">
              <span className="grid size-14 place-items-center rounded-2xl bg-gray-100 text-gray-400"><IconSearch className="size-7" /></span>
              <p className="mt-4 font-semibold">Nenhum produto encontrado</p>
              <p className="mt-1 text-sm text-gray-500">Tente outra palavra ou tire alguns filtros.</p>
              <Link href={storeHref(store, '/busca')} className="mt-5 rounded-lg bg-[var(--loja)] px-5 py-2.5 text-sm font-bold text-[var(--loja-fg)]">Ver todos os produtos</Link>
            </div>
          ) : (
            <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-4 xl:grid-cols-4">
              {products.map((p, k) => <li key={p.id}><ProductCard p={p} href={storeHref(store, productPath(p))} slug={store.slug} pix={pix} priority={f.pagina === 1 && k < 4} sizes="(min-width: 1280px) 240px, (min-width: 640px) 30vw, 50vw" /></li>)}
            </ul>
          )}
          {pages > 1 && (
            <nav aria-label="Páginas" className="mt-10 flex flex-wrap items-center justify-center gap-1.5 text-sm">
              {f.pagina > 1 && <Link href={href({ pagina: f.pagina - 1 })} className="rounded-lg bg-white px-4 py-2 font-semibold ring-1 ring-gray-300 hover:ring-gray-500">Anterior</Link>}
              {Array.from({ length: pages }, (_, k) => k + 1).filter((n) => n === 1 || n === pages || Math.abs(n - f.pagina) <= 2).map((n, k, arr) => (
                <span key={n} className="flex items-center gap-1.5">
                  {k > 0 && n - arr[k - 1] > 1 && <span className="px-1 text-gray-400">…</span>}
                  <Link href={href({ pagina: n })} aria-current={n === f.pagina ? 'page' : undefined} className={`grid size-10 place-items-center rounded-lg font-semibold ${n === f.pagina ? 'bg-[var(--loja)] text-[var(--loja-fg)]' : 'bg-white ring-1 ring-gray-300 hover:ring-gray-500'}`}>{n}</Link>
                </span>
              ))}
              {f.pagina < pages && <Link href={href({ pagina: f.pagina + 1 })} className="rounded-lg bg-white px-4 py-2 font-semibold ring-1 ring-gray-300 hover:ring-gray-500">Próxima</Link>}
            </nav>
          )}
        </div>
      </div>
    </div>
  )
}
