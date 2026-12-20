import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { prisma } from '@/lib/db'
import { JOB } from '@/lib/jobs'
import { mlConfig } from '@/lib/mercadolivre/client'
import { panelContext } from '@/lib/store-context'
import NoStore from '@/components/painel/NoStore'
import MercadoLivreView from './MercadoLivreView'

export const metadata: Metadata = { title: 'Mercado Livre' }
export const dynamic = 'force-dynamic'

export default async function MercadoLivrePage({ searchParams }: { searchParams: Promise<{ ml?: string }> }) {
  const { store } = await panelContext()
  if (!mlConfig().ready) notFound()
  if (!store) return <NoStore />
  const conn = await prisma.mlConnection.findUnique({ where: { storeId: store.id } })
  const [imported, linked, queued, problems] = conn ? await Promise.all([
    prisma.product.count({ where: { storeId: store.id, mlListings: { some: { origin: 'ML' } } } }),
    prisma.product.count({ where: { storeId: store.id, mlListings: { some: { origin: 'STORE', NOT: { groupKey: { startsWith: 'p:' } } } } } }),
    prisma.job.count({ where: { storeId: store.id, type: JOB.ML_SYNC, status: { in: ['PENDING', 'RUNNING'] } } }),
    prisma.mlListing.findMany({ where: { storeId: store.id, lastError: { not: null }, productId: { not: null } }, take: 5, orderBy: { updatedAt: 'desc' }, select: { id: true, lastError: true, product: { select: { id: true, title: true } } } }),
  ]) : [0, 0, 0, []]
  const pubs = conn ? await prisma.mlPublish.groupBy({ by: ['status'], where: { storeId: store.id, enabled: true }, _count: true }) : []
  const pubCount = (s: string) => pubs.find((x) => x.status === s)?._count ?? 0
  return (
    <MercadoLivreView
      outcome={(await searchParams).ml ?? null} imported={imported} linked={linked}
      problems={problems.map((p) => ({ id: p.id, productId: p.product!.id, title: p.product!.title, error: p.lastError! }))}
      conn={conn ? {
        nickname: conn.nickname, status: conn.status, autoSync: conn.autoSync, busy: conn.syncing || queued > 0, connectedAt: conn.createdAt.toISOString(),
        lastSyncAt: conn.lastSyncAt?.toISOString() ?? null, lastSyncOk: conn.lastSyncOk, lastSyncError: conn.lastSyncError,
      } : null}
      publish={conn ? {
        markupPct: conn.markupPct, listingType: conn.listingType, brand: conn.brand ?? '', storeName: store.name, noStockQty: conn.noStockQty, publishAll: conn.publishAll,
        published: pubCount('PUBLISHED'), queued: pubCount('QUEUED'), needsInfo: pubCount('NEEDS_INFO'), errors: pubCount('ERROR'),
      } : null}
    />
  )
}
