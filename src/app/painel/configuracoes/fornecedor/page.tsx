import type { Metadata } from 'next'
import { prisma } from '@/lib/db'
import { panelContext } from '@/lib/store-context'
import NoStore from '@/components/painel/NoStore'
import SupplierView from './SupplierView'

export const metadata: Metadata = { title: 'Fornecedor' }
export const dynamic = 'force-dynamic'

export default async function FornecedorPage() {
  const { store } = await panelContext()
  if (!store) return <NoStore />
  const conn = await prisma.supplierConnection.findUnique({ where: { storeId: store.id } })
  const [products, active, queued, catalog] = await Promise.all([
    prisma.product.count({ where: { storeId: store.id, source: 'SUPPLIER' } }),
    prisma.product.count({ where: { storeId: store.id, source: 'SUPPLIER', active: true } }),
    prisma.job.count({ where: { OR: [{ storeId: store.id, type: 'supplier.sync' }, { type: 'catalog.sync' }], status: { in: ['PENDING', 'RUNNING'] } } }),
    prisma.supplierCatalogState.findUnique({ where: { provider: 'DROPSYSTEM' } }),
  ])
  return (
    <SupplierView
      autoPublish={store.autoPublishNew}
      conn={conn ? {
        email: conn.email, status: conn.status, autoSync: conn.autoSync, syncing: conn.syncing || !!catalog?.syncing, queued: queued > 0, lastSyncAt: conn.lastSyncAt?.toISOString() ?? null,
        lastSyncOk: conn.lastSyncOk, lastSyncError: conn.lastSyncError, progress: (conn.syncProgress as Record<string, number | string> | null) ?? null, connectedAt: conn.createdAt.toISOString(), accountNote: conn.accountNote,
      } : null}
      products={products}
      catalog={catalog ? { lastSyncedAt: catalog.lastSyncedAt?.toISOString() ?? null, count: catalog.productCount, ok: catalog.lastSyncOk, syncing: catalog.syncing } : null}
      activeProducts={active}
    />
  )
}
