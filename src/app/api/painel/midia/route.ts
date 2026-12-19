// Envio de fotos e vídeos dos produtos: PUT /api/painel/midia?produto=<id>  (corpo = o arquivo, um por pedido).
// Logo da vitrine: PUT /api/painel/midia?logo=principal|clara|favicon|compartilhar (PNG/JPG/WebP/SVG; SVG vira PNG).
// Estampa do personalizado: PUT /api/painel/midia?estampa=<produto>&local=<id do local no Drop System> (só PNG, até 20 MB).
// Fica FORA do middleware (que guarda o corpo inteiro em memória) e grava em disco em pedaços, com limite de tamanho.
// Exige a sessão do lojista (ou suporte) e que o produto seja da loja atual. Fotos viram WebP; vídeos (mp4/webm/mov,
// até 95 MB) ficam como estão, com capa gerada pelo ffmpeg.
import { createWriteStream } from 'node:fs'
import { mkdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { storeForAction } from '@/lib/store-context'
import { deleteMediaFile, MAX_UPLOAD_BYTES, MAX_VIDEO_BYTES, MediaError, saveImage, saveVideoFile } from '@/lib/media'
import { audit } from '@/lib/audit'
import { LOGO_SLOTS, logoUploadProblem, type LogoSlot } from '@/lib/storefront/appearance'
import { processLogo } from '@/lib/storefront/logo'
import { artOptions, checkStamp, CustomError, MAX_STAMP_BYTES, recomputeCustomCost, saveStamp } from '@/lib/custom-product'

/** Estampa (PNG) de um local de impressão do personalizado. O local precisa valer para a peça base (conferido no Drop System). */
async function uploadArtwork(req: Request, storeId: string, productId: string, placementId: string, actor: { type: 'CLIENT' | 'SUPERADMIN'; id: string; name: string }) {
  if ((req.headers.get('content-type') || '').toLowerCase() !== 'image/png') return NextResponse.json({ error: 'A estampa precisa ser PNG.' }, { status: 415 })
  if (Number(req.headers.get('content-length') || 0) > MAX_STAMP_BYTES) return NextResponse.json({ error: 'Estampa maior que 20 MB.' }, { status: 413 })
  try {
    const o = await artOptions(prisma, storeId, productId.slice(0, 40))
    if (o.product.supplierRef) return NextResponse.json({ error: 'Use “Criar personalizado” para estampar esta peça.' }, { status: 400 })
    if (!o.acceptsArt) return NextResponse.json({ error: 'Esta peça não aceita estampa no Drop System.' }, { status: 400 })
    const pl = o.placements.find((x) => x.id === placementId)
    if (!pl) return NextResponse.json({ error: 'Esse local de impressão não vale para esta peça.' }, { status: 400 })
    const buf = Buffer.from(await req.arrayBuffer())
    if (!buf.length) return NextResponse.json({ error: 'Arquivo vazio.' }, { status: 400 })
    const check = await checkStamp(buf, pl.name)
    const saved = await saveStamp(storeId, buf)
    const position = await prisma.productArtwork.count({ where: { productId: o.product.id } })
    const data = { placementName: pl.name, placementPriceCents: pl.priceCents, url: saved.url, path: saved.path, width: check.width, height: check.height, hasAlpha: check.hasAlpha }
    await prisma.productArtwork.upsert({
      where: { productId_placementId: { productId: o.product.id, placementId: pl.id } },
      create: { productId: o.product.id, placementId: pl.id, position, ...data },
      update: data,
    })
    // Personalizado: a sincronização nunca troca título, descrição, fotos nem estampas.
    await prisma.product.update({ where: { id: o.product.id }, data: { isCustom: true, titleEdited: true, descriptionEdited: true, imagesEdited: true } })
    await recomputeCustomCost(prisma, o.product.id)
    await audit({ actor, action: 'product.artwork', targetType: 'product', targetId: o.product.id, summary: `Enviou a estampa “${pl.name}” do personalizado ${o.product.title}` })
    return NextResponse.json({ ok: true, warnings: check.warnings })
  } catch (e) {
    const msg = e instanceof MediaError || e instanceof CustomError ? e.message : 'Não foi possível processar a estampa.'
    return NextResponse.json({ error: msg }, { status: 400 })
  }
}

const LOGO_FIELDS: Record<LogoSlot, { url: 'logoUrl' | 'logoLightUrl' | 'faviconUrl' | 'shareImageUrl'; path: 'logoPath' | 'logoLightPath' | 'faviconPath' | 'shareImagePath'; label: string }> = {
  principal: { url: 'logoUrl', path: 'logoPath', label: 'a logo' },
  clara: { url: 'logoLightUrl', path: 'logoLightPath', label: 'a logo clara' },
  favicon: { url: 'faviconUrl', path: 'faviconPath', label: 'o ícone da aba' },
  compartilhar: { url: 'shareImageUrl', path: 'shareImagePath', label: 'a imagem de compartilhamento' },
}

/** Logo (e variações) da loja atual: PNG/JPG/WebP/SVG (SVG conferido e convertido para PNG), grava em WebP. */
async function uploadLogo(req: Request, store: { id: string; name: string } & Record<string, unknown>, slot: LogoSlot, actor: { type: 'CLIENT' | 'SUPERADMIN'; id: string; name: string }) {
  const type = (req.headers.get('content-type') || '').toLowerCase()
  const early = logoUploadProblem(type, Number(req.headers.get('content-length') || 1))
  if (early) return NextResponse.json({ error: early }, { status: 415 })
  const buf = Buffer.from(await req.arrayBuffer())
  try {
    const img = await processLogo(store.id, buf, type, slot)
    const f = LOGO_FIELDS[slot]
    const old = store[f.path] as string | null
    await prisma.store.update({ where: { id: store.id }, data: { [f.url]: img.url, [f.path]: img.path } })
    if (old && old !== img.path) await deleteMediaFile(old)
    await audit({ actor, action: 'store.logo', targetType: 'store', targetId: store.id, summary: `Trocou ${f.label} da loja ${store.name}` })
    return NextResponse.json({ ok: true, url: img.url, warning: img.warning })
  } catch (e) {
    return NextResponse.json({ error: e instanceof MediaError ? e.message : 'Não foi possível processar a imagem.' }, { status: 400 })
  }
}

export const dynamic = 'force-dynamic'
export const maxDuration = 300

export async function PUT(req: Request) {
  const ctx = await storeForAction()
  if (!ctx) return NextResponse.json({ error: 'Sem loja.' }, { status: 401 })
  const url = new URL(req.url)
  if (url.searchParams.get('logo')) {
    const slot = (url.searchParams.get('logo') === '1' ? 'principal' : url.searchParams.get('logo')) as LogoSlot
    if (!LOGO_SLOTS.includes(slot)) return NextResponse.json({ error: 'Tipo de imagem inválido.' }, { status: 400 })
    return uploadLogo(req, ctx.store, slot, ctx.actor)
  }
  if (url.searchParams.get('estampa')) return uploadArtwork(req, ctx.store.id, url.searchParams.get('estampa')!, (url.searchParams.get('local') || '').slice(0, 60), ctx.actor)
  const productId = (url.searchParams.get('produto') || '').slice(0, 40)
  const product = await prisma.product.findFirst({ where: { id: productId, storeId: ctx.store.id }, select: { id: true, _count: { select: { images: true } } } })
  if (!product) return NextResponse.json({ error: 'Produto não encontrado.' }, { status: 404 })
  if (product._count.images >= 30) return NextResponse.json({ error: 'Cada produto pode ter até 30 mídias.' }, { status: 400 })
  const type = (req.headers.get('content-type') || '').toLowerCase()
  const isVideo = type.startsWith('video/')
  if (!isVideo && !/^image\/(jpeg|png|webp)$/.test(type)) return NextResponse.json({ error: 'Use fotos JPG, PNG ou WebP, ou vídeos MP4, WebM ou MOV.' }, { status: 415 })
  const limit = isVideo ? MAX_VIDEO_BYTES : MAX_UPLOAD_BYTES
  const declared = Number(req.headers.get('content-length') || 0)
  if (declared > limit) return NextResponse.json({ error: isVideo ? 'Vídeo maior que 95 MB.' : 'Foto maior que 10 MB.' }, { status: 413 })
  if (!req.body) return NextResponse.json({ error: 'Arquivo vazio.' }, { status: 400 })

  const dir = join(tmpdir(), 'brixly-upload')
  await mkdir(dir, { recursive: true })
  const tmp = join(dir, randomBytes(12).toString('hex'))
  let size = 0
  try {
    await new Promise<void>((resolve, reject) => {
      const out = createWriteStream(tmp)
      const reader = req.body!.getReader()
      const pump = async () => {
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          size += value.length
          if (size > limit) throw new MediaError(isVideo ? 'Vídeo maior que 95 MB.' : 'Foto maior que 10 MB.')
          if (!out.write(value)) await new Promise<void>((r) => out.once('drain', () => r()))
        }
        out.end()
      }
      out.on('finish', resolve)
      out.on('error', reject)
      pump().catch((e) => { out.destroy(); reject(e) })
    })
    if (!size) throw new MediaError('Arquivo vazio.')
    const last = await prisma.productImage.aggregate({ where: { productId: product.id }, _max: { position: true } })
    const position = (last._max.position ?? -1) + 1
    let media
    if (isVideo) {
      const v = await saveVideoFile(ctx.store.id, tmp)
      media = await prisma.productImage.create({ data: { productId: product.id, kind: 'VIDEO', url: v.url, path: v.path, posterUrl: v.posterUrl, posterPath: v.posterPath, source: 'UPLOAD', position } })
    } else {
      const img = await saveImage(ctx.store.id, await readFile(tmp))
      media = await prisma.productImage.create({ data: { productId: product.id, kind: 'IMAGE', url: img.url, path: img.path, width: img.width, height: img.height, source: 'UPLOAD', position } })
    }
    await prisma.product.update({ where: { id: product.id }, data: { imagesEdited: true } })
    return NextResponse.json({ ok: true, media: { id: media.id, url: media.url, kind: media.kind, posterUrl: media.posterUrl, source: media.source, alt: media.alt, hidden: media.hidden } })
  } catch (e) {
    return NextResponse.json({ error: e instanceof MediaError ? e.message : 'Não foi possível processar o arquivo.' }, { status: 400 })
  } finally {
    await rm(tmp, { force: true }).catch(() => {})
  }
}
