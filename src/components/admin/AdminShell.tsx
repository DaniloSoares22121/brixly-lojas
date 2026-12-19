'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { logoutAction } from '@/app/actions'
import ThemeToggle from '@/components/ThemeToggle'
import { IconChevronsLeft, IconReceipt, IconDashboard, IconLogout, IconMenu, IconSettings, IconStore, IconUsers, IconWallet, IconX, IconChevronDown } from '@/components/icons'

const NAV = [
  { href: '/admin/dashboard', label: 'Dashboard', Icon: IconDashboard },
  { href: '/admin/clientes', label: 'Clientes', Icon: IconUsers },
  { href: '/admin/lojas', label: 'Lojas', Icon: IconStore },
  { href: '/admin/financeiro', label: 'Financeiro', Icon: IconWallet },
  { href: '/admin/pagina-de-vendas', label: 'Página de vendas', Icon: IconReceipt },
  { href: '/admin/configuracoes', label: 'Configurações', Icon: IconSettings },
]

const SUBTITLES: Record<string, string> = {
  '/admin/dashboard': 'Visão geral do negócio',
  '/admin/clientes': 'Lojistas, acessos e mensalidades',
  '/admin/lojas': 'Todas as lojas da plataforma',
  '/admin/financeiro': 'Quem pagou e quem está devendo',
  '/admin/configuracoes': 'Asaas, cobrança e preferências',
}

function Mark() {
  return (
    <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-indigo-500 to-fuchsia-500 shadow-lg shadow-fuchsia-500/30">
      <IconStore className="size-5 text-white" />
    </div>
  )
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('')
}

export default function AdminShell({ user, initialCollapsed, children }: { user: { name: string; email: string }; initialCollapsed: boolean; children: React.ReactNode }) {
  const pathname = usePathname()
  const [collapsed, setCollapsed] = useState(initialCollapsed)
  const [drawer, setDrawer] = useState(false)
  const [menu, setMenu] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const current = NAV.find((n) => pathname.startsWith(n.href)) ?? NAV[0]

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
    // Lembra a escolha (cookie lido no servidor = sem "piscar" ao recarregar).
    document.cookie = `bl_sidebar=${next ? '1' : '0'}; path=/; max-age=31536000; samesite=lax`
    try { localStorage.setItem('bl_sidebar', next ? '1' : '0') } catch {}
  }

  const sidebar = (mobile: boolean) => {
    const mini = collapsed && !mobile
    return (
      <div className="flex h-full flex-col">
        <div className={`flex h-16 items-center gap-2.5 ${mini ? 'justify-center px-2' : 'px-5'}`}>
          <Link href="/admin/dashboard" className="flex items-center gap-2.5 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500" aria-label="Brixly Lojas — início">
            <Mark />
            {!mini && <span className="text-lg font-bold tracking-tight text-slate-900">Brixly <span className="text-indigo-600">Lojas</span></span>}
          </Link>
          {mobile && (
            <button onClick={() => setDrawer(false)} className="ml-auto grid size-9 place-items-center rounded-lg text-slate-500 hover:bg-slate-100" aria-label="Fechar menu">
              <IconX />
            </button>
          )}
        </div>

        <nav className={`mt-2 flex-1 space-y-1 ${mini ? 'px-2' : 'px-3'}`} aria-label="Menu principal">
          {!mini && <p className="px-3 pb-2 pt-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Superadmin</p>}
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
              <form action={logoutAction}>
                <button role="menuitem" className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-rose-600 hover:bg-rose-50">
                  <IconLogout className="size-4" /> Sair
                </button>
              </form>
            </div>
          )}
          <button onClick={() => setMenu((m) => !m)} aria-haspopup="menu" aria-expanded={menu}
            className={`flex w-full items-center gap-3 rounded-xl p-2 text-left transition hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${mini ? 'justify-center' : ''}`}>
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-indigo-500 to-fuchsia-500 text-xs font-bold text-white">{initials(user.name)}</span>
            {!mini && (
              <>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-slate-900">{user.name}</span>
                  <span className="block truncate text-xs text-slate-500">Superadmin</span>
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
    <div className="min-h-screen">
      {/* Desktop */}
      <aside className={`fixed inset-y-0 left-0 z-30 hidden border-r border-slate-200/80 bg-white/90 backdrop-blur transition-[width] duration-200 lg:block ${collapsed ? 'w-[76px]' : 'w-64'}`}>
        {sidebar(false)}
      </aside>

      {/* Mobile */}
      <div className={`fixed inset-0 z-40 lg:hidden ${drawer ? '' : 'pointer-events-none'}`} aria-hidden={!drawer}>
        <div className={`absolute inset-0 bg-gray-950/50 backdrop-blur-sm transition-opacity ${drawer ? 'opacity-100' : 'opacity-0'}`} onClick={() => setDrawer(false)} />
        <aside role="dialog" aria-modal="true" aria-label="Menu" className={`absolute inset-y-0 left-0 w-72 max-w-[85%] bg-white shadow-2xl transition-transform duration-200 ${drawer ? 'translate-x-0' : '-translate-x-full'}`}>
          {drawer && sidebar(true)}
        </aside>
      </div>

      <div className={`transition-[padding] duration-200 ${collapsed ? 'lg:pl-[76px]' : 'lg:pl-64'}`}>
        <header className="sticky top-0 z-20 border-b border-slate-200/80 bg-white/80 backdrop-blur">
          <div className="flex h-16 items-center gap-3 px-4 sm:px-6 lg:px-8">
            <button onClick={() => setDrawer(true)} className="grid size-10 place-items-center rounded-xl text-slate-600 hover:bg-slate-100 lg:hidden" aria-label="Abrir menu" aria-expanded={drawer}>
              <IconMenu />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-lg font-bold tracking-tight text-slate-900">{current.label}</h1>
              <p className="hidden truncate text-xs text-slate-500 sm:block">{SUBTITLES[current.href]}</p>
            </div>
          </div>
        </header>
        <main className="px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
      </div>
    </div>
  )
}
