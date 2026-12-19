import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import Listing from '@/components/loja/Listing'
import { getCategories, getPayMethods, getStore, listFacets, listProducts, storeRef } from '@/lib/storefront/data'
import { parseFilters } from '@/lib/storefront/filters'
import { productPath, storeUrl } from '@/lib/storefront/links'
import { effectiveSeo, suggestCategorySeo } from '@/lib/seo'
import JsonLd, { breadcrumbLd } from '@/components/loja/JsonLd'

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
  const seo = effectiveSeo(r.cat.seo, suggestCategorySeo({ name: r.cat.name, storeName: r.store.name, count: r.cat.count }))
  const url = storeUrl(r.store, `/c/${r.cat.slug}`)
  return {
    title: { absolute: seo.title }, description: seo.description, ...(seo.keywords.length ? { keywords: seo.keywords } : {}),
    alternates: { canonical: url }, openGraph: { type: 'website', url, title: seo.title, description: seo.description, siteName: r.store.name, locale: 'pt_BR' },
  }
}

export default async function CategoriaPage({ params, searchParams }: Props) {
  const r = await load(params)
  if (!r) notFound()
  const { store, cats, cat } = r
  const ref = await storeRef(store.slug)
  const f = parseFilters(await searchParams)
  const [list, facets, pay] = await Promise.all([listProducts(store.id, f, cat.id), listFacets(store.id, f, cat.id), getPayMethods(store.id, store.defaultPaymentProvider)])
  const ld = [
    breadcrumbLd([{ name: store.name, url: storeUrl(store, '/') }, { name: cat.name, url: storeUrl(store, `/c/${cat.slug}`) }]),
    { '@context': 'https://schema.org', '@type': 'ItemList', name: cat.name, itemListElement: list.products.slice(0, 24).map((p, i) => ({ '@type': 'ListItem', position: i + 1, url: storeUrl(store, productPath(p)), name: p.title })) },
  ]
  return (
    <>
    <JsonLd data={ld} />
    <Listing store={{ ...ref, name: store.name }} f={f} category={cat} categories={cats} basePath={`/c/${cat.slug}`} products={list.products} total={list.total} pages={list.pages}
      facets={facets} pix={!!pay} title={cat.name} />
    </>
  )
}
