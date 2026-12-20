// Gerador de mockup: peças, cores e medidas das fotos base (funções puras: navegador, servidor e testes).
//
// As fotos base são peças brancas reais (geradas no Google Flow, fundo recortado) em public/mockup/<peça>-<lado>.webp,
// 1024×1024 com transparência. lib/mockup-render.ts troca a cor mantendo as dobras e aplica a estampa seguindo o tecido.

/** Lado da foto base (px). */
export const BASE_SIZE = 1024
/** Lado da foto final gerada (px). */
export const MOCKUP_SIZE = 1200

export type GarmentKind = 'tshirt' | 'babylook' | 'tank' | 'hoodie'
export type Side = 'front' | 'back'

export const GARMENT_LABEL: Record<GarmentKind, string> = { tshirt: 'Camiseta', babylook: 'Baby look', tank: 'Regata', hoodie: 'Moletom' }

export interface MockupColor { id: string; name: string; hex: string }

/** Cores mais comuns no catálogo de malha. */
export const MOCKUP_COLORS: MockupColor[] = [
  { id: 'branca', name: 'Branca', hex: '#f4f4f2' },
  { id: 'preta', name: 'Preta', hex: '#202023' },
  { id: 'cinza', name: 'Cinza mescla', hex: '#a9abae' },
  { id: 'off', name: 'Off-white', hex: '#ece4d3' },
  { id: 'marinho', name: 'Azul-marinho', hex: '#232d47' },
  { id: 'royal', name: 'Azul royal', hex: '#2748a8' },
  { id: 'vermelha', name: 'Vermelha', hex: '#b5222d' },
  { id: 'verde', name: 'Verde-musgo', hex: '#4c5b3b' },
  { id: 'rosa', name: 'Rosa-bebê', hex: '#f2bfca' },
  { id: 'amarela', name: 'Amarela', hex: '#f1c84c' },
]

function fold(s: string) {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

/** Tipo de peça pelo nome do produto/categoria. null = ainda sem molde (boné, bolsa, sapatilha…). */
export function garmentKindOf(text: string): GarmentKind | null {
  const t = fold(text)
  if (/\b(bone|bolsa|bag|sapatilha|tenis|colchonete|tornozeleira|protetor|caneca)\b/.test(t)) return null
  if (/moletom|canguru|hoodie|blusao/.test(t)) return 'hoodie'
  if (/regata|machao|tank/.test(t)) return 'tank'
  if (/baby ?look|babylook/.test(t)) return 'babylook'
  if (/camiseta|camisa|t-?shirt|oversized|dry ?fit|body|blusa/.test(t)) return 'tshirt'
  return null
}

/** Cor do catálogo pelo nome da variação ("Preto", "AZUL MARINHO"…). */
export function matchColor(name: string): MockupColor | null {
  const t = fold(name)
  const by = (id: string) => MOCKUP_COLORS.find((c) => c.id === id) ?? null
  if (/marinho/.test(t)) return by('marinho')
  if (/royal|azul/.test(t)) return by('royal')
  if (/pret/.test(t)) return by('preta')
  if (/off|bege|creme|areia/.test(t)) return by('off')
  if (/branc/.test(t)) return by('branca')
  if (/cinza|mescla|chumbo/.test(t)) return by('cinza')
  if (/vermelh|bordo|vinho/.test(t)) return by('vermelha')
  if (/verde|musgo|militar/.test(t)) return by('verde')
  if (/rosa|pink/.test(t)) return by('rosa')
  if (/amarel|mostarda/.test(t)) return by('amarela')
  return null
}

/**
 * Cor da variação que uma foto de mockup mostra de frente, pela chave dela ("Preto:front" ou "preta:front").
 * null = foto de costas, detalhe, arte ou sem chave: não troca com a cor.
 */
export function mockupColorOf(key: string | null | undefined, colors: string[]): string | null {
  if (!key) return null
  const [k, side] = key.split(":")
  if (side !== "front" || !k) return null
  const t = fold(k).trim()
  return colors.find((c) => fold(c).trim() === t) ?? colors.find((c) => matchColor(c)?.id === t) ?? null
}

/** Lado do local de impressão; null = local sem mockup (manga, nuca, barra…). */
export function sideOf(placementName: string): Side | null {
  const t = fold(placementName)
  if (/manga|nuca|gola|barra|capuz|bone/.test(t)) return null
  return /costa|verso|traseir|back/.test(t) ? 'back' : 'front'
}

function sizeCm(name: string): { w: number; h: number } | null {
  const m = name.match(/(\d+(?:[.,]\d+)?)\s*[xX×]\s*(\d+(?:[.,]\d+)?)/)
  if (!m) return null
  const w = Number(m[1].replace(',', '.')), h = Number(m[2].replace(',', '.'))
  return w > 0 && h > 0 ? { w, h } : null
}

/**
 * Medidas de cada foto base (px do quadro 1024): centro do peito, topo da área de impressão, px por cm (pela largura
 * do tronco num tamanho M) e o tamanho máximo da estampa em cm.
 */
const BASES: Partial<Record<`${GarmentKind}-${Side}`, { cx: number; top: number; pxPerCm: number; maxW: number; maxH: number }>> = {
  'tshirt-front': { cx: 512, top: 218, pxPerCm: 8.1, maxW: 32, maxH: 42 },
  'tshirt-back': { cx: 512, top: 172, pxPerCm: 7.8, maxW: 32, maxH: 44 },
  'babylook-front': { cx: 512, top: 252, pxPerCm: 8.2, maxW: 26, maxH: 36 },
  'babylook-back': { cx: 512, top: 212, pxPerCm: 8.7, maxW: 26, maxH: 38 },
  'tank-front': { cx: 511, top: 322, pxPerCm: 8.65, maxW: 30, maxH: 40 },
  'hoodie-front': { cx: 512, top: 300, pxPerCm: 6.9, maxW: 32, maxH: 30 },
  'hoodie-back': { cx: 512, top: 372, pxPerCm: 7.05, maxW: 34, maxH: 42 },
}

/** Endereço público da foto base. */
export function baseUrl(kind: GarmentKind, side: Side) {
  return `/mockup/${kind}-${side}.webp`
}

/** A peça tem foto deste lado? (regata: só frente) */
export function hasSide(kind: GarmentKind, side: Side) {
  return !!BASES[`${kind}-${side}`]
}

export interface Box { left: number; top: number; width: number; height: number }

/** Área de impressão do local na foto base (px do quadro 1024). null = local sem foto (manga, nuca…, ou lado que a peça não tem). */
export function printBox(kind: GarmentKind, placementName: string): Box | null {
  const side = sideOf(placementName)
  const b = side && BASES[`${kind}-${side}`]
  if (!b) return null
  const t = fold(placementName)
  const small = /esquerd|bolso|lado|coracao|escudo/.test(t)
  const cm = sizeCm(placementName) ?? (small ? { w: 9, h: 9 } : { w: 28, h: 34 })
  const width = Math.round(Math.min(cm.w, small ? 10 : b.maxW) * b.pxPerCm)
  const height = Math.round(Math.min(cm.h, small ? 10 : b.maxH) * b.pxPerCm)
  // peito esquerdo de quem veste = lado direito de quem olha
  const cx = small ? b.cx + Math.round(11 * b.pxPerCm) : b.cx
  return { left: Math.round(cx - width / 2), top: b.top + (small ? Math.round(2 * b.pxPerCm) : 0), width, height }
}

/** Encaixa a estampa (w×h) na área: proporção mantida, centralizada e alinhada pelo topo (como na gráfica). */
export function fitInBox(box: Box, w: number, h: number): Box {
  const k = Math.min(box.width / w, box.height / h)
  const width = Math.max(1, Math.round(w * k)), height = Math.max(1, Math.round(h * k))
  return { left: box.left + Math.round((box.width - width) / 2), top: box.top, width, height }
}

// ---------- cores ----------

export function rgbOf(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', '').padEnd(6, '0').slice(0, 6), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
export function luminance(hex: string) {
  const [r, g, b] = rgbOf(hex).map((v) => v / 255)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** Lados que vão virar foto: os das estampas que a peça tem; sem estampa, só a frente. */
export function sidesFor(kind: GarmentKind, placementNames: string[]): Side[] {
  const set = new Set(placementNames.map(sideOf).filter((x): x is Side => !!x && hasSide(kind, x)))
  return set.size ? (['front', 'back'] as Side[]).filter((s) => set.has(s)) : ['front']
}
