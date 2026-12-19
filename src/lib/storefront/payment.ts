// Pagamento de um pedido da vitrine pelo meio padrão da loja (ou a primeira conta ativa). Sem dependências do Next.
// O webhook que já existe (/api/pagamentos/<provedor>/<loja>) marca o pedido como pago: a referência externa enviada é
// o id do pedido, que ele procura sempre dentro da mesma loja.
import type { PaymentProvider, PrismaClient, StorePaymentAccount } from '@prisma/client'
import { decrypt } from '../crypto'
import { providerFor, webhookUrl } from '../payments'
import { PROVIDER_LABEL, ProviderError, type HttpFetch } from '../payments/types'
import { orderNo } from '../order-status'
import { storeUrlFor } from './links'

export type PayMethod = 'pix' | 'card'

/** Conta que recebe os pedidos da loja: a padrão, senão a primeira ativa. null = loja ainda não recebe pedidos. */
export async function paymentAccountFor(prisma: PrismaClient, store: { id: string; defaultPaymentProvider: PaymentProvider | null }): Promise<StorePaymentAccount | null> {
  const accounts = await prisma.storePaymentAccount.findMany({ where: { storeId: store.id, active: true }, orderBy: { createdAt: 'asc' } })
  const usable = accounts.filter((a) => providerFor(a) !== null)
  return usable.find((a) => a.provider === store.defaultPaymentProvider) ?? usable[0] ?? null
}

/** O que o comprador pode escolher: Pix direto (Mercado Pago, Asaas) e/ou link de pagamento (cartão; na InfinitePay o link já tem Pix). */
export function payMethodsOf(provider: PaymentProvider): { pix: boolean; card: boolean } {
  return provider === 'INFINITEPAY' ? { pix: false, card: true } : { pix: true, card: true }
}

export type StartPaymentResult = { ok: true } | { ok: false; error: string }

/** Gera a cobrança (Pix ou link) do pedido pendente e grava no pedido. Nunca lança: devolve o erro para mostrar. */
export async function startOrderPayment(
  prisma: PrismaClient, args: { orderId: string; store: { id: string; slug: string; base?: string; name: string; defaultPaymentProvider: PaymentProvider | null }; method: PayMethod; /** endereço do app (webhook) */ origin: string; fetch?: HttpFetch },
): Promise<StartPaymentResult> {
  const { store } = args
  const order = await prisma.order.findFirst({ where: { id: args.orderId, storeId: store.id }, include: { items: true } })
  if (!order || order.status !== 'PENDING') return { ok: false, error: 'Este pedido não está aguardando pagamento.' }
  const acc = await paymentAccountFor(prisma, store)
  const impl = acc ? providerFor(acc, args.fetch) : null
  if (!acc || !impl) return { ok: false, error: 'Esta loja ainda não está recebendo pagamentos. Fale com a loja.' }
  const methods = payMethodsOf(acc.provider)
  const method: PayMethod = args.method === 'pix' && methods.pix ? 'pix' : 'card'
  const no = orderNo(order.number, order.id)
  const input = {
    orderId: order.id, orderNumber: order.number, amountCents: order.totalCents, description: `Pedido ${no} — ${store.name}`,
    customer: { name: order.customerName || 'Cliente', email: order.customerEmail, cpf: order.customerCpf, phone: order.customerPhone },
    items: [
      ...order.items.map((i) => ({ title: i.variantName ? `${i.title} (${i.variantName})` : i.title, quantity: i.quantity, unitPriceCents: i.unitPriceCents })),
      ...(order.shippingCents > 0 ? [{ title: 'Frete', quantity: 1, unitPriceCents: order.shippingCents }] : []),
    ],
    notificationUrl: webhookUrl(args.origin, store.id, acc.provider, acc.provider === 'INFINITEPAY' && acc.webhookSecretEnc ? decrypt(acc.webhookSecretEnc) : null),
    redirectUrl: order.publicToken ? storeUrlFor(store, `/pedido/${order.publicToken}`, args.origin) : undefined,
  }
  try {
    const r = method === 'pix' ? await impl.createPixCharge(input) : await impl.createCheckout(input)
    const isPix = r.kind === 'pix'
    await prisma.$transaction([
      prisma.order.update({
        where: { id: order.id },
        data: {
          paymentProvider: acc.provider,
          ...(r.externalId ? { paymentExternalId: r.externalId } : {}),
          paymentUrl: r.url ?? null,
          pixPayload: isPix ? r.pixPayload ?? null : null,
          pixQrImage: isPix ? r.pixQrBase64 ?? null : null,
        },
      }),
      prisma.orderEvent.create({
        data: { orderId: order.id, type: 'payment.created', actorName: 'Loja', message: isPix ? `Pix gerado (${PROVIDER_LABEL[acc.provider]})` : `Link de pagamento gerado (${PROVIDER_LABEL[acc.provider]})` },
      }),
    ])
    return { ok: true }
  } catch (e) {
    const msg = e instanceof ProviderError ? e.message : (e as Error).message
    await prisma.orderEvent.create({ data: { orderId: order.id, type: 'payment.error', actorName: 'Loja', message: `Não foi possível gerar o pagamento: ${String(msg).slice(0, 200)}` } }).catch(() => {})
    return { ok: false, error: 'Não foi possível gerar o pagamento agora. Tente de novo em instantes.' }
  }
}
