import { cookies } from 'next/headers'
import PanelShell from '@/components/painel/PanelShell'
import { ToastProvider } from '@/components/ui/client'
import { prisma } from '@/lib/db'
import { panelContext } from '@/lib/store-context'

export const dynamic = 'force-dynamic'

export default async function PainelLayout({ children }: { children: React.ReactNode }) {
  const { viewer, stores, store } = await panelContext()

  // Último acesso: só quando é o próprio cliente (o suporte nunca conta como acesso), no máx. a cada 5 min.
  if (viewer.mode === 'client') {
    await prisma.client.updateMany({
      where: { id: viewer.client.id, OR: [{ lastAccessAt: null }, { lastAccessAt: { lt: new Date(Date.now() - 5 * 60_000) } }] },
      data: { lastAccessAt: new Date() },
    })
  }
  const collapsed = (await cookies()).get('bl_sidebar')?.value === '1'

  return (
    <ToastProvider>
      <PanelShell
        user={{ name: viewer.client.name, email: viewer.client.email }}
        stores={stores.map((s) => ({ id: s.id, name: s.name, slug: s.slug, status: s.status }))}
        currentStoreId={store?.id ?? null}
        support={viewer.mode === 'support' ? { adminName: viewer.superadmin.name } : null}
        initialCollapsed={collapsed}>
        {children}
      </PanelShell>
    </ToastProvider>
  )
}
