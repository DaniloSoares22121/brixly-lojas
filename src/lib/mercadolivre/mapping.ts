// Anúncio do Mercado Livre → produto da loja, e a conta do estoque nos dois lados (funções puras, testadas).

interface MlAttr { id: string; name?: string; value_name?: string | null }
export interface MlVariation { id: number | string; price?: number | null; available_quantity?: number; attribute_combinations?: MlAttr[]; attributes?: MlAttr[]; seller_custom_field?: string | null }
export interface MlItem {
  id: string; title: string; price: number | null; original_price?: number | null; currency_id?: string; available_quantity?: number; status: string; sub_status?: string[]
  seller_id?: number | string; permalink?: string; category_id?: string; last_updated?: string; sold_quantity?: number
  pictures?: { id: string; secure_url?: string; url?: string }[]; attributes?: MlAttr[]; variations?: MlVariation[]; seller_custom_field?: string | null
  /** modelo User Products: cada cor/tamanho é um anúncio, unidos pela família */
  family_id?: number | string | null; family_name?: string | null; user_product_id?: string | null
  shipping?: { logistic_type?: string | null }
  /** anúncio de catálogo ligado a um anúncio comum: mesmo produto e mesmo estoque */
  catalog_listing?: boolean; item_relations?: { id: string }[]
}

/** Uma coisa vendável: o anúncio sem variação, ou cada variação dele. */
export interface MlUnit {
  itemId: string; variationId: string; sku: string | null; color: string | null; size: string | null; name: string | null
  priceCents: number; stock: number
  /** no ar no ML (ou só sem estoque) */
  live: boolean
  /** dá para mandar estoque (no Full quem controla é o ML) */
  canPush: boolean
  /** dois anúncios do mesmo produto do ML (ex.: Clássico e Premium) têm o mesmo valor */
  sameAs: string | null
}

export const unitKey = (u: { itemId: string; variationId: string }) => `${u.itemId}:${u.variationId}`
export const groupKeyOf = (i: MlItem) => (i.family_id ? `f:${i.family_id}` : i.id)
export const cents = (v: number | null | undefined) => Math.round(Number(v || 0) * 100)

const attr = (list: MlAttr[] | undefined, id: string) => list?.find((a) => a.id === id)?.value_name?.trim() || null

export function isLive(i: MlItem) {
  return i.status === 'active' || (i.status === 'paused' && !!i.sub_status?.includes('out_of_stock'))
}

export function unitsOf(i: MlItem): MlUnit[] {
  const base = { itemId: i.id, live: isLive(i), canPush: isLive(i) && i.shipping?.logistic_type !== 'fulfillment' }
  if (i.variations?.length) {
    return i.variations.map((v) => {
      const combos = v.attribute_combinations || []
      const names = combos.map((c) => c.value_name?.trim()).filter((x): x is string => !!x)
      return {
        ...base, variationId: String(v.id), sku: attr(v.attributes, 'SELLER_SKU') || v.seller_custom_field?.trim() || null,
        color: attr(combos, 'COLOR'), size: attr(combos, 'SIZE'), name: names.join(' / ') || null,
        priceCents: cents(v.price ?? i.price), stock: Math.max(0, v.available_quantity ?? 0), sameAs: null,
      }
    })
  }
  const color = attr(i.attributes, 'COLOR'), size = attr(i.attributes, 'SIZE')
  return [{
    ...base, variationId: '', sku: attr(i.attributes, 'SELLER_SKU') || i.seller_custom_field?.trim() || null, color, size,
    name: [color, size].filter(Boolean).join(' / ') || null, priceCents: cents(i.price), stock: Math.max(0, i.available_quantity ?? 0), sameAs: i.user_product_id || null,
  }]
}

/** Tira o anúncio de catálogo quando o anúncio comum dele também está na lista (seria produto e estoque em dobro). */
export function withoutCatalogTwins(items: MlItem[]): MlItem[] {
  const ids = new Set(items.filter((i) => !i.catalog_listing).map((i) => i.id))
  return items.filter((i) => !(i.catalog_listing && i.item_relations?.some((x) => ids.has(x.id))))
}

/** Agrupa os anúncios que são o mesmo produto (família). */
export function groupItems(items: MlItem[]): Map<string, MlItem[]> {
  const out = new Map<string, MlItem[]>()
  for (const i of items) out.set(groupKeyOf(i), [...(out.get(groupKeyOf(i)) || []), i])
  return out
}

/** Nome que ainda não existe no produto ("Azul / M", "Azul / M (2)"…). */
export function uniqueName(name: string | null, taken: Set<string>): string {
  const base = (name || 'Opção').slice(0, 110)
  let n = base
  for (let k = 2; taken.has(n); k++) n = `${base} (${k})`
  taken.add(n)
  return n
}

/** Preço do produto = o menor; a variação só guarda preço próprio se for diferente. */
export function priceOf(units: { priceCents: number }[]) {
  const ok = units.map((u) => u.priceCents).filter((x) => x > 0)
  return ok.length ? Math.min(...ok) : 0
}

/**
 * Estoque com mudanças dos dois lados. base = último valor igual nos dois. O que mudou no ML (venda lá, reposição) é
 * somado ao da loja; o que sobrar de diferença foi mudança da loja (venda aqui, edição) e vai para o ML.
 * Ex.: base 10, vendeu 2 no ML (8) e 1 na loja (9) → 7 nos dois.
 */
export function planStock(s: { base: number; local: number; remote: number; pushing: number | null }) {
  const base = s.pushing != null && s.remote === s.pushing ? s.pushing : s.base
  const local = Math.max(0, s.local + (s.remote - base))
  return { local, base: s.remote, push: local === s.remote ? null : local }
}
