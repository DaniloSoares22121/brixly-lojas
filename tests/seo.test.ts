import { describe, expect, it } from 'vitest'
import { clip, DESCRIPTION_MAX, effectiveSeo, parseKeywords, seoScore, suggestCategorySeo, suggestProductSeo, suggestStoreSeo, tidyTitle, TITLE_MAX } from '@/lib/seo'

describe('clip', () => {
  it('não corta texto curto', () => expect(clip('  Camiseta   preta ', 60)).toBe('Camiseta preta'))
  it('corta sem quebrar palavra e põe reticências', () => {
    const r = clip('Camiseta oversized de algodão penteado com caimento perfeito', 30)
    expect(r.length).toBeLessThanOrEqual(30)
    expect(r.endsWith('…')).toBe(true)
    expect(r).not.toMatch(/\s…$/)
  })
})

describe('tidyTitle', () => {
  it('arruma título todo em maiúsculas do fornecedor', () => expect(tidyTitle('CAMISETA OVERSIZED - LISA')).toBe('Camiseta Oversized - Lisa'))
  it('mantém título já escrito pelo lojista', () => expect(tidyTitle('Camiseta Básica UV')).toBe('Camiseta Básica UV'))
})

describe('parseKeywords', () => {
  it('separa por vírgula/linha, tira repetidas (sem acento) e # ', () => {
    expect(parseKeywords('camiseta, #Camiseta\ncamisetá; moletom,, ')).toEqual(['camiseta', 'moletom'])
  })
  it('no máximo 10', () => expect(parseKeywords(Array.from({ length: 15 }, (_, i) => `k${i}`).join(','))).toHaveLength(10))
})

describe('sugestões', () => {
  it('produto: título com a loja, descrição dentro do limite, palavras-chave úteis', () => {
    const s = suggestProductSeo({ title: 'CAMISETA OVERSIZED - LISA', description: '<p>Algodão 100% com caimento amplo. Lavar do avesso.</p>', categoryName: 'Camisetas', storeName: 'Vila Aurora', colors: ['Preta'] })
    expect(s.title).toBe('Camiseta Oversized - Lisa | Vila Aurora')
    expect(s.description.length).toBeLessThanOrEqual(DESCRIPTION_MAX)
    expect(s.description).toContain('Algodão 100% com caimento amplo.')
    const kw = parseKeywords(s.keywords)
    expect(kw[0]).toBe('camiseta oversized')
    expect(kw).toContain('camiseta preta')
    expect(kw).not.toContain('lisa')
  })
  it('produto com nome longo não passa de 60', () => {
    const s = suggestProductSeo({ title: 'Sapatilha Antiderrapante Infantil Homem Aranha Edição Especial Colecionador', storeName: 'Loja Muito Legal' })
    expect(s.title.length).toBeLessThanOrEqual(TITLE_MAX)
  })
  it('categoria e loja', () => {
    expect(suggestCategorySeo({ name: 'Moletons', storeName: 'Vila', count: 8 }).description).toContain('8 modelos de moletons')
    const st = suggestStoreSeo({ name: 'Vila Aurora', tagline: 'Moda com propósito', categories: ['Camisetas', 'Bonés'] })
    expect(st.title).toBe('Vila Aurora | Moda com propósito')
    expect(st.description).toContain('Camisetas, Bonés')
  })
})

describe('effectiveSeo', () => {
  it('salvo vence; vazio usa o automático', () => {
    const auto = { title: 'A', description: 'B', keywords: 'x, y' }
    expect(effectiveSeo({ seoTitle: 'Meu título', seoDescription: '  ', seoKeywords: null }, auto)).toEqual({ title: 'Meu título', description: 'B', keywords: ['x', 'y'] })
  })
})

describe('seoScore', () => {
  it('nota alta quando está tudo certo', () => {
    const r = seoScore({ title: 'Camiseta Oversized Preta | Vila Aurora', description: 'Camiseta oversized preta de algodão com caimento amplo. Entrega para todo o Brasil e pagamento no Pix.', keywords: ['camiseta oversized', 'camiseta preta', 'oversized'], images: 3, bodyLength: 400 })
    expect(r.score).toBe(100)
    expect(r.level).toBe('bom')
  })
  it('aponta o que falta', () => {
    const r = seoScore({ title: 'Produto', description: 'curta', keywords: ['camiseta'], images: 1 })
    expect(r.level).toBe('fraco')
    expect(r.checks.filter((c) => !c.ok).map((c) => c.label)).toContain('Título entre 25 e 60 letras')
  })
})
