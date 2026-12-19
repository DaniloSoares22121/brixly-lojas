// Checkout da vitrine: preço do carrinho, frete e criação do pedido. Sem dependências do Next (testável com um prisma
// e um fetch falsos). Regras de ouro:
//  - O navegador só diz QUAIS itens e QUANTOS. Preço, título, custo e frete vêm sempre do banco/fornecedor.
//  - Toda consulta é filtrada pela loja (storeId): produto de outra loja simplesmente "não existe".
//  - Frete dos itens do fornecedor = o que o Drop System cota (repasse integral). Em 03/12/2026 um pedido saiu no
//    prejuízo porque o cliente pagou R$ 12,90 de frete e o Drop System cobrou R$ 36,73 até Manaus.
//  - Antes de criar o pedido, o custo no fornecedor (peças a preço de agora + frete) não pode passar do total.
import { randomBytes } from 'node:crypto'
import type { PrismaClient, Prisma } from '@prisma/client'
import { decrypt } from '../crypto'
import { DropSystemClient, DropSystemError, type FetchLike } from '../dropsystem/client'
import { shippingRefusal } from '../dropsystem/orders'
import { supplierRefOf } from '../dropsystem/mapping'
import { formatCents } from '../format'
import type { CartLine } from './cart'

export type CheckoutErrorCode = 'INVALID' | 'EMPTY' | 'CART_CHANGED' | 'SHIPPING' | 'PRICE_CHANGED' | 'TOTAL_CHANGED' | 'SUPPLIER'

export class CheckoutError extends Error {
  constructor(message: string, public code: CheckoutErrorCode = 'INVALID') {
    super(message)
    this.name = 'CheckoutError'
  }
}

export interface PricedItem {
  productId: string
  variantId: string | null
  title: string
  variantName: string | null
  color: string | null
  size: string | null
  sku: string | null
  quantity: number
  unitPriceCents: number
  totalCents: number
  /** Custo (fica só no servidor; nunca vai para o navegador). */
  unitCostCents: number | null
  supplierRef: string | null
  fromSupplier: boolean
  /** Estampas do personalizado (só servidor): local, preço do local e o PNG no disco. */
  artworks: { placementId: string; name: string; priceCents: number; path: string; notes: string | null }[]
  image: string | null
  /** Estoque que limita a quantidade (null = sob encomenda). */
  stock: number | null
}

export interface PricedCart { items: PricedItem[]; subtotalCents: number; problems: string[] }

/** Lê do banco os itens do carrinho DESTA loja e calcula o subtotal. Itens inválidos saem, com o motivo em `problems`. */
export async function priceCart(prisma: PrismaClient, storeId: string, lines: CartLine[]): Promise<PricedCart> {
  const ids = [...new Set(lines.map((l) => l.productId))]
  if (!ids.length) return { items: [], subtotalCents: 0, problems: [] }
  const products = await prisma.product.findMany({
    where: { storeId, id: { in: ids }, active: true, supplierRemovedAt: null },
    select: {
      id: true, title: true, source: true, supplierRef: true, catalogProduct: { select: { externalId: true } }, sku: true, priceCents: true, costCents: true, stock: true,
      variants: { where: { active: true }, orderBy: { position: 'asc' }, select: { id: true, name: true, color: true, size: true, sku: true, priceCents: true, costCents: true, stock: true } },
      images: { where: { hidden: false, kind: 'IMAGE' }, orderBy: { position: 'asc' }, take: 1, select: { url: true } },
      artworks: { orderBy: { position: 'asc' }, select: { placementId: true, placementName: true, placementPriceCents: true, path: true, notes: true } },
    },
  })
  const byId = new Map(products.map((p) => [p.id, p]))
  const items: PricedItem[] = []
  const problems: string[] = []
  for (const l of lines) {
    const p = byId.get(l.productId)
    if (!p) {
      problems.push('Um produto do carrinho não está mais à venda e foi retirado.')
      continue
    }
    const v = l.variantId ? p.variants.find((x) => x.id === l.variantId) : null
    if (p.variants.length && !v) {
      problems.push(`Escolha de novo a cor/tamanho de “${p.title}” (a opção escolhida não está mais disponível).`)
      continue
    }
    if (!p.variants.length && l.variantId) {
      problems.push(`A opção escolhida de “${p.title}” não está mais disponível.`)
      continue
    }
    const stock = v ? v.stock : p.stock
    if (stock === 0) {
      problems.push(`“${p.title}${v ? ` (${v.name})` : ''}” esgotou.`)
      continue
    }
    let quantity = l.quantity
    if (stock != null && quantity > stock) {
      quantity = stock
      problems.push(`Só temos ${stock} de “${p.title}${v ? ` (${v.name})` : ''}”: a quantidade foi ajustada.`)
    }
    const unit = v?.priceCents ?? p.priceCents
    if (!Number.isInteger(unit) || unit <= 0) {
      problems.push(`“${p.title}” está sem preço e foi retirado.`)
      continue
    }
    // clone de produto do fornecedor: entregue pelo Drop System com o id do original (supplierRefOf)
    const ref = p.source === 'SUPPLIER' ? supplierRefOf(p) : null
    const fromSupplier = !!ref
    items.push({
      productId: p.id, variantId: v?.id ?? null, title: p.title, variantName: v?.name ?? null, color: v?.color ?? null, size: v?.size ?? null,
      sku: v?.sku ?? p.sku ?? null, quantity, unitPriceCents: unit, totalCents: unit * quantity, unitCostCents: v?.costCents ?? p.costCents ?? null,
      supplierRef: ref, fromSupplier,
      artworks: fromSupplier ? (p.artworks || []).map((a) => ({ placementId: a.placementId, name: a.placementName, priceCents: a.placementPriceCents, path: a.path, notes: a.notes })) : [], image: p.images[0]?.url ?? null, stock,
    })
  }
  return { items, subtotalCents: items.reduce((a, i) => a + i.totalCents, 0), problems }
}

// ---------- Fornecedor ----------

/** Login no Drop System reaproveitado por alguns minutos (cada cotação não precisa logar de novo). */
const clients = new Map<string, { key: string; client: DropSystemClient; until: number }>()

export function supplierClientFor(conn: { storeId: string; email: string; passwordEnc: string }, fetch?: FetchLike): DropSystemClient {
  if (fetch) return new DropSystemClient({ email: conn.email, password: decrypt(conn.passwordEnc), fetch, timeoutMs: 20_000 })
  const key = `${conn.email}|${conn.passwordEnc}`
  const hit = clients.get(conn.storeId)
  if (hit && hit.key === key && hit.until > Date.now()) return hit.client
  const client = new DropSystemClient({ email: conn.email, password: decrypt(conn.passwordEnc), timeoutMs: 20_000 })
  clients.set(conn.storeId, { key, client, until: Date.now() + 30 * 60_000 })
  return client
}

export interface ShippingQuote {
  /** Frete do Drop System até o cliente (repasse integral). */
  supplierCents: number
  /** Frete fixo da loja para os produtos próprios. */
  manualCents: number
  totalCents: number
  service: string | null
  etaDays: number | null
}

export interface CheckoutQuote extends PricedCart {
  shipping: ShippingQuote
  totalCents: number
  /** Quanto o Drop System vai cobrar (peças a preço de agora + frete). Só servidor. */
  supplierCostCents: number
}

/**
 * Carrinho + frete para o CEP. Lança CheckoutError com mensagem pronta para o comprador quando: carrinho vazio, CEP
 * recusado, produto saiu do fornecedor, ou o custo no fornecedor passou do total (produto encareceu).
 */
export async function quoteCheckout(
  prisma: PrismaClient, store: { id: string; manualShippingCents: number }, lines: CartLine[], zipcode: string, opts: { fetch?: FetchLike } = {},
): Promise<CheckoutQuote> {
  const cart = await priceCart(prisma, store.id, lines)
  if (!cart.items.length) throw new CheckoutError(cart.problems[0] || 'Seu carrinho está vazio.', 'EMPTY')
  const cep = zipcode.replace(/\D/g, '')
  if (cep.length !== 8) throw new CheckoutError('Informe um CEP válido (8 números).', 'SHIPPING')

  const supplierItems = cart.items.filter((i) => i.fromSupplier)
  const hasManual = cart.items.some((i) => !i.fromSupplier)
  let supplierCents = 0
  let supplierItemsCents = 0
  let service: string | null = null
  let etaDays: number | null = null

  if (supplierItems.length) {
    const conn = await prisma.supplierConnection.findUnique({ where: { storeId: store.id }, select: { storeId: true, email: true, passwordEnc: true } })
    if (!conn) throw new CheckoutError('Não foi possível calcular o frete agora. Fale com a loja pelo WhatsApp.', 'SUPPLIER')
    const client = supplierClientFor(conn, opts.fetch)
    try {
      const prices = await client.currentPrices(supplierItems.map((i) => i.supplierRef!))
      const gone = supplierItems.filter((i) => !prices.has(i.supplierRef!))
      if (gone.length) throw new CheckoutError(`Acabou no estoque do fornecedor: ${gone.map((i) => `“${i.title}”`).join(', ')}. Retire do carrinho para continuar.`, 'CART_CHANGED')
      // Personalizado: locais de impressão a preço de agora (local desativado lá = não dá para vender).
      const placements = supplierItems.some((i) => i.artworks.length) ? new Map((await client.artworkPlacements()).map((x) => [x.id, x])) : new Map()
      for (const i of supplierItems) {
        const off = i.artworks.find((a) => !placements.has(a.placementId))
        if (off) throw new CheckoutError(`“${i.title}” não está disponível agora. Retire do carrinho para continuar.`, 'CART_CHANGED')
        for (const a of i.artworks) a.priceCents = placements.get(a.placementId)!.priceCents
        i.unitCostCents = prices.get(i.supplierRef!)!.priceCents + i.artworks.reduce((x, a) => x + a.priceCents, 0)
        supplierItemsCents += i.unitCostCents * i.quantity
      }
      // Mesmo pedido que vai ao Drop System depois: um item por linha, valor declarado = peças a preço do fornecedor.
      const q = await client.quoteShipping({
        zipcode: cep,
        items: supplierItems.map((i) => ({ category_id: i.supplierRef!, quantity: i.quantity })),
        declaredValue: Number((supplierItemsCents / 100).toFixed(2)),
      })
      if (q?.available === false) throw new CheckoutError(shippingRefusal(cep, q.reason, 'buyer'), 'SHIPPING')
      const price = Number(q?.price)
      if (!Number.isFinite(price) || price < 0) throw new CheckoutError('Não foi possível calcular o frete para este CEP agora. Tente de novo em instantes.', 'SHIPPING')
      supplierCents = Math.round(price * 100)
      service = [q?.carrier, q?.service].filter(Boolean).join(' ') || null
      etaDays = typeof q?.etaDays === 'number' && Number.isFinite(q.etaDays) ? Math.round(q.etaDays) : null
    } catch (e) {
      if (e instanceof CheckoutError) throw e
      throw new CheckoutError(
        e instanceof DropSystemError ? 'Não foi possível calcular o frete agora. Tente de novo em instantes.' : 'Não foi possível calcular o frete agora.',
        'SUPPLIER',
      )
    }
  }

  const manualCents = hasManual ? Math.max(0, store.manualShippingCents || 0) : 0
  const shippingCents = supplierCents + manualCents
  const totalCents = cart.subtotalCents + shippingCents
  const supplierCostCents = supplierItemsCents + supplierCents
  if (supplierCostCents > totalCents) {
    throw new CheckoutError('O preço de um produto mudou agora há pouco e este pedido não pode ser feito assim. Atualize a página e tente de novo.', 'PRICE_CHANGED')
  }
  return { ...cart, shipping: { supplierCents, manualCents, totalCents: shippingCents, service, etaDays }, totalCents, supplierCostCents }
}

// ---------- Pedido ----------

export interface BuyerInput {
  name: string
  email: string
  /** só dígitos */
  phone: string
  /** só dígitos */
  cpf: string
  zipcode: string
  street: string
  number: string
  complement: string
  district: string
  city: string
  state: string
}

/** Link público do pedido: 32 caracteres aleatórios (192 bits). */
export function newOrderToken(): string {
  return randomBytes(24).toString('base64url')
}

export function isOrderToken(s: string): boolean {
  return /^[A-Za-z0-9_-]{32}$/.test(s)
}

type Tx = Prisma.TransactionClient

/** Reserva o próximo número de pedido da loja (#1001, #1002…) dentro da transação: o UPDATE trava a linha da loja. */
export async function reserveOrderNumber(tx: Tx, storeId: string): Promise<number> {
  for (let i = 0; i < 50; i++) {
    const s = await tx.store.update({ where: { id: storeId }, data: { nextOrderNumber: { increment: 1 } }, select: { nextOrderNumber: true } })
    const n = s.nextOrderNumber - 1
    // Pedido antigo criado com número à mão? pula.
    const taken = await tx.order.findFirst({ where: { storeId, number: n }, select: { id: true } })
    if (!taken) return n
  }
  throw new Error('Não foi possível reservar o número do pedido.')
}

/** Cliente da loja pelo e-mail ou CPF — sempre DENTRO da loja (nunca acha cliente de outra loja). */
async function upsertCustomer(tx: Tx, storeId: string, b: BuyerInput) {
  const found = await tx.customer.findFirst({
    where: { storeId, OR: [{ cpf: b.cpf }, { email: { equals: b.email, mode: 'insensitive' } }] },
    orderBy: { createdAt: 'asc' },
    select: { id: true },
  })
  const data = {
    name: b.name, email: b.email, whatsapp: b.phone, cpf: b.cpf, zipcode: b.zipcode, street: b.street, number: b.number,
    complement: b.complement || null, district: b.district, city: b.city, state: b.state,
  }
  if (found) return tx.customer.update({ where: { id: found.id }, data, select: { id: true } })
  return tx.customer.create({ data: { ...data, storeId }, select: { id: true } })
}

export interface CreatedOrder { id: string; number: number; token: string; totalCents: number }

/**
 * Cria o pedido PENDENTE da vitrine. Recalcula tudo (preço + frete + conferência do custo no fornecedor); se o total
 * mudou desde que o comprador viu (`expectedTotalCents`), não cria e avisa.
 */
export async function createStorefrontOrder(
  prisma: PrismaClient, store: { id: string; manualShippingCents: number }, lines: CartLine[], buyer: BuyerInput,
  opts: { fetch?: FetchLike; expectedTotalCents?: number | null } = {},
): Promise<{ order: CreatedOrder; quote: CheckoutQuote }> {
  const quote = await quoteCheckout(prisma, store, lines, buyer.zipcode, opts)
  if (quote.problems.length) throw new CheckoutError(quote.problems.join(' '), 'CART_CHANGED')
  if (opts.expectedTotalCents != null && opts.expectedTotalCents !== quote.totalCents) {
    throw new CheckoutError(`O total foi atualizado para ${formatCents(quote.totalCents)}. Confira e confirme de novo.`, 'TOTAL_CHANGED')
  }
  const token = newOrderToken()
  const order = await prisma.$transaction(async (tx) => {
    const customer = await upsertCustomer(tx, store.id, buyer)
    const number = await reserveOrderNumber(tx, store.id)
    return tx.order.create({
      data: {
        storeId: store.id, number, publicToken: token, source: 'STOREFRONT', status: 'PENDING',
        subtotalCents: quote.subtotalCents, shippingCents: quote.shipping.totalCents, discountCents: 0, totalCents: quote.totalCents,
        shippingService: quote.shipping.service, shippingEtaDays: quote.shipping.etaDays,
        customerId: customer.id, customerName: buyer.name, customerEmail: buyer.email, customerPhone: buyer.phone, customerCpf: buyer.cpf,
        shipZipcode: buyer.zipcode, shipStreet: buyer.street, shipNumber: buyer.number, shipComplement: buyer.complement || null,
        shipDistrict: buyer.district, shipCity: buyer.city, shipState: buyer.state,
        items: {
          create: quote.items.map((i) => ({
            productId: i.productId, variantId: i.variantId, title: i.title, variantName: i.variantName, color: i.color, size: i.size, sku: i.sku,
            quantity: i.quantity, unitPriceCents: i.unitPriceCents, unitCostCents: i.unitCostCents, totalCents: i.totalCents,
            ...(i.artworks.length ? { artworks: i.artworks } : {}),
          })),
        },
        events: {
          create: {
            type: 'created', actorName: buyer.name, message: 'Pedido feito na loja',
            meta: { subtotalCents: quote.subtotalCents, shippingCents: quote.shipping.totalCents, supplierShippingCents: quote.shipping.supplierCents, supplierCostCents: quote.supplierCostCents, service: quote.shipping.service, etaDays: quote.shipping.etaDays },
          },
        },
      },
      select: { id: true, number: true, publicToken: true, totalCents: true },
    })
  })
  return { order: { id: order.id, number: order.number!, token: order.publicToken!, totalCents: order.totalCents }, quote }
}
