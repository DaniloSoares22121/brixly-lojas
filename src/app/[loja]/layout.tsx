import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import StoreHeader from '@/components/loja/StoreHeader'
import CartDrawer from '@/components/loja/CartDrawer'
import { IconCard, IconInstagram, IconLock, IconPix, IconStore, IconWhatsapp } from '@/components/icons'
import { getCategories, getPayMethods, getStore, linkBase } from '@/lib/storefront/data'
import { brandColorOf, STORE_PUBLIC_ORIGIN, storeHref, storeUrl } from '@/lib/storefront/links'
import { lookVars } from '@/lib/storefront/appearance'
import { fontClass } from '@/lib/storefront/fonts'
import { maskPhone, waLink } from '@/lib/format'
import { effectiveSeo, suggestStoreSeo } from '@/lib/seo'

export const dynamic = 'force-dynamic'

type Props = { children: React.ReactNode; params: Promise<{ loja: string }> }

export async function generateMetadata({ params }: { params: Promise<{ loja: string }> }): Promise<Metadata> {
  const store = await getStore((await params).loja)
  if (!store) return { title: 'Loja não encontrada', robots: { index: false, follow: false } }
  const active = store.status === 'ACTIVE'
  const cats = await getCategories(store.id)
  const seo = effectiveSeo(store, suggestStoreSeo({ name: store.name, tagline: store.tagline, categories: cats.map((c) => c.name) }))
  const description = seo.description
  return {
    title: { default: store.name, template: `%s · ${store.name}` },
    description,
    ...(seo.keywords.length ? { keywords: seo.keywords } : {}),
    metadataBase: new URL(storeUrl(store)),
    alternates: { canonical: storeUrl(store, '/') },
    robots: active ? { index: true, follow: true } : { index: false, follow: false },
    openGraph: { type: 'website', siteName: store.name, title: seo.title, description, url: storeUrl(store, '/'), locale: 'pt_BR', ...((store.shareImageUrl || store.logoUrl) ? { images: [{ url: `${STORE_PUBLIC_ORIGIN}${store.shareImageUrl || store.logoUrl}` }] } : {}) },
    ...((store.faviconUrl || store.logoUrl) ? { icons: { icon: store.faviconUrl || store.logoUrl!, apple: store.faviconUrl || store.logoUrl! } } : {}),
    other: { 'theme-color': brandColorOf(store.brandColor) },
  }
}

export default async function LojaLayout({ children, params }: Props) {
  const store = await getStore((await params).loja)
  if (!store) notFound()
  const vars = { ...lookVars(store), fontFamily: 'var(--font-loja, var(--font-inter)), ui-sans-serif, system-ui, sans-serif' } as React.CSSProperties
  const font = fontClass(store.fontFamily)

  if (store.status !== 'ACTIVE') {
    return (
      <div style={vars} className="grid min-h-screen place-items-center bg-white px-6 text-center text-gray-900">
        <div className="max-w-sm">
          <span className="mx-auto grid size-16 place-items-center rounded-2xl bg-gray-100 text-gray-500"><IconStore className="size-8" /></span>
          <h1 className="mt-6 text-2xl font-bold tracking-tight">{store.name}</h1>
          <p className="mt-2 text-gray-600">Esta loja está indisponível no momento. Volte mais tarde.</p>
        </div>
      </div>
    )
  }

  const ref = { slug: store.slug, base: await linkBase(store.slug) }
  const [categories, pay] = await Promise.all([getCategories(store.id), getPayMethods(store.id, store.defaultPaymentProvider)])
  const cats = categories.map((c) => ({ name: c.name, href: storeHref(ref, `/c/${c.slug}`), image: c.image, count: c.count }))
  const wa = store.contactWhatsapp ? waLink(store.contactWhatsapp, `Olá! Vim pela loja ${store.name}.`) : null
  const year = new Date().getFullYear()

  return (
    <div style={vars} className={`flex min-h-screen flex-col bg-[var(--fundo)] text-gray-900 ${font}`}>
      <a href="#conteudo" className="sr-only z-[70] rounded-lg bg-white px-4 py-2 font-semibold focus:not-sr-only focus:fixed focus:left-4 focus:top-4">Pular para o conteúdo</a>
      <StoreHeader slug={store.slug} name={store.name} logoUrl={store.logoUrl} logoLightUrl={store.logoLightUrl} home={storeHref(ref)} cartHref={storeHref(ref, '/carrinho')} searchHref={storeHref(ref, '/busca')}
        announcement={store.announcement} categories={cats} allHref={storeHref(ref, '/busca')} whatsapp={wa} />
      <main id="conteudo" className="flex-1">{children}</main>
      <CartDrawer slug={store.slug} cartHref={storeHref(ref, '/carrinho')} checkoutHref={storeHref(ref, '/checkout')} />

      <footer className="mt-16 bg-white text-sm text-gray-700 ring-1 ring-gray-200">
        <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 sm:grid-cols-2 sm:px-6 lg:grid-cols-4">
          <div>
            <Link href={storeHref(ref)} className="flex items-center gap-2.5">
              {store.logoUrl ? <Image src={store.logoUrl} alt="" width={140} height={40} className="h-10 w-auto max-w-[140px] object-contain" /> : <span className="grid size-10 place-items-center rounded-lg bg-[var(--loja)] text-lg font-black text-[var(--loja-fg)]">{store.name[0]?.toUpperCase()}</span>}
              <span className="text-base font-extrabold text-gray-900">{store.name}</span>
            </Link>
            {store.tagline && <p className="mt-3 text-gray-600">{store.tagline}</p>}
          </div>
          {cats.length > 0 && (
            <nav aria-label="Categorias no rodapé">
              <p className="font-bold text-gray-900">Categorias</p>
              <ul className="mt-3 space-y-2">
                {cats.slice(0, 8).map((c) => <li key={c.href}><Link href={c.href} className="hover:text-gray-900 hover:underline">{c.name}</Link></li>)}
                <li><Link href={storeHref(ref, '/busca')} className="font-semibold text-[var(--loja-ink)] hover:underline">Todos os produtos</Link></li>
              </ul>
            </nav>
          )}
          <div>
            <p className="font-bold text-gray-900">Atendimento</p>
            <ul className="mt-3 space-y-2">
              {wa && <li><a href={wa} target="_blank" rel="noopener" className="inline-flex items-center gap-2 hover:text-gray-900"><IconWhatsapp className="size-4 text-emerald-600" /> {maskPhone(store.contactWhatsapp!)}</a></li>}
              {store.contactInstagram && <li><a href={`https://instagram.com/${store.contactInstagram}`} target="_blank" rel="noopener" className="inline-flex items-center gap-2 hover:text-gray-900"><IconInstagram className="size-4 text-pink-600" /> @{store.contactInstagram}</a></li>}
              <li><Link href={storeHref(ref, '/carrinho')} className="hover:text-gray-900 hover:underline">Meu carrinho</Link></li>
            </ul>
          </div>
          {pay && (
            <div>
              <p className="font-bold text-gray-900">Formas de pagamento</p>
              <ul className="mt-3 flex flex-wrap gap-2">
                <li className="inline-flex items-center gap-1.5 rounded-md bg-gray-50 px-2.5 py-1.5 text-xs font-semibold ring-1 ring-gray-200"><IconPix className="size-4 text-teal-600" /> Pix</li>
                {pay.card && <li className="inline-flex items-center gap-1.5 rounded-md bg-gray-50 px-2.5 py-1.5 text-xs font-semibold ring-1 ring-gray-200"><IconCard className="size-4" /> Cartão de crédito</li>}
              </ul>
              <p className="mt-3 flex items-center gap-1.5 text-xs text-gray-500"><IconLock className="size-3.5" /> Compra segura</p>
            </div>
          )}
        </div>
        <div className="border-t border-gray-100">
          <p className="mx-auto max-w-7xl px-4 py-4 text-xs text-gray-500 sm:px-6">© {year} {store.name} · Feito com Brixly Lojas</p>
        </div>
      </footer>
    </div>
  )
}
