// Configura o webhook do Asaas SOZINHO quando a chave é salva (sem passo manual no painel do Asaas).
//   GET  /v3/webhooks       → procura um webhook com a nossa URL (idempotente: nunca cria dois)
//   POST /v3/webhooks       → cria (name, url, email, enabled, interrupted, sendType, authToken, events)
//   PUT  /v3/webhooks/{id}  → atualiza o existente (token novo, eventos, reativa a fila: interrupted=false)
// Docs: https://docs.asaas.com/docs/criar-novo-webhook-pela-api · https://docs.asaas.com/reference/criar-novo-webhook
// Limite do Asaas: até 10 webhooks por conta.
import { randomBytes } from 'node:crypto'
import { AsaasError, type AsaasClient, type AsaasWebhook } from './asaas'

/** Eventos do webhook da PLATAFORMA (mensalidades + Pix Automático). https://docs.asaas.com/docs/payment-events */
export const PLATFORM_EVENTS = [
  'PAYMENT_CREATED', 'PAYMENT_UPDATED', 'PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED', 'PAYMENT_OVERDUE', 'PAYMENT_DELETED', 'PAYMENT_RESTORED',
  'PAYMENT_REFUNDED', 'PAYMENT_PARTIALLY_REFUNDED', 'PAYMENT_REFUND_IN_PROGRESS', 'PAYMENT_RECEIVED_IN_CASH_UNDONE', 'PAYMENT_CHARGEBACK_REQUESTED',
  'PIX_AUTOMATIC_RECURRING_ELIGIBILITY_UPDATED',
  'PIX_AUTOMATIC_RECURRING_AUTHORIZATION_CREATED', 'PIX_AUTOMATIC_RECURRING_AUTHORIZATION_ACTIVATED', 'PIX_AUTOMATIC_RECURRING_AUTHORIZATION_CANCELLED',
  'PIX_AUTOMATIC_RECURRING_AUTHORIZATION_EXPIRED', 'PIX_AUTOMATIC_RECURRING_AUTHORIZATION_REFUSED',
  'PIX_AUTOMATIC_RECURRING_PAYMENT_INSTRUCTION_CREATED', 'PIX_AUTOMATIC_RECURRING_PAYMENT_INSTRUCTION_SCHEDULED',
  'PIX_AUTOMATIC_RECURRING_PAYMENT_INSTRUCTION_REFUSED', 'PIX_AUTOMATIC_RECURRING_PAYMENT_INSTRUCTION_CANCELLED',
]

/** Eventos do webhook de cada LOJA (pagamentos dos pedidos). */
export const STORE_EVENTS = [
  'PAYMENT_CREATED', 'PAYMENT_UPDATED', 'PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED', 'PAYMENT_OVERDUE', 'PAYMENT_DELETED', 'PAYMENT_RESTORED',
  'PAYMENT_REFUNDED', 'PAYMENT_PARTIALLY_REFUNDED', 'PAYMENT_CHARGEBACK_REQUESTED',
]

/**
 * Regras do authToken do Asaas (changelog "Validação de complexidade em tokens de webhook"): "Entre 32 e 255
 * caracteres; Nenhum espaço em branco; Ausência de sequências numéricas (ex: 12345) ou 4 letras repetidas. Não pode ser
 * uma chave de API Asaas." Aqui somos mais rígidos: nada de 4 caracteres iguais seguidos nem 4 em sequência (1234,
 * abcd, 4321, dcba), para não depender da interpretação do Asaas.
 */
export function isValidAsaasToken(t: string) {
  if (t.length < 32 || t.length > 255 || /\s/.test(t) || t.startsWith('$aact_')) return false
  if (/(.)\1{3}/.test(t)) return false
  const s = t.toLowerCase()
  for (let i = 0; i + 3 < s.length; i++) {
    const c = [0, 1, 2, 3].map((k) => s.charCodeAt(i + k))
    const alnum = c.every((x) => (x >= 48 && x <= 57) || (x >= 97 && x <= 122))
    if (!alnum) continue
    if (c[1] - c[0] === 1 && c[2] - c[1] === 1 && c[3] - c[2] === 1) return false
    if (c[0] - c[1] === 1 && c[1] - c[2] === 1 && c[2] - c[3] === 1) return false
  }
  return true
}

/** Token aleatório de 48 caracteres que passa nas regras do Asaas. */
export function generateAsaasToken(rand: (n: number) => Buffer = randomBytes): string {
  for (let i = 0; i < 100; i++) {
    const t = rand(36).toString('base64url').slice(0, 48)
    if (isValidAsaasToken(t)) return t
  }
  throw new Error('Não consegui gerar um token válido para o webhook.')
}

const norm = (u: string) => u.trim().replace(/\/+$/, '').toLowerCase()

export type EnsureResult = { ok: true; id: string; action: 'created' | 'updated' } | { ok: false; error: string }

/** Cria ou atualiza (pela URL) o webhook no Asaas. Nunca lança: devolve o erro para mostrar na tela. */
export async function ensureAsaasWebhook(client: Pick<AsaasClient, 'listWebhooks' | 'createWebhook' | 'updateWebhook'>, cfg: {
  name: string; url: string; email: string; authToken: string; events: string[]; knownId?: string | null
}): Promise<EnsureResult> {
  try {
    let found: AsaasWebhook | undefined
    for (let offset = 0; offset < 1000; offset += 100) {
      const page = await client.listWebhooks(offset, 100)
      found = page.data.find((w) => (cfg.knownId && w.id === cfg.knownId) || norm(w.url) === norm(cfg.url))
      if (found || !page.hasMore) break
    }
    const body = { name: cfg.name, url: cfg.url, email: cfg.email, enabled: true, interrupted: false, apiVersion: 3, authToken: cfg.authToken, sendType: 'SEQUENTIALLY' as const, events: cfg.events }
    if (found) {
      const w = await client.updateWebhook(found.id, body)
      return { ok: true, id: w.id || found.id, action: 'updated' }
    }
    const w = await client.createWebhook(body)
    return { ok: true, id: w.id, action: 'created' }
  } catch (e) {
    const msg = e instanceof AsaasError ? e.message : (e as Error).message
    return { ok: false, error: `Não consegui configurar o webhook no Asaas: ${msg}`.slice(0, 400) }
  }
}
