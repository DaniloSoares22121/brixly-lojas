// Mercado Livre: conta do estoque nos dois lados, leitura dos anúncios e o PUT que não pode apagar variações.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { exchangeCode, MlClient, MlError, newOAuthRequest } from '@/lib/mercadolivre/client'
import { groupItems, planStock, priceOf, uniqueName, unitsOf, withoutCatalogTwins, type MlItem } from '@/lib/mercadolivre/mapping'
import {
  askableFields, buildAttributes, classicBody, familyBody, matchVariations, missingAttrIds, mlPrice, modeHint, pickChart, picturesFor, unitAttrs, unitsFor,
  type MlCategoryAttr, type MlChart, type PubUnit,
} from '@/lib/mercadolivre/publish-plan'

const item = (over: Partial<MlItem> = {}): MlItem => ({ id: 'MLB1', title: 'Camiseta', price: 49.9, status: 'active', available_quantity: 5, ...over })
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

describe('estoque nos dois lados', () => {
  const plan = (base: number, local: number, remote: number, pushing: number | null = null) => planStock({ base, local, remote, pushing })
  it('nada mudou', () => expect(plan(10, 10, 10)).toEqual({ local: 10, base: 10, push: null }))
  it('vendeu no ML: baixa na loja, não manda nada', () => expect(plan(10, 10, 8)).toEqual({ local: 8, base: 8, push: null }))
  it('vendeu na loja: manda para o ML', () => expect(plan(10, 9, 10)).toEqual({ local: 9, base: 10, push: 9 }))
  it('vendeu nos dois ao mesmo tempo: desconta as duas vendas', () => expect(plan(10, 9, 8)).toEqual({ local: 7, base: 8, push: 7 }))
  it('nunca fica negativo', () => expect(plan(1, 0, 0)).toEqual({ local: 0, base: 0, push: null }))
  it('o envio chegou mas o worker caiu antes de anotar: não desconta de novo', () => expect(plan(10, 9, 9, 9)).toEqual({ local: 9, base: 9, push: null }))
  it('Full (não dá para enviar): a venda da loja continua descontada nas próximas voltas', () => {
    const a = plan(10, 9, 10)
    expect(plan(a.base, a.local, 10).local).toBe(9)
    expect(plan(a.base, a.local, 9).local).toBe(8)
  })
})

describe('leitura do anúncio', () => {
  it('variações com cor, tamanho, SKU e preço', () => {
    const u = unitsOf(item({ variations: [{ id: 11, price: 59.9, available_quantity: 3, attribute_combinations: [{ id: 'COLOR', value_name: 'Azul' }, { id: 'SIZE', value_name: 'M' }], attributes: [{ id: 'SELLER_SKU', value_name: 'CAM-AZ-M' }] }] }))
    expect(u).toMatchObject([{ variationId: '11', name: 'Azul / M', color: 'Azul', size: 'M', sku: 'CAM-AZ-M', priceCents: 5990, stock: 3, live: true, canPush: true }])
  })
  it('pausado sem estoque continua na loja (esgotado); pausado pelo vendedor sai', () => {
    expect(unitsOf(item({ status: 'paused', sub_status: ['out_of_stock'] }))[0].live).toBe(true)
    expect(unitsOf(item({ status: 'paused', sub_status: [] }))[0]).toMatchObject({ live: false, canPush: false })
  })
  it('Full não aceita estoque', () => expect(unitsOf(item({ shipping: { logistic_type: 'fulfillment' } }))[0]).toMatchObject({ live: true, canPush: false }))
  it('família vira um grupo só; anúncio de catálogo do mesmo produto sai', () => {
    expect([...groupItems([item({ id: 'A', family_id: 7 }), item({ id: 'B', family_id: 7 }), item({ id: 'C' })]).values()].map((g) => g.length)).toEqual([2, 1])
    const twins = [item({ id: 'A' }), item({ id: 'B', catalog_listing: true, item_relations: [{ id: 'A' }] }), item({ id: 'C', catalog_listing: true, item_relations: [{ id: 'fora' }] })]
    expect(withoutCatalogTwins(twins).map((i) => i.id)).toEqual(['A', 'C'])
  })
  it('menor preço e nome sem repetir', () => {
    expect(priceOf([{ priceCents: 5990 }, { priceCents: 4990 }, { priceCents: 0 }])).toBe(4990)
    const taken = new Set<string>()
    expect([uniqueName('Azul', taken), uniqueName('Azul', taken), uniqueName(null, taken)]).toEqual(['Azul', 'Azul (2)', 'Opção'])
  })
})

describe('API', () => {
  afterEach(() => vi.unstubAllEnvs())
  it('estoque de uma variação manda o id de TODAS (a que falta seria apagada pelo ML)', async () => {
    let sent: { method?: string; body?: unknown } = {}
    const api = new MlClient(async () => 't', (async (_u: string, init: RequestInit) => { sent = { method: init.method, body: JSON.parse(String(init.body)) }; return json({}) }) as unknown as typeof fetch)
    await api.setStock(item({ variations: [{ id: 1, available_quantity: 5 }, { id: 2, available_quantity: 6 }] }), new Map([['2', 4]]))
    expect(sent).toEqual({ method: 'PUT', body: { variations: [{ id: 1 }, { id: 2, available_quantity: 4 }] } })
  })
  it('só baixa foto dos servidores do Mercado Livre', async () => {
    const api = new MlClient(async () => 't', (async () => new Response('x')) as unknown as typeof fetch)
    await expect(api.picture('https://http2.mlstatic.com/a.jpg')).resolves.toBeInstanceOf(Buffer)
    for (const u of ['http://http2.mlstatic.com/a.jpg', 'https://mlstatic.com.evil.com/a.jpg', 'http://169.254.169.254/x']) await expect(api.picture(u)).rejects.toThrow(MlError)
  })
  it('autorização com state e PKCE; erro nunca leva o corpo da resposta', async () => {
    vi.stubEnv('ML_CLIENT_ID', '123'); vi.stubEnv('ML_CLIENT_SECRET', 'segredo')
    const r = newOAuthRequest('https://x/api/ml/retorno')
    const q = new URL(r.url).searchParams
    expect([q.get('client_id'), q.get('state'), q.get('code_challenge_method')]).toEqual(['123', r.state, 'S256'])
    expect(r.url).not.toContain(r.verifier)
    const f = (async () => json({ error: 'invalid_grant', message: 'refresh TG-VAZOU' }, 400)) as unknown as typeof fetch
    const e = (await exchangeCode('c', 'v', 'https://x', f).catch((x: MlError) => x)) as MlError
    expect(e.reconnect).toBe(true)
    expect(e.message).not.toContain('VAZOU')
  })
})

describe('publicar da loja no Mercado Livre', () => {
  const cat = (over: Partial<MlCategoryAttr>[]): MlCategoryAttr[] => over.map((o) => ({ id: 'X', name: 'X', ...o }))
  const attrs = cat([
    { id: 'BRAND', tags: { required: true } }, { id: 'MODEL', tags: { required: true } }, { id: 'GTIN', tags: { conditional_required: true } },
    { id: 'EMPTY_GTIN_REASON', values: [{ id: '1', name: 'Outro motivo' }, { id: '2', name: 'O produto não tem código cadastrado' }] },
    { id: 'COLOR', tags: { allow_variations: true } }, { id: 'SIZE', tags: { allow_variations: true } },
    { id: 'GENDER', name: 'Gênero', value_type: 'list', tags: { required: true }, values: [{ id: 'g1', name: 'Feminino' }] },
    { id: 'SLEEVE', name: 'Manga', tags: { required: true, read_only: true } },
    { id: 'SIZE_GRID_ID', tags: { required: true } },
  ])
  const unit = (over: Partial<PubUnit> = {}): PubUnit => ({ variantId: 'v1', sku: 'SKU-1', color: 'Preto', size: 'M', name: 'Preto / M', priceCents: 10000, qty: 3, tracked: true, ...over })

  it('preço com acréscimo, em reais', () => {
    expect(mlPrice(10000, 15)).toBe(115)
    expect(mlPrice(4990, 12)).toBe(55.89)
    expect(mlPrice(4990, 0)).toBe(49.9)
  })
  it('opções: só as ativas; sem controle de estoque usa a quantidade combinada', () => {
    const u = unitsFor({ sku: null, priceCents: 5000, stock: null, variants: [
      { id: 'a', name: 'P', color: null, size: 'P', sku: 'A', priceCents: null, stock: 2, active: true },
      { id: 'b', name: 'M', color: null, size: 'M', sku: 'B', priceCents: 6000, stock: null, active: true },
      { id: 'c', name: 'G', color: null, size: 'G', sku: 'C', priceCents: null, stock: 9, active: false },
    ] }, 10)
    expect(u.map((x) => [x.variantId, x.priceCents, x.qty, x.tracked])).toEqual([['a', 5000, 2, true], ['b', 6000, 10, false]])
    expect(unitsFor({ sku: 'S', priceCents: 100, stock: 4, variants: [] }, 10)).toEqual([expect.objectContaining({ variantId: null, sku: 'S', qty: 4 })])
  })
  it('ficha técnica: marca, modelo e "sem código" vão sozinhos; o resto obrigatório é perguntado', () => {
    const b = buildAttributes(attrs, { brand: 'Vila Aurora', model: 'Camiseta Básica', answers: {}, units: [unit()] })
    expect(b.common).toEqual([{ id: 'BRAND', value_name: 'Vila Aurora' }, { id: 'MODEL', value_name: 'Camiseta Básica' }, { id: 'EMPTY_GTIN_REASON', value_id: '2', value_name: 'O produto não tem código cadastrado' }])
    expect(b.missing.map((m) => m.id)).toEqual(['GENDER'])
    expect(b.missing[0]).toMatchObject({ kind: 'select', values: [{ id: 'g1', name: 'Feminino' }] })
    expect(b).toMatchObject({ usesColor: true, usesSize: true, needsChart: true })
    const ok = buildAttributes(attrs, { brand: 'X', model: 'Y', answers: { GENDER: { id: 'g1', name: 'Feminino' }, GTIN: { name: '7891234567895' } }, units: [unit()] })
    expect(ok.missing).toEqual([])
    expect(ok.common).toContainEqual({ id: 'GENDER', value_id: 'g1', value_name: 'Feminino' })
    expect(ok.common).toContainEqual({ id: 'GTIN', value_name: '7891234567895' })
    expect(ok.common.some((a) => a.id === 'EMPTY_GTIN_REASON')).toBe(false)
  })
  it('cor obrigatória e produto sem cor: pergunta uma vez para o produto todo', () => {
    const a = cat([{ id: 'COLOR', name: 'Cor', tags: { required: true } }])
    expect(askableFields(a, [unit({ color: null })]).map((f) => f.id)).toEqual(['COLOR'])
    expect(askableFields(a, [unit()])).toEqual([])
  })
  it('tabela de medidas: escolhe a que tem todos os tamanhos e usa o nome da linha', () => {
    const charts: MlChart[] = [
      { id: 1, rows: [{ id: '1:1', attributes: [{ id: 'SIZE', values: [{ name: 'P' }] }] }] },
      { id: 2, rows: [{ id: '2:1', attributes: [{ id: 'SIZE', values: [{ name: 'P' }] }] }, { id: '2:2', attributes: [{ id: 'SIZE', values: [{ name: 'm' }] }] }] },
    ]
    const c = pickChart(charts, ['P', 'M'])!
    expect(c.chartId).toBe('2')
    const ua = unitAttrs(unit({ size: 'M' }), { usesColor: true, usesSize: true, answers: {}, rows: c.rows })
    expect(ua).toEqual({ combos: [{ id: 'COLOR', value_name: 'Preto' }, { id: 'SIZE', value_name: 'm' }], extra: [{ id: 'SELLER_SKU', value_name: 'SKU-1' }, { id: 'SIZE_GRID_ROW_ID', value_name: '2:2' }] })
    expect(pickChart(charts, ['GG'])).toBeNull()
  })
  it('anúncio clássico com variações x User Products (family_name, sem title)', () => {
    const base = { categoryId: 'MLB31447', listingType: 'gold_special', common: [{ id: 'BRAND', value_name: 'X' }], pct: 10, chartId: '9' }
    const a = { combos: [{ id: 'SIZE', value_name: 'M' }], extra: [] }
    const classic = classicBody({ ...base, title: 'Camiseta', pictures: ['p1'], units: [{ u: unit(), a, pictures: ['p1'] }, { u: unit({ variantId: 'v2', priceCents: 12000 }), a: { combos: [{ id: 'SIZE', value_name: 'G' }], extra: [] }, pictures: ['p1'] }] })
    expect(classic).toMatchObject({ title: 'Camiseta', price: 132, currency_id: 'BRL', listing_type_id: 'gold_special', attributes: [{ id: 'BRAND', value_name: 'X' }, { id: 'SIZE_GRID_ID', value_name: '9' }] })
    expect((classic as { variations?: unknown }).variations).toEqual([
      { attribute_combinations: [{ id: 'SIZE', value_name: 'M' }], price: 110, available_quantity: 3, picture_ids: ['p1'], attributes: [] },
      { attribute_combinations: [{ id: 'SIZE', value_name: 'G' }], price: 132, available_quantity: 3, picture_ids: ['p1'], attributes: [] },
    ])
    const fam = familyBody({ ...base, familyName: 'Camiseta', u: unit(), a, pictures: ['p1'] })
    expect(fam).not.toHaveProperty('title')
    expect(fam).not.toHaveProperty('variations')
    expect(fam).toMatchObject({ family_name: 'Camiseta', price: 110, available_quantity: 3, pictures: [{ id: 'p1' }] })
    expect(fam.attributes).toEqual([{ id: 'BRAND', value_name: 'X' }, { id: 'SIZE', value_name: 'M' }, { id: 'SIZE_GRID_ID', value_name: '9' }])
    const simple = classicBody({ ...base, chartId: null, title: 'Caneca', pictures: ['p1'], units: [{ u: unit({ variantId: null, color: null, size: null }), a: { combos: [], extra: [{ id: 'SELLER_SKU', value_name: 'C1' }] }, pictures: ['p1'] }] })
    expect(simple).toMatchObject({ price: 110, available_quantity: 3, attributes: [{ id: 'BRAND', value_name: 'X' }, { id: 'SELLER_SKU', value_name: 'C1' }] })
    expect(simple).not.toHaveProperty('variations')
  })
  it('variação criada pelo ML volta para a opção certa mesmo fora de ordem', () => {
    const created = { variations: [{ id: 22, attribute_combinations: [{ id: 'SIZE', value_name: 'G' }] }, { id: 11, attribute_combinations: [{ id: 'SIZE', value_name: 'M' }] }] }
    expect(matchVariations(created, [[{ id: 'SIZE', value_name: 'M' }], [{ id: 'SIZE', value_name: 'G' }]])).toEqual(['11', '22'])
  })
  it('fotos da opção: mockups da cor dela + fotos gerais', () => {
    const imgs = [{ id: 'a', mockupKey: 'Preto:frente' }, { id: 'b', mockupKey: 'Branco:frente' }, { id: 'c', mockupKey: null }]
    expect(picturesFor('preto', imgs)).toEqual(['a', 'c'])
    expect(picturesFor(null, imgs)).toEqual(['c'])
    expect(picturesFor('Azul', [{ id: 'b', mockupKey: 'Branco:frente' }])).toEqual(['b'])
  })
  it('lê o erro do ML: jeito de anunciar e atributos que faltam', () => {
    expect(modeHint([{ code: 'body.required_fields', message: 'The body does not contains some or none of the following properties [family_name]' }])).toBe('family')
    expect(modeHint([{ code: 'body.invalid_fields', message: 'The fields [title] are invalid for requested call.' }])).toBe('family')
    expect(modeHint([{ code: 'item.price.invalid', message: 'x' }])).toBeNull()
    expect(missingAttrIds([{ code: 'item.attribute.missing_required', message: 'The attributes [GENDER, MATERIAL] are required for category MLB31447.' }])).toEqual(['GENDER', 'MATERIAL'])
  })
  it('erro da API de anúncios mostra o motivo do ML (avisos ficam de fora)', async () => {
    const f = (async () => json({ message: 'Validation error', error: 'validation_error', cause: [{ code: 'item.title.length', message: 'Title too long', type: 'error' }, { code: 'w', message: 'aviso', type: 'warning' }] }, 400)) as unknown as typeof fetch
    const e = (await new MlClient(async () => 't', f).createItem({}).catch((x: MlError) => x)) as MlError
    expect(e.message).toBe('O Mercado Livre recusou: Title too long')
    expect(e.causes).toEqual([{ code: 'item.title.length', message: 'Title too long', type: 'error' }])
  })
})
