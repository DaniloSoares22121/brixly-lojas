'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useEffect, useState, useTransition } from 'react'
import { IconCart, IconImage, IconMinus, IconPlus, IconTrash } from '@/components/icons'
import { formatCents } from '@/lib/format'
import { cartAction, type CartSummary } from '@/app/[loja]/actions'
import { useCart, writeCart } from './cart-client'

export function useServerCart(slug: string) {
  const lines = useCart(slug)
  const [cart, setCart] = useState<CartSummary | null>(null)
  const [error, setError] = useState('')
  const [, start] = useTransition()
  const key = JSON.stringify(lines)
  useEffect(() => {
    if (lines === null) return
    if (!lines.length) {
      setCart({ items: [], subtotalCents: 0, problems: [] })
      return
    }
    let alive = true
    start(async () => {
      const r = await cartAction(slug, lines)
      if (!alive) return
      if (!r.ok) return setError(r.error)
      setError('')
      setCart(r.cart)
      // Tira do carrinho o que não existe mais e ajusta quantidades limitadas pelo estoque.
      const fixed = r.cart.items.map((i) => ({ productId: i.productId, variantId: i.variantId, quantity: i.quantity }))
      if (JSON.stringify(fixed) !== JSON.stringify(lines)) writeCart(slug, fixed)
    })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, key])
  return { lines, cart, error }
}

export default function CartView({ slug, homeHref, checkoutHref }: { slug: string; homeHref: string; checkoutHref: string }) {
  const { lines, cart, error } = useServerCart(slug)
  // avisos do servidor ficam visíveis mesmo depois que o carrinho é corrigido
  const [notes, setNotes] = useState<string[]>([])
  useEffect(() => {
    if (cart?.problems.length) setNotes(cart.problems)
  }, [cart])

  function setQty(productId: string, variantId: string | null, q: number) {
    if (!lines) return
    writeCart(slug, lines.map((l) => (l.productId === productId && l.variantId === variantId ? { ...l, quantity: q } : l)).filter((l) => l.quantity > 0))
  }

  if (lines === null || (lines.length > 0 && !cart)) {
    return <div className="mt-8 space-y-3">{[0, 1].map((i) => <div key={i} className="h-28 animate-pulse rounded-2xl bg-gray-100" />)}</div>
  }
  if (!lines.length || !cart?.items.length) {
    return (
      <div className="mt-10 flex flex-col items-center py-12 text-center">
        <span className="grid size-14 place-items-center rounded-2xl bg-gray-100 text-gray-400"><IconCart className="size-7" /></span>
        <p className="mt-4 font-semibold">Seu carrinho está vazio</p>
        {notes.map((n) => <p key={n} className="mt-1 text-sm text-amber-700">{n}</p>)}
        <Link href={homeHref} className="mt-5 rounded-full bg-[var(--loja)] px-6 py-3 text-sm font-semibold text-[var(--loja-fg)]">Ver produtos</Link>
      </div>
    )
  }

  return (
    <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div>
        {(notes.length > 0 || error) && (
          <div className="mb-4 space-y-1 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800 ring-1 ring-amber-200" role="status">
            {error && <p>{error}</p>}
            {notes.map((n) => <p key={n}>{n}</p>)}
          </div>
        )}
        <ul className="divide-y divide-gray-100 rounded-[var(--raio)] bg-white px-4 ring-1 ring-gray-200">
          {cart.items.map((i) => (
            <li key={i.key} className="flex gap-4 py-4">
              <Link href={i.href} className="relative size-24 shrink-0 overflow-hidden rounded-xl bg-gray-100 sm:size-28">
                {i.image ? <Image src={i.image} alt="" fill sizes="112px" className="object-cover" /> : <span className="grid h-full place-items-center text-gray-300"><IconImage className="size-7" /></span>}
              </Link>
              <div className="flex min-w-0 flex-1 flex-col">
                <Link href={i.href} className="line-clamp-2 text-sm font-medium text-gray-900">{i.title}</Link>
                {i.variantName && <p className="mt-0.5 text-xs text-gray-500">{i.variantName}</p>}
                <p className="mt-1 text-sm font-semibold tabular-nums">{formatCents(i.unitPriceCents)}</p>
                <div className="mt-auto flex items-center justify-between gap-3 pt-2">
                  <div className="flex items-center rounded-lg ring-1 ring-gray-300">
                    <button type="button" onClick={() => setQty(i.productId, i.variantId, i.quantity - 1)} className="grid size-8 place-items-center text-gray-700" aria-label="Diminuir"><IconMinus className="size-3.5" /></button>
                    <span className="w-7 text-center text-sm font-semibold tabular-nums">{i.quantity}</span>
                    <button type="button" onClick={() => setQty(i.productId, i.variantId, Math.min(i.maxQuantity, i.quantity + 1))} disabled={i.quantity >= i.maxQuantity} className="grid size-8 place-items-center text-gray-700 disabled:text-gray-300" aria-label="Aumentar"><IconPlus className="size-3.5" /></button>
                  </div>
                  <button type="button" onClick={() => setQty(i.productId, i.variantId, 0)} className="inline-flex items-center gap-1 text-xs font-medium text-gray-500 hover:text-rose-600"><IconTrash className="size-3.5" /> Remover</button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      </div>
      <aside className="h-fit rounded-[var(--raio)] bg-white p-5 ring-1 ring-gray-200 lg:sticky lg:top-40">
        <div className="flex justify-between text-sm"><span className="text-gray-600">Subtotal</span><span className="font-semibold tabular-nums">{formatCents(cart.subtotalCents)}</span></div>
        <p className="mt-1 text-xs text-gray-500">O frete é calculado no próximo passo, pelo seu CEP.</p>
        <Link href={checkoutHref} className="mt-5 block rounded-[var(--raio-sm)] bg-[var(--destaque)] px-5 py-4 text-center text-base font-extrabold text-[var(--destaque-fg)] hover:brightness-95">Finalizar compra</Link>
        <Link href={homeHref} className="mt-3 block text-center text-sm font-medium text-gray-600 hover:text-gray-900">Continuar comprando</Link>
      </aside>
    </div>
  )
}
