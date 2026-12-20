import { describe, expect, it } from 'vitest'
import sharp from 'sharp'
import { BASE_SIZE, fitInBox, garmentKindOf, hasSide, matchColor, mockupColorOf, printBox, sideOf, sidesFor } from '@/lib/mockup-shapes'
import { composeMockup } from '@/lib/mockup-render'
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
    expect(sidesFor('tshirt', ['Costas 30x40', 'Frente'])).toEqual(['front', 'back'])
    expect(sidesFor('tshirt', [])).toEqual(['front'])
    // regata só tem foto de frente
    expect(hasSide('tank', 'back')).toBe(false)
    expect(sidesFor('tank', ['Costas 30x40'])).toEqual(['front'])
    expect(printBox('tank', 'Costas 30x40')).toBeNull()
  })
  it('área de impressão: medida do nome, dentro do quadro; peito esquerdo pequeno e à direita de quem olha', () => {
    const big = printBox('tshirt', 'Frente 28x35')!
    expect(big.width).toBeGreaterThan(200)
    expect(big.left + big.width).toBeLessThanOrEqual(BASE_SIZE)
    const small = printBox('tshirt', 'Peito esquerdo 9x9')!
    expect(small.width).toBeLessThan(100)
    expect(small.left).toBeGreaterThan(BASE_SIZE / 2)
  })
  it('estampa encaixa na área mantendo a proporção, centralizada e pelo topo', () => {
    const at = fitInBox({ left: 100, top: 50, width: 200, height: 300 }, 1000, 500)
    expect(at).toEqual({ left: 100, top: 50, width: 200, height: 100 })
    const tall = fitInBox({ left: 100, top: 50, width: 200, height: 300 }, 100, 300)
    expect(tall).toEqual({ left: 150, top: 50, width: 100, height: 300 })
  })
})

describe('composeMockup', () => {
  // peça de teste 8×8: tecido branco com uma dobra escura no meio, fundo transparente nas bordas
  const w = 8, h = 8
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, inside = x > 0 && x < 7 && y > 0 && y < 7
    const v = x === 4 ? 150 : 240
    data.set([v, v, v, inside ? 255 : 0], i)
  }
  const base = { width: w, height: h, data }
  const px = (out: Uint8ClampedArray, x: number, y: number) => Array.from(out.slice((y * w + x) * 4, (y * w + x) * 4 + 3))

  it('troca a cor e mantém a dobra mais escura', () => {
    const out = composeMockup(base, '#b5222d')
    const flat = px(out, 2, 3), fold = px(out, 4, 3)
    expect(flat[0]).toBeGreaterThan(flat[1] + 80) // vermelho
    expect(fold[0]).toBeLessThan(flat[0]) // dobra continua visível
  })
  it('fundo de estúdio claro fora da peça', () => {
    const [r, g, b] = px(composeMockup(base, '#202023'), 0, 0)
    expect(Math.min(r, g, b)).toBeGreaterThan(200)
  })
  it('estampa entra só onde tem tecido', () => {
    const stamp = { width: 8, height: 8, data: new Uint8ClampedArray(8 * 8 * 4).fill(0).map((_, i) => (i % 4 === 1 ? 200 : i % 4 === 3 ? 255 : 0)) }
    const out = composeMockup(base, '#f4f4f2', [{ img: stamp, left: 0, top: 0 }])
    expect(px(out, 2, 3)[1]).toBeGreaterThan(px(out, 2, 3)[0] + 80) // verde na peça
    const [r, g, b] = px(out, 0, 0)
    expect(Math.abs(r - g)).toBeLessThan(10) // fundo sem tinta
    expect(b).toBeGreaterThan(200)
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

describe('mockupColorOf', () => {
  const colors = ['Preto', 'Azul Marinho', 'Bordô']
  it('acha a cor da foto de frente pelo nome da variação ou pelo id do mockup', () => {
    expect(mockupColorOf('Preto:front', colors)).toBe('Preto')
    expect(mockupColorOf('bordo:front', colors)).toBe('Bordô')
    expect(mockupColorOf('marinho:front', colors)).toBe('Azul Marinho')
  })
  it('ignora costas, detalhe, arte, cor que não está à venda e foto sem chave', () => {
    expect(mockupColorOf('Preto:back', colors)).toBeNull()
    expect(mockupColorOf('Preto:detalhe', colors)).toBeNull()
    expect(mockupColorOf('todas:arte', colors)).toBeNull()
    expect(mockupColorOf('Branco:front', colors)).toBeNull()
    expect(mockupColorOf(null, colors)).toBeNull()
  })
})
