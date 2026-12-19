'use client'

import { addToCart, openCartDrawer, trackEvent } from './cart-client'
import { flyToCart } from './fx'

/** "Adicionar" direto do card (só produtos sem cor/tamanho): põe no carrinho e abre a gaveta. */
export default function QuickAdd({ slug, productId }: { slug: string; productId: string }) {
  return (
    <button type="button" onClick={(e) => {
      addToCart(slug, { productId, variantId: null, quantity: 1 })
      trackEvent(slug, productId, 'add_to_cart')
      // A foto voa até o carrinho e só então a gaveta abre.
      void flyToCart(e.currentTarget.closest('article')).then(openCartDrawer)
    }}
      className="block w-full rounded-[var(--raio-sm)] bg-[var(--loja)] py-2 text-center text-xs font-bold text-[var(--loja-fg)] transition hover:brightness-95 active:scale-[.97] sm:text-sm">
      Adicionar
    </button>
  )
}
