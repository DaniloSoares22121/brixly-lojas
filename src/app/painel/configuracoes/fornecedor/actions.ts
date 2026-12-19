'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { prisma } from '@/lib/db'
import { audit } from '@/lib/audit'
import { storeForAction } from '@/lib/store-context'
import { encrypt, hasEncryptionKey } from '@/lib/crypto'
import { DropSystemClient, DropSystemError } from '@/lib/dropsystem/client'
import { enqueue, JOB } from '@/lib/jobs'
import { checkAccountCosts, linkStoreToCatalog, PROVIDER } from '@/lib/dropsystem/catalog'
import { clientIp } from '@/lib/request'
import { isBlocked, registerFailure, clearFailures } from '@/lib/rate-limit'

export interface SupplierResult { ok: boolean; message: string; errors?: Record<string, string> }
const NO_STORE: SupplierResult = { ok: false, message: 'Nenhuma loja selecionada.' }

const schema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email('Informe o e-mail da sua conta no Drop System.')),
  password: z.string().min(1, 'Informe a senha.').max(200),
})

/** Conecta o Drop System só com e-mail e senha: faz login lá, valida, guarda cifrado e já começa a sincronizar. */
export async function connectSupplierAction(fd: FormData): Promise<SupplierResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  if (!hasEncryptionKey()) return { ok: false, message: 'O servidor está sem a chave de criptografia. Fale com o suporte.' }
  const parsed = schema.safeParse({ email: String(fd.get('email') || ''), password: String(fd.get('password') || '') })
  if (!parsed.success) {
    const errors: Record<string, string> = {}
    for (const i of parsed.error.issues) errors[String(i.path[0])] ??= i.message
    return { ok: false, message: 'Confira os campos.', errors }
  }
  const ip = await clientIp()
  const key = `drop:${ctx.store.id}`
  if (isBlocked(ip, key)) return { ok: false, message: 'Muitas tentativas. Espere 15 minutos.' }
  const client = new DropSystemClient({ email: parsed.data.email, password: parsed.data.password })
  let user
  try {
    user = await client.login()
  } catch (e) {
    registerFailure(ip, key)
    const msg = e instanceof DropSystemError ? e.message : 'Não foi possível falar com o Drop System agora.'
    return { ok: false, message: msg, errors: { password: msg } }
  }
  clearFailures(ip, key)
  // Confere que a conta enxerga o catálogo (revendedor ativo).
  let total = 0
  try {
    total = (await client.listProducts()).length
  } catch (e) {
    return { ok: false, message: `Login OK, mas não consegui ler o catálogo: ${(e as Error).message}` }
  }
  const sid = ctx.store.id
  await prisma.supplierConnection.upsert({
    where: { storeId: sid },
    create: { storeId: sid, email: parsed.data.email, passwordEnc: encrypt(parsed.data.password), externalUserId: user.userId, accountName: user.email || parsed.data.email, status: 'CONNECTED', syncProgress: { phase: 'fila', done: 0, total } },
    update: { email: parsed.data.email, passwordEnc: encrypt(parsed.data.password), externalUserId: user.userId, accountName: user.email || parsed.data.email, status: 'CONNECTED', lastSyncError: null, syncProgress: { phase: 'fila', done: 0, total } },
  })
  // Catálogo já salvo (de outras lojas): importa NA HORA, sem baixar nada de novo. Senão, a primeira leitura vai para a fila.
  const saved = await prisma.supplierCatalogProduct.count({ where: { provider: PROVIDER, removedAt: null } })
  let message: string
  if (saved > 0) {
    const costs = await checkAccountCosts(prisma, sid, client)
    const link = await linkStoreToCatalog(prisma, sid)
    await prisma.supplierConnection.update({ where: { storeId: sid }, data: { lastSyncAt: new Date(), lastSyncOk: true, syncProgress: { phase: 'fim', done: total, total } } })
    message = `Conectado! ${link.created} produtos importados do catálogo salvo${costs.differs ? ' (sua conta tem custos próprios: usamos os seus)' : ''}.`
  } else {
    await enqueue(prisma, { type: JOB.CATALOG_SYNC, dedupeKey: 'catalog:DROPSYSTEM' })
    message = `Conectado! ${total} produtos encontrados — trazendo o catálogo com fotos (primeira vez).`
  }
  await audit({ actor: ctx.actor, action: 'supplier.connect', targetType: 'store', targetId: sid, summary: `Conectou o Drop System (${parsed.data.email}) na loja ${ctx.store.name}`, meta: { products: total, fromSavedCatalog: saved > 0 } })
  revalidatePath('/painel', 'layout')
  return { ok: true, message }
}

export async function syncNowAction(): Promise<SupplierResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  const conn = await prisma.supplierConnection.findUnique({ where: { storeId: ctx.store.id } })
  if (!conn) return { ok: false, message: 'Conecte o Drop System primeiro.' }
  if (conn.syncing) return { ok: true, message: 'Já está sincronizando.' }
  // Atualiza o catálogo compartilhado (só o que mudou) e depois confere a conta desta loja.
  await enqueue(prisma, { type: JOB.CATALOG_SYNC, dedupeKey: 'catalog:DROPSYSTEM' })
  await enqueue(prisma, { type: JOB.SUPPLIER_SYNC, storeId: ctx.store.id, dedupeKey: `sync:${ctx.store.id}`, runAt: new Date(Date.now() + 5000) })
  revalidatePath('/painel/configuracoes/fornecedor')
  return { ok: true, message: 'Sincronização na fila. Começa em alguns segundos.' }
}

export async function supplierStatusAction() {
  const ctx = await storeForAction()
  if (!ctx) return null
  const [conn, job, catalog] = await Promise.all([
    prisma.supplierConnection.findUnique({ where: { storeId: ctx.store.id }, select: { syncing: true, syncProgress: true, lastSyncAt: true, lastSyncOk: true, lastSyncError: true, status: true } }),
    prisma.job.findFirst({ where: { OR: [{ storeId: ctx.store.id, type: JOB.SUPPLIER_SYNC }, { type: JOB.CATALOG_SYNC }], status: { in: ['PENDING', 'RUNNING'] } }, select: { status: true } }),
    prisma.supplierCatalogState.findUnique({ where: { provider: PROVIDER }, select: { syncing: true } }),
  ])
  if (!conn) return null
  return { ...conn, syncing: conn.syncing || !!catalog?.syncing, queued: !!job, lastSyncAt: conn.lastSyncAt?.toISOString() ?? null, products: await prisma.product.count({ where: { storeId: ctx.store.id, source: 'SUPPLIER' } }) }
}

export async function setAutoSyncAction(on: boolean): Promise<SupplierResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  await prisma.supplierConnection.updateMany({ where: { storeId: ctx.store.id }, data: { autoSync: on } })
  revalidatePath('/painel/configuracoes/fornecedor')
  return { ok: true, message: on ? 'Sincronização automática ligada (a cada 30 min).' : 'Sincronização automática desligada.' }
}

export async function setAutoPublishAction(on: boolean): Promise<SupplierResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  await prisma.store.update({ where: { id: ctx.store.id }, data: { autoPublishNew: on } })
  revalidatePath('/painel', 'layout')
  return { ok: true, message: on ? 'Produtos novos entram já publicados.' : 'Produtos novos entram desativados para você revisar.' }
}

export async function disconnectSupplierAction(): Promise<SupplierResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  const r = await prisma.supplierConnection.deleteMany({ where: { storeId: ctx.store.id } })
  await prisma.job.updateMany({ where: { storeId: ctx.store.id, status: 'PENDING' }, data: { status: 'FAILED', lastError: 'Fornecedor desconectado', dedupeKey: null, finishedAt: new Date() } })
  if (r.count) await audit({ actor: ctx.actor, action: 'supplier.disconnect', targetType: 'store', targetId: ctx.store.id, summary: `Desconectou o Drop System da loja ${ctx.store.name}` })
  revalidatePath('/painel', 'layout')
  return { ok: true, message: 'Drop System desconectado. Os produtos continuam na loja.' }
}
