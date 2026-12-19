import type { MetadataRoute } from 'next'
import { publicOrigin } from '@/lib/request'
import { getSettings } from '@/lib/settings'

export const dynamic = 'force-dynamic'

/** Sitemap do domínio principal: a página de vendas. Cada loja publica o seu em /{loja}/sitemap.xml. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [origin, s] = await Promise.all([publicOrigin(), getSettings()])
  return [{ url: `${origin}/`, lastModified: s.updatedAt, changeFrequency: 'weekly', priority: 1 }]
}
