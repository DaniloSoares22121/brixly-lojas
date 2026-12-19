// Compositor do mockup (puro: roda igual no navegador, com canvas, e no servidor, com sharp).
//
// A foto base é uma peça BRANCA real com transparência. A luz dela (claro/escuro de cada dobra) vira um "mapa de
// sombreamento": a cor nova é multiplicada por ele, então as dobras, costuras e a textura continuam lá. A estampa é
// deslocada de leve pelo relevo do tecido (acompanha as dobras) e recebe a mesma luz, para parecer impressa.

import { rgbOf, luminance } from './mockup-shapes'

export interface Rgba { width: number; height: number; data: Uint8Array | Uint8ClampedArray }
/** Estampa já no tamanho final, com a posição na foto base. */
export interface PlacedStamp { img: Rgba; left: number; top: number }

/** Desfoque de caixa separável (3 passadas ≈ gaussiano). */
function blur(src: Float32Array, w: number, h: number, r: number, passes = 3): Float32Array {
  let a = src.slice(), b = new Float32Array(src.length)
  const n = 2 * r + 1
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < h; y++) {
      const o = y * w
      let acc = 0
      for (let i = -r; i <= r; i++) acc += a[o + Math.min(w - 1, Math.max(0, i))]
      for (let x = 0; x < w; x++) {
        b[o + x] = acc / n
        acc += a[o + Math.min(w - 1, x + r + 1)] - a[o + Math.max(0, x - r)]
      }
    }
    for (let x = 0; x < w; x++) {
      let acc = 0
      for (let i = -r; i <= r; i++) acc += b[Math.min(h - 1, Math.max(0, i)) * w + x]
      for (let y = 0; y < h; y++) {
        a[y * w + x] = acc / n
        acc += b[Math.min(h - 1, y + r + 1) * w + x] - b[Math.max(0, y - r) * w + x]
      }
    }
  }
  return a
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)

/** Monta a foto: fundo de estúdio + sombra no chão + peça na cor `hex` + estampas. Saída RGBA opaca do tamanho da base. */
export function composeMockup(base: Rgba, hex: string, stamps: PlacedStamp[] = []): Uint8ClampedArray<ArrayBuffer> {
  const { width: w, height: h, data: src } = base
  const n = w * h
  const L = new Float32Array(n), A = new Float32Array(n)
  const hist = new Uint32Array(256)
  for (let i = 0; i < n; i++) {
    const r = src[i * 4], g = src[i * 4 + 1], b = src[i * 4 + 2]
    const l = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
    L[i] = l
    A[i] = src[i * 4 + 3] / 255
    if (A[i] > 0.95) hist[Math.round(l * 255)]++
  }
  // branco de referência = percentil 96 do tecido (o que é mais claro que isso vira brilho)
  let total = 0
  for (const c of hist) total += c
  let ref = 1, seen = 0
  for (let v = 0; v < 256; v++) { seen += hist[v]; if (seen >= total * 0.96) { ref = Math.max(0.3, v / 255); break } }

  const S = new Float32Array(n)
  for (let i = 0; i < n; i++) S[i] = Math.min(1.12, L[i] / ref)
  const Sb = blur(S, w, h, 6)
  const Sw = blur(S, w, h, 22) // luz geral; S - Sw = relevo (dobras), S - Sb = trama da malha

  // ---- estampas: deslocadas pelo relevo e sombreadas pela luz do tecido ----
  const ink = new Float32Array(n * 3), inkA = new Float32Array(n)
  const DISP = 14 // px de deslocamento máximo nas dobras mais fortes
  for (const s of stamps) {
    const { img, left, top } = s
    for (let y = Math.max(0, top - DISP); y < Math.min(h, top + img.height + DISP); y++) {
      for (let x = Math.max(0, left - DISP); x < Math.min(w, left + img.width + DISP); x++) {
        const i = y * w + x
        if (A[i] < 0.5) continue
        const gx = Sb[Math.min(n - 1, i + 1)] - Sb[Math.max(0, i - 1)]
        const gy = Sb[Math.min(n - 1, i + w)] - Sb[Math.max(0, i - w)]
        const sx = Math.round(x - left - gx * DISP * 4), sy = Math.round(y - top - gy * DISP * 4)
        if (sx < 0 || sy < 0 || sx >= img.width || sy >= img.height) continue
        const j = (sy * img.width + sx) * 4
        const a = (img.data[j + 3] / 255) * A[i]
        if (a <= 0) continue
        // estampa por cima de estampa: "over"
        const k = a + inkA[i] * (1 - a)
        for (let c = 0; c < 3; c++) ink[i * 3 + c] = (img.data[j + c] / 255 * a + ink[i * 3 + c] * inkA[i] * (1 - a)) / (k || 1)
        inkA[i] = k
      }
    }
  }

  // ---- fundo de estúdio + sombra suave abaixo da peça ----
  const shadowSrc = new Float32Array(n)
  const dy = Math.round(h * 0.018)
  for (let y = dy; y < h; y++) for (let x = 0; x < w; x++) shadowSrc[y * w + x] = A[(y - dy) * w + x]
  const shadow = blur(shadowSrc, w, h, Math.round(w * 0.022))

  const [cr, cg, cb] = rgbOf(hex).map((v) => v / 255)
  const lc = luminance(hex)
  // peças escuras mostram as dobras pelo brilho, não pela sombra: realce proporcional a quão escura é a cor
  const lift = 0.5 * (1 - lc) ** 2
  const relief = 0.55 * (1 - lc) ** 1.5
  const out = new Uint8ClampedArray(n * 4)
  const cx = w / 2, cy = h * 0.42, rmax = Math.hypot(w / 2, h * 0.6)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      const d = Math.hypot(x - cx, y - cy) / rmax
      const bgv = (0.965 - 0.075 * d * d) * (1 - 0.2 * shadow[i])
      let r = bgv * 0.995, g = bgv * 0.995, b = bgv
      const a = A[i]
      if (a > 0) {
        const s = S[i]
        const hi = Math.max(0, s - 0.5) ** 2 * lift + (s - Sw[i]) * relief
        let fr = cr * s + hi, fg = cg * s + hi, fb = cb * s + hi
        const ia = inkA[i] * 0.97
        if (ia > 0) {
          // tinta: mesma luz do tecido, um pouco menos de brilho (tinta é mais fosca que a malha)
          const ls = Math.min(1.04, s) * (1 + (s - Sb[i]) * 1.6)
          fr = fr * (1 - ia) + ink[i * 3] * ls * ia
          fg = fg * (1 - ia) + ink[i * 3 + 1] * ls * ia
          fb = fb * (1 - ia) + ink[i * 3 + 2] * ls * ia
        }
        r = r * (1 - a) + fr * a; g = g * (1 - a) + fg * a; b = b * (1 - a) + fb * a
      }
      out[i * 4] = clamp01(r) * 255
      out[i * 4 + 1] = clamp01(g) * 255
      out[i * 4 + 2] = clamp01(b) * 255
      out[i * 4 + 3] = 255
    }
  }
  return out
}
