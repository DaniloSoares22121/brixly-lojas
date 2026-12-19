'use client'

import { addToCart, openCartDrawer, trackEvent } from './cart-client'

/** "Adicionar" direto do card (só produtos sem cor/tamanho): põe no carrinho e abre a gaveta. */
export default function QuickAdd({ slug, productId }: { slug: string; productId: string }) {
  return (
    <button type="button" onClick={() => { addToCart(slug, { productId, variantId: null, quantity: 1 }); trackEvent(slug, productId, 'add_to_cart'); openCartDrawer() }}
      className="block w-full rounded-[var(--raio-sm)] bg-[var(--loja)] py-2 text-center text-xs font-bold text-[var(--loja-fg)] transition hover:brightness-95 sm:text-sm">
      Adicionar
    </button>
  )
}
