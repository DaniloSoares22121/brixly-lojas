'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useState } from 'react'
import { IconCart, IconMinus, IconPlus, IconTruck } from '@/components/icons'
import { formatCents, maskCep, onlyDigits } from '@/lib/format'
import { swatchColor } from '@/lib/storefront/filters'
import { quoteAction, type QuoteSummary } from '@/app/[loja]/actions'
import { addToCart, openCartDrawer, trackEvent } from './cart-client'
import { flyToCart } from './fx'
import { COLOR_EVENT } from './Gallery'
import { Price } from './ProductCard'

type Variant = { id: string; name: string; color: string | null; size: string | null; priceCents: number | null; stock: number | null }

export default function ProductBuy({ slug, product, checkoutHref, pix }: {
  slug: string
  product: { id: string; title: string; priceCents: number; compareAtCents: number | null; stock: number | null; variants: Variant[] }
  checkoutHref: string
  pix: boolean
}) {
  const router = useRouter()
  const vs = product.variants
  const colors = useMemo(() => [...new Set(vs.map((v) => v.color).filter((c): c is string => !!c))], [vs])
  const sizes = useMemo(() => [...new Set(vs.map((v) => v.size).filter((s): s is string => !!s))], [vs])
  const named = !colors.length && !sizes.length && vs.length > 0
  const [color, setColor] = useState<string | null>(colors.length === 1 ? colors[0] : null)
  const pickColor = (c: string) => {
    setColor(c)
    setWarn('')
    window.dispatchEvent(new CustomEvent(COLOR_EVENT, { detail: c }))
  }
  const [size, setSize] = useState<string | null>(sizes.length === 1 ? sizes[0] : null)
  const [variantId, setVariantId] = useState<string | null>(vs.length === 1 ? vs[0].id : null)
  const [qty, setQty] = useState(1)
  const [warn, setWarn] = useState('')
  const [cep, setCep] = useState('')
  const [quote, setQuote] = useState<QuoteSummary | null>(null)
  const [quoteErr, setQuoteErr] = useState('')
  const [quoting, setQuoting] = useState(false)

  useEffect(() => trackEvent(slug, product.id, 'view'), [slug, product.id])
  useEffect(() => {
    try {
      const saved = localStorage.getItem('bl_cep')
      if (saved) setCep(maskCep(saved))
    } catch {
      // sem armazenamento
    }
  }, [])

  const variant: Variant | null = !vs.length ? null : named
    ? vs.find((v) => v.id === variantId) ?? null
    : vs.find((v) => (colors.length ? v.color === color : true) && (sizes.length ? v.size === size : true)) ?? null
  const stock = vs.length ? variant?.stock ?? null : product.stock
  const soldOut = vs.length ? (variant ? variant.stock === 0 : vs.every((v) => v.stock === 0)) : product.stock === 0
  const price = variant?.priceCents ?? product.priceCents
  const maxQty = Math.min(20, stock ?? 20)
  const colorOk = (c: string) => vs.some((v) => v.color === c && (!size || !sizes.length || v.size === size) && v.stock !== 0)
  const sizeOk = (s: string) => vs.some((v) => v.size === s && (!color || !colors.length || v.color === color) && v.stock !== 0)

  function need() {
    if (vs.length && !variant) {
      setWarn(named ? 'Escolha uma opção.' : `Escolha ${[colors.length && !color ? 'a cor' : '', sizes.length && !size ? 'o tamanho' : ''].filter(Boolean).join(' e ')}.`)
      return false
    }
    return true
  }

  function add(goCheckout: boolean) {
    if (!need() || soldOut) return
    setWarn('')
    addToCart(slug, { productId: product.id, variantId: variant?.id ?? null, quantity: Math.min(qty, maxQty) })
    trackEvent(slug, product.id, 'add_to_cart')
    if (goCheckout) router.push(checkoutHref)
    else {
      // A foto da galeria que está à vista (o carrossel tem várias lado a lado).
      const box = document.querySelector('[data-galeria]')?.getBoundingClientRect()
      const shown = [...document.querySelectorAll('[data-galeria] img')].find((img) => { const r = img.getBoundingClientRect(); return box && r.width > 0 && Math.abs(r.left - box.left) < r.width / 2 })
      void flyToCart(shown).then(openCartDrawer)
    }
  }

  async function calcShipping(e: React.FormEvent) {
    e.preventDefault()
    setQuote(null)
    setQuoteErr('')
    const d = onlyDigits(cep)
    if (d.length !== 8) return setQuoteErr('Digite um CEP com 8 números.')
    if (!need()) return
    try {
      localStorage.setItem('bl_cep', d)
    } catch {
      // sem armazenamento
    }
    setQuoting(true)
    const r = await quoteAction(slug, [{ productId: product.id, variantId: variant?.id ?? null, quantity: qty }], d).catch(() => ({ ok: false as const, error: 'Não foi possível calcular agora.' }))
    setQuoting(false)
    if (r.ok) setQuote(r.quote)
    else setQuoteErr(r.error)
  }

  const btn = (active: boolean, ok: boolean) =>
    `min-w-12 rounded-[var(--raio-sm)] px-4 py-2.5 text-sm font-semibold ring-1 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--loja)] ${active ? 'bg-gray-900 text-white ring-gray-900' : ok ? 'bg-white text-gray-800 ring-gray-300 hover:ring-gray-600' : 'bg-gray-50 text-gray-400 ring-gray-200 line-through'}`

  return (
    <div className="space-y-6">
      <div className="rounded-[var(--raio-sm)] bg-gray-50 p-4">
        <Price cents={price} compareAt={product.compareAtCents} size="lg" />
        {pix && !soldOut && <p className="mt-1 text-sm text-gray-600">à vista no Pix</p>}
        {stock == null && !soldOut && vs.length > 0 && variant && <p className="mt-1 text-xs text-gray-500">Sob encomenda</p>}
        {stock != null && stock > 0 && stock <= 5 && <p className="mt-1 text-sm font-semibold text-amber-700">Últimas {stock} unidades</p>}
      </div>

      {colors.length > 0 && (
        <fieldset>
          <legend className="mb-2 text-sm font-bold">Cor: <span className="font-normal text-gray-700">{color || 'escolha'}</span></legend>
          <div className="flex flex-wrap gap-2">
            {colors.map((c) => {
              const sw = swatchColor(c)
              const ok = colorOk(c)
              return sw ? (
                <button key={c} type="button" title={c} aria-label={`${c}${ok ? '' : ' (esgotada)'}`} aria-pressed={color === c} onClick={() => pickColor(c)}
                  className={`relative size-10 rounded-full ring-offset-2 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--loja)] ${color === c ? 'ring-2 ring-gray-900' : 'ring-1 ring-gray-300 hover:ring-gray-600'} ${ok ? '' : 'opacity-40'}`}
                  style={{ backgroundColor: sw }}>
                  {!ok && <span className="absolute left-1/2 top-1/2 h-px w-11 -translate-x-1/2 -translate-y-1/2 -rotate-45 bg-gray-700" aria-hidden />}
                </button>
              ) : (
                <button key={c} type="button" onClick={() => pickColor(c)} aria-pressed={color === c} className={btn(color === c, ok)}>{c}</button>
              )
            })}
          </div>
        </fieldset>
      )}
      {sizes.length > 0 && (
        <fieldset>
          <legend className="mb-2 text-sm font-bold">Tamanho: <span className="font-normal text-gray-700">{size || 'escolha'}</span></legend>
          <div className="flex flex-wrap gap-2">
            {sizes.map((s) => <button key={s} type="button" onClick={() => { setSize(s); setWarn('') }} aria-pressed={size === s} className={btn(size === s, sizeOk(s))}>{s}</button>)}
          </div>
        </fieldset>
      )}
      {named && (
        <fieldset>
          <legend className="mb-2 text-sm font-bold">Opção</legend>
          <div className="flex flex-wrap gap-2">
            {vs.map((v) => <button key={v.id} type="button" onClick={() => { setVariantId(v.id); setWarn('') }} aria-pressed={variantId === v.id} className={btn(variantId === v.id, v.stock !== 0)}>{v.name}</button>)}
          </div>
        </fieldset>
      )}

      {!soldOut && (
        <div className="flex items-center gap-3">
          <span className="text-sm font-bold">Quantidade</span>
          <div className="flex items-center rounded-[var(--raio-sm)] bg-white ring-1 ring-gray-300">
            <button type="button" onClick={() => setQty((q) => Math.max(1, q - 1))} className="grid size-11 place-items-center text-gray-700 disabled:text-gray-300" disabled={qty <= 1} aria-label="Diminuir"><IconMinus className="size-4" /></button>
            <span className="w-8 text-center text-base font-bold tabular-nums" aria-live="polite">{qty}</span>
            <button type="button" onClick={() => setQty((q) => Math.min(maxQty, q + 1))} className="grid size-11 place-items-center text-gray-700 disabled:text-gray-300" disabled={qty >= maxQty} aria-label="Aumentar"><IconPlus className="size-4" /></button>
          </div>
        </div>
      )}

      {warn && <p className="text-sm font-semibold text-rose-600" role="alert">{warn}</p>}

      {soldOut && (!vs.length || variant || vs.every((v) => v.stock === 0)) ? (
        <p className="rounded-[var(--raio-sm)] bg-gray-100 px-4 py-4 text-center text-sm font-bold text-gray-600">{variant ? 'Esta opção esgotou' : 'Produto esgotado'}</p>
      ) : (
        <div className="grid gap-2.5">
          <button type="button" onClick={() => add(true)} className="rounded-[var(--raio-sm)] bg-[var(--destaque)] px-5 py-4 text-base font-extrabold uppercase tracking-wide text-[var(--destaque-fg)] shadow-sm transition hover:brightness-95 active:brightness-90">Comprar agora</button>
          <button type="button" onClick={() => add(false)} className="flex items-center justify-center gap-2 rounded-[var(--raio-sm)] border-2 border-[var(--loja)] bg-white px-5 py-3.5 text-sm font-bold text-[var(--loja-ink)] transition hover:bg-[var(--loja)] hover:text-[var(--loja-fg)]"><IconCart className="size-5" /> Adicionar ao carrinho</button>
        </div>
      )}

      <form onSubmit={calcShipping} className="rounded-[var(--raio-sm)] p-4 ring-1 ring-gray-200">
        <label htmlFor="cep-produto" className="flex items-center gap-2 text-sm font-bold"><IconTruck className="size-5" /> Calcular frete e prazo</label>
        <div className="mt-2.5 flex gap-2">
          <input id="cep-produto" value={cep} onChange={(e) => setCep(maskCep(e.target.value))} inputMode="numeric" autoComplete="postal-code" placeholder="00000-000"
            className="w-full rounded-[var(--raio-sm)] border-0 px-3.5 py-2.5 text-[15px] ring-1 ring-gray-300 outline-none focus:ring-2 focus:ring-[var(--loja)]" />
          <button disabled={quoting} className="shrink-0 rounded-[var(--raio-sm)] bg-gray-900 px-4 text-sm font-bold text-white disabled:opacity-60">{quoting ? '…' : 'Calcular'}</button>
        </div>
        <a href="https://buscacepinter.correios.com.br/app/endereco/index.php" target="_blank" rel="noopener" className="mt-1.5 inline-block text-xs text-gray-500 underline">Não sei meu CEP</a>
        {quoteErr && <p className="mt-2 text-sm text-rose-600" role="alert">{quoteErr}</p>}
        {quote && (
          <div className="mt-3 flex items-center justify-between gap-3 rounded-[var(--raio-sm)] bg-gray-50 px-3 py-2.5 text-sm" role="status">
            <span>
              <span className="block font-semibold">{quote.shippingService || 'Entrega'}</span>
              {quote.etaDays != null && <span className="text-xs text-gray-600">Chega em até {quote.etaDays} {quote.etaDays === 1 ? 'dia útil' : 'dias úteis'} após o envio</span>}
            </span>
            <span className="font-bold tabular-nums">{quote.shippingCents === 0 ? 'Grátis' : formatCents(quote.shippingCents)}</span>
          </div>
        )}
      </form>
    </div>
  )
}
