// Sincronização de UMA loja com o fornecedor: confere o login/custos da conta dela e liga ao catálogo compartilhado.
// Rápido: não baixa fotos nem o catálogo inteiro (isso é do catalog.sync, uma vez para todas as lojas).
import type { PrismaClient } from '@prisma/client'
import { decrypt } from '../crypto'
import { DropSystemClient, type FetchLike } from './client'
import { checkAccountCosts, linkStoreToCatalog } from './catalog'

export async function syncStoreSupplier(prisma: PrismaClient, storeId: string, opts: { fetch?: FetchLike } = {}) {
  const conn = await prisma.supplierConnection.findUnique({ where: { storeId } })
  if (!conn) throw new Error('Fornecedor não conectado.')
  await prisma.supplierConnection.update({ where: { id: conn.id }, data: { syncing: true } })
  try {
    const client = new DropSystemClient({ email: conn.email, password: decrypt(conn.passwordEnc), fetch: opts.fetch })
    await client.login()
    const costs = await checkAccountCosts(prisma, storeId, client)
    const link = await linkStoreToCatalog(prisma, storeId)
    await prisma.supplierConnection.update({ where: { id: conn.id }, data: { syncing: false, status: 'CONNECTED', lastSyncAt: new Date(), lastSyncOk: true, lastSyncError: null, externalUserId: client.userId ?? conn.externalUserId } })
    return { products: costs.total, differentCosts: costs.differentCosts, imported: link.created, linked: link.linked }
  } catch (e) {
    const msg = (e as Error).message.slice(0, 300)
    await prisma.supplierConnection.update({ where: { id: conn.id }, data: { syncing: false, lastSyncAt: new Date(), lastSyncOk: false, lastSyncError: msg, ...(/senha|login/i.test(msg) ? { status: 'ERROR' as const } : {}) } })
    throw e
  }
}
