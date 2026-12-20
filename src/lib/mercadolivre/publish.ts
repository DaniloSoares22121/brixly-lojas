// Loja → Mercado Livre (parte da sincronização, roda depois da importação).
//
//  - Publica os produtos que o lojista escolheu (ou todos, com "publicar todos"): categoria sugerida pelo ML, ficha
//    técnica preenchida sozinha onde dá (marca, modelo, sem código de barras, cor, tamanho, SKU) e perguntada ao lojista
//    onde não dá; preço = preço da loja + acréscimo.
//  - Depois de publicado, o que nasceu na loja segue a loja: preço, título, descrição, fotos, opção nova, produto
//    desativado (pausa) ou apagado (encerra). O estoque é da sincronização dos dois lados (sync.ts).
//  - Nunca publica um SKU que já existe em anúncio do ML (seria anúncio repetido).
import { readFile } from 'node:fs/promises'
import sharp from 'sharp'
import { Prisma, type MlConnection, type MlListing, type MlPublish, type PrismaClient } from '@prisma/client'
import { resolveMediaPath } from '../media'
import { htmlToText } from '../richtext'
import { MlError, type MlClient } from './client'
import { unitsOf, type MlItem } from './mapping'
import {
  askableFields, buildAttributes, classicBody, contentHash, cut, familyBody, matchVariations, missingAttrIds, mlPrice, modeHint, pickChart, picturesFor,
  unitAttrs, unitsFor, variationBody, type Answers, type MissingField, type MlCategoryAttr, type PubUnit, type UnitAttrs,
} from './publish-plan'

/** Tenta de novo sozinho um produto com erro depois deste tempo (antes disso, só pelo botão). */
const RETRY_ERROR_MS = 6 * 3600_000
const MAX_PICTURES = 10

export interface PublishTotals { published: number; errors: number; more: boolean }

type Product = Prisma.ProductGetPayload<{ include: { variants: true; images: true; mlListings: true } }>

export const PUBLISHED_GROUP = (productId: string) => `p:${productId}`
const isOurs = (l: { groupKey: string }) => l.groupKey.startsWith('p:')

export class Publisher {
  private attrs = new Map<string, MlCategoryAttr[]>()
  private maxTitle = new Map<string, number>()
  private sellerFamily: boolean | null = null
  /** o produto da vez parou em "falta informação" ou erro */
  private blocked = false

  constructor(
    private prisma: PrismaClient, private api: MlClient, private conn: MlConnection, private storeName: string,
    /** anúncios lidos nesta sincronização */ private items: Map<string, MlItem>, private missing: Set<string>,
    /** SKUs de anúncios do ML que não são da loja */ private mlSkus: Set<string>,
  ) {}

  async run(r: PublishTotals, until: number, progress: (done: number, total: number) => Promise<unknown>) {
    const storeId = this.conn.storeId
    if (this.conn.publishAll) await this.queueAll()
    await this.closeOrphans()
    const pubs = await this.prisma.mlPublish.findMany({
      where: {
        storeId,
        OR: [
          { enabled: true, status: { in: ['QUEUED', 'PUBLISHED'] } },
          { enabled: true, status: 'ERROR', updatedAt: { lt: new Date(Date.now() - RETRY_ERROR_MS) } },
          { enabled: false, status: { not: 'OFF' } },
        ],
      },
      orderBy: [{ status: 'asc' }, { createdAt: 'asc' }],
    })
    let done = 0
    for (const pub of pubs) {
      await progress(done++, pubs.length)
      if (Date.now() > until && pub.status !== 'PUBLISHED') { r.more = true; continue }
      try {
        if (await this.one(pub, until)) r.published++
      } catch (e) {
        r.errors++
        const msg = (e as Error).message.slice(0, 400)
        await this.prisma.mlPublish.update({ where: { id: pub.id }, data: pub.status === 'PUBLISHED' ? { lastError: msg } : { status: 'ERROR', lastError: msg } })
      }
    }
  }

  /** "Publicar todos": todo produto ativo, com foto e preço, que ainda não tem nada no ML. */
  private async queueAll() {
    const products = await this.prisma.product.findMany({
      where: { storeId: this.conn.storeId, active: true, priceCents: { gt: 0 }, mlPublish: null, mlListings: { none: {} }, images: { some: { kind: 'IMAGE', hidden: false } } },
      select: { id: true }, take: 500,
    })
    if (products.length) await this.prisma.mlPublish.createMany({ data: products.map((p) => ({ storeId: this.conn.storeId, productId: p.id })), skipDuplicates: true })
  }

  /** Produto apagado da loja: encerra o anúncio que a loja criou. */
  private async closeOrphans() {
    const orphans = await this.prisma.mlListing.findMany({ where: { storeId: this.conn.storeId, productId: null, groupKey: { startsWith: 'p:' } } })
    for (const id of new Set(orphans.map((l) => l.mlItemId))) {
      try {
        await this.api.updateItem(id, { status: 'closed' })
      } catch (e) {
        if (!(e instanceof MlError && (e.status === 404 || e.status === 400))) continue
      }
      await this.prisma.mlListing.deleteMany({ where: { storeId: this.conn.storeId, mlItemId: id, productId: null } })
    }
  }

  /** true = publicou algo novo agora. */
  private async one(pub: MlPublish, until: number): Promise<boolean> {
    const p = await this.prisma.product.findFirst({
      where: { id: pub.productId, storeId: this.conn.storeId },
      include: { variants: { orderBy: { position: 'asc' } }, images: { where: { kind: 'IMAGE', hidden: false }, orderBy: { position: 'asc' } }, mlListings: true },
    })
    if (!p) return false
    const save = (data: Prisma.MlPublishUpdateInput) => this.prisma.mlPublish.update({ where: { id: pub.id }, data })
    if (p.mlListings.some((l) => !isOurs(l))) {
      await save({ status: 'ERROR', enabled: false, lastError: 'Este produto já está ligado a um anúncio do Mercado Livre.' })
      return false
    }

    // Anúncio encerrado ou apagado lá: solta a ligação.
    let links = p.mlListings
    const gone = links.filter((l) => this.missing.has(l.mlItemId) || this.items.get(l.mlItemId)?.status === 'closed')
    if (gone.length) {
      await this.prisma.mlListing.deleteMany({ where: { id: { in: gone.map((l) => l.id) } } })
      links = links.filter((l) => !gone.includes(l))
      if (!links.length) {
        await save({ status: 'ERROR', enabled: false, lastError: 'O anúncio foi encerrado no Mercado Livre. Clique em Publicar para criar outro.' })
        return false
      }
    }

    if (!pub.enabled) {
      await this.pause(links)
      await save({ status: 'OFF', lastError: null })
      return false
    }
    if (!p.active) {
      await this.pause(links)
      await save(links.length ? { lastError: 'Pausado no Mercado Livre: o produto está desativado na loja.' } : { status: 'QUEUED', lastError: 'Ative o produto na loja para publicar.' })
      return false
    }

    const units = unitsFor(p, this.conn.noStockQty)
    if (!units.length) { await save({ status: 'ERROR', lastError: 'O produto não tem nenhuma opção ativa.' }); return false }
    if (p.variants.length && units.some((u) => !u.color && !u.size)) {
      await save({ status: 'ERROR', lastError: 'Para ir ao Mercado Livre, cada opção precisa de cor ou tamanho preenchido.' })
      return false
    }
    const linkOf = (u: PubUnit) => links.find((l) => l.variantId === u.variantId)
    const toCreate = units.filter((u) => !linkOf(u) && u.qty > 0)
    const dup = toCreate.find((u) => u.sku && this.mlSkus.has(u.sku))
    if (dup) { await save({ status: 'ERROR', lastError: `Já existe um anúncio com o SKU ${dup.sku} no Mercado Livre. Ligue os dois pelo SKU em vez de publicar de novo.` }); return false }

    let created = false
    this.blocked = false
    if (toCreate.length) {
      if (Date.now() > until) return false
      created = await this.create(pub, p, units, toCreate, links)
      if (!created && !links.length) return false
      links = await this.prisma.mlListing.findMany({ where: { productId: p.id, groupKey: PUBLISHED_GROUP(p.id) } })
    }
    await this.reconcile(pub, p, units, links)
    // Parou no meio (falta informação / erro numa opção nova): fica o aviso; senão, está publicado.
    if (!this.blocked) await save({ status: 'PUBLISHED', publishedAt: pub.publishedAt ?? new Date(), missing: Prisma.DbNull, lastError: null })
    return created
  }

  // ---------- Criar ----------

  private async create(pub: MlPublish, p: Product, units: PubUnit[], toCreate: PubUnit[], links: MlListing[]): Promise<boolean> {
    const save = (data: Prisma.MlPublishUpdateInput) => {
      if (data.status === 'ERROR' || data.status === 'NEEDS_INFO') this.blocked = true
      return this.prisma.mlPublish.update({ where: { id: pub.id }, data })
    }
    const needs = (missing: MissingField[]) => save({ status: 'NEEDS_INFO', missing: missing as unknown as Prisma.InputJsonValue, lastError: null })

    // Categoria: a que o lojista escolheu, ou a primeira sugestão do ML para o título.
    let categoryId = pub.categoryId, domainId = pub.domainId
    if (!categoryId) {
      const guess = (await this.api.predictCategories(p.title))[0]
      if (!guess) { await needs([{ id: 'CATEGORY', name: 'Categoria no Mercado Livre', kind: 'category', hint: 'Não achamos a categoria pelo nome do produto. Escolha uma.' }]); return false }
      categoryId = guess.category_id; domainId = guess.domain_id ?? null
      await save({ categoryId, categoryName: guess.category_name ?? null, domainId })
    }
    const attrs = await this.categoryAttrs(categoryId)
    const answers = this.answersFor(pub, categoryId)
    const brand = this.conn.brand?.trim() || this.storeName
    const built = buildAttributes(attrs, { brand, model: p.title, answers, units })
    if (built.missing.length) { await needs(built.missing); return false }

    // Moda: tabela de medidas com linha para cada tamanho.
    let chart: ReturnType<typeof pickChart> = null
    if (built.needsChart && built.usesSize) {
      chart = await this.findChart(domainId, answers, brand, units)
      if (!chart) {
        const sizes = [...new Set(units.map((u) => u.size ?? answers.SIZE?.name).filter(Boolean))].join(', ')
        await needs([{ id: 'SIZE_GRID_ID', name: 'Tabela de medidas', kind: 'chart', hint: `Não achamos no Mercado Livre uma tabela de medidas com os tamanhos ${sizes}. Crie uma no Mercado Livre (Anúncios → Tabelas de medidas) e cole aqui o número dela.` }])
        return false
      }
    }

    const pics = await this.uploadPictures(pub, p)
    if (!pics.size) { await save({ status: 'ERROR', lastError: 'Coloque pelo menos uma foto no produto para publicar.' }); return false }
    const ml = (ids: string[]) => ids.map((id) => pics.get(id)).filter((x): x is string => !!x).slice(0, MAX_PICTURES)
    const unitPics = (u: PubUnit) => { const list = ml(picturesFor(u.color, p.images)); return list.length ? list : ml(p.images.map((i) => i.id)) }
    const title = cut(p.title, await this.titleLimit(categoryId))
    const description = htmlToText(p.description || '').slice(0, 45_000)
    const hash = contentHash(p.title, description, p.images.map((i) => i.id))
    const shared = { categoryId, listingType: this.conn.listingType, common: built.common, pct: this.conn.markupPct, chartId: chart?.chartId }
    const attrsOf = (u: PubUnit): UnitAttrs => unitAttrs(u, { usesColor: built.usesColor, usesSize: built.usesSize, answers, rows: chart?.rows })
    const linkData = (u: PubUnit, item: MlItem, variationId: string): Prisma.MlListingUncheckedCreateInput => ({
      storeId: this.conn.storeId, mlUserId: this.conn.mlUserId, mlItemId: item.id, mlVariationId: variationId, groupKey: PUBLISHED_GROUP(p.id), productId: p.id, variantId: u.variantId,
      origin: 'STORE', permalink: item.permalink ?? null, syncedStock: u.tracked ? u.qty : null, mlUpdatedAt: item.last_updated ?? null, pushedPriceCents: u.priceCents, pushedHash: hash,
    })

    let family = pub.family ?? (await this.isFamilySeller())
    for (let attempt = 0; ; attempt++) {
      try {
        if (family) {
          for (const u of toCreate) {
            const item = await this.api.createItem(familyBody({ ...shared, familyName: title, u, a: attrsOf(u), pictures: unitPics(u) }))
            await this.prisma.mlListing.create({ data: linkData(u, item, '') })
            await this.describe(item.id, description)
          }
        } else if (links.length) {
          // Opção nova num anúncio clássico que já existe: manda as variações de antes (só o id) + as novas.
          const itemId = links[0].mlItemId
          const now = await this.api.item(itemId)
          const fresh = toCreate.map((u) => ({ u, a: attrsOf(u), pictures: unitPics(u) }))
          const known = new Set(now.pictures?.map((x) => x.id))
          const extraPics = [...new Set(fresh.flatMap((x) => x.pictures))].filter((id) => !known.has(id))
          const item = await this.api.updateItem(itemId, {
            ...(extraPics.length ? { pictures: [...(now.pictures || []).map((x) => ({ id: x.id })), ...extraPics.map((id) => ({ id }))].slice(0, 12) } : {}),
            variations: [...(now.variations || []).map((v) => ({ id: v.id })), ...fresh.map((x) => variationBody(x, this.conn.markupPct))],
          })
          const before = new Set((now.variations || []).map((v) => String(v.id)))
          const ids = matchVariations({ variations: (item.variations || []).filter((v) => !before.has(String(v.id))) }, fresh.map((x) => x.a.combos))
          for (const [i, x] of fresh.entries()) if (ids[i]) await this.prisma.mlListing.create({ data: linkData(x.u, item, ids[i]!) })
        } else {
          const list = toCreate.map((u) => ({ u, a: attrsOf(u), pictures: unitPics(u) }))
          const all = [...new Set(list.flatMap((x) => x.pictures))].slice(0, 12)
          const item = await this.api.createItem(classicBody({ ...shared, title, pictures: all, units: list.map((x) => ({ ...x, pictures: x.pictures.filter((id) => all.includes(id)) })) }))
          if (list.length === 1 && !list[0].u.variantId) await this.prisma.mlListing.create({ data: linkData(list[0].u, item, '') })
          else {
            const ids = matchVariations(item, list.map((x) => x.a.combos))
            for (const [i, x] of list.entries()) if (ids[i]) await this.prisma.mlListing.create({ data: linkData(x.u, item, ids[i]!) })
          }
          await this.describe(item.id, description)
        }
        if (pub.family !== family) await save({ family })
        return true
      } catch (e) {
        if (!(e instanceof MlError)) throw e
        const hint = modeHint(e.causes)
        // Já criou alguma opção no jeito atual: não troca de jeito no meio.
        const createdSome = await this.prisma.mlListing.count({ where: { productId: p.id, groupKey: PUBLISHED_GROUP(p.id) } }) > links.length
        if (attempt === 0 && hint && (hint === 'family') !== family && !createdSome) { family = hint === 'family'; continue }
        const ids = missingAttrIds(e.causes)
        if (ids.length) {
          const fields = attrs.filter((a) => ids.includes(a.id)).map((a) => askableFields([{ ...a, tags: { required: true } }], units.map((u) => ({ ...u, color: null, size: null })))[0]).filter(Boolean)
          if (fields.length) { await needs(fields); return createdSome }
        }
        throw e
      }
    }
  }

  private answersFor(pub: MlPublish, categoryId: string): Answers {
    const defaults = ((this.conn.attrDefaults as Record<string, Answers> | null) ?? {})[categoryId] ?? {}
    return { ...defaults, ...((pub.answers as Answers | null) ?? {}) }
  }

  private async categoryAttrs(id: string) {
    if (!this.attrs.has(id)) this.attrs.set(id, await this.api.categoryAttributes(id))
    return this.attrs.get(id)!
  }

  private async titleLimit(id: string) {
    if (!this.maxTitle.has(id)) this.maxTitle.set(id, (await this.api.category(id).catch(() => null))?.settings?.max_title_length || 60)
    return this.maxTitle.get(id)!
  }

  private async isFamilySeller() {
    if (this.sellerFamily == null) this.sellerFamily = !!(await this.api.me().catch(() => null))?.tags?.includes('user_product_seller')
    return this.sellerFamily
  }

  private async findChart(domainId: string | null, answers: Answers, brand: string, units: PubUnit[]) {
    const sizes = units.map((u) => u.size ?? answers.SIZE?.name ?? '').filter(Boolean)
    const typed = answers.SIZE_GRID_ID?.name?.trim()
    if (typed) {
      const c = await this.api.chart(typed).catch(() => null)
      return c ? pickChart([c], sizes) : null
    }
    if (!domainId) return null
    const attributes = [
      ...(answers.GENDER ? [{ id: 'GENDER', values: [answers.GENDER.id ? { id: answers.GENDER.id, name: answers.GENDER.name } : { name: answers.GENDER.name }] }] : []),
      { id: 'BRAND', values: [{ name: answers.BRAND?.name || brand }] },
    ]
    const charts = await this.api.searchCharts({ domain_id: domainId.replace(/^MLB-/, ''), site_id: 'MLB', seller_id: Number(this.conn.mlUserId), attributes }).catch(() => [])
    return pickChart(charts, sizes)
  }

  private async describe(itemId: string, text: string, isNew = true) {
    if (!text) return
    try {
      await this.api.setDescription(itemId, text, isNew)
    } catch (e) {
      console.error(`[mercado livre] descrição ${itemId}:`, (e as Error).message)
    }
  }

  /** Sobe as fotos que ainda não foram (em JPEG, entre 500 e 1920 px). Devolve foto da loja → id no ML. */
  private async uploadPictures(pub: MlPublish, p: Product): Promise<Map<string, string>> {
    const cache = { ...((pub.pictures as Record<string, string> | null) ?? {}) }
    const out = new Map<string, string>()
    let changed = false
    for (const img of p.images.slice(0, 12)) {
      if (!cache[img.id]) {
        try {
          const raw = img.path ? await readFile(resolveMediaPath(img.path) ?? '') : null
          if (!raw) continue
          cache[img.id] = await this.api.uploadPicture(await toJpeg(raw))
          changed = true
        } catch (e) {
          console.error(`[mercado livre] foto ${img.id}:`, (e as Error).message)
          continue
        }
      }
      out.set(img.id, cache[img.id])
    }
    const keep = Object.fromEntries([...out])
    if (changed || Object.keys(cache).length !== out.size) await this.prisma.mlPublish.update({ where: { id: pub.id }, data: { pictures: keep } })
    return out
  }

  // ---------- Manter igual à loja ----------

  private async pause(links: MlListing[]) {
    for (const id of new Set(links.map((l) => l.mlItemId))) {
      if (this.items.get(id)?.status !== 'active') continue
      await this.api.updateItem(id, { status: 'paused' })
      await this.prisma.mlListing.updateMany({ where: { storeId: this.conn.storeId, mlItemId: id }, data: { pausedByStore: true } })
    }
  }

  private async reconcile(pub: MlPublish, p: Product, units: PubUnit[], links: MlListing[]) {
    const unitOf = (l: MlListing) => units.find((u) => u.variantId === l.variantId && (u.variantId != null || !p.variants.length))
    const description = htmlToText(p.description || '').slice(0, 45_000)
    const hash = contentHash(p.title, description, p.images.map((i) => i.id))
    const byItem = new Map<string, MlListing[]>()
    for (const l of links) byItem.set(l.mlItemId, [...(byItem.get(l.mlItemId) || []), l])
    let pics: Map<string, string> | null = null

    for (const [itemId, ls] of byItem) {
      const item = this.items.get(itemId)
      if (!item) continue // criado agora, ou o ML não respondeu sobre ele
      const live = ls.filter((l) => unitOf(l))
      try {
        // Opção apagada da loja.
        const dead = ls.filter((l) => !l.variantId && p.variants.length)
        if (dead.length && item.variations?.length) {
          const rest = item.variations.filter((v) => !dead.some((l) => l.mlVariationId === String(v.id)))
          if (rest.length) {
            await this.api.updateItem(itemId, { variations: rest.map((v) => ({ id: v.id })) })
            item.variations = rest
            await this.prisma.mlListing.deleteMany({ where: { id: { in: dead.map((l) => l.id) } } })
          }
        }

        // Pausa / volta. No modelo User Products cada opção é um anúncio: opção desativada pausa o dela.
        if (!live.length) {
          if (item.status === 'active') await this.pause(ls)
          continue
        }
        if (item.status === 'paused' && ls.some((l) => l.pausedByStore)) {
          await this.api.updateItem(itemId, { status: 'active' })
          item.status = 'active'
          await this.prisma.mlListing.updateMany({ where: { id: { in: ls.map((l) => l.id) } }, data: { pausedByStore: false } })
        }

        // Preço.
        const repriced = live.filter((l) => unitOf(l)!.priceCents !== l.pushedPriceCents)
        if (repriced.length) {
          const price = (l: MlListing) => mlPrice(unitOf(l)!.priceCents, this.conn.markupPct)
          if (item.variations?.length) {
            await this.api.updateItem(itemId, { variations: item.variations.map((v) => { const l = repriced.find((x) => x.mlVariationId === String(v.id)); return l ? { id: v.id, price: price(l) } : { id: v.id } }) })
          } else await this.api.updateItem(itemId, { price: price(repriced[0]) })
          for (const l of repriced) await this.prisma.mlListing.update({ where: { id: l.id }, data: { pushedPriceCents: unitOf(l)!.priceCents, lastError: null } })
        }

        // Título, descrição e fotos.
        if (ls.some((l) => l.pushedHash !== hash)) {
          pics ??= await this.uploadPictures(pub, p)
          const ml = (ids: string[]) => ids.map((id) => pics!.get(id)).filter((x): x is string => !!x)
          if (item.variations?.length) {
            const all = [...new Set(ml(p.images.map((i) => i.id)))].slice(0, 12)
            await this.api.updateItem(itemId, {
              pictures: all.map((id) => ({ id })),
              variations: item.variations.map((v) => { const u = live.find((l) => l.mlVariationId === String(v.id)); const own = u ? ml(picturesFor(unitOf(u)!.color, p.images)).filter((x) => all.includes(x)) : []; return own.length ? { id: v.id, picture_ids: own.slice(0, MAX_PICTURES) } : { id: v.id } }),
            })
          } else {
            const own = ml(picturesFor(unitOf(live[0])!.color, p.images)).slice(0, MAX_PICTURES)
            if (own.length) await this.api.updateItem(itemId, { pictures: own.map((id) => ({ id })) })
          }
          await this.describe(itemId, description, false)
          // O ML não deixa trocar o título de anúncio que já vendeu.
          if (!item.sold_quantity) {
            const title = cut(p.title, await this.titleLimit(item.category_id || pub.categoryId || ''))
            await this.api.updateItem(itemId, item.family_name != null || pub.family ? { family_name: title } : { title }).catch((e) => console.error(`[mercado livre] título ${itemId}:`, (e as Error).message))
          }
          await this.prisma.mlListing.updateMany({ where: { id: { in: ls.map((l) => l.id) } }, data: { pushedHash: hash } })
        }

        // Sob encomenda (sem controle de estoque): mantém a quantidade combinada à venda.
        const remote = new Map(unitsOf(item).map((u) => [u.variationId, u]))
        const topUp = new Map<string, number>()
        for (const l of live) {
          const u = remote.get(l.mlVariationId)
          if (l.syncedStock == null && !unitOf(l)!.tracked && u?.canPush && u.stock < this.conn.noStockQty) topUp.set(l.mlVariationId, this.conn.noStockQty)
        }
        if (topUp.size) await this.api.setStock(item, topUp)
      } catch (e) {
        await this.prisma.mlListing.updateMany({ where: { id: { in: ls.map((l) => l.id) } }, data: { lastError: (e as Error).message.slice(0, 300) } })
        throw e
      }
    }
  }
}

/** JPEG que o ML aceita: fundo branco, lado menor ≥ 500 px, lado maior ≤ 1920 px. */
export async function toJpeg(input: Buffer): Promise<Buffer> {
  const img = sharp(input, { failOn: 'none' }).rotate()
  const { width = 0, height = 0 } = await img.metadata()
  let w = width, h = height
  if (Math.min(w, h) < 500 && w && h) { const k = 500 / Math.min(w, h); w = Math.round(w * k); h = Math.round(h * k) }
  if (Math.max(w, h) > 1920) { const k = 1920 / Math.max(w, h); w = Math.round(w * k); h = Math.round(h * k) }
  return img.resize(w || undefined, h || undefined).flatten({ background: '#ffffff' }).jpeg({ quality: 90, mozjpeg: true }).toBuffer()
}
