import type { Metadata } from 'next'
import Image, { getImageProps } from 'next/image'
import Link from 'next/link'
import { notFound, permanentRedirect } from 'next/navigation'
import BannerCarousel, { type Slide } from '@/components/loja/BannerCarousel'
import ProductCard from '@/components/loja/ProductCard'
import Shelf, { ShelfItem } from '@/components/loja/Shelf'
import { IconStore } from '@/components/icons'
import { categoryShelf, getBanners, getCategories, getPayMethods, getStore, homeSections, storeRef, type ProductCard as Card } from '@/lib/storefront/data'
import { productPath, storeHref } from '@/lib/storefront/links'
import { isExternalLink } from '@/lib/storefront/appearance'

export const dynamic = 'force-dynamic'

type Props = { params: Promise<{ loja: string }>; searchParams: Promise<{ q?: string; categoria?: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const store = await getStore((await params).loja)
  if (!store) return {}
  return { title: { absolute: store.tagline ? `${store.name} · ${store.tagline}` : store.name } }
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

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6">
      <h1 className="sr-only">{store.name}</h1>
      <div className="pt-4 sm:pt-6">
        {slides.length ? (
          <BannerCarousel slides={slides} label={`Destaques da ${store.name}`} />
        ) : (
          // Sem banner cadastrado: banner automático com a cor, a frase e alguns produtos da loja.
          <section className="relative overflow-hidden rounded-xl bg-[var(--loja)] text-[var(--loja-fg)] sm:rounded-2xl">
            <div className="pointer-events-none absolute -right-24 -top-24 size-80 rounded-full bg-white/10" aria-hidden />
            <div className="pointer-events-none absolute -bottom-32 left-1/3 size-72 rounded-full bg-black/10" aria-hidden />
            <div className="relative grid items-center gap-6 px-6 py-8 sm:px-10 sm:py-10 md:grid-cols-[1.1fr_1fr]">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.2em] opacity-80">{sections.offers.length ? 'Ofertas da semana' : 'Novidades na loja'}</p>
                <p className="mt-2 text-3xl font-black leading-tight tracking-tight sm:text-4xl lg:text-5xl">{store.tagline || `Bem-vindo à ${store.name}`}</p>
                <Link href={storeHref(ref, '/busca')} className="mt-6 inline-flex rounded-lg bg-white px-6 py-3 text-sm font-bold text-gray-900 shadow-lg transition hover:translate-y-[-1px]">Ver produtos</Link>
              </div>
              {showcase.length > 0 && (
                <div className="hidden grid-cols-3 gap-3 md:grid">
                  {showcase.map((p, k) => (
                    <Link key={p.id} href={storeHref(ref, productPath(p))} className={`relative aspect-[3/4] overflow-hidden rounded-xl bg-white shadow-xl ${k === 1 ? '-translate-y-3' : 'translate-y-3'}`}>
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
        <nav aria-label="Atalhos de categorias" className="mt-8">
          <ul className="-mx-4 flex gap-4 overflow-x-auto px-4 pb-2 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:justify-center sm:gap-6 sm:px-0 [&::-webkit-scrollbar]:hidden">
            {categories.map((c) => (
              <li key={c.id} className="shrink-0">
                <Link href={storeHref(ref, `/c/${c.slug}`)} className="group flex w-20 flex-col items-center gap-2 text-center sm:w-24">
                  <span className="relative size-20 overflow-hidden rounded-full bg-white ring-2 ring-gray-200 transition group-hover:ring-[var(--loja)] sm:size-24">
                    {c.image ? <Image src={c.image} alt="" fill sizes="96px" className="object-contain p-1.5" /> : <span className="grid h-full place-items-center text-gray-300"><IconStore className="size-7" /></span>}
                  </span>
                  <span className="line-clamp-2 text-xs font-semibold text-gray-800 group-hover:text-[var(--loja-ink)] sm:text-sm">{c.name}</span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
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
