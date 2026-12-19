// SEO da vitrine (funções puras: servidor, navegador e testes).
//
//  - Campos salvos pelo lojista (seoTitle / seoDescription / seoKeywords) vencem; nulos = gerado automaticamente.
//  - Sugestão automática segue a dica do próprio Drop System: palavra-chave principal no INÍCIO do título
//    ("Camiseta Masculina Algodão Gospel Cruz"), e o Google corta título em ~60 caracteres e descrição em ~155.
//  - Nota de SEO (0–100) com dicas em português simples, mostrada no painel ao lado da prévia do Google.

export const TITLE_MAX = 60
export const DESCRIPTION_MAX = 155
export const KEYWORDS_MAX = 10
const KEYWORD_LEN_MAX = 40

const STOPWORDS = new Set([
  'a', 'o', 'as', 'os', 'um', 'uma', 'uns', 'umas', 'de', 'da', 'do', 'das', 'dos', 'e', 'em', 'na', 'no', 'nas', 'nos', 'para', 'pra',
  'por', 'com', 'sem', 'ao', 'aos', 'à', 'às', 'que', 'se', 'ou', 'mais', 'muito', 'sua', 'seu', 'suas', 'seus', 'lisa', 'liso',
  'estampado', 'estampada', 'ref', 'kl', '-', '/', '|',
])

/** Sem acento e minúsculo (para comparar palavras-chave). */
export function fold(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

/** Espaços normalizados. */
function squish(s: string | null | undefined): string {
  return String(s ?? '').replace(/\s+/g, ' ').trim()
}

/** Corta no limite sem quebrar palavra, com reticências. */
export function clip(text: string | null | undefined, max: number): string {
  const s = squish(text)
  if (s.length <= max) return s
  const cut = s.slice(0, max - 1)
  const sp = cut.lastIndexOf(' ')
  return `${(sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,.;:–—-]+$/, '')}…`
}

/** "Título De Produto" quando vem todo em maiúsculas do fornecedor ("CAMISETA OVERSIZED - LISA"). */
export function tidyTitle(title: string): string {
  const s = squish(title)
  const letters = s.replace(/[^A-Za-zÀ-ÿ]/g, '')
  if (letters.length < 4 || letters !== letters.toUpperCase()) return s
  return s.toLowerCase().replace(/(^|[\s(/-])([a-zà-ÿ])/g, (_, a: string, b: string) => a + b.toUpperCase())
}

/** Texto do lojista → lista limpa: separa por vírgula/linha, sem repetição (ignora acento), no máximo 10. */
export function parseKeywords(text: string | null | undefined): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of String(text ?? '').split(/[,;\n]+/)) {
    const k = squish(raw).replace(/^#/, '').slice(0, KEYWORD_LEN_MAX).trim()
    const key = fold(k)
    if (!k || seen.has(key)) continue
    seen.add(key)
    out.push(k)
    if (out.length >= KEYWORDS_MAX) break
  }
  return out
}

export function joinKeywords(list: string[]): string {
  return parseKeywords(list.join(', ')).join(', ')
}

/** Palavras que contam (sem preposição, número solto ou palavra de 1–2 letras). */
function words(s: string): string[] {
  return squish(s).split(/[\s,.;:()/|+–—-]+/).filter((w) => w.length > 2 && !STOPWORDS.has(fold(w)) && !/^\d+$/.test(w))
}

export interface ProductSeoInput {
  title: string
  description?: string | null
  categoryName?: string | null
  storeName: string
  colors?: string[]
  pix?: boolean
}

export interface SeoFields { title: string; description: string; keywords: string }

/** Primeira frase útil de um texto (sem HTML). */
function firstSentence(text: string | null | undefined, max = 110): string {
  const s = squish(String(text ?? '').replace(/<[^>]+>/g, ' '))
  if (!s) return ''
  const m = s.match(/^(.{20,}?[.!?])(\s|$)/)
  return clip(m ? m[1] : s, max)
}

/** Sugestão de SEO de um produto. */
export function suggestProductSeo(p: ProductSeoInput): SeoFields {
  const name = tidyTitle(p.title)
  const store = squish(p.storeName)
  const title = `${name} | ${store}`.length <= TITLE_MAX ? `${name} | ${store}` : clip(name, TITLE_MAX)
  const intro = firstSentence(p.description)
  const tail = p.pix === false ? 'Entrega para todo o Brasil.' : 'Entrega para todo o Brasil e pagamento no Pix.'
  const description = clip(`${name}${intro ? `: ${intro.replace(/[.!?…]$/, '')}.` : ` na ${store}.`} ${tail}`, DESCRIPTION_MAX)
  const base = words(name)
  const kw = [
    base.slice(0, 3).join(' '),
    base.slice(0, 2).join(' '),
    p.categoryName ? tidyTitle(p.categoryName) : '',
    ...(p.colors || []).slice(0, 3).map((c) => `${base[0] ?? name} ${c}`),
    `comprar ${base.slice(0, 2).join(' ')}`,
    store,
  ]
  return { title, description, keywords: joinKeywords(kw.map((k) => k.toLowerCase()).filter((k) => k.trim().length > 2)) }
}

/** Sugestão de SEO de uma categoria. */
export function suggestCategorySeo(c: { name: string; storeName: string; count?: number }): SeoFields {
  const name = tidyTitle(c.name)
  const t = `${name} | ${squish(c.storeName)}`
  const title = t.length <= TITLE_MAX ? t : clip(name, TITLE_MAX)
  const qty = c.count ? `${c.count} modelos de ` : ''
  const description = clip(`Confira ${qty}${name.toLowerCase()} na ${squish(c.storeName)}. Escolha cor e tamanho, compre com segurança e receba em todo o Brasil.`, DESCRIPTION_MAX)
  const base = words(name).join(' ').toLowerCase()
  return { title, description, keywords: joinKeywords([base, `comprar ${base}`, `${base} online`, `${base} barato`]) }
}

/** Sugestão de SEO da loja (página inicial). */
export function suggestStoreSeo(s: { name: string; tagline?: string | null; categories?: string[] }): SeoFields {
  const name = squish(s.name)
  const cats = (s.categories || []).slice(0, 3).map((c) => tidyTitle(c))
  const tag = squish(s.tagline)
  const t = tag ? `${name} | ${tag}` : cats.length ? `${name} | ${cats.join(', ')}` : name
  const title = t.length <= TITLE_MAX ? t : clip(t, TITLE_MAX)
  const list = cats.length ? ` ${cats.join(', ')} e mais.` : ''
  const description = clip(`${tag ? `${tag.replace(/[.!?]$/, '')}. ` : ''}Compre na ${name}:${list || ' novidades toda semana.'} Entrega para todo o Brasil e compra segura.`, DESCRIPTION_MAX)
  return { title, description, keywords: joinKeywords([name.toLowerCase(), ...cats.map((c) => c.toLowerCase()), 'loja online']) }
}

/** O que vale na página: o salvo pelo lojista ou a sugestão. */
export function effectiveSeo(saved: { seoTitle?: string | null; seoDescription?: string | null; seoKeywords?: string | null }, auto: SeoFields) {
  return {
    title: squish(saved.seoTitle) || auto.title,
    description: squish(saved.seoDescription) || auto.description,
    keywords: parseKeywords(saved.seoKeywords || auto.keywords),
  }
}

export type SeoCheck = { ok: boolean; label: string; tip?: string; weight: number }

/** Nota de SEO (0–100) com o que falta, em linguagem de lojista. */
export function seoScore(input: { title: string; description: string; keywords: string[]; images?: number; bodyLength?: number }): { score: number; checks: SeoCheck[]; level: 'bom' | 'medio' | 'fraco' } {
  const t = squish(input.title)
  const d = squish(input.description)
  const main = input.keywords[0] ? fold(input.keywords[0]) : ''
  const firstWords = fold(t).split(/[|·–—-]/)[0]
  const checks: SeoCheck[] = [
    { weight: 20, ok: t.length >= 25 && t.length <= TITLE_MAX, label: 'Título entre 25 e 60 letras', tip: t.length > TITLE_MAX ? `O Google corta depois de ${TITLE_MAX} letras (tem ${t.length}).` : `Título curto demais (${t.length} letras): diga o que é, para quem e o diferencial.` },
    { weight: 20, ok: d.length >= 70 && d.length <= DESCRIPTION_MAX, label: 'Descrição entre 70 e 155 letras', tip: d.length > DESCRIPTION_MAX ? `O Google mostra até ~${DESCRIPTION_MAX} letras (tem ${d.length}).` : `Descrição curta (${d.length} letras): fale do produto, entrega e pagamento.` },
    { weight: 15, ok: input.keywords.length >= 3, label: 'Pelo menos 3 palavras-chave', tip: 'Pense em como o cliente procura no Google: "camiseta oversized preta", "camiseta gospel"…' },
    { weight: 20, ok: !!main && firstWords.includes(main.split(' ')[0]), label: 'Palavra-chave principal no início do título', tip: 'Comece o título pela palavra que o cliente digita (ex.: "Camiseta Oversized…").' },
    { weight: 10, ok: !!main && fold(d).includes(main.split(' ')[0]), label: 'Palavra-chave aparece na descrição', tip: 'Repita a palavra-chave principal uma vez na descrição.' },
  ]
  if (input.images !== undefined) checks.push({ weight: 10, ok: input.images >= 2, label: 'Duas fotos ou mais', tip: 'Produtos com várias fotos aparecem melhor no Google Imagens e vendem mais.' })
  if (input.bodyLength !== undefined) checks.push({ weight: 5, ok: input.bodyLength >= 200, label: 'Descrição do produto com 200+ letras', tip: 'Conte material, caimento, medidas e cuidados: o Google valoriza texto próprio.' })
  const total = checks.reduce((a, c) => a + c.weight, 0)
  const score = Math.round((checks.reduce((a, c) => a + (c.ok ? c.weight : 0), 0) / total) * 100)
  return { score, checks, level: score >= 80 ? 'bom' : score >= 50 ? 'medio' : 'fraco' }
}

/** Campos de SEO vindos do painel → o que vai para o banco (vazio = null = automático) ou erros por campo. */
export function cleanSeoInput(raw: { title?: unknown; description?: unknown; keywords?: unknown }): {
  data: { seoTitle: string | null; seoDescription: string | null; seoKeywords: string | null }
  errors: Record<string, string>
} {
  const title = squish(String(raw.title ?? ''))
  const description = squish(String(raw.description ?? ''))
  const keywords = joinKeywords(parseKeywords(String(raw.keywords ?? '').slice(0, 2000)))
  const errors: Record<string, string> = {}
  if (title.length > 90) errors.seoTitle = 'Título do Google muito longo (máx. 90; o ideal é até 60).'
  if (description.length > 300) errors.seoDescription = 'Descrição do Google muito longa (máx. 300; o ideal é até 155).'
  return { data: { seoTitle: title || null, seoDescription: description || null, seoKeywords: keywords || null }, errors }
}
