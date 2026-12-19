// Exporta os relatórios em CSV (Excel em português). Exige sessão do lojista (ou suporte) e usa a loja atual.
import { prisma } from '@/lib/db'
import { panelContext } from '@/lib/store-context'
import { buildReport } from '@/lib/reports'
import { csvMoney, toCsv } from '@/lib/report-utils'
import { formatDateTime } from '@/lib/format'
import { methodLabel, orderNo, orderStage, STAGE_LABEL } from '@/lib/order-status'
import { PROVIDER_LABEL } from '@/lib/payments/types'
import { addDays, dayStart } from '@/lib/stats'

export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  const { store } = await panelContext()
  if (!store) return new Response('Sem loja', { status: 404 })
  const url = new URL(req.url)
  const tipo = url.searchParams.get('tipo') || 'vendas'
  const r = await buildReport(store.id, url.searchParams.get('periodo') || undefined)
  let body: string
  if (tipo === 'produtos') {
    body = toCsv(['Produto', 'Unidades vendidas', 'Faturamento (R$)'], r.topSold.map((p) => [p.title, p.qty, csvMoney(p.cents)]))
  } else if (tipo === 'clicados') {
    body = toCsv(['Produto', 'Visualizações', 'Adicionou ao carrinho', 'Pedidos', 'Conversão (%)'], r.mostViewed.map((p) => [p.title, p.views, p.carts, p.orders, p.conversion == null ? '' : String(p.conversion).replace('.', ',')]))
  } else if (tipo === 'clientes') {
    const rows = await prisma.$queryRawUnsafe<{ name: string; email: string | null; whatsapp: string | null; city: string | null; n: bigint; cents: bigint }[]>(
      `SELECT c.name, c.email, c.whatsapp, c.city, COUNT(o.id)::bigint n, SUM(o."totalCents")::bigint cents
       FROM "Order" o JOIN "Customer" c ON c.id = o."customerId"
       WHERE o."storeId" = $1 AND o.status = 'PAID' AND o."paidAt" >= ($2::timestamptz AT TIME ZONE 'UTC') AND o."paidAt" < ($3::timestamptz AT TIME ZONE 'UTC') GROUP BY c.id ORDER BY cents DESC`,
      store.id, dayStart(r.period.from), dayStart(addDays(r.period.to, 1)))
    body = toCsv(['Cliente', 'E-mail', 'WhatsApp', 'Cidade', 'Pedidos pagos', 'Total (R$)'], rows.map((c) => [c.name, c.email, c.whatsapp, c.city, Number(c.n), csvMoney(Number(c.cents))]))
  } else {
    const orders = await prisma.order.findMany({
      where: { storeId: store.id, createdAt: { gte: dayStart(r.period.from), lt: dayStart(addDays(r.period.to, 1)) } },
      orderBy: { createdAt: 'asc' }, take: 20_000,
    })
    body = toCsv(['Pedido', 'Data', 'Cliente', 'E-mail', 'Total (R$)', 'Pagamento', 'Meio', 'Forma', 'Situação', 'Rastreio'], orders.map((o) => [
      orderNo(o.number, o.id), formatDateTime(o.createdAt), o.customerName, o.customerEmail, csvMoney(o.totalCents), o.status === 'PAID' ? 'Pago' : o.status === 'PENDING' ? 'Pendente' : o.status === 'REFUNDED' ? 'Estornado' : 'Cancelado',
      o.paymentProvider ? PROVIDER_LABEL[o.paymentProvider] : '', o.paymentMethod ? methodLabel(o.paymentMethod) : '', STAGE_LABEL[orderStage(o)], o.trackingCode,
    ]))
  }
  const name = `${store.slug}-${tipo}-${r.period.from}_a_${r.period.to}.csv`
  return new Response(body, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' } })
}
