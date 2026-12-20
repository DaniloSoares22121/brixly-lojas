'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { IconCard, IconLink, IconPercent, IconSearch, IconStore, IconTruck, IconUser, IconWhatsapp } from '@/components/icons'

const TABS = [
  { href: '/painel/configuracoes/loja', label: 'Aparência', Icon: IconStore },
  { href: '/painel/configuracoes/seo', label: 'SEO', Icon: IconSearch },
  { href: '/painel/configuracoes/conta', label: 'Minha conta', Icon: IconUser },
  { href: '/painel/configuracoes/pagamentos', label: 'Pagamentos', Icon: IconCard },
  { href: '/painel/configuracoes/fornecedor', label: 'Fornecedor', Icon: IconTruck },
  { href: '/painel/configuracoes/mercado-livre', label: 'Mercado Livre', Icon: IconLink },
  { href: '/painel/configuracoes/financio', label: 'Financio (WhatsApp)', Icon: IconWhatsapp },
  { href: '/painel/produtos/precificacao', label: 'Regra de preço', Icon: IconPercent },
]

export default function SettingsTabs({ mercadoLivre }: { mercadoLivre: boolean }) {
  const pathname = usePathname()
  return (
    <nav className="flex gap-1 overflow-x-auto rounded-xl bg-slate-100 p-1" aria-label="Seções das configurações">
      {TABS.filter((t) => mercadoLivre || t.href !== '/painel/configuracoes/mercado-livre').map(({ href, label, Icon }) => {
        const active = pathname.startsWith(href)
        return (
          <Link key={href} href={href} aria-current={active ? 'page' : undefined}
            className={`flex items-center gap-2 whitespace-nowrap rounded-lg px-3.5 py-2 text-sm font-medium transition ${active ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>
            <Icon className={`size-4 ${active ? 'text-indigo-600' : ''}`} /> {label}
          </Link>
        )
      })}
    </nav>
  )
}
