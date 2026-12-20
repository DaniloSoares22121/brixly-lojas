// Mercado Livre ↔ loja (roda no worker, a cada 15 min e logo depois de uma venda na loja).
//
//  1. vendas pagas na loja de produtos ligados saem do estoque da loja (uma vez só: OrderItem.mlStockAppliedAt)
//  2. anúncios já ligados: estoque acerta dos dois lados (planStock); se o produto nasceu no ML, título, fotos,
//     descrição e preço seguem o anúncio; anúncio pausado sai da loja e volta quando voltar lá
//  3. anúncios novos: se o SKU já existe na loja, só liga (nada de produto repetido); senão cria o produto
//  4. produtos da loja escolhidos para o ML: publica, e mantém preço/conteúdo/pausa iguais à loja (publish.ts)
//
// Produto importado que o lojista apagou da loja continua apagado (a ligação fica com productId nulo).
import type { MlListing, Prisma, PrismaClient } from '@prisma/client'
import { deleteMediaFile, saveImage } from '../media'
import { textToHtml } from '../richtext'
import { slugify } from '../format'
import { MlClient, mlClientFor, type MlFetch } from './client'
import { Publisher } from './publish'
import { cents, groupItems, isLive, planStock, priceOf, uniqueName, unitKey, unitsOf, withoutCatalogTwins, type MlItem, type MlUnit } from './mapping'

const MAX_PHOTOS = 12
/** Importação grande: para depois de 3 min para não travar a fila das outras lojas e continua no minuto seguinte. */
const IMPORT_BUDGET_MS = 3 * 60_000

export interface MlSyncResult { listings: number; created: number; linked: number; updated: number; pulled: number; pushed: number; published: number; errors: number; more: boolean }

export async function syncMercadoLivre(prisma: PrismaClient, storeId: string, opts: { fetch?: MlFetch; budgetMs?: number } = {}): Promise<MlSyncResult> {
  const conn = await prisma.mlConnection.findUnique({ where: { storeId } })
  if (!conn) throw new Error('Mercado Livre não conectado.')
  const progress = (phase: string, done = 0, total = 0) => prisma.mlConnection.updateMany({ where: { id: conn.id }, data: { syncing: true, syncProgress: { phase, done, total } } })
  const r: MlSyncResult = { listings: 0, created: 0, linked: 0, updated: 0, pulled: 0, pushed: 0, published: 0, errors: 0, more: false }
  try {
    await progress('anuncios')
    const api = mlClientFor(prisma, storeId, opts.fetch)
    const active = await api.activeItemIds(conn.mlUserId)
    const links = await prisma.mlListing.findMany({ where: { storeId, mlUserId: conn.mlUserId } })
    const { found, missing } = await api.items([...new Set([...active, ...links.filter((l) => l.productId).map((l) => l.mlItemId)])])
    const items = withoutCatalogTwins(found.filter((i) => String(i.seller_id ?? conn.mlUserId) === conn.mlUserId && (i.currency_id ?? 'BRL') === 'BRL'))
    r.listings = active.length

    await applyStoreSales(prisma, storeId, links)
    await progress('estoque')
    await updateLinked(prisma, api, storeId, links, items, new Set(missing), r)
    const until = Date.now() + (opts.budgetMs ?? IMPORT_BUDGET_MS)
    await importNew(prisma, api, storeId, conn.mlUserId, links, items.filter((i) => i.status === 'active'), r, progress, until)

    // Loja → ML só depois de importar tudo: senão um produto que já está lá (mesmo SKU) seria publicado de novo.
    if (!r.more) {
      const store = await prisma.store.findUniqueOrThrow({ where: { id: storeId }, select: { name: true } })
      const ours = new Set(links.filter((l) => l.groupKey.startsWith('p:')).map((l) => l.mlItemId))
      const mlSkus = new Set(items.filter((i) => !ours.has(i.id) && i.status !== 'closed').flatMap(unitsOf).map((u) => u.sku).filter((x): x is string => !!x))
      const totals = { published: 0, errors: 0, more: false }
      await new Publisher(prisma, api, conn, store.name, new Map(found.map((i) => [i.id, i])), new Set(missing), mlSkus)
        .run(totals, Math.max(until, Date.now() + 60_000), (done, total) => progress('publicando', done, total))
      r.published += totals.published; r.errors += totals.errors; r.more ||= totals.more
    }

    await prisma.mlConnection.updateMany({
      where: { id: conn.id },
      data: {
        syncing: false, lastSyncOk: r.errors === 0, syncProgress: { phase: 'fim' }, lastSyncAt: r.more ? null : new Date(),
        lastSyncError: r.errors ? `${r.errors} anúncio(s) não puderam ser sincronizados. Tentamos de novo na próxima vez.` : null,
      },
    })
    return r
  } catch (e) {
    await prisma.mlConnection.updateMany({ where: { id: conn.id }, data: { syncing: false, lastSyncAt: new Date(), lastSyncOk: false, lastSyncError: (e as Error).message.slice(0, 300) } })
    throw e
  }
}

// ---------- 1. Vendas da loja ----------

async function applyStoreSales(prisma: PrismaClient, storeId: string, links: MlListing[]) {
  const since = new Map<string, Date>()
  for (const l of links) {
    if (!l.productId || l.syncedStock == null) continue
    const k = l.variantId ?? l.productId
    if (!since.has(k) || l.createdAt < since.get(k)!) since.set(k, l.createdAt)
  }
  if (!since.size) return
  const productIds = [...new Set(links.map((l) => l.productId).filter((x): x is string => !!x))]
  const sold = await prisma.orderItem.findMany({
    where: { mlStockAppliedAt: null, productId: { in: productIds }, order: { storeId, status: 'PAID' } },
    select: { id: true, productId: true, variantId: true, quantity: true, order: { select: { paidAt: true } } },
  })
  for (const s of sold) {
    const from = since.get(s.variantId ?? s.productId!)
    if (!from || !s.order.paidAt || s.order.paidAt < from) continue
    await prisma.$transaction(async (tx) => {
      const mark = await tx.orderItem.updateMany({ where: { id: s.id, mlStockAppliedAt: null }, data: { mlStockAppliedAt: new Date() } })
      if (!mark.count) return
      if (s.variantId) await tx.$executeRaw`UPDATE "ProductVariant" SET stock = GREATEST(stock - ${s.quantity}, 0) WHERE id = ${s.variantId} AND stock IS NOT NULL`
      else await tx.$executeRaw`UPDATE "Product" SET stock = GREATEST(stock - ${s.quantity}, 0) WHERE id = ${s.productId} AND stock IS NOT NULL`
    })
  }
}

// ---------- 2. Anúncios já ligados ----------

/** Soma ao estoque atual (não sobrescreve: uma edição no meio da sincronização não se perde). */
async function addStock(prisma: PrismaClient, l: MlListing, delta: number) {
  if (!delta) return
  if (l.variantId) await prisma.$executeRaw`UPDATE "ProductVariant" SET stock = GREATEST(stock + ${delta}, 0) WHERE id = ${l.variantId} AND stock IS NOT NULL`
  else await prisma.$executeRaw`UPDATE "Product" SET stock = GREATEST(stock + ${delta}, 0) WHERE id = ${l.productId} AND stock IS NOT NULL`
}

async function updateLinked(prisma: PrismaClient, api: MlClient, storeId: string, links: MlListing[], items: MlItem[], missing: Set<string>, r: MlSyncResult) {
  const itemById = new Map(items.map((i) => [i.id, i]))
  const unitByKey = new Map(items.flatMap(unitsOf).map((u) => [unitKey(u), u]))
  const byProduct = new Map<string, MlListing[]>()
  for (const l of links) if (l.productId) byProduct.set(l.productId, [...(byProduct.get(l.productId) || []), l])
  const pushes = new Map<string, Map<string, { qty: number; link: MlListing }>>()

  for (const [productId, group] of byProduct) {
    const p = await prisma.product.findFirst({ where: { id: productId, storeId }, include: { variants: true } })
    if (!p) continue
    try {
      // Estoque (inclusive dos ligados pelo SKU).
      const counted = new Set<string>()
      for (const l of group) {
        const u = unitByKey.get(unitKey({ itemId: l.mlItemId, variationId: l.mlVariationId }))
        if (!u || l.syncedStock == null || (p.variants.length && !l.variantId)) continue
        // Clássico e Premium do mesmo produto dividem UM estoque no ML: conta e envia por um só.
        if (u.sameAs && counted.has(u.sameAs)) {
          if (l.syncedStock !== u.stock || l.pushingStock != null) await prisma.mlListing.update({ where: { id: l.id }, data: { syncedStock: u.stock, pushingStock: null } })
          continue
        }
        if (u.sameAs) counted.add(u.sameAs)
        const row = l.variantId ? await prisma.productVariant.findUnique({ where: { id: l.variantId }, select: { stock: true } }) : await prisma.product.findUnique({ where: { id: productId }, select: { stock: true } })
        if (row?.stock == null) continue
        const plan = planStock({ base: l.syncedStock, local: row.stock, remote: u.stock, pushing: l.pushingStock })
        if (plan.local !== row.stock) { await addStock(prisma, l, plan.local - row.stock); r.pulled++ }
        const push = plan.push != null && u.canPush ? plan.push : null
        if (plan.base !== l.syncedStock || push !== l.pushingStock) await prisma.mlListing.update({ where: { id: l.id }, data: { syncedStock: plan.base, pushingStock: push } })
        if (push != null) {
          if (!pushes.has(l.mlItemId)) pushes.set(l.mlItemId, new Map())
          pushes.get(l.mlItemId)!.set(l.mlVariationId, { qty: push, link: l })
        }
      }

      const own = group.filter((l) => l.origin === 'ML')
      if (!own.length) continue

      // No ar / fora do ar. `undefined` = o ML não respondeu sobre este anúncio: não mexe.
      const state = (l: MlListing): boolean | undefined => {
        if (missing.has(l.mlItemId)) return false
        const item = itemById.get(l.mlItemId)
        if (!item) return undefined
        return unitByKey.get(unitKey({ itemId: l.mlItemId, variationId: l.mlVariationId }))?.live ?? false
      }
      const states = own.map(state)
      for (const v of p.variants) {
        const mine = own.filter((l) => l.variantId === v.id)
        const st = mine.map(state)
        if (!mine.length || st.includes(undefined)) continue
        const live = st.includes(true), flagged = mine.some((l) => l.hiddenBySync)
        if ((!live && v.active) || (live && flagged)) {
          await prisma.productVariant.update({ where: { id: v.id }, data: { active: live } })
          await prisma.mlListing.updateMany({ where: { id: { in: mine.map((l) => l.id) } }, data: { hiddenBySync: !live } })
        }
      }
      if (!states.includes(undefined)) {
        const live = states.includes(true), flagged = own.some((l) => l.productHidden)
        if ((!live && p.active) || (live && flagged)) {
          await prisma.product.update({ where: { id: p.id }, data: { active: live } })
          await prisma.mlListing.updateMany({ where: { id: { in: own.map((l) => l.id) } }, data: { productHidden: !live } })
          r.updated++
        }
      }

      // Preço e conteúdo: só quando o anúncio mudou lá.
      const changed = own.filter((l) => { const i = itemById.get(l.mlItemId); return i?.last_updated && i.last_updated !== l.mlUpdatedAt && isLive(i) })
      if (!changed.length) continue
      const groupItemsList = [...new Set(own.map((l) => l.mlItemId))].map((id) => itemById.get(id)).filter((i): i is MlItem => !!i && isLive(i))
      const units = own.map((l) => ({ l, u: unitByKey.get(unitKey({ itemId: l.mlItemId, variationId: l.mlVariationId })) })).filter((x): x is { l: MlListing; u: MlUnit } => !!x.u?.live)
      const lead = groupItemsList[0]
      if (!lead || !units.length) continue
      const price = priceOf(units.map((x) => x.u))
      await prisma.product.update({ where: { id: p.id }, data: { ...contentOf(lead, await api.description(lead.id)), ...(price ? { priceCents: price, manualPriceCents: price, compareAtCents: compareAt(lead, price) } : {}) } })
      for (const v of p.variants) {
        const vu = units.filter((x) => x.l.variantId === v.id).map((x) => x.u)
        const vp = priceOf(vu)
        if (vp) await prisma.productVariant.update({ where: { id: v.id }, data: { priceCents: vp === price ? null : vp } })
      }
      await syncPhotos(prisma, api, storeId, p.id, groupItemsList, r)
      for (const l of own) await prisma.mlListing.update({ where: { id: l.id }, data: { mlUpdatedAt: itemById.get(l.mlItemId)?.last_updated ?? l.mlUpdatedAt, permalink: itemById.get(l.mlItemId)?.permalink ?? l.permalink } })
      r.updated++
    } catch (e) {
      r.errors++
      await prisma.mlListing.updateMany({ where: { id: { in: group.map((l) => l.id) } }, data: { lastError: (e as Error).message.slice(0, 300) } })
    }
  }

  // Estoque que mudou na loja → um PUT por anúncio.
  for (const [itemId, qty] of pushes) {
    const ids = [...qty.values()]
    try {
      // Lê de novo na hora: se vendeu lá neste meio-tempo, deixa para a próxima volta em vez de desfazer a venda.
      const now = await api.item(itemId)
      const units = new Map(unitsOf(now).map((u) => [u.variationId, u]))
      const same = itemById.get(itemId)!
      if (unitsOf(same).some((u) => units.get(u.variationId)?.stock !== u.stock)) {
        await prisma.mlListing.updateMany({ where: { id: { in: ids.map((x) => x.link.id) } }, data: { pushingStock: null } })
        r.more = true
        continue
      }
      await api.setStock(now, new Map([...qty].map(([k, x]) => [k, x.qty])))
      for (const x of ids) await prisma.mlListing.update({ where: { id: x.link.id }, data: { syncedStock: x.qty, pushingStock: null, lastError: null } })
      r.pushed += ids.length
    } catch (e) {
      r.errors++
      await prisma.mlListing.updateMany({ where: { id: { in: ids.map((x) => x.link.id) } }, data: { lastError: `Estoque não enviado: ${(e as Error).message}`.slice(0, 300) } })
    }
  }
}

// ---------- 3. Anúncios novos ----------

async function importNew(
  prisma: PrismaClient, api: MlClient, storeId: string, mlUserId: string, links: MlListing[], items: MlItem[], r: MlSyncResult,
  progress: (phase: string, done?: number, total?: number) => Promise<unknown>, until: number,
) {
  const known = new Set(links.map((l) => unitKey({ itemId: l.mlItemId, variationId: l.mlVariationId })))
  const linksByGroup = new Map<string, MlListing[]>()
  for (const l of links) linksByGroup.set(l.groupKey, [...(linksByGroup.get(l.groupKey) || []), l])
  const todo = [...groupItems(items)].filter(([, list]) => list.some((i) => unitsOf(i).some((u) => !known.has(unitKey(u)))))
  const categories = new Map<string, string | null>()
  let done = 0
  for (const [groupKey, list] of todo) {
    if (Date.now() > until) { r.more = true; break }
    await progress('novos', done++, todo.length)
    try {
      // Lê cada anúncio novo por inteiro (o lote pode vir sem o SKU das variações).
      const full: MlItem[] = []
      for (const i of list) full.push(await api.item(i.id))
      const units = full.flatMap(unitsOf).filter((u) => !known.has(unitKey(u)) && u.priceCents > 0)
      if (!units.length) continue
      // Inclui as ligações do mesmo anúncio guardadas em outro grupo (anúncio criado pela loja: grupo "p:<produto>").
      const ids = new Set(list.map((i) => i.id))
      const before = [...new Map([...(linksByGroup.get(groupKey) || []), ...links.filter((l) => ids.has(l.mlItemId))].map((l) => [l.id, l])).values()]
      const group = before.find((l) => l.groupKey.startsWith('p:'))?.groupKey ?? groupKey
      const link = (u: MlUnit, d: { productId: string | null; variantId?: string | null; origin?: 'ML' | 'STORE'; stock: number | null }): Prisma.MlListingUncheckedCreateInput => {
        const i = full.find((x) => x.id === u.itemId)!
        return { storeId, mlUserId, mlItemId: u.itemId, mlVariationId: u.variationId, groupKey: group, productId: d.productId, variantId: d.variantId ?? null, origin: d.origin ?? 'ML', permalink: i.permalink ?? null, syncedStock: d.stock, mlUpdatedAt: i.last_updated ?? null }
      }

      if (before.length) {
        // Cor/tamanho novo de um produto já conhecido.
        const productId = before.find((l) => l.productId)?.productId ?? null
        if (!productId) { await prisma.mlListing.createMany({ data: units.map((u) => link(u, { productId: null, stock: null })), skipDuplicates: true }); continue }
        await addVariants(prisma, productId, before, units, full, link)
        r.updated++
        continue
      }

      const match = await matchBySku(prisma, storeId, units)
      if (match) {
        // Já existe na loja: liga. Com estoque controlado, fica o MENOR dos dois (nunca vende o que não tem).
        await prisma.$transaction(async (tx) => {
          for (const { u, productId, variantId, stock } of match) {
            if (stock != null && u.stock < stock) {
              if (variantId) await tx.productVariant.update({ where: { id: variantId }, data: { stock: u.stock } })
              else await tx.product.update({ where: { id: productId }, data: { stock: u.stock } })
            }
            await tx.mlListing.create({ data: link(u, { productId, variantId, origin: 'STORE', stock: stock == null ? null : u.stock }) })
          }
        })
        r.linked++
        continue
      }

      await createProduct(prisma, api, storeId, full, units, link, categories, r)
      r.created++
    } catch (e) {
      r.errors++
      console.error(`[mercado livre] ${groupKey}:`, (e as Error).message)
    }
  }
}

type LinkFn = (u: MlUnit, d: { productId: string | null; variantId?: string | null; origin?: 'ML' | 'STORE'; stock: number | null }) => Prisma.MlListingUncheckedCreateInput

/** Todos os SKUs do anúncio apontam para UM produto da loja? Qualquer dúvida (sem SKU, SKU repetido) = não liga. */
async function matchBySku(prisma: PrismaClient, storeId: string, units: MlUnit[]) {
  const skus = units.map((u) => u.sku)
  if (skus.some((s) => !s)) return null
  const products = await prisma.product.findMany({
    where: { storeId, OR: [{ sku: { in: skus as string[] } }, { variants: { some: { sku: { in: skus as string[] } } } }] },
    select: { id: true, sku: true, stock: true, variants: { select: { id: true, sku: true, stock: true } } },
  })
  if (products.length !== 1) return null
  const p = products[0]
  const out: { u: MlUnit; productId: string; variantId: string | null; stock: number | null }[] = []
  for (const u of units) {
    const vs = p.variants.filter((v) => v.sku === u.sku)
    if (vs.length === 1) out.push({ u, productId: p.id, variantId: vs[0].id, stock: vs[0].stock })
    else if (!p.variants.length && p.sku === u.sku) out.push({ u, productId: p.id, variantId: null, stock: p.stock })
    else return null
  }
  return out
}

function contentOf(lead: MlItem, description: string) {
  return { title: (lead.family_id && lead.family_name ? lead.family_name : lead.title).trim().slice(0, 150), description: textToHtml(description) || null }
}

/** "De" só quando o ML mostra preço original maior. */
function compareAt(lead: MlItem, priceCents: number) {
  const o = cents(lead.original_price)
  return o > priceCents ? o : null
}

async function categoryFor(prisma: PrismaClient, api: MlClient, storeId: string, mlCategory: string | undefined, cache: Map<string, string | null>) {
  if (!mlCategory) return null
  if (cache.has(mlCategory)) return cache.get(mlCategory)!
  const supplierRef = `ml:${mlCategory}`
  let id = (await prisma.category.findFirst({ where: { storeId, supplierRef }, select: { id: true } }))?.id ?? null
  if (!id) {
    const name = await api.categoryName(mlCategory).catch(() => null)
    if (name) {
      const same = await prisma.category.findFirst({ where: { storeId, name: { equals: name, mode: 'insensitive' } }, select: { id: true } })
      if (same) id = same.id
      else {
        const last = await prisma.category.aggregate({ where: { storeId }, _max: { position: true } })
        const base = slugify(name) || 'categoria'
        const slug = (await prisma.category.findFirst({ where: { storeId, slug: base } })) ? `${base}-${mlCategory.toLowerCase()}` : base
        id = (await prisma.category.create({ data: { storeId, name: name.slice(0, 80), slug, supplierRef, position: (last._max.position ?? -1) + 1 } })).id
      }
    }
  }
  cache.set(mlCategory, id)
  return id
}

async function createProduct(prisma: PrismaClient, api: MlClient, storeId: string, full: MlItem[], units: MlUnit[], link: LinkFn, categories: Map<string, string | null>, r: MlSyncResult) {
  const lead = full[0]
  const price = priceOf(units)
  const categoryId = await categoryFor(prisma, api, storeId, lead.category_id, categories)
  const content = contentOf(lead, await api.description(lead.id))
  // Clássico e Premium do mesmo produto = uma opção só na loja, com dois anúncios ligados.
  const options = distinctOptions(units)
  const simple = options.length === 1 && !options[0][0].variationId && full.length === options[0].length
  const productId = await prisma.$transaction(async (tx) => {
    const p = await tx.product.create({
      data: {
        storeId, source: 'MANUAL', ...content, sku: simple ? options[0][0].sku : null, priceCents: price, manualPriceCents: price, compareAtCents: compareAt(lead, price),
        stock: simple ? options[0][0].stock : null, active: true, categoryId,
      },
    })
    if (simple) {
      for (const u of options[0]) await tx.mlListing.create({ data: link(u, { productId: p.id, stock: u.stock }) })
      return p.id
    }
    const taken = new Set<string>()
    for (const [position, o] of options.entries()) {
      const u = o[0]
      const v = await tx.productVariant.create({ data: { productId: p.id, name: uniqueName(u.name, taken), color: u.color, size: u.size, sku: u.sku, priceCents: priceOf(o) === price ? null : priceOf(o), stock: u.stock, position } })
      for (const x of o) await tx.mlListing.create({ data: link(x, { productId: p.id, variantId: v.id, stock: x.stock }) })
    }
    return p.id
  })
  await syncPhotos(prisma, api, storeId, productId, full, r)
}

function distinctOptions(units: MlUnit[]): MlUnit[][] {
  const by = new Map<string, MlUnit[]>()
  for (const u of units) { const k = u.sameAs || unitKey(u); by.set(k, [...(by.get(k) || []), u]) }
  return [...by.values()]
}

async function addVariants(prisma: PrismaClient, productId: string, before: MlListing[], units: MlUnit[], full: MlItem[], link: LinkFn) {
  const allUnits = new Map(full.flatMap(unitsOf).map((u) => [unitKey(u), u]))
  await prisma.$transaction(async (tx) => {
    const p = await tx.product.findUniqueOrThrow({ where: { id: productId }, include: { variants: true } })
    const origin = before[0].origin
    const taken = new Set(p.variants.map((v) => v.name))
    let position = p.variants.length
    const bySame = new Map<string, MlListing>()
    for (const l of before) { const s = allUnits.get(unitKey({ itemId: l.mlItemId, variationId: l.mlVariationId }))?.sameAs; if (s) bySame.set(s, l) }
    const fresh: MlUnit[] = []
    for (const u of units) {
      const twin = u.sameAs ? bySame.get(u.sameAs) : undefined
      if (twin) await tx.mlListing.create({ data: link(u, { productId, variantId: twin.variantId, origin, stock: twin.syncedStock == null ? null : u.stock }) })
      else fresh.push(u)
    }
    if (!fresh.length) return
    if (origin === 'STORE') {
      // Produto do lojista: não inventa variação nele. Guarda como "não importar".
      for (const u of fresh) await tx.mlListing.create({ data: link(u, { productId: null, origin, stock: null }) })
      return
    }
    if (!p.variants.length) {
      // Era um produto simples e ganhou opções: o que já existia vira a primeira opção.
      const first = before.find((l) => l.productId)!
      const u = allUnits.get(unitKey({ itemId: first.mlItemId, variationId: first.mlVariationId }))
      const v = await tx.productVariant.create({ data: { productId, name: uniqueName(u?.name ?? null, taken), color: u?.color, size: u?.size, sku: p.sku, stock: p.stock, position: position++ } })
      await tx.mlListing.updateMany({ where: { productId }, data: { variantId: v.id } })
      await tx.product.update({ where: { id: productId }, data: { stock: null, sku: null } })
    }
    for (const o of distinctOptions(fresh)) {
      const u = o[0]
      const v = await tx.productVariant.create({ data: { productId, name: uniqueName(u.name, taken), color: u.color, size: u.size, sku: u.sku, priceCents: u.priceCents === p.priceCents ? null : u.priceCents, stock: u.stock, position: position++ } })
      for (const x of o) await tx.mlListing.create({ data: link(x, { productId, variantId: v.id, stock: x.stock }) })
    }
  })
}

// ---------- Fotos ----------

/** Deixa as fotos vindas do ML iguais às do anúncio. Fotos que o lojista enviou à loja continuam, depois delas. */
async function syncPhotos(prisma: PrismaClient, api: MlClient, storeId: string, productId: string, items: MlItem[], r: MlSyncResult) {
  const want = new Map<string, string>()
  for (const i of items) for (const p of i.pictures || []) { const url = p.secure_url || p.url; if (url && want.size < MAX_PHOTOS) want.set(`ml:${p.id}`, url) }
  if (!want.size) return
  const have = await prisma.productImage.findMany({ where: { productId }, orderBy: { position: 'asc' } })
  const mine = new Map(have.filter((h) => h.supplierKey?.startsWith('ml:')).map((h) => [h.supplierKey!, h]))
  let failed = 0
  for (const [key, url] of want) {
    if (mine.has(key)) continue
    try {
      const s = await saveImage(storeId, await api.picture(url))
      mine.set(key, await prisma.productImage.create({ data: { productId, url: s.url, path: s.path, width: s.width, height: s.height, source: 'UPLOAD', supplierKey: key, position: 999 } }))
    } catch (e) {
      failed++
      console.error(`[mercado livre] foto ${key}:`, (e as Error).message)
    }
  }
  if (failed) r.errors++
  // Só apaga as antigas se as novas chegaram: o produto nunca fica sem foto por falha de download.
  if (!failed) {
    for (const [key, img] of mine) {
      if (want.has(key)) continue
      mine.delete(key)
      await prisma.productImage.delete({ where: { id: img.id } })
      if (img.path && !(await prisma.productImage.count({ where: { path: img.path } }))) await deleteMediaFile(img.path)
    }
  }
  const order = [...[...want.keys()].flatMap((k) => mine.get(k) ?? []), ...have.filter((h) => !h.supplierKey?.startsWith('ml:'))]
  for (const [position, img] of order.entries()) if (img.position !== position) await prisma.productImage.update({ where: { id: img.id }, data: { position } })
}

