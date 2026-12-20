import type { Metadata } from 'next'
import { prisma } from '@/lib/db'
import { financioWhatsapp } from '@/lib/agent/link'
import { panelContext } from '@/lib/store-context'
import NoStore from '@/components/painel/NoStore'
import FinancioView from './FinancioView'

export const metadata: Metadata = { title: 'Financio (WhatsApp)' }
export const dynamic = 'force-dynamic'

export default async function FinancioPage() {
  const { store } = await panelContext()
  if (!store) return <NoStore />
  const [link, supplier, ml] = await Promise.all([
    prisma.agentLink.findUnique({ where: { storeId: store.id } }),
    prisma.supplierConnection.findUnique({ where: { storeId: store.id }, select: { autoSendOrders: true, status: true } }),
    prisma.mlConnection.findUnique({ where: { storeId: store.id }, select: { status: true, nickname: true } }),
  ])
  const phone = financioWhatsapp()
  return (
    <FinancioView
      ready={!!phone}
      phone={phone ? `+${phone}` : null}
      link={link ? { linkedAt: link.linkedAt.toISOString(), lastUsedAt: link.lastUsedAt?.toISOString() ?? null, phone: link.phone } : null}
      supplier={supplier ? { connected: supplier.status === 'CONNECTED', autoSend: supplier.autoSendOrders } : null}
      ml={ml ? { connected: ml.status === 'CONNECTED', nickname: ml.nickname } : null}
    />
  )
}
