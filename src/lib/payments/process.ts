// Aplica um aviso de pagamento verificado ao pedido. Idempotente (cada evento uma vez só) e à prova de eventos fora de
// ordem (um "pendente" atrasado nunca desfaz um pagamento). Armazenamento injetado para testar sem banco.
import type { PaymentState, PaymentUpdate, ProviderId } from './types'

export interface PaymentOrder { id: string; status: PaymentState; totalCents: number; paymentExternalId: string | null }

export interface PaymentWebhookStore {
  claim(eventId: string): Promise<boolean>
  release(eventId: string): Promise<void>
  markProcessed(eventId: string): Promise<void>
  findOrder(storeId: string, ref: { orderRef: string | null; provider: ProviderId; externalId: string | null }): Promise<PaymentOrder | null>
  update(orderId: string, data: {
    status?: PaymentState; paidAt?: Date; refundedAt?: Date; cancelledAt?: Date; paymentProvider: ProviderId; paymentExternalId?: string | null; paymentMethod?: string | null
  }, event: { type: string; message: string; meta?: Record<string, unknown> }): Promise<void>
}

export type ProcessResult = 'processed' | 'duplicate' | 'ignored'

const LABEL: Record<PaymentState, string> = { PENDING: 'pendente', PAID: 'confirmado', REFUNDED: 'estornado', CANCELLED: 'cancelado' }

/** Próximo status do pedido dado o atual e o que o provedor disse (null = não muda). */
export function nextPaymentState(current: PaymentState, incoming: PaymentState): PaymentState | null {
  if (current === incoming) return null
  switch (incoming) {
    case 'PAID':
      // Pago depois de cancelado (Pix pago tarde) ainda é dinheiro recebido: vale o pagamento. Estornado não volta.
      return current === 'REFUNDED' ? null : 'PAID'
    case 'REFUNDED':
      return current === 'PAID' ? 'REFUNDED' : null
    case 'CANCELLED':
      return current === 'PENDING' ? 'CANCELLED' : null
    case 'PENDING':
      return null
  }
}

export async function processPaymentUpdate(store: PaymentWebhookStore, storeId: string, provider: ProviderId, u: PaymentUpdate, now = new Date()): Promise<ProcessResult> {
  const eventId = `${provider}:${storeId}:${u.eventId}`.slice(0, 190)
  if (!(await store.claim(eventId))) return 'duplicate'
  try {
    const order = await store.findOrder(storeId, { orderRef: u.orderRef, provider, externalId: u.externalId })
    if (!order) {
      await store.markProcessed(eventId)
      return 'ignored'
    }
    const next = nextPaymentState(order.status, u.state)
    if (next === 'PAID' && u.amountCents != null && u.amountCents + 1 < order.totalCents) {
      // Pagou menos do que o pedido: não marca como pago; fica registrado para o lojista ver.
      await store.update(order.id, { paymentProvider: provider, paymentExternalId: u.externalId ?? order.paymentExternalId }, {
        type: 'payment.mismatch', message: `Pagamento com valor diferente do pedido (recebido ${(u.amountCents / 100).toFixed(2)})`, meta: { amountCents: u.amountCents },
      })
      await store.markProcessed(eventId)
      return 'processed'
    }
    if (!next) {
      await store.markProcessed(eventId)
      return 'ignored'
    }
    await store.update(order.id, {
      status: next,
      paymentProvider: provider,
      paymentExternalId: u.externalId ?? order.paymentExternalId,
      paymentMethod: u.method ?? undefined,
      ...(next === 'PAID' ? { paidAt: now } : next === 'REFUNDED' ? { refundedAt: now } : { cancelledAt: now }),
    }, { type: `payment.${next.toLowerCase()}`, message: `Pagamento ${LABEL[next]}${u.method === 'pix' ? ' (Pix)' : u.method === 'credit_card' ? ' (cartão)' : ''}`, meta: { eventId: u.eventId } })
    await store.markProcessed(eventId)
    return 'processed'
  } catch (e) {
    await store.release(eventId)
    throw e
  }
}
