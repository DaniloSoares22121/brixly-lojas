'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { cleanSeoInput } from '@/lib/seo'
import { prisma } from '@/lib/db'
import { audit } from '@/lib/audit'
import { storeForAction } from '@/lib/store-context'
import { parseMoneyToCents } from '@/lib/format'
import { DEFAULT_PRICING, effectivePrice, priceFromCost, ruleFromStore } from '@/lib/pricing'
import { deleteMediaFile, MAX_UPLOAD_BYTES, MediaError, parseVideoLink, saveImage } from '@/lib/media'
import { sanitizeHtml } from '@/lib/richtext'
import { cloneProductData } from '@/lib/product-clone'
import { artOptions, CustomError, customSummary, recomputeCustomCost } from '@/lib/custom-product'
import { placementSizeCm } from '@/lib/dropsystem/client'

export interface ActionResult { ok: boolean; message: string; errors?: Record<string, string>; id?: string }

const NO_STORE: ActionResult = { ok: false, message: 'Nenhuma loja selecionada.' }
const ids = z.array(z.string().min(1).max(40)).min(1).max(500)

function done(message: string, extra: Partial<ActionResult> = {}): ActionResult {
  revalidatePath('/painel', 'layout')
  return { ok: true, message, ...extra }
}

// ---------- Em massa ----------

export async function bulkSetActiveAction(productIds: string[], active: boolean): Promise<ActionResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  const list = ids.parse(productIds)
  // Sem preço não dá para ativar.
  const where = { storeId: ctx.store.id, id: { in: list }, ...(active ? { priceCents: { gt: 0 } } : {}) }
  const r = await prisma.product.updateMany({ where, data: { active } })
  const skipped = list.length - r.count
  return done(`${r.count} ${r.count === 1 ? 'produto' : 'produtos'} ${active ? 'ativado(s)' : 'desativado(s)'}${skipped && active ? ` · ${skipped} sem preço ficaram de fora` : ''}.`)
}

export async function bulkSetCategoryAction(productIds: string[], categoryId: string | null): Promise<ActionResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  const list = ids.parse(productIds)
  if (categoryId) {
    const cat = await prisma.category.findFirst({ where: { id: z.string().max(40).parse(categoryId), storeId: ctx.store.id } })
    if (!cat) return { ok: false, message: 'Categoria não encontrada.' }
  }
  const r = await prisma.product.updateMany({ where: { storeId: ctx.store.id, id: { in: list } }, data: { categoryId, categoryEdited: true } })
  return done(`${r.count} ${r.count === 1 ? 'produto movido' : 'produtos movidos'} ${categoryId ? 'para a categoria' : 'para "sem categoria"'}.`)
}

export async function markReviewedAction() {
  const ctx = await storeForAction()
  if (!ctx) return
  await prisma.store.update({ where: { id: ctx.store.id }, data: { productsReviewedAt: new Date() } })
  revalidatePath('/painel', 'layout')
}

// ---------- Produto ----------

const productSchema = z.object({
  title: z.string().trim().min(2, 'Informe o nome do produto.').max(150, 'Nome muito longo (máx. 150).'),
  description: z.string().trim().max(50_000, 'Descrição muito longa.'),
  sku: z.string().trim().max(60),
  categoryId: z.string().max(40),
  priceMode: z.enum(['rule', 'manual']),
  price: z.string().max(20),
  compareAt: z.string().max(20),
  cost: z.string().max(20),
  stock: z.string().max(10),
  active: z.enum(['0', '1']),
})

export async function saveProductAction(productId: string | null, fd: FormData): Promise<ActionResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  const raw = Object.fromEntries(Object.keys(productSchema.shape).map((k) => [k, String(fd.get(k) ?? '')]))
  const parsed = productSchema.safeParse(raw)
  if (!parsed.success) {
    const errors: Record<string, string> = {}
    for (const i of parsed.error.issues) errors[String(i.path[0])] ??= i.message
    return { ok: false, message: 'Confira os campos destacados.', errors }
  }
  const d = parsed.data
  const store = ctx.store
  const existing = productId ? await prisma.product.findFirst({ where: { id: z.string().max(40).parse(productId), storeId: store.id } }) : null
  if (productId && !existing) return { ok: false, message: 'Produto não encontrado.' }

  const seo = cleanSeoInput({ title: fd.get('seoTitle'), description: fd.get('seoDescription'), keywords: fd.get('seoKeywords') })
  const errors: Record<string, string> = { ...seo.errors }
  const isSupplier = existing?.source === 'SUPPLIER'
  const cost = isSupplier ? existing!.costCents : d.cost ? parseMoneyToCents(d.cost) : null
  if (!isSupplier && d.cost && cost === null) errors.cost = 'Valor inválido.'
  const manual = d.priceMode === 'manual' ? parseMoneyToCents(d.price) : null
  if (d.priceMode === 'manual' && (!manual || manual <= 0)) errors.price = 'Informe o preço de venda.'
  if (d.priceMode === 'rule' && !cost) errors.price = 'Sem custo não dá para usar a regra: informe o preço à mão.'
  const compareAt = d.compareAt ? parseMoneyToCents(d.compareAt) : null
  if (d.compareAt && compareAt === null) errors.compareAt = 'Valor inválido.'
  let stock: number | null = null
  if (d.stock !== '') {
    stock = Number(d.stock)
    if (!Number.isInteger(stock) || stock < 0) errors.stock = 'Use um número inteiro (ou deixe vazio = sob encomenda).'
  }
  let categoryId: string | null = null
  if (d.categoryId) {
    const cat = await prisma.category.findFirst({ where: { id: d.categoryId, storeId: store.id } })
    if (!cat) errors.categoryId = 'Categoria não encontrada.'
    else categoryId = cat.id
  }
  if (Object.keys(errors).length) return { ok: false, message: 'Confira os campos destacados.', errors }

  const rule = ruleFromStore(store)
  const priceCents = effectivePrice({ costCents: cost, manualPriceCents: manual, priceCents: existing?.priceCents ?? 0 }, rule)
  if (compareAt && compareAt <= priceCents) return { ok: false, message: 'Confira os campos destacados.', errors: { compareAt: 'O preço "de" precisa ser maior que o preço de venda.' } }

  const description = sanitizeHtml(d.description) || null
  const data = {
    title: d.title, description, categoryId, ...seo.data, manualPriceCents: manual, priceCents, compareAtCents: compareAt, active: d.active === '1',
    ...(isSupplier ? {} : { sku: d.sku || null, costCents: cost, stock }),
  }
  if (existing) {
    await prisma.product.update({
      where: { id: existing.id },
      data: {
        ...data,
        titleEdited: existing.titleEdited || d.title !== existing.title,
        descriptionEdited: existing.descriptionEdited || description !== existing.description,
        categoryEdited: existing.categoryEdited || categoryId !== existing.categoryId,
      },
    })
    return done('Produto salvo.', { id: existing.id })
  }
  const p = await prisma.product.create({ data: { ...data, storeId: store.id, source: 'MANUAL' } })
  await audit({ actor: ctx.actor, action: 'product.create', targetType: 'product', targetId: p.id, summary: `Criou o produto ${p.title}` })
  return done('Produto criado.', { id: p.id })
}

export async function deleteProductAction(productId: string): Promise<ActionResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  const p = await prisma.product.findFirst({ where: { id: z.string().max(40).parse(productId), storeId: ctx.store.id }, include: { images: true, _count: { select: { orderItems: true } } } })
  if (!p) return { ok: false, message: 'Produto não encontrado.' }
  // Original do fornecedor voltaria na próxima sincronização; o clone (supplierRef nulo) pode ser apagado.
  if (p.source === 'SUPPLIER' && p.supplierRef) return { ok: false, message: 'Produtos do fornecedor não são apagados (voltariam na próxima sincronização). Desative em vez disso.' }
  if (p._count.orderItems) {
    await prisma.product.update({ where: { id: p.id }, data: { active: false } })
    return done('O produto tem pedidos, então foi só desativado.')
  }
  await prisma.product.delete({ where: { id: p.id } })
  for (const img of p.images) await deleteMediaFile(img.path)
  revalidatePath('/painel', 'layout')
  redirect('/painel/produtos')
}

export async function setVariantActiveAction(variantId: string, active: boolean): Promise<ActionResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  const v = await prisma.productVariant.findFirst({ where: { id: z.string().max(40).parse(variantId), product: { storeId: ctx.store.id } } })
  if (!v) return { ok: false, message: 'Variação não encontrada.' }
  await prisma.productVariant.update({ where: { id: v.id }, data: { active } })
  return done(active ? 'Variação ativada.' : 'Variação desativada.')
}

// ---------- Fotos ----------

async function ownedProduct(storeId: string, productId: string) {
  return prisma.product.findFirst({ where: { id: z.string().max(40).parse(productId), storeId }, include: { images: { orderBy: { position: 'asc' } } } })
}

export async function uploadImagesAction(productId: string, fd: FormData): Promise<ActionResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  const p = await ownedProduct(ctx.store.id, productId)
  if (!p) return { ok: false, message: 'Produto não encontrado.' }
  const files = fd.getAll('files').filter((f): f is File => typeof f === 'object' && 'arrayBuffer' in f && f.size > 0)
  if (!files.length) return { ok: false, message: 'Escolha pelo menos uma foto.' }
  if (p.images.length + files.length > 20) return { ok: false, message: 'Cada produto pode ter até 20 fotos.' }
  let pos = p.images.length
  let saved = 0
  const errors: string[] = []
  for (const f of files.slice(0, 10)) {
    if (f.size > MAX_UPLOAD_BYTES) { errors.push(`${f.name}: maior que 10 MB`); continue }
    try {
      const img = await saveImage(ctx.store.id, Buffer.from(await f.arrayBuffer()))
      await prisma.productImage.create({ data: { productId: p.id, url: img.url, path: img.path, width: img.width, height: img.height, source: 'UPLOAD', position: pos++ } })
      saved++
    } catch (e) {
      errors.push(`${f.name}: ${e instanceof MediaError ? e.message : 'não foi possível processar'}`)
    }
  }
  if (saved) await prisma.product.update({ where: { id: p.id }, data: { imagesEdited: true } })
  revalidatePath('/painel', 'layout')
  if (!saved) return { ok: false, message: errors[0] || 'Nenhuma foto enviada.' }
  return { ok: true, message: `${saved} ${saved === 1 ? 'foto enviada' : 'fotos enviadas'}${errors.length ? ` · ${errors.length} com problema: ${errors[0]}` : ''}.` }
}

export async function replaceImageAction(imageId: string, fd: FormData): Promise<ActionResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  const img = await prisma.productImage.findFirst({ where: { id: z.string().max(40).parse(imageId), product: { storeId: ctx.store.id } } })
  if (!img) return { ok: false, message: 'Foto não encontrada.' }
  const f = fd.get('file')
  if (!f || typeof f !== 'object' || !('arrayBuffer' in f) || !f.size) return { ok: false, message: 'Escolha a foto nova.' }
  try {
    const saved = await saveImage(ctx.store.id, Buffer.from(await (f as File).arrayBuffer()))
    await prisma.productImage.update({ where: { id: img.id }, data: { url: saved.url, path: saved.path, width: saved.width, height: saved.height, source: 'UPLOAD', supplierKey: img.supplierKey } })
    await prisma.product.update({ where: { id: img.productId }, data: { imagesEdited: true } })
    if (img.path && img.path !== saved.path && !(await prisma.productImage.count({ where: { path: img.path } }))) await deleteMediaFile(img.path)
  } catch (e) {
    return { ok: false, message: e instanceof MediaError ? e.message : 'Não foi possível processar a foto.' }
  }
  return done('Foto trocada.')
}

export async function deleteImageAction(imageId: string): Promise<ActionResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  const img = await prisma.productImage.findFirst({ where: { id: z.string().max(40).parse(imageId), product: { storeId: ctx.store.id } } })
  if (!img) return { ok: false, message: 'Foto não encontrada.' }
  await prisma.productImage.delete({ where: { id: img.id } })
  const rest = await prisma.productImage.findMany({ where: { productId: img.productId }, orderBy: { position: 'asc' }, select: { id: true } })
  await prisma.$transaction(rest.map((r, i) => prisma.productImage.update({ where: { id: r.id }, data: { position: i } })))
  await prisma.product.update({ where: { id: img.productId }, data: { imagesEdited: true } })
  if (img.path && !(await prisma.productImage.count({ where: { path: img.path } }))) await deleteMediaFile(img.path)
  if (img.posterPath && !(await prisma.productImage.count({ where: { posterPath: img.posterPath } }))) await deleteMediaFile(img.posterPath)
  return done(img.kind === 'IMAGE' ? 'Foto apagada.' : 'Vídeo apagado.')
}

/** Nova ordem das fotos (a primeira é a principal). Só aceita exatamente as fotos do produto. */
export async function reorderImagesAction(productId: string, orderedIds: string[]): Promise<ActionResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  const p = await ownedProduct(ctx.store.id, productId)
  if (!p) return { ok: false, message: 'Produto não encontrado.' }
  const list = ids.parse(orderedIds)
  const mine = new Set(p.images.map((i) => i.id))
  if (list.length !== mine.size || !list.every((id) => mine.has(id))) return { ok: false, message: 'Lista de fotos desatualizada. Recarregue a página.' }
  await prisma.$transaction([
    ...list.map((id, i) => prisma.productImage.update({ where: { id }, data: { position: i } })),
    prisma.product.update({ where: { id: p.id }, data: { imagesEdited: true } }),
  ])
  return done('Ordem das fotos salva.')
}

// ---------- Regra de preço ----------

const ruleSchema = z.object({
  markup: z.string().trim().max(10),
  rounding: z.enum(['NONE', 'END_90', 'END_99', 'INTEGER']),
  minPrice: z.string().trim().max(20),
  autoPublish: z.enum(['0', '1']),
})

export async function savePricingRuleAction(fd: FormData): Promise<ActionResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  const parsed = ruleSchema.safeParse(Object.fromEntries(['markup', 'rounding', 'minPrice', 'autoPublish'].map((k) => [k, String(fd.get(k) ?? '')])))
  if (!parsed.success) return { ok: false, message: 'Confira os campos.' }
  const markup = Number(parsed.data.markup.replace(',', '.'))
  if (!Number.isFinite(markup) || markup < 0 || markup > 1000) return { ok: false, message: 'Margem entre 0% e 1000%.', errors: { markup: 'Entre 0 e 1000.' } }
  const min = parsed.data.minPrice ? parseMoneyToCents(parsed.data.minPrice) : 0
  if (min === null || min < 0) return { ok: false, message: 'Preço mínimo inválido.', errors: { minPrice: 'Valor inválido.' } }
  const store = await prisma.store.update({
    where: { id: ctx.store.id },
    data: { pricingMarkupPercent: Math.round(markup * 100) / 100, pricingRounding: parsed.data.rounding, pricingMinPriceCents: min, autoPublishNew: parsed.data.autoPublish === '1', productsReviewedAt: ctx.store.productsReviewedAt ?? undefined },
  })
  // Recalcula todos os produtos que seguem a regra.
  const rule = ruleFromStore(store)
  const follow = await prisma.product.findMany({ where: { storeId: store.id, manualPriceCents: null, costCents: { gt: 0 } }, select: { id: true, costCents: true, priceCents: true } })
  const changes = follow.map((p) => ({ id: p.id, price: priceFromCost(p.costCents!, rule), old: p.priceCents })).filter((c) => c.price !== c.old)
  for (let i = 0; i < changes.length; i += 200) {
    await prisma.$transaction(changes.slice(i, i + 200).map((c) => prisma.product.update({ where: { id: c.id }, data: { priceCents: c.price } })))
  }
  await audit({ actor: ctx.actor, action: 'store.pricing_rule', targetType: 'store', targetId: store.id, summary: `Mudou a regra de preço da loja ${store.name} (${markup}% · mín. ${(min / 100).toFixed(2)})`, meta: { markup, rounding: parsed.data.rounding, min, recalculated: changes.length } })
  return done(`Regra salva. ${changes.length} ${changes.length === 1 ? 'preço recalculado' : 'preços recalculados'}.`)
}

export async function resetPricingRuleAction(): Promise<ActionResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  const fd = new FormData()
  fd.set('markup', String(DEFAULT_PRICING.markupPercent))
  fd.set('rounding', DEFAULT_PRICING.rounding)
  fd.set('minPrice', (DEFAULT_PRICING.minPriceCents / 100).toFixed(2).replace('.', ','))
  fd.set('autoPublish', ctx.store.autoPublishNew ? '1' : '0')
  return savePricingRuleAction(fd)
}


// ---------- Ações rápidas (menu de 3 pontos, edição na lista) ----------

export async function setProductActiveAction(productId: string, active: boolean): Promise<ActionResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  const p = await prisma.product.findFirst({ where: { id: z.string().max(40).parse(productId), storeId: ctx.store.id } })
  if (!p) return { ok: false, message: 'Produto não encontrado.' }
  if (active && p.priceCents <= 0) return { ok: false, message: 'Defina o preço antes de ativar.' }
  if (active && p.supplierRemovedAt) return { ok: false, message: 'A peça está indisponível no Drop System: não dá para ativar agora.' }
  if (active && p.isCustom && !(await prisma.productArtwork.count({ where: { productId: p.id } }))) return { ok: false, message: 'Envie pelo menos uma estampa antes de ativar o personalizado.' }
  await prisma.product.update({ where: { id: p.id }, data: { active, ...(active ? { customIssue: null } : {}) } })
  return done(active ? `${p.title} está na loja.` : `${p.title} foi escondido da loja.`)
}

export async function quickPriceAction(productId: string, priceText: string): Promise<ActionResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  const p = await prisma.product.findFirst({ where: { id: z.string().max(40).parse(productId), storeId: ctx.store.id } })
  if (!p) return { ok: false, message: 'Produto não encontrado.' }
  const cents = priceText.trim() ? parseMoneyToCents(priceText) : null
  if (priceText.trim() && (!cents || cents <= 0)) return { ok: false, message: 'Preço inválido.' }
  // vazio = volta para a regra da loja
  const priceCents = effectivePrice({ costCents: p.costCents, manualPriceCents: cents, priceCents: p.priceCents }, ruleFromStore(ctx.store))
  if (p.compareAtCents && p.compareAtCents <= priceCents) await prisma.product.update({ where: { id: p.id }, data: { compareAtCents: null } })
  await prisma.product.update({ where: { id: p.id }, data: { manualPriceCents: cents, priceCents } })
  return done(cents ? 'Preço salvo.' : 'Preço voltou para a regra da loja.')
}

/**
 * "Clonar": cópia desativada para editar. Clone de produto do FORNECEDOR continua sendo entregue pelo Drop System:
 * fica source SUPPLIER ligado pelo catalogProductId (supplierRef nulo, porque é único por loja) — a sincronização leva
 * custo/estoque/disponibilidade, mas nunca troca título, descrição nem fotos do clone (marcados como editados).
 */
export async function duplicateProductAction(productId: string): Promise<ActionResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  const p = await prisma.product.findFirst({ where: { id: z.string().max(40).parse(productId), storeId: ctx.store.id }, include: { images: true, variants: true, artworks: true } })
  if (!p) return { ok: false, message: 'Produto não encontrado.' }
  const copy = await prisma.product.create({ data: cloneProductData(p) })
  await audit({ actor: ctx.actor, action: 'product.clone', targetType: 'product', targetId: copy.id, summary: `Clonou o produto ${p.title}`, meta: { from: p.id } })
  revalidatePath('/painel', 'layout')
  return { ok: true, message: 'Clone criado (desativado). Ajuste e ative quando quiser.', id: copy.id }
}

// ---------- Personalizado (peça do fornecedor + estampas) ----------

/** "Criar personalizado": clone da peça do Drop System que aceita estampa, pronto para receber os PNGs. */
export async function createCustomAction(productId: string): Promise<ActionResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  try {
    const o = await artOptions(prisma, ctx.store.id, z.string().max(40).parse(productId))
    if (!o.acceptsArt || !o.placements.length) return { ok: false, message: 'Esta peça não aceita estampa no Drop System. Escolha uma peça personalizável (ex.: camiseta para estampar).' }
    const p = await prisma.product.findFirst({ where: { id: o.product.id, storeId: ctx.store.id }, include: { images: true, variants: true, artworks: true } })
    const copy = await prisma.product.create({ data: cloneProductData(p!, { custom: true }) })
    await audit({ actor: ctx.actor, action: 'product.custom', targetType: 'product', targetId: copy.id, summary: `Criou um personalizado a partir de ${p!.title}`, meta: { from: p!.id } })
    revalidatePath('/painel', 'layout')
    return { ok: true, message: 'Personalizado criado (desativado). Agora envie as estampas e gere as fotos do produto estampado.', id: copy.id }
  } catch (e) {
    return { ok: false, message: e instanceof CustomError ? e.message : 'Não foi possível falar com o Drop System agora.' }
  }
}

export interface ArtworkPanel {
  ok: boolean; message?: string; acceptsArt?: boolean
  placements?: { id: string; name: string; priceCents: number; idealPx: string | null }[]
  artworks?: { id: string; placementId: string; name: string; priceCents: number; url: string; width: number | null; height: number | null; hasAlpha: boolean; notes: string }[]
  summary?: { pieceCents: number; artworkCents: number; costCents: number; priceCents: number; profitCents: number }
}

/** Estampas do personalizado + locais permitidos para a peça (preços de agora no Drop System). */
export async function artworkPanelAction(productId: string): Promise<ArtworkPanel> {
  const ctx = await storeForAction()
  if (!ctx) return { ok: false, message: NO_STORE.message }
  try {
    const o = await artOptions(prisma, ctx.store.id, z.string().max(40).parse(productId))
    if (o.product.supplierRef) return { ok: false, message: 'Use “Criar personalizado” para estampar esta peça (o original do fornecedor fica como está).' }
    const arts = await prisma.productArtwork.findMany({ where: { productId: o.product.id }, orderBy: { position: 'asc' } })
    const cat = o.product.catalogProductId ? await prisma.supplierCatalogProduct.findUnique({ where: { id: o.product.catalogProductId }, select: { costCents: true } }) : null
    const live = new Map(o.placements.map((x) => [x.id, x]))
    const current = arts.map((a) => ({ ...a, placementPriceCents: live.get(a.placementId)?.priceCents ?? a.placementPriceCents }))
    const sum = customSummary({ priceCents: o.product.priceCents, accountCostCents: o.product.accountCostCents, catalogCostCents: cat?.costCents ?? null }, current)
    return {
      ok: true, acceptsArt: o.acceptsArt,
      placements: o.placements.map((x) => {
        const s = placementSizeCm(x.name)
        return { id: x.id, name: x.name, priceCents: x.priceCents, idealPx: s ? `${Math.round((s.w / 2.54) * 300)}x${Math.round((s.h / 2.54) * 300)} px` : null }
      }),
      artworks: current.map((a) => ({ id: a.id, placementId: a.placementId, name: a.placementName, priceCents: a.placementPriceCents, url: a.url, width: a.width, height: a.height, hasAlpha: a.hasAlpha, notes: a.notes || '' })),
      summary: { ...sum, priceCents: o.product.priceCents },
    }
  } catch (e) {
    return { ok: false, message: e instanceof CustomError ? e.message : 'Não foi possível falar com o Drop System agora.' }
  }
}

export async function saveArtworkNotesAction(artworkId: string, notes: string): Promise<ActionResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  const a = await prisma.productArtwork.findFirst({ where: { id: z.string().max(40).parse(artworkId), product: { storeId: ctx.store.id } } })
  if (!a) return { ok: false, message: 'Estampa não encontrada.' }
  await prisma.productArtwork.update({ where: { id: a.id }, data: { notes: String(notes || '').trim().slice(0, 300) || null } })
  return { ok: true, message: 'Observação salva.' }
}

export async function removeArtworkAction(artworkId: string): Promise<ActionResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  const a = await prisma.productArtwork.findFirst({ where: { id: z.string().max(40).parse(artworkId), product: { storeId: ctx.store.id } } })
  if (!a) return { ok: false, message: 'Estampa não encontrada.' }
  // O arquivo fica no disco: clones e pedidos já feitos podem usar o mesmo PNG.
  await prisma.productArtwork.delete({ where: { id: a.id } })
  await recomputeCustomCost(prisma, a.productId)
  revalidatePath('/painel', 'layout')
  return { ok: true, message: 'Estampa removida.' }
}

/** Dados completos para o "Visualizar" (painel lateral com galeria). */
export async function productDetailsAction(productId: string) {
  const ctx = await storeForAction()
  if (!ctx) return null
  const p = await prisma.product.findFirst({
    where: { id: z.string().max(40).parse(productId), storeId: ctx.store.id },
    include: { images: { where: { hidden: false }, orderBy: { position: 'asc' } }, variants: { orderBy: { position: 'asc' } }, category: { select: { name: true } } },
  })
  if (!p) return null
  const [views, sold] = await Promise.all([
    prisma.storeEvent.count({ where: { storeId: ctx.store.id, productId: p.id, type: 'VIEW' } }),
    prisma.orderItem.aggregate({ where: { productId: p.id, order: { storeId: ctx.store.id, status: 'PAID' } }, _sum: { quantity: true } }),
  ])
  return {
    id: p.id, title: p.title, description: p.description, sku: p.sku, source: p.source, costCents: p.costCents, priceCents: p.priceCents, manual: p.manualPriceCents != null,
    compareAtCents: p.compareAtCents, stock: p.stock, active: p.active, category: p.category?.name ?? null, removed: !!p.supplierRemovedAt, weightGrams: p.weightGrams,
    media: p.images.map((i) => ({ id: i.id, url: i.url, kind: i.kind, posterUrl: i.posterUrl, alt: i.alt, source: i.source })),
    variants: p.variants.map((v) => ({ id: v.id, name: v.name, sku: v.sku, priceCents: v.priceCents, stock: v.stock, active: v.active })),
    views, sold: sold._sum.quantity ?? 0, updatedAt: p.updatedAt.toISOString(),
  }
}

// ---------- Variações ----------

const variantRow = z.object({ id: z.string().max(40), sku: z.string().trim().max(60), price: z.string().max(20), stock: z.string().max(10), active: z.boolean() })

export async function saveVariantsAction(productId: string, rows: unknown): Promise<ActionResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  const p = await prisma.product.findFirst({ where: { id: z.string().max(40).parse(productId), storeId: ctx.store.id }, include: { variants: { select: { id: true } } } })
  if (!p) return { ok: false, message: 'Produto não encontrado.' }
  const list = z.array(variantRow).max(500).parse(rows)
  const mine = new Set(p.variants.map((v) => v.id))
  const ops = []
  for (const r of list) {
    if (!mine.has(r.id)) return { ok: false, message: 'Variação não encontrada.' }
    const price = r.price.trim() ? parseMoneyToCents(r.price) : null
    if (r.price.trim() && (!price || price <= 0)) return { ok: false, message: 'Confira os preços das variações.' }
    const stock = r.stock.trim() === '' ? null : Number(r.stock)
    if (stock !== null && (!Number.isInteger(stock) || stock < 0)) return { ok: false, message: 'Estoque das variações: use números inteiros.' }
    ops.push(prisma.productVariant.update({ where: { id: r.id }, data: { sku: r.sku || null, priceCents: price, stock: p.source === 'SUPPLIER' ? undefined : stock, active: r.active } }))
  }
  await prisma.$transaction(ops)
  return done('Variações salvas.')
}

// ---------- Mídia ----------

export async function addVideoLinkAction(productId: string, link: string): Promise<ActionResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  const p = await ownedProduct(ctx.store.id, productId)
  if (!p) return { ok: false, message: 'Produto não encontrado.' }
  const v = parseVideoLink(String(link || '').slice(0, 500))
  if (!v) return { ok: false, message: 'Cole um link do YouTube ou do Vimeo.' }
  await prisma.productImage.create({ data: { productId: p.id, kind: 'EMBED', url: v.embedUrl, posterUrl: v.posterUrl, source: 'UPLOAD', position: p.images.length } })
  await prisma.product.update({ where: { id: p.id }, data: { imagesEdited: true } })
  return done('Vídeo adicionado.')
}

export async function updateMediaAction(mediaId: string, patch: { alt?: string; hidden?: boolean }): Promise<ActionResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  const m = await prisma.productImage.findFirst({ where: { id: z.string().max(40).parse(mediaId), product: { storeId: ctx.store.id } } })
  if (!m) return { ok: false, message: 'Mídia não encontrada.' }
  const data: { alt?: string | null; hidden?: boolean } = {}
  if (patch.alt !== undefined) data.alt = z.string().trim().max(200).parse(patch.alt) || null
  if (patch.hidden !== undefined) data.hidden = z.boolean().parse(patch.hidden)
  await prisma.productImage.update({ where: { id: m.id }, data })
  await prisma.product.update({ where: { id: m.productId }, data: { imagesEdited: true } })
  return done(patch.hidden === undefined ? 'Descrição da foto salva.' : patch.hidden ? 'Escondida da loja.' : 'Visível na loja.')
}
