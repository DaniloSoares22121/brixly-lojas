import 'server-only'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { prisma } from './db'
import { requirePanelViewer, type PanelViewer } from './client-auth'
import { STORE_COOKIE, pickCurrentStore } from './scope'

export type StoreRow = Awaited<ReturnType<typeof loadStores>>[number]

async function loadStores(clientId: string) {
  return prisma.store.findMany({ where: { clientId }, orderBy: { createdAt: 'asc' } })
}

export interface PanelContext {
  viewer: PanelViewer
  stores: StoreRow[]
  store: StoreRow | null
  actor: { type: 'CLIENT' | 'SUPERADMIN'; id: string; name: string }
}

/** Quem está no /painel + as lojas DELE + a loja escolhida (sempre conferida). */
export async function panelContext(): Promise<PanelContext> {
  const viewer = await requirePanelViewer()
  const stores = await loadStores(viewer.client.id)
  const cookie = (await cookies()).get(STORE_COOKIE)?.value
  const store = pickCurrentStore(stores, viewer.client.id, cookie)
  const actor = viewer.mode === 'support'
    ? { type: 'SUPERADMIN' as const, id: viewer.superadmin.id, name: `${viewer.superadmin.name} (suporte)` }
    : { type: 'CLIENT' as const, id: viewer.client.id, name: viewer.client.name }
  return { viewer, stores, store, actor }
}

/** Para páginas: exige uma loja (sem loja, vai para o início do painel, que explica). */
export async function requireStore() {
  const ctx = await panelContext()
  if (!ctx.store) redirect('/painel/dashboard')
  return ctx as PanelContext & { store: StoreRow }
}

/** Para ações (server actions): exige loja e devolve erro em vez de redirecionar. */
export async function storeForAction(): Promise<(PanelContext & { store: StoreRow }) | null> {
  const ctx = await panelContext()
  return ctx.store ? (ctx as PanelContext & { store: StoreRow }) : null
}
