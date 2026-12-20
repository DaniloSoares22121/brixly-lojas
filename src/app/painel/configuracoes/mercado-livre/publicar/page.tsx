import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import type { MlPublishStatus, Prisma } from '@prisma/client'
import { prisma } from '@/lib/db'
import { mlConfig } from '@/lib/mercadolivre/client'
import { mlPrice, type MissingField } from '@/lib/mercadolivre/publish-plan'
import { panelContext } from '@/lib/store-context'
import NoStore from '@/components/painel/NoStore'
import PublishView, { type PublishRow } from './PublishView'

export const metadata: Metadata = { title: 'Publicar no Mercado Livre' }
export const dynamic = 'force-dynamic'

const PER_PAGE = 40
const FILTERS: Record<string, Prisma.ProductWhereInput> = {
  fora: { mlPublish: null },
  fila: { mlPublish: { status: 'QUEUED', enabled: true } },
  publicados: { mlPublish: { status: 'PUBLISHED', enabled: true } },
  falta: { mlPublish: { status: 'NEEDS_INFO', enabled: true } },
  erro: { mlPublish: { status: 'ERROR' } },
  pausados: { mlPublish: { enabled: false } },
}

export default async function PublicarPage({ searchParams }: { searchParams: Promise<{ q?: string; f?: string; p?: string }> }) {
  const { store } = await panelContext()
  if (!mlConfig().ready) notFound()
  if (!store) return <NoStore />
  const conn = await prisma.mlConnection.findUnique({ where: { storeId: store.id } })
  if (!conn) redirect('/painel/configuracoes/mercado-livre')
  const sp = await searchParams
  const q = (sp.q || '').trim().slice(0, 80)
  const filter = sp.f && FILTERS[sp.f] ? sp.f : ''
  const page = Math.max(1, Number(sp.p) || 1)

  // Produtos que vieram do ML não entram: esses já estão lá.
  const where: Prisma.ProductWhereInput = {
    storeId: store.id, mlListings: { none: { origin: 'ML' } },
    ...(q ? { OR: [{ title: { contains: q, mode: 'insensitive' } }, { sku: { contains: q, mode: 'insensitive' } }, { variants: { some: { sku: { contains: q, mode: 'insensitive' } } } }] } : {}),
    ...(filter ? FILTERS[filter] : {}),
  }
  const [total, products, counts] = await Promise.all([
    prisma.product.count({ where }),
    prisma.product.findMany({
      where, orderBy: [{ active: 'desc' }, { createdAt: 'desc' }], skip: (page - 1) * PER_PAGE, take: PER_PAGE,
      select: {
        id: true, title: true, priceCents: true, active: true, stock: true,
        images: { where: { kind: 'IMAGE', hidden: false }, orderBy: { position: 'asc' }, take: 1, select: { url: true } },
        variants: { select: { active: true, stock: true, priceCents: true } },
        mlListings: { select: { groupKey: true, permalink: true, lastError: true } },
        mlPublish: { select: { status: true, enabled: true, lastError: true, categoryId: true, categoryName: true, domainId: true, missing: true } },
      },
    }),
    prisma.mlPublish.groupBy({ by: ['status', 'enabled'], where: { storeId: store.id }, _count: true }),
  ])
  const count = (s: MlPublishStatus) => counts.filter((c) => c.status === s && c.enabled).reduce((n, c) => n + c._count, 0)

  const rows: PublishRow[] = products.map((p) => {
    const linkedBySku = p.mlListings.some((l) => !l.groupKey.startsWith('p:'))
    const prices = p.variants.length ? p.variants.filter((v) => v.active).map((v) => v.priceCents ?? p.priceCents) : [p.priceCents]
    const stocks = p.variants.length ? p.variants.filter((v) => v.active).map((v) => v.stock) : [p.stock]
    return {
      id: p.id, title: p.title, image: p.images[0]?.url ?? null, active: p.active, options: p.variants.filter((v) => v.active).length,
      priceCents: Math.min(...(prices.length ? prices : [p.priceCents])),
      mlPrice: Math.round(mlPrice(Math.min(...(prices.length ? prices : [p.priceCents])), conn.markupPct) * 100),
      stock: stocks.some((s) => s == null) ? null : stocks.reduce<number>((n, s) => n + (s ?? 0), 0),
      linkedBySku,
      permalink: p.mlListings.find((l) => l.groupKey.startsWith('p:'))?.permalink ?? null,
      listingError: p.mlListings.find((l) => l.lastError)?.lastError ?? null,
      pub: p.mlPublish && {
        status: p.mlPublish.status, enabled: p.mlPublish.enabled, lastError: p.mlPublish.lastError,
        category: p.mlPublish.categoryId ? { id: p.mlPublish.categoryId, name: p.mlPublish.categoryName || p.mlPublish.categoryId, domainId: p.mlPublish.domainId, path: '' } : null,
        missing: (p.mlPublish.missing as MissingField[] | null) ?? [],
      },
    }
  })

  return (
    <PublishView
      rows={rows} total={total} page={page} perPage={PER_PAGE} q={q} filter={filter} markupPct={conn.markupPct} connected={conn.status === 'CONNECTED'}
      counts={{ published: count('PUBLISHED'), queued: count('QUEUED'), needsInfo: count('NEEDS_INFO'), errors: count('ERROR') }}
    />
  )
}
