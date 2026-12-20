// Financio na loja: código de ligação, vendas do ML por envio e o pedido de marketplace no Drop System.
import { afterEach, describe, expect, it } from 'vitest'
import { normalizeCode, serverSecretOk, whatsappLink } from '@/lib/agent/link'
import { groupSales, saleTitle } from '@/lib/mercadolivre/orders'
import { classifyItems } from '@/lib/dropsystem/marketplace'
import { buildMarketplaceDraft, OrderNotReady } from '@/lib/dropsystem/mapping'
import type { MlOrderRaw } from '@/lib/mercadolivre/client'

describe('código de ligação', () => {
  it('acha o código no meio da mensagem e normaliza', () => {
    expect(normalizeCode('Oi, Financio! Quero ligar minha loja: loja-abcd-efgh')).toBe('LOJA-ABCD-EFGH')
    expect(normalizeCode('LOJA-ABCD-EFG')).toBeNull()
    expect(normalizeCode('123456')).toBeNull()
  })
  it('não tem números (o Financio já usa códigos de 6 dígitos)', () => expect(/\d/.test('LOJA-ABCD-EFGH')).toBe(false))
  it('link do WhatsApp leva o código escrito', () => {
    process.env.FINANCIO_WHATSAPP = '+55 (62) 99999-0000'
    expect(whatsappLink('LOJA-ABCD-EFGH')).toBe('https://wa.me/5562999990000?text=Oi%2C%20Financio!%20Quero%20ligar%20minha%20loja%3A%20LOJA-ABCD-EFGH')
  })
  describe('segredo do servidor', () => {
    afterEach(() => { delete process.env.FINANCIO_API_SECRET })
    it('curto demais nunca vale', () => { process.env.FINANCIO_API_SECRET = 'abc'; expect(serverSecretOk('abc')).toBe(false) })
    it('confere exato', () => {
      process.env.FINANCIO_API_SECRET = 'x'.repeat(40)
      expect(serverSecretOk('x'.repeat(40))).toBe(true)
      expect(serverSecretOk('x'.repeat(39) + 'y')).toBe(false)
      expect(serverSecretOk(null)).toBe(false)
    })
  })
})

const order = (over: Partial<MlOrderRaw> = {}): MlOrderRaw => ({
  id: 1, status: 'paid', date_closed: '2026-12-18T10:00:00.000-03:00', total_amount: 99.8, buyer: { nickname: 'COMPRADOR1' }, shipping: { id: 900 },
  order_items: [{ item: { id: 'MLB1', title: 'Camiseta Preta M', seller_sku: 'DS-1', variation_id: 55 }, quantity: 2, unit_price: 49.9 }], ...over,
})

describe('vendas do ML por envio', () => {
  it('carrinho com dois pedidos no mesmo envio vira uma venda só', () => {
    const g = groupSales([order(), order({ id: 2, total_amount: 30, order_items: [{ item: { id: 'MLB2', title: 'Boné' }, quantity: 1, unit_price: 30 }] })])
    expect(g).toHaveLength(1)
    expect(g[0]).toMatchObject({ shipmentId: '900', mlOrderIds: ['1', '2'], totalCents: 12980, paid: true, cancelled: false, buyer: 'COMPRADOR1' })
    expect(g[0].items.map((i) => [i.mlItemId, i.mlVariationId, i.quantity, i.unitPriceCents])).toEqual([['MLB1', '55', 2, 4990], ['MLB2', '', 1, 3000]])
    expect(saleTitle(g[0].items)).toBe('2x Camiseta Preta M + 1x Boné')
  })
  it('sem envio (retirada) usa o id do pedido', () => expect(groupSales([order({ shipping: { id: null } })])[0].shipmentId).toBe('o1'))
  it('pedido repetido na lista não soma duas vezes', () => expect(groupSales([order(), order()])[0].totalCents).toBe(9980))
  it('cancelado não é venda paga', () => {
    const [g] = groupSales([order({ status: 'cancelled' })])
    expect(g).toMatchObject({ paid: false, cancelled: true, totalCents: 0, items: [] })
  })
  it('esperando pagamento não entra', () => expect(groupSales([order({ status: 'payment_required' })])[0]).toMatchObject({ paid: false, cancelled: false }))
})

describe('vai sozinho para o Drop System?', () => {
  it('tudo do fornecedor', () => expect(classifyItems([{ productId: 'a', supplierRef: 'x' }, { productId: 'b', supplierRef: 'y' }])).toBe('drop'))
  it('nada do fornecedor', () => expect(classifyItems([{ productId: 'a', supplierRef: null }])).toBe('not_drop'))
  it('anúncio sem produto ligado', () => expect(classifyItems([{ productId: null, supplierRef: null }, { productId: 'b', supplierRef: 'y' }])).toBe('unmapped'))
  it('mistura na mesma caixa', () => expect(classifyItems([{ productId: 'a', supplierRef: null }, { productId: 'b', supplierRef: 'y' }])).toBe('mixed'))
})

describe('pedido de marketplace no Drop System', () => {
  const items = [{ supplierRef: 'cat-1', sku: 'DS-1', title: 'Camiseta', color: 'Preto', size: 'M', quantity: 2, unitPriceCents: 4990, unitCostCents: null, artworks: [] }]
  const prices = new Map([['cat-1', { priceCents: 2500, name: 'Camiseta Básica' }]])
  it('sem etiqueta ainda: label_pending, sem frete, valor = peças a preço de hoje', () => {
    const r = buildMarketplaceDraft({ items }, prices, new Map(), null)
    expect(r.amountCents).toBe(5000)
    expect(r.draft).toMatchObject({ marketplace: 'mercado_livre', shipping_mode: 'label_pending', shipping_label_url: null, shipping: null, total_value: 50 })
    expect(r.draft.items[0]).toMatchObject({ category_id: 'cat-1', category_name: 'Camiseta Básica', product_color: 'Preto', product_size: 'M', quantity: 2, sale_value: 25, artwork_fee: 0 })
  })
  it('com etiqueta: modo label', () => expect(buildMarketplaceDraft({ items }, prices, new Map(), 'u/ml-900.pdf').draft).toMatchObject({ shipping_mode: 'label', shipping_label_url: 'u/ml-900.pdf' }))
  it('estampa soma o local de hoje e precisa ter subido', () => {
    const arts = [{ ...items[0], artworks: [{ placementId: 'p1', name: 'Peito', priceCents: 500, path: 'a.png', notes: null, remotePath: 'u/ml-900/0-0.png' }] }]
    const r = buildMarketplaceDraft({ items: arts }, prices, new Map([['p1', { name: 'Peito 24x30', priceCents: 700 }]]), null)
    expect(r.amountCents).toBe(6400)
    expect(r.draft.items[0]).toMatchObject({ sale_value: 32, artwork_fee: 7, artwork_url: 'u/ml-900/0-0.png' })
    expect(() => buildMarketplaceDraft({ items: [{ ...arts[0], artworks: [{ ...arts[0].artworks[0], remotePath: null }] }] }, prices, new Map([['p1', { name: 'Peito', priceCents: 700 }]]), null)).toThrow(OrderNotReady)
  })
  it('peça que saiu do catálogo não vai', () => expect(() => buildMarketplaceDraft({ items }, new Map(), new Map(), null)).toThrow(/Não está mais à venda/))
})
