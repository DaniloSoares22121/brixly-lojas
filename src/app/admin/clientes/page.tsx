import type { Metadata } from 'next'
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/db'
import { requireSuperadmin } from '@/lib/auth'
import { onlyDigits } from '@/lib/format'
import ClientsView from './ClientsView'

export const metadata: Metadata = { title: 'Clientes' }
export const dynamic = 'force-dynamic'

export default async function ClientesPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string }> }) {
  await requireSuperadmin()
  const sp = await searchParams
  const q = (sp.q || '').trim().slice(0, 100)
  const status = sp.status === 'ACTIVE' || sp.status === 'BLOCKED' ? sp.status : undefined

  const where: Prisma.ClientWhereInput = { status }
  if (q) {
    const digits = onlyDigits(q)
    where.OR = [
      { name: { contains: q, mode: 'insensitive' } },
      { email: { contains: q, mode: 'insensitive' } },
      ...(digits.length >= 3 ? [{ cpf: { contains: digits } }, { whatsapp: { contains: digits } }] : []),
    ]
  }

  const [clients, counts, settings] = await Promise.all([
    prisma.client.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 300,
      select: { id: true, name: true, email: true, whatsapp: true, cpf: true, lastAccessAt: true, monthlyFeeCents: true, dueDay: true, notes: true, status: true, createdAt: true },
    }),
    prisma.client.groupBy({ by: ['status'], _count: true }),
    prisma.settings.findUnique({ where: { id: 1 }, select: { defaultDueDay: true } }),
  ])
  const total = counts.reduce((a, c) => a + c._count, 0)
  const byStatus = Object.fromEntries(counts.map((c) => [c.status, c._count])) as Record<string, number>

  return (
    <ClientsView
      clients={clients.map((c) => ({ ...c, lastAccessAt: c.lastAccessAt?.toISOString() ?? null, createdAt: c.createdAt.toISOString() }))}
      counts={{ all: total, ACTIVE: byStatus.ACTIVE || 0, BLOCKED: byStatus.BLOCKED || 0 }}
      filters={{ q, status: status || '' }}
      defaultDueDay={settings?.defaultDueDay ?? 10}
    />
  )
}
