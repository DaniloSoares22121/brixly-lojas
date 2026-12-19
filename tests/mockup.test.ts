import { describe, expect, it } from 'vitest'
import sharp from 'sharp'
import { garmentKindOf, matchColor, previewSvg, printBox, sideOf, sidesFor, MOCKUP_SIZE } from '@/lib/mockup-shapes'
import { renderMockup } from '@/lib/mockup'

describe('garmentKindOf', () => {
  it('reconhece as peças do catálogo do Drop System', () => {
    expect(garmentKindOf('Camiseta Basica - Estampado CAMISETA ADULTO - BÁSICA')).toBe('tshirt')
    expect(garmentKindOf('CAMISETA OVERSIZED - LISA')).toBe('tshirt')
    expect(garmentKindOf('Camiseta Feminina - Baby Look - Estampada')).toBe('babylook')
    expect(garmentKindOf('Camiseta Regata Machão - Lisa')).toBe('tank')
    expect(garmentKindOf('Moletom Canguru Adulto - Liso')).toBe('hoodie')
  })
  it('sem molde para o resto', () => {
    expect(garmentKindOf('Boné Trucker Estampado / Com Telinha')).toBeNull()
    expect(garmentKindOf('Sapatilha Antiderrapante Infantil - Batman')).toBeNull()
    expect(garmentKindOf('COLCHONETE KL')).toBeNull()
  })
})

describe('cores e locais', () => {
  it('nome da variação → cor', () => {
    expect(matchColor('PRETO')?.id).toBe('preta')
    expect(matchColor('Azul Marinho')?.id).toBe('marinho')
    expect(matchColor('Branco')?.id).toBe('branca')
    expect(matchColor('Furta-cor')).toBeNull()
  })
  it('lado do local', () => {
    expect(sideOf('Frente 28x35')).toBe('front')
    expect(sideOf('Costas 30x40')).toBe('back')
    expect(sideOf('Manga direita')).toBeNull()
    expect(sidesFor(['Costas 30x40', 'Frente'])).toEqual(['front', 'back'])
    expect(sidesFor([])).toEqual(['front'])
  })
  it('área de impressão: medida do nome, dentro do quadro; peito esquerdo pequeno e à direita de quem olha', () => {
    const big = printBox('tshirt', 'Frente 28x35')!
    expect(big.width).toBeGreaterThan(200)
    expect(big.left + big.width).toBeLessThanOrEqual(MOCKUP_SIZE)
    const small = printBox('tshirt', 'Peito esquerdo 9x9')!
    expect(small.width).toBeLessThan(140)
    expect(small.left).toBeGreaterThan(600)
  })
  it('prévia escapa aspas do endereço da estampa', () => {
    const svg = previewSvg('tshirt', 'front', '#000000', [{ href: '/media/a"b.png', placementName: 'Frente' }])
    expect(svg).toContain('/media/a&quot;b.png')
    expect(svg).not.toContain('a"b')
  })
})

describe('renderMockup', () => {
  it('gera WebP 1200×1200 com a estampa', async () => {
    const stamp = await sharp({ create: { width: 300, height: 300, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 1 } } }).png().toBuffer()
    const out = await renderMockup('tshirt', 'front', '#1d1d20', [{ png: stamp, placementName: 'Frente 28x35' }])
    const meta = await sharp(out).metadata()
    expect(meta.format).toBe('webp')
    expect([meta.width, meta.height]).toEqual([1200, 1200])
    // centro da estampa ficou avermelhado (a estampa entrou na foto)
    const { data } = await sharp(out).extract({ left: 590, top: 460, width: 20, height: 20 }).raw().toBuffer({ resolveWithObject: true })
    expect(data[0]).toBeGreaterThan(150)
    expect(data[1]).toBeLessThan(90)
  }, 30000)
})
