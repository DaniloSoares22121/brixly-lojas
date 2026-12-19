// Interface comum dos meios de pagamento da loja (Mercado Pago, InfinitePay, Asaas). Só PRODUÇÃO: não existe opção
// de sandbox em lugar nenhum do painel do lojista.

export type ProviderId = 'MERCADO_PAGO' | 'INFINITEPAY' | 'ASAAS'

export const PROVIDER_LABEL: Record<ProviderId, string> = {
  MERCADO_PAGO: 'Mercado Pago',
  INFINITEPAY: 'InfinitePay',
  ASAAS: 'Asaas',
}

export type HttpFetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<{
  ok: boolean
  status: number
  text(): Promise<string>
}>

export interface ChargeInput {
  /** id do pedido no Brixly (vai como referência externa) */
  orderId: string
  orderNumber: number | null
  amountCents: number
  description: string
  customer: { name: string; email?: string | null; cpf?: string | null; phone?: string | null }
  items: { title: string; quantity: number; unitPriceCents: number }[]
  /** URL do webhook desta loja/provedor (https) */
  notificationUrl: string
  /** Para onde o comprador volta depois de pagar */
  redirectUrl?: string
}

export interface ChargeResult {
  externalId: string | null
  kind: 'pix' | 'checkout'
  pixPayload?: string | null
  pixQrBase64?: string | null
  url?: string | null
}

export interface WebhookRequest {
  header(name: string): string | null
  query: URLSearchParams
  rawBody: string
}

export type PaymentState = 'PENDING' | 'PAID' | 'REFUNDED' | 'CANCELLED'

/** O que um webhook verificado diz sobre um pagamento. */
export interface PaymentUpdate {
  /** id único do evento (idempotência) */
  eventId: string
  /** id do pedido no Brixly (referência externa), se veio */
  orderRef: string | null
  /** id do pagamento no provedor */
  externalId: string | null
  state: PaymentState
  method?: string | null
  amountCents?: number | null
}

export class WebhookAuthError extends Error {}
export class ProviderError extends Error {
  constructor(message: string, public status = 0) {
    super(message)
  }
}

export interface PaymentProviderImpl {
  id: ProviderId
  /** Cobrança Pix direta (QR + copia e cola). InfinitePay não tem: cai no checkout. */
  createPixCharge(input: ChargeInput): Promise<ChargeResult>
  /** Link de pagamento (o comprador escolhe Pix ou cartão). */
  createCheckout(input: ChargeInput): Promise<ChargeResult>
  /** Verifica e interpreta o webhook. null = evento que não interessa. Lança WebhookAuthError se não for autêntico. */
  handleWebhook(req: WebhookRequest): Promise<PaymentUpdate | null>
  /** Estorno (Mercado Pago e Asaas). InfinitePay não tem API de estorno. */
  refund?(externalId: string, amountCents?: number): Promise<void>
}

export async function readJson(res: { text(): Promise<string> }) {
  const t = await res.text()
  try {
    return t ? JSON.parse(t) : null
  } catch {
    return t
  }
}
