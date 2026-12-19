'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, useTransition } from 'react'
import { IconAlert, IconCard, IconCart, IconImage, IconLock, IconPix, IconTruck } from '@/components/icons'
import { lookupCep } from '@/lib/cep'
import { formatCents, isValidCpf, isValidPhone, maskCep, maskCpf, maskPhone, onlyDigits } from '@/lib/format'
import { placeOrderAction, quoteAction, type QuoteSummary } from '@/app/[loja]/actions'
import { clearCart } from './cart-client'
import { useServerCart } from './CartView'

type Field = 'name' | 'email' | 'phone' | 'cpf' | 'zipcode' | 'street' | 'number' | 'complement' | 'district' | 'city' | 'state'

const input = 'block w-full rounded-xl border-0 bg-white px-3.5 py-3 text-[15px] text-gray-900 ring-1 ring-inset ring-gray-300 outline-none transition placeholder:text-gray-400 focus:ring-2 focus:ring-[var(--loja)]'

export default function CheckoutForm({ slug, homeHref, cartHref, methods }: {
  slug: string; homeHref: string; cartHref: string; methods: { pix: boolean; card: boolean; provider: string }
}) {
  const router = useRouter()
  const { lines, cart } = useServerCart(slug)
  const [f, setF] = useState<Record<Field, string>>({ name: '', email: '', phone: '', cpf: '', zipcode: '', street: '', number: '', complement: '', district: '', city: '', state: '' })
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({})
  const [method, setMethod] = useState<'pix' | 'card'>(methods.pix ? 'pix' : 'card')
  const [quote, setQuote] = useState<QuoteSummary | null>(null)
  const [quoteErr, setQuoteErr] = useState('')
  const [quoting, setQuoting] = useState(false)
  const [cepInfo, setCepInfo] = useState('')
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const [website, setWebsite] = useState('')
  const numberRef = useRef<HTMLInputElement>(null)
  const set = (k: Field, v: string) => {
    setF((o) => ({ ...o, [k]: v }))
    if (errors[k]) setErrors((e) => ({ ...e, [k]: undefined }))
  }

  const cep = onlyDigits(f.zipcode)
  const linesKey = JSON.stringify(lines)

  // CEP completo: endereço automático + frete.
  useEffect(() => {
    if (cep.length !== 8) {
      setQuote(null)
      setQuoteErr('')
      setCepInfo('')
      return
    }
    let alive = true
    lookupCep(cep)
      .then((r) => {
        if (!alive) return
        if (!r) return setCepInfo('CEP não encontrado. Confira o número.')
        setCepInfo('')
        setF((o) => ({ ...o, street: r.street || o.street, district: r.district || o.district, city: r.city || o.city, state: r.state || o.state }))
        if (r.street) setTimeout(() => numberRef.current?.focus(), 50)
      })
      .catch(() => alive && setCepInfo('Não consegui buscar o endereço agora: preencha à mão.'))
    return () => {
      alive = false
    }
  }, [cep])

  useEffect(() => {
    if (cep.length !== 8 || !lines?.length) return
    let alive = true
    setQuoting(true)
    setQuoteErr('')
    quoteAction(slug, lines, cep)
      .then((r) => {
        if (!alive) return
        if (r.ok) setQuote(r.quote)
        else {
          setQuote(null)
          setQuoteErr(r.error)
        }
      })
      .catch(() => alive && setQuoteErr('Não foi possível calcular o frete agora.'))
      .finally(() => alive && setQuoting(false))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cep, linesKey, slug])

  function validate() {
    const e: Partial<Record<Field, string>> = {}
    if (f.name.trim().split(/\s+/).length < 2) e.name = 'Informe nome e sobrenome.'
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) e.email = 'E-mail inválido.'
    if (!isValidPhone(f.phone)) e.phone = 'WhatsApp inválido (com DDD).'
    if (!isValidCpf(f.cpf)) e.cpf = 'CPF inválido.'
    if (cep.length !== 8) e.zipcode = 'CEP precisa de 8 números.'
    if (f.street.trim().length < 2) e.street = 'Informe a rua.'
    if (!f.number.trim()) e.number = 'Informe o número (ou S/N).'
    if (f.district.trim().length < 2) e.district = 'Informe o bairro.'
    if (f.city.trim().length < 2) e.city = 'Informe a cidade.'
    if (!/^[A-Za-z]{2}$/.test(f.state.trim())) e.state = 'UF com 2 letras.'
    setErrors(e)
    return Object.keys(e).length === 0
  }

  function submit(ev: React.FormEvent) {
    ev.preventDefault()
    setError('')
    if (!validate()) {
      setError('Confira os campos destacados.')
      return
    }
    if (!quote || !lines?.length) return
    start(async () => {
      const r = await placeOrderAction(slug, { lines, buyer: f, method, expectedTotalCents: quote.totalCents, website })
      if (r.ok && r.url) {
        clearCart(slug)
        router.push(r.url)
        return
      }
      setError(r.error || 'Não foi possível concluir o pedido.')
      if (r.errors) setErrors(r.errors as Partial<Record<Field, string>>)
      if (r.quote) setQuote(r.quote)
    })
  }

  if (lines === null || (lines.length > 0 && !cart)) return <div className="mt-8 h-64 animate-pulse rounded-2xl bg-gray-100" />
  if (!lines.length || !cart?.items.length) {
    return (
      <div className="mt-10 flex flex-col items-center py-12 text-center">
        <span className="grid size-14 place-items-center rounded-2xl bg-gray-100 text-gray-400"><IconCart className="size-7" /></span>
        <p className="mt-4 font-semibold">Seu carrinho está vazio</p>
        <Link href={homeHref} className="mt-5 rounded-full bg-[var(--loja)] px-6 py-3 text-sm font-semibold text-[var(--loja-fg)]">Ver produtos</Link>
      </div>
    )
  }

  const items = quote?.items ?? cart.items
  const subtotal = quote?.subtotalCents ?? cart.subtotalCents
  const label = (k: Field, text: string, extra?: React.ReactNode) => (
    <span className="mb-1.5 flex items-center justify-between text-sm font-medium text-gray-800">{text}{extra}</span>
  )
  const err = (k: Field) => errors[k] ? <span className="mt-1 flex items-center gap-1 text-xs font-medium text-rose-600"><IconAlert className="size-3.5" />{errors[k]}</span> : null
  const ring = (k: Field) => (errors[k] ? ' ring-rose-400' : '')

  return (
    <form onSubmit={submit} noValidate className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="space-y-8">
        <section className="rounded-[var(--raio)] bg-white p-5 ring-1 ring-gray-200">
          <h2 className="text-base font-bold">1. Seus dados</h2>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <label className="block sm:col-span-2">{label('name', 'Nome completo')}<input autoComplete="name" value={f.name} onChange={(e) => set('name', e.target.value)} className={input + ring('name')} />{err('name')}</label>
            <label className="block">{label('email', 'E-mail')}<input type="email" autoComplete="email" inputMode="email" value={f.email} onChange={(e) => set('email', e.target.value)} className={input + ring('email')} />{err('email')}</label>
            <label className="block">{label('phone', 'WhatsApp')}<input type="tel" autoComplete="tel-national" inputMode="tel" placeholder="(11) 98765-4321" value={f.phone} onChange={(e) => set('phone', maskPhone(e.target.value))} className={input + ring('phone')} />{err('phone')}</label>
            <label className="block">{label('cpf', 'CPF', <span className="text-xs font-normal text-gray-500">para a nota e o envio</span>)}<input inputMode="numeric" placeholder="000.000.000-00" value={f.cpf} onChange={(e) => set('cpf', maskCpf(e.target.value))} className={input + ring('cpf')} />{err('cpf')}</label>
          </div>
        </section>

        <section className="rounded-[var(--raio)] bg-white p-5 ring-1 ring-gray-200">
          <h2 className="text-base font-bold">2. Entrega</h2>
          <div className="mt-3 grid grid-cols-6 gap-4">
            <label className="col-span-6 block sm:col-span-3">{label('zipcode', 'CEP')}<input autoComplete="postal-code" inputMode="numeric" placeholder="00000-000" value={f.zipcode} onChange={(e) => set('zipcode', maskCep(e.target.value))} className={input + ring('zipcode')} />{err('zipcode')}{cepInfo && <span className="mt-1 block text-xs text-amber-700">{cepInfo}</span>}</label>
            <label className="col-span-6 block">{label('street', 'Rua')}<input autoComplete="address-line1" value={f.street} onChange={(e) => set('street', e.target.value)} className={input + ring('street')} />{err('street')}</label>
            <label className="col-span-2 block">{label('number', 'Número')}<input ref={numberRef} value={f.number} onChange={(e) => set('number', e.target.value)} className={input + ring('number')} />{err('number')}</label>
            <label className="col-span-4 block">{label('complement', 'Complemento')}<input autoComplete="address-line2" placeholder="Apto, bloco… (opcional)" value={f.complement} onChange={(e) => set('complement', e.target.value)} className={input} /></label>
            <label className="col-span-6 block sm:col-span-3">{label('district', 'Bairro')}<input value={f.district} onChange={(e) => set('district', e.target.value)} className={input + ring('district')} />{err('district')}</label>
            <label className="col-span-4 block sm:col-span-2">{label('city', 'Cidade')}<input autoComplete="address-level2" value={f.city} onChange={(e) => set('city', e.target.value)} className={input + ring('city')} />{err('city')}</label>
            <label className="col-span-2 block sm:col-span-1">{label('state', 'UF')}<input autoComplete="address-level1" maxLength={2} value={f.state} onChange={(e) => set('state', e.target.value.toUpperCase())} className={input + ring('state')} />{err('state')}</label>
          </div>
        </section>

        <section className="rounded-[var(--raio)] bg-white p-5 ring-1 ring-gray-200">
          <h2 className="text-base font-bold">3. Pagamento</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {methods.pix && (
              <label className={`flex cursor-pointer items-center gap-3 rounded-xl p-4 ring-1 transition ${method === 'pix' ? 'bg-gray-50 ring-2 ring-[var(--loja)]' : 'ring-gray-300'}`}>
                <input type="radio" name="method" checked={method === 'pix'} onChange={() => setMethod('pix')} className="sr-only" />
                <IconPix className="size-6 text-teal-600" />
                <span><span className="block text-sm font-semibold">Pix</span><span className="block text-xs text-gray-500">Aprovação na hora</span></span>
              </label>
            )}
            {methods.card && (
              <label className={`flex cursor-pointer items-center gap-3 rounded-xl p-4 ring-1 transition ${method === 'card' ? 'bg-gray-50 ring-2 ring-[var(--loja)]' : 'ring-gray-300'}`}>
                <input type="radio" name="method" checked={method === 'card'} onChange={() => setMethod('card')} className="sr-only" />
                <IconCard className="size-6 text-gray-700" />
                <span><span className="block text-sm font-semibold">{methods.pix ? 'Cartão de crédito' : 'Pix ou cartão'}</span><span className="block text-xs text-gray-500">Página segura de pagamento</span></span>
              </label>
            )}
          </div>
        </section>

        {/* Campo isca: invisível para pessoas. */}
        <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
          <label>Site<input tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} /></label>
        </div>
      </div>

      <aside className="h-fit rounded-[var(--raio)] bg-white p-5 ring-1 ring-gray-200 lg:sticky lg:top-40">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold">Resumo</h2>
          <Link href={cartHref} className="text-xs font-medium text-gray-600 underline underline-offset-2">Editar carrinho</Link>
        </div>
        <ul className="mt-4 space-y-3">
          {items.map((i) => (
            <li key={i.key} className="flex gap-3">
              <span className="relative size-14 shrink-0 overflow-hidden rounded-lg bg-white ring-1 ring-gray-200">
                {i.image ? <Image src={i.image} alt="" fill sizes="56px" className="object-cover" /> : <span className="grid h-full place-items-center text-gray-300"><IconImage className="size-5" /></span>}
                <span className="absolute -right-1 -top-1 grid min-w-5 place-items-center rounded-full bg-gray-700 px-1 text-[10px] font-bold leading-5 text-white">{i.quantity}</span>
              </span>
              <span className="min-w-0 flex-1 text-sm">
                <span className="line-clamp-2 text-gray-800">{i.title}</span>
                {i.variantName && <span className="block text-xs text-gray-500">{i.variantName}</span>}
              </span>
              <span className="text-sm font-semibold tabular-nums">{formatCents(i.totalCents)}</span>
            </li>
          ))}
        </ul>
        {(quote?.problems.length || cart.problems.length) ? (
          <div className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">{(quote?.problems.length ? quote.problems : cart.problems).map((p) => <p key={p}>{p}</p>)}</div>
        ) : null}
        <dl className="mt-4 space-y-2 border-t border-gray-200 pt-4 text-sm">
          <div className="flex justify-between"><dt className="text-gray-600">Subtotal</dt><dd className="tabular-nums">{formatCents(subtotal)}</dd></div>
          <div className="flex justify-between gap-3">
            <dt className="text-gray-600">Frete</dt>
            <dd className="text-right tabular-nums">
              {quoting ? <span className="text-gray-400">calculando…</span> : quote ? (quote.shippingCents === 0 ? <span className="font-semibold text-emerald-700">Grátis</span> : formatCents(quote.shippingCents)) : <span className="text-gray-400">informe o CEP</span>}
            </dd>
          </div>
          {quote && (quote.shippingService || quote.etaDays != null) && (
            <p className="flex items-start gap-1.5 text-xs text-gray-500"><IconTruck className="mt-px size-3.5 shrink-0" />{[quote.shippingService, quote.etaDays != null ? `chega em até ${quote.etaDays} ${quote.etaDays === 1 ? 'dia útil' : 'dias úteis'} após o envio` : null].filter(Boolean).join(' · ')}</p>
          )}
          <div className="flex justify-between border-t border-gray-200 pt-3 text-base font-bold"><dt>Total</dt><dd className="tabular-nums">{formatCents(quote?.totalCents ?? subtotal)}</dd></div>
        </dl>
        {quoteErr && <p className="mt-3 flex items-start gap-1.5 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700" role="alert"><IconAlert className="mt-0.5 size-4 shrink-0" />{quoteErr}</p>}
        {error && <p className="mt-3 flex items-start gap-1.5 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700" role="alert"><IconAlert className="mt-0.5 size-4 shrink-0" />{error}</p>}
        <button disabled={pending || !quote || quoting} className="mt-5 w-full rounded-[var(--raio-sm)] bg-[var(--destaque)] px-5 py-4 text-base font-extrabold text-[var(--destaque-fg)] transition hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50">
          {pending ? 'Finalizando…' : quote ? `Fazer pedido · ${formatCents(quote.totalCents)}` : 'Informe o CEP para continuar'}
        </button>
        <p className="mt-3 flex items-center justify-center gap-1.5 text-xs text-gray-500"><IconLock className="size-3.5" /> Pagamento processado com segurança</p>
      </aside>
    </form>
  )
}
