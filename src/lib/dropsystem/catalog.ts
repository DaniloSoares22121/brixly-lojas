// Catálogo COMPARTILHADO do Drop System (uma cópia para todas as lojas). Sem dependências do Next (roda no worker).
//
//  syncSharedCatalog .... a cada 30 min: lê o site (1 login + 2 consultas), compara com a cópia salva e grava só o que
//                         mudou (novo, removido/sem estoque → indisponível, custo, estoque, fotos), com registro das
//                         mudanças. Fotos novas são baixadas UMA vez (pasta de mídia "catalog"). Depois propaga para as
//                         lojas ligadas e importa os produtos novos em cada loja conectada.
//  linkStoreToCatalog ... ao conectar uma loja: importa na hora a partir da cópia salva (nada de baixar tudo de novo).
//  checkAccountCosts .... confere se a conta da loja vê custos diferentes do catálogo (amostra completa, sem fotos).
import type { Prisma, PrismaClient } from '@prisma/client'
import { decrypt } from '../crypto'
import { MAX_VIDEO_BYTES, saveImage, saveVideoFile } from '../media'
import { effectivePrice, ruleFromStore, type PricingRule } from '../pricing'
import { DropSystemClient, type ArtworkPlacement, type FetchLike } from './client'
import { costCentsOf, mapProduct, slugify, supplierRefOf, type MappedProduct } from './mapping'
import { contentHashOf, diffCatalog, imagesKeyOf, isAvailable, storeProductPatch } from './catalog-diff'

export const PROVIDER = 'DROPSYSTEM'
const MEDIA_FOLDER = 'catalog'

/** Conta usada para ler o catálogo: a conexão que sincronizou com sucesso por último. */
async function readerClient(prisma: PrismaClient, fetch?: FetchLike) {
  const conn = await prisma.supplierConnection.findFirst({ where: { status: 'CONNECTED' }, orderBy: [{ lastSyncOk: 'desc' }, { updatedAt: 'desc' }] })
  if (!conn) return null
  return { conn, client: new DropSystemClient({ email: conn.email, password: decrypt(conn.passwordEnc), fetch }) }
}

async function setState(prisma: PrismaClient, data: Prisma.SupplierCatalogStateUncheckedCreateInput | Record<string, unknown>) {
  await prisma.supplierCatalogState.upsert({ where: { provider: PROVIDER }, create: { provider: PROVIDER, ...(data as object) }, update: data as object })
}

function rowData(m: MappedProduct) {
  return {
    sku: m.sku, title: m.title, description: m.description, costCents: m.costCents, stock: m.stock, available: isAvailable(m), weightGrams: m.weightGrams,
    categoryRef: m.categoryRef, categoryName: m.categoryName, data: { ...m.supplierData, variants: m.variants } as unknown as Prisma.InputJsonValue,
    contentHash: contentHashOf(m), imagesKey: imagesKeyOf(m),
  }
}

export interface CatalogSyncResult { total: number; created: number; updated: number; removed: number; restored: number; unchanged: number; images: number; storesUpdated: number; imported: number }

export async function syncSharedCatalog(prisma: PrismaClient, opts: { fetch?: FetchLike; downloadImages?: boolean } = {}): Promise<CatalogSyncResult> {
  const reader = await readerClient(prisma, opts.fetch)
  if (!reader) throw new Error('Nenhuma loja com o Drop System conectado.')
  const { client, conn } = reader
  await setState(prisma, { syncing: true, progress: { phase: 'catalogo' } })
  try {
    await client.login()
    const cats = await client.listCategories().catch(() => [])
    const list = await client.listProducts()
    const catMap = new Map(cats.map((c) => [String(c.id), c]))
    const mapped = list.map((p) => mapProduct(p, catMap))

    const existing = await prisma.supplierCatalogProduct.findMany({
      where: { provider: PROVIDER },
      select: { id: true, externalId: true, contentHash: true, imagesKey: true, removedAt: true, costCents: true, stock: true, title: true, available: true },
    })
    const idOf = new Map(existing.map((e) => [e.externalId, e.id]))
    const diff = diffCatalog(existing, mapped)
    const now = new Date()
    const changes: Prisma.SupplierCatalogChangeCreateManyInput[] = []
    const touched = new Set<string>()

    // Novos (em lote).
    if (diff.created.length) {
      await prisma.supplierCatalogProduct.createMany({ data: diff.created.map((m) => ({ provider: PROVIDER, externalId: m.supplierRef, ...rowData(m), firstSeenAt: now, lastSeenAt: now })), skipDuplicates: true })
      const fresh = await prisma.supplierCatalogProduct.findMany({ where: { provider: PROVIDER, externalId: { in: diff.created.map((m) => m.supplierRef) } }, select: { id: true, externalId: true } })
      for (const f of fresh) idOf.set(f.externalId, f.id)
      for (const m of diff.created) changes.push({ externalId: m.supplierRef, title: m.title, kind: 'created', summary: 'Produto novo no fornecedor' })
    }
    // Alterados e de volta.
    const updates = [...diff.updated.map((u) => ({ m: u.m, summary: `Mudou: ${u.fields.join(', ')}`, kind: 'updated' })), ...diff.restored.map((m) => ({ m, summary: 'Voltou ao catálogo', kind: 'restored' }))]
    for (let i = 0; i < updates.length; i += 100) {
      await prisma.$transaction(updates.slice(i, i + 100).map(({ m }) => prisma.supplierCatalogProduct.update({ where: { provider_externalId: { provider: PROVIDER, externalId: m.supplierRef } }, data: { ...rowData(m), removedAt: null, lastSeenAt: now } })))
    }
    for (const u of updates) { changes.push({ externalId: u.m.supplierRef, title: u.m.title, kind: u.kind, summary: u.summary }); touched.add(idOf.get(u.m.supplierRef)!) }
    // Sumiram.
    if (diff.removed.length) {
      await prisma.supplierCatalogProduct.updateMany({ where: { provider: PROVIDER, externalId: { in: diff.removed.map((r) => r.externalId) } }, data: { removedAt: now, available: false } })
      for (const r of diff.removed) { changes.push({ externalId: r.externalId, title: r.title, kind: 'removed', summary: 'Saiu do catálogo do fornecedor' }); touched.add(idOf.get(r.externalId)!) }
    }
    // Vistos sem mudança: só marca a data (1 comando).
    await prisma.supplierCatalogProduct.updateMany({ where: { provider: PROVIDER, externalId: { in: mapped.map((m) => m.supplierRef) } }, data: { lastSeenAt: now } })
    if (changes.length) await prisma.supplierCatalogChange.createMany({ data: changes.map((c) => ({ ...c, provider: PROVIDER })) })

    // Fotos: só as que ainda não temos (baixa uma vez para todas as lojas).
    let images = 0
    if (opts.downloadImages !== false) {
      const withImages = [...diff.created, ...diff.updated.filter((u) => u.imagesChanged).map((u) => u.m), ...diff.restored]
      for (const m of withImages) {
        const pid = idOf.get(m.supplierRef)
        if (!pid) continue
        const have = new Set((await prisma.supplierCatalogImage.findMany({ where: { productId: pid }, select: { sourceKey: true } })).map((x) => x.sourceKey))
        const missing = m.images.filter((i) => !have.has(i.key))
        const signed = missing.some((i) => i.kind === 'private') ? await client.signMedia(missing.flatMap((i) => (i.kind === 'private' ? [i.path] : []))).catch(() => new Map<string, string>()) : new Map<string, string>()
        for (const img of missing) {
          const url = img.kind === 'public' ? img.url : signed.get(img.path)
          if (!url) continue
          try {
            const saved = await saveImage(MEDIA_FOLDER, await client.download(url))
            await prisma.supplierCatalogImage.create({ data: { productId: pid, sourceKey: img.key, url: saved.url, path: saved.path, width: saved.width, height: saved.height, position: m.images.indexOf(img) } })
            images++
            touched.add(pid)
          } catch {
            // foto quebrada no fornecedor
          }
        }
        // Vídeos do fornecedor (baixados uma vez, com capa pelo ffmpeg).
        const vids = (m.videos || []).filter((v) => !have.has(v.key))
        const vSigned = vids.some((v) => v.kind === 'private') ? await client.signMedia(vids.flatMap((v) => (v.kind === 'private' ? [v.path] : []))).catch(() => new Map<string, string>()) : new Map<string, string>()
        for (const v of vids) {
          const url = v.kind === 'public' ? v.url : vSigned.get(v.path)
          if (!url) continue
          try {
            const buf = await client.download(url)
            if (buf.length > MAX_VIDEO_BYTES) continue
            const { writeFile } = await import('node:fs/promises')
            const { tmpdir } = await import('node:os')
            const tmp = `${tmpdir()}/brixly-vid-${Date.now()}-${Math.random().toString(36).slice(2)}`
            await writeFile(tmp, buf)
            const saved = await saveVideoFile(MEDIA_FOLDER, tmp)
            await prisma.supplierCatalogImage.create({ data: { productId: pid, sourceKey: v.key, url: saved.url, path: saved.path, kind: 'VIDEO', posterUrl: saved.posterUrl, position: m.images.length + (m.videos || []).indexOf(v) } })
            touched.add(pid)
          } catch {
            // vídeo inválido no fornecedor
          }
        }
        // ordem das fotos como no fornecedor; fotos que saíram de lá são apagadas da cópia
        const keys = [...m.images.map((i) => i.key), ...(m.videos || []).map((v) => v.key)]
        await prisma.supplierCatalogImage.deleteMany({ where: { productId: pid, sourceKey: { notIn: keys } } })
        for (const [pos, k] of keys.entries()) await prisma.supplierCatalogImage.updateMany({ where: { productId: pid, sourceKey: k }, data: { position: pos } })
      }
    }

    const storesUpdated = await propagateToStores(prisma, [...touched].filter(Boolean))
    // Personalizados: preço/estado dos locais de impressão (não derruba a sincronização se falhar).
    await refreshCustomProducts(prisma, client).catch((e) => console.error('[catalogo] personalizados:', (e as Error).message))
    let imported = 0
    const stores = await prisma.supplierConnection.findMany({ where: { status: 'CONNECTED' }, select: { storeId: true } })
    for (const s of stores) imported += (await linkStoreToCatalog(prisma, s.storeId)).created

    const total = await prisma.supplierCatalogProduct.count({ where: { provider: PROVIDER, removedAt: null } })
    await setState(prisma, { syncing: false, lastSyncedAt: new Date(), lastSyncOk: true, lastError: null, productCount: total, progress: { phase: 'fim' } })
    await prisma.supplierConnection.update({ where: { id: conn.id }, data: { lastSyncOk: true, status: 'CONNECTED' } })
    return { total, created: diff.created.length, updated: diff.updated.length, removed: diff.removed.length, restored: diff.restored.length, unchanged: diff.unchanged, images, storesUpdated, imported }
  } catch (e) {
    const msg = (e as Error).message.slice(0, 300)
    await setState(prisma, { syncing: false, lastSyncOk: false, lastError: msg, progress: { phase: 'erro' } })
    if (/senha|login/i.test(msg)) await prisma.supplierConnection.update({ where: { id: conn.id }, data: { status: 'ERROR', lastSyncOk: false, lastSyncError: msg } })
    throw e
  }
}

/** Leva as mudanças do catálogo para os produtos ligados das lojas (custo/estoque/disponibilidade; nunca o que o lojista mexeu). */
export async function propagateToStores(prisma: PrismaClient, catalogIds: string[]) {
  if (!catalogIds.length) return 0
  const items = await prisma.supplierCatalogProduct.findMany({ where: { id: { in: catalogIds } }, include: { images: { orderBy: { position: 'asc' } } } })
  const byId = new Map(items.map((i) => [i.id, i]))
  const linked = await prisma.product.findMany({ where: { catalogProductId: { in: catalogIds } }, include: { store: true, artworks: { select: { placementPriceCents: true } } } })
  // mídias do fornecedor que o lojista escondeu continuam escondidas
  const hiddenRows = await prisma.productImage.findMany({ where: { productId: { in: linked.map((p) => p.id) }, hidden: true, supplierKey: { not: null } }, select: { productId: true, supplierKey: true } })
  const hiddenKeys = new Map<string, Set<string>>()
  for (const h of hiddenRows) { if (!hiddenKeys.has(h.productId)) hiddenKeys.set(h.productId, new Set()); hiddenKeys.get(h.productId)!.add(h.supplierKey!) }
  const ops: Prisma.PrismaPromise<unknown>[] = []
  for (const p of linked) {
    const c = byId.get(p.catalogProductId!)!
    const rule = ruleFromStore(p.store)
    const patch = storeProductPatch(p, { title: c.title, description: c.description, costCents: c.costCents, stock: c.stock, available: c.available, removed: !!c.removedAt, weightGrams: c.weightGrams }, rule)
    // Personalizado: custo = peça + locais de impressão; peça base fora do catálogo → sai do ar com aviso.
    const fee = (p.artworks || []).reduce((a, x) => a + x.placementPriceCents, 0)
    if (fee && typeof patch.costCents === 'number') {
      patch.costCents = (patch.costCents as number) + fee
      patch.priceCents = effectivePrice({ costCents: patch.costCents as number, manualPriceCents: p.manualPriceCents, priceCents: p.priceCents }, rule)
    }
    if (p.isCustom && patch.supplierRemovedAt) patch.customIssue = baseGoneIssue(p.title)
    if (!p.supplierRemovedAt && patch.supplierRemovedAt === null) delete patch.supplierRemovedAt
    else if (p.supplierRemovedAt && patch.supplierRemovedAt) patch.supplierRemovedAt = p.supplierRemovedAt
    ops.push(prisma.product.update({ where: { id: p.id }, data: { ...patch, supplierData: (c.data ?? undefined) as Prisma.InputJsonValue | undefined } }))
    if (!p.imagesEdited) {
      ops.push(prisma.productImage.deleteMany({ where: { productId: p.id, source: 'SUPPLIER' } }))
      if (c.images.length) ops.push(prisma.productImage.createMany({ data: c.images.map((im) => ({ productId: p.id, url: im.url, path: null, kind: im.kind, posterUrl: im.posterUrl, source: 'SUPPLIER' as const, supplierKey: im.sourceKey, width: im.width, height: im.height, position: im.position, hidden: hiddenKeys.get(p.id)?.has(im.sourceKey) ?? false })) }))
    }
  }
  for (let i = 0; i < ops.length; i += 150) await prisma.$transaction(ops.slice(i, i + 150))
  return linked.length
}

/**
 * Importa/liga a loja ao catálogo salvo (instantâneo). Produtos que a loja já tinha do fornecedor (mesmo id) só são
 * ligados; os que faltam são criados com preço pela regra da loja, ativos ou não conforme a preferência dela.
 */
export async function linkStoreToCatalog(prisma: PrismaClient, storeId: string) {
  const store = await prisma.store.findUnique({ where: { id: storeId } })
  if (!store) return { created: 0, linked: 0 }
  const rule = ruleFromStore(store)
  const catalog = await prisma.supplierCatalogProduct.findMany({ where: { provider: PROVIDER, removedAt: null }, include: { images: { orderBy: { position: 'asc' } } } })
  // Só os originais (clones têm supplierRef nulo e já nascem ligados pelo catalogProductId).
  const mine = await prisma.product.findMany({ where: { storeId, source: 'SUPPLIER', supplierRef: { not: null } }, select: { id: true, supplierRef: true, catalogProductId: true } })
  const byRef = new Map(mine.map((p) => [p.supplierRef!, p]))

  // Liga os antigos.
  const toLink = catalog.filter((c) => byRef.get(c.externalId) && !byRef.get(c.externalId)!.catalogProductId)
  for (let i = 0; i < toLink.length; i += 200) await prisma.$transaction(toLink.slice(i, i + 200).map((c) => prisma.product.update({ where: { id: byRef.get(c.externalId)!.id }, data: { catalogProductId: c.id } })))

  const missing = catalog.filter((c) => !byRef.has(c.externalId))
  if (!missing.length) return { created: 0, linked: toLink.length }

  // Categorias da loja para as categorias do fornecedor (cria as que faltam).
  const cats = await prisma.category.findMany({ where: { storeId } })
  const catByRef = new Map(cats.filter((c) => c.supplierRef).map((c) => [c.supplierRef!, c.id]))
  let pos = cats.length
  for (const c of missing) {
    if (!c.categoryRef || !c.categoryName || catByRef.has(c.categoryRef)) continue
    let slug = slugify(c.categoryName) || 'categoria'
    if (cats.some((x) => x.slug === slug)) slug = `${slug}-${pos}`
    const created = await prisma.category.create({ data: { storeId, name: c.categoryName, slug, supplierRef: c.categoryRef, position: pos++ } })
    cats.push(created)
    catByRef.set(c.categoryRef, created.id)
  }

  await prisma.product.createMany({
    data: missing.map((c) => {
      const price = effectivePrice({ costCents: c.costCents, manualPriceCents: null, priceCents: 0 }, rule)
      return {
        storeId, source: 'SUPPLIER' as const, supplierRef: c.externalId, catalogProductId: c.id, sku: c.sku, title: c.title, description: c.description, costCents: c.costCents,
        priceCents: price, stock: c.stock, active: store.autoPublishNew && price > 0 && c.available, categoryId: c.categoryRef ? catByRef.get(c.categoryRef) ?? null : null,
        weightGrams: c.weightGrams, supplierData: (c.data ?? undefined) as Prisma.InputJsonValue | undefined, supplierRemovedAt: c.available ? null : new Date(),
      }
    }),
    skipDuplicates: true,
  })
  const created = await prisma.product.findMany({ where: { storeId, catalogProductId: { in: missing.map((c) => c.id) } }, select: { id: true, catalogProductId: true } })
  const cById = new Map(catalog.map((c) => [c.id, c]))
  const images: Prisma.ProductImageCreateManyInput[] = []
  const variants: Prisma.ProductVariantCreateManyInput[] = []
  for (const p of created) {
    const c = cById.get(p.catalogProductId!)!
    for (const im of c.images) images.push({ productId: p.id, url: im.url, path: null, kind: im.kind, posterUrl: im.posterUrl, source: 'SUPPLIER', supplierKey: im.sourceKey, width: im.width, height: im.height, position: im.position })
    const vs = ((c.data as { variants?: { name: string; color: string | null; size: string | null; sku: string | null; position: number }[] } | null)?.variants) || []
    for (const v of vs) variants.push({ productId: p.id, name: v.name, color: v.color, size: v.size, sku: v.sku, costCents: c.costCents, position: v.position, stock: c.stock })
  }
  for (let i = 0; i < images.length; i += 1000) await prisma.productImage.createMany({ data: images.slice(i, i + 1000) })
  for (let i = 0; i < variants.length; i += 1000) await prisma.productVariant.createMany({ data: variants.slice(i, i + 1000), skipDuplicates: true })
  return { created: created.length, linked: toLink.length }
}

/**
 * A conta desta loja vê os mesmos custos do catálogo compartilhado? Lê a lista (sem fotos) com o login da loja e compara
 * TODOS os itens. Diferença → guarda o custo da conta no produto da loja (accountCostCents) e marca a conexão para ser
 * conferida a cada sincronização.
 */
export async function checkAccountCosts(prisma: PrismaClient, storeId: string, client: DropSystemClient) {
  const list = await client.listProducts()
  const catalog = await prisma.supplierCatalogProduct.findMany({ where: { provider: PROVIDER }, select: { externalId: true, costCents: true } })
  const shared = new Map(catalog.map((c) => [c.externalId, c.costCents]))
  const diffs = new Map<string, number | null>()
  let onlyHere = 0
  for (const p of list) {
    if (!shared.has(String(p.id))) { onlyHere++; continue }
    const cost = costCentsOf(p)
    if (cost !== shared.get(String(p.id))) diffs.set(String(p.id), cost)
  }
  const products = await prisma.product.findMany({ where: { storeId, source: 'SUPPLIER' }, include: { store: true, catalogProduct: { select: { externalId: true } }, artworks: { select: { placementPriceCents: true } } } })
  const ops: Prisma.PrismaPromise<unknown>[] = []
  for (const p of products) {
    // clones (supplierRef nulo) usam o id do catálogo ligado
    const ref = supplierRefOf(p)
    if (!ref) continue
    const own = diffs.has(ref) ? diffs.get(ref) ?? null : null
    if (own === p.accountCostCents) continue
    const base = own ?? shared.get(ref) ?? null
    const fee = p.artworks.reduce((a, x) => a + x.placementPriceCents, 0)
    const cost = base != null ? base + fee : p.costCents
    ops.push(prisma.product.update({ where: { id: p.id }, data: { accountCostCents: own, costCents: cost, priceCents: effectivePrice({ costCents: cost, manualPriceCents: p.manualPriceCents, priceCents: p.priceCents }, ruleFromStore(p.store)) } }))
  }
  for (let i = 0; i < ops.length; i += 150) await prisma.$transaction(ops.slice(i, i + 150))
  const differs = diffs.size > 0 || onlyHere > 0
  const note = differs ? `Conta com ${diffs.size} custo(s) diferente(s) do catálogo${onlyHere ? ` e ${onlyHere} produto(s) que só ela vê` : ''}.` : null
  await prisma.supplierConnection.update({ where: { storeId }, data: { accountDiffers: differs, accountNote: note } })
  return { total: list.length, differentCosts: diffs.size, onlyHere, differs, list }
}

// ---------- Personalizados (peça base + estampas) ----------

export const baseGoneIssue = (title: string) => `A peça base do personalizado “${title}” saiu do catálogo do Drop System.`

export interface CustomState {
  title: string; active: boolean; costCents: number | null; priceCents: number; manualPriceCents: number | null; accountCostCents: number | null; customIssue: string | null
  catalogProduct: { costCents: number | null; available: boolean; removedAt: Date | null } | null
  artworks: { id: string; placementId: string; placementName: string; placementPriceCents: number }[]
}

/**
 * Estado de um personalizado frente ao Drop System (puro): preço de agora dos locais, custo = peça + locais, e sai do ar
 * (com aviso) se a peça base saiu do catálogo ou um local foi desativado. Nunca volta ao ar sozinho.
 */
export function customProductUpdate(p: CustomState, placements: Map<string, ArtworkPlacement>, rule: PricingRule) {
  const gone = p.artworks.filter((a) => !placements.has(a.placementId))
  const artworkPrices = p.artworks
    .filter((a) => placements.has(a.placementId) && placements.get(a.placementId)!.priceCents !== a.placementPriceCents)
    .map((a) => ({ id: a.id, placementPriceCents: placements.get(a.placementId)!.priceCents }))
  const fee = p.artworks.reduce((x, a) => x + (placements.get(a.placementId)?.priceCents ?? a.placementPriceCents), 0)
  const base = p.accountCostCents ?? p.catalogProduct?.costCents ?? null
  const costCents = base != null ? base + fee : p.costCents
  const baseOut = !p.catalogProduct || !!p.catalogProduct.removedAt || !p.catalogProduct.available
  const issue = baseOut ? baseGoneIssue(p.title) : gone.length ? `O local de impressão ${gone.map((a) => `“${a.placementName}”`).join(', ')} do personalizado “${p.title}” foi desativado no Drop System.` : null
  const data: Record<string, unknown> = {
    costCents,
    priceCents: costCents != null ? effectivePrice({ costCents, manualPriceCents: p.manualPriceCents, priceCents: p.priceCents }, rule) : p.priceCents,
    customIssue: issue,
  }
  if (issue && p.active) data.active = false
  return { data, artworkPrices }
}

/** Confere todos os personalizados contra os locais de impressão de agora (sincronização a cada 30 min). */
export async function refreshCustomProducts(prisma: PrismaClient, client: DropSystemClient) {
  const customs = await prisma.product.findMany({
    where: { isCustom: true },
    include: { store: true, artworks: true, catalogProduct: { select: { costCents: true, available: true, removedAt: true } } },
  })
  if (!customs.length) return 0
  const placements = new Map((await client.artworkPlacements()).map((x) => [x.id, x]))
  let changed = 0
  for (const p of customs) {
    const { data, artworkPrices } = customProductUpdate(p, placements, ruleFromStore(p.store))
    const ops: Prisma.PrismaPromise<unknown>[] = artworkPrices.map((a) => prisma.productArtwork.update({ where: { id: a.id }, data: { placementPriceCents: a.placementPriceCents } }))
    ops.push(prisma.product.update({ where: { id: p.id }, data }))
    await prisma.$transaction(ops)
    if (artworkPrices.length || data.active === false || data.customIssue !== p.customIssue) changed++
  }
  return changed
}
