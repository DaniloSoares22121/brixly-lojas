// Conversão Drop System → modelo da loja (pura, testável).
import type { DropCategory, DropProduct } from './client'

const DEPARTMENTS: Record<string, string> = {
  vestuario: 'Vestuário',
  calcados: 'Calçados',
  acessorios: 'Acessórios',
  esportes: 'Esportes',
  bolsas: 'Bolsas',
  infantil: 'Infantil',
  casa: 'Casa',
  beleza: 'Beleza',
}

export function slugify(s: string) {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
}

const titleCase = (s: string) => s.replace(/[_-]+/g, ' ').replace(/\b\p{L}/gu, (c) => c.toUpperCase())

export function departmentName(dep: string) {
  const k = slugify(dep).replace(/-/g, '')
  return DEPARTMENTS[k] || titleCase(dep.trim())
}

/** Texto limpo: tira HTML e "**" de markdown, mantém quebras de linha. */
export function cleanText(s: string | null | undefined) {
  return String(s || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\*\*/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/**
 * Custo do revendedor em centavos = `price` do Drop System. A margem da plataforma JÁ está dentro dele: no pedido real
 * DS-002560 (03/12/2026) o item veio com sale_value 15,50 = supplier_cost 14,00 + platform_margin 1,50. Somar a margem
 * de novo inflava o custo em R$ 1,50 por peça.
 */
export function costCentsOf(p: DropProduct): number | null {
  const price = Number(p.price ?? NaN)
  if (!Number.isFinite(price) || price <= 0) return null
  return Math.round(price * 100)
}

export type ImageSourceRef = { key: string; kind: 'public'; url: string } | { key: string; kind: 'private'; path: string }

/** Fotos na ordem do fornecedor: capa, galeria privada (pm:), galeria pública. Máx. 10. */
export function imageSources(p: DropProduct): ImageSourceRef[] {
  const out: ImageSourceRef[] = []
  const seen = new Set<string>()
  const add = (r: ImageSourceRef) => {
    if (seen.has(r.key)) return
    seen.add(r.key)
    out.push(r)
  }
  if (p.cover_image_url && /^https?:\/\//.test(p.cover_image_url)) add({ key: `url:${p.cover_image_url}`, kind: 'public', url: p.cover_image_url })
  for (const m of p.media_gallery || []) {
    if (m?.type && m.type !== 'image') continue
    const u = String(m?.url || '')
    if (u.startsWith('pm:')) add({ key: `pm:${u.slice(3)}`, kind: 'private', path: u.slice(3) })
  }
  for (const m of p.media_gallery || []) {
    if (m?.type && m.type !== 'image') continue
    const u = String(m?.url || '')
    if (/^https?:\/\//.test(u)) add({ key: `url:${u}`, kind: 'public', url: u })
  }
  return out.slice(0, 10)
}

/** Vídeos da galeria do fornecedor (privados "pm:" ou públicos). Máx. 3. */
export function videoSources(p: DropProduct): ImageSourceRef[] {
  const out: ImageSourceRef[] = []
  for (const m of p.media_gallery || []) {
    if (m?.type !== 'video') continue
    const u = String(m.url || '')
    if (u.startsWith('pm:')) out.push({ key: `vid:pm:${u.slice(3)}`, kind: 'private', path: u.slice(3) })
    else if (/^https?:\/\//.test(u)) out.push({ key: `vid:url:${u}`, kind: 'public', url: u })
  }
  return out.slice(0, 3)
}

export interface MappedVariant { name: string; color: string | null; size: string | null; sku: string | null; position: number }

/** Variações = cores × tamanhos do fornecedor ("Preto / M"). Sem cor nem tamanho = nenhuma. */
export function variantsOf(p: DropProduct): MappedVariant[] {
  const colors = (p.colors || []).map((c) => String(c).trim()).filter(Boolean)
  const sizes = (p.sizes || []).map((s) => String(s).trim()).filter(Boolean)
  const out: MappedVariant[] = []
  const cs = colors.length ? colors : [null]
  const ss = sizes.length ? sizes : [null]
  if (!colors.length && !sizes.length) return out
  let i = 0
  for (const c of cs) {
    for (const s of ss) {
      const name = [c, s].filter(Boolean).join(' / ')
      const code = [c ? slugify(c).replace(/-/g, '').slice(0, 6).toUpperCase() : null, s ? s.toUpperCase().replace(/\s+/g, '') : null].filter(Boolean).join('-')
      out.push({ name, color: c, size: s, sku: p.sku ? `${p.sku}-${code}` : null, position: i++ })
    }
  }
  return out
}

export interface MappedProduct {
  supplierRef: string
  sku: string | null
  title: string
  description: string
  costCents: number | null
  weightGrams: number | null
  stock: number | null
  categoryRef: string | null
  categoryName: string | null
  variants: MappedVariant[]
  images: ImageSourceRef[]
  videos: ImageSourceRef[]
  supplierData: Record<string, unknown>
}

/** Produto do Drop System → produto da loja. categories = categorias (level 1) para achar o nome do pai. */
export function mapProduct(p: DropProduct, categories: Map<string, DropCategory> = new Map()): MappedProduct {
  const parent = p.parent_id ? categories.get(p.parent_id) : undefined
  let categoryRef: string | null = null
  let categoryName: string | null = null
  if (parent?.name) {
    categoryRef = `cat:${parent.id}`
    categoryName = cleanText(parent.name)
  } else if (p.department) {
    categoryRef = `dep:${slugify(p.department)}`
    categoryName = departmentName(p.department)
  }
  const description = cleanText(p.description || p.detail_content || p.descricao || '') || cleanText(p.material)
  return {
    supplierRef: String(p.id),
    sku: p.sku ? String(p.sku).trim() : null,
    title: cleanText(p.name) || 'Produto sem nome',
    description,
    costCents: costCentsOf(p),
    weightGrams: Number(p.weight_grams) > 0 ? Math.round(Number(p.weight_grams)) : null,
    stock: typeof p.stock === 'number' && Number.isFinite(p.stock) ? Math.max(0, Math.floor(p.stock)) : null,
    categoryRef,
    categoryName,
    variants: variantsOf(p),
    images: imageSources(p),
    videos: videoSources(p),
    supplierData: {
      colors: p.colors || [],
      sizes: p.sizes || [],
      kind: p.product_kind || null,
      department: p.department || null,
      material: p.material || null,
      package: { width: p.package_width ?? null, depth: p.package_depth ?? null, height: p.package_height ?? null },
    },
  }
}

// ---------- Pedido para o fornecedor ----------

/**
 * Id do produto NO Drop System para um produto da loja (o que decide se o item é do fornecedor e o que vai no pedido).
 * O original tem supplierRef; o CLONE (botão "Clonar") não pode repetir o supplierRef (único por loja) e fica ligado
 * pelo catalogProductId → usa o externalId do catálogo compartilhado.
 */
export function supplierRefOf(p: { supplierRef: string | null; catalogProduct?: { externalId: string } | null } | null | undefined): string | null {
  if (!p) return null
  return p.supplierRef ?? p.catalogProduct?.externalId ?? null
}

export interface OrderForSupplier {
  totalCents: number
  customerName: string | null
  customerPhone: string | null
  shipZipcode: string | null
  shipStreet: string | null
  shipNumber: string | null
  shipComplement: string | null
  shipDistrict: string | null
  shipCity: string | null
  shipState: string | null
  items: OrderItemForSupplier[]
}

/** Estampa de um item (personalizado). remotePath = caminho no armazenamento do Drop System, depois do upload. */
export interface ItemArtwork { placementId: string; name: string; priceCents: number; path: string; notes: string | null; remotePath?: string | null }

export interface OrderItemForSupplier {
  supplierRef: string | null; sku: string | null; title: string; color: string | null; size: string | null; quantity: number; unitPriceCents: number; unitCostCents: number | null
  artworks?: ItemArtwork[] | null
}

/** Preço ATUAL de cada local de impressão no Drop System (centavos), lido na hora. */
export type PlacementPrices = Map<string, { name: string; priceCents: number }>

/** Lê a foto das estampas guardada no item do pedido (JSON). */
export function itemArtworksOf(v: unknown): ItemArtwork[] {
  if (!Array.isArray(v)) return []
  return v.filter((a) => a && typeof a === 'object' && typeof a.placementId === 'string' && typeof a.path === 'string').map((a) => ({
    placementId: a.placementId, name: String(a.name || 'Local'), priceCents: Number(a.priceCents) || 0, path: a.path, notes: a.notes ? String(a.notes) : null,
  }))
}

export class OrderNotReady extends Error {}

/** Preço atual de cada produto NO Drop System (centavos), lido na hora do envio. */
export type SupplierPrices = Map<string, { priceCents: number; name: string | null }>

/**
 * Itens do pedido conferidos contra o preço atual do Drop System (lança OrderNotReady se algum saiu do catálogo).
 * Personalizado: cada estampa precisa de um local ATIVO lá; o preço do local é o de agora e entra no valor do item
 * (sale_value = peça + soma dos locais), como o site deles calcula.
 */
export function supplierItemsOf(o: Pick<OrderForSupplier, 'items'>, prices: SupplierPrices, placements: PlacementPrices = new Map()) {
  const supplierItems = o.items.filter((i) => i.supplierRef)
  if (!supplierItems.length) throw new OrderNotReady('Nenhum item deste pedido é do fornecedor.')
  if (supplierItems.length !== o.items.length) throw new OrderNotReady('O pedido tem itens que não são do fornecedor: envie esses à parte.')
  const gone = supplierItems.filter((i) => !prices.has(i.supplierRef!))
  if (gone.length) throw new OrderNotReady(`Não está mais à venda no Drop System: ${gone.map((i) => i.title).join(', ')}.`)
  const items = supplierItems.map((i) => {
    const arts = (i.artworks || []).map((a) => {
      const live = placements.get(a.placementId)
      if (!live) throw new OrderNotReady(`O local de impressão “${a.name}” (${i.title}) não está mais disponível no Drop System.`)
      return { ...a, name: live.name, priceCents: live.priceCents }
    })
    const artworkFeeCents = arts.reduce((x, a) => x + a.priceCents, 0)
    const piece = prices.get(i.supplierRef!)!.priceCents
    return { ...i, artworks: arts, artworkFeeCents, pieceCents: piece, supplierUnitCents: piece + artworkFeeCents, supplierName: prices.get(i.supplierRef!)!.name }
  })
  return { items, itemsCents: items.reduce((a, i) => a + i.supplierUnitCents * i.quantity, 0), artworkCents: items.reduce((a, i) => a + i.artworkFeeCents * i.quantity, 0) }
}

/**
 * Monta o rascunho do pedido do jeito que o site do Drop System monta (frete deles até o cliente final).
 * O servidor deles confere os valores e recusa com HTTP 409 "Os preços mudaram" se não baterem:
 *   sale_value de cada item = preço ATUAL do produto lá (`price`, sem a platform_margin; sem arte = sem taxa)
 *   total_value = amount = soma dos itens + frete cotado; address = "rua, número".
 */
export function buildOrderDraft(o: OrderForSupplier, shippingCostCents: number, prices: SupplierPrices, placements: PlacementPrices = new Map()) {
  const missing: string[] = []
  if (!o.customerName) missing.push('nome do cliente')
  if (!o.shipZipcode || o.shipZipcode.replace(/\D/g, '').length !== 8) missing.push('CEP')
  if (!o.shipStreet) missing.push('rua')
  if (!o.shipNumber) missing.push('número')
  if (!o.shipCity) missing.push('cidade')
  if (!o.shipState) missing.push('UF')
  if (missing.length) throw new OrderNotReady(`Endereço incompleto: falta ${missing.join(', ')}.`)
  const { items: supplierItems, itemsCents } = supplierItemsOf(o, prices, placements)
  for (const i of supplierItems) for (const a of i.artworks) if (!a.remotePath) throw new OrderNotReady(`A estampa “${a.name}” de ${i.title} ainda não foi enviada ao Drop System.`)
  const amountCents = itemsCents + shippingCostCents
  return {
    amountCents,
    draft: {
      marketplace: 'outro',
      shipping_mode: 'freight',
      shipping_label_url: null,
      shipping: {
        name: o.customerName,
        phone: (o.customerPhone || '').replace(/\D/g, ''),
        zipcode: o.shipZipcode!.replace(/\D/g, ''),
        address: `${o.shipStreet}, ${o.shipNumber}`,
        number: o.shipNumber,
        district: o.shipDistrict || '',
        city: o.shipCity,
        state: (o.shipState || '').toUpperCase(),
        complement: o.shipComplement || '',
        expected_cost: shippingCostCents / 100,
      },
      total_value: amountCents / 100,
      items: draftItems(supplierItems),
    },
  }
}

/**
 * Rascunho de pedido de MARKETPLACE (venda do Mercado Livre): sem frete do Drop System, quem leva é a etiqueta do ML.
 * Etiqueta ainda não liberada (anúncio com prazo de produção) → "label_pending": eles produzem e despacham quando a
 * etiqueta for anexada. Igual ao que o Financio manda (pedidos_drop.mjs), para os dois sistemas gerarem o mesmo pedido.
 */
export function buildMarketplaceDraft(o: Pick<OrderForSupplier, 'items'>, prices: SupplierPrices, placements: PlacementPrices, labelPath: string | null, marketplace = 'mercado_livre') {
  const { items: supplierItems, itemsCents } = supplierItemsOf(o, prices, placements)
  for (const i of supplierItems) for (const a of i.artworks) if (!a.remotePath) throw new OrderNotReady(`A estampa “${a.name}” de ${i.title} ainda não foi enviada ao Drop System.`)
  return {
    amountCents: itemsCents,
    items: supplierItems,
    draft: {
      marketplace, shipping_label_url: labelPath, shipping_mode: labelPath ? 'label' : 'label_pending', shipping: null,
      total_value: itemsCents / 100, items: draftItems(supplierItems),
    },
  }
}

function draftItems(supplierItems: ReturnType<typeof supplierItemsOf>['items']) {
  return supplierItems.map((i) => ({
        category_id: i.supplierRef,
        category_name: i.supplierName || i.title,
        sku: i.sku,
        product_name: i.sku || i.supplierName || i.title,
        product_color: i.color,
        product_size: i.size,
        quantity: i.quantity,
        sale_value: i.supplierUnitCents / 100,
        artwork_url: i.artworks[0]?.remotePath ?? null,
        artwork_fee: i.artworkFeeCents / 100,
        artwork_notes: i.artworks.filter((a) => a.notes).map((a) => `${a.name}: ${a.notes}`).join(' | ') || null,
        artwork_placements: i.artworks.length ? i.artworks.map((a) => ({ id: a.placementId, name: a.name, price: a.priceCents / 100, url: a.remotePath, notes: a.notes || '' })) : null,
      }))
}

/** Status do pedido no Drop System → andamento no painel. */
export function mapSupplierStatus(row: { status?: string | null; payment_status?: string | null; tracking_code?: string | null }): {
  fulfillment: 'SENT_TO_SUPPLIER' | 'SHIPPED' | 'DELIVERED' | null
  label: string
} {
  const s = String(row.status || '').toLowerCase()
  if (['delivered', 'entregue', 'completed', 'concluido'].includes(s)) return { fulfillment: 'DELIVERED', label: 'Entregue' }
  if (row.tracking_code || ['shipped', 'sent', 'enviado', 'posted', 'in_transit'].includes(s)) return { fulfillment: 'SHIPPED', label: 'Enviado' }
  if (['canceled', 'cancelled', 'refunded', 'rejected'].includes(s)) return { fulfillment: null, label: s === 'refunded' ? 'Estornado no fornecedor' : 'Cancelado no fornecedor' }
  const pay = String(row.payment_status || '').toLowerCase()
  if (pay === 'pending' || s === 'pending') return { fulfillment: 'SENT_TO_SUPPLIER', label: 'Aguardando pagamento do Pix ao fornecedor' }
  if (s === 'processing' || pay === 'paid' || s === 'paid') return { fulfillment: 'SENT_TO_SUPPLIER', label: 'Em separação no fornecedor' }
  return { fulfillment: 'SENT_TO_SUPPLIER', label: s || 'Recebido pelo fornecedor' }
}
