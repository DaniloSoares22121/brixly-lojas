// Aparência da vitrine (puro, testável): cores com contraste garantido, paletas prontas, estilo e conferência de logo.
// Tudo vira variáveis CSS no layout da loja — a vitrine continua sempre clara, independente do tema do painel.
import { brandColorOf, brandInkColor, brandTextColor, contrastRatio } from './links'

export const HEX_RE = /^#[0-9a-f]{6}$/i

/** "#ABC", "abc123", " #aabbcc " → "#aabbcc"; null se não for cor. */
export function normalizeHex(input: string | null | undefined): string | null {
  let s = String(input || '').trim().toLowerCase()
  if (!s) return null
  if (!s.startsWith('#')) s = `#${s}`
  if (/^#[0-9a-f]{3}$/.test(s)) s = `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`
  return HEX_RE.test(s) ? s : null
}

/** Fundo da página precisa ser claro (a vitrine é sempre clara): contraste com texto escuro ≥ 12. */
export function isLightBackground(hex: string) {
  return contrastRatio(hex, '#111111') >= 12
}

export const DEFAULT_ACCENT = '#16a34a'
export const DEFAULT_BG = '#f6f7f9'

/** Paletas prontas (principal, destaque, fundo): todas legíveis. */
export const PALETTES = [
  { name: 'Clássica', main: '#1d4ed8', accent: '#16a34a', bg: '#f6f7f9' },
  { name: 'Vibrante', main: '#e11d48', accent: '#f59e0b', bg: '#fff7f7' },
  { name: 'Elegante', main: '#111827', accent: '#b45309', bg: '#faf8f5' },
  { name: 'Natureza', main: '#166534', accent: '#ca8a04', bg: '#f5f8f3' },
  { name: 'Moda', main: '#9d174d', accent: '#db2777', bg: '#fdf6f9' },
  { name: 'Oceano', main: '#0e7490', accent: '#ea580c', bg: '#f2f8fa' },
  { name: 'Lavanda', main: '#6d28d9', accent: '#0891b2', bg: '#f8f6fd' },
  { name: 'Sol', main: '#f59e0b', accent: '#dc2626', bg: '#fffbeb' },
] as const

export const FONTS = { inter: 'Inter', poppins: 'Poppins', montserrat: 'Montserrat', nunito: 'Nunito' } as const
export type FontKey = keyof typeof FONTS
export const CORNERS = { ROUNDED: 'Arredondados', SQUARE: 'Retos' } as const
export const CARD_SHAPES = { SQUARE: 'Quadrada (padrão)', PORTRAIT: 'Retrato 3:4 (moda)' } as const

export interface Look { brandColor: string | null; accentColor: string | null; bgColor: string | null; cornerStyle: string; cardShape: string }

/** Variáveis CSS da vitrine a partir das escolhas da loja (texto sobre cada cor calculado automaticamente). */
export function lookVars(l: Look): Record<string, string> {
  const main = brandColorOf(l.brandColor)
  const accent = brandColorOf(l.accentColor || DEFAULT_ACCENT)
  const bg = l.bgColor && HEX_RE.test(l.bgColor) && isLightBackground(l.bgColor) ? l.bgColor.toLowerCase() : DEFAULT_BG
  return {
    '--loja': main, '--loja-fg': brandTextColor(main), '--loja-ink': brandInkColor(main),
    '--destaque': accent, '--destaque-fg': brandTextColor(accent), '--destaque-ink': brandInkColor(accent),
    '--fundo': bg,
    '--raio': l.cornerStyle === 'SQUARE' ? '0.125rem' : '0.75rem',
    '--raio-sm': l.cornerStyle === 'SQUARE' ? '0.125rem' : '0.5rem',
    '--card-ratio': l.cardShape === 'PORTRAIT' ? '3 / 4' : '1 / 1',
  }
}

/** Avisos de legibilidade para a tela de Aparência (vazio = tudo certo). */
export function lookWarnings(l: { brandColor: string; accentColor: string; bgColor: string }): string[] {
  const w: string[] = []
  const fg = brandTextColor(l.brandColor)
  if (contrastRatio(l.brandColor, fg) < 4.5) w.push('O texto sobre a cor principal fica difícil de ler. Escolha uma cor mais escura ou mais clara.')
  const afg = brandTextColor(l.accentColor)
  if (contrastRatio(l.accentColor, afg) < 4.5) w.push('O texto sobre a cor de destaque fica difícil de ler.')
  if (!isLightBackground(l.bgColor)) w.push('O fundo precisa ser claro (branco, cinza bem claro ou creme).')
  if (contrastRatio(l.brandColor, l.bgColor) < 1.6) w.push('A cor principal está muito parecida com o fundo: a barra do topo some.')
  return w
}

// ---------- Logo ----------

export const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'] as const
export const MAX_LOGO_BYTES = 5 * 1024 * 1024
export const MAX_SVG_BYTES = 1024 * 1024
export type LogoSlot = 'principal' | 'clara' | 'favicon' | 'compartilhar'
export const LOGO_SLOTS: LogoSlot[] = ['principal', 'clara', 'favicon', 'compartilhar']

/** Tipo e tamanho aceitos? Mensagem de erro ou null. */
export function logoUploadProblem(contentType: string, size: number): string | null {
  const t = contentType.toLowerCase().split(';')[0].trim()
  if (!(LOGO_TYPES as readonly string[]).includes(t)) return 'Use PNG, JPG, WebP ou SVG.'
  if (!size) return 'Arquivo vazio.'
  if (t === 'image/svg+xml' && size > MAX_SVG_BYTES) return 'SVG maior que 1 MB.'
  if (size > MAX_LOGO_BYTES) return 'Imagem maior que 5 MB.'
  return null
}

/**
 * SVG só entra se não tiver nada executável nem referência externa: sem <script>, eventos (onload=…), javascript:,
 * <foreignObject>, <iframe>/<embed>/<object>, <!ENTITY>, e links/imagens que não sejam do próprio arquivo (#id).
 * Mesmo aprovado, o SVG é convertido para PNG antes de ir para a loja.
 */
export function svgProblem(text: string): string | null {
  const s = text.slice(0, MAX_SVG_BYTES)
  if (!/<svg[\s>]/i.test(s)) return 'Arquivo SVG inválido.'
  if (/<script|<foreignobject|<iframe|<embed|<object|<!entity|<!doctype/i.test(s)) return 'Este SVG tem conteúdo não permitido (script ou objeto embutido).'
  if (/\son[a-z]+\s*=/i.test(s)) return 'Este SVG tem eventos (onload, onclick…) e não pode ser usado.'
  if (/javascript:|vbscript:/i.test(s)) return 'Este SVG tem links de script e não pode ser usado.'
  const refs = [...s.matchAll(/(?:xlink:)?href\s*=\s*["']([^"']*)["']/gi)].map((m) => m[1].trim())
  if (refs.some((r) => r && !r.startsWith('#'))) return 'Este SVG aponta para arquivos de fora. Exporte o SVG com tudo embutido ou use PNG.'
  if (/url\(\s*['"]?(?!#)/i.test(s)) return 'Este SVG aponta para arquivos de fora. Exporte o SVG com tudo embutido ou use PNG.'
  return null
}

/** Aviso (não bloqueia) para logo pequena demais. */
export function logoSizeWarning(slot: LogoSlot, width: number, height: number): string | null {
  const min = slot === 'favicon' ? 48 : slot === 'compartilhar' ? 600 : 200
  return Math.max(width, height) < min ? `Imagem pequena (${width}x${height} px): pode ficar borrada. O ideal é ter pelo menos ${min} px.` : null
}

/** Link de banner dentro da loja: "/c/<categoria>" ou "/p/<nome>-<id>". Qualquer outra coisa vira null. */
export function bannerLinkOk(link: string | null | undefined): string | null {
  const s = String(link || '').trim()
  if (!s) return null
  return /^\/c\/[a-z0-9-]{1,80}$/.test(s) || /^\/p\/[a-z0-9-]{0,80}[a-z0-9]{10,40}$/i.test(s) ? s : null
}

// ---------- Banners (sem limite de quantidade) ----------

export const BANNER_DESKTOP = { width: 1920, height: 600, label: '1920×600 px' }
export const BANNER_MOBILE = { width: 1080, height: 1080, label: '1080×1080 px' }

/** Endereço de fora da loja: só http/https, sem usuário/senha embutidos, até 500 caracteres. null = inválido. */
export function externalLinkOk(input: string | null | undefined): string | null {
  const s = String(input || '').trim()
  if (!s || s.length > 500 || !/^https?:\/\//i.test(s)) return null
  try {
    const u = new URL(s)
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
    if (u.username || u.password || !u.hostname.includes('.')) return null
    return u.toString()
  } catch {
    return null
  }
}

/** Link guardado no banner é externo (abre em nova aba)? */
export const isExternalLink = (link: string | null | undefined) => !!link && /^https?:\/\//i.test(link)

/** Nova ordem dos banners: precisa ter exatamente os mesmos ids (nada de outra loja, nada faltando). null = recusada. */
export function reorderIds(current: string[], wanted: unknown): string[] | null {
  if (!Array.isArray(wanted) || wanted.length !== current.length) return null
  const ids = wanted.map(String)
  const set = new Set(current)
  if (new Set(ids).size !== ids.length || ids.some((id) => !set.has(id))) return null
  return ids
}
