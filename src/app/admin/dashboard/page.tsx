import type { Metadata } from 'next'
import Link from 'next/link'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/db'
import { requireSuperadmin } from '@/lib/auth'
import BarChart from '@/components/admin/BarChart'
import { Avatar, Badge, Card, CardHeader, EmptyState, StatCard } from '@/components/ui'
import {
  IconActivity, IconAlert, IconBan, IconCash, IconClock, IconHourglass, IconPix, IconStore, IconTrendUp, IconUserPlus, IconUsers, IconBag,
} from '@/components/icons'
import { dayKey, formatCents, formatDateOnly, lastMonths, monthKey, monthStart, nextMonth, timeAgo } from '@/lib/format'

export const metadata: Metadata = { title: 'Dashboard' }
export const dynamic = 'force-dynamic'

async function monthlySeries(table: 'Charge' | 'Order', months: string[]) {
  const from = monthStart(months[0])
  const amount = table === 'Charge' ? Prisma.sql`"amountCents"` : Prisma.sql`"totalCents"`
  const rows = await prisma.$queryRaw<{ m: string; cents: bigint }[]>`
    SELECT to_char(("paidAt" AT TIME ZONE 'UTC') AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM') AS m, SUM(${amount})::bigint AS cents
    FROM ${Prisma.raw(`"${table}"`)}
    WHERE status = 'PAID' AND "paidAt" >= (${from}::timestamptz AT TIME ZONE 'UTC')
    GROUP BY 1`
  const map = new Map(rows.map((r) => [r.m, Number(r.cents)]))
  return months.map((month) => ({ month, cents: map.get(month) ?? 0 }))
}

export default async function DashboardPage() {
  const admin = await requireSuperadmin()
  const month = monthKey()
  const start = monthStart(month)
  const end = monthStart(nextMonth(month))
  const today = new Date(`${dayKey()}T00:00:00Z`)
  const months = lastMonths(12)
  const overdueWhere: Prisma.ChargeWhereInput = { OR: [{ status: 'OVERDUE' }, { status: 'PENDING', dueDate: { lt: today } }] }

  const [
    clientCounts, activeStores, mrr, received, open, overdue, overdueClients, storesMonth,
    revenueSeries, storeSeries, overdueList, neverAccessed, pixPending, latestClients, activity,
  ] = await Promise.all([
    prisma.client.groupBy({ by: ['status'], _count: true }),
    prisma.store.count({ where: { status: 'ACTIVE' } }),
    prisma.client.aggregate({ where: { status: 'ACTIVE' }, _sum: { monthlyFeeCents: true } }),
    prisma.charge.aggregate({ where: { status: 'PAID', paidAt: { gte: start, lt: end } }, _sum: { amountCents: true }, _count: true }),
    prisma.charge.aggregate({ where: { status: 'PENDING', dueDate: { gte: today } }, _sum: { amountCents: true }, _count: true }),
    prisma.charge.aggregate({ where: overdueWhere, _sum: { amountCents: true } }),
    prisma.charge.groupBy({ by: ['clientId'], where: overdueWhere }),
    prisma.order.aggregate({ where: { status: 'PAID', paidAt: { gte: start, lt: end } }, _sum: { totalCents: true }, _count: true }),
    monthlySeries('Charge', months),
    monthlySeries('Order', months),
    prisma.charge.findMany({ where: overdueWhere, orderBy: { dueDate: 'asc' }, take: 5, include: { client: { select: { name: true } } } }),
    prisma.client.findMany({ where: { lastAccessAt: null, status: 'ACTIVE' }, orderBy: { createdAt: 'asc' }, take: 5, select: { id: true, name: true, createdAt: true } }),
    prisma.client.findMany({ where: { pixAuthorizationStatus: 'CREATED' }, orderBy: { updatedAt: 'asc' }, take: 5, select: { id: true, name: true, monthlyFeeCents: true } }),
    prisma.client.findMany({ orderBy: { createdAt: 'desc' }, take: 5, select: { id: true, name: true, email: true, status: true, monthlyFeeCents: true, createdAt: true } }),
    prisma.auditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 8 }),
  ])

  const byStatus = Object.fromEntries(clientCounts.map((c) => [c.status, c._count])) as Record<string, number>
  const activeClients = byStatus.ACTIVE || 0
  const blockedClients = byStatus.BLOCKED || 0
  const attentionCount = overdueList.length + neverAccessed.length + pixPending.length
  const yearRevenue = revenueSeries.reduce((a, d) => a + d.cents, 0)
  const yearStores = storeSeries.reduce((a, d) => a + d.cents, 0)
  const hour = Number(new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: 'numeric', hour12: false }).format(new Date()))
  const greeting = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite'

  return (
    <div className="space-y-6 subir">
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-slate-900">{greeting}, {admin.name.split(' ')[0]}!</h2>
        <p className="mt-1 text-sm text-slate-500">Um resumo de clientes, mensalidades e lojas.</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Clientes ativos" value={activeClients} hint={<span className="inline-flex items-center gap-1"><IconBan className="size-3.5" /> {blockedClients} {blockedClients === 1 ? 'bloqueado' : 'bloqueados'}</span>} icon={<IconUsers className="size-5" />} tone="indigo" />
        <StatCard label="MRR" value={formatCents(mrr._sum.monthlyFeeCents ?? 0)} hint="Soma das mensalidades ativas" icon={<IconTrendUp className="size-5" />} tone="violet" />
        <StatCard label="Recebido no mês" value={formatCents(received._sum.amountCents ?? 0)} hint={`${received._count} ${received._count === 1 ? 'pagamento' : 'pagamentos'}`} icon={<IconCash className="size-5" />} tone="emerald" />
        <StatCard label="Em aberto" value={formatCents(open._sum.amountCents ?? 0)} hint={`${open._count} a vencer`} icon={<IconHourglass className="size-5" />} tone="amber" />
        <StatCard label="Vencido" value={formatCents(overdue._sum.amountCents ?? 0)} hint={`${overdueClients.length} ${overdueClients.length === 1 ? 'inadimplente' : 'inadimplentes'}`} icon={<IconAlert className="size-5" />} tone="rose" />
        <StatCard label="Lojas ativas" value={activeStores} hint="Em funcionamento" icon={<IconStore className="size-5" />} tone="sky" />
        <StatCard label="Faturamento das lojas no mês" value={formatCents(storesMonth._sum.totalCents ?? 0)} hint={`${storesMonth._count} ${storesMonth._count === 1 ? 'pedido pago' : 'pedidos pagos'}`} icon={<IconBag className="size-5" />} tone="fuchsia" />
        <StatCard label="Precisa de atenção" value={attentionCount} hint={attentionCount ? 'Veja a lista abaixo' : 'Tudo em dia'} icon={<IconClock className="size-5" />} tone="slate" />
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Mensalidades recebidas" subtitle={`Últimos 12 meses · ${formatCents(yearRevenue)} no período`} />
          <div className="p-5"><BarChart data={revenueSeries} label="Mensalidades recebidas por mês" emptyText="Nenhuma mensalidade recebida ainda" /></div>
        </Card>
        <Card>
          <CardHeader title="Faturamento das lojas" subtitle={`Pedidos pagos nos últimos 12 meses · ${formatCents(yearStores)}`} />
          <div className="p-5"><BarChart data={storeSeries} label="Faturamento das lojas por mês" emptyText="As lojas ainda não tiveram vendas" color="emerald" /></div>
        </Card>
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Precisa de atenção" subtitle="Cobranças vencidas, clientes que nunca entraram e Pix Automático sem autorização" />
          {attentionCount === 0 ? (
            <EmptyState icon={<IconActivity className="size-6" />} title="Tudo em dia por aqui" text="Nenhuma cobrança vencida, todo mundo já acessou e não há autorização de Pix Automático pendente." />
          ) : (
            <ul className="divide-y divide-slate-100">
              {overdueList.map((c) => (
                <li key={c.id}>
                  <Link href="/admin/financeiro?situacao=VENCIDO" className="flex items-center gap-3 px-5 py-3 transition hover:bg-slate-50">
                    <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-rose-50 text-rose-600 ring-1 ring-rose-100"><IconAlert className="size-4" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-slate-900">{c.client.name}</span>
                      <span className="block text-xs text-slate-500">Mensalidade vencida em {formatDateOnly(c.dueDate)}</span>
                    </span>
                    <span className="text-sm font-semibold tabular-nums text-rose-600">{formatCents(c.amountCents)}</span>
                  </Link>
                </li>
              ))}
              {pixPending.map((c) => (
                <li key={c.id}>
                  <Link href="/admin/financeiro" className="flex items-center gap-3 px-5 py-3 transition hover:bg-slate-50">
                    <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-indigo-50 text-indigo-600 ring-1 ring-indigo-100"><IconPix className="size-4" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-slate-900">{c.name}</span>
                      <span className="block text-xs text-slate-500">Pix Automático aguardando autorização do cliente</span>
                    </span>
                    <Badge tone="indigo">Enviar Pix</Badge>
                  </Link>
                </li>
              ))}
              {neverAccessed.map((c) => (
                <li key={c.id}>
                  <Link href="/admin/clientes" className="flex items-center gap-3 px-5 py-3 transition hover:bg-slate-50">
                    <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-amber-50 text-amber-600 ring-1 ring-amber-100"><IconClock className="size-4" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-slate-900">{c.name}</span>
                      <span className="block text-xs text-slate-500">Nunca acessou o painel · cadastrado {timeAgo(c.createdAt)}</span>
                    </span>
                    <Badge tone="amber">Sem acesso</Badge>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader title="Últimos clientes" action={<Link href="/admin/clientes" className="text-sm font-medium text-indigo-600 hover:text-indigo-800">Ver todos</Link>} />
          {latestClients.length === 0 ? (
            <EmptyState icon={<IconUserPlus className="size-6" />} title="Nenhum cliente ainda" text="Os lojistas cadastrados aparecem aqui." action={<Link href="/admin/clientes" className="text-sm font-semibold text-indigo-600 hover:text-indigo-800">Cadastrar cliente →</Link>} />
          ) : (
            <ul className="divide-y divide-slate-100">
              {latestClients.map((c) => (
                <li key={c.id} className="flex items-center gap-3 px-5 py-3">
                  <Avatar name={c.name} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-slate-900">{c.name}</span>
                    <span className="block truncate text-xs text-slate-500">{timeAgo(c.createdAt)} · {formatCents(c.monthlyFeeCents)}/mês</span>
                  </span>
                  {c.status === 'ACTIVE' ? <Badge tone="green">Ativo</Badge> : <Badge tone="red">Bloqueado</Badge>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card>
        <CardHeader title="Atividade recente" subtitle="Registro de auditoria: acessos, bloqueios, edições, suporte e configurações" />
        {activity.length === 0 ? (
          <EmptyState icon={<IconActivity className="size-6" />} title="Nada registrado ainda" text="Cada ação importante (cadastros, bloqueios, acessos de suporte, pagamentos) aparece aqui." />
        ) : (
          <ol className="relative px-5 py-4">
            {activity.map((a, i) => (
              <li key={a.id} className="relative flex gap-4 pb-5 last:pb-0">
                {i < activity.length - 1 && <span className="absolute left-[15px] top-8 h-[calc(100%-1.5rem)] w-px bg-slate-200" aria-hidden />}
                <span className={`grid size-8 shrink-0 place-items-center rounded-full ring-4 ring-white ${a.actorType === 'SYSTEM' ? 'bg-emerald-50 text-emerald-600' : a.actorType === 'CLIENT' ? 'bg-sky-50 text-sky-600' : 'bg-indigo-50 text-indigo-600'}`}>
                  {a.actorType === 'SYSTEM' ? <IconCash className="size-4" /> : a.actorType === 'CLIENT' ? <IconUsers className="size-4" /> : <IconActivity className="size-4" />}
                </span>
                <div className="min-w-0 flex-1 pt-1">
                  <p className="text-sm text-slate-800">{a.summary}</p>
                  <p className="mt-0.5 text-xs text-slate-500">{a.actorName || (a.actorType === 'SYSTEM' ? 'Sistema' : '—')} · {timeAgo(a.createdAt)}{a.ip && a.actorType !== 'SYSTEM' ? ` · IP ${a.ip}` : ''}</p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </Card>
    </div>
  )
}
