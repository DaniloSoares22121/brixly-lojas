import type { Metadata } from 'next'
import { requireSuperadmin } from '@/lib/auth'
import { getSettings } from '@/lib/settings'
import { readLanding } from '@/lib/landing'
import LandingEditor from './LandingEditor'

export const metadata: Metadata = { title: 'Página de vendas' }
export const dynamic = 'force-dynamic'

export default async function PaginaDeVendasPage() {
  await requireSuperadmin()
  const s = await getSettings()
  return <LandingEditor initial={readLanding(s.landing)} />
}
