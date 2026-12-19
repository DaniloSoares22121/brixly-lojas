// GET /api/interno/slug/{slug}  (header x-chave-interna = LOJAS_CHAVE_INTERNA) → { loja: true|false }
// Usado pelo construtor do Brixly Sites para não deixar um site pegar o nome de uma loja. Só leitura.
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { internalSlugLookup } from '@/lib/storefront/internal'

export const dynamic = 'force-dynamic'

export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const r = await internalSlugLookup(
    { providedKey: req.headers.get('x-chave-interna'), expectedKey: process.env.LOJAS_CHAVE_INTERNA, slug },
    async (s) => !!(await prisma.store.findUnique({ where: { slug: s }, select: { id: true } })),
  )
  return NextResponse.json(r.body, { status: r.status, headers: { 'Cache-Control': 'no-store' } })
}
