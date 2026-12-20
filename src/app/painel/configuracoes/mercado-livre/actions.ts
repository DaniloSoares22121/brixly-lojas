'use server'

import { revalidatePath } from 'next/cache'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/db'
import { audit } from '@/lib/audit'
import { hasEncryptionKey } from '@/lib/crypto'
import { enqueueMlSync, JOB } from '@/lib/jobs'
import { mlClientFor, mlConfig, newOAuthRequest } from '@/lib/mercadolivre/client'
import { askableFields, unitsFor, type Answers, type MissingField } from '@/lib/mercadolivre/publish-plan'
import { savePending } from '@/lib/mercadolivre/oauth-cookie'
import { publicOrigin } from '@/lib/request'
import { storeForAction } from '@/lib/store-context'

export interface MlResult { ok: boolean; message: string; url?: string }
const NO_STORE: MlResult = { ok: false, message: 'Nenhuma loja selecionada.' }
const PATH = '/painel/configuracoes/mercado-livre'

/** Endereço do Mercado Livre onde o lojista autoriza. */
export async function connectMlAction(): Promise<MlResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  if (!mlConfig().ready || !hasEncryptionKey()) return { ok: false, message: 'A conexão com o Mercado Livre ainda não foi ligada no servidor. Fale com o suporte.' }
  const redirectUri = `${await publicOrigin()}/api/ml/retorno`
  const { state, verifier, url } = newOAuthRequest(redirectUri)
  await savePending({ state, verifier, storeId: ctx.store.id, redirectUri })
  return { ok: true, message: 'Abrindo o Mercado Livre…', url }
}

export async function syncMlAction(): Promise<MlResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  if (!(await prisma.mlConnection.count({ where: { storeId: ctx.store.id, status: 'CONNECTED' } }))) return { ok: false, message: 'Conecte o Mercado Livre primeiro.' }
  await enqueueMlSync(prisma, ctx.store.id)
  return { ok: true, message: 'Sincronização na fila. Começa em alguns segundos.' }
}

export async function setMlAutoSyncAction(on: boolean): Promise<MlResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  await prisma.mlConnection.updateMany({ where: { storeId: ctx.store.id }, data: { autoSync: !!on } })
  revalidatePath(PATH)
  return { ok: true, message: on ? 'Sincronização automática ligada.' : 'Sincronização automática desligada. O estoque não acompanha mais sozinho.' }
}

export async function disconnectMlAction(): Promise<MlResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  const r = await prisma.mlConnection.deleteMany({ where: { storeId: ctx.store.id } })
  // As ligações ficam: ao reconectar a mesma conta, nada é importado em dobro.
  await prisma.job.updateMany({ where: { storeId: ctx.store.id, type: JOB.ML_SYNC, status: 'PENDING' }, data: { status: 'FAILED', lastError: 'Mercado Livre desconectado', dedupeKey: null, finishedAt: new Date() } })
  if (r.count) await audit({ actor: ctx.actor, action: 'ml.disconnect', targetType: 'store', targetId: ctx.store.id, summary: `Desconectou o Mercado Livre da loja ${ctx.store.name}` })
  revalidatePath('/painel', 'layout')
  return { ok: true, message: 'Mercado Livre desconectado. Os produtos continuam na loja.' }
}

export async function mlStatusAction() {
  const ctx = await storeForAction()
  if (!ctx) return null
  const [c, job] = await Promise.all([
    prisma.mlConnection.findUnique({ where: { storeId: ctx.store.id }, select: { syncing: true, syncProgress: true } }),
    prisma.job.count({ where: { storeId: ctx.store.id, type: JOB.ML_SYNC, status: { in: ['PENDING', 'RUNNING'] }, runAt: { lte: new Date(Date.now() + 5000) } } }),
  ])
  return c && { busy: c.syncing || job > 0, progress: c.syncProgress as { phase?: string; done?: number; total?: number } | null }
}

// ---------- Publicar produtos da loja no ML ----------

const LISTING_TYPES = ['gold_special', 'gold_pro'] as const

export async function saveMlPublishSettingsAction(input: { markupPct: number; listingType: string; brand: string; noStockQty: number; publishAll: boolean }): Promise<MlResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  const markupPct = Math.round(Number(input.markupPct))
  const noStockQty = Math.round(Number(input.noStockQty))
  if (!Number.isFinite(markupPct) || markupPct < 0 || markupPct > 300) return { ok: false, message: 'O acréscimo vai de 0% a 300%.' }
  if (!Number.isFinite(noStockQty) || noStockQty < 1 || noStockQty > 9999) return { ok: false, message: 'A quantidade sob encomenda vai de 1 a 9999.' }
  if (!(LISTING_TYPES as readonly string[]).includes(input.listingType)) return { ok: false, message: 'Tipo de anúncio inválido.' }
  const r = await prisma.mlConnection.updateMany({
    where: { storeId: ctx.store.id },
    data: { markupPct, noStockQty, listingType: input.listingType, brand: input.brand.trim().slice(0, 60) || null, publishAll: !!input.publishAll },
  })
  if (!r.count) return { ok: false, message: 'Conecte o Mercado Livre primeiro.' }
  // Preço novo vale para o que já está publicado: a próxima sincronização manda.
  await enqueueMlSync(prisma, ctx.store.id)
  revalidatePath(PATH)
  return { ok: true, message: input.publishAll ? 'Salvo. Os produtos ativos da loja vão sendo publicados no Mercado Livre.' : 'Preferências salvas.' }
}

async function ownProducts(storeId: string, ids: string[]) {
  const list = await prisma.product.findMany({ where: { storeId, id: { in: ids.slice(0, 500) } }, select: { id: true, mlListings: { select: { groupKey: true } } } })
  return list.filter((p) => p.mlListings.every((l) => l.groupKey.startsWith('p:')))
}

export async function publishMlAction(productIds: string[]): Promise<MlResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  if (!(await prisma.mlConnection.count({ where: { storeId: ctx.store.id, status: 'CONNECTED' } }))) return { ok: false, message: 'Conecte o Mercado Livre primeiro.' }
  const products = await ownProducts(ctx.store.id, productIds)
  if (!products.length) return { ok: false, message: 'Nenhum produto da loja para publicar.' }
  for (const p of products) {
    await prisma.mlPublish.upsert({
      where: { productId: p.id },
      create: { storeId: ctx.store.id, productId: p.id },
      // Publicado continua publicado; o resto volta para a fila.
      update: { enabled: true, lastError: null, status: undefined },
    })
  }
  await prisma.mlPublish.updateMany({ where: { storeId: ctx.store.id, productId: { in: products.map((p) => p.id) }, status: { in: ['ERROR', 'OFF'] } }, data: { status: 'QUEUED' } })
  await enqueueMlSync(prisma, ctx.store.id)
  revalidatePath(PATH, 'layout')
  return { ok: true, message: products.length === 1 ? 'Na fila para o Mercado Livre. Começa em alguns segundos.' : `${products.length} produtos na fila para o Mercado Livre.` }
}

export async function unpublishMlAction(productIds: string[]): Promise<MlResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  const r = await prisma.mlPublish.updateMany({ where: { storeId: ctx.store.id, productId: { in: productIds.slice(0, 500) }, enabled: true }, data: { enabled: false } })
  // Nunca publicado: some da lista em vez de ficar "pausado".
  await prisma.mlPublish.deleteMany({ where: { storeId: ctx.store.id, productId: { in: productIds.slice(0, 500) }, enabled: false, product: { mlListings: { none: {} } } } })
  if (r.count) await enqueueMlSync(prisma, ctx.store.id)
  revalidatePath(PATH, 'layout')
  return { ok: true, message: 'Os anúncios serão pausados no Mercado Livre. Dá para publicar de novo quando quiser.' }
}

export interface MlCategoryOption { id: string; name: string; domainId: string | null; path: string }

/** Categorias que o ML sugere para um texto (chama o ML na hora). */
export async function searchMlCategoriesAction(q: string): Promise<{ ok: boolean; message?: string; options: MlCategoryOption[] }> {
  const ctx = await storeForAction()
  if (!ctx) return { ok: false, message: NO_STORE.message, options: [] }
  if (q.trim().length < 3) return { ok: false, message: 'Escreva pelo menos 3 letras.', options: [] }
  try {
    const list = await mlClientFor(prisma, ctx.store.id).predictCategories(q.trim())
    return { ok: true, options: list.map((g) => ({ id: g.category_id, name: g.category_name || g.category_id, domainId: g.domain_id ?? null, path: g.domain_name || '' })) }
  } catch (e) {
    return { ok: false, message: (e as Error).message, options: [] }
  }
}

/** O que a ficha técnica da categoria pede para este produto, com as respostas que já existem. */
export async function mlFieldsAction(productId: string, categoryId: string): Promise<{ ok: boolean; message?: string; fields: MissingField[]; values: Answers }> {
  const ctx = await storeForAction()
  if (!ctx) return { ok: false, message: NO_STORE.message, fields: [], values: {} }
  const [p, conn, pub] = await Promise.all([
    prisma.product.findFirst({ where: { id: productId, storeId: ctx.store.id }, include: { variants: true } }),
    prisma.mlConnection.findUnique({ where: { storeId: ctx.store.id } }),
    prisma.mlPublish.findUnique({ where: { productId } }),
  ])
  if (!p || !conn) return { ok: false, message: 'Produto não encontrado.', fields: [], values: {} }
  try {
    const attrs = await mlClientFor(prisma, ctx.store.id).categoryAttributes(categoryId)
    const fields = askableFields(attrs, unitsFor(p, conn.noStockQty))
    const defaults = ((conn.attrDefaults as Record<string, Answers> | null) ?? {})[categoryId] ?? {}
    // O que o ML disse que faltava e não é da ficha comum (ex.: tabela de medidas) também aparece.
    const extra = ((pub?.missing as MissingField[] | null) ?? []).filter((m) => m.kind === 'chart' && pub?.categoryId === categoryId)
    return { ok: true, fields: [...fields, ...extra], values: { ...defaults, ...((pub?.answers as Answers | null) ?? {}) } }
  } catch (e) {
    return { ok: false, message: (e as Error).message, fields: [], values: {} }
  }
}

export async function saveMlInfoAction(productId: string, input: { category: MlCategoryOption | null; answers: Answers; reuse: boolean }): Promise<MlResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  const pub = await prisma.mlPublish.findFirst({ where: { productId, storeId: ctx.store.id } })
  if (!pub) return { ok: false, message: 'Publique o produto primeiro.' }
  const clean: Answers = {}
  for (const [k, v] of Object.entries(input.answers || {})) {
    if (!/^[A-Z0-9_]{2,60}$/.test(k) || !v?.name?.trim()) continue
    clean[k] = { ...(v.id ? { id: String(v.id).slice(0, 40) } : {}), name: v.name.trim().slice(0, 255) }
  }
  const categoryId = input.category?.id ?? pub.categoryId
  const changedCategory = !!input.category && input.category.id !== pub.categoryId
  await prisma.mlPublish.update({
    where: { id: pub.id },
    data: {
      ...(input.category ? { categoryId: input.category.id.slice(0, 40), categoryName: input.category.name.slice(0, 120), domainId: input.category.domainId?.slice(0, 80) ?? null } : {}),
      // Categoria nova: o jeito de anunciar (clássico ou User Products) é descoberto de novo.
      ...(changedCategory ? { family: null } : {}),
      answers: clean, missing: Prisma.DbNull, status: pub.status === 'PUBLISHED' ? 'PUBLISHED' : 'QUEUED', lastError: null, enabled: true,
    },
  })
  if (input.reuse && categoryId) {
    // Mesmas respostas para os próximos produtos desta categoria (menos o que é do produto: modelo, código de barras).
    const conn = await prisma.mlConnection.findUnique({ where: { storeId: ctx.store.id }, select: { attrDefaults: true } })
    const all = { ...((conn?.attrDefaults as Record<string, Answers> | null) ?? {}) }
    const shared = Object.fromEntries(Object.entries(clean).filter(([k]) => !['MODEL', 'GTIN', 'SIZE_GRID_ID'].includes(k)))
    all[categoryId] = { ...(all[categoryId] ?? {}), ...shared }
    await prisma.mlConnection.updateMany({ where: { storeId: ctx.store.id }, data: { attrDefaults: all } })
    // Quem esperava resposta nesta categoria tenta de novo.
    await prisma.mlPublish.updateMany({ where: { storeId: ctx.store.id, categoryId, status: 'NEEDS_INFO', id: { not: pub.id } }, data: { status: 'QUEUED' } })
  }
  await enqueueMlSync(prisma, ctx.store.id)
  revalidatePath(PATH, 'layout')
  return { ok: true, message: 'Salvo. Vamos tentar publicar de novo em alguns segundos.' }
}
