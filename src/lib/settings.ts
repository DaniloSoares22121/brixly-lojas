import 'server-only'
import { prisma } from './db'
import { decrypt } from './crypto'
import { AsaasClient } from './asaas'

export async function getSettings() {
  return prisma.settings.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} })
}

export type SettingsRow = Awaited<ReturnType<typeof getSettings>>

export function webhookToken(s: SettingsRow): string | null {
  if (!s.webhookTokenEnc) return null
  try {
    return decrypt(s.webhookTokenEnc)
  } catch {
    return null
  }
}

/** Cliente do Asaas com a chave salva, ou null se ainda não configurado. */
export function asaasFromSettings(s: SettingsRow): AsaasClient | null {
  if (!s.asaasApiKeyEnc) return null
  return new AsaasClient({ apiKey: decrypt(s.asaasApiKeyEnc), env: s.asaasEnv })
}
