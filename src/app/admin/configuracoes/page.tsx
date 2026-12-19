import type { Metadata } from 'next'
import { requireSuperadmin } from '@/lib/auth'
import { hasEncryptionKey } from '@/lib/crypto'
import { publicOrigin } from '@/lib/request'
import { getSettings, webhookToken } from '@/lib/settings'
import SettingsView from './SettingsView'

export const metadata: Metadata = { title: 'Configurações' }
export const dynamic = 'force-dynamic'

export default async function ConfiguracoesPage() {
  await requireSuperadmin()
  const s = await getSettings()
  return (
    <SettingsView
      encryptionReady={hasEncryptionKey()}
      asaas={{
        configured: !!s.asaasApiKeyEnc,
        env: s.asaasEnv,
        last4: s.asaasApiKeyLast4,
        accountName: s.asaasAccountName,
        checkedAt: s.asaasCheckedAt?.toISOString() ?? null,
      }}
      webhook={{ url: `${await publicOrigin()}/api/webhooks/asaas`, token: webhookToken(s), id: s.asaasWebhookId, syncedAt: s.asaasWebhookSyncedAt?.toISOString() ?? null, error: s.asaasWebhookError }}
      billing={{
        preference: s.billingPreference,
        eligibility: s.pixAutomaticEligibility,
        ineligibleReasons: s.pixAutomaticIneligibleReasons,
        defaultDueDay: s.defaultDueDay,
        finePercent: s.finePercent ? s.finePercent.toString().replace('.', ',') : '',
        interestPercent: s.interestPercent ? s.interestPercent.toString().replace('.', ',') : '',
      }}
    />
  )
}
