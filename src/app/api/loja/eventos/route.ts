// Registro público de cliques da vitrine (a futura loja chama ao abrir um produto / adicionar ao carrinho).
//
//   POST /api/loja/eventos   { "store": "<slug da loja>", "product": "<id do produto>", "type": "view" | "add_to_cart" }
//   (JSON, ou texto com JSON — funciona com navigator.sendBeacon). Responde sempre 202 rápido, sem dizer se contou.
//
// Proteções: robôs/pré-visualizações ignorados (user-agent), até 60 eventos/min por IP, a mesma pessoa vendo o mesmo
// produto conta 1 vez a cada 30 min, loja precisa estar ativa e o produto ser dela. Não guarda IP (só hash diário).
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/db'
import { EventLimiter, isBot, visitorHash } from '@/lib/events'
import { dayKey } from '@/lib/format'

export const dynamic = 'force-dynamic'

const limiter = new EventLimiter()
const schema = z.object({
  store: z.string().trim().toLowerCase().min(2).max(60).regex(/^[a-z0-9-]+$/),
  product: z.string().trim().min(5).max(40).regex(/^[a-z0-9]+$/i).optional(),
  type: z.enum(['view', 'add_to_cart']),
})

function cors(req: Request, res: NextResponse) {
  const origin = req.headers.get('origin') || ''
  if (/^https:\/\/([a-z0-9-]+\.)*lojas\.brixly\.com\.br$/.test(origin) || /^http:\/\/localhost(:\d+)?$/.test(origin)) {
    res.headers.set('Access-Control-Allow-Origin', origin)
    res.headers.set('Vary', 'Origin')
    res.headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS')
    res.headers.set('Access-Control-Allow-Headers', 'Content-Type')
    res.headers.set('Access-Control-Max-Age', '86400')
  }
  return res
}

export async function OPTIONS(req: Request) {
  return cors(req, new NextResponse(null, { status: 204 }))
}

export async function POST(req: Request) {
  const ok = () => cors(req, NextResponse.json({ ok: true }, { status: 202 }))
  const ua = req.headers.get('user-agent') || ''
  const ip = (req.headers.get('x-real-ip') || req.headers.get('x-forwarded-for')?.split(',')[0] || 'local').trim()
  if (isBot(ua)) return ok()
  if (!limiter.allow(`ip:${ip}`)) return cors(req, NextResponse.json({ ok: false }, { status: 429 }))

  const raw = (await req.text()).slice(0, 2000)
  let parsed
  try {
    parsed = schema.safeParse(JSON.parse(raw))
  } catch {
    return cors(req, NextResponse.json({ ok: false }, { status: 400 }))
  }
  if (!parsed.success) return cors(req, NextResponse.json({ ok: false }, { status: 400 }))
  const { store: slug, product, type } = parsed.data

  const day = dayKey()
  const vh = visitorHash(ip, ua, day, process.env.SESSION_SECRET || 'brixly')
  if (!limiter.first(`${vh}:${slug}:${product || '-'}:${type}`)) return ok()

  const store = await prisma.store.findUnique({ where: { slug }, select: { id: true, status: true } })
  if (!store || store.status !== 'ACTIVE') return ok()
  let productId: string | null = null
  if (product) {
    const p = await prisma.product.findFirst({ where: { id: product, storeId: store.id }, select: { id: true } })
    if (!p) return ok()
    productId = p.id
  }
  await prisma.storeEvent.create({ data: { storeId: store.id, productId, type: type === 'view' ? 'VIEW' : 'ADD_TO_CART', visitorHash: vh } })
  return ok()
}
