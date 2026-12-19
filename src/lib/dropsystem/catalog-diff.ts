// Regras puras do catálogo compartilhado: o que mudou no fornecedor e o que isso muda em cada loja (testável).
import { createHash } from 'node:crypto'
import { effectivePrice, type PricingRule } from '../pricing'
import type { MappedProduct } from './mapping'

const h = (v: unknown) => createHash('sha1').update(JSON.stringify(v)).digest('hex')

/** Disponível = está no catálogo e não está com estoque zerado (quando o fornecedor informa estoque). */
export const isAvailable = (m: Pick<MappedProduct, 'stock'>) => m.stock == null || m.stock > 0

export function contentHashOf(m: MappedProduct) {
  return h([m.sku, m.title, m.description, m.costCents, m.stock, m.weightGrams, m.categoryRef, m.categoryName, m.variants.map((v) => v.name), m.supplierData])
}
export const imagesKeyOf = (m: MappedProduct) => h([...m.images.map((i) => i.key), ...(m.videos || []).map((v) => v.key)])

export interface CatalogRow { externalId: string; contentHash: string; imagesKey: string; removedAt: Date | null; costCents: number | null; stock: number | null; title: string; available: boolean }

export interface CatalogDiff {
  created: MappedProduct[]
  /** mudou conteúdo e/ou fotos; fields = o que mudou (para o registro) */
  updated: { m: MappedProduct; fields: string[]; imagesChanged: boolean }[]
  restored: MappedProduct[]
  removed: CatalogRow[]
  unchanged: number
}

/** Compara o catálogo salvo com o que veio do site. Lista vazia do site NÃO remove nada (proteção contra falha). */
export function diffCatalog(existing: CatalogRow[], incoming: MappedProduct[]): CatalogDiff {
  const byId = new Map(existing.map((e) => [e.externalId, e]))
  const seen = new Set<string>()
  const out: CatalogDiff = { created: [], updated: [], restored: [], removed: [], unchanged: 0 }
  for (const m of incoming) {
    seen.add(m.supplierRef)
    const e = byId.get(m.supplierRef)
    if (!e) { out.created.push(m); continue }
    const contentChanged = e.contentHash !== contentHashOf(m)
    const imagesChanged = e.imagesKey !== imagesKeyOf(m)
    if (e.removedAt) { out.restored.push(m); continue }
    if (!contentChanged && !imagesChanged) { out.unchanged++; continue }
    const fields: string[] = []
    if (e.costCents !== m.costCents) fields.push('custo')
    if (e.stock !== m.stock) fields.push('estoque')
    if (e.available !== isAvailable(m)) fields.push('disponibilidade')
    if (e.title !== m.title) fields.push('título')
    if (imagesChanged) fields.push('fotos')
    if (contentChanged && fields.filter((f) => f !== 'fotos').length === 0) fields.push('detalhes')
    out.updated.push({ m, fields, imagesChanged })
  }
  if (incoming.length > 0) for (const e of existing) if (!e.removedAt && !seen.has(e.externalId)) out.removed.push(e)
  return out
}

export interface StoreProductState {
  manualPriceCents: number | null
  priceCents: number
  accountCostCents: number | null
  titleEdited: boolean
  descriptionEdited: boolean
  active: boolean
}
export interface CatalogItemState { title: string; description: string | null; costCents: number | null; stock: number | null; available: boolean; removed: boolean; weightGrams: number | null }

/**
 * O que muda num produto da loja quando o item do catálogo muda. Estoque, custo e disponibilidade seguem sempre o
 * fornecedor; preço só se o lojista não fixou à mão; título/descrição só se ele não editou. Item que sumiu ou zerou o
 * estoque sai do ar (active=false); quando volta, NÃO é reativado sozinho (o lojista decide).
 */
export function storeProductPatch(p: StoreProductState, c: CatalogItemState, rule: PricingRule) {
  const cost = p.accountCostCents ?? c.costCents
  const patch: Record<string, unknown> = {
    costCents: cost,
    stock: c.stock,
    weightGrams: c.weightGrams,
    priceCents: effectivePrice({ costCents: cost, manualPriceCents: p.manualPriceCents, priceCents: p.priceCents }, rule),
    supplierRemovedAt: c.removed || !c.available ? new Date() : null,
  }
  if (!p.titleEdited) patch.title = c.title
  if (!p.descriptionEdited) patch.description = c.description
  if ((c.removed || !c.available) && p.active) patch.active = false
  return patch
}
