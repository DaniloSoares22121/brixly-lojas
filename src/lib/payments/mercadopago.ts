// Mercado Pago (produção). Base https://api.mercadopago.com, Authorization: Bearer <Access Token>.
//
// Endpoints usados (docs oficiais, consultadas em 02/12/2026):
//  - Pix ........... POST /v1/payments  (X-Idempotency-Key obrigatório; payment_method_id "pix"; QR em
//                    point_of_interaction.transaction_data.qr_code / qr_code_base64 / ticket_url)
//                    https://www.mercadopago.com.br/developers/en/reference/online-payments/checkout-api-payments/create-payment/post.md
//  - Checkout Pro .. POST /checkout/preferences → init_point
//                    https://www.mercadopago.com.br/developers/en/reference/online-payments/checkout-pro-preferences/create-preference/post.md
//  - Consulta ...... GET  /v1/payments/{id}
//  - Estorno ....... POST /v1/payments/{id}/refunds (X-Idempotency-Key; body vazio = total, { amount } = parcial)
//                    https://www.mercadopago.com.br/developers/pt/reference/payments/_payments_id_refunds/post
//  - Conta ......... GET  /users/me (usado pelos SDKs oficiais; não aparece na referência do MP — campos best-effort)
//  - Webhook ....... x-signature "ts=…,v1=…" + x-request-id; manifesto "id:[data.id];request-id:[x-request-id];ts:[ts];"
//                    HMAC-SHA256 (hex) com a assinatura secreta de "Suas integrações › Webhooks"; data.id vem da query
//                    string e vai em minúsculas se for alfanumérico.
//                    https://www.mercadopago.com.br/developers/en/docs/your-integrations/notifications/webhooks
//    Mesmo com a assinatura válida, o status NUNCA é lido do corpo: buscamos o pagamento na API com o token da loja e
//    conferimos o external_reference (não dá para forjar um pagamento aprovado).
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import { ProviderError, WebhookAuthError, readJson, type ChargeInput, type ChargeResult, type HttpFetch, type PaymentProviderImpl, type PaymentState, type PaymentUpdate, type WebhookRequest } from './types'

export const MP_API = 'https://api.mercadopago.com'

/**
 * Formato do Access Token de produção. Observação: hoje o MP também emite tokens de TESTE com o prefixo APP_USR, então o
 * prefixo sozinho não prova que é produção — por isso o teste de conexão também recusa contas de usuário de teste
 * (nickname "TESTUSER…"/e-mail @testuser.com). Tokens "TEST-" (formato antigo de teste) são recusados direto.
 */
export function checkMpTokenFormat(token: string): string | null {
  const t = token.trim()
  if (/^TEST-/i.test(t)) return 'Esse é um Access Token de teste. Use o Access Token de PRODUÇÃO (começa com APP_USR-).'
  if (!/^APP_USR-[\w-]{20,}$/.test(t)) return 'Access Token inválido. Copie o Access Token de produção (começa com APP_USR-) em Suas integrações › Credenciais de produção.'
  return null
}

export function verifyMpSignature(p: { xSignature: string | null; xRequestId: string | null; dataId: string | null; secret: string }): boolean {
  if (!p.xSignature) return false
  let ts = '', v1 = ''
  for (const part of p.xSignature.split(',')) {
    const [k, v] = part.split('=').map((s) => s?.trim())
    if (k === 'ts') ts = v || ''
    if (k === 'v1') v1 = v || ''
  }
  if (!ts || !v1) return false
  const id = p.dataId ? (/^[a-z0-9]+$/i.test(p.dataId) ? p.dataId.toLowerCase() : p.dataId) : null
  let manifest = ''
  if (id) manifest += `id:${id};`
  if (p.xRequestId) manifest += `request-id:${p.xRequestId};`
  manifest += `ts:${ts};`
  const expected = createHmac('sha256', p.secret).update(manifest).digest('hex')
  const a = Buffer.from(expected), b = Buffer.from(v1.toLowerCase())
  return a.length === b.length && timingSafeEqual(a, b)
}

export function mapMpStatus(status: string, statusDetail?: string | null): PaymentState {
  switch (status) {
    case 'approved':
      // "partially_refunded" continua approved: o pedido segue pago.
      void statusDetail
      return 'PAID'
    case 'refunded':
    case 'charged_back':
      return 'REFUNDED'
    case 'cancelled':
    case 'rejected':
      return 'CANCELLED'
    default:
      return 'PENDING' // pending, authorized, in_process, in_mediation
  }
}

interface MpPayment {
  id: number | string
  status: string
  status_detail?: string
  external_reference?: string | null
  transaction_amount?: number
  payment_type_id?: string
  payment_method_id?: string
  date_last_updated?: string
  live_mode?: boolean
  point_of_interaction?: { transaction_data?: { qr_code?: string; qr_code_base64?: string; ticket_url?: string } }
}

export function mercadoPago(cfg: { accessToken: string; webhookSecret?: string | null; fetch?: HttpFetch }): PaymentProviderImpl & {
  account(): Promise<{ id: string; name: string; email: string | null }>
  getPayment(id: string): Promise<MpPayment>
} {
  const f = cfg.fetch ?? (globalThis.fetch as unknown as HttpFetch)
  async function call<T>(method: string, path: string, body?: unknown, idem?: string): Promise<T> {
    const headers: Record<string, string> = { Authorization: `Bearer ${cfg.accessToken}`, Accept: 'application/json' }
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    if (idem) headers['X-Idempotency-Key'] = idem
    let res
    try {
      res = await f(`${MP_API}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
    } catch (e) {
      throw new ProviderError(`Não foi possível falar com o Mercado Pago: ${(e as Error).message}`)
    }
    const d = await readJson(res)
    if (!res.ok) {
      if (res.status === 401) throw new ProviderError('Access Token do Mercado Pago inválido ou revogado.', 401)
      const msg = (d as { message?: string } | null)?.message
      throw new ProviderError(`Mercado Pago respondeu HTTP ${res.status}${msg ? `: ${msg}` : ''}`, res.status)
    }
    return d as T
  }
  const amount = (c: number) => Math.round(c) / 100

  return {
    id: 'MERCADO_PAGO',
    async account() {
      const u = await call<{ id: number | string; nickname?: string; email?: string; first_name?: string; last_name?: string; site_id?: string }>('GET', '/users/me')
      if (/^TEST/i.test(u.nickname || '') || /@testuser\.com$/i.test(u.email || '')) throw new ProviderError('Esse Access Token é de um usuário de teste. Use as credenciais de produção da sua conta.')
      return { id: String(u.id), name: [u.first_name, u.last_name].filter(Boolean).join(' ') || u.nickname || `Conta ${u.id}`, email: u.email ?? null }
    },
    getPayment(id) {
      return call<MpPayment>('GET', `/v1/payments/${encodeURIComponent(id)}`)
    },
    async createPixCharge(input: ChargeInput): Promise<ChargeResult> {
      const name = input.customer.name.trim().split(/\s+/)
      const p = await call<MpPayment>('POST', '/v1/payments', {
        transaction_amount: amount(input.amountCents),
        payment_method_id: 'pix',
        description: input.description.slice(0, 250),
        external_reference: input.orderId,
        notification_url: input.notificationUrl,
        date_of_expiration: new Date(Date.now() + 24 * 3600_000).toISOString().replace('Z', '+00:00'),
        payer: {
          email: input.customer.email || undefined,
          first_name: name[0],
          last_name: name.slice(1).join(' ') || undefined,
          ...(input.customer.cpf ? { identification: { type: 'CPF', number: input.customer.cpf.replace(/\D/g, '') } } : {}),
        },
      }, `pix-${input.orderId}`)
      const td = p.point_of_interaction?.transaction_data
      return { externalId: String(p.id), kind: 'pix', pixPayload: td?.qr_code ?? null, pixQrBase64: td?.qr_code_base64 ?? null, url: td?.ticket_url ?? null }
    },
    async createCheckout(input: ChargeInput): Promise<ChargeResult> {
      const pref = await call<{ id: string; init_point: string }>('POST', '/checkout/preferences', {
        items: input.items.map((i, n) => ({ id: String(n + 1), title: i.title.slice(0, 120), quantity: i.quantity, unit_price: amount(i.unitPriceCents), currency_id: 'BRL' })),
        external_reference: input.orderId,
        notification_url: input.notificationUrl,
        payer: { name: input.customer.name, email: input.customer.email || undefined },
        ...(input.redirectUrl ? { back_urls: { success: input.redirectUrl, pending: input.redirectUrl, failure: input.redirectUrl }, auto_return: 'approved' } : {}),
      })
      return { externalId: null, kind: 'checkout', url: pref.init_point }
    },
    async handleWebhook(req: WebhookRequest): Promise<PaymentUpdate | null> {
      let body: { type?: string; topic?: string; action?: string; data?: { id?: string | number } } = {}
      try {
        body = req.rawBody ? JSON.parse(req.rawBody) : {}
      } catch {
        body = {}
      }
      const type = body.type || req.query.get('type') || req.query.get('topic') || body.topic
      const dataId = req.query.get('data.id') || req.query.get('id') || (body.data?.id != null ? String(body.data.id) : null)
      if (cfg.webhookSecret) {
        const ok = verifyMpSignature({ xSignature: req.header('x-signature'), xRequestId: req.header('x-request-id'), dataId, secret: cfg.webhookSecret })
        if (!ok) throw new WebhookAuthError('assinatura inválida')
      }
      if (type !== 'payment' || !dataId) return null
      // Fonte da verdade = API do MP com o token da loja.
      const p = await call<MpPayment>('GET', `/v1/payments/${encodeURIComponent(dataId)}`)
      const state = mapMpStatus(p.status, p.status_detail)
      return {
        eventId: `mp:${p.id}:${p.status}:${p.status_detail || ''}`,
        orderRef: p.external_reference || null,
        externalId: String(p.id),
        state,
        method: p.payment_type_id === 'bank_transfer' || p.payment_method_id === 'pix' ? 'pix' : p.payment_type_id || null,
        amountCents: p.transaction_amount != null ? Math.round(p.transaction_amount * 100) : null,
      }
    },
    async refund(externalId: string, amountCents?: number) {
      await call('POST', `/v1/payments/${encodeURIComponent(externalId)}/refunds`, amountCents ? { amount: amount(amountCents) } : {}, randomUUID())
    },
  }
}
