import type { Metadata } from 'next'
import { prisma } from '@/lib/db'
import { requireStore } from '@/lib/store-context'
import { ruleFromStore } from '@/lib/pricing'
import ProductEditor from '../ProductEditor'

export const metadata: Metadata = { title: 'Novo produto' }
export const dynamic = 'force-dynamic'

export default async function NewProductPage() {
  const { store } = await requireStore()
  const categories = await prisma.category.findMany({ where: { storeId: store.id }, orderBy: { position: 'asc' }, select: { id: true, name: true } })
  return <ProductEditor product={null} isNew categories={categories} rule={ruleFromStore(store)} storeName={store.name} storeSlug={store.slug} />
}
