import type { Metadata } from 'next'
import { prisma } from '@/lib/db'
import { panelContext } from '@/lib/store-context'
import { publicOrigin } from '@/lib/request'
import { webhookUrl } from '@/lib/payments'
import NoStore from '@/components/painel/NoStore'
import PaymentsView from './PaymentsView'

export const metadata: Metadata = { title: 'Pagamentos' }
export const dynamic = 'force-dynamic'

export default async function PagamentosPage() {
  const { store } = await panelContext()
  if (!store) return <NoStore />
  const accounts = await prisma.storePaymentAccount.findMany({ where: { storeId: store.id } })
  const origin = await publicOrigin()
  const view = (p: 'MERCADO_PAGO' | 'INFINITEPAY' | 'ASAAS') => {
    const a = accounts.find((x) => x.provider === p)
    return a
      ? {
          configured: !!(a.credentialEnc || a.handle), active: a.active, last4: a.credentialLast4, handle: a.handle, accountName: a.accountName,
          checkedAt: a.checkedAt?.toISOString() ?? null, lastError: a.lastError, hasSecret: !!a.webhookSecretEnc,
          webhookOk: p === 'ASAAS' ? !!a.webhookExternalId && !a.webhookError : !!a.webhookSyncedAt, webhookError: a.webhookError,
          webhookSyncedAt: a.webhookSyncedAt?.toISOString() ?? null,
        }
      : null
  }
  return (
    <PaymentsView
      defaultProvider={store.defaultPaymentProvider}
      mp={view('MERCADO_PAGO')}
      ip={view('INFINITEPAY')}
      asaas={view('ASAAS')}
      urls={{ mp: webhookUrl(origin, store.id, 'MERCADO_PAGO'), asaas: webhookUrl(origin, store.id, 'ASAAS'), ip: webhookUrl(origin, store.id, 'INFINITEPAY') }}
    />
  )
}
