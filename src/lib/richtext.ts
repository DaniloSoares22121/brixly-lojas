// Descrição com formatação simples (negrito, itálico, listas, títulos, links). O HTML que chega do editor é LIMPO
// por lista de permissões antes de salvar e antes de mostrar: só estas tags, sem atributos (exceto href http/https).

const ALLOWED = new Set(['p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'ul', 'ol', 'li', 'h2', 'h3', 'blockquote', 'a'])
const RENAME: Record<string, string> = { b: 'strong', i: 'em', div: 'p' }

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export function isHtml(s: string | null | undefined) {
  return !!s && /<\/?(p|br|strong|b|em|i|u|ul|ol|li|h2|h3|blockquote|a|div)\b/i.test(s)
}

/** Texto puro (descrições do fornecedor) → HTML com parágrafos e quebras. */
export function textToHtml(text: string | null | undefined) {
  if (!text) return ''
  return text.trim().split(/\n{2,}/).map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`).join('')
}

/** Limpa HTML: tira scripts, estilos, eventos e qualquer tag fora da lista. */
export function sanitizeHtml(input: string | null | undefined): string {
  if (!input) return ''
  let s = String(input).slice(0, 50_000)
  s = s.replace(/<(script|style|iframe|object|embed|template|svg|math)[\s\S]*?<\/\1\s*>/gi, '').replace(/<!--[\s\S]*?-->/g, '')
  const out = s.replace(/<\s*(\/?)\s*([a-z0-9]+)([^>]*)>/gi, (_m, slash: string, tag: string, attrs: string) => {
    let t = tag.toLowerCase()
    t = RENAME[t] ?? t
    if (!ALLOWED.has(t)) return t === 'p' ? '' : ' '
    if (slash) return t === 'br' ? '' : `</${t}>`
    if (t === 'a') {
      const href = attrs.match(/href\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i)
      const url = (href?.[2] ?? href?.[3] ?? href?.[4] ?? '').trim()
      return /^https?:\/\//i.test(url) ? `<a href="${escapeHtml(url)}" rel="nofollow noopener" target="_blank">` : '<a>'
    }
    return t === 'br' ? '<br>' : `<${t}>`
  })
  // sobra de "<" solto vira texto
  return out.replace(/<(?![a-z/])/gi, '&lt;').replace(/(<p>\s*<\/p>)+/g, '').trim()
}

/** HTML → texto (para prévia do Google e buscas). */
export function htmlToText(html: string | null | undefined) {
  return String(html || '').replace(/<br\s*\/?>/gi, ' ').replace(/<\/(p|li|h2|h3)>/gi, ' ').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim()
}

/** Para mostrar/editar: HTML limpo (converte descrição antiga em texto puro). */
export function toDisplayHtml(desc: string | null | undefined) {
  return isHtml(desc) ? sanitizeHtml(desc) : textToHtml(desc)
}
