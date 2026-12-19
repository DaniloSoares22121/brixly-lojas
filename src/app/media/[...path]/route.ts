// Serve as fotos da pasta de mídia quando o nginx não está na frente (desenvolvimento / instância de revisão).
// Em produção o nginx responde /media/ direto do disco e esta rota nem é chamada.
import { readFile } from 'node:fs/promises'
import { resolveMediaPath } from '@/lib/media'

export const dynamic = 'force-dynamic'

export async function GET(_: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const parts = (await params).path
  if (parts.length !== 2 || !/^[a-z0-9]+$/i.test(parts[0]) || !/^[a-f0-9]{16,64}\.(webp|mp4|webm|png)$/.test(parts[1])) return new Response('Not found', { status: 404 })
  const abs = resolveMediaPath(parts.join('/'))
  if (!abs) return new Response('Not found', { status: 404 })
  try {
    const buf = await readFile(abs)
    return new Response(new Uint8Array(buf), { headers: { 'Content-Type': parts[1].endsWith('.webp') ? 'image/webp' : parts[1].endsWith('.png') ? 'image/png' : parts[1].endsWith('.webm') ? 'video/webm' : 'video/mp4', 'Cache-Control': 'public, max-age=2592000, immutable', 'X-Content-Type-Options': 'nosniff' } })
  } catch {
    return new Response('Not found', { status: 404 })
  }
}
