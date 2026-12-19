// Catálogo compartilhado: diferença com o site e propagação para as lojas; e a regressão do fuso na fila.
import { describe, expect, it } from 'vitest'
import { contentHashOf, diffCatalog, imagesKeyOf, isAvailable, storeProductPatch, type CatalogRow } from '@/lib/dropsystem/catalog-diff'
import { mapProduct } from '@/lib/dropsystem/mapping'
import { claimNext } from '@/lib/jobs'
import type { PrismaClient } from '@prisma/client'

const raw = (id: string, over: Record<string, unknown> = {}) => mapProduct({ id, name: `Produto ${id}`, sku: `SKU-${id}`, price: 20, platform_margin: 1, colors: ['Preto'], sizes: ['M'], cover_image_url: `https://cdn/${id}.jpg`, ...over })
const row = (m: ReturnType<typeof raw>, over: Partial<CatalogRow> = {}): CatalogRow => ({
  externalId: m.supplierRef, contentHash: contentHashOf(m), imagesKey: imagesKeyOf(m), removedAt: null, costCents: m.costCents, stock: m.stock, title: m.title, available: isAvailable(m), ...over,
})

describe('diferença do catálogo', () => {
  it('novo, igual, alterado (custo/fotos), removido e de volta', () => {
    const a = raw('a'), b = raw('b'), c = raw('c'), d = raw('d'), e = raw('e')
    const existing = [row(a), row(b), row(c), row(d, { removedAt: new Date() }), row(e)]
    const incoming = [a, raw('b', { price: 25 }), raw('c', { cover_image_url: 'https://cdn/novo.jpg' }), d, raw('f')]
    const r = diffCatalog(existing, incoming)
    expect(r.created.map((m) => m.supplierRef)).toEqual(['f'])
    expect(r.unchanged).toBe(1)
    expect(r.updated.map((u) => [u.m.supplierRef, u.fields])).toEqual([['b', ['custo']], ['c', ['fotos']]])
    expect(r.updated[1].imagesChanged).toBe(true)
    expect(r.restored.map((m) => m.supplierRef)).toEqual(['d'])
    expect(r.removed.map((x) => x.externalId)).toEqual(['e'])
  })
  it('estoque zerado vira indisponível', () => {
    const a = raw('a', { stock: 5 })
    const r = diffCatalog([row(a)], [raw('a', { stock: 0 })])
    expect(r.updated[0].fields).toEqual(['estoque', 'disponibilidade'])
    expect(isAvailable(raw('a', { stock: 0 }))).toBe(false)
    expect(isAvailable(raw('a'))).toBe(true) // sem informação de estoque = sob encomenda
  })
  it('lista vazia do site (falha) não remove nada', () => {
    expect(diffCatalog([row(raw('a'))], []).removed).toEqual([])
  })
})

describe('propagação para a loja', () => {
  const rule = { markupPercent: 100, rounding: 'END_90' as const, minPriceCents: 2990 }
  const base = { manualPriceCents: null, priceCents: 4290, accountCostCents: null, titleEdited: false, descriptionEdited: false, active: true }
  const item = { title: 'Novo nome', description: 'Nova', costCents: 2500, stock: 3, available: true, removed: false, weightGrams: 200 }
  it('custo novo recalcula o preço pela regra e atualiza título/estoque', () => {
    expect(storeProductPatch(base, item, rule)).toMatchObject({ costCents: 2500, priceCents: 5090, stock: 3, title: 'Novo nome', description: 'Nova', supplierRemovedAt: null })
  })
  it('nunca mexe no preço manual nem no título/descrição editados', () => {
    const p = storeProductPatch({ ...base, manualPriceCents: 9990, titleEdited: true, descriptionEdited: true }, item, rule)
    expect(p.priceCents).toBe(9990)
    expect(p).not.toHaveProperty('title')
    expect(p).not.toHaveProperty('description')
  })
  it('custo da conta da loja vence o do catálogo', () => {
    expect(storeProductPatch({ ...base, accountCostCents: 2000 }, item, rule)).toMatchObject({ costCents: 2000, priceCents: 4090 })
  })
  it('removido ou sem estoque sai do ar; quando volta não reativa sozinho', () => {
    const off = storeProductPatch(base, { ...item, available: false }, rule)
    expect(off.active).toBe(false)
    expect(off.supplierRemovedAt).toBeInstanceOf(Date)
    const back = storeProductPatch({ ...base, active: false }, item, rule)
    expect(back).not.toHaveProperty('active')
  })
})

describe('fila de tarefas: fuso explícito (regressão)', () => {
  it('compara e grava datas convertendo o parâmetro para UTC (independe do TimeZone da sessão)', async () => {
    let sql = ''
    const fake = { $queryRaw: async (strings: TemplateStringsArray) => { sql = strings.join('?'); return [] } } as unknown as PrismaClient
    await claimNext(fake, 'w1', new Date('2026-12-02T20:00:00Z'))
    expect(sql).toContain(`"runAt" <= (?::timestamptz AT TIME ZONE 'UTC')`)
    expect(sql).toContain(`"lockedAt" = (?::timestamptz AT TIME ZONE 'UTC')`)
    expect(sql).not.toMatch(/now\(\)|CURRENT_TIMESTAMP/i)
  })
})
