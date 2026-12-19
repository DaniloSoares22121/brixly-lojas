// Aparência e listagem da vitrine (puras): cores, contraste, logo/SVG, links de banner, filtros e ordenação.
import { describe, expect, it } from 'vitest'
import sharp from 'sharp'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { bannerLinkOk, isLightBackground, logoSizeWarning, logoUploadProblem, lookVars, lookWarnings, normalizeHex, PALETTES, svgProblem } from '@/lib/storefront/appearance'
import { brandInkColor, brandTextColor, contrastRatio } from '@/lib/storefront/links'
import { filtersQuery, parseFilters, productOrder, productWhere, swatchColor } from '@/lib/storefront/filters'
import { MediaError } from '@/lib/media'

describe('cores', () => {
  it('valida e normaliza hex', () => {
    expect(normalizeHex('#ABC')).toBe('#aabbcc')
    expect(normalizeHex(' 1d4ed8 ')).toBe('#1d4ed8')
    expect(normalizeHex('#12345')).toBeNull()
    expect(normalizeHex('red')).toBeNull()
    expect(normalizeHex('#ggg000')).toBeNull()
    expect(normalizeHex('')).toBeNull()
  })
  it('texto sobre a cor sempre legível; cor clara vira tinta escura sobre branco', () => {
    expect(brandTextColor('#facc15')).toBe('#111111')
    expect(brandTextColor('#1d4ed8')).toBe('#ffffff')
    expect(contrastRatio(brandInkColor('#facc15'), '#ffffff')).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(brandInkColor('#fde68a'), '#ffffff')).toBeGreaterThanOrEqual(4.5)
  })
  it('todas as paletas prontas são legíveis', () => {
    for (const p of PALETTES) {
      expect(lookWarnings({ brandColor: p.main, accentColor: p.accent, bgColor: p.bg }), p.name).toEqual([])
      expect(contrastRatio(p.main, brandTextColor(p.main))).toBeGreaterThanOrEqual(4.5)
    }
  })
  it('fundo escuro recusado e combinações ruins avisadas', () => {
    expect(isLightBackground('#ffffff')).toBe(true)
    expect(isLightBackground('#faf8f5')).toBe(true)
    expect(isLightBackground('#334155')).toBe(false)
    expect(lookWarnings({ brandColor: '#f6f7f9', accentColor: '#16a34a', bgColor: '#f6f7f9' }).join(' ')).toMatch(/parecida com o fundo/)
    expect(lookWarnings({ brandColor: '#1d4ed8', accentColor: '#16a34a', bgColor: '#111111' }).join(' ')).toMatch(/fundo precisa ser claro/)
    expect(lookWarnings({ brandColor: '#777777', accentColor: '#16a34a', bgColor: '#ffffff' }).join(' ')).toMatch(/difícil de ler/)
  })
  it('variáveis CSS da vitrine: fundo escuro salvo por engano volta ao padrão claro; estilo e formato do card', () => {
    const v = lookVars({ brandColor: '#1d4ed8', accentColor: null, bgColor: '#000000', cornerStyle: 'SQUARE', cardShape: 'PORTRAIT' })
    expect(v['--fundo']).toBe('#f6f7f9')
    expect(v['--loja-fg']).toBe('#ffffff')
    expect(v['--raio']).toBe('0.125rem')
    expect(v['--card-ratio']).toBe('3 / 4')
    expect(lookVars({ brandColor: null, accentColor: null, bgColor: null, cornerStyle: 'ROUNDED', cardShape: 'SQUARE' })['--card-ratio']).toBe('1 / 1')
  })
})

describe('logo', () => {
  it('tipo e tamanho', () => {
    expect(logoUploadProblem('image/png', 1000)).toBeNull()
    expect(logoUploadProblem('image/svg+xml', 1000)).toBeNull()
    expect(logoUploadProblem('image/gif', 1000)).toMatch(/PNG, JPG, WebP ou SVG/)
    expect(logoUploadProblem('text/html', 1000)).toMatch(/PNG/)
    expect(logoUploadProblem('image/png', 0)).toMatch(/vazio/)
    expect(logoUploadProblem('image/png', 6 * 1024 * 1024)).toMatch(/5 MB/)
    expect(logoUploadProblem('image/svg+xml', 2 * 1024 * 1024)).toMatch(/1 MB/)
  })
  it('SVG perigoso é recusado; SVG limpo passa', () => {
    const ok = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><defs><linearGradient id="g"/></defs><rect width="10" height="10" fill="url(#g)"/><use href="#g"/></svg>'
    expect(svgProblem(ok)).toBeNull()
    expect(svgProblem('<svg><script>alert(1)</script></svg>')).toMatch(/script/)
    expect(svgProblem('<svg onload="alert(1)"></svg>')).toMatch(/eventos/)
    expect(svgProblem('<svg><a href="javascript:alert(1)">x</a></svg>')).toMatch(/script|fora/)
    expect(svgProblem('<svg><foreignObject><iframe/></foreignObject></svg>')).toMatch(/não permitido/)
    expect(svgProblem('<svg><image href="https://evil.example/x.png"/></svg>')).toMatch(/fora/)
    expect(svgProblem('<svg><rect style="fill:url(https://x/y)"/></svg>')).toMatch(/fora/)
    expect(svgProblem('<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]><svg>&x;</svg>')).toMatch(/não permitido/)
    expect(svgProblem('<html>oi</html>')).toMatch(/inválido/)
  })
  it('aviso de logo pequena', () => {
    expect(logoSizeWarning('principal', 120, 40)).toMatch(/pequena/)
    expect(logoSizeWarning('principal', 800, 200)).toBeNull()
    expect(logoSizeWarning('favicon', 64, 64)).toBeNull()
  })
  it('processa: SVG vira PNG/WebP; SVG com script nem chega a ser lido', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'brx-logo-'))
    process.env.MEDIA_DIR = dir
    try {
      const { processLogo } = await import('@/lib/storefront/logo')
      const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="100"><rect width="400" height="100" fill="#1d4ed8"/></svg>')
      const r = await processLogo('lojaA000000001', svg, 'image/svg+xml', 'principal')
      expect(r.url).toMatch(/^\/media\/lojaA000000001\/[a-f0-9]+\.webp$/)
      await expect(processLogo('lojaA000000001', Buffer.from('<svg onload="x()"></svg>'), 'image/svg+xml', 'principal')).rejects.toBeInstanceOf(MediaError)
      const png = await sharp({ create: { width: 64, height: 32, channels: 4, background: '#ff0000' } }).png().toBuffer()
      const small = await processLogo('lojaA000000001', png, 'image/png', 'principal')
      expect(small.warning).toMatch(/pequena/)
      await expect(processLogo('lojaA000000001', Buffer.from('nada'), 'image/png', 'principal')).rejects.toThrow(/imagem válida/)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('banners e listagem', () => {
  it('link de banner só para dentro da loja', () => {
    expect(bannerLinkOk('/c/vestidos')).toBe('/c/vestidos')
    expect(bannerLinkOk('/p/vestido-midi-cmabc1234567')).toBe('/p/vestido-midi-cmabc1234567')
    expect(bannerLinkOk('https://outro-site.com')).toBeNull()
    expect(bannerLinkOk('//evil.com/c/x')).toBeNull()
    expect(bannerLinkOk('/painel')).toBeNull()
    expect(bannerLinkOk('')).toBeNull()
  })
  it('filtros da URL: limpa, limita e entende preço em reais', () => {
    const f = parseFilters({ q: '  vestido  ', min: '50', max: '120,90', cor: 'Preto', ordem: 'menor-preco', pagina: '3' })
    expect(f).toMatchObject({ q: 'vestido', minCents: 5000, maxCents: 12090, cor: 'Preto', ordem: 'menor-preco', pagina: 3 })
    expect(parseFilters({ ordem: 'hack', pagina: '-5', min: 'abc' })).toMatchObject({ ordem: 'relevancia', pagina: 1, minCents: null })
  })
  it('where sempre da loja, só ativos; cor/tamanho pelas variações com estoque', () => {
    const w = productWhere('lojaA', { q: 'vestido longo', minCents: 1000, maxCents: null, cor: 'Preto', tamanho: 'M' }, 'cat1') as Record<string, unknown>
    expect(w).toMatchObject({ storeId: 'lojaA', active: true, supplierRemovedAt: null, categoryId: 'cat1' })
    expect(JSON.stringify(w)).toContain('"color":{"equals":"Preto","mode":"insensitive"}')
    expect(JSON.stringify(w)).toContain('"stock":{"not":0}')
    expect(productOrder('maior-preco', false)[0]).toEqual({ priceCents: 'desc' })
  })
  it('query string: muda só o pedido e volta para a página 1', () => {
    const f = parseFilters({ q: 'bota', cor: 'Preto', pagina: '4' })
    expect(filtersQuery(f, { tamanho: '38' })).toBe('?q=bota&cor=Preto&tamanho=38')
    expect(filtersQuery(f, { pagina: 2 })).toBe('?q=bota&cor=Preto&pagina=2')
    expect(filtersQuery(f, { cor: null, q: null })).toBe('')
  })
  it('amostra de cor pelo nome', () => {
    expect(swatchColor('Preto')).toBe('#111111')
    expect(swatchColor('Azul Bebê')).toBe('#bfdbfe')
    expect(swatchColor('Estampado Floral')).toBeNull()
  })
})

describe('banners sem limite: link e ordem', async () => {
  const { externalLinkOk, isExternalLink, reorderIds } = await import('@/lib/storefront/appearance')
  it('link interno (produto/categoria), externo http(s) e inválido', () => {
    expect(bannerLinkOk('/c/promocoes')).toBe('/c/promocoes')
    expect(bannerLinkOk('/p/bone-cmabc1234567')).toBe('/p/bone-cmabc1234567')
    expect(externalLinkOk('https://instagram.com/minhaloja')).toBe('https://instagram.com/minhaloja')
    expect(externalLinkOk('http://exemplo.com.br/promo?x=1')).toBe('http://exemplo.com.br/promo?x=1')
    expect(externalLinkOk('javascript:alert(1)')).toBeNull()
    expect(externalLinkOk('JaVaScRiPt:alert(1)')).toBeNull()
    expect(externalLinkOk('data:text/html,<script>x</script>')).toBeNull()
    expect(externalLinkOk('ftp://exemplo.com/x')).toBeNull()
    expect(externalLinkOk('https://user:senha@exemplo.com')).toBeNull()
    expect(externalLinkOk('https://localhost')).toBeNull()
    expect(externalLinkOk('instagram.com/loja')).toBeNull()
    expect(externalLinkOk(`https://exemplo.com/${'a'.repeat(600)}`)).toBeNull()
    expect(isExternalLink('https://exemplo.com')).toBe(true)
    expect(isExternalLink('/c/x')).toBe(false)
    expect(isExternalLink(null)).toBe(false)
  })
  it('ordem: só aceita exatamente os banners da loja, sem repetir', () => {
    expect(reorderIds(['a', 'b', 'c'], ['c', 'a', 'b'])).toEqual(['c', 'a', 'b'])
    expect(reorderIds(['a', 'b', 'c'], ['c', 'a'])).toBeNull()
    expect(reorderIds(['a', 'b', 'c'], ['c', 'a', 'x'])).toBeNull()
    expect(reorderIds(['a', 'b', 'c'], ['a', 'a', 'b'])).toBeNull()
    expect(reorderIds(['a', 'b'], 'a,b')).toBeNull()
    expect(reorderIds([], [])).toEqual([])
  })
})
