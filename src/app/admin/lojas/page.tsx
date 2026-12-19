import type { Metadata } from 'next'
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/db'
import { requireSuperadmin } from '@/lib/auth'
import { monthKey, monthStart } from '@/lib/format'
import StoresView from './StoresView'

export const metadata: Metadata = { title: 'Lojas' }
export const dynamic = 'force-dynamic'

export default async function LojasPage({ searchParams }: { searchParams: Promise<{ q?: string; cliente?: string; status?: string }> }) {
  await requireSuperadmin()
  const sp = await searchParams
  const q = (sp.q || '').trim().slice(0, 100)
  const clientId = (sp.cliente || '').slice(0, 40)
  const status = sp.status === 'ACTIVE' || sp.status === 'INACTIVE' ? sp.status : undefined

  const where: Prisma.StoreWhereInput = { status, clientId: clientId || undefined }
  if (q) where.OR = [{ name: { contains: q, mode: 'insensitive' } }, { slug: { contains: q.toLowerCase() } }]

  const start = monthStart(monthKey())
  const [stores, clients, totalAgg, monthAgg, counts] = await Promise.all([
    prisma.store.findMany({ where, orderBy: { createdAt: 'desc' }, take: 300, include: { client: { select: { id: true, name: true } } } }),
    prisma.client.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true } }),
    prisma.order.groupBy({ by: ['storeId'], where: { status: 'PAID' }, _sum: { totalCents: true } }),
    prisma.order.groupBy({ by: ['storeId'], where: { status: 'PAID', paidAt: { gte: start } }, _sum: { totalCents: true } }),
    prisma.store.groupBy({ by: ['status'], _count: true }),
  ])
  const total = new Map(totalAgg.map((r) => [r.storeId, r._sum.totalCents ?? 0]))
  const month = new Map(monthAgg.map((r) => [r.storeId, r._sum.totalCents ?? 0]))
  const byStatus = Object.fromEntries(counts.map((c) => [c.status, c._count])) as Record<string, number>

  return (
    <StoresView
      stores={stores.map((s) => ({
        id: s.id, name: s.name, slug: s.slug, status: s.status, createdAt: s.createdAt.toISOString(),
        client: s.client, monthCents: month.get(s.id) ?? 0, totalCents: total.get(s.id) ?? 0,
      }))}
      clients={clients}
      filters={{ q, clientId, status: status || '' }}
      counts={{ all: (byStatus.ACTIVE || 0) + (byStatus.INACTIVE || 0), ACTIVE: byStatus.ACTIVE || 0, INACTIVE: byStatus.INACTIVE || 0 }}
      sums={{ month: [...month.values()].reduce((a, b) => a + b, 0), total: [...total.values()].reduce((a, b) => a + b, 0) }}
    />
  )
}
