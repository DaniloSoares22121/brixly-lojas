// Cliente HTTP da API v3 do Asaas (https://docs.asaas.com). Sem dependências do Next nem do banco,
// para poder ser testado com um fetch falso.

export type AsaasEnvName = 'SANDBOX' | 'PRODUCTION'

export const ASAAS_BASE: Record<AsaasEnvName, string> = {
  SANDBOX: 'https://api-sandbox.asaas.com/v3',
  PRODUCTION: 'https://api.asaas.com/v3',
}

export class AsaasError extends Error {
  constructor(message: string, public status: number, public code?: string, public body?: unknown) {
    super(message)
    this.name = 'AsaasError'
  }
}

export interface AsaasList<T> {
  object: 'list'
  hasMore: boolean
  totalCount: number
  limit: number
  offset: number
  data: T[]
}

export interface AsaasCustomer { id: string; name: string; cpfCnpj?: string; email?: string; externalReference?: string | null; deleted?: boolean }

export interface AsaasPayment {
  id: string
  customer: string
  subscription?: string | null
  value: number
  dueDate: string
  status: string
  billingType?: string
  invoiceUrl?: string | null
  externalReference?: string | null
  paymentDate?: string | null
  clientPaymentDate?: string | null
  confirmedDate?: string | null
  deleted?: boolean
}

export interface AsaasSubscription { id: string; customer: string; value: number; nextDueDate: string; cycle: string; status: string; billingType: string }

export interface AsaasPixQrCode { encodedImage: string; payload: string; expirationDate?: string | null }

export type PixAutomaticStatus = 'CREATED' | 'ACTIVE' | 'CANCELLED' | 'REFUSED' | 'EXPIRED'

export interface AsaasPixAutomaticAuthorization {
  id: string
  status: PixAutomaticStatus
  customerId: string
  subscriptionId?: string | null
  contractId?: string
  frequency?: string
  value?: number | null
  startDate?: string
  finishDate?: string | null
  payload?: string | null
  encodedImage?: string | null
  originType?: string
  paymentCreationMode?: 'MANUAL' | 'SUBSCRIPTION'
  immediateQrCode?: { conciliationIdentifier?: string; expirationDate?: string } | null
}

export interface AsaasWebhookInput {
  name: string
  url: string
  email: string
  enabled: boolean
  interrupted: boolean
  apiVersion?: number
  authToken?: string
  sendType: 'SEQUENTIALLY' | 'NON_SEQUENTIALLY'
  events: string[]
}
export interface AsaasWebhook { id: string; name?: string; url: string; email?: string; enabled?: boolean; interrupted?: boolean; hasAuthToken?: boolean; sendType?: string; events?: string[] }

export interface AsaasCommercialInfo { name?: string; companyName?: string; personType?: 'FISICA' | 'JURIDICA'; status?: string; cpfCnpj?: string; email?: string }

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<{
  ok: boolean
  status: number
  text(): Promise<string>
}>

export interface AsaasClientOptions {
  apiKey: string
  env: AsaasEnvName
  fetch?: FetchLike
  timeoutMs?: number
  userAgent?: string
}

export class AsaasClient {
  private base: string
  private fetchImpl: FetchLike
  constructor(private opts: AsaasClientOptions) {
    if (!opts.apiKey) throw new Error('Chave da API do Asaas não configurada.')
    this.base = ASAAS_BASE[opts.env]
    this.fetchImpl = opts.fetch ?? (globalThis.fetch as unknown as FetchLike)
  }

  async request<T>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown, query?: Record<string, string | number | undefined>): Promise<T> {
    const qs = query
      ? '?' + Object.entries(query).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join('&')
      : ''
    const headers: Record<string, string> = {
      access_token: this.opts.apiKey,
      'User-Agent': this.opts.userAgent || 'BrixlyLojas/1.0',
      Accept: 'application/json',
    }
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), this.opts.timeoutMs ?? 20000)
    let res
    try {
      res = await this.fetchImpl(`${this.base}${path}${qs === '?' ? '' : qs}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: ctrl.signal,
      })
    } catch (e) {
      throw new AsaasError(`Não foi possível falar com o Asaas: ${(e as Error).message}`, 0)
    } finally {
      clearTimeout(timer)
    }
    const text = await res.text()
    let json: unknown = null
    try {
      json = text ? JSON.parse(text) : null
    } catch {
      json = text
    }
    if (!res.ok) {
      const err = (json as { errors?: { code?: string; description?: string }[] } | null)?.errors?.[0]
      const msg =
        res.status === 401 ? 'Chave da API do Asaas inválida ou de outro ambiente (sandbox × produção).' : err?.description || `Asaas respondeu HTTP ${res.status}.`
      throw new AsaasError(msg, res.status, err?.code, json)
    }
    return json as T
  }

  // ---- Conta ----
  commercialInfo() {
    return this.request<AsaasCommercialInfo>('GET', '/myAccount/commercialInfo/')
  }
  balance() {
    return this.request<{ balance: number }>('GET', '/finance/balance')
  }

  // ---- Clientes ----
  findCustomersByCpf(cpfCnpj: string) {
    return this.request<AsaasList<AsaasCustomer>>('GET', '/customers', undefined, { cpfCnpj })
  }
  createCustomer(input: { name: string; cpfCnpj: string; email?: string; mobilePhone?: string; externalReference?: string; notificationDisabled?: boolean }) {
    return this.request<AsaasCustomer>('POST', '/customers', input)
  }
  updateCustomer(id: string, input: Partial<{ name: string; email: string; mobilePhone: string }>) {
    return this.request<AsaasCustomer>('PUT', `/customers/${encodeURIComponent(id)}`, input)
  }

  // ---- Assinaturas ----
  createSubscription(input: {
    customer: string
    billingType: 'PIX' | 'BOLETO' | 'UNDEFINED'
    value: number
    nextDueDate: string
    cycle: 'MONTHLY'
    description?: string
    externalReference?: string
    fine?: { value: number; type?: 'PERCENTAGE' | 'FIXED' }
    interest?: { value: number }
    pixAutomaticAuthorizationMode?: 'DISABLED' | 'OPTIONAL' | 'REQUIRED'
  }) {
    return this.request<AsaasSubscription>('POST', '/subscriptions', input)
  }
  updateSubscription(id: string, input: { value?: number; updatePendingPayments?: boolean; description?: string }) {
    return this.request<AsaasSubscription>('PUT', `/subscriptions/${encodeURIComponent(id)}`, input)
  }
  subscriptionPayments(id: string) {
    return this.request<AsaasList<AsaasPayment>>('GET', `/subscriptions/${encodeURIComponent(id)}/payments`)
  }

  // ---- Cobranças ----
  createPayment(input: {
    customer: string
    billingType: 'PIX'
    value: number
    dueDate: string
    description?: string
    externalReference?: string
    pixAutomaticAuthorizationId?: string
  }) {
    return this.request<AsaasPayment>('POST', '/payments', input)
  }
  getPayment(id: string) {
    return this.request<AsaasPayment>('GET', `/payments/${encodeURIComponent(id)}`)
  }
  pixQrCode(paymentId: string) {
    return this.request<AsaasPixQrCode>('GET', `/payments/${encodeURIComponent(paymentId)}/pixQrCode`)
  }

  // ---- Webhooks (https://docs.asaas.com/reference/listar-webhooks · criar-novo-webhook · atualizar-webhook-existente) ----
  listWebhooks(offset = 0, limit = 100) {
    return this.request<AsaasList<AsaasWebhook>>('GET', '/webhooks', undefined, { offset, limit })
  }
  createWebhook(input: AsaasWebhookInput) {
    return this.request<AsaasWebhook>('POST', '/webhooks', input)
  }
  updateWebhook(id: string, input: Partial<AsaasWebhookInput>) {
    return this.request<AsaasWebhook>('PUT', `/webhooks/${encodeURIComponent(id)}`, input)
  }

  // ---- Pix Automático ----
  listPixAutomaticAuthorizations(q: { subscriptionId?: string; customerId?: string; status?: PixAutomaticStatus; limit?: number }) {
    return this.request<AsaasList<AsaasPixAutomaticAuthorization>>('GET', '/pix/automatic/authorizations', undefined, q)
  }
  getPixAutomaticAuthorization(id: string) {
    return this.request<AsaasPixAutomaticAuthorization>('GET', `/pix/automatic/authorizations/${encodeURIComponent(id)}`)
  }
  createPixAutomaticAuthorization(input: {
    customerId: string
    frequency: 'MONTHLY'
    contractId: string
    startDate: string
    value?: number
    description?: string
    immediateQrCode: { expirationSeconds: number; originalValue: number; description?: string }
    paymentCreationMode?: 'MANUAL' | 'SUBSCRIPTION'
  }) {
    return this.request<AsaasPixAutomaticAuthorization>('POST', '/pix/automatic/authorizations', input)
  }
  cancelPixAutomaticAuthorization(id: string) {
    return this.request<AsaasPixAutomaticAuthorization>('DELETE', `/pix/automatic/authorizations/${encodeURIComponent(id)}`)
  }
}

/** Status de cobrança do Asaas → status interno. */
export function mapPaymentStatus(s: string): 'PENDING' | 'PAID' | 'OVERDUE' | 'REFUNDED' | 'CANCELLED' {
  switch (s) {
    case 'RECEIVED':
    case 'CONFIRMED':
    case 'RECEIVED_IN_CASH':
    case 'DUNNING_RECEIVED':
      return 'PAID'
    case 'OVERDUE':
    case 'DUNNING_REQUESTED':
      return 'OVERDUE'
    case 'REFUNDED':
    case 'REFUND_REQUESTED':
    case 'REFUND_IN_PROGRESS':
    case 'CHARGEBACK_REQUESTED':
    case 'CHARGEBACK_DISPUTE':
    case 'AWAITING_CHARGEBACK_REVERSAL':
      return 'REFUNDED'
    default:
      return 'PENDING'
  }
}
