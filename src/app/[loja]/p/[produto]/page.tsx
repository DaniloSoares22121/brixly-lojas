import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound, permanentRedirect } from 'next/navigation'
import Gallery, { type GalleryItem } from '@/components/loja/Gallery'
import ProductBuy from '@/components/loja/ProductBuy'
import ProductCard from '@/components/loja/ProductCard'
import Shelf, { ShelfItem } from '@/components/loja/Shelf'
import { IconChevronRight } from '@/components/icons'
import { getPayMethods, getProduct, getStore, relatedProducts, storeRef } from '@/lib/storefront/data'
import { productIdFromParam, productPath, STORE_PUBLIC_ORIGIN, storeHref, storeUrl } from '@/lib/storefront/links'
import { htmlToText, toDisplayHtml } from '@/lib/richtext'

export const dynamic = 'force-dynamic'

type Props = { params: Promise<{ loja: string; produto: string }> }

async function load(params: Props['params']) {
  const { loja, produto } = await params
  const store = await getStore(loja)
  const id = productIdFromParam(produto)
  if (!store || store.status !== 'ACTIVE' || !id) return null
  const product = await getProduct(store.id, id)
  return product ? { store, product, param: produto } : null
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const r = await load(params)
  if (!r) return { title: 'Produto não encontrado', robots: { index: false, follow: false } }
  const { store, product } = r
  const description = htmlToText(toDisplayHtml(product.description)).slice(0, 160) || `${product.title} na ${store.name}.`
  const img = product.images.find((m) => m.kind === 'IMAGE')
  const url = storeUrl(store, productPath(product))
  return {
    title: product.title,
    description,
    alternates: { canonical: url },
    openGraph: { type: 'website', url, title: product.title, description, siteName: store.name, ...(img ? { images: [{ url: `${STORE_PUBLIC_ORIGIN}${img.url}`, width: img.width ?? undefined, height: img.height ?? undefined }] } : {}) },
  }
}

export default async function ProdutoPage({ params }: Props) {
  const r = await load(params)
  if (!r) notFound()
  const { store, product } = r
  const ref = await storeRef(store.slug)
  const canonical = productPath(product).slice(3)
  if (decodeURIComponent(r.param) !== canonical) permanentRedirect(storeHref(ref, productPath(product)))

  const media: GalleryItem[] = product.images.map((m) => ({ id: m.id, kind: m.kind, url: m.url, posterUrl: m.posterUrl, alt: m.alt }))
  // Fotos primeiro, vídeos depois da primeira foto.
  const firstImage = media.findIndex((m) => m.kind === 'IMAGE')
  if (firstImage > 0) media.unshift(...media.splice(firstImage, 1))
  const related = await relatedProducts(store.id, product.id, product.categoryId)
  const desc = toDisplayHtml(product.description)
  const prices = product.variants.map((v) => v.priceCents ?? product.priceCents)
  const offerPrice = prices.length ? Math.min(...prices) : product.priceCents
  const inStock = product.variants.length ? product.variants.some((v) => v.stock !== 0) : product.stock !== 0
  const jsonLd = {
    '@context': 'https://schema.org', '@type': 'Product', name: product.title, description: htmlToText(desc).slice(0, 500) || undefined,
    image: media.filter((m) => m.kind === 'IMAGE').slice(0, 5).map((m) => `${STORE_PUBLIC_ORIGIN}${m.url}`),
    offers: { '@type': 'Offer', priceCurrency: 'BRL', price: (offerPrice / 100).toFixed(2), availability: inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock', url: storeUrl(store, productPath(product)) },
  }

  const pay = await getPayMethods(store.id, store.defaultPaymentProvider)
  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
      <nav aria-label="Você está em" className="flex flex-wrap items-center gap-1 py-4 text-xs text-gray-500">
        <Link href={storeHref(ref)} className="hover:text-gray-900 hover:underline">Início</Link>
        {product.category?.active && (
          <>
            <IconChevronRight className="size-3" />
            <Link href={storeHref(ref, `/c/${product.category.slug}`)} className="hover:text-gray-900 hover:underline">{product.category.name}</Link>
          </>
        )}
        <IconChevronRight className="size-3" />
        <span className="line-clamp-1 font-medium text-gray-800">{product.title}</span>
      </nav>
      <div className="grid gap-6 rounded-[var(--raio)] bg-white p-4 ring-1 ring-gray-200 sm:p-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-10">
        <Gallery items={media} title={product.title} />
        <div>
          <h1 className="text-xl font-bold leading-snug tracking-tight text-gray-900 sm:text-2xl">{product.title}</h1>
          <div className="mt-4">
            <ProductBuy
              slug={store.slug}
              product={{ id: product.id, title: product.title, priceCents: product.priceCents, compareAtCents: product.compareAtCents, stock: product.stock, variants: product.variants }}
              checkoutHref={storeHref(ref, '/checkout')}
              pix={!!pay}
            />
          </div>
        </div>
      </div>
      {desc && (
        <section className="mt-6 rounded-[var(--raio)] bg-white p-5 ring-1 ring-gray-200 sm:p-8">
          <h2 className="text-lg font-extrabold">Descrição do produto</h2>
          <div className="prose-loja mt-4 max-w-3xl text-[15px] leading-relaxed text-gray-700" dangerouslySetInnerHTML={{ __html: desc }} />
        </section>
      )}

      {related.length > 0 && (
        <Shelf id="relacionados" title="Você também pode gostar">
          {related.map((p) => <ShelfItem key={p.id}><ProductCard p={p} href={storeHref(ref, productPath(p))} slug={store.slug} pix={!!pay} /></ShelfItem>)}
        </Shelf>
      )}
    </div>
  )
}
