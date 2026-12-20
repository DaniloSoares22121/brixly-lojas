import type { Metadata } from 'next'
import Link from 'next/link'
import { prisma } from '@/lib/db'
import { panelContext } from '@/lib/store-context'
import { SUPPLIER_STATE } from '@/lib/agent/api'
import NoStore from '@/components/painel/NoStore'
import { Badge, Card, CardHeader } from '@/components/ui'
import { IconArrowLeft } from '@/components/icons'
import { formatCents, formatDateTime } from '@/lib/format'
import MlSaleActions from './MlSaleActions'

export const metadata: Metadata = { title: 'Vendas do Mercado Livre' }
export const dynamic = 'force-dynamic'

const TONE: Record<string, 'green' | 'amber' | 'red' | 'slate' | 'indigo'> = {
  paid: 'green', paid_no_label: 'indigo', pix: 'amber', new: 'slate', not_drop: 'slate', cancelled: 'slate', mixed: 'red', unmapped: 'red', error: 'red',
}

export default async function MlSalesPage() {
  const { store } = await panelContext()
  if (!store) return <NoStore />
  const [ml, supplier, sales] = await Promise.all([
    prisma.mlConnection.findUnique({ where: { storeId: store.id }, select: { nickname: true } }),
    prisma.supplierConnection.findUnique({ where: { storeId: store.id }, select: { autoSendOrders: true } }),
    prisma.mlOrder.findMany({ where: { storeId: store.id }, orderBy: { createdAt: 'desc' }, take: 100, include: { items: { select: { id: true, title: true, quantity: true, productId: true } } } }),
  ])
  return (
    <div className="mx-auto max-w-5xl space-y-6 subir">
      <Link href="/painel/pedidos" className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800"><IconArrowLeft className="size-4" /> Pedidos da loja</Link>
      <Card>
        <CardHeader title="Vendas do Mercado Livre" subtitle={ml ? `${ml.nickname ?? 'Sua conta'} · ${supplier?.autoSendOrders ? 'vão sozinhas para o Drop System' : 'envio ao Drop System no botão (ou ligue o automático em Configurações › Financio)'}` : 'Conecte o Mercado Livre em Configurações › Mercado Livre.'} />
        {sales.length === 0 ? (
          <p className="p-5 text-sm text-slate-500">Nenhuma venda ainda. As vendas pagas aparecem aqui alguns minutos depois de acontecerem no Mercado Livre.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {sales.map((s) => (
              <li key={s.id} className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-start">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-slate-900">{s.items.map((i) => `${i.quantity}x ${i.title}`).join(' + ')}</p>
                  <p className="text-xs text-slate-500" suppressHydrationWarning>
                    {s.paidAt ? formatDateTime(s.paidAt) : formatDateTime(s.createdAt)} · {s.buyer ?? 'comprador'} · pedido ML {s.mlOrderIds.join(', ')}{s.shipStatus ? ` · envio ${s.shipStatus}` : ''}
                  </p>
                  <p className="mt-1.5 flex flex-wrap items-center gap-2">
                    {s.status === 'cancelled' ? <Badge tone="slate">Cancelada no ML</Badge> : <Badge tone={TONE[s.supplierState] ?? 'slate'}>{SUPPLIER_STATE[s.supplierState] ?? s.supplierState}</Badge>}
                    {s.supplierOrderNumber && <span className="text-xs text-slate-500">Drop System nº {s.supplierOrderNumber}{s.supplierTotalCents != null ? ` · ${formatCents(s.supplierTotalCents)}` : ''}</span>}
                  </p>
                  {s.supplierError && <p className="mt-1 text-xs text-rose-600">{s.supplierError}</p>}
                  {s.supplierState === 'pix' && s.supplierPixCode && (
                    <details className="mt-2 text-xs text-slate-600"><summary className="cursor-pointer font-medium text-amber-800">Pix do Drop System (vence 10 min depois de gerado)</summary><code className="mt-1 block break-all rounded-lg bg-slate-50 p-2">{s.supplierPixCode}</code></details>
                  )}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-2">
                  <span className="text-sm font-bold tabular-nums text-slate-900">{formatCents(s.totalCents)}</span>
                  {s.status === 'paid' && ['new', 'error', 'pix', 'paid_no_label'].includes(s.supplierState) && <MlSaleActions id={s.id} state={s.supplierState} />}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}
