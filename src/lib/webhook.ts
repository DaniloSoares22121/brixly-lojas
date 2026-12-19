// Processa os eventos do webhook do Asaas. Idempotente: cada evento (pelo "id") é aplicado uma vez só.
// O armazenamento é injetado (WebhookStore) para poder testar sem banco.
import { createHash } from 'node:crypto'
import { mapPaymentStatus, type AsaasPayment } from './asaas'

export type ChargeStatusName = 'PENDING' | 'PAID' | 'OVERDUE' | 'REFUNDED' | 'CANCELLED'

export interface ChargeUpsert {
  clientId: string
  referenceMonth: string
  amountCents: number
  dueDate: Date
  status: ChargeStatusName
  asaasStatus: string
  asaasSubscriptionId: string | null
  invoiceUrl: string | null
  paidAt: Date | null
}

export interface WebhookStore {
  /** Grava o id do evento; false se já existia (duplicado). */
  claimEvent(id: string, event: string): Promise<boolean>
  releaseEvent(id: string): Promise<void>
  markProcessed(id: string): Promise<void>
  findClientIdByCustomer(customerId: string): Promise<string | null>
  findClientIdByAuthorization(authorizationId: string): Promise<string | null>
  getChargeStatus(paymentId: string): Promise<ChargeStatusName | null>
  upsertCharge(paymentId: string, data: ChargeUpsert): Promise<void>
  updateClientPix(clientId: string, data: { pixAuthorizationId: string; pixAuthorizationStatus: string }): Promise<void>
  setEligibility(status: string, reasons: string | null): Promise<void>
  audit(entry: { action: string; summary: string; clientId?: string | null; meta?: Record<string, unknown> }): Promise<void>
}

export interface AsaasWebhookBody {
  id?: string
  event?: string
  dateCreated?: string
  payment?: AsaasPayment
  authorization?: { id: string; status?: string; customerId?: string; subscriptionId?: string | null }
  paymentInstruction?: { id: string; status?: string; paymentId?: string; authorization?: { id: string } }
  eligibility?: { status?: string; ineligibleReasons?: string[] | string | null }
}

export type WebhookResult = { result: 'processed' | 'duplicate' | 'ignored'; event: string; eventId: string }

export function eventIdOf(body: AsaasWebhookBody, raw: string) {
  return body.id && typeof body.id === 'string' ? body.id : `sha256:${createHash('sha256').update(raw).digest('hex')}`
}

const AUTH_STATUS_BY_EVENT: Record<string, string> = {
  PIX_AUTOMATIC_RECURRING_AUTHORIZATION_CREATED: 'CREATED',
  PIX_AUTOMATIC_RECURRING_AUTHORIZATION_ACTIVATED: 'ACTIVE',
  PIX_AUTOMATIC_RECURRING_AUTHORIZATION_CANCELLED: 'CANCELLED',
  PIX_AUTOMATIC_RECURRING_AUTHORIZATION_EXPIRED: 'EXPIRED',
  PIX_AUTOMATIC_RECURRING_AUTHORIZATION_REFUSED: 'REFUSED',
}

function dateOnly(s: string) {
  const [y, m, d] = s.slice(0, 10).split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d))
}

/** Data de pagamento do Asaas ("AAAA-MM-DD"), guardada como meio-dia de Brasília para cair no dia certo. */
function paidDate(p: AsaasPayment): Date | null {
  const s = p.clientPaymentDate || p.paymentDate || p.confirmedDate
  if (!s) return null
  return new Date(`${s.slice(0, 10)}T15:00:00Z`)
}

export async function processAsaasWebhook(store: WebhookStore, body: AsaasWebhookBody, raw: string): Promise<WebhookResult> {
  const event = String(body.event || '')
  const eventId = eventIdOf(body, raw)
  if (!event) return { result: 'ignored', event, eventId }

  if (!(await store.claimEvent(eventId, event))) return { result: 'duplicate', event, eventId }

  try {
    const handled = await apply(store, event, body)
    await store.markProcessed(eventId)
    return { result: handled ? 'processed' : 'ignored', event, eventId }
  } catch (e) {
    // Libera para o Asaas reenviar e tentarmos de novo.
    await store.releaseEvent(eventId)
    throw e
  }
}

async function apply(store: WebhookStore, event: string, body: AsaasWebhookBody): Promise<boolean> {
  if (event.startsWith('PAYMENT_') && body.payment?.id) {
    const p = body.payment
    const clientId = await store.findClientIdByCustomer(p.customer)
    if (!clientId) return false // cobrança de alguém que não é cliente da plataforma

    let status: ChargeStatusName = mapPaymentStatus(p.status)
    if (event === 'PAYMENT_DELETED' || p.deleted) status = 'CANCELLED'
    if (event === 'PAYMENT_REFUNDED') status = 'REFUNDED'
    if (event === 'PAYMENT_RECEIVED' || event === 'PAYMENT_CONFIRMED') status = 'PAID'
    if (event === 'PAYMENT_OVERDUE') status = 'OVERDUE'

    // Eventos podem chegar fora de ordem: um "criado/atualizado/vencido" atrasado não desfaz um pagamento.
    const current = await store.getChargeStatus(p.id)
    const explicit = ['PAYMENT_DELETED', 'PAYMENT_REFUNDED', 'PAYMENT_RESTORED', 'PAYMENT_RECEIVED_IN_CASH_UNDONE', 'PAYMENT_CHARGEBACK_REQUESTED', 'PAYMENT_PARTIALLY_REFUNDED']
    if (current === 'PAID' && (status === 'PENDING' || status === 'OVERDUE') && !explicit.includes(event)) status = 'PAID'

    const due = dateOnly(p.dueDate)
    await store.upsertCharge(p.id, {
      clientId,
      referenceMonth: p.dueDate.slice(0, 7),
      amountCents: Math.round(Number(p.value) * 100),
      dueDate: due,
      status,
      asaasStatus: p.status,
      asaasSubscriptionId: p.subscription || null,
      invoiceUrl: p.invoiceUrl || null,
      paidAt: status === 'PAID' ? paidDate(p) ?? new Date() : null,
    })
    if (event === 'PAYMENT_RECEIVED' || event === 'PAYMENT_CONFIRMED' || event === 'PAYMENT_OVERDUE' || event === 'PAYMENT_REFUNDED') {
      const label = { PAYMENT_RECEIVED: 'recebida', PAYMENT_CONFIRMED: 'confirmada', PAYMENT_OVERDUE: 'vencida', PAYMENT_REFUNDED: 'estornada' }[event]
      await store.audit({ action: `charge.${event.toLowerCase()}`, summary: `Mensalidade ${label} (${p.dueDate.slice(0, 7)})`, clientId, meta: { paymentId: p.id, value: p.value } })
    }
    return true
  }

  if (event in AUTH_STATUS_BY_EVENT && body.authorization?.id) {
    const a = body.authorization
    const clientId = (await store.findClientIdByAuthorization(a.id)) || (a.customerId ? await store.findClientIdByCustomer(a.customerId) : null)
    if (!clientId) return false
    const status = AUTH_STATUS_BY_EVENT[event]
    await store.updateClientPix(clientId, { pixAuthorizationId: a.id, pixAuthorizationStatus: status })
    const label: Record<string, string> = { CREATED: 'criada', ACTIVE: 'ativada', CANCELLED: 'cancelada', EXPIRED: 'expirada', REFUSED: 'recusada' }
    await store.audit({ action: 'pix_automatico.authorization', summary: `Autorização do Pix Automático ${label[status]}`, clientId, meta: { authorizationId: a.id, status } })
    return true
  }

  if (event === 'PIX_AUTOMATIC_RECURRING_ELIGIBILITY_UPDATED' && body.eligibility?.status) {
    const r = body.eligibility.ineligibleReasons
    await store.setEligibility(body.eligibility.status, Array.isArray(r) ? r.join(', ') : r || null)
    await store.audit({ action: 'pix_automatico.eligibility', summary: `Elegibilidade do Pix Automático: ${body.eligibility.status}` })
    return true
  }

  // Instruções de pagamento: o dinheiro é refletido pelos eventos PAYMENT_*; aqui só registramos recusas.
  if (event === 'PIX_AUTOMATIC_RECURRING_PAYMENT_INSTRUCTION_REFUSED' && body.paymentInstruction?.authorization?.id) {
    const clientId = await store.findClientIdByAuthorization(body.paymentInstruction.authorization.id)
    if (!clientId) return false
    await store.audit({ action: 'pix_automatico.instruction_refused', summary: 'Débito do Pix Automático recusado pelo banco do cliente', clientId, meta: { instructionId: body.paymentInstruction.id } })
    return true
  }

  return false
}
