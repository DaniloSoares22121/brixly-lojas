import type { Metadata } from 'next'
import { prisma } from '@/lib/db'
import { panelContext } from '@/lib/store-context'
import NoStore from '@/components/painel/NoStore'
import CategoriesView from './CategoriesView'

export const metadata: Metadata = { title: 'Categorias' }
export const dynamic = 'force-dynamic'

export default async function CategoriasPage() {
  const { store } = await panelContext()
  if (!store) return <NoStore />
  const [cats, counts, uncategorized] = await Promise.all([
    prisma.category.findMany({ where: { storeId: store.id }, orderBy: [{ position: 'asc' }, { name: 'asc' }] }),
    prisma.product.groupBy({ by: ['categoryId', 'active'], where: { storeId: store.id, categoryId: { not: null } }, _count: true }),
    prisma.product.count({ where: { storeId: store.id, categoryId: null } }),
  ])
  const total = new Map<string, { all: number; active: number }>()
  for (const c of counts) {
    const t = total.get(c.categoryId!) || { all: 0, active: 0 }
    t.all += c._count
    if (c.active) t.active += c._count
    total.set(c.categoryId!, t)
  }
  return (
    <CategoriesView
      storeSlug={store.slug}
      storeName={store.name}
      uncategorized={uncategorized}
      categories={cats.map((c) => ({ id: c.id, name: c.name, slug: c.slug, imageUrl: c.imageUrl, active: c.active, fromSupplier: !!c.supplierRef, products: total.get(c.id)?.all ?? 0, activeProducts: total.get(c.id)?.active ?? 0, seoTitle: c.seoTitle ?? '', seoDescription: c.seoDescription ?? '', seoKeywords: c.seoKeywords ?? '' }))}
    />
  )
}
