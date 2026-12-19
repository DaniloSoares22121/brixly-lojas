// Monta o provedor a partir da conta salva da loja (segredos decifrados só aqui, na hora de usar).
import type { StorePaymentAccount } from '@prisma/client'
import { decrypt } from '../crypto'
import { asaasStore } from './asaas'
import { infinitePay } from './infinitepay'
import { mercadoPago } from './mercadopago'
import type { HttpFetch, PaymentProviderImpl, ProviderId } from './types'

export const PROVIDERS: ProviderId[] = ['MERCADO_PAGO', 'INFINITEPAY', 'ASAAS']

export const PROVIDER_SLUG: Record<ProviderId, string> = { MERCADO_PAGO: 'mercado-pago', INFINITEPAY: 'infinitepay', ASAAS: 'asaas' }

export function providerFromSlug(slug: string): ProviderId | null {
  return (Object.entries(PROVIDER_SLUG).find(([, s]) => s === slug)?.[0] as ProviderId) ?? null
}

const dec = (s: string | null) => (s ? decrypt(s) : null)

export function providerFor(acc: StorePaymentAccount, fetch?: HttpFetch): PaymentProviderImpl | null {
  switch (acc.provider) {
    case 'MERCADO_PAGO':
      return acc.credentialEnc ? mercadoPago({ accessToken: decrypt(acc.credentialEnc), webhookSecret: dec(acc.webhookSecretEnc), fetch }) : null
    case 'ASAAS':
      return acc.credentialEnc ? asaasStore({ apiKey: decrypt(acc.credentialEnc), webhookToken: dec(acc.webhookSecretEnc), fetch }) : null
    case 'INFINITEPAY':
      return acc.handle ? infinitePay({ handle: acc.handle, webhookToken: dec(acc.webhookSecretEnc), fetch }) : null
  }
}

/** URL do webhook desta loja para o provedor (a InfinitePay leva o token na própria URL). */
export function webhookUrl(origin: string, storeId: string, provider: ProviderId, infiniteToken?: string | null) {
  const base = `${origin}/api/pagamentos/${PROVIDER_SLUG[provider]}/${storeId}`
  return provider === 'INFINITEPAY' && infiniteToken ? `${base}?t=${encodeURIComponent(infiniteToken)}` : base
}
