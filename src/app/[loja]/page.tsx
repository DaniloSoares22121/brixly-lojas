import type { Metadata } from 'next'
import Image, { getImageProps } from 'next/image'
import Link from 'next/link'
import { notFound, permanentRedirect } from 'next/navigation'
import BannerCarousel, { type Slide } from '@/components/loja/BannerCarousel'
import ProductCard from '@/components/loja/ProductCard'
import Shelf, { ShelfItem } from '@/components/loja/Shelf'
import { IconStore } from '@/components/icons'
import { categoryShelf, getBanners, getCategories, getPayMethods, getStore, homeSections, storeRef, type ProductCard as Card } from '@/lib/storefront/data'
import { isExternalLink } from '@/lib/storefront/appearance'
import { productPath, STORE_PUBLIC_ORIGIN, storeHref, storeUrl } from '@/lib/storefront/links'
import { effectiveSeo, suggestStoreSeo } from '@/lib/seo'
import JsonLd from '@/components/loja/JsonLd'
import Reveal from '@/components/loja/Reveal'

export const dynamic = 'force-dynamic'

type Props = { params: Promise<{ loja: string }>; searchParams: Promise<{ q?: string; categoria?: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const store = await getStore((await params).loja)
  if (!store) return {}
  const cats = await getCategories(store.id)
  const seo = effectiveSeo(store, suggestStoreSeo({ name: store.name, tagline: store.tagline, categories: cats.map((c) => c.name) }))
  return { title: { absolute: seo.title } }
}

export default async function LojaHome({ params, searchParams }: Props) {
  const store = await getStore((await params).loja)
  if (!store || store.status !== 'ACTIVE') notFound()
  const ref = await storeRef(store.slug)
  // Links antigos (?q= / ?categoria=) vão para as páginas novas de busca e categoria.
  const sp = await searchParams
  if (sp.categoria && /^[a-z0-9-]{1,80}$/.test(sp.categoria)) permanentRedirect(storeHref(ref, `/c/${sp.categoria}`))
  if (sp.q) permanentRedirect(storeHref(ref, `/busca?q=${encodeURIComponent(String(sp.q).slice(0, 80))}`))

  const [banners, categories, sections, pay] = await Promise.all([getBanners(store.id), getCategories(store.id), homeSections(store.id), getPayMethods(store.id, store.defaultPaymentProvider)])
  const shelves = await Promise.all(categories.slice(0, 4).map(async (c) => ({ c, items: await categoryShelf(store.id, c.id, 12) })))
  const pix = !!pay
  const card = (p: Card, priority = false) => <ProductCard p={p} href={storeHref(ref, productPath(p))} slug={store.slug} pix={pix} priority={priority} />

  const slides: Slide[] = banners.map((b) => {
    const d = getImageProps({ src: b.imageUrl, alt: '', width: b.width || 1920, height: b.height || 600, sizes: '(min-width: 1280px) 1248px, 100vw' }).props
    const m = b.mobileUrl ? getImageProps({ src: b.mobileUrl, alt: '', width: 1080, height: 1080, sizes: '100vw' }).props : null
    const external = isExternalLink(b.link)
    return {
      id: b.id, alt: b.alt || store.name, external, href: b.link ? (external ? b.link : storeHref(ref, b.link)) : null,
      desktop: { src: d.src, srcSet: d.srcSet, width: Number(d.width), height: Number(d.height) },
      mobile: m ? { src: m.src, srcSet: m.srcSet } : null,
    }
  })
  const showcase = (sections.offers.length ? sections.offers : sections.news).filter((p) => p.image).slice(0, 3)
  const empty = !sections.news.length

  const home = storeUrl(store, '/')
  const ld = [
    { '@context': 'https://schema.org', '@type': 'WebSite', name: store.name, url: home, potentialAction: { '@type': 'SearchAction', target: `${storeUrl(store, '/busca')}?q={search_term_string}`, 'query-input': 'required name=search_term_string' } },
    {
      '@context': 'https://schema.org', '@type': 'OnlineStore', name: store.name, url: home, ...(store.tagline ? { slogan: store.tagline } : {}),
      ...(store.logoUrl ? { logo: `${STORE_PUBLIC_ORIGIN}${store.logoUrl}` } : {}),
      sameAs: store.contactInstagram ? [`https://instagram.com/${store.contactInstagram}`] : undefined,
      ...(store.contactWhatsapp ? { contactPoint: { '@type': 'ContactPoint', contactType: 'customer service', telephone: `+55${store.contactWhatsapp}`, availableLanguage: 'Portuguese' } } : {}),
    },
  ]

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6">
      <JsonLd data={ld} />
      <h1 className="sr-only">{store.name}</h1>
      <div className="pt-4 sm:pt-6">
        {slides.length ? (
          <BannerCarousel slides={slides} label={`Destaques da ${store.name}`} />
        ) : (
          // Sem banner cadastrado: banner automático com a cor, a frase e alguns produtos da loja.
          <section className="relative overflow-hidden rounded-xl bg-[var(--loja)] text-[var(--loja-fg)] sm:rounded-2xl">
            <div className="blob pointer-events-none absolute -right-24 -top-24 size-80 rounded-full bg-white/10 blur-sm" aria-hidden />
            <div className="blob blob-2 pointer-events-none absolute -bottom-32 left-1/3 size-72 rounded-full bg-black/10" aria-hidden />
            <div className="blob blob-3 pointer-events-none absolute -left-16 top-8 size-40 rounded-full bg-white/10" aria-hidden />
            <div className="relative grid items-center gap-6 px-6 py-8 sm:px-10 sm:py-10 md:grid-cols-[1.1fr_1fr]">
              <div>
                <p className="subir inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-bold uppercase tracking-[0.2em] backdrop-blur-sm"><span className="ao-vivo size-1.5 rounded-full bg-white" aria-hidden />{sections.offers.length ? 'Ofertas da semana' : 'Novidades na loja'}</p>
                <p className="subir mt-3 text-3xl font-black leading-tight tracking-tight [animation-delay:80ms] sm:text-4xl lg:text-5xl">{store.tagline || `Bem-vindo à ${store.name}`}</p>
                <Link href={storeHref(ref, '/busca')} className="subir group/cta mt-6 inline-flex items-center gap-2 rounded-lg bg-white px-6 py-3 text-sm font-bold text-gray-900 shadow-lg transition [animation-delay:160ms] hover:-translate-y-0.5 hover:shadow-xl">Ver produtos <span aria-hidden className="transition group-hover/cta:translate-x-1">→</span></Link>
              </div>
              {showcase.length > 0 && (
                <div className="hidden grid-cols-3 gap-3 md:grid">
                  {showcase.map((p, k) => (
                    <Link key={p.id} href={storeHref(ref, productPath(p))} className={`${k === 1 ? '-mt-6' : 'mt-6'} boiar ${k === 1 ? 'boiar-2' : k === 2 ? 'boiar-3' : ''} estudio relative aspect-[3/4] overflow-hidden rounded-xl shadow-xl ring-1 ring-white/40`}>
                      <Image src={p.image!.url} alt={p.title} fill sizes="180px" priority className="object-contain p-2" />
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}
      </div>

      {categories.length > 0 && (
        <Reveal>
        <nav aria-label="Atalhos de categorias" className="mt-8">
          <ul className="reveal-stagger -mx-4 flex gap-4 overflow-x-auto px-4 pb-2 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:justify-center sm:gap-6 sm:px-0 [&::-webkit-scrollbar]:hidden">
            {categories.map((c) => (
              <li key={c.id} className="shrink-0">
                <Link href={storeHref(ref, `/c/${c.slug}`)} className="group flex w-20 flex-col items-center gap-2 text-center sm:w-24">
                  <span className="estudio relative size-20 overflow-hidden rounded-full ring-2 ring-gray-200 transition duration-300 group-hover:-translate-y-1 group-hover:ring-[3px] group-hover:ring-[var(--loja)] group-hover:shadow-lg sm:size-24">
                    {c.image ? <Image src={c.image} alt="" fill sizes="96px" className="object-contain p-1.5" /> : <span className="grid h-full place-items-center text-gray-300"><IconStore className="size-7" /></span>}
                  </span>
                  <span className="line-clamp-2 text-xs font-semibold text-gray-800 group-hover:text-[var(--loja-ink)] sm:text-sm">{c.name}</span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        </Reveal>
      )}

      {empty && (
        <div className="mt-12 flex flex-col items-center py-12 text-center">
          <span className="grid size-14 place-items-center rounded-2xl bg-white text-gray-400 ring-1 ring-gray-200"><IconStore className="size-7" /></span>
          <p className="mt-4 font-semibold">Nenhum produto por aqui ainda</p>
          <p className="mt-1 text-sm text-gray-500">Volte em breve: novidades chegando.</p>
        </div>
      )}

      {sections.offers.length > 0 && <Shelf id="ofertas" title="Ofertas" href={storeHref(ref, '/busca?ordem=menor-preco')}>{sections.offers.map((p, k) => <ShelfItem key={p.id}>{card(p, k < 2)}</ShelfItem>)}</Shelf>}
      {sections.best.length > 0 && <Shelf id="mais-vendidos" title="Mais vendidos" href={storeHref(ref, '/busca?ordem=mais-vendidos')}>{sections.best.map((p) => <ShelfItem key={p.id}>{card(p)}</ShelfItem>)}</Shelf>}
      {sections.news.length > 0 && <Shelf id="novidades" title="Novidades" href={storeHref(ref, '/busca?ordem=novidades')}>{sections.news.map((p, k) => <ShelfItem key={p.id}>{card(p, !sections.offers.length && k < 2)}</ShelfItem>)}</Shelf>}
      {sections.viewed.length > 0 && <Shelf id="mais-vistos" title="Mais vistos">{sections.viewed.map((p) => <ShelfItem key={p.id}>{card(p)}</ShelfItem>)}</Shelf>}
      {shelves.filter((s) => s.items.length).map(({ c, items }) => (
        <Shelf key={c.id} id={`cat-${c.slug}`} title={c.name} href={storeHref(ref, `/c/${c.slug}`)}>{items.map((p) => <ShelfItem key={p.id}>{card(p)}</ShelfItem>)}</Shelf>
      ))}

      {!empty && (
        <div className="mt-12 text-center">
          <Link href={storeHref(ref, '/busca')} className="inline-flex rounded-lg bg-[var(--loja)] px-8 py-3.5 text-sm font-bold text-[var(--loja-fg)] shadow-sm hover:brightness-95">Ver todos os produtos</Link>
        </div>
      )}
    </div>
  )
}
