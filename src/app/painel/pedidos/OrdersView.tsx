'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { ActionsMenu, ConfirmDialog, Dialog, useToast } from '@/components/ui/client'
import { btnPrimary, btnSecondary, inputBase } from '@/components/ui'
import { IconEye, IconTruck as IconTruck2, IconX, IconCheck } from '@/components/icons'
import { cancelOrderAction, markShippedAction, sendToSupplierAction } from './actions'
import FilterBar from '@/components/admin/FilterBar'
import Pagination from '@/components/painel/Pagination'
import { Badge, Card, EmptyState } from '@/components/ui'
import { IconBag, IconReceipt, IconTruck } from '@/components/icons'
import { formatCents, formatDateTime } from '@/lib/format'
import { methodLabel, orderNo, orderStage, PAYMENT_LABEL, PAYMENT_TONE, STAGE_LABEL, STAGE_TONE, type Stage } from '@/lib/order-status'
import { PROVIDER_LABEL, type ProviderId } from '@/lib/payments/types'

type Row = {
  id: string; number: number | null; customerName: string | null; createdAt: string; totalCents: number; status: string; fulfillmentStatus: string
  items: number; provider: string | null; method: string | null; trackingCode: string | null
}

const TABS: (Stage | '')[] = ['', 'AGUARDANDO_PAGAMENTO', 'PAGO', 'NO_FORNECEDOR', 'ENVIADO', 'ENTREGUE', 'CANCELADO', 'ESTORNADO']

export default function OrdersView({ orders, counts, filters, total, page, perPage, mlSales = null }: {
  orders: Row[]; counts: Record<string, number>; filters: { q: string; situacao: string; pagamento: string; periodo: string }; total: number; page: number; perPage: number
  /** null = sem Mercado Livre conectado */
  mlSales?: number | null
}) {
  const filtered = !!(filters.q || filters.situacao || filters.pagamento || filters.periodo)
  const toast = useToast()
  const router = useRouter()
  const [pending, start] = useTransition()
  const [confirm, setConfirm] = useState<{ kind: 'send' | 'cancel'; o: Row } | null>(null)
  const [ship, setShip] = useState<Row | null>(null)
  const run = (fn: () => Promise<{ ok: boolean; message: string }>, after?: () => void) => start(async () => { const r = await fn(); toast(r.message, r.ok ? 'success' : 'error'); after?.(); router.refresh() })
  const menu = (o: Row) => (
    <ActionsMenu label={`Ações do pedido ${orderNo(o.number, o.id)}`} items={[
      { label: 'Visualizar', icon: <IconEye className="size-4" />, onSelect: () => router.push(`/painel/pedidos/${o.id}`) },
      { label: 'Enviar ao fornecedor', icon: <IconTruck2 className="size-4" />, disabled: !(o.status === 'PAID' && o.fulfillmentStatus === 'PENDING'), onSelect: () => setConfirm({ kind: 'send', o }) },
      { label: 'Marcar como enviado', icon: <IconCheck className="size-4" />, disabled: !(o.status === 'PAID' && o.fulfillmentStatus !== 'DELIVERED'), onSelect: () => setShip(o) },
      { label: 'Cancelar pedido', icon: <IconX className="size-4" />, danger: true, disabled: o.status !== 'PENDING', onSelect: () => setConfirm({ kind: 'cancel', o }) },
    ]} />
  )
  return (
    <div className="space-y-6 subir">
      {mlSales != null && (
        <Link href="/painel/pedidos/mercado-livre" className="flex items-center gap-3 rounded-2xl bg-amber-50 px-5 py-3 text-sm text-amber-900 ring-1 ring-amber-200 transition hover:bg-amber-100">
          <span className="min-w-0 flex-1"><strong className="font-semibold">Vendas do Mercado Livre</strong>{mlSales ? ` · ${mlSales} nos últimos 30 dias` : ''}</span>
          <span className="shrink-0 font-semibold">Ver →</span>
        </Link>
      )}
      {counts.PAGO > 0 && (
        <Link href="/painel/pedidos?situacao=PAGO" className="flex items-center gap-3 rounded-2xl bg-gradient-to-r from-indigo-600 to-fuchsia-600 px-5 py-4 text-white shadow-lg shadow-indigo-600/20 transition hover:shadow-xl">
          <IconTruck className="size-6 shrink-0" />
          <span className="min-w-0 flex-1 text-sm"><strong className="font-semibold">{counts.PAGO} {counts.PAGO === 1 ? 'pedido pago espera' : 'pedidos pagos esperam'} o envio ao fornecedor.</strong> <span className="text-indigo-100">Abra o pedido e clique em “Enviar ao fornecedor”.</span></span>
          <span className="shrink-0 text-sm font-semibold">Ver →</span>
        </Link>
      )}

      <FilterBar placeholder="Buscar por nº, cliente, e-mail ou rastreio" q={filters.q}
        tabs={{ name: 'situacao', value: filters.situacao, options: TABS.map((t) => ({ value: t, label: t ? STAGE_LABEL[t] : 'Todos', count: t ? counts[t] : counts.all })) }}
        selects={[
          { name: 'pagamento', label: 'Pagamento', value: filters.pagamento, options: [{ value: '', label: 'Qualquer pagamento' }, { value: 'PENDING', label: 'Pendente' }, { value: 'PAID', label: 'Pago' }, { value: 'REFUNDED', label: 'Estornado' }] },
          { name: 'periodo', label: 'Período', value: filters.periodo, options: [{ value: '', label: 'Desde o início' }, { value: '7', label: 'Últimos 7 dias' }, { value: '30', label: 'Últimos 30 dias' }, { value: '90', label: 'Últimos 90 dias' }] },
        ]} />

      <Card className="overflow-hidden">
        {orders.length === 0 ? (
          filtered ? <EmptyState icon={<IconReceipt className="size-6" />} title="Nenhum pedido encontrado" text="Nenhum pedido bate com a busca ou os filtros." />
            : <EmptyState icon={<IconBag className="size-6" />} title="Nenhum pedido ainda" text="Quando alguém comprar na sua loja, o pedido aparece aqui com o pagamento e a entrega." />
        ) : (
          <>
            <ul className="divide-y divide-slate-100 md:hidden">
              {orders.map((o) => {
                const st = orderStage(o)
                return (
                  <li key={o.id} className="flex items-center pr-2">
                    <Link href={`/painel/pedidos/${o.id}`} className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 hover:bg-slate-50">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-slate-900">{orderNo(o.number, o.id)} · {o.customerName || 'Cliente'}</span>
                        <span className="block text-xs text-slate-500">{formatDateTime(new Date(o.createdAt))}</span>
                        <span className="mt-1 block"><Badge tone={STAGE_TONE[st]}>{STAGE_LABEL[st]}</Badge></span>
                      </span>
                      <span className="text-sm font-bold tabular-nums text-slate-900">{formatCents(o.totalCents)}</span>
                    </Link>
                    {menu(o)}
                  </li>
                )
              })}
            </ul>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[860px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/60 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    <th scope="col" className="px-5 py-3">Pedido</th>
                    <th scope="col" className="px-3 py-3">Cliente</th>
                    <th scope="col" className="px-3 py-3">Data</th>
                    <th scope="col" className="px-3 py-3 text-right">Total</th>
                    <th scope="col" className="px-3 py-3">Pagamento</th>
                    <th scope="col" className="px-3 py-3">Situação</th>
                    <th scope="col" className="w-12 py-3 pr-4"><span className="sr-only">Ações</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {orders.map((o) => {
                    const st = orderStage(o)
                    return (
                      <tr key={o.id} className="transition hover:bg-slate-50/70">
                        <td className="px-5 py-3"><Link href={`/painel/pedidos/${o.id}`} className="font-semibold text-indigo-700 hover:underline">{orderNo(o.number, o.id)}</Link><span className="block text-xs text-slate-500">{o.items} {o.items === 1 ? 'item' : 'itens'}</span></td>
                        <td className="px-3 py-3 text-slate-800">{o.customerName || '—'}</td>
                        <td className="whitespace-nowrap px-3 py-3 text-slate-600">{formatDateTime(new Date(o.createdAt))}</td>
                        <td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums text-slate-900">{formatCents(o.totalCents)}</td>
                        <td className="px-3 py-3">
                          <Badge tone={PAYMENT_TONE[o.status]}>{PAYMENT_LABEL[o.status]}</Badge>
                          {o.provider && <span className="mt-0.5 block text-xs text-slate-500">{PROVIDER_LABEL[o.provider as ProviderId]}{o.method ? ` · ${methodLabel(o.method)}` : ''}</span>}
                        </td>
                        <td className="px-3 py-3"><Badge tone={STAGE_TONE[st]}>{STAGE_LABEL[st]}</Badge>{o.trackingCode && <span className="mt-0.5 block font-mono text-xs text-slate-500">{o.trackingCode}</span>}</td>
                        <td className="py-3 pr-4 text-right">{menu(o)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <Pagination page={page} total={total} perPage={perPage} />
          </>
        )}
      </Card>

      <ConfirmDialog open={!!confirm} onClose={() => setConfirm(null)} pending={pending} danger={confirm?.kind === 'cancel'}
        title={confirm?.kind === 'send' ? 'Enviar ao fornecedor?' : 'Cancelar pedido?'} confirmLabel={confirm?.kind === 'send' ? 'Enviar agora' : 'Cancelar pedido'}
        text={confirm?.kind === 'send' ? 'O pedido é criado no Drop System com o endereço do cliente. Depois aparece o Pix para pagar o fornecedor.' : 'O pedido fica como cancelado. Se o cliente pagar depois, o pagamento ainda é registrado.'}
        onConfirm={() => { const c = confirm!; run(() => (c.kind === 'send' ? sendToSupplierAction(c.o.id) : cancelOrderAction(c.o.id)), () => setConfirm(null)) }} />
      <Dialog open={!!ship} onClose={() => setShip(null)} title={`Pedido ${ship ? orderNo(ship.number, ship.id) : ''} enviado`}>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); const o = ship!; run(() => markShippedAction(o.id, fd), () => setShip(null)) }}>
          <label className="block"><span className="mb-1.5 block text-sm font-medium text-slate-700">Código de rastreio</span><input name="trackingCode" required placeholder="AA123456789BR" className={`${inputBase} font-mono uppercase`} autoFocus /></label>
          <label className="block"><span className="mb-1.5 block text-sm font-medium text-slate-700">Transportadora <span className="font-normal text-slate-500">(opcional)</span></span><input name="carrier" placeholder="Correios, Jadlog…" className={inputBase} /></label>
          <div className="flex justify-end gap-2"><button type="button" onClick={() => setShip(null)} className={btnSecondary}>Cancelar</button><button disabled={pending} className={btnPrimary}>{pending ? 'Salvando…' : 'Marcar como enviado'}</button></div>
        </form>
      </Dialog>
    </div>
  )
}
