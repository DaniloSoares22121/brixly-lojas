// robots.txt da loja: https://{slug}.brixly.com.br/robots.txt (o middleware reescreve para cá).
import { getStore } from '@/lib/storefront/data'
import { storeUrl } from '@/lib/storefront/links'

export const dynamic = 'force-dynamic'

export async function GET(_: Request, { params }: { params: Promise<{ loja: string }> }) {
  const store = await getStore((await params).loja)
  if (!store) return new Response('Not found', { status: 404 })
  const body = store.status === 'ACTIVE'
    ? `User-agent: *\nAllow: /\nDisallow: /carrinho\nDisallow: /checkout\nDisallow: /pedido/\n\nSitemap: ${storeUrl(store, '/sitemap.xml')}\n`
    : 'User-agent: *\nDisallow: /\n'
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } })
}
