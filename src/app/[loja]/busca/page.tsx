import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import Listing from '@/components/loja/Listing'
import { getCategories, getPayMethods, getStore, listFacets, listProducts, storeRef } from '@/lib/storefront/data'
import { parseFilters } from '@/lib/storefront/filters'
import { storeUrl } from '@/lib/storefront/links'

export const dynamic = 'force-dynamic'

type Props = { params: Promise<{ loja: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const store = await getStore((await params).loja)
  if (!store) return {}
  const f = parseFilters(await searchParams)
  if (f.q) return { title: `Busca: ${f.q}`, robots: { index: false, follow: true } }
  return { title: 'Todos os produtos', alternates: { canonical: storeUrl(store, '/busca') } }
}

export default async function BuscaPage({ params, searchParams }: Props) {
  const store = await getStore((await params).loja)
  if (!store || store.status !== 'ACTIVE') notFound()
  const ref = await storeRef(store.slug)
  const f = parseFilters(await searchParams)
  const [categories, list, facets, pay] = await Promise.all([getCategories(store.id), listProducts(store.id, f), listFacets(store.id, f), getPayMethods(store.id, store.defaultPaymentProvider)])
  return (
    <Listing store={{ ...ref, name: store.name }} f={f} category={null} categories={categories} basePath="/busca" products={list.products} total={list.total} pages={list.pages}
      facets={facets} pix={!!pay} title={f.q ? `Resultados para “${f.q}”` : 'Todos os produtos'} />
  )
}
