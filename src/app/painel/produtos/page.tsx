import type { Metadata } from 'next'
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/db'
import { panelContext } from '@/lib/store-context'
import { profitOf } from '@/lib/pricing'
import NoStore from '@/components/painel/NoStore'
import ProductsView from './ProductsView'

export const metadata: Metadata = { title: 'Produtos' }
export const dynamic = 'force-dynamic'

const PER_PAGE = 50

export default async function ProdutosPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { store } = await panelContext()
  if (!store) return <NoStore />
  const sp = await searchParams
  const q = (sp.q || '').trim().slice(0, 100)
  const status = sp.status === 'ativo' || sp.status === 'inativo' ? sp.status : ''
  const categoria = (sp.categoria || '').slice(0, 40)
  const foto = sp.foto === 'sem' ? 'sem' : ''
  const origem = sp.origem === 'fornecedor' || sp.origem === 'manual' ? sp.origem : ''
  const page = Math.max(1, Math.min(1000, Number(sp.pagina) || 1))

  const base: Prisma.ProductWhereInput = { storeId: store.id }
  const where: Prisma.ProductWhereInput = { ...base }
  if (q) where.OR = [{ title: { contains: q, mode: 'insensitive' } }, { sku: { contains: q, mode: 'insensitive' } }]
  if (status) where.active = status === 'ativo'
  if (categoria === 'sem') where.categoryId = null
  else if (categoria) where.categoryId = categoria
  if (foto) where.images = { none: {} }
  if (origem) where.source = origem === 'fornecedor' ? 'SUPPLIER' : 'MANUAL'

  const [products, total, counts, categories, supplier] = await Promise.all([
    prisma.product.findMany({
      where, orderBy: [{ active: 'desc' }, { title: 'asc' }], skip: (page - 1) * PER_PAGE, take: PER_PAGE,
      include: { images: { where: { hidden: false }, orderBy: { position: 'asc' }, take: 1, select: { url: true, kind: true, posterUrl: true } }, category: { select: { name: true } }, _count: { select: { variants: { where: { active: true } } } } },
    }),
    prisma.product.count({ where }),
    prisma.product.groupBy({ by: ['active'], where: base, _count: true }),
    prisma.category.findMany({ where: { storeId: store.id }, orderBy: { position: 'asc' }, select: { id: true, name: true } }),
    prisma.supplierConnection.findUnique({ where: { storeId: store.id }, select: { status: true, lastSyncAt: true, syncing: true } }),
  ])
  const by = Object.fromEntries(counts.map((c) => [String(c.active), c._count])) as Record<string, number>

  return (
    <ProductsView
      products={products.map((p) => {
        const pr = profitOf(p.priceCents, p.costCents)
        return {
          id: p.id, title: p.title, sku: p.sku, image: p.images[0] ? (p.images[0].kind === 'IMAGE' ? p.images[0].url : p.images[0].posterUrl) : null, variants: p._count.variants, costCents: p.costCents, priceCents: p.priceCents,
          manual: p.manualPriceCents != null, profitCents: pr.profitCents, marginPercent: pr.marginPercent, stock: p.stock, active: p.active,
          category: p.category?.name ?? null, source: p.source, deletable: p.source === 'MANUAL' || !p.supplierRef, isCustom: p.isCustom,
          canCustom: p.source === 'SUPPLIER' && !!p.supplierRef && (p.supplierData as { kind?: string } | null)?.kind === 'customizable', removed: !!p.supplierRemovedAt,
        }
      })}
      categories={categories}
      filters={{ q, status, categoria, foto, origem }}
      counts={{ all: (by.true || 0) + (by.false || 0), ativo: by.true || 0, inativo: by.false || 0 }}
      total={total}
      page={page}
      perPage={PER_PAGE}
      supplier={supplier ? { connected: supplier.status === 'CONNECTED', syncing: supplier.syncing, lastSyncAt: supplier.lastSyncAt?.toISOString() ?? null } : null}
      reviewed={!!store.productsReviewedAt}
    />
  )
}
