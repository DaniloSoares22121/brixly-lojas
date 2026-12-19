'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { prisma } from '@/lib/db'
import { audit } from '@/lib/audit'
import { storeForAction } from '@/lib/store-context'
import { publicOrigin } from '@/lib/request'
import { previewSupplierOrder, sendOrderToSupplier, type SupplierPreview } from '@/lib/dropsystem/orders'
import { providerFor, webhookUrl } from '@/lib/payments'
import { PROVIDER_LABEL, ProviderError } from '@/lib/payments/types'
import { decrypt } from '@/lib/crypto'
import { orderNo } from '@/lib/order-status'

export interface OrderResult { ok: boolean; message: string }
const NO_STORE: OrderResult = { ok: false, message: 'Nenhuma loja selecionada.' }
const idSchema = z.string().min(1).max(40)

async function ownedOrder(storeId: string, orderId: string) {
  return prisma.order.findFirst({ where: { id: idSchema.parse(orderId), storeId } })
}

function refresh(orderId: string) {
  revalidatePath('/painel', 'layout')
  revalidatePath(`/painel/pedidos/${orderId}`)
}

/** "Enviar ao fornecedor" (1 clique): cria o pedido no Drop System e o Pix para pagar. */
export async function sendToSupplierAction(orderId: string): Promise<OrderResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  const order = await ownedOrder(ctx.store.id, orderId)
  if (!order) return { ok: false, message: 'Pedido não encontrado.' }
  const client = await prisma.client.findUnique({ where: { id: ctx.viewer.client.id }, select: { name: true, email: true, cpf: true } })
  const r = await sendOrderToSupplier(prisma, ctx.store.id, order.id, { name: client!.name, email: client!.email, document: client!.cpf }, ctx.actor.name)
  await audit({
    actor: ctx.actor, action: r.ok ? 'order.sent_to_supplier' : 'order.supplier_failed', targetType: 'order', targetId: order.id,
    summary: r.ok ? `Enviou o pedido ${orderNo(order.number, order.id)} ao Drop System` : `Falhou ao enviar o pedido ${orderNo(order.number, order.id)} ao Drop System`,
    meta: r.ok ? { storeId: ctx.store.id } : { storeId: ctx.store.id, error: r.error },
  })
  refresh(order.id)
  return r.ok ? { ok: true, message: r.message } : { ok: false, message: r.error }
}

/** Prévia do envio (só leitura no Drop System): custo das peças + frete, o que o cliente pagou e o lucro. */
export async function previewSupplierAction(orderId: string): Promise<SupplierPreview> {
  const ctx = await storeForAction()
  if (!ctx) return { ok: false, error: NO_STORE.message }
  const order = await ownedOrder(ctx.store.id, orderId)
  if (!order) return { ok: false, error: 'Pedido não encontrado.' }
  return previewSupplierOrder(prisma, ctx.store.id, order.id)
}

const addressSchema = z.object({
  zipcode: z.string().transform((v) => v.replace(/\D/g, '')).pipe(z.string().length(8, 'CEP precisa de 8 números.')),
  street: z.string().trim().min(2, 'Informe a rua.').max(120),
  number: z.string().trim().min(1, 'Informe o número (ou S/N).').max(20),
  complement: z.string().trim().max(80),
  district: z.string().trim().min(2, 'Informe o bairro.').max(80),
  city: z.string().trim().min(2, 'Informe a cidade.').max(80),
  state: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, 'UF com 2 letras.'),
})

/** Corrige o endereço de entrega antes de mandar ao fornecedor (ex.: CEP que não existe nos Correios). */
export async function updateShippingAction(orderId: string, fd: FormData): Promise<OrderResult & { errors?: Record<string, string> }> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  const order = await ownedOrder(ctx.store.id, orderId)
  if (!order) return { ok: false, message: 'Pedido não encontrado.' }
  if (order.fulfillmentStatus !== 'PENDING' || order.supplierOrderId) return { ok: false, message: 'O pedido já foi para o fornecedor: o endereço agora só muda com ele.' }
  if (order.status === 'CANCELLED' || order.status === 'REFUNDED') return { ok: false, message: 'Pedido encerrado.' }
  const g = (k: string) => String(fd.get(k) || '')
  const parsed = addressSchema.safeParse({ zipcode: g('zipcode'), street: g('street'), number: g('number'), complement: g('complement'), district: g('district'), city: g('city'), state: g('state') })
  if (!parsed.success) {
    const errors: Record<string, string> = {}
    for (const i of parsed.error.issues) errors[String(i.path[0])] ??= i.message
    return { ok: false, message: 'Confira os campos.', errors }
  }
  const a = parsed.data
  const cep = a.zipcode.replace(/(\d{5})(\d{3})/, '$1-$2')
  await prisma.$transaction([
    prisma.order.update({
      where: { id: order.id },
      data: { shipZipcode: a.zipcode, shipStreet: a.street, shipNumber: a.number, shipComplement: a.complement || null, shipDistrict: a.district, shipCity: a.city, shipState: a.state, supplierError: null },
    }),
    prisma.orderEvent.create({ data: { orderId: order.id, type: 'address.updated', actorName: ctx.actor.name, message: `Endereço de entrega corrigido (CEP ${cep}, ${a.city}/${a.state})` } }),
  ])
  await audit({ actor: ctx.actor, action: 'order.address_updated', targetType: 'order', targetId: order.id, summary: `Corrigiu o endereço do pedido ${orderNo(order.number, order.id)}`, meta: { storeId: ctx.store.id } })
  refresh(order.id)
  return { ok: true, message: 'Endereço corrigido. Agora é só enviar ao fornecedor.' }
}

const shipSchema = z.object({
  trackingCode: z.string().trim().min(5, 'Informe o código de rastreio.').max(60).regex(/^[A-Za-z0-9-]+$/, 'Use só letras, números e hífen.'),
  carrier: z.string().trim().max(40),
  trackingUrl: z.union([z.literal(''), z.url('Link inválido.').max(300)]),
})

export async function markShippedAction(orderId: string, fd: FormData): Promise<OrderResult & { errors?: Record<string, string> }> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  const order = await ownedOrder(ctx.store.id, orderId)
  if (!order) return { ok: false, message: 'Pedido não encontrado.' }
  if (order.status !== 'PAID') return { ok: false, message: 'Só pedidos pagos podem ser marcados como enviados.' }
  if (order.fulfillmentStatus === 'DELIVERED') return { ok: false, message: 'Pedido já entregue.' }
  const parsed = shipSchema.safeParse({ trackingCode: String(fd.get('trackingCode') || ''), carrier: String(fd.get('carrier') || ''), trackingUrl: String(fd.get('trackingUrl') || '') })
  if (!parsed.success) {
    const errors: Record<string, string> = {}
    for (const i of parsed.error.issues) errors[String(i.path[0])] ??= i.message
    return { ok: false, message: 'Confira os campos.', errors }
  }
  const code = parsed.data.trackingCode.toUpperCase()
  const url = parsed.data.trackingUrl || (/^[A-Z]{2}\d{9}[A-Z]{2}$/.test(code) ? `https://rastreamento.correios.com.br/app/index.php?objeto=${code}` : null)
  await prisma.$transaction([
    prisma.order.update({ where: { id: order.id }, data: { fulfillmentStatus: 'SHIPPED', trackingCode: code, carrier: parsed.data.carrier || null, trackingUrl: url, shippedAt: order.shippedAt ?? new Date() } }),
    prisma.orderEvent.create({ data: { orderId: order.id, type: 'shipped', actorName: ctx.actor.name, message: `Marcado como enviado · rastreio ${code}${parsed.data.carrier ? ` (${parsed.data.carrier})` : ''}` } }),
  ])
  refresh(order.id)
  return { ok: true, message: 'Pedido marcado como enviado.' }
}

export async function markDeliveredAction(orderId: string): Promise<OrderResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  const order = await ownedOrder(ctx.store.id, orderId)
  if (!order) return { ok: false, message: 'Pedido não encontrado.' }
  if (order.status !== 'PAID' || order.fulfillmentStatus !== 'SHIPPED') return { ok: false, message: 'Só pedidos enviados podem ser marcados como entregues.' }
  await prisma.$transaction([
    prisma.order.update({ where: { id: order.id }, data: { fulfillmentStatus: 'DELIVERED', deliveredAt: new Date() } }),
    prisma.orderEvent.create({ data: { orderId: order.id, type: 'delivered', actorName: ctx.actor.name, message: 'Marcado como entregue' } }),
  ])
  refresh(order.id)
  return { ok: true, message: 'Pedido entregue.' }
}

export async function cancelOrderAction(orderId: string): Promise<OrderResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  const order = await ownedOrder(ctx.store.id, orderId)
  if (!order) return { ok: false, message: 'Pedido não encontrado.' }
  if (order.status !== 'PENDING') return { ok: false, message: 'Só dá para cancelar pedidos que ainda não foram pagos. Pagos precisam de estorno.' }
  await prisma.$transaction([
    prisma.order.update({ where: { id: order.id }, data: { status: 'CANCELLED', cancelledAt: new Date() } }),
    prisma.orderEvent.create({ data: { orderId: order.id, type: 'cancelled', actorName: ctx.actor.name, message: 'Pedido cancelado' } }),
  ])
  await audit({ actor: ctx.actor, action: 'order.cancel', targetType: 'order', targetId: order.id, summary: `Cancelou o pedido ${orderNo(order.number, order.id)}` })
  refresh(order.id)
  return { ok: true, message: 'Pedido cancelado.' }
}

/** Estorno pelo meio de pagamento (Mercado Pago e Asaas). O webhook confirma depois; aqui já marca. */
export async function refundOrderAction(orderId: string): Promise<OrderResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  const order = await ownedOrder(ctx.store.id, orderId)
  if (!order) return { ok: false, message: 'Pedido não encontrado.' }
  if (order.status !== 'PAID' || !order.paymentProvider || !order.paymentExternalId) return { ok: false, message: 'Este pedido não tem pagamento que possa ser estornado por aqui.' }
  if (order.fulfillmentStatus !== 'PENDING') return { ok: false, message: 'O pedido já foi para o fornecedor: resolva com ele antes de estornar.' }
  const acc = await prisma.storePaymentAccount.findUnique({ where: { storeId_provider: { storeId: ctx.store.id, provider: order.paymentProvider } } })
  const impl = acc ? providerFor(acc) : null
  if (!impl?.refund) return { ok: false, message: `${PROVIDER_LABEL[order.paymentProvider]} não permite estorno pela API. Faça o estorno no app dele.` }
  try {
    await impl.refund(order.paymentExternalId)
  } catch (e) {
    return { ok: false, message: e instanceof ProviderError ? e.message : 'Não foi possível estornar.' }
  }
  await prisma.$transaction([
    prisma.order.update({ where: { id: order.id }, data: { status: 'REFUNDED', refundedAt: new Date() } }),
    prisma.orderEvent.create({ data: { orderId: order.id, type: 'payment.refunded', actorName: ctx.actor.name, message: `Estorno pedido no ${PROVIDER_LABEL[order.paymentProvider]}` } }),
  ])
  await audit({ actor: ctx.actor, action: 'order.refund', targetType: 'order', targetId: order.id, summary: `Estornou o pedido ${orderNo(order.number, order.id)} (${PROVIDER_LABEL[order.paymentProvider]})`, meta: { totalCents: order.totalCents } })
  refresh(order.id)
  return { ok: true, message: 'Estorno solicitado.' }
}

/** Link de pagamento para um pedido pendente (meio de pagamento padrão da loja). */
export async function paymentLinkAction(orderId: string): Promise<OrderResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  const order = await prisma.order.findFirst({ where: { id: idSchema.parse(orderId), storeId: ctx.store.id }, include: { items: true } })
  if (!order) return { ok: false, message: 'Pedido não encontrado.' }
  if (order.status !== 'PENDING') return { ok: false, message: 'O pedido não está aguardando pagamento.' }
  const accounts = await prisma.storePaymentAccount.findMany({ where: { storeId: ctx.store.id, active: true } })
  const acc = accounts.find((a) => a.provider === ctx.store.defaultPaymentProvider) ?? accounts[0]
  const impl = acc ? providerFor(acc) : null
  if (!acc || !impl) return { ok: false, message: 'Ative um meio de pagamento em Configurações › Pagamentos.' }
  const origin = await publicOrigin()
  try {
    const r = await impl.createCheckout({
      orderId: order.id, orderNumber: order.number, amountCents: order.totalCents, description: `Pedido ${orderNo(order.number, order.id)} — ${ctx.store.name}`,
      customer: { name: order.customerName || 'Cliente', email: order.customerEmail, cpf: order.customerCpf, phone: order.customerPhone },
      items: order.items.length ? order.items.map((i) => ({ title: i.title, quantity: i.quantity, unitPriceCents: i.unitPriceCents })) : [{ title: `Pedido ${orderNo(order.number, order.id)}`, quantity: 1, unitPriceCents: order.totalCents }],
      notificationUrl: webhookUrl(origin, ctx.store.id, acc.provider, acc.provider === 'INFINITEPAY' && acc.webhookSecretEnc ? decrypt(acc.webhookSecretEnc) : null),
    })
    await prisma.$transaction([
      prisma.order.update({ where: { id: order.id }, data: { paymentProvider: acc.provider, paymentUrl: r.url ?? null, ...(r.externalId ? { paymentExternalId: r.externalId } : {}) } }),
      prisma.orderEvent.create({ data: { orderId: order.id, type: 'payment.link', actorName: ctx.actor.name, message: `Link de pagamento gerado (${PROVIDER_LABEL[acc.provider]})` } }),
    ])
  } catch (e) {
    return { ok: false, message: e instanceof ProviderError ? e.message : `Erro ao gerar o link: ${(e as Error).message}` }
  }
  refresh(order.id)
  return { ok: true, message: 'Link de pagamento gerado. Copie e mande para o cliente.' }
}
