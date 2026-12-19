// InfinitePay — Checkout por link (só a InfiniteTag, sem chave de API). Docs oficiais (consultadas em 02/12/2026):
// https://www.infinitepay.io/checkout-documentacao
//  - Criar link ........ POST https://api.checkout.infinitepay.io/links
//                        { handle, items:[{ quantity, price (CENTAVOS), description }], order_nsu, redirect_url,
//                          webhook_url, customer:{ name, email, phone_number "+55…" } } → { url }
//  - Conferir pagamento  POST https://api.checkout.infinitepay.io/payment_check { handle, order_nsu, transaction_nsu, slug }
//                        → { success, paid, amount, paid_amount, installments, capture_method }
//  - Webhook ........... POST no webhook_url com { invoice_slug, amount, paid_amount, installments, capture_method,
//                        transaction_nsu, order_nsu, receipt_url, items }. NÃO tem assinatura (a própria doc diz) →
//                        todo aviso é confirmado no payment_check antes de marcar o pedido como pago. Além disso a URL do
//                        webhook de cada loja leva um token aleatório (?t=…) guardado cifrado.
//  - Não há sandbox, nem API de estorno/cancelamento (estorno só pelo app/site da InfinitePay).
import { ProviderError, WebhookAuthError, readJson, type ChargeInput, type ChargeResult, type HttpFetch, type PaymentProviderImpl, type PaymentUpdate, type WebhookRequest } from './types'
import { safeEqual } from '../crypto'

export const IP_API = 'https://api.checkout.infinitepay.io'

/** "$Minha_Loja" → "Minha_Loja". null se o formato não for de InfiniteTag. */
export function normalizeInfiniteTag(input: string): string | null {
  const t = input.trim().replace(/^\$+/, '').replace(/^@/, '')
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{1,39}$/.test(t)) return null
  return t
}

function phoneE164(p?: string | null) {
  const d = (p || '').replace(/\D/g, '')
  if (d.length < 10) return undefined
  return `+${d.startsWith('55') && d.length > 11 ? d : `55${d}`}`
}

export function infinitePay(cfg: { handle: string; webhookToken?: string | null; fetch?: HttpFetch }): PaymentProviderImpl {
  const f = cfg.fetch ?? (globalThis.fetch as unknown as HttpFetch)
  async function post<T>(path: string, body: unknown): Promise<T> {
    let res
    try {
      res = await f(`${IP_API}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) })
    } catch (e) {
      throw new ProviderError(`Não foi possível falar com a InfinitePay: ${(e as Error).message}`)
    }
    const d = await readJson(res)
    if (!res.ok) {
      const msg = (d as { message?: string; error?: string } | null)?.message || (d as { error?: string } | null)?.error
      throw new ProviderError(msg === 'external_checkout_not_enabled' ? 'O checkout por link não está habilitado nessa conta InfinitePay.' : `InfinitePay respondeu HTTP ${res.status}${msg ? `: ${msg}` : ''}`, res.status)
    }
    return d as T
  }

  async function createCheckout(input: ChargeInput): Promise<ChargeResult> {
    if (input.amountCents < 100) throw new ProviderError('A InfinitePay só aceita pagamentos a partir de R$ 1,00.')
    const r = await post<{ url?: string }>('/links', {
      handle: cfg.handle,
      items: input.items.map((i) => ({ quantity: i.quantity, price: i.unitPriceCents, description: i.title.slice(0, 120) })),
      order_nsu: input.orderId,
      webhook_url: input.notificationUrl,
      ...(input.redirectUrl ? { redirect_url: input.redirectUrl } : {}),
      customer: { name: input.customer.name, ...(input.customer.email ? { email: input.customer.email } : {}), ...(phoneE164(input.customer.phone) ? { phone_number: phoneE164(input.customer.phone) } : {}) },
    })
    if (!r?.url) throw new ProviderError('A InfinitePay não devolveu o link de pagamento.')
    return { externalId: null, kind: 'checkout', url: r.url }
  }

  return {
    id: 'INFINITEPAY',
    createCheckout,
    // Sem Pix direto pela API pública: o link já oferece Pix.
    createPixCharge: createCheckout,
    async handleWebhook(req: WebhookRequest): Promise<PaymentUpdate | null> {
      if (cfg.webhookToken) {
        const t = req.query.get('t') || ''
        if (!t || !safeEqual(t, cfg.webhookToken)) throw new WebhookAuthError('token inválido')
      }
      let b: { invoice_slug?: string; order_nsu?: string; transaction_nsu?: string; capture_method?: string; paid_amount?: number; amount?: number } = {}
      try {
        b = JSON.parse(req.rawBody || '{}')
      } catch {
        return null
      }
      if (!b.order_nsu || !b.transaction_nsu || !b.invoice_slug) return null
      const check = await post<{ success?: boolean; paid?: boolean; amount?: number; paid_amount?: number; capture_method?: string }>('/payment_check', {
        handle: cfg.handle, order_nsu: b.order_nsu, transaction_nsu: b.transaction_nsu, slug: b.invoice_slug,
      })
      if (!check?.success || !check.paid) return null
      return {
        eventId: `ip:${b.invoice_slug}:${b.transaction_nsu}`,
        orderRef: b.order_nsu,
        externalId: b.transaction_nsu,
        state: 'PAID',
        method: check.capture_method || b.capture_method || null,
        // paid_amount pode ser MAIOR que amount (juros do parcelamento): compara pelo amount.
        amountCents: typeof check.amount === 'number' ? check.amount : null,
      }
    },
  }
}
