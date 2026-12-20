// Webhook de pagamento por provedor E por loja: /api/pagamentos/<mercado-pago|infinitepay|asaas>/<id da loja>
// Verificação: Mercado Pago = x-signature (HMAC) + consulta do pagamento na API; Asaas = header asaas-access-token;
// InfinitePay = token na URL + confirmação no payment_check. Idempotente (tabela WebhookEvent).
import { NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/db'
import { enqueueAgentTick, enqueueMlSync } from '@/lib/jobs'
import { providerFor, providerFromSlug } from '@/lib/payments'
import { processPaymentUpdate, type PaymentWebhookStore } from '@/lib/payments/process'
import { WebhookAuthError, ProviderError } from '@/lib/payments/types'

export const dynamic = 'force-dynamic'

const store: PaymentWebhookStore = {
  async claim(id) {
    try {
      await prisma.webhookEvent.create({ data: { id, event: id.split(':')[0] } })
      return true
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return false
      throw e
    }
  },
  async release(id) {
    await prisma.webhookEvent.deleteMany({ where: { id, processedAt: null } })
  },
  async markProcessed(id) {
    await prisma.webhookEvent.update({ where: { id }, data: { processedAt: new Date() } })
  },
  async findOrder(storeId, ref) {
    const o =
      (ref.orderRef ? await prisma.order.findFirst({ where: { id: ref.orderRef, storeId } }) : null) ??
      (ref.externalId ? await prisma.order.findFirst({ where: { storeId, paymentProvider: ref.provider, paymentExternalId: ref.externalId } }) : null)
    return o ? { id: o.id, status: o.status, totalCents: o.totalCents, paymentExternalId: o.paymentExternalId } : null
  },
  async update(orderId, data, event) {
    await prisma.$transaction([
      prisma.order.update({ where: { id: orderId }, data }),
      prisma.orderEvent.create({ data: { orderId, type: event.type, message: event.message, actorName: 'Pagamento', meta: event.meta as Prisma.InputJsonValue } }),
    ])
  },
}

export async function POST(req: Request, { params }: { params: Promise<{ provider: string; storeId: string }> }) {
  const { provider: slug, storeId } = await params
  const provider = providerFromSlug(slug)
  if (!provider || !/^[a-z0-9]{10,40}$/i.test(storeId)) return NextResponse.json({ error: 'not found' }, { status: 404 })
  const raw = await req.text()
  if (raw.length > 256_000) return NextResponse.json({ error: 'too large' }, { status: 413 })

  const acc = await prisma.storePaymentAccount.findUnique({ where: { storeId_provider: { storeId, provider } } })
  const impl = acc ? providerFor(acc) : null
  if (!impl) return NextResponse.json({ error: 'not configured' }, { status: 404 })

  const url = new URL(req.url)
  try {
    const update = await impl.handleWebhook({ header: (n) => req.headers.get(n), query: url.searchParams, rawBody: raw })
    if (!update) return NextResponse.json({ received: true, result: 'ignored' })
    const result = await processPaymentUpdate(store, storeId, provider, update)
    // Vendeu na loja: baixa o estoque no Mercado Livre logo (se falhar aqui, a volta de 15 min resolve).
    if (result === 'processed' && update.state === 'PAID') {
      try {
        if (await prisma.mlConnection.count({ where: { storeId, status: 'CONNECTED', autoSync: true } })) await enqueueMlSync(prisma, storeId)
        // Financio avisa no WhatsApp / envio automático ao fornecedor: já, sem esperar a volta de 3 min.
        if (await prisma.store.count({ where: { id: storeId, OR: [{ agentLink: { isNot: null } }, { supplier: { autoSendOrders: true } }] } })) await enqueueAgentTick(prisma, storeId)
      } catch (e) {
        console.error('[mercado livre] não enfileirou depois da venda:', (e as Error).message)
      }
    }
    return NextResponse.json({ received: true, result })
  } catch (e) {
    if (e instanceof WebhookAuthError) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
    console.error(`[webhook ${slug}]`, (e as Error).message)
    // 5xx: o provedor reenvia depois.
    return NextResponse.json({ error: e instanceof ProviderError ? 'provider error' : 'processing failed' }, { status: 500 })
  }
}
