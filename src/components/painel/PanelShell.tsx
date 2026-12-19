'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef, useState, useTransition } from 'react'
import { clientLogoutAction, endSupportAction } from '@/app/cliente/actions'
import { switchStoreAction } from '@/app/painel/actions'
import ThemeToggle from '@/components/ThemeToggle'
import {
  IconArrowLeft, IconBox, IconChart, IconCheck, IconChevronDown, IconChevronsLeft, IconDashboard, IconLifebuoy, IconLogout, IconMenu,
  IconCopy, IconExternal, IconReceipt, IconSettings, IconStore, IconTag, IconUsers, IconX,
} from '@/components/icons'

const NAV = [
  { href: '/painel/dashboard', label: 'Dashboard', Icon: IconDashboard, sub: 'Como sua loja está hoje' },
  { href: '/painel/produtos', label: 'Produtos', Icon: IconBox, sub: 'Fotos, preços, estoque e o que aparece na loja' },
  { href: '/painel/categorias', label: 'Categorias', Icon: IconTag, sub: 'Organize os produtos da vitrine' },
  { href: '/painel/clientes', label: 'Clientes', Icon: IconUsers, sub: 'Quem compra na sua loja' },
  { href: '/painel/pedidos', label: 'Pedidos', Icon: IconReceipt, sub: 'Pagamento, fornecedor e entrega' },
  { href: '/painel/relatorios', label: 'Relatórios', Icon: IconChart, sub: 'Vendas, produtos e clientes em números simples' },
  { href: '/painel/configuracoes', label: 'Configurações', Icon: IconSettings, sub: 'Loja, conta, pagamentos e fornecedor' },
]

type StoreOpt = { id: string; name: string; slug: string; status: string }

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('')
}

function StoreSwitcher({ stores, current, mini }: { stores: StoreOpt[]; current: StoreOpt | null; mini: boolean }) {
  const [open, setOpen] = useState(false)
  const [pending, start] = useTransition()
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', close)
    }
  }, [open])
  // Só aparece para quem tem mais de uma loja.
  if (!current || stores.length < 2 || mini) return null
  return (
    <div ref={ref} className="relative px-3">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-haspopup="listbox" aria-expanded={open} aria-label={`Loja atual: ${current.name}. Trocar de loja`}
        className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-slate-600 ring-1 ring-slate-200 transition hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500">
        <IconStore className="size-4 shrink-0 text-slate-400" />
        <span className="min-w-0 flex-1 truncate font-medium text-slate-800">{current.name}</span>
        {pending ? <span className="size-4 animate-spin rounded-full border-2 border-indigo-200 border-t-indigo-600" aria-label="Trocando" /> : <IconChevronDown className={`size-4 text-slate-400 transition ${open ? 'rotate-180' : ''}`} />}
      </button>
      {open && (
        <ul role="listbox" aria-label="Suas lojas" className="fade-in absolute inset-x-3 top-full z-40 mt-1.5 max-h-72 overflow-y-auto rounded-xl bg-white p-1.5 shadow-xl ring-1 ring-slate-200">
          {stores.map((s) => (
            <li key={s.id} role="option" aria-selected={s.id === current.id}>
              <button type="button" onClick={() => { setOpen(false); if (s.id !== current.id) start(async () => { await switchStoreAction(s.id) }) }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-100 focus:bg-slate-100 focus:outline-none">
                <span className="min-w-0 flex-1 truncate font-medium text-slate-800">{s.name}{s.status !== 'ACTIVE' && <span className="ml-1.5 text-xs font-normal text-slate-500">(inativa)</span>}</span>
                {s.id === current.id && <IconCheck className="size-4 text-indigo-600" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** "Ver minha loja" (nova aba) + copiar o link — https://{slug}.brixly.com.br */
function StoreLink({ slug, mini }: { slug: string; mini: boolean }) {
  const [copied, setCopied] = useState(false)
  const url = `https://${slug}.brixly.com.br`
  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
    } catch {
      return
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 1800)
  }
  if (mini) {
    return (
      <div className="flex justify-center px-2 pb-2">
        <a href={url} target="_blank" rel="noopener" title="Ver minha loja" aria-label="Ver minha loja (abre em nova aba)" className="grid size-10 place-items-center rounded-xl text-slate-500 transition hover:bg-slate-100 hover:text-indigo-600"><IconExternal className="size-5" /></a>
      </div>
    )
  }
  return (
    <div className="mx-3 mb-2 flex items-center gap-1 rounded-xl bg-slate-50 p-1 ring-1 ring-slate-200/80">
      <a href={url} target="_blank" rel="noopener" className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2.5 py-2 text-sm font-medium text-slate-700 transition hover:bg-white hover:text-indigo-700" aria-label="Ver minha loja (abre em nova aba)">
        <IconExternal className="size-4 shrink-0 text-indigo-500" /> <span className="truncate">Ver minha loja</span>
      </a>
      <button type="button" onClick={copy} title="Copiar link da loja" aria-label="Copiar link da loja" className="grid size-9 shrink-0 place-items-center rounded-lg text-slate-500 transition hover:bg-white hover:text-indigo-600">
        {copied ? <IconCheck className="size-4 text-emerald-600" /> : <IconCopy className="size-4" />}
      </button>
    </div>
  )
}

export default function PanelShell({ user, stores, currentStoreId, support, initialCollapsed, children }: {
  user: { name: string; email: string }
  stores: StoreOpt[]
  currentStoreId: string | null
  support: { adminName: string } | null
  initialCollapsed: boolean
  children: React.ReactNode
}) {
  const pathname = usePathname()
  const [collapsed, setCollapsed] = useState(initialCollapsed)
  const [drawer, setDrawer] = useState(false)
  const [menu, setMenu] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const current = NAV.find((n) => pathname.startsWith(n.href)) ?? NAV[0]
  const store = stores.find((s) => s.id === currentStoreId) ?? null

  useEffect(() => setDrawer(false), [pathname])
  useEffect(() => {
    if (!drawer) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setDrawer(false)
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [drawer])
  useEffect(() => {
    if (!menu) return
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !menuRef.current?.contains(e.target as Node)) setMenu(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', close)
    }
  }, [menu])

  function toggleCollapsed() {
    const next = !collapsed
    setCollapsed(next)
    document.cookie = `bl_sidebar=${next ? '1' : '0'}; path=/; max-age=31536000; samesite=lax`
  }

  const top = support ? 'top-11' : 'top-0'

  const sidebar = (mobile: boolean) => {
    const mini = collapsed && !mobile
    return (
      <div className="flex h-full flex-col">
        <div className={`flex h-16 shrink-0 items-center gap-2.5 ${mini ? 'justify-center px-2' : 'px-5'}`}>
          <Link href="/painel/dashboard" className="flex items-center gap-2.5 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500" aria-label="Brixly Lojas — início do painel">
            <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-indigo-500 to-fuchsia-500 shadow-lg shadow-fuchsia-500/30"><IconStore className="size-5 text-white" /></div>
            {!mini && <span className="text-lg font-bold tracking-tight text-slate-900">Brixly <span className="text-indigo-600">Lojas</span></span>}
          </Link>
          {mobile && (
            <button onClick={() => setDrawer(false)} className="ml-auto grid size-9 place-items-center rounded-lg text-slate-500 hover:bg-slate-100" aria-label="Fechar menu"><IconX /></button>
          )}
        </div>

        <StoreSwitcher stores={stores} current={store} mini={mini} />

        <nav className={`mt-3 flex-1 space-y-1 overflow-y-auto ${mini ? 'px-2' : 'px-3'}`} aria-label="Menu da loja">
          {!mini && <p className="px-3 pb-2 pt-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Minha loja</p>}
          {NAV.map(({ href, label, Icon }) => {
            const active = pathname.startsWith(href)
            return (
              <Link key={href} href={href} aria-current={active ? 'page' : undefined} title={mini ? label : undefined}
                className={`group relative flex items-center gap-3 rounded-xl py-2.5 text-sm font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${mini ? 'justify-center px-2' : 'px-3'} ${
                  active ? 'bg-gradient-to-r from-indigo-50 to-fuchsia-50 text-indigo-700 shadow-sm ring-1 ring-indigo-100' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}>
                {active && <span className="absolute inset-y-2 left-0 w-1 rounded-r-full bg-gradient-to-b from-indigo-500 to-fuchsia-500" aria-hidden />}
                <Icon className={`size-5 shrink-0 ${active ? 'text-indigo-600' : 'text-slate-400 group-hover:text-slate-600'}`} />
                {!mini && label}
              </Link>
            )
          })}
        </nav>

        {store && <StoreLink slug={store.slug} mini={mini} />}

        {!mobile && (
          <div className={`px-3 pb-2 ${mini ? 'flex justify-center px-2' : ''}`}>
            <button onClick={toggleCollapsed} aria-label={collapsed ? 'Expandir menu' : 'Recolher menu'} aria-expanded={!collapsed}
              className={`flex items-center gap-3 rounded-xl py-2 text-sm text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 ${mini ? 'px-2' : 'w-full px-3'}`}>
              <IconChevronsLeft className={`size-5 transition-transform ${collapsed ? 'rotate-180' : ''}`} />
              {!mini && 'Recolher'}
            </button>
          </div>
        )}

        <div ref={menuRef} className={`relative border-t border-slate-200/80 p-3 ${mini ? 'px-2' : ''}`}>
          {menu && (
            <div role="menu" className={`absolute bottom-full mb-2 overflow-hidden rounded-xl bg-white p-1.5 shadow-xl ring-1 ring-slate-200 ${mini ? 'left-2 w-60' : 'inset-x-3 min-w-56'}`}>
              <div className="px-3 py-2">
                <p className="truncate text-sm font-semibold text-slate-900">{user.name}</p>
                <p className="truncate text-xs text-slate-500">{user.email}</p>
              </div>
              <div className="my-1 h-px bg-slate-100" />
              <div className="px-1.5 py-1.5"><p className="mb-1.5 px-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Tema</p><ThemeToggle /></div>
              <div className="my-1 h-px bg-slate-100" />
              <Link role="menuitem" href="/painel/configuracoes/conta" className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100">
                <IconSettings className="size-4" /> Minha conta
              </Link>
              {support ? (
                <form action={endSupportAction}>
                  <button role="menuitem" className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-amber-700 hover:bg-amber-50"><IconArrowLeft className="size-4" /> Voltar ao superadmin</button>
                </form>
              ) : (
                <form action={clientLogoutAction}>
                  <button role="menuitem" className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-rose-600 hover:bg-rose-50"><IconLogout className="size-4" /> Sair</button>
                </form>
              )}
            </div>
          )}
          <button onClick={() => setMenu((m) => !m)} aria-haspopup="menu" aria-expanded={menu}
            className={`flex w-full items-center gap-3 rounded-xl p-2 text-left transition hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${mini ? 'justify-center' : ''}`}>
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-indigo-500 to-fuchsia-500 text-xs font-bold text-white">{initials(user.name)}</span>
            {!mini && (
              <>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-slate-900">{user.name}</span>
                  <span className="block truncate text-xs text-slate-500">{support ? 'Modo suporte' : 'Lojista'}</span>
                </span>
                <IconChevronDown className={`size-4 text-slate-400 transition ${menu ? 'rotate-180' : ''}`} />
              </>
            )}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen" style={{ ['--sidebar-w' as string]: collapsed ? '76px' : '16rem' }}>
      {support && (
        <div role="status" className="sticky top-0 z-50 flex h-11 items-center bg-gradient-to-r from-amber-400 via-orange-400 to-amber-400 text-amber-950 shadow-md">
          <div className="flex w-full items-center justify-between gap-3 px-4 text-sm sm:px-6">
            <p className="flex min-w-0 items-center gap-2 font-medium">
              <IconLifebuoy className="size-4 shrink-0" />
              <span className="truncate">Suporte em <strong className="font-bold">{user.name}</strong><span className="hidden text-amber-950/70 md:inline"> · você é {support.adminName} · acesso registrado</span></span>
            </p>
            <form action={endSupportAction} className="shrink-0">
              <button className="inline-flex items-center gap-1.5 rounded-lg bg-amber-950/90 px-3 py-1.5 text-xs font-semibold text-amber-50 transition hover:bg-amber-950 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-950 focus-visible:ring-offset-2 focus-visible:ring-offset-amber-400">
                <IconArrowLeft className="size-3.5" /> <span className="hidden sm:inline">Voltar ao superadmin</span><span className="sm:hidden">Sair</span>
              </button>
            </form>
          </div>
        </div>
      )}

      <aside className={`fixed bottom-0 left-0 z-30 hidden border-r border-slate-200/80 bg-white/90 backdrop-blur transition-[width] duration-200 lg:block ${top} ${collapsed ? 'w-[76px]' : 'w-64'}`}>
        {sidebar(false)}
      </aside>

      <div className={`fixed inset-0 z-40 lg:hidden ${drawer ? '' : 'pointer-events-none'}`} aria-hidden={!drawer}>
        <div className={`absolute inset-0 bg-gray-950/50 backdrop-blur-sm transition-opacity ${drawer ? 'opacity-100' : 'opacity-0'}`} onClick={() => setDrawer(false)} />
        <aside role="dialog" aria-modal="true" aria-label="Menu" className={`absolute inset-y-0 left-0 w-72 max-w-[85%] bg-white shadow-2xl transition-transform duration-200 ${drawer ? 'translate-x-0' : '-translate-x-full'}`}>
          {drawer && sidebar(true)}
        </aside>
      </div>

      <div className={`transition-[padding] duration-200 ${collapsed ? 'lg:pl-[76px]' : 'lg:pl-64'}`}>
        <header className={`sticky z-20 border-b border-slate-200/80 bg-white/80 backdrop-blur ${top}`}>
          <div className="flex h-16 items-center gap-3 px-4 sm:px-6 lg:px-8">
            <button onClick={() => setDrawer(true)} className="grid size-10 shrink-0 place-items-center rounded-xl text-slate-600 hover:bg-slate-100 lg:hidden" aria-label="Abrir menu" aria-expanded={drawer}>
              <IconMenu />
            </button>
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-lg font-bold tracking-tight text-slate-900">{current.label}</h1>
              <p className="hidden truncate text-xs text-slate-500 sm:block">{current.sub}</p>
            </div>
          </div>
        </header>
        <main className="px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
      </div>
    </div>
  )
}
