import type { Metadata } from 'next'
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/db'
import { panelContext } from '@/lib/store-context'
import { stageWhere } from '@/lib/order-status'
import NoStore from '@/components/painel/NoStore'
import OrdersView from './OrdersView'

export const metadata: Metadata = { title: 'Pedidos' }
export const dynamic = 'force-dynamic'
const PER_PAGE = 50

export default async function PedidosPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { store } = await panelContext()
  if (!store) return <NoStore />
  const sp = await searchParams
  const q = (sp.q || '').trim().slice(0, 100)
  const situacao = (sp.situacao || '').slice(0, 30)
  const pagamento = sp.pagamento === 'PENDING' || sp.pagamento === 'PAID' || sp.pagamento === 'REFUNDED' ? sp.pagamento : ''
  const periodo = sp.periodo === '7' || sp.periodo === '30' || sp.periodo === '90' ? sp.periodo : ''
  const page = Math.max(1, Math.min(1000, Number(sp.pagina) || 1))

  const base: Prisma.OrderWhereInput = { storeId: store.id }
  const where: Prisma.OrderWhereInput = { ...base, ...(stageWhere(situacao) || {}) }
  if (pagamento) where.status = pagamento
  if (periodo) where.createdAt = { gte: new Date(Date.now() - Number(periodo) * 86_400_000) }
  if (q) {
    const n = Number(q.replace(/^#/, ''))
    where.OR = [
      ...(Number.isInteger(n) && n > 0 && n < 2_000_000_000 ? [{ number: n }] : []),
      { customerName: { contains: q, mode: 'insensitive' } },
      { customerEmail: { contains: q, mode: 'insensitive' } },
      { trackingCode: { contains: q.toUpperCase() } },
    ]
  }

  const ml = await prisma.mlConnection.findUnique({ where: { storeId: store.id }, select: { id: true } })
  const mlSales = ml ? await prisma.mlOrder.count({ where: { storeId: store.id, createdAt: { gte: new Date(Date.now() - 30 * 86_400_000) } } }) : null
  const [orders, total, groups] = await Promise.all([
    prisma.order.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * PER_PAGE, take: PER_PAGE, include: { _count: { select: { items: true } } } }),
    prisma.order.count({ where }),
    prisma.order.groupBy({ by: ['status', 'fulfillmentStatus'], where: base, _count: true }),
  ])
  const c = (status: string, f?: string) => groups.filter((g) => g.status === status && (!f || g.fulfillmentStatus === f)).reduce((a, g) => a + g._count, 0)
  const counts = {
    all: groups.reduce((a, g) => a + g._count, 0),
    AGUARDANDO_PAGAMENTO: c('PENDING'), PAGO: c('PAID', 'PENDING'), NO_FORNECEDOR: c('PAID', 'SENT_TO_SUPPLIER'), ENVIADO: c('PAID', 'SHIPPED'),
    ENTREGUE: c('PAID', 'DELIVERED'), CANCELADO: c('CANCELLED'), ESTORNADO: c('REFUNDED'),
  }

  return (
    <OrdersView
      orders={orders.map((o) => ({
        id: o.id, number: o.number, customerName: o.customerName, createdAt: o.createdAt.toISOString(), totalCents: o.totalCents, status: o.status,
        fulfillmentStatus: o.fulfillmentStatus, items: o._count.items, provider: o.paymentProvider, method: o.paymentMethod, trackingCode: o.trackingCode,
      }))}
      counts={counts}
      filters={{ q, situacao, pagamento, periodo }}
      total={total}
      page={page}
      perPage={PER_PAGE}
      mlSales={mlSales}
    />
  )
}
