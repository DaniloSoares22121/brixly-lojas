'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { IconCart, IconImage, IconMinus, IconPlus, IconTrash, IconX } from '@/components/icons'
import { formatCents } from '@/lib/format'
import { onOpenCartDrawer, writeCart } from './cart-client'
import { useServerCart } from './CartView'

/** Gaveta lateral do carrinho: abre ao adicionar um produto ou pelo ícone do carrinho. */
export default function CartDrawer({ slug, cartHref, checkoutHref }: { slug: string; cartHref: string; checkoutHref: string }) {
  const [open, setOpen] = useState(false)
  const { lines, cart } = useServerCart(slug)
  const closeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => onOpenCartDrawer(() => setOpen(true)), [])
  useEffect(() => {
    if (!open) return
    document.body.style.overflow = 'hidden'
    closeRef.current?.focus()
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('keydown', k)
    return () => { document.body.style.overflow = ''; document.removeEventListener('keydown', k) }
  }, [open])

  function setQty(productId: string, variantId: string | null, q: number) {
    if (!lines) return
    writeCart(slug, lines.map((l) => (l.productId === productId && l.variantId === variantId ? { ...l, quantity: q } : l)).filter((l) => l.quantity > 0))
  }
  const count = cart?.items.reduce((a, i) => a + i.quantity, 0) ?? 0

  return (
    <div className={`fixed inset-0 z-[60] ${open ? '' : 'pointer-events-none'}`} aria-hidden={!open}>
      <div className={`absolute inset-0 bg-black/50 transition-opacity duration-200 ${open ? 'opacity-100' : 'opacity-0'}`} onClick={() => setOpen(false)} />
      <aside role="dialog" aria-modal="true" aria-label="Carrinho" className={`absolute inset-y-0 right-0 flex w-full max-w-md flex-col bg-white text-gray-900 shadow-2xl transition-transform duration-200 ${open ? 'translate-x-0' : 'translate-x-full'}`}>
        <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
          <p className="flex items-center gap-2 text-lg font-bold"><IconCart className="size-5" /> Carrinho {count > 0 && <span className="text-sm font-medium text-gray-500">({count} {count === 1 ? 'item' : 'itens'})</span>}</p>
          <button ref={closeRef} type="button" onClick={() => setOpen(false)} className="grid size-9 place-items-center rounded-lg text-gray-600 hover:bg-gray-100" aria-label="Fechar carrinho"><IconX /></button>
        </div>
        {!cart || !cart.items.length ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
            <span className="grid size-16 place-items-center rounded-full bg-gray-100 text-gray-400"><IconCart className="size-8" /></span>
            <p className="mt-4 font-semibold">{lines === null || (lines.length && !cart) ? 'Carregando…' : 'Seu carrinho está vazio'}</p>
            <button type="button" onClick={() => setOpen(false)} className="mt-5 rounded-lg bg-[var(--loja)] px-6 py-3 text-sm font-bold text-[var(--loja-fg)]">Continuar comprando</button>
          </div>
        ) : (
          <>
            <ul className="flex-1 divide-y divide-gray-100 overflow-y-auto px-5">
              {cart.items.map((i) => (
                <li key={i.key} className="flex gap-3 py-4">
                  <Link href={i.href} onClick={() => setOpen(false)} className="relative size-20 shrink-0 overflow-hidden rounded-lg bg-white ring-1 ring-gray-200">
                    {i.image ? <Image src={i.image} alt="" fill sizes="80px" className="object-contain p-1" /> : <span className="grid h-full place-items-center text-gray-300"><IconImage className="size-6" /></span>}
                  </Link>
                  <div className="flex min-w-0 flex-1 flex-col">
                    <Link href={i.href} onClick={() => setOpen(false)} className="line-clamp-2 text-sm leading-snug">{i.title}</Link>
                    {i.variantName && <p className="text-xs text-gray-500">{i.variantName}</p>}
                    <div className="mt-auto flex items-center justify-between gap-2 pt-2">
                      <div className="flex items-center rounded-lg ring-1 ring-gray-300">
                        <button type="button" onClick={() => setQty(i.productId, i.variantId, i.quantity - 1)} className="grid size-8 place-items-center" aria-label={`Diminuir ${i.title}`}><IconMinus className="size-3.5" /></button>
                        <span className="w-7 text-center text-sm font-semibold tabular-nums">{i.quantity}</span>
                        <button type="button" disabled={i.quantity >= i.maxQuantity} onClick={() => setQty(i.productId, i.variantId, i.quantity + 1)} className="grid size-8 place-items-center disabled:text-gray-300" aria-label={`Aumentar ${i.title}`}><IconPlus className="size-3.5" /></button>
                      </div>
                      <span className="text-sm font-bold tabular-nums">{formatCents(i.totalCents)}</span>
                      <button type="button" onClick={() => setQty(i.productId, i.variantId, 0)} className="grid size-8 place-items-center rounded-lg text-gray-400 hover:text-rose-600" aria-label={`Remover ${i.title}`}><IconTrash className="size-4" /></button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            <div className="border-t border-gray-200 bg-gray-50 px-5 py-4">
              {cart.problems.map((p) => <p key={p} className="mb-2 text-xs text-amber-700">{p}</p>)}
              <div className="flex items-baseline justify-between"><span className="text-sm text-gray-600">Subtotal</span><span className="text-xl font-extrabold tabular-nums">{formatCents(cart.subtotalCents)}</span></div>
              <p className="mt-0.5 text-xs text-gray-500">Frete calculado na finalização, pelo CEP.</p>
              <Link href={checkoutHref} onClick={() => setOpen(false)} className="mt-4 block rounded-[var(--raio-sm)] bg-[var(--destaque)] px-5 py-3.5 text-center text-base font-extrabold text-[var(--destaque-fg)] hover:brightness-95">Finalizar compra</Link>
              <Link href={cartHref} onClick={() => setOpen(false)} className="mt-2 block text-center text-sm font-medium text-gray-600 hover:text-gray-900">Ver carrinho completo</Link>
            </div>
          </>
        )}
      </aside>
    </div>
  )
}
