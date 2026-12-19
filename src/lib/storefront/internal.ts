// Consulta interna do construtor do Brixly Sites: "este nome já é de uma loja?" (para um site não pegar o nome).
// Puro: a rota /api/interno/slug/[slug] injeta a busca no banco.
import { safeEqual } from '../crypto'
import { SLUG_RE } from './reserved'

export type InternalSlugResponse = { status: 404 | 401 | 400; body: { error: string } } | { status: 200; body: { loja: boolean } }

export async function internalSlugLookup(
  args: { providedKey: string | null; expectedKey: string | undefined | null; slug: string }, storeExists: (slug: string) => Promise<boolean>,
): Promise<InternalSlugResponse> {
  // Sem a chave configurada a rota "não existe".
  if (!args.expectedKey) return { status: 404, body: { error: 'not found' } }
  if (!args.providedKey || !safeEqual(args.providedKey, args.expectedKey)) return { status: 401, body: { error: 'unauthorized' } }
  const slug = (args.slug || '').trim().toLowerCase()
  if (!SLUG_RE.test(slug)) return { status: 200, body: { loja: false } }
  return { status: 200, body: { loja: await storeExists(slug) } }
}
