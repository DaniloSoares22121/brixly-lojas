import { beforeEach, describe, expect, it } from 'vitest'
import { processAsaasWebhook, type ChargeUpsert, type WebhookStore } from '@/lib/webhook'

function memoryStore() {
  const events = new Map<string, boolean>()
  const charges = new Map<string, ChargeUpsert>()
  const clients = new Map<string, { customer: string; auth?: string; authStatus?: string }>([['cli_1', { customer: 'cus_1' }]])
  const audits: string[] = []
  const state = { eligibility: null as string | null, failNextUpsert: false }
  const store: WebhookStore = {
    async claimEvent(id) { if (events.has(id)) return false; events.set(id, false); return true },
    async releaseEvent(id) { if (events.get(id) === false) events.delete(id) },
    async markProcessed(id) { events.set(id, true) },
    async findClientIdByCustomer(c) { for (const [id, v] of clients) if (v.customer === c) return id; return null },
    async findClientIdByAuthorization(a) { for (const [id, v] of clients) if (v.auth === a) return id; return null },
    async getChargeStatus(p) { return charges.get(p)?.status ?? null },
    async upsertCharge(p, d) {
      if (state.failNextUpsert) { state.failNextUpsert = false; throw new Error('db down') }
      charges.set(p, d)
    },
    async updateClientPix(id, d) { const c = clients.get(id)!; c.auth = d.pixAuthorizationId; c.authStatus = d.pixAuthorizationStatus },
    async setEligibility(s) { state.eligibility = s },
    async audit(e) { audits.push(e.action) },
  }
  return { store, events, charges, clients, audits, state }
}

const payment = (status: string, extra: Record<string, unknown> = {}) => ({
  id: 'pay_1', customer: 'cus_1', subscription: 'sub_1', value: 99.9, dueDate: '2026-12-10', status, invoiceUrl: 'https://asaas/i/1', ...extra,
})
const run = (s: WebhookStore, body: object) => processAsaasWebhook(s, body as never, JSON.stringify(body))

describe('webhook do Asaas', () => {
  let m: ReturnType<typeof memoryStore>
  beforeEach(() => { m = memoryStore() })

  it('cria e atualiza a cobrança', async () => {
    expect((await run(m.store, { id: 'evt_1', event: 'PAYMENT_CREATED', payment: payment('PENDING') })).result).toBe('processed')
    expect(m.charges.get('pay_1')).toMatchObject({ clientId: 'cli_1', status: 'PENDING', amountCents: 9990, referenceMonth: '2026-12' })
    await run(m.store, { id: 'evt_2', event: 'PAYMENT_RECEIVED', payment: payment('RECEIVED', { paymentDate: '2026-12-09' }) })
    const c = m.charges.get('pay_1')!
    expect(c.status).toBe('PAID')
    expect(c.paidAt?.toISOString().slice(0, 10)).toBe('2026-12-09')
  })

  it('é idempotente: o mesmo evento duas vezes só é aplicado uma vez', async () => {
    const body = { id: 'evt_dup', event: 'PAYMENT_RECEIVED', payment: payment('RECEIVED', { paymentDate: '2026-12-09' }) }
    expect((await run(m.store, body)).result).toBe('processed')
    m.charges.delete('pay_1') // se reaplicasse, recriaria
    expect((await run(m.store, body)).result).toBe('duplicate')
    expect(m.charges.has('pay_1')).toBe(false)
    expect(m.audits.filter((a) => a === 'charge.payment_received')).toHaveLength(1)
  })

  it('evento sem id usa o hash do corpo para deduplicar', async () => {
    const body = { event: 'PAYMENT_CREATED', payment: payment('PENDING') }
    expect((await run(m.store, body)).result).toBe('processed')
    expect((await run(m.store, body)).result).toBe('duplicate')
  })

  it('evento atrasado não desfaz pagamento', async () => {
    await run(m.store, { id: 'a', event: 'PAYMENT_CONFIRMED', payment: payment('CONFIRMED', { paymentDate: '2026-12-09' }) })
    await run(m.store, { id: 'b', event: 'PAYMENT_UPDATED', payment: payment('PENDING') })
    expect(m.charges.get('pay_1')!.status).toBe('PAID')
    await run(m.store, { id: 'c', event: 'PAYMENT_REFUNDED', payment: payment('REFUNDED') })
    expect(m.charges.get('pay_1')!.status).toBe('REFUNDED')
  })

  it('vencida e removida', async () => {
    await run(m.store, { id: 'o', event: 'PAYMENT_OVERDUE', payment: payment('OVERDUE') })
    expect(m.charges.get('pay_1')!.status).toBe('OVERDUE')
    await run(m.store, { id: 'd', event: 'PAYMENT_DELETED', payment: payment('OVERDUE', { deleted: true }) })
    expect(m.charges.get('pay_1')!.status).toBe('CANCELLED')
  })

  it('ignora cobrança de quem não é cliente', async () => {
    expect((await run(m.store, { id: 'x', event: 'PAYMENT_CREATED', payment: payment('PENDING', { customer: 'cus_outro' }) })).result).toBe('ignored')
    expect(m.charges.size).toBe(0)
  })

  it('se falhar, libera o evento para o Asaas reenviar', async () => {
    m.state.failNextUpsert = true
    const body = { id: 'evt_f', event: 'PAYMENT_CREATED', payment: payment('PENDING') }
    await expect(run(m.store, body)).rejects.toThrow('db down')
    expect(m.events.has('evt_f')).toBe(false)
    expect((await run(m.store, body)).result).toBe('processed')
  })

  it('atualiza a autorização do Pix Automático', async () => {
    await run(m.store, { id: 'p1', event: 'PIX_AUTOMATIC_RECURRING_AUTHORIZATION_CREATED', authorization: { id: 'auth-1', customerId: 'cus_1', status: 'CREATED' } })
    expect(m.clients.get('cli_1')).toMatchObject({ auth: 'auth-1', authStatus: 'CREATED' })
    await run(m.store, { id: 'p2', event: 'PIX_AUTOMATIC_RECURRING_AUTHORIZATION_ACTIVATED', authorization: { id: 'auth-1', status: 'ACTIVE' } })
    expect(m.clients.get('cli_1')!.authStatus).toBe('ACTIVE')
  })

  it('guarda a elegibilidade', async () => {
    await run(m.store, { id: 'e1', event: 'PIX_AUTOMATIC_RECURRING_ELIGIBILITY_UPDATED', eligibility: { status: 'INELIGIBLE', ineligibleReasons: ['x'] } })
    expect(m.state.eligibility).toBe('INELIGIBLE')
  })

  it('eventos desconhecidos são aceitos e ignorados', async () => {
    expect((await run(m.store, { id: 'z', event: 'TRANSFER_DONE' })).result).toBe('ignored')
  })
})
