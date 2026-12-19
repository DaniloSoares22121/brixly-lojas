// Provedores de pagamento com HTTP falso (nenhuma chamada real).
import { createHmac } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { checkMpTokenFormat, mapMpStatus, mercadoPago, verifyMpSignature } from '@/lib/payments/mercadopago'
import { asaasEventState, asaasStore, checkAsaasKeyFormat } from '@/lib/payments/asaas'
import { infinitePay, normalizeInfiniteTag } from '@/lib/payments/infinitepay'
import { WebhookAuthError, type HttpFetch } from '@/lib/payments/types'

type Call = { url: string; method?: string; headers?: Record<string, string>; body?: unknown }
function fakeFetch(routes: Record<string, (c: Call) => { status?: number; body: unknown }>) {
  const calls: Call[] = []
  const f: HttpFetch = async (url, init) => {
    const c: Call = { url, method: init?.method || 'GET', headers: init?.headers, body: init?.body ? JSON.parse(init.body) : undefined }
    calls.push(c)
    const key = Object.keys(routes).find((k) => `${c.method} ${url}`.includes(k))
    if (!key) return { ok: false, status: 404, text: async () => '{"message":"not mocked"}' }
    const r = routes[key](c)
    const status = r.status ?? 200
    return { ok: status < 400, status, text: async () => JSON.stringify(r.body) }
  }
  return { f, calls }
}
const req = (body: unknown, headers: Record<string, string> = {}, query = '') => ({
  header: (n: string) => headers[n.toLowerCase()] ?? null, query: new URLSearchParams(query), rawBody: JSON.stringify(body),
})

const MP_TOKEN = 'APP_USR-1234567890123456-120201-abcdefabcdefabcdefabcdefabcdef12-123456789'

describe('Mercado Pago', () => {
  it('aceita só Access Token de produção', () => {
    expect(checkMpTokenFormat(MP_TOKEN)).toBeNull()
    expect(checkMpTokenFormat('TEST-1234567890123456-120201-abc')).toMatch(/teste/i)
    expect(checkMpTokenFormat('qualquer coisa')).toMatch(/inválido/i)
  })

  it('valida o x-signature (HMAC do manifesto) e recusa assinatura errada', () => {
    const secret = 'segredo123'
    const manifest = 'id:123456;request-id:req-1;ts:1704908010;'
    const v1 = createHmac('sha256', secret).update(manifest).digest('hex')
    expect(verifyMpSignature({ xSignature: `ts=1704908010,v1=${v1}`, xRequestId: 'req-1', dataId: '123456', secret })).toBe(true)
    expect(verifyMpSignature({ xSignature: `ts=1704908010,v1=${v1}`, xRequestId: 'req-2', dataId: '123456', secret })).toBe(false)
    expect(verifyMpSignature({ xSignature: null, xRequestId: 'req-1', dataId: '123456', secret })).toBe(false)
  })

  it('id alfanumérico entra em minúsculas no manifesto', () => {
    const secret = 's'
    const v1 = createHmac('sha256', secret).update('id:ord01abc;request-id:r;ts:1;').digest('hex')
    expect(verifyMpSignature({ xSignature: `ts=1,v1=${v1}`, xRequestId: 'r', dataId: 'ORD01ABC', secret })).toBe(true)
  })

  it('mapeia status', () => {
    expect(mapMpStatus('approved')).toBe('PAID')
    expect(mapMpStatus('refunded')).toBe('REFUNDED')
    expect(mapMpStatus('charged_back')).toBe('REFUNDED')
    expect(mapMpStatus('rejected')).toBe('CANCELLED')
    expect(mapMpStatus('in_process')).toBe('PENDING')
  })

  it('cria Pix com idempotência e notification_url por loja', async () => {
    const { f, calls } = fakeFetch({
      'POST https://api.mercadopago.com/v1/payments': () => ({ status: 201, body: { id: 999, status: 'pending', point_of_interaction: { transaction_data: { qr_code: '000201PIX', qr_code_base64: 'iVBOR', ticket_url: 'https://mp/ticket' } } } }),
    })
    const r = await mercadoPago({ accessToken: MP_TOKEN, fetch: f }).createPixCharge({
      orderId: 'ordem1', orderNumber: 1001, amountCents: 4990, description: 'Pedido #1001', customer: { name: 'Ana Souza', email: 'ana@x.com', cpf: '529.982.247-25' },
      items: [{ title: 'Camiseta', quantity: 1, unitPriceCents: 4990 }], notificationUrl: 'https://lojas.brixly.com.br/api/pagamentos/mercado-pago/loja1',
    })
    expect(r).toMatchObject({ externalId: '999', kind: 'pix', pixPayload: '000201PIX' })
    expect(calls[0].headers?.['X-Idempotency-Key']).toBe('pix-ordem1')
    expect(calls[0].headers?.Authorization).toBe(`Bearer ${MP_TOKEN}`)
    expect(calls[0].body).toMatchObject({ transaction_amount: 49.9, payment_method_id: 'pix', external_reference: 'ordem1', notification_url: 'https://lojas.brixly.com.br/api/pagamentos/mercado-pago/loja1', payer: { identification: { type: 'CPF', number: '52998224725' } } })
  })

  it('webhook: nunca confia no corpo — busca o pagamento na API', async () => {
    const { f, calls } = fakeFetch({ 'GET https://api.mercadopago.com/v1/payments/555': () => ({ body: { id: 555, status: 'approved', external_reference: 'ordem1', transaction_amount: 49.9, payment_method_id: 'pix' } }) })
    const u = await mercadoPago({ accessToken: MP_TOKEN, fetch: f }).handleWebhook(req({ type: 'payment', data: { id: '555' } }, {}, 'data.id=555&type=payment'))
    expect(calls).toHaveLength(1)
    expect(u).toEqual({ eventId: 'mp:555:approved:', orderRef: 'ordem1', externalId: '555', state: 'PAID', method: 'pix', amountCents: 4990 })
  })

  it('webhook com assinatura secreta salva: assinatura errada é recusada antes de qualquer chamada', async () => {
    const { f, calls } = fakeFetch({})
    await expect(mercadoPago({ accessToken: MP_TOKEN, webhookSecret: 'abc', fetch: f }).handleWebhook(req({ type: 'payment', data: { id: '1' } }, { 'x-signature': 'ts=1,v1=00', 'x-request-id': 'r' }, 'data.id=1')))
      .rejects.toBeInstanceOf(WebhookAuthError)
    expect(calls).toHaveLength(0)
  })

  it('recusa conta de usuário de teste no teste de conexão', async () => {
    const { f } = fakeFetch({ 'GET https://api.mercadopago.com/users/me': () => ({ body: { id: 1, nickname: 'TESTUSER123', email: 'test_user_1@testuser.com' } }) })
    await expect(mercadoPago({ accessToken: MP_TOKEN, fetch: f }).account()).rejects.toThrow(/teste/)
  })
})

describe('Asaas da loja', () => {
  it('só chave de produção', () => {
    expect(checkAsaasKeyFormat('$aact_hmlg_000MzkwODA2MWY2OGM3MWRlMDU2NWM3MzJlNzZmNGZhZGY6')).toMatch(/SANDBOX/)
    expect(checkAsaasKeyFormat('$aact_prod_000MzkwODA2MWY2OGM3MWRlMDU2NWM3MzJlNzZmNGZhZGY6')).toBeNull()
    expect(checkAsaasKeyFormat('abc')).toMatch(/inválida/)
  })

  it('webhook exige o token no header asaas-access-token', async () => {
    const p = asaasStore({ apiKey: '$aact_prod_x', webhookToken: 'tok-loja-123' })
    await expect(p.handleWebhook(req({ event: 'PAYMENT_RECEIVED', payment: { id: 'pay_1' } }))).rejects.toBeInstanceOf(WebhookAuthError)
    await expect(p.handleWebhook(req({ event: 'PAYMENT_RECEIVED', payment: { id: 'pay_1' } }, { 'asaas-access-token': 'errado' }))).rejects.toBeInstanceOf(WebhookAuthError)
    const u = await p.handleWebhook(req({ id: 'evt_1', event: 'PAYMENT_RECEIVED', payment: { id: 'pay_1', status: 'RECEIVED', value: 49.9, externalReference: 'ordem1', billingType: 'PIX', customer: 'cus_1', dueDate: '2026-12-03' } }, { 'asaas-access-token': 'tok-loja-123' }))
    expect(u).toEqual({ eventId: 'asaas:evt_1', orderRef: 'ordem1', externalId: 'pay_1', state: 'PAID', method: 'pix', amountCents: 4990 })
  })

  it('estados por evento', () => {
    const p = { id: 'x', customer: 'c', value: 1, dueDate: '2026-01-01', status: 'PENDING' }
    expect(asaasEventState('PAYMENT_REFUNDED', p)).toBe('REFUNDED')
    expect(asaasEventState('PAYMENT_DELETED', p)).toBe('CANCELLED')
    expect(asaasEventState('PAYMENT_OVERDUE', { ...p, status: 'OVERDUE' })).toBe('PENDING')
  })

  it('cobrança Pix: acha/cria o cliente pelo CPF e usa externalReference = pedido (produção)', async () => {
    const { f, calls } = fakeFetch({
      'GET https://api.asaas.com/v3/customers': () => ({ body: { data: [], hasMore: false } }),
      'POST https://api.asaas.com/v3/customers': () => ({ body: { id: 'cus_9' } }),
      'POST https://api.asaas.com/v3/payments': () => ({ body: { id: 'pay_9', invoiceUrl: 'https://asaas/i/pay_9' } }),
      'GET https://api.asaas.com/v3/payments/pay_9/pixQrCode': () => ({ body: { payload: '000201', encodedImage: 'img' } }),
    })
    const r = await asaasStore({ apiKey: '$aact_prod_abc', fetch: f }).createPixCharge({
      orderId: 'ordem2', orderNumber: 1002, amountCents: 10000, description: 'Pedido', customer: { name: 'Bia', cpf: '52998224725' }, items: [], notificationUrl: 'https://x',
    })
    expect(r).toMatchObject({ externalId: 'pay_9', pixPayload: '000201' })
    const pay = calls.find((c) => c.method === 'POST' && c.url.endsWith('/payments'))!
    expect(pay.body).toMatchObject({ customer: 'cus_9', billingType: 'PIX', value: 100, externalReference: 'ordem2' })
    expect(calls.every((c) => c.url.startsWith('https://api.asaas.com/v3'))).toBe(true)
  })

  it('sem CPF o Asaas não gera cobrança (erro claro, sem chamar a API)', async () => {
    const fetch = vi.fn()
    await expect(asaasStore({ apiKey: '$aact_prod_abc', fetch }).createCheckout({ orderId: 'o', orderNumber: 1, amountCents: 100, description: 'd', customer: { name: 'X' }, items: [], notificationUrl: 'https://x' })).rejects.toThrow(/CPF/)
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('InfinitePay', () => {
  it('normaliza a InfiniteTag', () => {
    expect(normalizeInfiniteTag('$minha_loja')).toBe('minha_loja')
    expect(normalizeInfiniteTag('  minhaloja ')).toBe('minhaloja')
    expect(normalizeInfiniteTag('$')).toBeNull()
    expect(normalizeInfiniteTag('tem espaço')).toBeNull()
  })

  it('cria o link com preço em centavos, order_nsu e webhook_url', async () => {
    const { f, calls } = fakeFetch({ 'POST https://api.checkout.infinitepay.io/links': () => ({ body: { url: 'https://checkout.infinitepay.com.br/minhaloja/abc' } }) })
    const r = await infinitePay({ handle: 'minhaloja', fetch: f }).createCheckout({
      orderId: 'ordem3', orderNumber: 1, amountCents: 5990, description: 'Pedido', customer: { name: 'Caio', phone: '11987654321' },
      items: [{ title: 'Bolsa', quantity: 1, unitPriceCents: 5990 }], notificationUrl: 'https://lojas.brixly.com.br/api/pagamentos/infinitepay/loja1?t=abc',
    })
    expect(r.url).toContain('checkout.infinitepay')
    expect(calls[0].body).toMatchObject({ handle: 'minhaloja', order_nsu: 'ordem3', webhook_url: 'https://lojas.brixly.com.br/api/pagamentos/infinitepay/loja1?t=abc', items: [{ quantity: 1, price: 5990, description: 'Bolsa' }], customer: { name: 'Caio', phone_number: '+5511987654321' } })
  })

  it('webhook sem assinatura: token da URL + confirmação no payment_check', async () => {
    const { f, calls } = fakeFetch({ 'POST https://api.checkout.infinitepay.io/payment_check': () => ({ body: { success: true, paid: true, amount: 5990, paid_amount: 6200, capture_method: 'credit_card' } }) })
    const p = infinitePay({ handle: 'minhaloja', webhookToken: 'tok', fetch: f })
    const body = { invoice_slug: 'slug1', order_nsu: 'ordem3', transaction_nsu: 'tx1', amount: 5990 }
    await expect(p.handleWebhook(req(body, {}, 't=outro'))).rejects.toBeInstanceOf(WebhookAuthError)
    const u = await p.handleWebhook(req(body, {}, 't=tok'))
    expect(calls[0].body).toEqual({ handle: 'minhaloja', order_nsu: 'ordem3', transaction_nsu: 'tx1', slug: 'slug1' })
    expect(u).toEqual({ eventId: 'ip:slug1:tx1', orderRef: 'ordem3', externalId: 'tx1', state: 'PAID', method: 'credit_card', amountCents: 5990 })
  })

  it('payment_check dizendo "não pago" → ignora o aviso', async () => {
    const { f } = fakeFetch({ 'POST https://api.checkout.infinitepay.io/payment_check': () => ({ body: { success: false, paid: false } }) })
    expect(await infinitePay({ handle: 'h', fetch: f }).handleWebhook(req({ invoice_slug: 's', order_nsu: 'o', transaction_nsu: 't' }))).toBeNull()
  })

  it('não tem estorno pela API', () => {
    expect(infinitePay({ handle: 'h' }).refund).toBeUndefined()
  })
})
