import type { Metadata } from 'next'
import { prisma } from '@/lib/db'
import { requireSuperadmin } from '@/lib/auth'
import { chargeView, type ChargeView } from '@/lib/charges'
import { dayKey, dueDateFor, monthKey, monthStart, nextMonth } from '@/lib/format'
import FinanceView, { type FinanceRow } from './FinanceView'

export const metadata: Metadata = { title: 'Financeiro' }
export const dynamic = 'force-dynamic'

export default async function FinanceiroPage({ searchParams }: { searchParams: Promise<{ q?: string; situacao?: string }> }) {
  await requireSuperadmin()
  const sp = await searchParams
  const q = (sp.q || '').trim().toLowerCase().slice(0, 100)
  const situacao = (sp.situacao || '').toUpperCase()

  const month = monthKey()
  const today = dayKey()
  const todayDate = new Date(`${today}T00:00:00Z`)
  const [clients, monthCharges, overdue, receivedAgg, settings] = await Promise.all([
    prisma.client.findMany({
      orderBy: { name: 'asc' },
      select: {
        id: true, name: true, whatsapp: true, status: true, monthlyFeeCents: true, dueDay: true,
        asaasSubscriptionId: true, billingMode: true, pixAuthorizationStatus: true, billingError: true, billingSyncedAt: true,
      },
    }),
    prisma.charge.findMany({ where: { referenceMonth: month, status: { not: 'CANCELLED' } }, orderBy: { dueDate: 'desc' } }),
    prisma.charge.findMany({
      where: { OR: [{ status: 'OVERDUE' }, { status: 'PENDING', dueDate: { lt: todayDate } }] },
      select: { clientId: true, amountCents: true },
    }),
    prisma.charge.aggregate({ where: { status: 'PAID', paidAt: { gte: monthStart(month), lt: monthStart(nextMonth(month)) } }, _sum: { amountCents: true }, _count: true }),
    prisma.settings.findUnique({ where: { id: 1 }, select: { asaasApiKeyEnc: true, asaasEnv: true } }),
  ])

  const current = new Map<string, (typeof monthCharges)[number]>()
  for (const c of monthCharges) if (!current.has(c.clientId)) current.set(c.clientId, c)
  // Para o "link da cobrança" quando a do mês ainda não existe: a pendente mais próxima.
  const pendingAny = await prisma.charge.findMany({
    where: { status: { in: ['PENDING', 'OVERDUE'] }, clientId: { notIn: [...current.keys()] } },
    orderBy: { dueDate: 'asc' },
  })
  const fallback = new Map<string, (typeof pendingAny)[number]>()
  for (const c of pendingAny) if (!fallback.has(c.clientId)) fallback.set(c.clientId, c)

  const overdueBy = new Map<string, { n: number; cents: number }>()
  for (const o of overdue) {
    const v = overdueBy.get(o.clientId) || { n: 0, cents: 0 }
    overdueBy.set(o.clientId, { n: v.n + 1, cents: v.cents + o.amountCents })
  }

  const rows: FinanceRow[] = clients.map((c) => {
    const ch = current.get(c.id) || null
    const view: ChargeView = chargeView(ch, today)
    const link = ch || fallback.get(c.id) || null
    return {
      id: c.id, name: c.name, whatsapp: c.whatsapp, clientStatus: c.status,
      feeCents: c.monthlyFeeCents,
      view,
      amountCents: ch?.amountCents ?? c.monthlyFeeCents,
      dueDate: (ch?.dueDate ?? dueDateFor(month, c.dueDay)).toISOString(),
      paidAt: ch?.paidAt?.toISOString() ?? null,
      invoiceUrl: link?.invoiceUrl ?? null,
      pixPayload: link?.pixPayload ?? null,
      pixQrImage: link?.pixQrImage ?? null,
      linkDue: link?.dueDate.toISOString() ?? null,
      hasSubscription: !!c.asaasSubscriptionId,
      billingMode: c.billingMode,
      pixAuthorizationStatus: c.pixAuthorizationStatus,
      billingError: c.billingError,
      overdueCount: overdueBy.get(c.id)?.n ?? 0,
    }
  })

  const active = clients.filter((c) => c.status === 'ACTIVE')
  const mrr = active.reduce((a, c) => a + c.monthlyFeeCents, 0)
  const openCents = monthCharges.filter((c) => chargeView(c, today) === 'PENDENTE').reduce((a, c) => a + c.amountCents, 0)
  const openCount = monthCharges.filter((c) => chargeView(c, today) === 'PENDENTE').length
  const overdueCents = overdue.reduce((a, o) => a + o.amountCents, 0)

  const filtered = rows.filter((r) => (!q || r.name.toLowerCase().includes(q)) && (!situacao || r.view === situacao))
  const counts = rows.reduce<Record<string, number>>((acc, r) => ((acc[r.view] = (acc[r.view] || 0) + 1), acc), {})

  return (
    <FinanceView
      rows={filtered}
      total={rows.length}
      counts={counts}
      filters={{ q: sp.q || '', situacao }}
      month={month}
      summary={{ mrr, activeCount: active.length, received: receivedAgg._sum.amountCents ?? 0, receivedCount: receivedAgg._count, open: openCents, openCount, overdue: overdueCents, defaulters: overdueBy.size }}
      asaas={{ configured: !!settings?.asaasApiKeyEnc, env: settings?.asaasEnv ?? 'SANDBOX' }}
    />
  )
}
