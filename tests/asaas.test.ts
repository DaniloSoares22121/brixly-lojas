import { describe, expect, it, vi } from 'vitest'
import { AsaasClient, AsaasError, mapPaymentStatus } from '@/lib/asaas'

type Init = { method: string; headers: Record<string, string>; body?: string }

function mockFetch(responses: { status?: number; body: unknown }[]) {
  const calls: { url: string; init: Init }[] = []
  const fn = vi.fn(async (url: string, init: Init) => {
    calls.push({ url, init })
    const r = responses.shift() ?? { status: 200, body: {} }
    const status = r.status ?? 200
    return { ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(r.body) }
  })
  return { fn, calls }
}

describe('AsaasClient', () => {
  it('usa a URL do ambiente e o header access_token + User-Agent', async () => {
    const { fn, calls } = mockFetch([{ body: { name: 'Brixly LTDA', personType: 'JURIDICA' } }])
    const c = new AsaasClient({ apiKey: '$aact_hmlg_x', env: 'SANDBOX', fetch: fn })
    const info = await c.commercialInfo()
    expect(info.name).toBe('Brixly LTDA')
    expect(calls[0].url).toBe('https://api-sandbox.asaas.com/v3/myAccount/commercialInfo/')
    expect(calls[0].init.method).toBe('GET')
    expect(calls[0].init.headers.access_token).toBe('$aact_hmlg_x')
    expect(calls[0].init.headers['User-Agent']).toMatch(/BrixlyLojas/)
    expect(calls[0].init.body).toBeUndefined()

    const prod = mockFetch([{ body: { balance: 10 } }])
    await new AsaasClient({ apiKey: '$aact_prod_x', env: 'PRODUCTION', fetch: prod.fn }).balance()
    expect(prod.calls[0].url).toBe('https://api.asaas.com/v3/finance/balance')
  })

  it('cria assinatura Pix mensal com corpo JSON', async () => {
    const { fn, calls } = mockFetch([{ body: { id: 'sub_1', status: 'ACTIVE' } }])
    const c = new AsaasClient({ apiKey: 'k', env: 'SANDBOX', fetch: fn })
    const sub = await c.createSubscription({ customer: 'cus_1', billingType: 'PIX', value: 99.9, nextDueDate: '2026-12-10', cycle: 'MONTHLY', description: 'Mensalidade' })
    expect(sub.id).toBe('sub_1')
    expect(calls[0].url).toBe('https://api-sandbox.asaas.com/v3/subscriptions')
    expect(calls[0].init.method).toBe('POST')
    expect(calls[0].init.headers['Content-Type']).toBe('application/json')
    expect(JSON.parse(calls[0].init.body!)).toMatchObject({ customer: 'cus_1', billingType: 'PIX', value: 99.9, cycle: 'MONTHLY' })
  })

  it('cria autorização do Pix Automático no endpoint documentado', async () => {
    const { fn, calls } = mockFetch([{ body: { id: 'auth-1', status: 'CREATED', payload: '000201', encodedImage: 'iVBOR' } }])
    const c = new AsaasClient({ apiKey: 'k', env: 'SANDBOX', fetch: fn })
    const a = await c.createPixAutomaticAuthorization({
      customerId: 'cus_1', frequency: 'MONTHLY', contractId: 'cli_1', startDate: '2026-12-10', value: 50,
      immediateQrCode: { expirationSeconds: 86400, originalValue: 50 },
    })
    expect(a.status).toBe('CREATED')
    expect(calls[0].url).toBe('https://api-sandbox.asaas.com/v3/pix/automatic/authorizations')
    expect(JSON.parse(calls[0].init.body!)).toMatchObject({ customerId: 'cus_1', frequency: 'MONTHLY', immediateQrCode: { originalValue: 50 } })
  })

  it('monta query string e ignora vazios', async () => {
    const { fn, calls } = mockFetch([{ body: { object: 'list', data: [], hasMore: false, totalCount: 0, limit: 10, offset: 0 } }])
    await new AsaasClient({ apiKey: 'k', env: 'SANDBOX', fetch: fn }).listPixAutomaticAuthorizations({ subscriptionId: 'sub_1', customerId: undefined, limit: 10 })
    expect(calls[0].url).toBe('https://api-sandbox.asaas.com/v3/pix/automatic/authorizations?subscriptionId=sub_1&limit=10')
  })

  it('traduz erros do Asaas', async () => {
    const { fn } = mockFetch([
      { status: 400, body: { errors: [{ code: 'invalid_cpfCnpj', description: 'O CPF/CNPJ informado é inválido.' }] } },
      { status: 401, body: { errors: [{ code: 'invalid_access_token', description: 'x' }] } },
    ])
    const c = new AsaasClient({ apiKey: 'k', env: 'SANDBOX', fetch: fn })
    await expect(c.createCustomer({ name: 'A', cpfCnpj: '1' })).rejects.toMatchObject({ status: 400, code: 'invalid_cpfCnpj', message: 'O CPF/CNPJ informado é inválido.' })
    const e = await c.balance().catch((x) => x)
    expect(e).toBeInstanceOf(AsaasError)
    expect(e.status).toBe(401)
    expect(e.message).toMatch(/inválida/)
  })

  it('erro de rede vira AsaasError status 0', async () => {
    const c = new AsaasClient({ apiKey: 'k', env: 'SANDBOX', fetch: async () => { throw new Error('ECONNRESET') } })
    await expect(c.balance()).rejects.toMatchObject({ status: 0 })
  })

  it('exige chave', () => {
    expect(() => new AsaasClient({ apiKey: '', env: 'SANDBOX' })).toThrow()
  })

  it('mapeia status de cobrança', () => {
    expect(mapPaymentStatus('RECEIVED')).toBe('PAID')
    expect(mapPaymentStatus('CONFIRMED')).toBe('PAID')
    expect(mapPaymentStatus('OVERDUE')).toBe('OVERDUE')
    expect(mapPaymentStatus('REFUNDED')).toBe('REFUNDED')
    expect(mapPaymentStatus('PENDING')).toBe('PENDING')
  })
})
