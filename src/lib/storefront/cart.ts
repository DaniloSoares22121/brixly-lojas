// Carrinho da vitrine (puro: navegador e servidor). No navegador fica no localStorage, por loja. O servidor só aceita
// do navegador QUAIS itens e QUANTOS — preço, título e frete são sempre lidos de novo do banco/fornecedor.

export interface CartLine { productId: string; variantId: string | null; quantity: number }

export const MAX_LINES = 30
export const MAX_QTY = 20

export const cartKey = (slug: string) => `bl_carrinho_${slug}`

/** Limpa o que veio do navegador: ids no formato certo, quantidade 1..20, junta linhas repetidas, no máx. 30 linhas. */
export function sanitizeCart(input: unknown): CartLine[] {
  if (!Array.isArray(input)) return []
  const out = new Map<string, CartLine>()
  for (const raw of input.slice(0, 100)) {
    if (!raw || typeof raw !== 'object') continue
    const r = raw as Record<string, unknown>
    const productId = typeof r.productId === 'string' && /^[a-z0-9]{10,40}$/i.test(r.productId) ? r.productId : null
    const variantId = typeof r.variantId === 'string' && /^[a-z0-9]{10,40}$/i.test(r.variantId) ? r.variantId : null
    const q = Math.floor(Number(r.quantity))
    if (!productId || !Number.isFinite(q) || q < 1) continue
    const key = `${productId}:${variantId || ''}`
    const prev = out.get(key)
    const quantity = Math.min(MAX_QTY, (prev?.quantity || 0) + q)
    out.set(key, { productId, variantId, quantity })
    if (out.size >= MAX_LINES) break
  }
  return [...out.values()]
}
