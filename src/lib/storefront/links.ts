// Links da vitrine. TODA página da loja monta seus links por aqui. A loja tem dois endereços:
//   https://{slug}.brixly.com.br/…      (principal; o Worker do Brixly Sites repassa ao app com o header x-brixly-loja)
//   https://lojas.brixly.com.br/{slug}/… (alternativo)
// O middleware diz em qual dos dois a página foi servida (base "" ou "/{slug}") e os links seguem o mesmo endereço.
// Domínio próprio no futuro = outro Host que vira base "" no middleware; as páginas não mudam.
import { slugify } from '../format'

export const STORE_PUBLIC_ORIGIN = 'https://lojas.brixly.com.br'
export const STORE_ROOT_DOMAIN = 'brixly.com.br'

/** base: "" = servida no subdomínio da loja; "/{slug}" (ou ausente) = servida em lojas.brixly.com.br/{slug}. */
export interface StoreRef { slug: string; base?: string }

/** Caminho dentro da loja: storeHref(loja, '/carrinho') → "/carrinho" (subdomínio) ou "/vila-aurora/carrinho". */
export function storeHref(store: StoreRef, path = ''): string {
  const p = path && !path.startsWith('/') && !path.startsWith('?') ? `/${path}` : path
  const base = store.base ?? `/${store.slug}`
  return `${base}${p}` || '/'
}

/** Endereço oficial da loja: https://{slug}.brixly.com.br (canônico, Open Graph, sitemap, compartilhar). */
export function storeOrigin(store: { slug: string }): string {
  return `https://${store.slug}.${STORE_ROOT_DOMAIN}`
}

/** Link completo no endereço oficial: storeUrl(loja, '/p/…') → "https://{slug}.brixly.com.br/p/…". */
export function storeUrl(store: { slug: string }, path = ''): string {
  const p = path && !path.startsWith('/') && !path.startsWith('?') ? `/${path}` : path
  return `${storeOrigin(store)}${p || ''}`
}

/** Link completo no MESMO endereço em que o comprador está (volta do pagamento). */
export function storeUrlFor(store: StoreRef, path: string, appOrigin = STORE_PUBLIC_ORIGIN): string {
  return store.base === '' ? storeUrl(store, path) : `${appOrigin.replace(/\/$/, '')}${storeHref(store, path)}`
}

/** Trecho da URL do produto: "/p/vestido-midi-floral-<id>" (o id no fim é o que vale; o texto é só para ler e para o Google). */
export function productPath(p: { id: string; title: string }): string {
  const s = slugify(p.title).slice(0, 60)
  return `/p/${s ? `${s}-` : ''}${p.id}`
}

/** Extrai o id do produto de "vestido-midi-<id>" ou "<id>". null se o formato não for válido. */
export function productIdFromParam(param: string): string | null {
  const raw = decodeURIComponent(param || '').trim()
  const id = raw.includes('-') ? raw.slice(raw.lastIndexOf('-') + 1) : raw
  return /^[a-z0-9]{10,40}$/i.test(id) ? id : null
}

/** "@minha.loja", "instagram.com/minha.loja/" → "minha.loja". null se inválido. */
export function normalizeInstagram(input: string | null | undefined): string | null {
  let s = String(input || '').trim()
  if (!s) return null
  s = s.replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/^@+/, '').replace(/[/?#].*$/, '')
  return /^[A-Za-z0-9._]{1,30}$/.test(s) ? s : null
}

/** Cor principal válida (#rrggbb) ou a padrão do Brixly. */
export function brandColorOf(c: string | null | undefined): string {
  return c && /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : '#4f46e5'
}

/** Texto sobre a cor principal: branco ou quase preto, o que tiver mais contraste. */
export function brandTextColor(hex: string): string {
  const n = parseInt(brandColorOf(hex).slice(1), 16)
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  const lum = 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2]
  // contraste com branco = 1.05/(lum+.05); com #111 ≈ (lum+.05)/0.0566
  return 1.05 / (lum + 0.05) >= (lum + 0.05) / 0.0566 ? '#ffffff' : '#111111'
}

function luminance(hex: string) {
  const n = parseInt(hex.slice(1), 16)
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2]
}

/** Contraste entre duas cores (WCAG). */
export function contrastRatio(a: string, b: string) {
  const [x, y] = [luminance(brandColorOf(a)), luminance(brandColorOf(b))].sort((m, n) => n - m)
  return (x + 0.05) / (y + 0.05)
}

/** Cor principal usada como TEXTO sobre branco: escurece até ter contraste 4.5:1 (cor clara, tipo amarelo, fica legível). */
export function brandInkColor(hex: string): string {
  let c = brandColorOf(hex)
  for (let i = 0; i < 20 && contrastRatio(c, '#ffffff') < 4.5; i++) {
    const n = parseInt(c.slice(1), 16)
    const d = (v: number) => Math.max(0, Math.round(v * 0.88))
    c = `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map(d).map((v) => v.toString(16).padStart(2, '0')).join('')}`
  }
  return c
}
