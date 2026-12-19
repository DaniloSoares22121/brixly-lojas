import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { hasSuperadmin } from '@/lib/auth'
import { getSettings } from '@/lib/settings'
import { readLanding } from '@/lib/landing'
import { publicOrigin } from '@/lib/request'
import SalesPage from '@/components/landing/SalesPage'

export const dynamic = 'force-dynamic'

/** Página de vendas: conteúdo e SEO editados em /admin/pagina-de-vendas. */
export async function generateMetadata(): Promise<Metadata> {
  const l = readLanding((await getSettings()).landing)
  const origin = await publicOrigin()
  const title = l.seo.title || `${l.brand}: ${l.headline}`
  const image = /^https:\/\//.test(l.seo.ogImageUrl) ? l.seo.ogImageUrl : `${origin}/api/og/vendas`
  return {
    metadataBase: new URL(origin),
    title: { absolute: title },
    description: l.seo.description,
    keywords: l.seo.keywords.split(',').map((k) => k.trim()).filter(Boolean),
    alternates: { canonical: '/' },
    robots: { index: true, follow: true, googleBot: { index: true, follow: true, 'max-image-preview': 'large' } },
    openGraph: { type: 'website', locale: 'pt_BR', url: '/', siteName: l.brand, title, description: l.seo.description, images: [{ url: image, width: 1200, height: 630, alt: title }] },
    twitter: { card: 'summary_large_image', title, description: l.seo.description, images: [image] },
    other: { 'theme-color': '#232428' },
  }
}

export default async function Home() {
  if (!(await hasSuperadmin())) redirect('/primeiro-acesso')
  const l = readLanding((await getSettings()).landing)
  return <SalesPage l={l} origin={await publicOrigin()} />
}
