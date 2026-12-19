import type { Metadata } from 'next'
import Link from 'next/link'
import { prisma } from '@/lib/db'
import { panelContext } from '@/lib/store-context'
import { addDays, revenueByDay, shortDay, today } from '@/lib/stats'
import { formatCents, monthKey, monthStart, nextMonth, timeAgo } from '@/lib/format'
import { orderNo, orderStage, STAGE_LABEL, STAGE_TONE } from '@/lib/order-status'
import { Badge, Card, CardHeader, EmptyState, StatCard } from '@/components/ui'
import { ColumnChart } from '@/components/painel/Charts'
import NoStore from '@/components/painel/NoStore'
import { CopyButton } from '@/components/ui/client'
import { storeUrl } from '@/lib/storefront/links'
import {
  IconBox, IconCash, IconCheckCircle, IconExternal, IconChevronRight, IconCircle, IconImage, IconReceipt, IconTruck, IconTrendUp, IconUsers, IconWallet, IconBag,
} from '@/components/icons'
import { markReviewedAction } from '../produtos/actions'

export const metadata: Metadata = { title: 'Dashboard' }
export const dynamic = 'force-dynamic'

export default async function DashboardPage() {
  const { viewer, store } = await panelContext()
  if (!store) return <NoStore />
  const sid = store.id
  const t = today()
  const todayStart = new Date(`${t}T03:00:00Z`)
  const month = monthKey()
  const mStart = monthStart(month)
  const mEnd = monthStart(nextMonth(month))
  const from = addDays(t, -29)

  const [ordersToday, ordersMonth, paidMonth, activeProducts, totalProducts, customers, toShip, series, latest, supplier, payments, noPhoto, visited] = await Promise.all([
    prisma.order.count({ where: { storeId: sid, createdAt: { gte: todayStart } } }),
    prisma.order.count({ where: { storeId: sid, createdAt: { gte: mStart, lt: mEnd } } }),
    prisma.order.aggregate({ where: { storeId: sid, status: 'PAID', paidAt: { gte: mStart, lt: mEnd } }, _sum: { totalCents: true }, _count: true }),
    prisma.product.count({ where: { storeId: sid, active: true } }),
    prisma.product.count({ where: { storeId: sid } }),
    prisma.customer.count({ where: { storeId: sid } }),
    prisma.order.count({ where: { storeId: sid, status: 'PAID', fulfillmentStatus: 'PENDING' } }),
    revenueByDay(sid, from, t),
    prisma.order.findMany({ where: { storeId: sid }, orderBy: { createdAt: 'desc' }, take: 6 }),
    prisma.supplierConnection.findUnique({ where: { storeId: sid }, select: { status: true, lastSyncAt: true, lastSyncOk: true } }),
    prisma.storePaymentAccount.count({ where: { storeId: sid, active: true } }),
    prisma.product.count({ where: { storeId: sid, active: true, images: { none: {} } } }),
    // "Divulgar a loja" conta como feito quando a vitrine já recebeu visitas ou pedidos.
    prisma.storeEvent.findFirst({ where: { storeId: sid }, select: { id: true } }).then(async (e) => !!e || !!(await prisma.order.findFirst({ where: { storeId: sid, source: 'STOREFRONT' }, select: { id: true } }))),
  ])
  const shopUrl = storeUrl(store)
  const customIssues = await prisma.product.findMany({ where: { storeId: sid, customIssue: { not: null } }, select: { id: true, customIssue: true }, take: 5 })

  const revenue = paidMonth._sum.totalCents ?? 0
  const ticket = paidMonth._count ? Math.round(revenue / paidMonth._count) : 0
  const total30 = series.reduce((a, d) => a + d.cents, 0)
  const hour = Number(new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: 'numeric', hour12: false }).format(new Date()))
  const greeting = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite'

  const steps = [
    { done: supplier?.status === 'CONNECTED', title: 'Conectar o fornecedor', text: 'Entre com o e-mail e a senha do Drop System para trazer os produtos.', href: '/painel/configuracoes/fornecedor' },
    { done: payments > 0, title: 'Configurar o pagamento', text: 'Mercado Pago, InfinitePay ou Asaas para receber dos clientes.', href: '/painel/configuracoes/pagamentos' },
    { done: !!store.productsReviewedAt, title: 'Revisar os produtos', text: 'Confira preços, fotos e quais produtos aparecem na loja.', href: '/painel/produtos' },
    { done: visited, title: 'Divulgar a loja', text: 'Copie o link da loja e mande no WhatsApp e no Instagram.', href: '/painel/configuracoes/loja' },
  ]
  const doneSteps = steps.filter((s) => s.done).length

  const alerts: { tone: 'rose' | 'amber' | 'indigo'; icon: React.ReactNode; title: string; text: string; href: string; cta: string }[] = []
  if (!supplier) alerts.push({ tone: 'amber', icon: <IconTruck className="size-4" />, title: 'Fornecedor não conectado', text: 'Sem o Drop System conectado, os produtos não chegam e os pedidos não seguem sozinhos.', href: '/painel/configuracoes/fornecedor', cta: 'Conectar' })
  else if (supplier.status === 'ERROR') alerts.push({ tone: 'rose', icon: <IconTruck className="size-4" />, title: 'O Drop System recusou o login', text: 'A senha pode ter mudado. Atualize para voltar a sincronizar.', href: '/painel/configuracoes/fornecedor', cta: 'Corrigir' })
  if (!payments) alerts.push({ tone: 'amber', icon: <IconWallet className="size-4" />, title: 'Pagamento não configurado', text: 'Ative pelo menos um meio de pagamento para poder vender.', href: '/painel/configuracoes/pagamentos', cta: 'Configurar' })
  if (noPhoto) alerts.push({ tone: 'indigo', icon: <IconImage className="size-4" />, title: `${noPhoto} ${noPhoto === 1 ? 'produto ativo está' : 'produtos ativos estão'} sem foto`, text: 'Produto sem foto quase não vende. Envie pelo menos uma.', href: '/painel/produtos?foto=sem', cta: 'Ver produtos' })
  for (const c of customIssues) alerts.push({ tone: 'rose', icon: <IconImage className="size-4" />, title: 'Personalizado saiu do ar', text: c.customIssue!, href: `/painel/produtos/${c.id}`, cta: 'Ver' })
  if (toShip) alerts.push({ tone: 'rose', icon: <IconTruck className="size-4" />, title: `${toShip} ${toShip === 1 ? 'pedido pago espera' : 'pedidos pagos esperam'} envio ao fornecedor`, text: 'Mande com 1 clique na página do pedido.', href: '/painel/pedidos?situacao=PAGO', cta: 'Enviar' })
  const toneCls = { rose: 'bg-rose-50 text-rose-600 ring-rose-100', amber: 'bg-amber-50 text-amber-600 ring-amber-100', indigo: 'bg-indigo-50 text-indigo-600 ring-indigo-100' }

  return (
    <div className="space-y-6 subir">
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-slate-900">{greeting}, {viewer.client.name.split(' ')[0]}!</h2>
        <p className="mt-1 text-sm text-slate-500">Resumo da <strong className="font-semibold text-slate-700">{store.name}</strong> — números de hoje e do mês.</p>
      </div>

      {doneSteps < steps.length && (
        <Card className="overflow-hidden">
          <div className="flex flex-col gap-4 border-b border-slate-100 bg-gradient-to-r from-indigo-50/70 via-white to-fuchsia-50/70 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-[15px] font-semibold text-slate-900">Deixe sua loja pronta para vender</h2>
              <p className="mt-0.5 text-xs text-slate-500">{doneSteps} de {steps.length} passos concluídos</p>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 sm:w-48" role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={doneSteps} aria-label="Progresso da configuração">
              <div className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-fuchsia-500 transition-all" style={{ width: `${(doneSteps / steps.length) * 100}%` }} />
            </div>
          </div>
          <ol className="grid divide-y divide-slate-100 md:grid-cols-2 md:divide-x xl:grid-cols-4 xl:divide-y-0">
            {steps.map((s, i) => (
              <li key={s.title}>
                <Link href={s.href} className="group flex h-full items-start gap-3 p-5 transition hover:bg-slate-50">
                  {s.done ? <IconCheckCircle className="mt-0.5 size-6 shrink-0 text-emerald-500" /> : <span className="relative mt-0.5 grid size-6 shrink-0 place-items-center"><IconCircle className="size-6 text-slate-300" /><span className="absolute text-[11px] font-bold text-slate-500">{i + 1}</span></span>}
                  <span className="min-w-0 flex-1">
                    <span className={`block text-sm font-semibold ${s.done ? 'text-slate-500 line-through decoration-slate-300' : 'text-slate-900'}`}>{s.title}</span>
                    <span className="mt-0.5 block text-xs text-slate-500">{s.text}</span>
                  </span>
                  {!s.done && <IconChevronRight className="mt-0.5 size-4 shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-indigo-500" />}
                </Link>
              </li>
            ))}
          </ol>
          {!store.productsReviewedAt && totalProducts > 0 && (
            <form action={markReviewedAction} className="border-t border-slate-100 px-5 py-3 text-right">
              <button className="text-sm font-medium text-indigo-600 hover:text-indigo-800">Já revisei meus produtos ✓</button>
            </form>
          )}
        </Card>
      )}

      <Card className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="text-sm font-medium text-slate-500">Link da sua loja</p>
          <a href={shopUrl} target="_blank" rel="noopener" className="mt-0.5 block truncate font-mono text-[15px] font-semibold text-indigo-700 hover:text-indigo-900">{shopUrl.replace('https://', '')}</a>
        </div>
        <div className="flex shrink-0 gap-2">
          <CopyButton value={shopUrl} label="Copiar link" />
          <a href={shopUrl} target="_blank" rel="noopener" className="inline-flex items-center justify-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 shadow-sm ring-1 ring-inset ring-slate-200 transition hover:bg-slate-50"><IconExternal className="size-4" /> Ver minha loja</a>
        </div>
      </Card>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
        <StatCard label="Pedidos hoje" value={ordersToday} hint={`${ordersMonth} no mês`} icon={<IconReceipt className="size-5" />} tone="indigo" />
        <StatCard label="Faturamento do mês" value={formatCents(revenue)} hint={`${paidMonth._count} ${paidMonth._count === 1 ? 'pedido pago' : 'pedidos pagos'}`} icon={<IconCash className="size-5" />} tone="emerald" />
        <StatCard label="Ticket médio" value={formatCents(ticket)} hint="Valor médio por pedido pago" icon={<IconTrendUp className="size-5" />} tone="violet" />
        <StatCard label="Produtos ativos" value={activeProducts} hint={`${totalProducts} no total`} icon={<IconBox className="size-5" />} tone="sky" />
        <StatCard label="Clientes" value={customers} hint="Cadastrados na loja" icon={<IconUsers className="size-5" />} tone="fuchsia" />
        <StatCard label="Pedidos a enviar" value={toShip} hint={toShip ? 'Pagos, esperando o fornecedor' : 'Nada pendente'} icon={<IconTruck className="size-5" />} tone={toShip ? 'rose' : 'slate'} />
      </div>

      <div className="grid gap-6 xl:grid-cols-3 [&>*]:min-w-0">
        <Card className="xl:col-span-2">
          <CardHeader title="Vendas dos últimos 30 dias" subtitle={`Pedidos pagos por dia · ${formatCents(total30)} no período`} action={<Link href="/painel/relatorios" className="text-sm font-medium text-indigo-600 hover:text-indigo-800">Relatórios</Link>} />
          <div className="p-5">
            <ColumnChart data={series.map((d) => ({ key: d.day, label: shortDay(d.day), tip: `${shortDay(d.day)} · ${d.orders} ${d.orders === 1 ? 'pedido' : 'pedidos'}`, value: d.cents }))} label="Vendas por dia" emptyText="Nenhuma venda nos últimos 30 dias" color="emerald" />
          </div>
        </Card>
        <Card>
          <CardHeader title="Avisos" subtitle="O que precisa da sua atenção" />
          {alerts.length === 0 ? (
            <EmptyState icon={<IconCheckCircle className="size-6" />} title="Tudo certo por aqui" text="Fornecedor conectado, pagamento ativo e nenhum pedido parado." />
          ) : (
            <ul className="divide-y divide-slate-100">
              {alerts.map((a) => (
                <li key={a.title}>
                  <Link href={a.href} className="flex items-start gap-3 px-5 py-3.5 transition hover:bg-slate-50">
                    <span className={`grid size-9 shrink-0 place-items-center rounded-xl ring-1 ${toneCls[a.tone]}`}>{a.icon}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-slate-900">{a.title}</span>
                      <span className="mt-0.5 block text-xs text-slate-500">{a.text}</span>
                    </span>
                    <span className="shrink-0 pt-0.5 text-xs font-semibold text-indigo-600">{a.cta} →</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card>
        <CardHeader title="Últimos pedidos" action={<Link href="/painel/pedidos" className="text-sm font-medium text-indigo-600 hover:text-indigo-800">Ver todos</Link>} />
        {latest.length === 0 ? (
          <EmptyState icon={<IconBag className="size-6" />} title="Nenhum pedido ainda" text="Quando alguém comprar na sua loja, o pedido aparece aqui na hora." />
        ) : (
          <ul className="divide-y divide-slate-100">
            {latest.map((o) => {
              const st = orderStage(o)
              return (
                <li key={o.id}>
                  <Link href={`/painel/pedidos/${o.id}`} className="flex items-center gap-3 px-5 py-3 transition hover:bg-slate-50">
                    <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-500"><IconReceipt className="size-4" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-slate-900">{orderNo(o.number, o.id)} · {o.customerName || 'Cliente'}</span>
                      <span className="block text-xs text-slate-500">{timeAgo(o.createdAt)}</span>
                    </span>
                    <span className="hidden sm:block"><Badge tone={STAGE_TONE[st]}>{STAGE_LABEL[st]}</Badge></span>
                    <span className="w-24 text-right text-sm font-semibold tabular-nums text-slate-900">{formatCents(o.totalCents)}</span>
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </Card>
    </div>
  )
}
