'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useId, useRef, useState } from 'react'
import { IconCart, IconChevronDown, IconMenu, IconSearch, IconWhatsapp, IconX } from '@/components/icons'
import { formatCents } from '@/lib/format'
import { suggestAction, type Suggestion } from '@/app/[loja]/actions'
import { openCartDrawer, useCart } from './cart-client'
import { onCartPulse } from './fx'

type Cat = { name: string; href: string; image: string | null; count: number }

function Search({ slug, searchHref, big }: { slug: string; searchHref: string; big?: boolean }) {
  const router = useRouter()
  const params = useSearchParams()
  const [q, setQ] = useState(params.get('q') || '')
  const [items, setItems] = useState<Suggestion[]>([])
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const box = useRef<HTMLDivElement>(null)
  const listId = useId()

  useEffect(() => {
    const term = q.trim()
    if (term.length < 2) return setItems([])
    let alive = true
    const t = setTimeout(() => suggestAction(slug, term).then((r) => alive && (setItems(r), setActive(-1))).catch(() => {}), 220)
    return () => { alive = false; clearTimeout(t) }
  }, [q, slug])
  useEffect(() => {
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])

  function go(e?: React.FormEvent) {
    e?.preventDefault()
    setOpen(false)
    if (active >= 0 && items[active]) return router.push(items[active].href)
    const term = q.trim()
    if (term) router.push(`${searchHref}?q=${encodeURIComponent(term)}`)
  }

  return (
    <div ref={box} className="relative w-full">
      <form role="search" onSubmit={go} className="relative">
        <input value={q} onChange={(e) => { setQ(e.target.value); setOpen(true) }} onFocus={() => setOpen(true)} type="search" enterKeyHint="search" placeholder="O que você procura?" aria-label="Buscar produtos"
          role="combobox" aria-expanded={open && items.length > 0} aria-controls={listId} aria-autocomplete="list"
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(items.length - 1, a + 1)) }
            if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(-1, a - 1)) }
            if (e.key === 'Escape') setOpen(false)
          }}
          className={`block w-full rounded-lg border-0 bg-white pl-4 pr-12 text-[15px] text-gray-900 shadow-sm outline-none ring-1 ring-black/5 placeholder:text-gray-500 focus:ring-2 focus:ring-white/70 ${big ? 'h-11' : 'h-10'}`} />
        <button aria-label="Buscar" className="absolute inset-y-0 right-0 grid w-12 place-items-center rounded-r-lg text-gray-600 hover:text-gray-900"><IconSearch className="size-5" /></button>
      </form>
      {open && items.length > 0 && (
        <ul id={listId} role="listbox" className="absolute inset-x-0 top-full z-50 mt-1.5 overflow-hidden rounded-xl bg-white py-1 text-gray-900 shadow-2xl ring-1 ring-black/10">
          {items.map((s, i) => (
            <li key={s.id} role="option" aria-selected={i === active}>
              <Link href={s.href} onClick={() => setOpen(false)} className={`flex items-center gap-3 px-3 py-2 ${i === active ? 'bg-gray-100' : 'hover:bg-gray-50'}`}>
                <span className="relative size-11 shrink-0 overflow-hidden rounded-md bg-white ring-1 ring-gray-100">{s.image && <Image src={s.image} alt="" fill sizes="44px" className="object-contain" />}</span>
                <span className="min-w-0 flex-1 truncate text-sm">{s.title}</span>
                <span className="text-sm font-semibold tabular-nums">{formatCents(s.priceCents)}</span>
              </Link>
            </li>
          ))}
          <li><button type="button" onClick={() => go()} className="w-full px-3 py-2.5 text-left text-sm font-semibold text-[var(--loja-ink)] hover:bg-gray-50">Ver todos os resultados para “{q.trim()}”</button></li>
        </ul>
      )}
    </div>
  )
}

export default function StoreHeader({ slug, name, logoUrl, logoLightUrl, home, cartHref, searchHref, announcement, categories, allHref, whatsapp }: {
  slug: string; name: string; logoUrl: string | null; logoLightUrl?: string | null; home: string; cartHref: string; searchHref: string; announcement: string | null
  categories: Cat[]; allHref: string; whatsapp: string | null
}) {
  const lines = useCart(slug)
  const count = lines?.reduce((a, l) => a + l.quantity, 0) ?? 0
  const [menu, setMenu] = useState(false)
  const [drawer, setDrawer] = useState(false)
  const [bump, setBump] = useState(0)
  useEffect(() => onCartPulse(() => setBump((n) => n + 1)), [])
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!menu) return
    const close = (e: MouseEvent | KeyboardEvent) => (e instanceof KeyboardEvent ? e.key === 'Escape' : !menuRef.current?.contains(e.target as Node)) && setMenu(false)
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close) }
  }, [menu])
  useEffect(() => {
    if (!drawer) return
    document.body.style.overflow = 'hidden'
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setDrawer(false)
    document.addEventListener('keydown', k)
    return () => { document.body.style.overflow = ''; document.removeEventListener('keydown', k) }
  }, [drawer])

  const logo = (
    <Link href={home} className="flex min-w-0 shrink-0 items-center gap-2.5 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-white" aria-label={`${name} — início`}>
      {logoLightUrl ? (
        // logo na versão clara: direto sobre a cor da loja
        <Image src={logoLightUrl} alt="" width={140} height={40} priority className="h-10 w-auto max-w-[150px] object-contain" />
      ) : logoUrl ? (
        <span className="grid h-10 shrink-0 place-items-center rounded-[var(--raio-sm)] bg-white px-2"><Image src={logoUrl} alt="" width={120} height={36} className="h-8 w-auto max-w-[110px] object-contain" /></span>
      ) : (
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-white/15 text-lg font-black">{name.slice(0, 1).toUpperCase()}</span>
      )}
      <span className="truncate text-lg font-extrabold tracking-tight">{name}</span>
    </Link>
  )
  const cart = (
    <button type="button" onClick={openCartDrawer} className="relative flex items-center gap-2 rounded-lg px-2 py-2 hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-white" aria-label={`Abrir carrinho${count ? `, ${count} ${count === 1 ? 'item' : 'itens'}` : ''}`}>
      <span key={bump} data-cart-target className={`relative ${bump ? 'carrinho-pulo' : ''}`}><IconCart className="size-7" />
        {count > 0 && <span key={count} className="badge-pop absolute -right-2 -top-1.5 grid min-w-5 place-items-center rounded-full bg-white px-1 text-[11px] font-bold leading-5 text-gray-900 shadow">{count > 99 ? '99+' : count}</span>}
      </span>
      <span className="ml-1.5 hidden text-left text-xs leading-tight lg:block">Meu<br /><strong className="text-sm">carrinho</strong></span>
    </button>
  )

  return (
    <header className="sticky top-0 z-40 shadow-sm">
      {announcement && <p className="bg-gray-900 px-4 py-1.5 text-center text-xs font-medium text-white">{announcement}</p>}
      <div className="bg-[var(--loja)] text-[var(--loja-fg)]">
        <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-3 sm:px-6 lg:gap-6">
          <button type="button" onClick={() => setDrawer(true)} className="-ml-1 grid size-10 place-items-center rounded-lg hover:bg-white/10 md:hidden" aria-label="Abrir categorias"><IconMenu className="size-6" /></button>
          <div className="min-w-0 flex-1 md:flex-none">{logo}</div>
          <div className="hidden flex-1 md:block"><Search slug={slug} searchHref={searchHref} big /></div>
          <div className="flex shrink-0 items-center gap-1">
            {whatsapp && (
              <a href={whatsapp} target="_blank" rel="noopener" className="hidden items-center gap-2 rounded-lg px-2 py-2 hover:bg-white/10 sm:flex" aria-label="Atendimento pelo WhatsApp">
                <IconWhatsapp className="size-6" /><span className="hidden text-left text-xs leading-tight lg:block">Fale<br /><strong className="text-sm">conosco</strong></span>
              </a>
            )}
            {cart}
          </div>
        </div>
        <div className="px-4 pb-3 md:hidden"><Search slug={slug} searchHref={searchHref} /></div>
      </div>

      {categories.length > 0 && (
        <nav aria-label="Categorias" className="hidden border-b border-gray-200 bg-white md:block">
          <div className="mx-auto flex max-w-7xl items-center gap-1 px-4 sm:px-6">
            <div ref={menuRef} className="relative shrink-0">
              <button type="button" onClick={() => setMenu((m) => !m)} aria-expanded={menu} aria-haspopup="true" className="flex items-center gap-2 py-3 pr-4 text-sm font-bold text-gray-900 hover:text-[var(--loja-ink)]">
                <IconMenu className="size-5" /> Todas as categorias <IconChevronDown className={`size-4 transition ${menu ? 'rotate-180' : ''}`} />
              </button>
              {menu && (
                <div className="absolute left-0 top-full z-50 mt-px grid w-[min(42rem,90vw)] grid-cols-2 gap-1 rounded-b-xl bg-white p-3 shadow-2xl ring-1 ring-black/10 lg:grid-cols-3">
                  {categories.map((c) => (
                    <Link key={c.href} href={c.href} onClick={() => setMenu(false)} className="flex items-center gap-3 rounded-lg p-2 text-sm text-gray-800 hover:bg-gray-50">
                      <span className="relative size-10 shrink-0 overflow-hidden rounded-full bg-gray-100">{c.image && <Image src={c.image} alt="" fill sizes="40px" className="object-contain p-0.5" />}</span>
                      <span className="min-w-0 flex-1"><span className="block truncate font-medium">{c.name}</span><span className="text-xs text-gray-500">{c.count} {c.count === 1 ? 'produto' : 'produtos'}</span></span>
                    </Link>
                  ))}
                  <Link href={allHref} onClick={() => setMenu(false)} className="col-span-full rounded-lg p-2 text-center text-sm font-semibold text-[var(--loja-ink)] hover:bg-gray-50">Ver todos os produtos</Link>
                </div>
              )}
            </div>
            <span className="h-5 w-px shrink-0 bg-gray-200" aria-hidden />
            <ul className="flex min-w-0 flex-1 gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {categories.map((c) => <li key={c.href}><Link href={c.href} className="block whitespace-nowrap px-3 py-3 text-sm font-medium text-gray-700 hover:text-[var(--loja-ink)]">{c.name}</Link></li>)}
            </ul>
          </div>
        </nav>
      )}

      {/* Celular: categorias numa gaveta. */}
      <div className={`fixed inset-0 z-50 md:hidden ${drawer ? '' : 'pointer-events-none'}`} aria-hidden={!drawer}>
        <div className={`absolute inset-0 bg-black/50 transition-opacity ${drawer ? 'opacity-100' : 'opacity-0'}`} onClick={() => setDrawer(false)} />
        <aside role="dialog" aria-modal="true" aria-label="Categorias" className={`absolute inset-y-0 left-0 flex w-80 max-w-[85%] flex-col bg-white text-gray-900 shadow-2xl transition-transform ${drawer ? 'translate-x-0' : '-translate-x-full'}`}>
          <div className="flex items-center justify-between bg-[var(--loja)] px-4 py-4 text-[var(--loja-fg)]">
            <p className="text-base font-bold">Categorias</p>
            <button type="button" onClick={() => setDrawer(false)} className="grid size-9 place-items-center rounded-lg hover:bg-white/10" aria-label="Fechar"><IconX /></button>
          </div>
          <nav className="flex-1 overflow-y-auto p-2">
            <Link href={allHref} onClick={() => setDrawer(false)} className="block rounded-lg px-3 py-3 text-sm font-semibold hover:bg-gray-50">Todos os produtos</Link>
            {categories.map((c) => (
              <Link key={c.href} href={c.href} onClick={() => setDrawer(false)} className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm hover:bg-gray-50">
                <span className="relative size-9 shrink-0 overflow-hidden rounded-full bg-gray-100">{c.image && <Image src={c.image} alt="" fill sizes="36px" className="object-contain p-0.5" />}</span>
                <span className="flex-1">{c.name}</span><span className="text-xs text-gray-400">{c.count}</span>
              </Link>
            ))}
          </nav>
          <Link href={cartHref} onClick={() => setDrawer(false)} className="m-3 rounded-lg bg-gray-100 px-4 py-3 text-center text-sm font-semibold">Ver carrinho</Link>
        </aside>
      </div>
    </header>
  )
}
