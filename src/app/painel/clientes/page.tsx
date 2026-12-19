import type { Metadata } from 'next'
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/db'
import { panelContext } from '@/lib/store-context'
import { onlyDigits } from '@/lib/format'
import NoStore from '@/components/painel/NoStore'
import CustomersView from './CustomersView'

export const metadata: Metadata = { title: 'Clientes' }
export const dynamic = 'force-dynamic'
const PER_PAGE = 50

export default async function ClientesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { store } = await panelContext()
  if (!store) return <NoStore />
  const sp = await searchParams
  const q = (sp.q || '').trim().slice(0, 100)
  const filtro = sp.filtro === 'compraram' || sp.filtro === 'recorrentes' || sp.filtro === 'sem-pedido' ? sp.filtro : ''
  const page = Math.max(1, Math.min(1000, Number(sp.pagina) || 1))

  const where: Prisma.CustomerWhereInput = { storeId: store.id }
  if (q) {
    const digits = onlyDigits(q)
    where.OR = [
      { name: { contains: q, mode: 'insensitive' } },
      { email: { contains: q, mode: 'insensitive' } },
      { city: { contains: q, mode: 'insensitive' } },
      ...(digits.length >= 3 ? [{ whatsapp: { contains: digits } }, { cpf: { contains: digits } }] : []),
    ]
  }
  if (filtro === 'compraram') where.orders = { some: { status: 'PAID' } }
  if (filtro === 'sem-pedido') where.orders = { none: {} }

  // "Recorrentes" = 2+ pedidos pagos: filtra pelos ids agregados.
  let recurringIds: string[] | null = null
  if (filtro === 'recorrentes') {
    const g = await prisma.order.groupBy({ by: ['customerId'], where: { storeId: store.id, status: 'PAID', customerId: { not: null } }, _count: true })
    recurringIds = g.filter((x) => x._count >= 2).map((x) => x.customerId!)
    where.id = { in: recurringIds }
  }

  const [customers, total, all] = await Promise.all([
    prisma.customer.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * PER_PAGE, take: PER_PAGE }),
    prisma.customer.count({ where }),
    prisma.customer.count({ where: { storeId: store.id } }),
  ])
  const ids = customers.map((c) => c.id)
  const stats = ids.length
    ? await prisma.order.groupBy({ by: ['customerId'], where: { storeId: store.id, customerId: { in: ids } }, _count: true, _max: { createdAt: true } })
    : []
  const spent = ids.length
    ? await prisma.order.groupBy({ by: ['customerId'], where: { storeId: store.id, customerId: { in: ids }, status: 'PAID' }, _sum: { totalCents: true } })
    : []
  const sMap = new Map(stats.map((s) => [s.customerId, s]))
  const spMap = new Map(spent.map((s) => [s.customerId, s._sum.totalCents ?? 0]))

  return (
    <CustomersView
      customers={customers.map((c) => ({
        id: c.id, name: c.name, email: c.email, whatsapp: c.whatsapp, cpf: c.cpf, city: c.city, state: c.state,
        orders: sMap.get(c.id)?._count ?? 0, spentCents: spMap.get(c.id) ?? 0, lastOrderAt: sMap.get(c.id)?._max.createdAt?.toISOString() ?? null,
      }))}
      filters={{ q, filtro }}
      total={total}
      all={all}
      page={page}
      perPage={PER_PAGE}
      openId={typeof sp.cliente === 'string' ? sp.cliente.slice(0, 40) : null}
    />
  )
}
