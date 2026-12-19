// Asaas da LOJA (produção, https://api.asaas.com/v3; header access_token). Docs oficiais (consultadas em 02/12/2026):
//  - Conta ......... GET  /v3/myAccount/commercialInfo/         https://docs.asaas.com/reference/recuperar-dados-comerciais
//  - Cliente ....... GET  /v3/customers?cpfCnpj= · POST /v3/customers   https://docs.asaas.com/reference/criar-novo-cliente
//  - Cobrança ...... POST /v3/payments (billingType PIX | UNDEFINED, externalReference = id do pedido)
//                    https://docs.asaas.com/reference/criar-nova-cobranca
//  - QR do Pix ..... GET  /v3/payments/{id}/pixQrCode → encodedImage, payload
//  - Estorno ....... POST /v3/payments/{id}/refund  (sem corpo = total)   https://docs.asaas.com/reference/estornar-cobranca
//  - Webhook ....... header asaas-access-token = token configurado no webhook; "id" do evento para idempotência;
//                    PAYMENT_RECEIVED (Pix pago), PAYMENT_CONFIRMED (cartão), PAYMENT_REFUNDED, PAYMENT_DELETED…
//                    https://docs.asaas.com/docs/receba-eventos-do-asaas-no-seu-endpoint-de-webhook
// Chave de produção começa com $aact_prod_; a de sandbox ($aact_hmlg_) é recusada.
import { AsaasClient, AsaasError, mapPaymentStatus, type AsaasPayment } from '../asaas'
import { safeEqual } from '../crypto'
import { dayKey } from '../format'
import { ProviderError, WebhookAuthError, type ChargeInput, type ChargeResult, type HttpFetch, type PaymentProviderImpl, type PaymentState, type PaymentUpdate, type WebhookRequest } from './types'

export function checkAsaasKeyFormat(key: string): string | null {
  const k = key.trim()
  if (k.startsWith('$aact_hmlg_')) return 'Essa chave é do SANDBOX do Asaas. Aqui só vale a chave de PRODUÇÃO (começa com $aact_prod_).'
  if (!/^\$aact_prod_\S{20,}$/.test(k)) return 'Chave inválida. Copie a chave de API de produção do Asaas (começa com $aact_prod_) em Integrações › Chaves de API.'
  return null
}

export function asaasEventState(event: string, p: AsaasPayment): PaymentState | null {
  if (event === 'PAYMENT_DELETED' || p.deleted) return 'CANCELLED'
  if (event === 'PAYMENT_REFUNDED' || event === 'PAYMENT_CHARGEBACK_REQUESTED') return 'REFUNDED'
  if (event === 'PAYMENT_RECEIVED' || event === 'PAYMENT_CONFIRMED') return 'PAID'
  const s = mapPaymentStatus(p.status)
  return s === 'OVERDUE' ? 'PENDING' : s === 'PAID' || s === 'REFUNDED' || s === 'CANCELLED' ? s : 'PENDING'
}

export function asaasStore(cfg: { apiKey: string; webhookToken?: string | null; fetch?: HttpFetch }): PaymentProviderImpl & { account(): Promise<{ name: string; status?: string }> } {
  const client = new AsaasClient({ apiKey: cfg.apiKey, env: 'PRODUCTION', fetch: cfg.fetch as never, userAgent: 'BrixlyLojas/1.0' })
  const wrap = async <T>(p: Promise<T>) => {
    try {
      return await p
    } catch (e) {
      if (e instanceof AsaasError) throw new ProviderError(e.status === 401 ? 'Chave do Asaas inválida (ou é de sandbox).' : e.message, e.status)
      throw e
    }
  }
  async function customerId(c: ChargeInput['customer'], orderId: string) {
    const cpf = (c.cpf || '').replace(/\D/g, '')
    if (cpf.length !== 11 && cpf.length !== 14) throw new ProviderError('O Asaas exige o CPF do cliente para gerar a cobrança.')
    const found = await wrap(client.findCustomersByCpf(cpf))
    const ex = found.data.find((x) => !x.deleted)
    if (ex) return ex.id
    return (await wrap(client.createCustomer({ name: c.name, cpfCnpj: cpf, email: c.email || undefined, mobilePhone: (c.phone || '').replace(/\D/g, '') || undefined, externalReference: `cliente-${orderId}`, notificationDisabled: true }))).id
  }
  async function createPayment(input: ChargeInput, billingType: 'PIX' | 'UNDEFINED') {
    const tomorrow = dayKey(new Date(Date.now() + 86_400_000))
    return wrap(client.request<AsaasPayment>('POST', '/payments', {
      customer: await customerId(input.customer, input.orderId),
      billingType, value: input.amountCents / 100, dueDate: tomorrow, description: input.description.slice(0, 500), externalReference: input.orderId,
    }))
  }
  return {
    id: 'ASAAS',
    async account() {
      const i = await wrap(client.commercialInfo())
      return { name: i.companyName || i.name || 'Conta Asaas', status: i.status }
    },
    async createPixCharge(input): Promise<ChargeResult> {
      const p = await createPayment(input, 'PIX')
      const qr = await wrap(client.pixQrCode(p.id)).catch(() => null)
      return { externalId: p.id, kind: 'pix', pixPayload: qr?.payload ?? null, pixQrBase64: qr?.encodedImage ?? null, url: p.invoiceUrl ?? null }
    },
    async createCheckout(input): Promise<ChargeResult> {
      const p = await createPayment(input, 'UNDEFINED')
      return { externalId: p.id, kind: 'checkout', url: p.invoiceUrl ?? null }
    },
    async handleWebhook(req: WebhookRequest): Promise<PaymentUpdate | null> {
      const got = req.header('asaas-access-token') || ''
      if (!cfg.webhookToken || !got || !safeEqual(got, cfg.webhookToken)) throw new WebhookAuthError('token inválido')
      let b: { id?: string; event?: string; payment?: AsaasPayment } = {}
      try {
        b = JSON.parse(req.rawBody || '{}')
      } catch {
        return null
      }
      if (!b.event?.startsWith('PAYMENT_') || !b.payment?.id) return null
      const state = asaasEventState(b.event, b.payment)
      if (!state) return null
      return {
        eventId: `asaas:${b.id || `${b.payment.id}:${b.event}`}`,
        orderRef: b.payment.externalReference || null,
        externalId: b.payment.id,
        state,
        method: b.payment.billingType === 'PIX' ? 'pix' : b.payment.billingType === 'CREDIT_CARD' ? 'credit_card' : b.payment.billingType === 'BOLETO' ? 'boleto' : null,
        amountCents: Math.round(Number(b.payment.value) * 100),
      }
    },
    async refund(externalId) {
      await wrap(client.request('POST', `/payments/${encodeURIComponent(externalId)}/refund`, {}))
    },
  }
}
