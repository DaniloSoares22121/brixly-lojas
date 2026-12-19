import type { Metadata } from 'next'
import { prisma } from '@/lib/db'
import { requireStore } from '@/lib/store-context'
import { brandColorOf, productPath, storeUrl } from '@/lib/storefront/links'
import { DEFAULT_ACCENT, DEFAULT_BG } from '@/lib/storefront/appearance'
import StoreLookView from './StoreLookView'

export const metadata: Metadata = { title: 'Aparência da loja' }
export const dynamic = 'force-dynamic'

export default async function LojaConfigPage() {
  const { store } = await requireStore()
  const [banners, products, categories, sample] = await Promise.all([
    prisma.storeBanner.findMany({ where: { storeId: store.id }, orderBy: [{ position: 'asc' }, { createdAt: 'asc' }], select: { id: true, imageUrl: true, mobileUrl: true, link: true, alt: true, active: true } }),
    prisma.product.findMany({ where: { storeId: store.id, active: true }, orderBy: { title: 'asc' }, take: 500, select: { id: true, title: true } }),
    prisma.category.findMany({ where: { storeId: store.id, active: true }, orderBy: [{ position: 'asc' }, { name: 'asc' }], select: { name: true, slug: true } }),
    prisma.product.findMany({
      where: { storeId: store.id, active: true, images: { some: { hidden: false, kind: 'IMAGE' } } }, orderBy: { createdAt: 'desc' }, take: 4,
      select: { title: true, priceCents: true, compareAtCents: true, images: { where: { hidden: false, kind: 'IMAGE' }, orderBy: { position: 'asc' }, take: 1, select: { url: true } } },
    }),
  ])
  return (
    <StoreLookView
      store={{
        name: store.name, url: storeUrl(store), logoUrl: store.logoUrl, logoLightUrl: store.logoLightUrl, faviconUrl: store.faviconUrl, shareImageUrl: store.shareImageUrl,
        brandColor: brandColorOf(store.brandColor), accentColor: store.accentColor || DEFAULT_ACCENT, bgColor: store.bgColor || DEFAULT_BG,
        cornerStyle: store.cornerStyle, cardShape: store.cardShape, fontFamily: store.fontFamily,
        tagline: store.tagline, announcement: store.announcement, whatsapp: store.contactWhatsapp, instagram: store.contactInstagram, manualShippingCents: store.manualShippingCents,
      }}
      banners={banners}
      products={products.map((p) => ({ title: p.title, path: productPath(p) }))}
      categories={categories}
      sample={sample.map((p) => ({ title: p.title, priceCents: p.priceCents, compareAtCents: p.compareAtCents, image: p.images[0]?.url ?? null }))}
    />
  )
}
