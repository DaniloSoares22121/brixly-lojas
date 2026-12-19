import type { Metadata } from 'next'
import Link from 'next/link'
import { panelContext } from '@/lib/store-context'
import { buildReport } from '@/lib/reports'
import { bucketLabel, PERIODS } from '@/lib/report-utils'
import { formatCents } from '@/lib/format'
import { methodLabel, STAGE_TONE } from '@/lib/order-status'
import { PROVIDER_LABEL } from '@/lib/payments/types'
import { Card, CardHeader, StatCard, btnSecondary } from '@/components/ui'
import { BarList, ColumnChart } from '@/components/painel/Charts'
import NoStore from '@/components/painel/NoStore'
import { IconCash, IconDownload, IconEye, IconReceipt, IconTrendUp, IconUsers } from '@/components/icons'

export const metadata: Metadata = { title: 'Relatórios' }
export const dynamic = 'force-dynamic'

function Explain({ children }: { children: React.ReactNode }) {
  return <p className="border-t border-slate-100 bg-slate-50/60 px-5 py-3 text-xs leading-relaxed text-slate-500"><strong className="font-semibold text-slate-600">O que isso quer dizer: </strong>{children}</p>
}

const WEEK = ['', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom']
const pct = (v: number | null) => (v == null ? '—' : `${v.toLocaleString('pt-BR')}%`)

export default async function RelatoriosPage({ searchParams }: { searchParams: Promise<{ periodo?: string }> }) {
  const { store } = await panelContext()
  if (!store) return <NoStore />
  const sp = await searchParams
  const r = await buildReport(store.id, sp.periodo)
  const { period, totals } = r
  const g = period.granularity
  const gWord = g === 'day' ? 'dia' : g === 'week' ? 'semana' : 'mês'
  const noTracking = totals.events === 0
  const peakHour = r.hours.reduce((a, b) => (b.n > a.n ? b : a), r.hours[0])
  const peakDay = r.weekdays.reduce((a, b) => (b.n > a.n ? b : a), r.weekdays[0])
  const csv = (tipo: string) => `/painel/relatorios/exportar?periodo=${period.key}&tipo=${tipo}`

  return (
    <div className="space-y-6 subir">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <nav className="flex gap-1 overflow-x-auto rounded-xl bg-slate-100 p-1" aria-label="Período">
          {PERIODS.map((p) => (
            <Link key={p.key} href={`/painel/relatorios?periodo=${p.key}`} aria-current={p.key === period.key ? 'page' : undefined} scroll={false}
              className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition ${p.key === period.key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>{p.label}</Link>
          ))}
        </nav>
        <a href={csv('vendas')} className={btnSecondary}><IconDownload className="size-4" /> Exportar vendas (CSV)</a>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Faturamento" value={formatCents(totals.revenue)} hint={`${totals.paidOrders} ${totals.paidOrders === 1 ? 'pedido pago' : 'pedidos pagos'}`} icon={<IconCash className="size-5" />} tone="emerald" />
        <StatCard label="Ticket médio" value={formatCents(totals.ticket)} hint="Quanto cada pedido pago rende, em média" icon={<IconTrendUp className="size-5" />} tone="violet" />
        <StatCard label="Pedidos feitos" value={totals.createdOrders} hint="Pagos ou não, no período" icon={<IconReceipt className="size-5" />} tone="indigo" />
        <StatCard label="Taxa de conversão" value={noTracking ? '—' : pct(totals.conversion)} hint={noTracking ? 'Aparece quando a loja estiver no ar' : `${totals.uniqueVisitors} visitantes → ${totals.paidOrders} compras`} icon={<IconEye className="size-5" />} tone="amber" />
      </div>

      <Card>
        <CardHeader title={`Vendas por ${gWord}`} subtitle={`${period.label} · faturamento de pedidos pagos`} />
        <div className="p-5"><ColumnChart data={r.revenueSeries.map((d) => ({ key: d.bucket, label: bucketLabel(d.bucket, g), tip: `${g === 'week' ? 'Semana de ' : ''}${bucketLabel(d.bucket, g)}`, value: d.value }))} label="Faturamento por período" emptyText="Nenhuma venda paga no período" color="emerald" /></div>
        <Explain>cada barra é o dinheiro dos pedidos pagos naquele {gWord}. Barras mais altas = dias melhores. Use para ver se as vendas estão crescendo e quais {g === 'day' ? 'dias' : 'períodos'} vendem mais.</Explain>
      </Card>

      <div className="grid gap-6 xl:grid-cols-2 [&>*]:min-w-0">
        <Card>
          <CardHeader title={`Pedidos pagos por ${gWord}`} />
          <div className="p-5"><ColumnChart data={r.ordersSeries.map((d) => ({ key: d.bucket, label: bucketLabel(d.bucket, g), value: d.value }))} label="Pedidos pagos por período" emptyText="Nenhum pedido pago no período" format="int" color="indigo" height="h-44" /></div>
          <Explain>quantos pedidos foram pagos. Se o faturamento sobe mas os pedidos não, cada cliente está gastando mais (ticket maior).</Explain>
        </Card>
        <Card>
          <CardHeader title="Pedidos por situação" subtitle="Pedidos feitos no período, onde estão agora" />
          <BarList rows={r.byStage.filter((s) => s.count > 0).map((s) => ({ key: s.stage, label: <span className="inline-flex items-center gap-2"><span className={`size-2 rounded-full ${{ green: 'bg-emerald-500', red: 'bg-rose-500', amber: 'bg-amber-500', slate: 'bg-slate-400', indigo: 'bg-indigo-500', violet: 'bg-violet-500' }[STAGE_TONE[s.stage]]}`} />{s.label}</span>, value: s.count }))} emptyText="Nenhum pedido no período" color="slate" />
          <Explain>muitos “aguardando pagamento” podem indicar problema no checkout; “pago” parado há dias precisa ir para o fornecedor.</Explain>
        </Card>
      </div>

      <div className="grid gap-6 xl:grid-cols-2 [&>*]:min-w-0">
        <Card>
          <CardHeader title="Produtos mais vendidos" subtitle="Por faturamento no período" action={<a href={csv('produtos')} className="text-sm font-medium text-indigo-600 hover:text-indigo-800">CSV</a>} />
          <BarList rows={r.topSold.slice(0, 10).map((p) => ({ key: p.id || p.title, label: p.id ? <Link href={`/painel/produtos/${p.id}`} className="hover:text-indigo-700">{p.title}</Link> : p.title, value: p.cents, extra: `${p.qty} un.` }))} format="money" color="emerald" emptyText="Nenhum produto vendido no período" />
          <Explain>os produtos que mais trazem dinheiro. Garanta que eles tenham boas fotos e nunca fiquem desativados.</Explain>
        </Card>
        <Card>
          <CardHeader title="Produtos mais clicados" subtitle="Visualizações na loja e conversão em venda" action={<a href={csv('clicados')} className="text-sm font-medium text-indigo-600 hover:text-indigo-800">CSV</a>} />
          {noTracking ? (
            <div className="px-5 py-10 text-center">
              <IconEye className="mx-auto size-8 text-slate-300" />
              <p className="mt-3 text-sm font-semibold text-slate-700">Ainda sem cliques registrados</p>
              <p className="mx-auto mt-1 max-w-sm text-sm text-slate-500">Quando a vitrine da sua loja estiver no ar, cada produto aberto é contado aqui (sem robôs e sem contar a mesma pessoa várias vezes).</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50/60 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <tr><th scope="col" className="px-5 py-2.5">Produto</th><th scope="col" className="px-3 py-2.5 text-right">Visitas</th><th scope="col" className="hidden px-3 py-2.5 text-right 2xl:table-cell">Carrinho</th><th scope="col" className="px-3 py-2.5 text-right">Vendas</th><th scope="col" className="px-5 py-2.5 text-right">Conversão</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {r.mostViewed.slice(0, 10).map((p) => (
                    <tr key={p.id}>
                      <td className="max-w-[11rem] truncate px-5 py-2.5 font-medium text-slate-800 sm:max-w-[14rem]"><Link href={`/painel/produtos/${p.id}`} className="hover:text-indigo-700">{p.title}</Link></td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{p.views}</td>
                      <td className="hidden px-3 py-2.5 text-right tabular-nums text-slate-600 2xl:table-cell">{p.carts}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-slate-600">{p.orders}</td>
                      <td className={`px-5 py-2.5 text-right font-semibold tabular-nums ${(p.conversion ?? 0) >= 2 ? 'text-emerald-600' : 'text-slate-700'}`}>{pct(p.conversion)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Explain>conversão = de cada 100 pessoas que abriram o produto, quantas compraram. Muito clique e pouca venda costuma ser preço alto, foto ruim ou falta de tamanho.</Explain>
        </Card>
      </div>

      <div className="grid gap-6 xl:grid-cols-3 [&>*]:min-w-0">
        <Card>
          <CardHeader title="Clientes novos x recorrentes" subtitle={`${r.customers.buyers} ${r.customers.buyers === 1 ? 'cliente comprou' : 'clientes compraram'}`} action={<a href={csv('clientes')} className="text-sm font-medium text-indigo-600 hover:text-indigo-800">CSV</a>} />
          {r.customers.buyers === 0 ? <p className="px-5 py-10 text-center text-sm text-slate-500">Ninguém comprou no período.</p> : (
            <div className="p-5">
              <div className="flex h-4 overflow-hidden rounded-full bg-slate-100" role="img" aria-label={`${r.customers.new} novos e ${r.customers.recurring} recorrentes`}>
                <div className="bg-sky-500" style={{ width: `${(r.customers.new / Math.max(1, r.customers.new + r.customers.recurring)) * 100}%` }} />
                <div className="bg-fuchsia-500" style={{ width: `${(r.customers.recurring / Math.max(1, r.customers.new + r.customers.recurring)) * 100}%` }} />
              </div>
              <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-xl bg-sky-50 p-3 ring-1 ring-sky-100"><dt className="flex items-center gap-1.5 text-xs font-medium text-sky-700"><span className="size-2 rounded-full bg-sky-500" />Novos</dt><dd className="mt-1 text-xl font-bold tabular-nums">{r.customers.new}</dd></div>
                <div className="rounded-xl bg-fuchsia-50 p-3 ring-1 ring-fuchsia-100"><dt className="flex items-center gap-1.5 text-xs font-medium text-fuchsia-700"><span className="size-2 rounded-full bg-fuchsia-500" />Voltaram a comprar</dt><dd className="mt-1 text-xl font-bold tabular-nums">{r.customers.recurring}</dd></div>
              </dl>
            </div>
          )}
          <Explain>novos = primeira compra na loja. Recorrentes = já tinham comprado antes. Cliente que volta é sinal de loja confiável.</Explain>
        </Card>
        <Card>
          <CardHeader title="Meios de pagamento" subtitle="Pedidos pagos no período" />
          <BarList rows={r.methods.map((m) => ({ key: `${m.provider}-${m.method}`, label: `${methodLabel(m.method)}${m.provider ? ` · ${PROVIDER_LABEL[m.provider]}` : ''}`, value: m.cents, extra: `${m.count} ped.` }))} format="money" color="violet" emptyText="Nenhum pagamento no período" />
          <Explain>como seus clientes preferem pagar. Pix costuma ter a menor taxa.</Explain>
        </Card>
        <Card>
          <CardHeader title="Horários de pico" subtitle={totals.createdOrders ? `Mais pedidos às ${peakHour.h}h · ${WEEK[peakDay.w]}` : 'Pedidos por hora do dia'} />
          <div className="p-5">
            <ColumnChart data={r.hours.map((h) => ({ key: String(h.h), label: `${h.h}h`, tip: `${h.h}h–${h.h + 1}h`, value: h.n }))} label="Pedidos por hora do dia" emptyText="Sem pedidos no período" format="int" color="amber" height="h-36" labelEvery={6} />
            <div className="mt-4 grid grid-cols-7 gap-1 text-center" aria-label="Pedidos por dia da semana">
              {r.weekdays.map((w) => {
                const max = Math.max(1, ...r.weekdays.map((x) => x.n))
                return (
                  <div key={w.w} className="rounded-lg py-2 text-xs" style={{ background: `rgba(245, 158, 11, ${0.08 + (w.n / max) * 0.6})` }} title={`${WEEK[w.w]}: ${w.n} pedidos`}>
                    <span className="block font-semibold text-slate-800">{WEEK[w.w]}</span><span className="tabular-nums text-slate-600">{w.n}</span>
                  </div>
                )
              })}
            </div>
          </div>
          <Explain>a que horas e em que dias as pessoas mais compram (horário de Brasília). Bom momento para postar nas redes e responder rápido.</Explain>
        </Card>
      </div>
      <p className="flex items-center justify-center gap-2 text-center text-xs text-slate-400"><IconUsers className="size-3.5" /> Números da loja {store.name}, de {period.from.split('-').reverse().join('/')} a {period.to.split('-').reverse().join('/')} (horário de Brasília).</p>
    </div>
  )
}
