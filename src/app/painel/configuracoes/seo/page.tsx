import type { Metadata } from 'next'
import { prisma } from '@/lib/db'
import { requireStore } from '@/lib/store-context'
import { htmlToText } from '@/lib/richtext'
import { effectiveSeo, seoScore, suggestProductSeo, suggestStoreSeo } from '@/lib/seo'
import { storeUrl } from '@/lib/storefront/links'
import SeoSettingsView from './SeoSettingsView'

export const metadata: Metadata = { title: 'SEO da loja' }
export const dynamic = 'force-dynamic'

export default async function SeoPage() {
  const { store } = await requireStore()
  const [categories, products] = await Promise.all([
    prisma.category.findMany({ where: { storeId: store.id, active: true }, orderBy: [{ position: 'asc' }, { name: 'asc' }], select: { name: true } }),
    prisma.product.findMany({
      where: { storeId: store.id, active: true, supplierRemovedAt: null }, orderBy: { updatedAt: 'desc' }, take: 500,
      select: {
        id: true, title: true, description: true, seoTitle: true, seoDescription: true, seoKeywords: true,
        category: { select: { name: true } },
        images: { where: { hidden: false, kind: 'IMAGE' }, orderBy: { position: 'asc' }, take: 3, select: { url: true } },
        variants: { where: { active: true }, select: { color: true } },
      },
    }),
  ])
  // Nota de cada produto (com o texto automático quando o lojista não preencheu): os piores primeiro.
  const scored = products.map((p) => {
    const body = htmlToText(p.description || '')
    const colors = [...new Set(p.variants.map((v) => v.color).filter((c): c is string => !!c))]
    const seo = effectiveSeo(p, suggestProductSeo({ title: p.title, description: body, categoryName: p.category?.name, storeName: store.name, colors }))
    const r = seoScore({ title: seo.title, description: seo.description, keywords: seo.keywords, images: p.images.length, bodyLength: body.length })
    return { id: p.id, title: p.title, image: p.images[0]?.url ?? null, score: r.score, level: r.level, custom: !!(p.seoTitle || p.seoDescription || p.seoKeywords), todo: r.checks.filter((c) => !c.ok).map((c) => c.label) }
  }).sort((a, b) => a.score - b.score)
  const avg = scored.length ? Math.round(scored.reduce((a, p) => a + p.score, 0) / scored.length) : 0

  return (
    <SeoSettingsView
      store={{ name: store.name, url: storeUrl(store, '/'), image: store.shareImageUrl || store.logoUrl, seoTitle: store.seoTitle ?? '', seoDescription: store.seoDescription ?? '', seoKeywords: store.seoKeywords ?? '' }}
      auto={suggestStoreSeo({ name: store.name, tagline: store.tagline, categories: categories.map((c) => c.name) })}
      products={scored.slice(0, 30)}
      stats={{ total: scored.length, avg, good: scored.filter((p) => p.level === 'bom').length, weak: scored.filter((p) => p.level === 'fraco').length }}
      sitemap={storeUrl(store, '/sitemap.xml')}
    />
  )
}
