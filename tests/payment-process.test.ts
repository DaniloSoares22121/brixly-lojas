// Webhook de pagamento: idempotência e ordem dos eventos (armazenamento em memória).
import { describe, expect, it } from 'vitest'
import { nextPaymentState, processPaymentUpdate, type PaymentOrder, type PaymentWebhookStore } from '@/lib/payments/process'

function memStore(orders: PaymentOrder[]) {
  const events = new Map<string, boolean>()
  const updates: { id: string; data: Record<string, unknown>; type: string }[] = []
  const store: PaymentWebhookStore = {
    async claim(id) { if (events.has(id)) return false; events.set(id, false); return true },
    async release(id) { if (events.get(id) === false) events.delete(id) },
    async markProcessed(id) { events.set(id, true) },
    async findOrder(storeId, ref) {
      if (storeId !== 'loja1') return null
      return orders.find((o) => o.id === ref.orderRef) ?? orders.find((o) => o.paymentExternalId && o.paymentExternalId === ref.externalId) ?? null
    },
    async update(id, data, ev) {
      const o = orders.find((x) => x.id === id)!
      if (data.status) o.status = data.status
      if (data.paymentExternalId) o.paymentExternalId = data.paymentExternalId
      updates.push({ id, data, type: ev.type })
    },
  }
  return { store, events, updates }
}

const order = (): PaymentOrder => ({ id: 'ordem1', status: 'PENDING', totalCents: 4990, paymentExternalId: null })

describe('processamento de webhook de pagamento', () => {
  it('o mesmo evento duas vezes só é aplicado uma vez', async () => {
    const { store, updates } = memStore([order()])
    const u = { eventId: 'evt1', orderRef: 'ordem1', externalId: 'pay1', state: 'PAID' as const, method: 'pix', amountCents: 4990 }
    expect(await processPaymentUpdate(store, 'loja1', 'ASAAS', u)).toBe('processed')
    expect(await processPaymentUpdate(store, 'loja1', 'ASAAS', u)).toBe('duplicate')
    expect(updates).toHaveLength(1)
    expect(updates[0].data).toMatchObject({ status: 'PAID', paymentProvider: 'ASAAS', paymentExternalId: 'pay1', paymentMethod: 'pix' })
  })

  it('o id do evento é separado por provedor e loja', async () => {
    const { store, events } = memStore([order()])
    await processPaymentUpdate(store, 'loja1', 'MERCADO_PAGO', { eventId: 'x', orderRef: 'ordem1', externalId: '1', state: 'PENDING' })
    expect([...events.keys()]).toEqual(['MERCADO_PAGO:loja1:x'])
  })

  it('"pendente" atrasado não desfaz um pagamento', async () => {
    const o = { ...order(), status: 'PAID' as const }
    const { store, updates } = memStore([o])
    expect(await processPaymentUpdate(store, 'loja1', 'ASAAS', { eventId: 'late', orderRef: 'ordem1', externalId: 'p', state: 'PENDING' })).toBe('ignored')
    expect(o.status).toBe('PAID')
    expect(updates).toHaveLength(0)
  })

  it('pedido de outra loja é ignorado (sem tocar em nada)', async () => {
    const { store, updates } = memStore([order()])
    expect(await processPaymentUpdate(store, 'loja-de-outro', 'ASAAS', { eventId: 'e', orderRef: 'ordem1', externalId: 'p', state: 'PAID' })).toBe('ignored')
    expect(updates).toHaveLength(0)
  })

  it('pagamento menor que o pedido não marca como pago', async () => {
    const o = order()
    const { store, updates } = memStore([o])
    await processPaymentUpdate(store, 'loja1', 'INFINITEPAY', { eventId: 'e', orderRef: 'ordem1', externalId: 't', state: 'PAID', amountCents: 100 })
    expect(o.status).toBe('PENDING')
    expect(updates[0].type).toBe('payment.mismatch')
  })

  it('erro no meio libera o evento para o provedor reenviar', async () => {
    const { store, events } = memStore([order()])
    store.update = async () => { throw new Error('banco caiu') }
    await expect(processPaymentUpdate(store, 'loja1', 'ASAAS', { eventId: 'e', orderRef: 'ordem1', externalId: 'p', state: 'PAID' })).rejects.toThrow()
    expect(events.size).toBe(0)
  })

  it('transições permitidas', () => {
    expect(nextPaymentState('PENDING', 'PAID')).toBe('PAID')
    expect(nextPaymentState('CANCELLED', 'PAID')).toBe('PAID') // Pix pago depois do cancelamento
    expect(nextPaymentState('PAID', 'REFUNDED')).toBe('REFUNDED')
    expect(nextPaymentState('REFUNDED', 'PAID')).toBeNull()
    expect(nextPaymentState('PAID', 'CANCELLED')).toBeNull()
    expect(nextPaymentState('PENDING', 'CANCELLED')).toBe('CANCELLED')
  })
})
