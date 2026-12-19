// Sitemap da loja: https://{slug}.brixly.com.br/sitemap.xml (o middleware reescreve para cá). Só produtos ativos DESTA loja.
import { prisma } from '@/lib/db'
import { getCategories, getStore } from '@/lib/storefront/data'
import { productPath, storeUrl } from '@/lib/storefront/links'

export const dynamic = 'force-dynamic'

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export async function GET(_: Request, { params }: { params: Promise<{ loja: string }> }) {
  const store = await getStore((await params).loja)
  if (!store || store.status !== 'ACTIVE') return new Response('Not found', { status: 404 })
  const [products, cats] = await Promise.all([
    prisma.product.findMany({ where: { storeId: store.id, active: true, supplierRemovedAt: null }, select: { id: true, title: true, updatedAt: true }, orderBy: { createdAt: 'desc' }, take: 5000 }),
    getCategories(store.id),
  ])
  const urls = [
    `<url><loc>${esc(storeUrl(store, '/'))}</loc></url>`,
    ...cats.map((c) => `<url><loc>${esc(storeUrl(store, `/c/${c.slug}`))}</loc></url>`),
    ...products.map((p) => `<url><loc>${esc(storeUrl(store, productPath(p)))}</loc><lastmod>${p.updatedAt.toISOString()}</lastmod></url>`),
  ]
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join('')}</urlset>`
  return new Response(xml, { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } })
}
