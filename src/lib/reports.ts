import 'server-only'
import { prisma } from './db'
import { dayKey } from './format'
import { addDays, dayStart } from './stats'
import { orderStage, STAGE_LABEL, type Stage } from './order-status'
import { groupDaily, rate, resolvePeriod } from './report-utils'

const TZ = 'America/Sao_Paulo'
const local = (col: string) => `((${col} AT TIME ZONE 'UTC') AT TIME ZONE '${TZ}')`

/** Todos os números do relatório de uma loja num período. Tudo filtrado por storeId. */
export async function buildReport(storeId: string, periodKey: string | undefined) {
  const period = resolvePeriod(periodKey, dayKey())
  const start = dayStart(period.from)
  const end = dayStart(addDays(period.to, 1))

  const [daily, created, topSold, views, carts, visitors, methods, hours, weekdays, paidCustomers] = await Promise.all([
    prisma.$queryRawUnsafe<{ d: string; cents: bigint; n: bigint }[]>(
      `SELECT to_char(${local('"paidAt"')}, 'YYYY-MM-DD') d, SUM("totalCents")::bigint cents, COUNT(*)::bigint n
       FROM "Order" WHERE "storeId" = $1 AND status = 'PAID' AND "paidAt" >= ($2::timestamptz AT TIME ZONE 'UTC') AND "paidAt" < ($3::timestamptz AT TIME ZONE 'UTC') GROUP BY 1`, storeId, start, end),
    prisma.order.findMany({ where: { storeId, createdAt: { gte: start, lt: end } }, select: { status: true, fulfillmentStatus: true } }),
    prisma.$queryRawUnsafe<{ id: string | null; title: string; qty: bigint; cents: bigint; orders: bigint }[]>(
      `SELECT i."productId" id, MAX(i.title) title, SUM(i.quantity)::bigint qty, SUM(i."totalCents")::bigint cents, COUNT(DISTINCT i."orderId")::bigint orders
       FROM "OrderItem" i JOIN "Order" o ON o.id = i."orderId"
       WHERE o."storeId" = $1 AND o.status = 'PAID' AND o."paidAt" >= ($2::timestamptz AT TIME ZONE 'UTC') AND o."paidAt" < ($3::timestamptz AT TIME ZONE 'UTC')
       GROUP BY COALESCE(i."productId", i.title), i."productId" ORDER BY cents DESC LIMIT 50`, storeId, start, end),
    prisma.storeEvent.groupBy({ by: ['productId'], where: { storeId, type: 'VIEW', createdAt: { gte: start, lt: end }, productId: { not: null } }, _count: true, orderBy: { _count: { productId: 'desc' } }, take: 50 }),
    prisma.storeEvent.groupBy({ by: ['productId'], where: { storeId, type: 'ADD_TO_CART', createdAt: { gte: start, lt: end }, productId: { not: null } }, _count: true }),
    prisma.$queryRawUnsafe<{ n: bigint; total: bigint }[]>(
      `SELECT COUNT(DISTINCT "visitorHash")::bigint n, COUNT(*)::bigint total FROM "StoreEvent" WHERE "storeId" = $1 AND "createdAt" >= ($2::timestamptz AT TIME ZONE 'UTC') AND "createdAt" < ($3::timestamptz AT TIME ZONE 'UTC')`, storeId, start, end),
    prisma.order.groupBy({ by: ['paymentMethod', 'paymentProvider'], where: { storeId, status: 'PAID', paidAt: { gte: start, lt: end } }, _count: true, _sum: { totalCents: true } }),
    prisma.$queryRawUnsafe<{ h: number; n: bigint }[]>(
      `SELECT EXTRACT(HOUR FROM ${local('"createdAt"')})::int h, COUNT(*)::bigint n FROM "Order" WHERE "storeId" = $1 AND "createdAt" >= ($2::timestamptz AT TIME ZONE 'UTC') AND "createdAt" < ($3::timestamptz AT TIME ZONE 'UTC') GROUP BY 1`, storeId, start, end),
    prisma.$queryRawUnsafe<{ w: number; n: bigint }[]>(
      `SELECT EXTRACT(ISODOW FROM ${local('"createdAt"')})::int w, COUNT(*)::bigint n FROM "Order" WHERE "storeId" = $1 AND "createdAt" >= ($2::timestamptz AT TIME ZONE 'UTC') AND "createdAt" < ($3::timestamptz AT TIME ZONE 'UTC') GROUP BY 1`, storeId, start, end),
    // Primeira compra paga de cada cliente que comprou no período → novo (primeira dentro do período) ou recorrente.
    prisma.$queryRawUnsafe<{ customer: string; first: Date; n: bigint }[]>(
      `SELECT o."customerId" customer, (SELECT MIN(x."paidAt") FROM "Order" x WHERE x."customerId" = o."customerId" AND x."storeId" = $1 AND x.status = 'PAID') first, COUNT(*)::bigint n
       FROM "Order" o WHERE o."storeId" = $1 AND o.status = 'PAID' AND o."paidAt" >= ($2::timestamptz AT TIME ZONE 'UTC') AND o."paidAt" < ($3::timestamptz AT TIME ZONE 'UTC') AND o."customerId" IS NOT NULL GROUP BY o."customerId"`, storeId, start, end),
  ])

  const dailyRows = daily.map((r) => ({ day: r.d, cents: Number(r.cents), n: Number(r.n) }))
  const revenue = dailyRows.reduce((a, r) => a + r.cents, 0)
  const paidOrders = dailyRows.reduce((a, r) => a + r.n, 0)
  const revenueSeries = groupDaily(dailyRows.map((r) => ({ day: r.day, value: r.cents })), period.from, period.to, period.granularity)
  const ordersSeries = groupDaily(dailyRows.map((r) => ({ day: r.day, value: r.n })), period.from, period.to, period.granularity)

  const byStage = new Map<Stage, number>()
  for (const o of created) {
    const s = orderStage(o)
    byStage.set(s, (byStage.get(s) ?? 0) + 1)
  }

  // Produtos: nomes para os mais vistos + vendidos por produto (para a conversão).
  const viewIds = views.map((v) => v.productId!).filter(Boolean)
  const names = viewIds.length ? await prisma.product.findMany({ where: { storeId, id: { in: viewIds } }, select: { id: true, title: true } }) : []
  const nameMap = new Map(names.map((n) => [n.id, n.title]))
  const cartMap = new Map(carts.map((c) => [c.productId!, c._count]))
  const soldMap = new Map(topSold.filter((t) => t.id).map((t) => [t.id!, { qty: Number(t.qty), orders: Number(t.orders) }]))
  const mostViewed = views.map((v) => {
    const sold = soldMap.get(v.productId!)
    return { id: v.productId!, title: nameMap.get(v.productId!) ?? 'Produto removido', views: v._count, carts: cartMap.get(v.productId!) ?? 0, orders: sold?.orders ?? 0, conversion: rate(sold?.orders ?? 0, v._count) }
  })
  const totalViews = views.reduce((a, v) => a + v._count, 0)
  const uniqueVisitors = Number(visitors[0]?.n ?? 0)

  let newC = 0, recurring = 0
  for (const c of paidCustomers) {
    if (c.first && c.first >= start) {
      newC++
      if (Number(c.n) > 1) recurring++ // comprou de novo dentro do período
    } else recurring++
  }

  return {
    period,
    totals: {
      revenue, paidOrders, ticket: paidOrders ? Math.round(revenue / paidOrders) : 0, createdOrders: created.length,
      views: totalViews, uniqueVisitors, conversion: rate(paidOrders, uniqueVisitors), events: Number(visitors[0]?.total ?? 0),
    },
    revenueSeries, ordersSeries,
    byStage: (['AGUARDANDO_PAGAMENTO', 'PAGO', 'NO_FORNECEDOR', 'ENVIADO', 'ENTREGUE', 'CANCELADO', 'ESTORNADO'] as Stage[]).map((s) => ({ stage: s, label: STAGE_LABEL[s], count: byStage.get(s) ?? 0 })),
    topSold: topSold.map((t) => ({ id: t.id, title: t.title, qty: Number(t.qty), cents: Number(t.cents) })),
    mostViewed,
    customers: { buyers: paidCustomers.length, new: newC, recurring },
    methods: methods.map((m) => ({ method: m.paymentMethod, provider: m.paymentProvider, count: m._count, cents: m._sum.totalCents ?? 0 })).sort((a, b) => b.cents - a.cents),
    hours: Array.from({ length: 24 }, (_, h) => ({ h, n: Number(hours.find((x) => x.h === h)?.n ?? 0) })),
    weekdays: [1, 2, 3, 4, 5, 6, 7].map((w) => ({ w, n: Number(weekdays.find((x) => x.w === w)?.n ?? 0) })),
  }
}

export type Report = Awaited<ReturnType<typeof buildReport>>
