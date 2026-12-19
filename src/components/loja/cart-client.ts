'use client'
// Carrinho no navegador (localStorage, um por loja). Só guarda QUAIS itens e QUANTOS: preço e título vêm do servidor.
import { useEffect, useState } from 'react'
import { cartKey, sanitizeCart, MAX_QTY, type CartLine } from '@/lib/storefront/cart'

const EVENT = 'bl-carrinho'

export function readCart(slug: string): CartLine[] {
  try {
    return sanitizeCart(JSON.parse(localStorage.getItem(cartKey(slug)) || '[]'))
  } catch {
    return []
  }
}

export function writeCart(slug: string, lines: CartLine[]) {
  try {
    localStorage.setItem(cartKey(slug), JSON.stringify(sanitizeCart(lines)))
  } catch {
    // navegador sem armazenamento (aba anônima antiga): o carrinho dura só nesta página
  }
  window.dispatchEvent(new Event(EVENT))
}

export function addToCart(slug: string, line: CartLine) {
  const lines = readCart(slug)
  const i = lines.findIndex((l) => l.productId === line.productId && l.variantId === line.variantId)
  if (i >= 0) lines[i] = { ...lines[i], quantity: Math.min(MAX_QTY, lines[i].quantity + line.quantity) }
  else lines.push(line)
  writeCart(slug, lines)
}

export function clearCart(slug: string) {
  writeCart(slug, [])
}

/** Itens do carrinho, atualizados quando muda (nesta aba ou em outra). null = ainda não leu (primeira pintura). */
export function useCart(slug: string): CartLine[] | null {
  const [lines, setLines] = useState<CartLine[] | null>(null)
  useEffect(() => {
    const load = () => setLines(readCart(slug))
    load()
    const onStorage = (e: StorageEvent) => e.key === cartKey(slug) && load()
    window.addEventListener(EVENT, load)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener(EVENT, load)
      window.removeEventListener('storage', onStorage)
    }
  }, [slug])
  return lines
}

/** Clique da vitrine (visualização / adicionar ao carrinho) para os relatórios do lojista. */
export function trackEvent(slug: string, productId: string, type: 'view' | 'add_to_cart') {
  try {
    const body = JSON.stringify({ store: slug, product: productId, type })
    if (navigator.sendBeacon) navigator.sendBeacon('/api/loja/eventos', new Blob([body], { type: 'text/plain' }))
    else void fetch('/api/loja/eventos', { method: 'POST', body, keepalive: true })
  } catch {
    // contagem é opcional
  }
}

const OPEN_EVENT = 'bl-carrinho-abrir'

/** Abre a gaveta do carrinho (montada no layout da loja). */
export function openCartDrawer() {
  window.dispatchEvent(new Event(OPEN_EVENT))
}

export function onOpenCartDrawer(fn: () => void) {
  window.addEventListener(OPEN_EVENT, fn)
  return () => window.removeEventListener(OPEN_EVENT, fn)
}
