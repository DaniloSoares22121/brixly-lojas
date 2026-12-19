import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import OrderLive from '@/components/loja/OrderLive'
import PaidCelebration from '@/components/loja/PaidCelebration'
import { brandColorOf } from '@/lib/storefront/links'
import { IconCheckCircle, IconTruck } from '@/components/icons'
import { prisma } from '@/lib/db'
import { formatCents, formatDateTime, maskCep, waLink } from '@/lib/format'
import { orderNo } from '@/lib/order-status'
import { isOrderToken } from '@/lib/storefront/checkout'
import { getPayMethods, getStore, storeRef } from '@/lib/storefront/data'
import { storeHref } from '@/lib/storefront/links'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Seu pedido', robots: { index: false, follow: false }, referrer: 'no-referrer' }

const STEPS = ['Pedido feito', 'Pago', 'Enviado', 'Entregue'] as const

export default async function PedidoPage({ params }: { params: Promise<{ loja: string; token: string }> }) {
  const { loja, token } = await params
  const store = await getStore(loja)
  if (!store || !isOrderToken(token)) notFound()
  // Sempre pela loja do endereço + token: nunca pelo id interno, nunca pedido de outra loja.
  const o = await prisma.order.findFirst({
    where: { storeId: store.id, publicToken: token },
    select: {
      number: true, id: true, status: true, createdAt: true, paidAt: true, subtotalCents: true, shippingCents: true, discountCents: true, totalCents: true,
      customerName: true, shipZipcode: true, shipStreet: true, shipNumber: true, shipComplement: true, shipDistrict: true, shipCity: true, shipState: true,
      shippingService: true, shippingEtaDays: true, paymentUrl: true, pixPayload: true, pixQrImage: true, paymentProvider: true,
      fulfillmentStatus: true, trackingCode: true, trackingUrl: true, carrier: true, shippedAt: true, deliveredAt: true,
      items: { select: { id: true, title: true, variantName: true, quantity: true, unitPriceCents: true, totalCents: true } },
    },
  })
  if (!o) notFound()
  const ref = await storeRef(store.slug)
  const pay = o.status === 'PENDING' ? await getPayMethods(store.id, store.defaultPaymentProvider) : null
  const no = orderNo(o.number, o.id)
  const shipped = o.fulfillmentStatus === 'SHIPPED' || o.fulfillmentStatus === 'DELIVERED'
  const step = o.status !== 'PAID' ? 0 : o.fulfillmentStatus === 'DELIVERED' ? 3 : shipped ? 2 : 1
  const closed = o.status === 'CANCELLED' || o.status === 'REFUNDED'

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <div className="text-center">
        {o.status === 'PAID' ? (
          <>
            <span className="modal-in mx-auto grid size-16 place-items-center rounded-full bg-emerald-50 ring-8 ring-emerald-50/60"><IconCheckCircle className="size-10 text-emerald-600" /></span>
            {o.paidAt && Date.now() - o.paidAt.getTime() < 6 * 3_600_000 && <PaidCelebration orderKey={o.id} colors={[brandColorOf(store.brandColor), store.accentColor || '#f59e0b', '#10b981', '#ffffff', '#6366f1']} />}
          </>
        ) : null}
        <h1 className="mt-2 text-2xl font-bold tracking-tight">
          {o.status === 'PAID' ? 'Pagamento confirmado!' : o.status === 'PENDING' ? 'Pedido recebido!' : o.status === 'CANCELLED' ? 'Pedido cancelado' : 'Pedido estornado'}
        </h1>
        <p className="mt-1 text-sm text-gray-600">Pedido {no} · {formatDateTime(o.createdAt)}</p>
        <p className="mt-1 text-xs text-gray-500">Guarde este link para acompanhar o pedido.</p>
      </div>

      {!closed && (
        <ol className="mt-8 grid grid-cols-4 gap-2" aria-label="Andamento do pedido">
          {STEPS.map((s, i) => (
            <li key={s} className="text-center">
              <span className={`mx-auto block h-1.5 rounded-full ${i <= step ? 'bg-[var(--loja)]' : 'bg-gray-200'}`} />
              <span className={`mt-2 block text-xs ${i <= step ? 'font-semibold text-gray-900' : 'text-gray-500'}`}>{s}</span>
            </li>
          ))}
        </ol>
      )}

      {o.status === 'PENDING' && (
        <OrderLive slug={store.slug} token={token} pending
          pix={o.pixPayload ? { payload: o.pixPayload, qr: o.pixQrImage } : null} paymentUrl={o.paymentUrl} totalCents={o.totalCents}
          methods={pay ? { pix: pay.pix, card: pay.card } : null} />
      )}

      {shipped && (
        <div className="mt-6 rounded-2xl bg-gray-50 p-5">
          <p className="flex items-center gap-2 font-semibold"><IconTruck className="size-5" /> {o.fulfillmentStatus === 'DELIVERED' ? 'Pedido entregue' : 'Pedido a caminho'}</p>
          {o.trackingCode && (
            <p className="mt-2 text-sm text-gray-700">Código de rastreio: <span className="font-mono font-semibold">{o.trackingCode}</span>{o.carrier ? ` (${o.carrier})` : ''}</p>
          )}
          {o.trackingUrl && <a href={o.trackingUrl} target="_blank" rel="noopener" className="mt-3 inline-block rounded-xl bg-gray-900 px-4 py-2.5 text-sm font-semibold text-white">Rastrear entrega</a>}
        </div>
      )}
      {o.status === 'PAID' && !shipped && (
        <p className="mt-6 rounded-2xl bg-emerald-50 px-5 py-4 text-sm text-emerald-800">Recebemos seu pagamento. Agora a loja prepara o envio — o código de rastreio aparece aqui assim que sair.</p>
      )}

      <section className="mt-8 rounded-2xl ring-1 ring-gray-200">
        <h2 className="border-b border-gray-100 px-5 py-3 text-sm font-bold">Itens</h2>
        <ul className="divide-y divide-gray-100 px-5">
          {o.items.map((i) => (
            <li key={i.id} className="flex justify-between gap-3 py-3 text-sm">
              <span className="min-w-0"><span className="text-gray-900">{i.quantity}× {i.title}</span>{i.variantName && <span className="block text-xs text-gray-500">{i.variantName}</span>}</span>
              <span className="tabular-nums">{formatCents(i.totalCents)}</span>
            </li>
          ))}
        </ul>
        <dl className="space-y-1.5 border-t border-gray-100 px-5 py-4 text-sm">
          <div className="flex justify-between"><dt className="text-gray-600">Subtotal</dt><dd className="tabular-nums">{formatCents(o.subtotalCents)}</dd></div>
          <div className="flex justify-between"><dt className="text-gray-600">Frete{o.shippingService ? ` (${o.shippingService})` : ''}</dt><dd className="tabular-nums">{o.shippingCents ? formatCents(o.shippingCents) : 'Grátis'}</dd></div>
          {o.discountCents > 0 && <div className="flex justify-between"><dt className="text-gray-600">Desconto</dt><dd className="tabular-nums">-{formatCents(o.discountCents)}</dd></div>}
          <div className="flex justify-between pt-1 text-base font-bold"><dt>Total</dt><dd className="tabular-nums">{formatCents(o.totalCents)}</dd></div>
        </dl>
      </section>

      <section className="mt-4 rounded-2xl p-5 ring-1 ring-gray-200 text-sm">
        <h2 className="font-bold">Entrega para</h2>
        <p className="mt-2 text-gray-700">{o.customerName}</p>
        <p className="text-gray-700">{o.shipStreet}, {o.shipNumber}{o.shipComplement ? ` — ${o.shipComplement}` : ''}</p>
        <p className="text-gray-700">{o.shipDistrict} · {o.shipCity}/{o.shipState} · CEP {maskCep(o.shipZipcode || '')}</p>
        {o.shippingEtaDays != null && <p className="mt-2 text-xs text-gray-500">Prazo estimado: até {o.shippingEtaDays} {o.shippingEtaDays === 1 ? 'dia útil' : 'dias úteis'} após o envio.</p>}
      </section>

      <div className="mt-8 flex flex-col items-center gap-3 text-sm">
        {store.contactWhatsapp && <a href={waLink(store.contactWhatsapp, `Olá! Sobre o meu pedido ${no} na ${store.name}.`)} target="_blank" rel="noopener" className="font-semibold text-emerald-700">Dúvidas? Fale com a loja no WhatsApp</a>}
        <Link href={storeHref(ref)} className="text-gray-600 hover:text-gray-900">Voltar à loja</Link>
      </div>
    </div>
  )
}
