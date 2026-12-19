import type { MetadataRoute } from 'next'
import { publicOrigin } from '@/lib/request'

export const dynamic = 'force-dynamic'

/** robots.txt do domínio principal. Lojas em subdomínio têm o próprio (o middleware reescreve para /{loja}/robots.txt). */
export default async function robots(): Promise<MetadataRoute.Robots> {
  const origin = await publicOrigin()
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: ['/admin', '/painel', '/cliente', '/entrar', '/primeiro-acesso', '/api/'] }],
    sitemap: `${origin}/sitemap.xml`,
    host: origin,
  }
}
