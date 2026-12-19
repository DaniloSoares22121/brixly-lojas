// Vitrine e checkout com banco e HTTP falsos (nenhuma chamada real ao Drop System nem a meio de pagamento).
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { PrismaClient } from '@prisma/client'
import { encrypt } from '@/lib/crypto'
import { DROP_SUPABASE, type FetchLike } from '@/lib/dropsystem/client'
import { artworkLabel, sendOrderToSupplier } from '@/lib/dropsystem/orders'
import { buildOrderDraft, OrderNotReady, supplierItemsOf, supplierRefOf } from '@/lib/dropsystem/mapping'
import { customProductUpdate, propagateToStores } from '@/lib/dropsystem/catalog'
import { placementSizeCm, placementsForProduct } from '@/lib/dropsystem/client'
import { DEFAULT_PRICING } from '@/lib/pricing'
import { cloneProductData } from '@/lib/product-clone'
import { sanitizeCart } from '@/lib/storefront/cart'
import { CheckoutError, createStorefrontOrder, isOrderToken, newOrderToken, priceCart, quoteCheckout, reserveOrderNumber } from '@/lib/storefront/checkout'
import { brandTextColor, normalizeInstagram, productIdFromParam, productPath, storeHref, storeUrl, storeUrlFor } from '@/lib/storefront/links'
import { isReservedSlug, isStorefrontPath, routeStorefront, SLUG_RE } from '@/lib/storefront/reserved'
import { builderUsesSlug, SLUG_FORMAT, SLUG_TAKEN, storeSlugProblem } from '@/lib/storefront/slug-check'
import { internalSlugLookup } from '@/lib/storefront/internal'
import { setWorkerStore } from '@/lib/storefront/worker-sync'

process.env.ENCRYPTION_KEY = randomBytes(32).toString('base64')

// ---------- banco falso (só o que o checkout usa) ----------
type Row = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any

function fakeDb() {
  const db = {
    stores: [] as Row[], products: [] as Row[], customers: [] as Row[], orders: [] as Row[], conns: [] as Row[], events: [] as Row[], images: [] as Row[], catalog: [] as Row[],
  }
  const prodView = (p: Row) => ({
    ...p,
    variants: (p.variants || []).filter((v: Row) => v.active !== false),
    images: p.images || [],
    catalogProduct: p.catalogProductId ? db.catalog.find((c) => c.id === p.catalogProductId) ?? null : null,
  })
  let seq = 0
  const id = (pfx: string) => `${pfx}${String(++seq).padStart(12, '0')}`
  const prisma = {
    product: {
      async findMany({ where }: { where: Row }) {
        return db.products
          .filter((p) => (!where.storeId || p.storeId === where.storeId) && (!where.id?.in || where.id.in.includes(p.id)) && (where.active === undefined || p.active === where.active)
            && (where.supplierRemovedAt !== null || !p.supplierRemovedAt) && (!where.catalogProductId?.in || where.catalogProductId.in.includes(p.catalogProductId)))
          .map((p) => ({ ...prodView(p), store: db.stores.find((s) => s.id === p.storeId) }))
      },
      async update({ where, data }: { where: Row; data: Row }) {
        const p = db.products.find((x) => x.id === where.id)!
        Object.assign(p, data)
        return p
      },
    },
    productImage: {
      async findMany() { return [] },
      async deleteMany({ where }: { where: Row }) { db.images.push({ op: 'deleteMany', ...where }); return { count: 0 } },
      async createMany({ data }: { data: Row[] }) { db.images.push({ op: 'createMany', productId: data[0]?.productId }); return { count: data.length } },
    },
    supplierCatalogProduct: {
      async findMany({ where }: { where: Row }) { return db.catalog.filter((c) => where.id.in.includes(c.id)).map((c) => ({ ...c, images: c.images || [] })) },
    },
    supplierConnection: {
      async findUnique({ where }: { where: Row }) { return db.conns.find((c) => c.storeId === where.storeId) ?? null },
    },
    customer: {
      async findFirst({ where }: { where: Row }) {
        return db.customers.find((c) => c.storeId === where.storeId && where.OR.some((o: Row) => (o.cpf && c.cpf === o.cpf) || (o.email && c.email?.toLowerCase() === o.email.equals.toLowerCase()))) ?? null
      },
      async update({ where, data }: { where: Row; data: Row }) { const c = db.customers.find((x) => x.id === where.id)!; Object.assign(c, data); return c },
      async create({ data }: { data: Row }) { const c = { id: id('cus'), ...data }; db.customers.push(c); return c },
    },
    store: {
      async update({ where, data }: { where: Row; data: Row }) {
        const s = db.stores.find((x) => x.id === where.id)!
        // como o UPDATE … RETURNING do banco: devolve uma foto da linha naquele instante
        if (data.nextOrderNumber?.increment) s.nextOrderNumber += data.nextOrderNumber.increment
        return { ...s }
      },
      async findFirst({ where }: { where: Row }) { return db.stores.find((s) => s.slug === where.slug && (!where.id?.not || s.id !== where.id.not)) ?? null },
    },
    order: {
      async findFirst({ where }: { where: Row }) {
        const o = db.orders.find((x) => x.storeId === where.storeId && (where.number === undefined || x.number === where.number) && (where.id === undefined || x.id === where.id))
        if (!o) return null
        return { ...o, items: (o.items || []).map((i: Row) => ({ ...i, product: i.productId ? prodView(db.products.find((p) => p.id === i.productId)!) : null })) }
      },
      async create({ data }: { data: Row }) {
        const o = { id: id('ord'), ...data, items: data.items.create, events: [data.events.create] }
        db.orders.push(o)
        return o
      },
      async update({ where, data }: { where: Row; data: Row }) { const o = db.orders.find((x) => x.id === where.id)!; Object.assign(o, data); return o },
    },
    orderEvent: { async create({ data }: { data: Row }) { db.events.push(data); return data } },
    async $transaction(arg: unknown) {
      if (typeof arg === 'function') return (arg as (tx: unknown) => unknown)(prisma)
      return Promise.all(arg as unknown[])
    },
  }
  return { db, prisma: prisma as unknown as PrismaClient, id }
}

// ---------- Drop System falso ----------
function dropFetch(opts: { prices: Record<string, number>; freight?: { price?: number; available?: boolean; reason?: string; carrier?: string; service?: string; etaDays?: number }; placements?: { id: string; name: string; price: number; category_ids?: string[] }[] }) {
  const calls: { url: string; method: string; body: any; headers?: Record<string, string> }[] = [] // eslint-disable-line @typescript-eslint/no-explicit-any
  const f: FetchLike = async (url, init) => {
    const method = init?.method || 'GET'
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : init?.body
    calls.push({ url, method, body, headers: init?.headers })
    const ok = (b: unknown) => ({ ok: true, status: 200, text: async () => JSON.stringify(b), arrayBuffer: async () => new ArrayBuffer(0) })
    const path = url.replace(DROP_SUPABASE, '')
    if (path.startsWith('/auth/v1/token')) return ok({ access_token: 'tok', expires_in: 3600, user: { id: 'u1', email: 'r@x' } })
    if (path.startsWith('/rest/v1/product_categories')) {
      const ids = decodeURIComponent(path).match(/id=in\.\(([^)]*)\)/)?.[1].split(',') ?? []
      return ok(ids.filter((i) => i in opts.prices).map((i) => ({ id: i, name: `Prod ${i}`, price: opts.prices[i] })))
    }
    if (path.startsWith('/functions/v1/quote-shipping')) return ok({ available: true, price: 0, carrier: 'Correios', service: 'PAC', etaDays: 7, ...opts.freight })
    if (path.startsWith('/rest/v1/profiles')) return ok([{ id: 'perfil1' }])
    if (path.startsWith('/rest/v1/rpc/get_wallet_balance')) return ok(0)
    if (path.startsWith('/functions/v1/create-pix-payment')) return ok({ order_id: 'ds-1', order_number: 'DS-9', pix_code: 'PIXCODE' })
    if (path.startsWith('/rest/v1/orders')) return ok([])
    if (path.startsWith('/rest/v1/artwork_placements')) return ok(opts.placements || [])
    if (path.startsWith('/storage/v1/object/customization-stamps/')) return ok({ Key: path })
    return { ok: false, status: 404, text: async () => '{}', arrayBuffer: async () => new ArrayBuffer(0) }
  }
  return { f, calls }
}

const SUPPLIER_REF = '11111111-2222-3333-4444-555555555555'

function seed() {
  const t = fakeDb()
  const { db } = t
  db.stores.push({ id: 'lojaA000000001', slug: 'loja-a', nextOrderNumber: 1001, manualShippingCents: 990 }, { id: 'lojaB000000001', slug: 'loja-b', nextOrderNumber: 5001, manualShippingCents: 0 })
  db.catalog.push({ id: 'cat0000000001', externalId: SUPPLIER_REF, title: 'Vestido do fornecedor', description: 'desc fornecedor', costCents: 3000, stock: null, available: true, removedAt: null, weightGrams: 300, images: [{ url: '/media/catalog/nova.webp', kind: 'IMAGE', sourceKey: 'k2', position: 0 }] })
  db.products.push(
    { id: 'prodsupplier01', storeId: 'lojaA000000001', source: 'SUPPLIER', supplierRef: SUPPLIER_REF, catalogProductId: 'cat0000000001', title: 'Vestido', sku: 'VES', priceCents: 8990, costCents: 3000, stock: null, active: true, supplierRemovedAt: null,
      variants: [{ id: 'varsupplier001', name: 'Preto / M', color: 'Preto', size: 'M', sku: 'VES-P-M', priceCents: null, costCents: 3000, stock: null, active: true }], images: [{ url: '/media/x.webp' }] },
    { id: 'prodmanual0001', storeId: 'lojaA000000001', source: 'MANUAL', supplierRef: null, catalogProductId: null, title: 'Brinco', sku: null, priceCents: 2500, costCents: 800, stock: 3, active: true, supplierRemovedAt: null, variants: [], images: [] },
    { id: 'prodesgotado01', storeId: 'lojaA000000001', source: 'MANUAL', supplierRef: null, title: 'Anel', priceCents: 1500, costCents: null, stock: 0, active: true, supplierRemovedAt: null, variants: [], images: [] },
    { id: 'prodlojab00001', storeId: 'lojaB000000001', source: 'MANUAL', supplierRef: null, title: 'Da loja B', priceCents: 100, costCents: null, stock: null, active: true, supplierRemovedAt: null, variants: [], images: [] },
  )
  db.conns.push({ storeId: 'lojaA000000001', email: 'r@x', passwordEnc: encrypt('senha') })
  return t
}

const buyer = { name: 'Ana Souza', email: 'ana@ex.com', phone: '11987654321', cpf: '52998224725', zipcode: '69005000', street: 'Rua A', number: '10', complement: '', district: 'Centro', city: 'Manaus', state: 'AM' }

describe('carrinho e preço (servidor)', () => {
  it('ignora preço/título vindos do navegador: só id e quantidade contam', async () => {
    const { prisma } = seed()
    const lines = sanitizeCart([{ productId: 'prodmanual0001', variantId: null, quantity: 2, priceCents: 1, title: 'HACK' }])
    expect(lines).toEqual([{ productId: 'prodmanual0001', variantId: null, quantity: 2 }])
    const c = await priceCart(prisma, 'lojaA000000001', lines)
    expect(c.items[0]).toMatchObject({ title: 'Brinco', unitPriceCents: 2500, totalCents: 5000 })
    expect(c.subtotalCents).toBe(5000)
  })
  it('preço da variação ?? preço do produto; variação obrigatória; esgotado sai; estoque limita', async () => {
    const { prisma } = seed()
    const c = await priceCart(prisma, 'lojaA000000001', [
      { productId: 'prodsupplier01', variantId: 'varsupplier001', quantity: 1 },
      { productId: 'prodsupplier01', variantId: null, quantity: 1 },
      { productId: 'prodesgotado01', variantId: null, quantity: 1 },
      { productId: 'prodmanual0001', variantId: null, quantity: 9 },
    ])
    expect(c.items.map((i) => [i.productId, i.unitPriceCents, i.quantity])).toEqual([['prodsupplier01', 8990, 1], ['prodmanual0001', 2500, 3]])
    expect(c.problems).toHaveLength(3)
  })
  it('isolamento: produto de outra loja não existe no carrinho desta loja', async () => {
    const { prisma } = seed()
    const c = await priceCart(prisma, 'lojaA000000001', [{ productId: 'prodlojab00001', variantId: null, quantity: 1 }])
    expect(c.items).toEqual([])
    expect(c.problems[0]).toMatch(/não está mais à venda/)
  })
  it('sanitiza: junta repetidos, limita quantidade e descarta lixo', () => {
    expect(sanitizeCart([{ productId: 'prodmanual0001', quantity: 15 }, { productId: 'prodmanual0001', quantity: 15 }, { productId: '../x', quantity: 1 }, 'x', null])).toEqual([{ productId: 'prodmanual0001', variantId: null, quantity: 20 }])
    expect(sanitizeCart('nada')).toEqual([])
  })
})

describe('frete e conferência do custo no fornecedor', () => {
  it('frete do fornecedor = cotação do Drop System (repasse integral) + frete fixo dos próprios', async () => {
    const { prisma } = seed()
    const { f, calls } = dropFetch({ prices: { [SUPPLIER_REF]: 30 }, freight: { price: 36.73, carrier: 'Correios', service: 'PAC', etaDays: 9 } })
    const q = await quoteCheckout(prisma, { id: 'lojaA000000001', manualShippingCents: 990 }, [{ productId: 'prodsupplier01', variantId: 'varsupplier001', quantity: 1 }, { productId: 'prodmanual0001', variantId: null, quantity: 1 }], '69005-000', { fetch: f })
    expect(q.shipping).toMatchObject({ supplierCents: 3673, manualCents: 990, totalCents: 4663, service: 'Correios PAC', etaDays: 9 })
    expect(q.totalCents).toBe(8990 + 2500 + 4663)
    expect(q.supplierCostCents).toBe(3000 + 3673)
    const quote = calls.find((c) => c.url.includes('quote-shipping'))!
    expect(quote.body).toEqual({ zipcode: '69005000', items: [{ category_id: SUPPLIER_REF, quantity: 1 }], declaredValue: 30 })
  })
  it('CEP recusado vira mensagem clara para o comprador', async () => {
    const { prisma } = seed()
    const { f } = dropFetch({ prices: { [SUPPLIER_REF]: 30 }, freight: { available: false, reason: 'Super Frete [422]: CEP de destino não encontrado' } })
    await expect(quoteCheckout(prisma, { id: 'lojaA000000001', manualShippingCents: 0 }, [{ productId: 'prodsupplier01', variantId: 'varsupplier001', quantity: 1 }], '00000000', { fetch: f }))
      .rejects.toThrow(/CEP 00000-000 não foi encontrado/)
  })
  it('produto encareceu no fornecedor (peças + frete > total): não deixa fazer o pedido', async () => {
    const { prisma, db } = seed()
    const { f } = dropFetch({ prices: { [SUPPLIER_REF]: 95 }, freight: { price: 20 } })
    const err = await quoteCheckout(prisma, { id: 'lojaA000000001', manualShippingCents: 0 }, [{ productId: 'prodsupplier01', variantId: 'varsupplier001', quantity: 1 }], '01310100', { fetch: f }).catch((e) => e)
    expect(err).toBeInstanceOf(CheckoutError)
    expect(err.code).toBe('PRICE_CHANGED')
    await expect(createStorefrontOrder(prisma, { id: 'lojaA000000001', manualShippingCents: 0 }, [{ productId: 'prodsupplier01', variantId: 'varsupplier001', quantity: 1 }], buyer, { fetch: f })).rejects.toThrow(/Atualize a página/)
    expect(db.orders).toHaveLength(0)
  })
  it('produto que saiu do catálogo do fornecedor bloqueia', async () => {
    const { prisma } = seed()
    const { f } = dropFetch({ prices: {} })
    await expect(quoteCheckout(prisma, { id: 'lojaA000000001', manualShippingCents: 0 }, [{ productId: 'prodsupplier01', variantId: 'varsupplier001', quantity: 1 }], '01310100', { fetch: f })).rejects.toThrow(/Acabou no estoque do fornecedor/)
  })
})

describe('criação do pedido', () => {
  it('total recalculado no servidor, número reservado, token público e custo atual nos itens', async () => {
    const { prisma, db } = seed()
    const { f } = dropFetch({ prices: { [SUPPLIER_REF]: 31.5 }, freight: { price: 36.73 } })
    const { order } = await createStorefrontOrder(prisma, { id: 'lojaA000000001', manualShippingCents: 990 }, [{ productId: 'prodsupplier01', variantId: 'varsupplier001', quantity: 2 }], buyer, { fetch: f, expectedTotalCents: 8990 * 2 + 3673 })
    expect(order.number).toBe(1001)
    expect(isOrderToken(order.token)).toBe(true)
    const o = db.orders[0]
    expect(o).toMatchObject({ storeId: 'lojaA000000001', status: 'PENDING', source: 'STOREFRONT', subtotalCents: 17980, shippingCents: 3673, totalCents: 21653, number: 1001 })
    expect(o.items[0]).toMatchObject({ unitPriceCents: 8990, unitCostCents: 3150, quantity: 2, totalCents: 17980 })
    expect(o.events[0].message).toBe('Pedido feito na loja')
    expect(db.stores[0].nextOrderNumber).toBe(1002)
  })
  it('total diferente do que o comprador viu: não cria e avisa', async () => {
    const { prisma, db } = seed()
    const { f } = dropFetch({ prices: { [SUPPLIER_REF]: 30 }, freight: { price: 40 } })
    const e = await createStorefrontOrder(prisma, { id: 'lojaA000000001', manualShippingCents: 0 }, [{ productId: 'prodsupplier01', variantId: 'varsupplier001', quantity: 1 }], buyer, { fetch: f, expectedTotalCents: 8990 + 1290 }).catch((x) => x)
    expect(e.code).toBe('TOTAL_CHANGED')
    expect(db.orders).toHaveLength(0)
  })
  it('cliente achado pelo CPF/e-mail SÓ dentro da loja', async () => {
    const { prisma, db } = seed()
    db.customers.push({ id: 'cusB', storeId: 'lojaB000000001', name: 'Ana B', email: 'ana@ex.com', cpf: '52998224725' })
    await createStorefrontOrder(prisma, { id: 'lojaA000000001', manualShippingCents: 0 }, [{ productId: 'prodmanual0001', variantId: null, quantity: 1 }], buyer)
    expect(db.customers).toHaveLength(2)
    expect(db.customers[1].storeId).toBe('lojaA000000001')
    expect(db.customers[0].name).toBe('Ana B')
    await createStorefrontOrder(prisma, { id: 'lojaA000000001', manualShippingCents: 0 }, [{ productId: 'prodmanual0001', variantId: null, quantity: 1 }], { ...buyer, email: 'ANA@EX.COM', name: 'Ana Nova' })
    expect(db.customers).toHaveLength(2)
    expect(db.customers[1].name).toBe('Ana Nova')
  })
  it('reserva de número: sequencial, pula número já usado e não repete em pedidos simultâneos', async () => {
    const { prisma, db } = seed()
    db.orders.push({ id: 'velho', storeId: 'lojaA000000001', number: 1002 })
    const tx = prisma as unknown as Parameters<typeof reserveOrderNumber>[0]
    const nums = await Promise.all([reserveOrderNumber(tx, 'lojaA000000001'), reserveOrderNumber(tx, 'lojaA000000001'), reserveOrderNumber(tx, 'lojaA000000001')])
    expect(new Set(nums).size).toBe(3)
    expect(nums).not.toContain(1002)
    expect(await reserveOrderNumber(tx, 'lojaB000000001')).toBe(5001)
  })
  it('token público: longo, aleatório, formato conferido', () => {
    const a = newOrderToken(), b = newOrderToken()
    expect(a).toHaveLength(32)
    expect(a).not.toBe(b)
    expect(isOrderToken(a)).toBe(true)
    expect(isOrderToken('cmx6inwjk0002kkmrwstgct16')).toBe(false)
    expect(isOrderToken('../../etc/passwd________________')).toBe(false)
  })
})

describe('clonar produto', () => {
  it('clone de produto do fornecedor fica ligado ao catálogo (sem repetir supplierRef) e com título/descrição/fotos protegidos', () => {
    const { db } = seed()
    const orig = { ...db.products[0], manualPriceCents: null, compareAtCents: null, categoryId: null, categoryEdited: false, weightGrams: 300, supplierData: null, accountCostCents: null, description: 'd', images: [], variants: db.products[0].variants }
    const data = cloneProductData(orig as never)
    expect(data).toMatchObject({ source: 'SUPPLIER', supplierRef: null, catalogProductId: 'cat0000000001', active: false, titleEdited: true, descriptionEdited: true, imagesEdited: true, manualPriceCents: null, title: 'Vestido (cópia)' })
    expect(supplierRefOf({ supplierRef: null, catalogProduct: { externalId: SUPPLIER_REF } })).toBe(SUPPLIER_REF)
  })
  it('clone de produto próprio continua como antes (MANUAL, sem ligação)', () => {
    const { db } = seed()
    const data = cloneProductData({ ...db.products[1], manualPriceCents: null, images: [], variants: [] } as never)
    expect(data).toMatchObject({ source: 'MANUAL', supplierRef: null, catalogProductId: null, active: false })
  })
  it('pedido com o clone vai ao Drop System com o id do produto ORIGINAL', async () => {
    const { prisma, db } = seed()
    db.products.push({ ...cloneProductData({ ...db.products[0], manualPriceCents: null, images: [], variants: [] } as never), id: 'prodclone00001', images: [], variants: [] })
    db.orders.push({
      id: 'ordclone00001', storeId: 'lojaA000000001', number: 1500, status: 'PAID', fulfillmentStatus: 'PENDING', totalCents: 15000, customerName: 'Ana', customerPhone: '11987654321',
      shipZipcode: '01310100', shipStreet: 'Av', shipNumber: '1', shipComplement: null, shipDistrict: 'B', shipCity: 'SP', shipState: 'SP', supplierIdempotencyKey: null, supplierOrderId: null,
      items: [{ productId: 'prodclone00001', sku: 'VES-C', title: 'Vestido (cópia)', color: 'Preto', size: 'M', quantity: 1, unitPriceCents: 8990, unitCostCents: 3000 }],
    })
    const { f, calls } = dropFetch({ prices: { [SUPPLIER_REF]: 30 }, freight: { price: 20 } })
    const r = await sendOrderToSupplier(prisma, 'lojaA000000001', 'ordclone00001', { name: 'L', email: 'l@x', document: '52998224725' }, 'teste', { fetch: f })
    expect(r.ok).toBe(true)
    const created = calls.find((c) => c.url.includes('create-pix-payment'))!
    expect(created.body.orderDraft.items[0].category_id).toBe(SUPPLIER_REF)
  })
  it('a sincronização leva custo ao clone mas não troca título nem fotos dele', async () => {
    const { prisma, db } = seed()
    db.products.push({ ...cloneProductData({ ...db.products[0], manualPriceCents: null, images: [], variants: [] } as never), id: 'prodclone00001', title: 'Meu título', storeId: 'lojaA000000001', images: [], variants: [] })
    db.catalog[0].costCents = 3300
    db.catalog[0].title = 'Título novo do fornecedor'
    await propagateToStores(prisma, ['cat0000000001'])
    const clone = db.products.find((p) => p.id === 'prodclone00001')!
    const orig = db.products.find((p) => p.id === 'prodsupplier01')!
    expect(clone.title).toBe('Meu título')
    expect(clone.costCents).toBe(3300)
    expect(orig.title).toBe('Título novo do fornecedor')
    expect(db.images.filter((i) => i.productId === 'prodclone00001')).toHaveLength(0)
  })
})

describe('endereços da loja', () => {
  it('slugs reservados (rotas do app e subdomínios do Worker)', () => {
    for (const s of ['admin', 'painel', 'cliente', 'entrar', 'primeiro-acesso', 'api', 'media', '_next', 'lojas', 'www', 'emdia', 'kiip-mcp', 'claude-ponte']) expect(isReservedSlug(s)).toBe(true)
    expect(isReservedSlug('vila-aurora-moda')).toBe(false)
    expect(isStorefrontPath('/vila-aurora-moda/p/x')).toBe(true)
    expect(isStorefrontPath('/painel/dashboard')).toBe(false)
    expect(isStorefrontPath('/icon.svg')).toBe(false)
    expect(SLUG_RE.test('ab')).toBe(false)
    expect(SLUG_RE.test('-loja')).toBe(false)
    expect(SLUG_RE.test('a'.repeat(41))).toBe(false)
    expect(SLUG_RE.test('vila-aurora-moda')).toBe(true)
  })
  it('middleware: subdomínio reescreve para /{slug}/caminho; sem o header tudo como antes', () => {
    expect(routeStorefront('/', 'vila-aurora-moda')).toEqual({ kind: 'rewrite', to: '/vila-aurora-moda', base: '' })
    expect(routeStorefront('/p/vestido-abc123', 'vila-aurora-moda')).toEqual({ kind: 'rewrite', to: '/vila-aurora-moda/p/vestido-abc123', base: '' })
    expect(routeStorefront('/checkout', 'vila-aurora-moda')).toMatchObject({ kind: 'rewrite', to: '/vila-aurora-moda/checkout' })
    expect(routeStorefront('/vila-aurora-moda/carrinho', 'vila-aurora-moda')).toEqual({ kind: 'redirect', to: '/carrinho' })
    expect(routeStorefront('/painel', 'admin')).toEqual({ kind: 'pass', area: 'app' }) // header com nome reservado é ignorado
    expect(routeStorefront('/vila-aurora-moda/checkout', null)).toEqual({ kind: 'store', base: '/vila-aurora-moda' })
    expect(routeStorefront('/painel/dashboard', null)).toEqual({ kind: 'pass', area: 'app' })
    expect(routeStorefront('/entrar', '')).toEqual({ kind: 'pass', area: 'app' })
  })
  it('storeHref nos dois modos e URL canônica no subdomínio', () => {
    expect(storeHref({ slug: 'loja-a', base: '' }, '/carrinho')).toBe('/carrinho')
    expect(storeHref({ slug: 'loja-a', base: '' })).toBe('/')
    expect(storeHref({ slug: 'loja-a', base: '/loja-a' }, '/carrinho')).toBe('/loja-a/carrinho')
    expect(storeHref({ slug: 'loja-a' }, '?q=x')).toBe('/loja-a?q=x')
    expect(storeUrl({ slug: 'loja-a' }, '/p/x-1')).toBe('https://loja-a.brixly.com.br/p/x-1')
    expect(storeUrlFor({ slug: 'loja-a', base: '' }, '/pedido/t')).toBe('https://loja-a.brixly.com.br/pedido/t')
    expect(storeUrlFor({ slug: 'loja-a', base: '/loja-a' }, '/pedido/t', 'https://lojas.brixly.com.br')).toBe('https://lojas.brixly.com.br/loja-a/pedido/t')
  })
  it('link do produto e utilitários', () => {
    expect(productPath({ id: 'cmabc1234567', title: 'Vestido Midi Floral' })).toBe('/p/vestido-midi-floral-cmabc1234567')
    expect(productIdFromParam('vestido-midi-floral-cmabc1234567')).toBe('cmabc1234567')
    expect(productIdFromParam('cmabc1234567')).toBe('cmabc1234567')
    expect(productIdFromParam('x-<script>')).toBeNull()
    expect(normalizeInstagram('https://instagram.com/minha.loja/')).toBe('minha.loja')
    expect(normalizeInstagram('@a b')).toBeNull()
    expect(brandTextColor('#ffffff')).toBe('#111111')
    expect(brandTextColor('#4f46e5')).toBe('#ffffff')
  })
})

describe('nome livre para loja', () => {
  let dir = ''
  let dbPath = ''
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'brx-'))
    dbPath = join(dir, 'app.db')
    const { DatabaseSync } = (process as unknown as { getBuiltinModule(id: string): { DatabaseSync: new (p: string) => { exec(s: string): void; close(): void } } }).getBuiltinModule('node:sqlite')
    const db = new DatabaseSync(dbPath)
    db.exec("CREATE TABLE kv (k TEXT PRIMARY KEY, v TEXT); INSERT INTO kv VALUES ('appslug:padaria-do-ze', 'site123'), ('appslug:vazio', '');")
    db.close()
  })
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  it('recusa formato errado, reservado, outra loja e site do construtor', async () => {
    const { prisma } = seed()
    expect(await storeSlugProblem(prisma, 'Ab', { appDbPath: dbPath })).toBe(SLUG_FORMAT)
    expect(await storeSlugProblem(prisma, 'painel', { appDbPath: dbPath })).toBe(SLUG_TAKEN)
    expect(await storeSlugProblem(prisma, 'loja-b', { appDbPath: dbPath })).toBe(SLUG_TAKEN)
    expect(await storeSlugProblem(prisma, 'loja-b', { appDbPath: dbPath, excludeStoreId: 'lojaB000000001' })).toBeNull()
    expect(await storeSlugProblem(prisma, 'padaria-do-ze', { appDbPath: dbPath })).toBe(SLUG_TAKEN)
    expect(await storeSlugProblem(prisma, 'vazio', { appDbPath: dbPath })).toBeNull()
    expect(await storeSlugProblem(prisma, 'loja-nova', { appDbPath: dbPath })).toBeNull()
    expect(await storeSlugProblem(prisma, 'padaria-do-ze', { appDbPath: null })).toBeNull() // sem BRIXLY_APP_DB pula
    expect(builderUsesSlug(dbPath, 'padaria-do-ze')).toBe(true)
  })
  it('banco do construtor ilegível: não libera o nome', async () => {
    const { prisma } = seed()
    expect(await storeSlugProblem(prisma, 'loja-nova', { appDbPath: join(dir, 'nao-existe', 'x.db') })).toMatch(/Não consegui conferir/)
  })
})

describe('consulta interna e aviso ao Worker', () => {
  const exists = async (s: string) => s === 'loja-a'
  it('sem a chave configurada = 404; chave errada = 401; certa = resposta', async () => {
    expect((await internalSlugLookup({ providedKey: 'x', expectedKey: undefined, slug: 'loja-a' }, exists)).status).toBe(404)
    expect((await internalSlugLookup({ providedKey: null, expectedKey: 'segredo', slug: 'loja-a' }, exists)).status).toBe(401)
    expect((await internalSlugLookup({ providedKey: 'errada', expectedKey: 'segredo', slug: 'loja-a' }, exists)).status).toBe(401)
    expect(await internalSlugLookup({ providedKey: 'segredo', expectedKey: 'segredo', slug: 'loja-a' }, exists)).toEqual({ status: 200, body: { loja: true } })
    expect(await internalSlugLookup({ providedKey: 'segredo', expectedKey: 'segredo', slug: 'outra' }, exists)).toEqual({ status: 200, body: { loja: false } })
  })
  it('PUT liga, DELETE desliga (404 no DELETE = já desligada), sem configuração pula', async () => {
    const calls: { url: string; method?: string; key?: string }[] = []
    const fetch = async (url: string, init?: { method?: string; headers?: Record<string, string> }) => {
      calls.push({ url, method: init?.method, key: init?.headers?.['x-brx-key'] })
      return { ok: init?.method === 'PUT', status: init?.method === 'PUT' ? 200 : 404 }
    }
    expect(await setWorkerStore('loja-a', true, { url: 'https://w.example/', key: 'k', fetch })).toBe('ok')
    expect(await setWorkerStore('loja-a', false, { url: 'https://w.example', key: 'k', fetch })).toBe('ok')
    expect(calls).toEqual([{ url: 'https://w.example/__brx/loja/loja-a', method: 'PUT', key: 'k' }, { url: 'https://w.example/__brx/loja/loja-a', method: 'DELETE', key: 'k' }])
    expect(await setWorkerStore('loja-a', true, { url: '', key: '', fetch })).toBe('skipped')
    await expect(setWorkerStore('loja-a', true, { url: 'https://w.example', key: 'k', fetch: async () => ({ ok: false, status: 500 }) })).rejects.toThrow(/500/)
  })
})

// ---------- Personalizado pronto (peça do fornecedor + estampas) ----------
const PEITO = { id: 'pl-peito', name: 'Peito 24x30', price: 5.9, category_ids: [] as string[] }
const COSTAS = { id: 'pl-costas', name: 'Costas Padrão 28x32', price: 7, category_ids: [] as string[] }
const BONE = { id: 'pl-bone', name: 'Frente Boné', price: 6, category_ids: ['cat-bones'] }

function seedCustom() {
  const t = seed()
  const base = t.db.products[0]
  t.db.products.push({
    ...base, id: 'prodcustom0001', supplierRef: null, isCustom: true, title: 'Camiseta Leão', titleEdited: true, descriptionEdited: true, imagesEdited: true, manualPriceCents: null,
    priceCents: 7990, costCents: 3000 + 590 + 700, active: true, store: undefined,
    artworks: [
      { id: 'art1', placementId: 'pl-peito', placementName: 'Peito 24x30', placementPriceCents: 590, path: 'lojaA000000001/aaa.png', notes: 'centralizar' },
      { id: 'art2', placementId: 'pl-costas', placementName: 'Costas Padrão 28x32', placementPriceCents: 700, path: 'lojaA000000001/bbb.png', notes: null },
    ],
  })
  return t
}

describe('personalizado pronto', () => {
  const items = [{ supplierRef: SUPPLIER_REF, sku: 'VES', title: 'Camiseta Leão', color: 'Preto', size: 'M', quantity: 2, unitPriceCents: 7990, unitCostCents: null,
    artworks: [{ placementId: 'pl-peito', name: 'Peito 24x30', priceCents: 590, path: 'a.png', notes: 'centralizar', remotePath: 'u1/k/0-0.png' }, { placementId: 'pl-costas', name: 'Costas', priceCents: 700, path: 'b.png', notes: null, remotePath: 'u1/k/0-1.png' }] }]
  const order = { totalCents: 30000, customerName: 'Ana', customerPhone: '11987654321', shipZipcode: '01310100', shipStreet: 'Av', shipNumber: '1', shipComplement: null, shipDistrict: 'B', shipCity: 'SP', shipState: 'SP', items }
  const prices = new Map([[SUPPLIER_REF, { priceCents: 3000, name: 'Camiseta base' }]])

  it('rascunho com estampa: sale_value = peça + locais; artwork_* como o site; total com frete', () => {
    const placements = new Map([['pl-peito', { name: 'Peito 24x30', priceCents: 590 }], ['pl-costas', { name: 'Costas Padrão 28x32', priceCents: 700 }]])
    const { amountCents, draft } = buildOrderDraft(order, 2000, prices, placements)
    const it0 = (draft.items as Record<string, unknown>[])[0]
    expect(it0).toMatchObject({ sale_value: 42.9, artwork_fee: 12.9, artwork_url: 'u1/k/0-0.png', artwork_notes: 'Peito 24x30: centralizar' })
    expect(it0.artwork_placements).toEqual([
      { id: 'pl-peito', name: 'Peito 24x30', price: 5.9, url: 'u1/k/0-0.png', notes: 'centralizar' },
      { id: 'pl-costas', name: 'Costas Padrão 28x32', price: 7, url: 'u1/k/0-1.png', notes: '' },
    ])
    expect(amountCents).toBe(4290 * 2 + 2000)
    expect(draft.total_value).toBe(105.8)
  })
  it('preço do local mudou: recalcula com o preço de agora; local desativado: recusa', () => {
    const changed = supplierItemsOf(order, prices, new Map([['pl-peito', { name: 'Peito 24x30', priceCents: 650 }], ['pl-costas', { name: 'Costas', priceCents: 700 }]]))
    expect(changed.items[0].supplierUnitCents).toBe(3000 + 650 + 700)
    expect(() => supplierItemsOf(order, prices, new Map([['pl-peito', { name: 'Peito', priceCents: 590 }]]))).toThrow(OrderNotReady)
    expect(artworkLabel(changed.items)?.replace(/ /g, ' ')).toBe('Estampas: Peito 24x30 R$ 6,50 (×2) + Costas R$ 7,00 (×2)')
  })
  it('locais permitidos: lista vazia vale para tudo; senão precisa de um ancestral da peça', () => {
    const all = [PEITO, BONE].map((x) => ({ id: x.id, name: x.name, priceCents: Math.round(x.price * 100), categoryIds: x.category_ids }))
    expect(placementsForProduct(all, ['prod-camiseta', 'cat-camisetas']).map((x) => x.id)).toEqual(['pl-peito'])
    expect(placementsForProduct(all, ['prod-bone', 'cat-bones']).map((x) => x.id)).toEqual(['pl-peito', 'pl-bone'])
    expect(placementSizeCm('Costa Grande 40x57')).toEqual({ w: 40, h: 57 })
    expect(placementSizeCm('Gola Costas')).toBeNull()
  })
  it('envio ao fornecedor: sobe os PNGs (caminho fixo + upsert) e manda os locais com preço de agora', async () => {
    const { prisma, db } = seedCustom()
    db.orders.push({
      id: 'ordcustom00001', storeId: 'lojaA000000001', number: 1600, status: 'PAID', fulfillmentStatus: 'PENDING', totalCents: 20000, customerName: 'Ana', customerPhone: '11987654321',
      shipZipcode: '01310100', shipStreet: 'Av', shipNumber: '1', shipComplement: null, shipDistrict: 'B', shipCity: 'SP', shipState: 'SP', supplierIdempotencyKey: 'chave-fixa', supplierOrderId: null,
      items: [{ productId: 'prodcustom0001', sku: 'VES-C', title: 'Camiseta Leão', color: 'Preto', size: 'M', quantity: 1, unitPriceCents: 7990, unitCostCents: 4290,
        artworks: [{ placementId: 'pl-peito', name: 'Peito 24x30', priceCents: 590, path: 'lojaA000000001/aaa.png', notes: 'centralizar' }] }],
    })
    const { f, calls } = dropFetch({ prices: { [SUPPLIER_REF]: 30 }, freight: { price: 20 }, placements: [{ ...PEITO, price: 6.5 }, COSTAS] })
    const read = async () => new Uint8Array([137, 80, 78, 71])
    const r = await sendOrderToSupplier(prisma, 'lojaA000000001', 'ordcustom00001', { name: 'L', email: 'l@x', document: '52998224725' }, 'teste', { fetch: f, readFile: read })
    expect(r.ok).toBe(true)
    const up = calls.filter((c) => c.url.includes('customization-stamps'))
    expect(up).toHaveLength(1)
    expect(up[0].url).toContain('/storage/v1/object/customization-stamps/u1/chave-fixa/0-0.png')
    expect(up[0].headers).toMatchObject({ 'content-type': 'image/png', 'x-upsert': 'true' })
    const created = calls.find((c) => c.url.includes('create-pix-payment'))!.body
    expect(created.orderDraft.items[0]).toMatchObject({ category_id: SUPPLIER_REF, sale_value: 36.5, artwork_fee: 6.5, artwork_url: 'u1/chave-fixa/0-0.png' })
    expect(created.amount).toBe(3650 + 2000)
  })
  it('checkout: custo no fornecedor inclui as estampas; local desativado tira do carrinho', async () => {
    const { prisma } = seedCustom()
    const line = [{ productId: 'prodcustom0001', variantId: 'varsupplier001', quantity: 1 }]
    const { f } = dropFetch({ prices: { [SUPPLIER_REF]: 30 }, freight: { price: 20 }, placements: [PEITO, COSTAS] })
    const q = await quoteCheckout(prisma, { id: 'lojaA000000001', manualShippingCents: 0 }, line, '01310100', { fetch: f })
    expect(q.supplierCostCents).toBe(3000 + 590 + 700 + 2000)
    expect(q.items[0].unitCostCents).toBe(4290)
    const off = dropFetch({ prices: { [SUPPLIER_REF]: 30 }, freight: { price: 20 }, placements: [PEITO] })
    await expect(quoteCheckout(prisma, { id: 'lojaA000000001', manualShippingCents: 0 }, line, '01310100', { fetch: off.f })).rejects.toThrow(/não está disponível agora/)
  })
  it('sincronização: custo = peça + locais, título/fotos do personalizado intactos; base fora do catálogo → sai do ar com aviso', async () => {
    const { prisma, db } = seedCustom()
    db.catalog[0].costCents = 3200
    db.catalog[0].title = 'Novo título'
    await propagateToStores(prisma, ['cat0000000001'])
    const c = db.products.find((p) => p.id === 'prodcustom0001')!
    expect(c.title).toBe('Camiseta Leão')
    expect(c.costCents).toBe(3200 + 590 + 700)
    expect(db.images.filter((i) => i.productId === 'prodcustom0001')).toHaveLength(0)
    expect(c.active).toBe(true)
    db.catalog[0].available = false
    await propagateToStores(prisma, ['cat0000000001'])
    expect(c.active).toBe(false)
    expect(c.customIssue).toMatch(/peça base do personalizado “Camiseta Leão” saiu do catálogo/)
  })
  it('locais: preço novo atualiza custo; local desativado tira do ar com aviso; não volta sozinho', () => {
    const p = { title: 'Camiseta Leão', active: true, costCents: 4290, priceCents: 7990, manualPriceCents: null, accountCostCents: null, customIssue: null,
      catalogProduct: { costCents: 3000, available: true, removedAt: null },
      artworks: [{ id: 'art1', placementId: 'pl-peito', placementName: 'Peito 24x30', placementPriceCents: 590 }, { id: 'art2', placementId: 'pl-costas', placementName: 'Costas', placementPriceCents: 700 }] }
    const pl = (list: { id: string; price: number }[]) => new Map(list.map((x) => [x.id, { id: x.id, name: x.id, priceCents: Math.round(x.price * 100), categoryIds: [] }]))
    const a = customProductUpdate(p, pl([{ id: 'pl-peito', price: 6.5 }, { id: 'pl-costas', price: 7 }]), DEFAULT_PRICING)
    expect(a.data).toMatchObject({ costCents: 3000 + 650 + 700, customIssue: null })
    expect(a.data.active).toBeUndefined()
    expect(a.artworkPrices).toEqual([{ id: 'art1', placementPriceCents: 650 }])
    const b = customProductUpdate(p, pl([{ id: 'pl-peito', price: 5.9 }]), DEFAULT_PRICING)
    expect(b.data).toMatchObject({ active: false, customIssue: expect.stringMatching(/“Costas”.*desativado/) })
    const back = customProductUpdate({ ...p, active: false, customIssue: 'x' }, pl([{ id: 'pl-peito', price: 5.9 }, { id: 'pl-costas', price: 7 }]), DEFAULT_PRICING)
    expect(back.data.active).toBeUndefined()
  })
  it('clonar um personalizado leva as estampas; Criar personalizado marca isCustom', () => {
    const { db } = seedCustom()
    const src = db.products.find((p) => p.id === 'prodcustom0001')!
    const data = cloneProductData({ ...src, images: [], variants: [], artworks: src.artworks.map((a: Record<string, unknown>) => ({ ...a, url: '/media/x.png', width: 1, height: 1, hasAlpha: true, position: 0 })) } as never)
    expect(data.isCustom).toBe(true)
    expect((data.artworks as { create: unknown[] }).create).toHaveLength(2)
    const fromBase = cloneProductData({ ...db.products[0], images: [], variants: [] } as never, { custom: true })
    expect(fromBase).toMatchObject({ isCustom: true, title: 'Vestido (personalizado)', supplierRef: null, catalogProductId: 'cat0000000001' })
  })
})
