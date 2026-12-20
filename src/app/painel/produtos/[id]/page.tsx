import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { prisma } from '@/lib/db'
import { requireStore } from '@/lib/store-context'
import { ruleFromStore } from '@/lib/pricing'
import ProductEditor from '../ProductEditor'
import { garmentKindOf, matchColor } from '@/lib/mockup-shapes'

export const metadata: Metadata = { title: 'Editar produto' }
export const dynamic = 'force-dynamic'

export default async function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { store } = await requireStore()
  const { id } = await params
  if (!/^[a-z0-9]{10,40}$/i.test(id)) notFound()
  // Sempre pela loja do lojista: id de outra loja = 404.
  const p = await prisma.product.findFirst({
    where: { id, storeId: store.id },
    include: { images: { orderBy: { position: 'asc' } }, variants: { orderBy: { position: 'asc' } }, artworks: { orderBy: { position: 'asc' } }, category: { select: { name: true } } },
  })
  if (!p) notFound()
  const [categories, views, sold, ml] = await Promise.all([
    prisma.category.findMany({ where: { storeId: store.id }, orderBy: { position: 'asc' }, select: { id: true, name: true } }),
    prisma.storeEvent.count({ where: { storeId: store.id, productId: p.id, type: 'VIEW' } }),
    prisma.orderItem.aggregate({ where: { productId: p.id, order: { storeId: store.id, status: 'PAID' } }, _sum: { quantity: true } }),
    prisma.mlListing.findFirst({ where: { storeId: store.id, productId: p.id }, orderBy: { origin: 'asc' }, select: { origin: true, permalink: true } }),
  ])
  // Gerador de fotos: peças com molde (camiseta, baby look, regata, moletom). Cores iniciais = as das variações.
  const kind = garmentKindOf(`${p.title} ${p.category?.name ?? ''}`)
  const variantColors = [...new Set(p.variants.filter((v) => v.active && v.color).map((v) => matchColor(v.color!)?.id).filter((x): x is string => !!x))].slice(0, 6)
  const mockup = kind ? {
    kind, prints: p.artworks.map((a) => ({ url: a.url, placementName: a.placementName })), defaults: variantColors,
    generated: p.images.filter((i) => i.mockupKey).length,
  } : null
  return (
    <ProductEditor
      rule={ruleFromStore(store)}
      storeName={store.name}
      storeSlug={store.slug}
      categories={categories}
      product={{
        id: p.id, title: p.title, description: p.description ?? '', sku: p.sku ?? '', source: p.source, deletable: p.source === 'MANUAL' || !p.supplierRef,
        // personalizado: clone ligado a uma peça do fornecedor; "Criar personalizado": original de peça personalizável
        artworkable: p.source === 'SUPPLIER' && !p.supplierRef && !!p.catalogProductId,
        canCreateCustom: p.source === 'SUPPLIER' && !!p.supplierRef && (p.supplierData as { kind?: string } | null)?.kind === 'customizable',
        isCustom: p.isCustom, customIssue: p.customIssue, costCents: p.costCents, priceCents: p.priceCents, manualPriceCents: p.manualPriceCents,
        compareAtCents: p.compareAtCents, stock: p.stock, active: p.active, categoryId: p.categoryId, removed: !!p.supplierRemovedAt, supplierRef: p.supplierRef,
        media: p.images.map((i) => ({ id: i.id, url: i.url, kind: i.kind, posterUrl: i.posterUrl, alt: i.alt, source: i.source, hidden: i.hidden })),
        variants: p.variants.map((v) => ({ id: v.id, name: v.name, sku: v.sku, priceCents: v.priceCents, stock: v.stock, active: v.active })),
        views, sold: sold._sum.quantity ?? 0,
        seoTitle: p.seoTitle ?? '', seoDescription: p.seoDescription ?? '', seoKeywords: p.seoKeywords ?? '',
        mockup, mercadoLivre: ml ? { fromMl: ml.origin === 'ML', url: ml.permalink } : null,
        colors: [...new Set(p.variants.filter((v) => v.active && v.color).map((v) => v.color!))],
      }}
    />
  )
}
