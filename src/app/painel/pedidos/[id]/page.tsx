import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { prisma } from '@/lib/db'
import { requireStore } from '@/lib/store-context'
import { formatCents, formatDateTime, maskCpf, maskPhone, waLink } from '@/lib/format'
import { methodLabel, orderNo, orderStage, PAYMENT_LABEL, PAYMENT_TONE, STAGE_LABEL, STAGE_TONE, STAGES_FLOW } from '@/lib/order-status'
import { PROVIDER_LABEL } from '@/lib/payments/types'
import { Badge, Card, CardHeader } from '@/components/ui'
import { CopyButton } from '@/components/ui/client'
import { IconArrowLeft, IconCheck, IconExternal, IconImage, IconTruck, IconWhatsapp, IconActivity } from '@/components/icons'
import OrderActions from './OrderActions'
import { mapSupplierStatus } from '@/lib/dropsystem/mapping'

export const metadata: Metadata = { title: 'Pedido' }
export const dynamic = 'force-dynamic'

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { store } = await requireStore()
  const { id } = await params
  if (!/^[a-z0-9]{10,40}$/i.test(id)) notFound()
  const o = await prisma.order.findFirst({
    where: { id, storeId: store.id },
    include: {
      items: { include: { product: { select: { id: true, images: { take: 1, orderBy: { position: 'asc' }, select: { url: true } } } } } },
      events: { orderBy: { createdAt: 'desc' } },
      customer: { select: { id: true } },
    },
  })
  if (!o) notFound()
  const [supplier, accounts] = await Promise.all([
    prisma.supplierConnection.findUnique({ where: { storeId: store.id }, select: { status: true } }),
    prisma.storePaymentAccount.count({ where: { storeId: store.id, active: true } }),
  ])
  const st = orderStage(o)
  const flowIdx = STAGES_FLOW.indexOf(st)
  const cost = o.items.reduce((a, i) => a + (i.unitCostCents ?? 0) * i.quantity, 0)
  const address = [o.shipStreet && `${o.shipStreet}${o.shipNumber ? `, ${o.shipNumber}` : ''}`, o.shipComplement, o.shipDistrict, o.shipCity && `${o.shipCity}${o.shipState ? `/${o.shipState}` : ''}`, o.shipZipcode && `CEP ${o.shipZipcode.replace(/(\d{5})(\d{3})/, '$1-$2')}`].filter(Boolean)

  return (
    <div className="space-y-6 subir">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <Link href="/painel/pedidos" className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-800"><IconArrowLeft className="size-4" /> Pedidos</Link>
          <h2 className="mt-1 flex flex-wrap items-center gap-3 text-2xl font-bold tracking-tight text-slate-900">
            Pedido {orderNo(o.number, o.id)} <Badge tone={STAGE_TONE[st]}>{STAGE_LABEL[st]}</Badge>
          </h2>
          <p className="mt-1 text-sm text-slate-500">Feito em {formatDateTime(o.createdAt)}</p>
        </div>
      </div>

      {flowIdx >= 0 && (
        <Card className="px-5 py-5">
          <ol className="grid grid-cols-5 gap-2" aria-label="Andamento do pedido">
            {STAGES_FLOW.map((s, i) => {
              const done = i <= flowIdx
              return (
                <li key={s} className="flex flex-col items-center text-center" aria-current={i === flowIdx ? 'step' : undefined}>
                  <div className="flex w-full items-center">
                    <span className={`h-0.5 flex-1 ${i === 0 ? 'opacity-0' : done ? 'bg-indigo-500' : 'bg-slate-200'}`} />
                    <span className={`grid size-8 shrink-0 place-items-center rounded-full text-xs font-bold ${done ? 'bg-gradient-to-br from-indigo-500 to-fuchsia-500 text-white shadow' : 'bg-slate-100 text-slate-400 ring-1 ring-slate-200'}`}>{done ? <IconCheck className="size-4" /> : i + 1}</span>
                    <span className={`h-0.5 flex-1 ${i === STAGES_FLOW.length - 1 ? 'opacity-0' : i < flowIdx ? 'bg-indigo-500' : 'bg-slate-200'}`} />
                  </div>
                  <span className={`mt-2 text-[11px] font-medium leading-tight sm:text-xs ${done ? 'text-slate-800' : 'text-slate-400'}`}>{STAGE_LABEL[s]}</span>
                </li>
              )
            })}
          </ol>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-3 [&>*]:min-w-0">
        <div className="space-y-6 lg:col-span-2">
          <Card className="overflow-hidden">
            <CardHeader title="Itens" subtitle={(() => { const n = o.items.reduce((a, i) => a + i.quantity, 0); return `${n} ${n === 1 ? 'peça' : 'peças'}` })()} />
            <ul className="divide-y divide-slate-100">
              {o.items.map((i) => (
                <li key={i.id} className="flex items-center gap-3 px-5 py-3">
                  {i.product?.images[0] ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={i.product.images[0].url} alt="" className="size-12 rounded-xl object-cover ring-1 ring-slate-200" />
                  ) : <span className="grid size-12 place-items-center rounded-xl bg-slate-100 text-slate-400"><IconImage className="size-5" /></span>}
                  <div className="min-w-0 flex-1">
                    {i.product ? <Link href={`/painel/produtos/${i.product.id}`} className="block truncate text-sm font-semibold text-slate-900 hover:text-indigo-700">{i.title}</Link> : <p className="truncate text-sm font-semibold text-slate-900">{i.title}</p>}
                    <p className="truncate text-xs text-slate-500">{[i.variantName, i.sku].filter(Boolean).join(' · ') || '—'}</p>
                  </div>
                  <p className="text-right text-sm tabular-nums text-slate-600">{i.quantity} × {formatCents(i.unitPriceCents)}</p>
                  <p className="w-24 text-right text-sm font-semibold tabular-nums text-slate-900">{formatCents(i.totalCents)}</p>
                </li>
              ))}
            </ul>
            <dl className="space-y-1.5 border-t border-slate-100 bg-slate-50/50 px-5 py-4 text-sm">
              <div className="flex justify-between"><dt className="text-slate-500">Subtotal</dt><dd className="tabular-nums">{formatCents(o.subtotalCents || o.totalCents)}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-500">Frete</dt><dd className="tabular-nums">{o.shippingCents ? formatCents(o.shippingCents) : 'Grátis'}</dd></div>
              {o.discountCents > 0 && <div className="flex justify-between"><dt className="text-slate-500">Desconto</dt><dd className="tabular-nums text-emerald-600">−{formatCents(o.discountCents)}</dd></div>}
              <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-bold"><dt>Total</dt><dd className="tabular-nums">{formatCents(o.totalCents)}</dd></div>
              {cost > 0 && (() => {
                // Depois de enviado vale o que o Drop System cobrou de verdade (peças + frete deles); antes, só a estimativa das peças.
                const supplier = o.supplierTotalCents ?? cost
                const profit = o.totalCents - supplier
                return (
                  <div className="flex justify-between gap-3 text-xs">
                    <dt className="text-slate-500">{o.supplierTotalCents != null ? 'Pago ao fornecedor (peças + frete)' : 'Custo estimado das peças no fornecedor'}</dt>
                    <dd className="text-right tabular-nums text-slate-600">{formatCents(supplier)} · <span className={profit < 0 ? 'font-semibold text-rose-600' : ''}>{profit < 0 ? `prejuízo ${formatCents(-profit)}` : `lucro bruto ${formatCents(profit)}`}</span></dd>
                  </div>
                )
              })()}
            </dl>
          </Card>

          {(o.supplierSentAt || o.supplierError) && (
            <Card>
              <CardHeader title="Fornecedor (Drop System)" subtitle={o.supplierOrderNumber ? `Pedido ${o.supplierOrderNumber} no Drop System` : undefined} />
              <div className="space-y-4 p-5 text-sm">
                {o.supplierError && <p role="alert" className="rounded-xl bg-rose-50 px-4 py-3 text-rose-700 ring-1 ring-rose-200">{o.supplierError}</p>}
                {o.supplierSentAt && (
                  <dl className="grid gap-3 sm:grid-cols-3">
                    <div><dt className="text-xs text-slate-500">Enviado em</dt><dd className="font-medium">{formatDateTime(o.supplierSentAt)}</dd></div>
                    <div><dt className="text-xs text-slate-500">Valor a pagar ao fornecedor</dt><dd className="font-medium tabular-nums">{o.supplierTotalCents != null ? formatCents(o.supplierTotalCents) : '—'}</dd></div>
                    <div><dt className="text-xs text-slate-500">Situação lá</dt><dd className="font-medium">{o.supplierStatus ? mapSupplierStatus({ status: o.supplierStatus, payment_status: o.supplierPaymentStatus, tracking_code: o.trackingCode }).label : '—'}</dd></div>
                  </dl>
                )}
                {o.supplierPixCode && o.supplierPaymentStatus !== 'paid' && (
                  <div className="rounded-xl bg-indigo-50/60 p-4 ring-1 ring-indigo-100">
                    <p className="text-sm font-semibold text-slate-900">Pix para pagar o fornecedor</p>
                    <p className="mt-0.5 text-xs text-slate-500">Copie e pague no app do seu banco. {o.supplierPixExpiresAt && `Vale até ${formatDateTime(o.supplierPixExpiresAt)}.`}</p>
                    <p className="mt-3 break-all rounded-lg bg-white px-3 py-2 font-mono text-xs text-slate-700 ring-1 ring-slate-200">{o.supplierPixCode}</p>
                    <div className="mt-3"><CopyButton value={o.supplierPixCode} label="Copiar código Pix" /></div>
                  </div>
                )}
                {o.supplierSyncedAt && <p className="text-xs text-slate-500">Atualizado do Drop System em {formatDateTime(o.supplierSyncedAt)} (a cada 15 min).</p>}
              </div>
            </Card>
          )}

          <Card>
            <CardHeader title="Histórico" />
            {o.events.length === 0 ? <p className="px-5 py-8 text-center text-sm text-slate-500">Nada registrado ainda.</p> : (
              <ol className="px-5 py-4">
                {o.events.map((e, i) => (
                  <li key={e.id} className="relative flex gap-4 pb-5 last:pb-0">
                    {i < o.events.length - 1 && <span className="absolute left-[15px] top-8 h-[calc(100%-1.5rem)] w-px bg-slate-200" aria-hidden />}
                    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-indigo-50 text-indigo-600 ring-4 ring-white">{e.type.startsWith('supplier') || e.type === 'shipped' ? <IconTruck className="size-4" /> : <IconActivity className="size-4" />}</span>
                    <div className="min-w-0 flex-1 pt-1">
                      <p className="text-sm text-slate-800">{e.message}</p>
                      <p className="mt-0.5 text-xs text-slate-500">{e.actorName || 'Sistema'} · {formatDateTime(e.createdAt)}</p>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <OrderActions
            order={{ id: o.id, status: o.status, fulfillmentStatus: o.fulfillmentStatus, paymentUrl: o.paymentUrl, provider: o.paymentProvider, canRefund: o.paymentProvider === 'MERCADO_PAGO' || o.paymentProvider === 'ASAAS', hasExternal: !!o.paymentExternalId, supplierSent: !!o.supplierSentAt }}
            supplierConnected={supplier?.status === 'CONNECTED'}
            hasPayment={accounts > 0}
            address={{ zipcode: o.shipZipcode ?? '', street: o.shipStreet ?? '', number: o.shipNumber ?? '', complement: o.shipComplement ?? '', district: o.shipDistrict ?? '', city: o.shipCity ?? '', state: o.shipState ?? '' }}
          />

          <Card>
            <CardHeader title="Cliente" action={o.customer ? <Link href={`/painel/clientes?cliente=${o.customer.id}`} className="text-sm font-medium text-indigo-600 hover:text-indigo-800">Ver ficha</Link> : undefined} />
            <dl className="space-y-3 p-5 text-sm">
              <div><dt className="text-xs text-slate-500">Nome</dt><dd className="font-medium text-slate-900">{o.customerName || '—'}</dd></div>
              <div><dt className="text-xs text-slate-500">E-mail</dt><dd className="break-all text-slate-800">{o.customerEmail || '—'}</dd></div>
              <div><dt className="text-xs text-slate-500">WhatsApp</dt><dd className="text-slate-800">{o.customerPhone ? <a href={waLink(o.customerPhone)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-emerald-700 hover:underline"><IconWhatsapp className="size-4" />{maskPhone(o.customerPhone)}</a> : '—'}</dd></div>
              <div><dt className="text-xs text-slate-500">CPF</dt><dd className="font-mono text-slate-800">{o.customerCpf ? maskCpf(o.customerCpf) : '—'}</dd></div>
              <div><dt className="text-xs text-slate-500">Entrega</dt><dd className="text-slate-800">{address.length ? address.map((l) => <span key={l as string} className="block">{l}</span>) : '—'}</dd></div>
            </dl>
          </Card>

          <Card>
            <CardHeader title="Pagamento" />
            <dl className="space-y-3 p-5 text-sm">
              <div className="flex items-center justify-between"><dt className="text-slate-500">Situação</dt><dd><Badge tone={PAYMENT_TONE[o.status]}>{PAYMENT_LABEL[o.status]}</Badge></dd></div>
              <div className="flex items-center justify-between"><dt className="text-slate-500">Meio</dt><dd className="font-medium">{o.paymentProvider ? PROVIDER_LABEL[o.paymentProvider] : '—'}</dd></div>
              <div className="flex items-center justify-between"><dt className="text-slate-500">Forma</dt><dd className="font-medium">{methodLabel(o.paymentMethod)}</dd></div>
              {o.paidAt && <div className="flex items-center justify-between"><dt className="text-slate-500">Pago em</dt><dd className="font-medium">{formatDateTime(o.paidAt)}</dd></div>}
              {o.refundedAt && <div className="flex items-center justify-between"><dt className="text-slate-500">Estornado em</dt><dd className="font-medium">{formatDateTime(o.refundedAt)}</dd></div>}
              {o.paymentExternalId && <div className="flex items-center justify-between gap-3"><dt className="text-slate-500">ID no provedor</dt><dd className="truncate font-mono text-xs">{o.paymentExternalId}</dd></div>}
              {o.trackingCode && (
                <div className="border-t border-slate-100 pt-3">
                  <dt className="text-xs text-slate-500">Rastreio{o.carrier ? ` (${o.carrier})` : ''}</dt>
                  <dd className="mt-1 flex items-center gap-2 font-mono font-semibold">{o.trackingCode}{o.trackingUrl && <a href={o.trackingUrl} target="_blank" rel="noreferrer" className="text-indigo-600" aria-label="Abrir rastreio"><IconExternal className="size-4" /></a>}</dd>
                </div>
              )}
            </dl>
          </Card>
        </div>
      </div>
    </div>
  )
}
