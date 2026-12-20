// Leituras da vitrine (servidor). TODA consulta filtra pela loja do slug e só seleciona campos públicos:
// nada de custo, supplierRef, dados do fornecedor ou de outras lojas vai para o HTML/JSON do navegador.
import 'server-only'
import { cache } from 'react'
import { headers } from 'next/headers'
import { prisma } from '../db'
import { publicOrigin } from '../request'
import { BASE_HEADER, BASE_SUBDOMAIN } from './reserved'
import { STORE_PUBLIC_ORIGIN } from './links'
import { paymentAccountFor, payMethodsOf } from './payment'
import { productOrder, productWhere, type ListFilters } from './filters'
import type { Prisma } from '@prisma/client'

export const PAGE_SIZE = 24

/** Base dos links desta página: "" quando servida em {slug}.brixly.com.br, "/{slug}" em lojas.brixly.com.br/{slug}. */
export async function linkBase(slug: string): Promise<string> {
  return (await headers()).get(BASE_HEADER) === BASE_SUBDOMAIN ? '' : `/${slug}`
}

/** Loja + base dos links, pronta para storeHref(). */
export async function storeRef(slug: string) {
  return { slug, base: await linkBase(slug) }
}

/** Endereço do APP (webhooks dos pagamentos): nunca o subdomínio da loja. */
export async function appOrigin(): Promise<string> {
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/$/, '')
  return (await headers()).get(BASE_HEADER) === BASE_SUBDOMAIN ? STORE_PUBLIC_ORIGIN : publicOrigin()
}

export const getStore = cache(async (slug: string) => {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug.length > 60) return null
  return prisma.store.findUnique({
    where: { slug },
    select: {
      id: true, slug: true, name: true, status: true, logoUrl: true, brandColor: true, tagline: true, contactWhatsapp: true, contactInstagram: true,
      manualShippingCents: true, defaultPaymentProvider: true, announcement: true,
      logoLightUrl: true, faviconUrl: true, shareImageUrl: true, accentColor: true, bgColor: true, cornerStyle: true, cardShape: true, fontFamily: true,
      seoTitle: true, seoDescription: true, seoKeywords: true,
    },
  })
})
export type PublicStore = NonNullable<Awaited<ReturnType<typeof getStore>>>

/** Meios de pagamento que o comprador pode escolher (null = a loja ainda não recebe pedidos). */
export const getPayMethods = cache(async (storeId: string, defaultPaymentProvider: PublicStore['defaultPaymentProvider']) => {
  const acc = await paymentAccountFor(prisma, { id: storeId, defaultPaymentProvider })
  return acc ? { provider: acc.provider, ...payMethodsOf(acc.provider) } : null
})

/** Categorias com produto à venda + miniatura (foto da categoria ou a do produto mais novo dela). */
export const getCategories = cache(async (storeId: string) => {
  const live = { active: true, supplierRemovedAt: null }
  const rows = await prisma.category.findMany({
    where: { storeId, active: true, products: { some: live } },
    orderBy: [{ position: 'asc' }, { name: 'asc' }],
    select: {
      id: true, name: true, slug: true, imageUrl: true, seoTitle: true, seoDescription: true, seoKeywords: true,
      _count: { select: { products: { where: live } } },
      products: { where: { ...live, images: { some: { hidden: false, kind: 'IMAGE' } } }, orderBy: { createdAt: 'desc' }, take: 1, select: { images: { where: { hidden: false, kind: 'IMAGE' }, orderBy: { position: 'asc' }, take: 1, select: { url: true } } } },
    },
  })
  return rows.map((c) => ({
    id: c.id, name: c.name, slug: c.slug, count: c._count.products, image: c.imageUrl || c.products[0]?.images[0]?.url || null,
    seo: { seoTitle: c.seoTitle, seoDescription: c.seoDescription, seoKeywords: c.seoKeywords },
  }))
})
export type PublicCategory = Awaited<ReturnType<typeof getCategories>>[number]

export const getBanners = cache(async (storeId: string) =>
  prisma.storeBanner.findMany({ where: { storeId, active: true }, orderBy: [{ position: 'asc' }, { createdAt: 'asc' }], take: 50, select: { id: true, imageUrl: true, width: true, height: true, mobileUrl: true, link: true, alt: true } }),
)

const cardSelect = {
  id: true, title: true, priceCents: true, compareAtCents: true, stock: true,
  images: { where: { hidden: false, kind: 'IMAGE' as const }, orderBy: { position: 'asc' as const }, take: 2, select: { url: true, width: true, height: true, alt: true } },
  variants: { where: { active: true }, select: { priceCents: true, stock: true } },
}

export type ProductCard = ReturnType<typeof toCard>

function toCard(p: { id: string; title: string; priceCents: number; compareAtCents: number | null; stock: number | null; images: { url: string; width: number | null; height: number | null; alt: string | null }[]; variants: { priceCents: number | null; stock: number | null }[] }) {
  const prices = p.variants.length ? p.variants.map((v) => v.priceCents ?? p.priceCents) : [p.priceCents]
  const min = Math.min(...prices)
  const soldOut = p.variants.length ? p.variants.every((v) => v.stock === 0) : p.stock === 0
  return {
    id: p.id, title: p.title, priceCents: min, fromPrice: new Set(prices).size > 1,
    compareAtCents: p.compareAtCents && p.compareAtCents > min ? p.compareAtCents : null,
    soldOut, hasVariants: p.variants.length > 0, image: p.images[0] ?? null, image2: p.images[1] ?? null,
  }
}

async function cardsByIds(storeId: string, ids: string[]) {
  if (!ids.length) return []
  const rows = await prisma.product.findMany({ where: { storeId, active: true, supplierRemovedAt: null, id: { in: ids } }, select: cardSelect })
  const by = new Map(rows.map((r) => [r.id, toCard(r)]))
  return ids.map((id) => by.get(id)).filter((x): x is ProductCard => !!x)
}

/** Quantidade vendida (pedidos pagos) por produto da loja. */
const soldCounts = cache(async (storeId: string) => {
  const rows = await prisma.orderItem.groupBy({ by: ['productId'], where: { productId: { not: null }, order: { storeId, status: 'PAID' } }, _sum: { quantity: true } })
  return new Map(rows.map((r) => [r.productId!, r._sum.quantity ?? 0]))
})

/** Listagem (categoria/busca) com filtros, ordenação e páginas. */
export async function listProducts(storeId: string, f: ListFilters, categoryId?: string | null) {
  const where = productWhere(storeId, f, categoryId)
  const skip = (f.pagina - 1) * PAGE_SIZE
  let products: ProductCard[]
  let total: number
  if (f.ordem === 'mais-vendidos') {
    const [ids, sold] = await Promise.all([prisma.product.findMany({ where, select: { id: true, createdAt: true }, take: 2000 }), soldCounts(storeId)])
    ids.sort((a, b) => (sold.get(b.id) ?? 0) - (sold.get(a.id) ?? 0) || b.createdAt.getTime() - a.createdAt.getTime())
    total = ids.length
    products = await cardsByIds(storeId, ids.slice(skip, skip + PAGE_SIZE).map((x) => x.id))
  } else {
    const [rows, n] = await Promise.all([prisma.product.findMany({ where, orderBy: productOrder(f.ordem, !!f.q), skip, take: PAGE_SIZE, select: cardSelect }), prisma.product.count({ where })])
    products = rows.map(toCard)
    total = n
  }
  return { products, total, pages: Math.max(1, Math.ceil(total / PAGE_SIZE)) }
}

/** Opções de filtro dentro da categoria/busca atual (sem os próprios filtros de cor/tamanho/preço). */
export async function listFacets(storeId: string, f: ListFilters, categoryId?: string | null) {
  const base: Prisma.ProductWhereInput = productWhere(storeId, { q: f.q, minCents: null, maxCents: null, cor: null, tamanho: null }, categoryId)
  const [colors, sizes, price] = await Promise.all([
    prisma.productVariant.findMany({ where: { active: true, color: { not: null }, product: base }, distinct: ['color'], select: { color: true }, take: 40 }),
    prisma.productVariant.findMany({ where: { active: true, size: { not: null }, product: base }, distinct: ['size'], select: { size: true }, take: 40 }),
    prisma.product.aggregate({ where: base, _min: { priceCents: true }, _max: { priceCents: true } }),
  ])
  const SIZE_ORDER = ['RN', 'PP', 'P', 'M', 'G', 'GG', 'XG', 'XGG', 'EG', 'EGG', 'G1', 'G2', 'G3', 'G4', 'U', 'ÚNICO']
  const rank = (x: string) => { const i = SIZE_ORDER.indexOf(x.toUpperCase()); return i >= 0 ? i : 100 + (Number(x) || 0) }
  return {
    colors: [...new Set(colors.map((c) => c.color!.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR')),
    sizes: [...new Set(sizes.map((s) => s.size!.trim()).filter(Boolean))].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b, 'pt-BR')),
    minCents: price._min.priceCents ?? 0, maxCents: price._max.priceCents ?? 0,
  }
}

/** Vitrines da página inicial. Seção vazia não aparece. */
export async function homeSections(storeId: string) {
  const live = { storeId, active: true, supplierRemovedAt: null }
  const since = new Date(Date.now() - 30 * 86_400_000)
  const [offers, news, sold, viewed] = await Promise.all([
    prisma.product.findMany({ where: { ...live, compareAtCents: { not: null } }, orderBy: { updatedAt: 'desc' }, take: 40, select: cardSelect }),
    prisma.product.findMany({ where: live, orderBy: { createdAt: 'desc' }, take: 12, select: cardSelect }),
    soldCounts(storeId),
    prisma.storeEvent.groupBy({ by: ['productId'], where: { storeId, type: 'VIEW', productId: { not: null }, createdAt: { gte: since } }, _count: { _all: true }, orderBy: { _count: { productId: 'desc' } }, take: 12 }),
  ])
  const bestIds = [...sold.entries()].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([id]) => id)
  const [best, mostViewed] = await Promise.all([cardsByIds(storeId, bestIds), cardsByIds(storeId, viewed.map((v) => v.productId!))])
  return {
    offers: offers.map(toCard).filter((c) => c.compareAtCents).slice(0, 12),
    best, news: news.map(toCard), viewed: mostViewed,
  }
}

/** Produtos de uma categoria (faixa da home). */
export async function categoryShelf(storeId: string, categoryId: string, take = 12) {
  const rows = await prisma.product.findMany({ where: { storeId, active: true, supplierRemovedAt: null, categoryId }, orderBy: { createdAt: 'desc' }, take, select: cardSelect })
  return rows.map(toCard)
}

/** Sugestões da busca enquanto digita. */
export async function suggestProducts(storeId: string, q: string) {
  const term = q.trim().slice(0, 60)
  if (term.length < 2) return []
  const rows = await prisma.product.findMany({
    where: productWhere(storeId, { q: term, minCents: null, maxCents: null, cor: null, tamanho: null }),
    orderBy: { title: 'asc' }, take: 6, select: cardSelect,
  })
  return rows.map(toCard)
}

export async function getProduct(storeId: string, id: string) {
  return prisma.product.findFirst({
    where: { id, storeId, active: true, supplierRemovedAt: null },
    select: {
      id: true, title: true, description: true, priceCents: true, compareAtCents: true, stock: true, categoryId: true,
      seoTitle: true, seoDescription: true, seoKeywords: true, sku: true,
      category: { select: { name: true, slug: true, active: true } },
      images: { where: { hidden: false }, orderBy: { position: 'asc' }, select: { id: true, kind: true, url: true, posterUrl: true, width: true, height: true, alt: true, mockupKey: true } },
      variants: { where: { active: true }, orderBy: { position: 'asc' }, select: { id: true, name: true, color: true, size: true, priceCents: true, stock: true } },
    },
  })
}

export async function relatedProducts(storeId: string, productId: string, categoryId: string | null) {
  const rows = await prisma.product.findMany({
    where: { storeId, active: true, supplierRemovedAt: null, id: { not: productId }, ...(categoryId ? { categoryId } : {}) },
    orderBy: { createdAt: 'desc' }, take: 12, select: cardSelect,
  })
  return rows.map(toCard)
}

/**
 * Prova social REAL do produto: visitantes únicos nas últimas 24 h e unidades vendidas (pedidos pagos).
 * Nunca inventa número: a página só mostra quando passa de um mínimo.
 */
export async function productPulse(storeId: string, productId: string) {
  const since = new Date(Date.now() - 86_400_000)
  const [visitors, sold] = await Promise.all([
    prisma.storeEvent.findMany({ where: { storeId, productId, type: 'VIEW', createdAt: { gte: since } }, distinct: ['visitorHash'], select: { visitorHash: true }, take: 1000 }),
    prisma.orderItem.aggregate({ where: { productId, order: { storeId, status: 'PAID' } }, _sum: { quantity: true } }),
  ])
  return { visitors24h: visitors.length, sold: sold._sum.quantity ?? 0 }
}
