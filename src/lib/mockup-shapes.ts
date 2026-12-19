// Moldes das peças para o gerador de mockup (funções puras: navegador, servidor e testes).
//
// Cada peça é desenhada em SVG num quadro de 1200×1200: corpo na cor escolhida, gola/costuras, e duas camadas de luz
// (sombra em "multiply" e brilho em "screen") que vão POR CIMA da estampa, para ela parecer impressa no tecido.
// O navegador monta tudo num SVG só (prévia instantânea); o servidor monta as mesmas camadas com o sharp (foto final).

export const MOCKUP_SIZE = 1200

export type GarmentKind = 'tshirt' | 'babylook' | 'tank' | 'hoodie'
export type Side = 'front' | 'back'

export const GARMENT_LABEL: Record<GarmentKind, string> = { tshirt: 'Camiseta', babylook: 'Baby look', tank: 'Regata', hoodie: 'Moletom' }

export interface MockupColor { id: string; name: string; hex: string }

/** Cores mais comuns no catálogo de malha. */
export const MOCKUP_COLORS: MockupColor[] = [
  { id: 'branca', name: 'Branca', hex: '#f3f3f0' },
  { id: 'preta', name: 'Preta', hex: '#1d1d20' },
  { id: 'cinza', name: 'Cinza mescla', hex: '#a6a8ab' },
  { id: 'off', name: 'Off-white', hex: '#ebe3d2' },
  { id: 'marinho', name: 'Azul-marinho', hex: '#1f2a44' },
  { id: 'royal', name: 'Azul royal', hex: '#2446a6' },
  { id: 'vermelha', name: 'Vermelha', hex: '#b2202b' },
  { id: 'verde', name: 'Verde-musgo', hex: '#4a5939' },
  { id: 'rosa', name: 'Rosa-bebê', hex: '#f1bdc8' },
  { id: 'amarela', name: 'Amarela', hex: '#f0c64a' },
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

/** Medidas de cada molde: topo da área de impressão (frente/costas), px por cm e largura útil do peito. */
const SPEC: Record<GarmentKind, { front: number; back: number; pxPerCm: number; maxW: number; maxH: number }> = {
  tshirt: { front: 345, back: 300, pxPerCm: 9.6, maxW: 360, maxH: 560 },
  babylook: { front: 350, back: 310, pxPerCm: 9.2, maxW: 300, maxH: 520 },
  tank: { front: 390, back: 300, pxPerCm: 9.6, maxW: 340, maxH: 540 },
  hoodie: { front: 340, back: 560, pxPerCm: 9.2, maxW: 380, maxH: 380 },
}

export interface Box { left: number; top: number; width: number; height: number }

/** Onde a estampa entra no molde (em px do quadro 1200×1200). */
export function printBox(kind: GarmentKind, placementName: string): Box | null {
  const side = sideOf(placementName)
  if (!side) return null
  const s = SPEC[kind]
  const t = fold(placementName)
  const small = /esquerd|bolso|lado|coracao|escudo/.test(t)
  const cm = sizeCm(placementName) ?? (small ? { w: 9, h: 9 } : { w: 28, h: 34 })
  const width = Math.round(Math.min(cm.w * s.pxPerCm, small ? 130 : s.maxW))
  const height = Math.round(Math.min(cm.h * s.pxPerCm, small ? 130 : s.maxH))
  const top = (side === 'front' ? s.front : s.back) + (small ? 25 : 0)
  // peito esquerdo de quem veste = lado direito de quem olha
  const cx = small ? 600 + (kind === 'babylook' ? 95 : 110) : 600
  return { left: Math.round(cx - width / 2), top, width, height }
}

// ---------- cores ----------

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', '').padEnd(6, '0').slice(0, 6), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
function hexOf([r, g, b]: number[]) {
  return `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`
}
export function mix(a: string, b: string, k: number) {
  const x = rgb(a), y = rgb(b)
  return hexOf(x.map((v, i) => v + (y[i] - v) * k))
}
export function luminance(hex: string) {
  const [r, g, b] = rgb(hex).map((v) => v / 255)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

// ---------- moldes ----------

interface Shape { body: string; behind?: string; over?: string; seams: string[]; collar: string; collarWidth: number }

function shape(kind: GarmentKind, side: Side): Shape {
  const front = side === 'front'
  if (kind === 'tshirt') {
    const dip = front ? 300 : 250
    return {
      body: `M520 226 C548 ${dip} 652 ${dip} 680 226 L790 258 C850 280 930 330 990 392 L928 528 C900 512 870 498 846 490 C850 640 852 820 850 1012 C700 1030 500 1030 350 1012 C348 820 350 640 354 490 C330 498 300 512 272 528 L210 392 C270 330 350 280 410 258 Z`,
      collar: `M520 226 C548 ${dip} 652 ${dip} 680 226`, collarWidth: 22,
      seams: ['M410 258 C395 340 365 420 354 490', 'M790 258 C805 340 835 420 846 490', 'M229 384 L289 516', 'M971 384 L911 516', 'M352 990 C500 1006 700 1006 848 990'],
    }
  }
  if (kind === 'babylook') {
    const dip = front ? 300 : 255
    return {
      body: `M528 236 C552 ${dip} 648 ${dip} 672 236 L770 262 C820 282 880 320 925 368 L880 462 C860 452 840 446 822 442 C812 560 790 640 792 720 C796 840 812 930 820 1004 C690 1022 510 1022 380 1004 C388 930 404 840 408 720 C410 640 388 560 378 442 C360 446 340 452 320 462 L275 368 C320 320 380 282 430 262 Z`,
      collar: `M528 236 C552 ${dip} 648 ${dip} 672 236`, collarWidth: 18,
      seams: ['M430 262 C412 330 390 400 378 442', 'M770 262 C788 330 810 400 822 442', 'M292 378 L334 466', 'M908 378 L866 466', 'M382 984 C520 1000 680 1000 818 984'],
    }
  }
  if (kind === 'tank') {
    const dip = front ? 330 : 250
    return {
      body: `M540 222 C560 ${dip} 640 ${dip} 660 222 L740 222 C748 330 790 420 868 452 C866 640 866 830 862 1012 C700 1030 500 1030 338 1012 C334 830 334 640 332 452 C410 420 452 330 460 222 Z`,
      collar: `M540 222 C560 ${dip} 640 ${dip} 660 222`, collarWidth: 18,
      seams: ['M740 222 C748 330 790 420 868 452', 'M460 222 C452 330 410 420 332 452', 'M340 990 C500 1006 700 1006 860 990'],
    }
  }
  // moletom canguru
  const dip = front ? 290 : 250
  return {
    behind: front ? 'M440 270 C410 150 500 60 600 60 C700 60 790 150 760 270 Z' : undefined,
    body: `M512 236 C545 ${dip} 655 ${dip} 688 236 L800 266 C870 292 930 360 968 460 C1000 560 1010 760 1012 930 L930 942 C922 800 902 650 870 560 C866 700 866 850 866 960 L866 1012 C700 1032 500 1032 334 1012 L334 960 C334 850 334 700 330 560 C298 650 278 800 270 942 L188 930 C190 760 200 560 232 460 C270 360 330 292 400 266 Z`,
    over: front
      ? 'M500 250 C490 170 540 115 600 115 C660 115 710 170 700 250 C670 300 530 300 500 250 Z'
      : 'M470 236 C470 140 730 140 730 236 C740 380 690 480 600 520 C510 480 460 380 470 236 Z',
    collar: front ? '' : 'M470 236 C470 140 730 140 730 236', collarWidth: 10,
    seams: [
      'M400 266 C360 360 340 460 330 560', 'M800 266 C840 360 860 460 870 560', 'M336 962 L864 962', 'M196 900 L274 910', 'M1004 900 L926 910',
      ...(front ? ['M455 760 L745 760 L800 940 L400 940 Z', 'M560 292 C556 340 556 390 554 432', 'M640 292 C644 340 644 390 646 432'] : []),
    ],
  }
}

/** Camada da peça: corpo na cor, contorno, gola e costuras (fundo transparente). */
export function garmentLayer(kind: GarmentKind, side: Side, hex: string): string {
  const s = shape(kind, side)
  const dark = luminance(hex) < 0.35
  const line = dark ? mix(hex, '#ffffff', 0.18) : mix(hex, '#000000', 0.28)
  const deep = mix(hex, '#000000', dark ? 0.35 : 0.22)
  return `<g>
${s.behind ? `<path d="${s.behind}" fill="${mix(hex, '#000000', 0.12)}" stroke="${line}" stroke-width="3"/>` : ''}
<path d="${s.body}" fill="${hex}" stroke="${line}" stroke-width="3" stroke-linejoin="round"/>
${s.over ? `<path d="${s.over}" fill="${side === 'front' ? deep : mix(hex, '#000000', 0.06)}" stroke="${line}" stroke-width="3"/>` : ''}
${s.collar ? `<path d="${s.collar}" fill="none" stroke="${deep}" stroke-width="${s.collarWidth}" stroke-linecap="round"/>` : ''}
${s.seams.map((d) => `<path d="${d}" fill="none" stroke="${line}" stroke-width="2.2" stroke-dasharray="7 6" opacity=".55"/>`).join('')}
</g>`
}

/** Sombras do tecido (vai em "multiply": branco = não muda). */
export function shadeLayer(kind: GarmentKind, side: Side, id = 'm'): string {
  const s = shape(kind, side)
  return `<defs>
<clipPath id="${id}c"><path d="${s.body}"/>${s.over ? `<path d="${s.over}"/>` : ''}${s.behind ? `<path d="${s.behind}"/>` : ''}</clipPath>
<linearGradient id="${id}h" x1="0" x2="1"><stop offset="0" stop-color="#a9a9a9"/><stop offset=".2" stop-color="#ececec"/><stop offset=".5" stop-color="#fff"/><stop offset=".8" stop-color="#ececec"/><stop offset="1" stop-color="#a9a9a9"/></linearGradient>
<linearGradient id="${id}v" y1="0" y2="1" x1="0" x2="0"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset=".8" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".16"/></linearGradient>
<filter id="${id}b" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="16"/></filter>
</defs>
<g clip-path="url(#${id}c)">
<rect x="150" y="40" width="900" height="1010" fill="url(#${id}h)"/>
<rect x="150" y="40" width="900" height="1010" fill="url(#${id}v)"/>
<g filter="url(#${id}b)" fill="none" stroke="#c9c9c9" stroke-width="22" stroke-linecap="round">
<path d="M380 520 C430 600 440 660 420 760"/><path d="M820 520 C770 600 760 660 780 760"/>
<path d="M560 ${side === 'front' ? 300 : 262} C590 ${side === 'front' ? 318 : 276} 620 ${side === 'front' ? 318 : 276} 650 ${side === 'front' ? 300 : 262}"/>
</g>
</g>`
}

/** Brilhos do tecido (vai em "screen": preto = não muda). Mais forte em peça escura. */
export function lightLayer(kind: GarmentKind, side: Side, hex: string, id = 'm'): string {
  const s = shape(kind, side)
  const a = luminance(hex) < 0.35 ? 0.14 : 0.07
  return `<defs><clipPath id="${id}lc"><path d="${s.body}"/></clipPath><filter id="${id}lb" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="28"/></filter></defs>
<g clip-path="url(#${id}lc)" filter="url(#${id}lb)" fill="#fff" opacity="${a}">
<ellipse cx="470" cy="330" rx="110" ry="60"/><ellipse cx="730" cy="330" rx="110" ry="60"/><ellipse cx="600" cy="660" rx="70" ry="190" opacity=".45"/>
</g>`
}

/** Fundo de estúdio com sombra no chão. */
export function backdropLayer(id = 'm'): string {
  return `<defs><radialGradient id="${id}bg" cx=".5" cy=".38" r=".75"><stop offset="0" stop-color="#ffffff"/><stop offset=".6" stop-color="#f4f5f7"/><stop offset="1" stop-color="#e4e6ea"/></radialGradient>
<filter id="${id}fs" x="-50%" y="-200%" width="200%" height="500%"><feGaussianBlur stdDeviation="18"/></filter></defs>
<rect width="${MOCKUP_SIZE}" height="${MOCKUP_SIZE}" fill="url(#${id}bg)"/>
<ellipse cx="600" cy="1068" rx="330" ry="26" fill="#000" opacity=".16" filter="url(#${id}fs)"/>`
}

export function svgDoc(inner: string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${MOCKUP_SIZE}" height="${MOCKUP_SIZE}" viewBox="0 0 ${MOCKUP_SIZE} ${MOCKUP_SIZE}">${inner}</svg>`
}

export interface PrintRef { href: string; placementName: string }

/** Mockup inteiro num SVG só (prévia no navegador): fundo, peça, estampas e as duas camadas de luz por cima. */
export function previewSvg(kind: GarmentKind, side: Side, hex: string, prints: PrintRef[], id = 'p'): string {
  const imgs = prints.map((p) => {
    const b = printBox(kind, p.placementName)
    if (!b || sideOf(p.placementName) !== side) return ''
    return `<image href="${p.href.replace(/"/g, '&quot;')}" x="${b.left}" y="${b.top}" width="${b.width}" height="${b.height}" preserveAspectRatio="xMidYMin meet"/>`
  }).join('')
  return svgDoc(`${backdropLayer(id)}${garmentLayer(kind, side, hex)}${imgs}
<g style="mix-blend-mode:multiply">${shadeLayer(kind, side, id)}</g>
<g style="mix-blend-mode:screen">${lightLayer(kind, side, hex, id)}</g>`)
}

/** Lados que valem gerar: os que têm estampa (ou só a frente, numa peça lisa). */
export function sidesFor(placementNames: string[]): Side[] {
  const s = new Set(placementNames.map(sideOf).filter((x): x is Side => !!x))
  if (!s.size) return ['front']
  return (['front', 'back'] as Side[]).filter((x) => s.has(x))
}
