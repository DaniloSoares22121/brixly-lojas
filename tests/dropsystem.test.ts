// Drop System com HTTP falso. Os produtos de exemplo seguem o formato real do catálogo (financio-integracoes).
import { describe, expect, it } from 'vitest'
import { DROP_ANON_KEY, DROP_SUPABASE, DropSystemClient, parseCreatedOrder, type DropProduct, type FetchLike } from '@/lib/dropsystem/client'
import { shippingRefusal } from '@/lib/dropsystem/orders'
import { buildOrderDraft, cleanText, costCentsOf, imageSources, mapProduct, mapSupplierStatus, OrderNotReady, variantsOf } from '@/lib/dropsystem/mapping'

const body: DropProduct = {
  id: 'prod-uuid-1', name: 'Boby Infantil - Estampado', sku: 'VES-0001', price: 15.4, platform_margin: 1.5, product_kind: 'customizable', department: 'vestuario',
  colors: ['Branco', 'Preto'], sizes: ['P', 'M'], material: 'Tecido 100% algodão', weight_grams: 200,
  description: '**BODY INFANTIL** <p>100% algodão</p>', cover_image_url: 'https://cdn/capa.jpg',
  media_gallery: [{ type: 'image', url: 'pm:prod/1.jpg' }, { type: 'video', url: 'pm:prod/v.mp4' }, { type: 'image', url: 'https://cdn/2.jpg' }, { type: 'image', url: 'https://cdn/capa.jpg' }],
  parent_id: 'cat-1', level: 2,
}

describe('mapeamento de produto', () => {
  it('custo = price do Drop System (a margem da plataforma já está dentro dele)', () => {
    expect(costCentsOf(body)).toBe(1540)
    expect(costCentsOf({ id: 'x', price: null })).toBeNull()
    expect(costCentsOf({ id: 'x', price: '78', platform_margin: 0 })).toBe(7800)
  })
  it('variações = cores × tamanhos com SKU', () => {
    const v = variantsOf(body)
    expect(v.map((x) => x.name)).toEqual(['Branco / P', 'Branco / M', 'Preto / P', 'Preto / M'])
    expect(v[3].sku).toBe('VES-0001-PRETO-M')
    expect(variantsOf({ id: 'x', colors: ['Preto'], sizes: [] }).map((x) => x.name)).toEqual(['Preto'])
    expect(variantsOf({ id: 'x' })).toEqual([])
  })
  it('fotos: capa, galeria privada (pm:), pública; sem vídeo e sem repetir', () => {
    expect(imageSources(body)).toEqual([
      { key: 'url:https://cdn/capa.jpg', kind: 'public', url: 'https://cdn/capa.jpg' },
      { key: 'pm:prod/1.jpg', kind: 'private', path: 'prod/1.jpg' },
      { key: 'url:https://cdn/2.jpg', kind: 'public', url: 'https://cdn/2.jpg' },
    ])
  })
  it('produto completo, com categoria do pai (level 1) ou do departamento', () => {
    const cats = new Map([['cat-1', { id: 'cat-1', name: 'Bebês', level: 1 }]])
    const m = mapProduct(body, cats)
    expect(m).toMatchObject({ supplierRef: 'prod-uuid-1', sku: 'VES-0001', title: 'Boby Infantil - Estampado', costCents: 1540, weightGrams: 200, stock: null, categoryRef: 'cat:cat-1', categoryName: 'Bebês' })
    expect(m.description).toBe('BODY INFANTIL 100% algodão')
    expect(mapProduct({ ...body, parent_id: null }).categoryName).toBe('Vestuário')
    expect(mapProduct({ ...body, parent_id: null, department: 'calcados' }).categoryRef).toBe('dep:calcados')
  })
  it('texto limpo', () => {
    expect(cleanText('<b>Olá</b>   **mundo**')).toBe('Olá mundo')
  })
})

const order = {
  totalCents: 5990, customerName: 'Ana', customerPhone: '(11) 98765-4321', shipZipcode: '01310-100', shipStreet: 'Av. Paulista', shipNumber: '1000', shipComplement: null,
  shipDistrict: 'Bela Vista', shipCity: 'São Paulo', shipState: 'sp',
  items: [{ supplierRef: 'prod-uuid-1', sku: 'VES-0001-PRETO-M', title: 'Body', color: 'Preto', size: 'M', quantity: 2, unitPriceCents: 2995, unitCostCents: 1690 }],
}

describe('pedido para o fornecedor', () => {
  // preço ATUAL lá (price = 15,40; a platform_margin não entra no pedido), como o site deles monta
  const prices = new Map([['prod-uuid-1', { priceCents: 1540, name: 'Boby Infantil - Estampado' }]])
  it('monta o rascunho igual ao site do Drop System: preço atual deles + frete (senão dá 409 "Os preços mudaram")', () => {
    const { amountCents, draft } = buildOrderDraft(order, 1500, prices)
    expect(amountCents).toBe(1540 * 2 + 1500)
    expect(draft).toMatchObject({
      marketplace: 'outro', shipping_mode: 'freight', total_value: 45.8,
      shipping: { name: 'Ana', phone: '11987654321', zipcode: '01310100', address: 'Av. Paulista, 1000', state: 'SP', expected_cost: 15 },
      items: [{ category_id: 'prod-uuid-1', category_name: 'Boby Infantil - Estampado', product_color: 'Preto', product_size: 'M', quantity: 2, sale_value: 15.4, artwork_fee: 0 }],
    })
  })
  it('recusa endereço incompleto, item que não é do fornecedor ou que saiu do catálogo', () => {
    expect(() => buildOrderDraft({ ...order, shipZipcode: '123' }, 0, prices)).toThrow(OrderNotReady)
    expect(() => buildOrderDraft({ ...order, items: [{ ...order.items[0], supplierRef: null }] }, 0, prices)).toThrow(/fornecedor/)
    expect(() => buildOrderDraft(order, 0, new Map())).toThrow(/Não está mais à venda no Drop System: Body/)
  })
  it('status do fornecedor → andamento', () => {
    expect(mapSupplierStatus({ status: 'pending', payment_status: 'pending' }).fulfillment).toBe('SENT_TO_SUPPLIER')
    expect(mapSupplierStatus({ status: 'processing', tracking_code: 'AA123BR' }).fulfillment).toBe('SHIPPED')
    expect(mapSupplierStatus({ status: 'delivered' }).fulfillment).toBe('DELIVERED')
    expect(mapSupplierStatus({ status: 'canceled' }).fulfillment).toBeNull()
  })
  it('lê a resposta do create-pix-payment em formatos diferentes', () => {
    expect(parseCreatedOrder({ order_id: 'o1', order_number: 77, pix_code: '000201' })).toMatchObject({ orderId: 'o1', orderNumber: '77', pixCode: '000201' })
    expect(parseCreatedOrder({ order: { id: 'o2' }, payment: { qr_code: 'PIX' } })).toMatchObject({ orderId: 'o2', pixCode: 'PIX' })
    expect(parseCreatedOrder(null)).toMatchObject({ orderId: null, pixCode: null })
  })
})

describe('cliente HTTP do Drop System', () => {
  function fake(handler: (url: string, init: { method?: string; headers?: Record<string, string>; body?: string | Uint8Array }) => { status: number; body: unknown }) {
    const calls: { url: string; method?: string; headers?: Record<string, string>; body?: unknown }[] = []
    const f: FetchLike = async (url, init = {}) => {
      calls.push({ url, method: init.method, headers: init.headers, body: typeof init.body === "string" ? JSON.parse(init.body) : init.body })
      const r = handler(url, init)
      return { ok: r.status < 400, status: r.status, text: async () => JSON.stringify(r.body), arrayBuffer: async () => new ArrayBuffer(0) }
    }
    return { f, calls }
  }

  it('login com e-mail e senha e leitura do catálogo com o token', async () => {
    const { f, calls } = fake((url) => url.includes('/auth/v1/token')
      ? { status: 200, body: { access_token: 'jwt-1', expires_in: 3600, user: { id: 'u1', email: 'a@b.com' } } }
      : { status: 200, body: [body] })
    const c = new DropSystemClient({ email: 'a@b.com', password: 'segredo', fetch: f })
    const list = await c.listProducts()
    expect(list).toHaveLength(1)
    expect(calls[0]).toMatchObject({ url: `${DROP_SUPABASE}/auth/v1/token?grant_type=password`, method: 'POST', body: { email: 'a@b.com', password: 'segredo' } })
    expect(calls[0].headers?.apikey).toBe(DROP_ANON_KEY)
    expect(calls[1].url).toContain('/rest/v1/product_categories?active=eq.true&level=eq.2')
    expect(calls[1].headers?.authorization).toBe('Bearer jwt-1')
    expect(c.userId).toBe('u1')
  })

  it('senha errada vira mensagem clara', async () => {
    const { f } = fake(() => ({ status: 400, body: { error: 'invalid_grant' } }))
    await expect(new DropSystemClient({ email: 'a@b.com', password: 'x', fetch: f }).login()).rejects.toThrow('E-mail ou senha do Drop System incorretos.')
  })

  it('cria o pedido com chave de idempotência e Pix', async () => {
    const { f, calls } = fake((url) => url.includes('/auth/') ? { status: 200, body: { access_token: 't', user: { id: 'u' } } } : { status: 200, body: { order_id: 'ord-9', pix_code: '000201X' } })
    const r = await new DropSystemClient({ email: 'a', password: 'b', fetch: f }).createOrder({ amountCents: 4880, idempotencyKey: 'key-1', orderDraft: { x: 1 }, payer: { name: 'L', email: 'l@x', document: '123' } })
    expect(r.pixCode).toBe('000201X')
    expect(calls[1]).toMatchObject({ url: `${DROP_SUPABASE}/functions/v1/create-pix-payment`, body: { amount: 4880, idempotencyKey: 'key-1', payWith: 'pix', orderDraft: { x: 1 } } })
  })

  it('saldo da carteira: usa o id do PERFIL (não o do login), como o site', async () => {
    const { f, calls } = fake((url) => url.includes('/auth/') ? { status: 200, body: { access_token: 't', user: { id: 'user-1' } } }
      : url.includes('/profiles') ? { status: 200, body: [{ id: 'perfil-9' }] } : { status: 200, body: '87.50' })
    expect(await new DropSystemClient({ email: 'a', password: 'b', fetch: f }).walletBalance()).toBe(87.5)
    expect(calls[1].url).toContain('/rest/v1/profiles?user_id=eq.user-1')
    expect(calls[2]).toMatchObject({ url: `${DROP_SUPABASE}/rest/v1/rpc/get_wallet_balance`, body: { p_reseller_id: 'perfil-9' } })
  })

  it('preço atual: só produtos ativos, em centavos', async () => {
    const { f, calls } = fake((url) => url.includes('/auth/') ? { status: 200, body: { access_token: 't', user: { id: 'u' } } } : { status: 200, body: [{ id: 'aaaaaaaa-1', name: 'Body', price: '15.40' }] })
    const m = await new DropSystemClient({ email: 'a', password: 'b', fetch: f }).currentPrices(['aaaaaaaa-1', 'aaaaaaaa-1', 'x;drop'])
    expect([...m]).toEqual([['aaaaaaaa-1', { priceCents: 1540, name: 'Body' }]])
    expect(calls[1].url).toContain('/rest/v1/product_categories?active=eq.true&id=in.(aaaaaaaa-1)&select=id,name,price')
  })

  it('pago com saldo: payWith wallet e resposta paidWithWallet', async () => {
    const { f, calls } = fake((url) => url.includes('/auth/') ? { status: 200, body: { access_token: 't', user: { id: 'u' } } } : { status: 200, body: { paidWithWallet: true, orderNumber: 1234, orderId: 'o-1' } })
    const r = await new DropSystemClient({ email: 'a', password: 'b', fetch: f }).createOrder({ amountCents: 4880, idempotencyKey: 'k', orderDraft: {}, payer: { name: 'L', email: 'l@x', document: '1' }, payWith: 'wallet' })
    expect(r).toMatchObject({ paidWithWallet: true, orderNumber: '1234', orderId: 'o-1', pixCode: null })
    expect(calls[1].body).toMatchObject({ payWith: 'wallet' })
  })
})

describe('frete recusado', () => {
  it('CEP que não existe vira mensagem clara com o caminho para corrigir', () => {
    expect(shippingRefusal('69189681', 'Super Frete [400]: {"errors":{"correios.destination_postcode":["CEP de destino não encontrado."]}}'))
      .toBe('O CEP 69189-681 do pedido não existe nos Correios. Corrija o endereço de entrega (botão “Corrigir endereço”) e envie de novo.')
  })
  it('outro motivo aparece resumido', () => {
    expect(shippingRefusal('01310100', 'Super Frete [400]: {"message":"peso acima do limite"}')).toContain('(message : peso acima do limite)')
    expect(shippingRefusal('01310100')).toBe('O Drop System não conseguiu cotar o frete para o CEP 01310-100. Confira o endereço de entrega e tente de novo.')
  })
})
