import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import Listing from '@/components/loja/Listing'
import { getCategories, getPayMethods, getStore, listFacets, listProducts, storeRef } from '@/lib/storefront/data'
import { parseFilters } from '@/lib/storefront/filters'
import { storeUrl } from '@/lib/storefront/links'

export const dynamic = 'force-dynamic'

type Props = { params: Promise<{ loja: string; categoria: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }

async function load(params: Props['params']) {
  const { loja, categoria } = await params
  const store = await getStore(loja)
  if (!store || store.status !== 'ACTIVE') return null
  const cats = await getCategories(store.id)
  const cat = cats.find((c) => c.slug === categoria)
  return cat ? { store, cats, cat } : null
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const r = await load(params)
  if (!r) return { title: 'Categoria não encontrada', robots: { index: false, follow: false } }
  return { title: r.cat.name, description: `${r.cat.name} na ${r.store.name}: ${r.cat.count} produtos.`, alternates: { canonical: storeUrl(r.store, `/c/${r.cat.slug}`) } }
}

export default async function CategoriaPage({ params, searchParams }: Props) {
  const r = await load(params)
  if (!r) notFound()
  const { store, cats, cat } = r
  const ref = await storeRef(store.slug)
  const f = parseFilters(await searchParams)
  const [list, facets, pay] = await Promise.all([listProducts(store.id, f, cat.id), listFacets(store.id, f, cat.id), getPayMethods(store.id, store.defaultPaymentProvider)])
  return (
    <Listing store={{ ...ref, name: store.name }} f={f} category={cat} categories={cats} basePath={`/c/${cat.slug}`} products={list.products} total={list.total} pages={list.pages}
      facets={facets} pix={!!pay} title={cat.name} />
  )
}
