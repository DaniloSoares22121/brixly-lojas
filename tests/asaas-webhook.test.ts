// Configuração automática do webhook no Asaas (HTTP falso; nunca chama o Asaas de verdade).
import { describe, expect, it } from 'vitest'
import { AsaasClient } from '@/lib/asaas'
import { PLATFORM_EVENTS, STORE_EVENTS, ensureAsaasWebhook, generateAsaasToken, isValidAsaasToken } from '@/lib/asaas-webhook'

function fakeAsaas(existing: { id: string; url: string }[], opts: { failCreate?: boolean } = {}) {
  const calls: { method: string; url: string; body?: Record<string, unknown>; headers: Record<string, string> }[] = []
  const fetch = async (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => {
    const c = { method: init.method, url, body: init.body ? JSON.parse(init.body) : undefined, headers: init.headers }
    calls.push(c)
    let status = 200
    let body: unknown = {}
    if (init.method === 'GET' && url.includes('/webhooks')) body = { object: 'list', hasMore: false, totalCount: existing.length, limit: 100, offset: 0, data: existing }
    else if (init.method === 'POST' && url.endsWith('/webhooks')) {
      if (opts.failCreate) { status = 400; body = { errors: [{ code: 'invalid_url', description: 'A URL informada é inválida.' }] } }
      else body = { id: 'wh_new', ...c.body }
    } else if (init.method === 'PUT') body = { id: url.split('/').pop(), ...c.body }
    return { ok: status < 400, status, text: async () => JSON.stringify(body) }
  }
  return { client: new AsaasClient({ apiKey: '$aact_prod_fake', env: 'PRODUCTION', fetch }), calls }
}

const cfg = { name: 'Brixly Lojas', url: 'https://lojas.brixly.com.br/api/webhooks/asaas', email: 'admin@brixly.com.br', authToken: 'k9Xq2-Lm7vR4tB8nW1zY6pD3sF0hJ5cE_aG7uQ2w', events: PLATFORM_EVENTS }

describe('token do webhook (regras do Asaas)', () => {
  it('recusa curto, com espaço, 4 iguais seguidos, sequência ou chave de API', () => {
    expect(isValidAsaasToken('a'.repeat(10))).toBe(false)
    expect(isValidAsaasToken('k9Xq2Lm7vR4tB8nW1zY6pD3s F0hJ5cEaG7uQ2w')).toBe(false)
    expect(isValidAsaasToken('k9Xq2Lm7vR4tB8nW1zY6pD3sF0hJ5cEaaaaG7u')).toBe(false)
    expect(isValidAsaasToken('k9Xq2Lm7vR4tB8nW1zY6pD3sF0hJ12345cEaG7u')).toBe(false)
    expect(isValidAsaasToken('k9Xq2Lm7vR4tB8nWabcdzY6pD3sF0hJ5cEaG7uQ2')).toBe(false)
    expect(isValidAsaasToken('$aact_prod_k9Xq2Lm7vR4tB8nW1zY6pD3sF0hJ5c')).toBe(false)
    expect(isValidAsaasToken(cfg.authToken)).toBe(true)
  })
  it('gera tokens válidos (e tenta de novo se o aleatório sair ruim)', () => {
    for (let i = 0; i < 200; i++) expect(isValidAsaasToken(generateAsaasToken())).toBe(true)
    let n = 0
    const rand = (size: number) => (n++ === 0 ? Buffer.alloc(size, 0) : Buffer.from(Array.from({ length: size }, (_, i) => (i * 37 + 11) % 256)))
    const t = generateAsaasToken(rand)
    expect(n).toBe(2)
    expect(isValidAsaasToken(t)).toBe(true)
  })
})

describe('ensureAsaasWebhook', () => {
  it('cria quando não existe (POST com tudo o que o Asaas exige)', async () => {
    const { client, calls } = fakeAsaas([{ id: 'wh_outro', url: 'https://outro.site/hook' }])
    const r = await ensureAsaasWebhook(client, cfg)
    expect(r).toEqual({ ok: true, id: 'wh_new', action: 'created' })
    const post = calls.find((c) => c.method === 'POST')!
    expect(post.url).toBe('https://api.asaas.com/v3/webhooks')
    expect(post.headers.access_token).toBe('$aact_prod_fake')
    expect(post.body).toMatchObject({ name: 'Brixly Lojas', url: cfg.url, email: cfg.email, enabled: true, interrupted: false, sendType: 'SEQUENTIALLY', authToken: cfg.authToken, apiVersion: 3 })
    expect(post.body!.events).toEqual(expect.arrayContaining(['PAYMENT_RECEIVED', 'PAYMENT_CONFIRMED', 'PIX_AUTOMATIC_RECURRING_AUTHORIZATION_ACTIVATED', 'PIX_AUTOMATIC_RECURRING_PAYMENT_INSTRUCTION_REFUSED', 'PIX_AUTOMATIC_RECURRING_ELIGIBILITY_UPDATED']))
  })

  it('atualiza (PUT) o que já tem a nossa URL — não duplica', async () => {
    const { client, calls } = fakeAsaas([{ id: 'wh_123', url: 'https://lojas.brixly.com.br/api/webhooks/asaas/' }])
    const r = await ensureAsaasWebhook(client, cfg)
    expect(r).toEqual({ ok: true, id: 'wh_123', action: 'updated' })
    expect(calls.some((c) => c.method === 'POST')).toBe(false)
    const put = calls.find((c) => c.method === 'PUT')!
    expect(put.url).toBe('https://api.asaas.com/v3/webhooks/wh_123')
    expect(put.body).toMatchObject({ authToken: cfg.authToken, interrupted: false, enabled: true })
  })

  it('erro do Asaas volta como mensagem (sem lançar)', async () => {
    const { client } = fakeAsaas([], { failCreate: true })
    const r = await ensureAsaasWebhook(client, cfg)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('A URL informada é inválida.')
  })

  it('webhook da loja só com eventos de cobrança', () => {
    expect(STORE_EVENTS.every((e) => e.startsWith('PAYMENT_'))).toBe(true)
  })
})
