'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { prisma } from '@/lib/db'
import { audit } from '@/lib/audit'
import { deleteMediaFile, MediaError, saveImage, MAX_UPLOAD_BYTES } from '@/lib/media'
import { storeForAction } from '@/lib/store-context'
import { isValidPhone, onlyDigits, parseMoneyToCents } from '@/lib/format'
import { normalizeInstagram, productIdFromParam, productPath } from '@/lib/storefront/links'
import { BANNER_DESKTOP, BANNER_MOBILE, bannerLinkOk, CARD_SHAPES, CORNERS, externalLinkOk, FONTS, isLightBackground, LOGO_SLOTS, normalizeHex, reorderIds, type LogoSlot } from '@/lib/storefront/appearance'

export interface LookResult { ok: boolean; message: string; errors?: Record<string, string> }

const hex = (label: string) => z.string().transform((v, ctx) => {
  const h = normalizeHex(v)
  if (!h) ctx.addIssue({ code: 'custom', message: `${label}: use uma cor no formato #RRGGBB.` })
  return h ?? ''
})

const schema = z.object({
  brandColor: hex('Cor principal'),
  accentColor: hex('Cor de destaque'),
  bgColor: hex('Fundo').refine((v) => !v || isLightBackground(v), 'O fundo precisa ser claro (branco, cinza bem claro ou creme).'),
  cornerStyle: z.enum(Object.keys(CORNERS) as [string, ...string[]]),
  cardShape: z.enum(Object.keys(CARD_SHAPES) as [string, ...string[]]),
  fontFamily: z.enum(Object.keys(FONTS) as [string, ...string[]]),
  tagline: z.string().trim().max(90, 'Use até 90 caracteres.'),
  announcement: z.string().trim().max(120, 'Use até 120 caracteres.'),
  whatsapp: z.string().trim().max(20).refine((v) => !v || isValidPhone(v), 'WhatsApp inválido (com DDD).'),
  instagram: z.string().trim().max(80).refine((v) => !v || normalizeInstagram(v) !== null, 'Instagram inválido (ex.: @minhaloja).'),
  shipping: z.string().trim().max(20),
})

/** Aparência (cores, estilo, fonte), faixa de aviso, contato e frete fixo dos produtos próprios — só da loja atual. */
export async function saveStoreLookAction(fd: FormData): Promise<LookResult> {
  const ctx = await storeForAction()
  if (!ctx) return { ok: false, message: 'Nenhuma loja selecionada.' }
  const g = (k: string) => String(fd.get(k) ?? '')
  const parsed = schema.safeParse({
    brandColor: g('brandColor'), accentColor: g('accentColor'), bgColor: g('bgColor'), cornerStyle: g('cornerStyle') || 'ROUNDED', cardShape: g('cardShape') || 'SQUARE',
    fontFamily: g('fontFamily') || 'inter', tagline: g('tagline'), announcement: g('announcement'), whatsapp: g('whatsapp'), instagram: g('instagram'), shipping: g('shipping'),
  })
  if (!parsed.success) {
    const errors: Record<string, string> = {}
    for (const i of parsed.error.issues) errors[String(i.path[0])] ??= i.message
    return { ok: false, message: 'Confira os campos.', errors }
  }
  const d = parsed.data
  const shippingCents = d.shipping ? parseMoneyToCents(d.shipping) : 0
  if (shippingCents === null || shippingCents < 0 || shippingCents > 100_000) return { ok: false, message: 'Confira os campos.', errors: { shipping: 'Valor de frete inválido (até R$ 1.000,00).' } }
  await prisma.store.update({
    where: { id: ctx.store.id },
    data: {
      brandColor: d.brandColor, accentColor: d.accentColor, bgColor: d.bgColor, cornerStyle: d.cornerStyle, cardShape: d.cardShape, fontFamily: d.fontFamily,
      tagline: d.tagline || null, announcement: d.announcement || null, contactWhatsapp: d.whatsapp ? onlyDigits(d.whatsapp) : null,
      contactInstagram: normalizeInstagram(d.instagram), manualShippingCents: shippingCents,
    },
  })
  await audit({ actor: ctx.actor, action: 'store.look', targetType: 'store', targetId: ctx.store.id, summary: `Atualizou a aparência da loja ${ctx.store.name}`, meta: { manualShippingCents: shippingCents } })
  revalidatePath('/painel', 'layout')
  return { ok: true, message: 'Aparência salva. Já aparece na loja.' }
}

const SLOT_FIELDS: Record<LogoSlot, ['logoUrl' | 'logoLightUrl' | 'faviconUrl' | 'shareImageUrl', 'logoPath' | 'logoLightPath' | 'faviconPath' | 'shareImagePath']> = {
  principal: ['logoUrl', 'logoPath'], clara: ['logoLightUrl', 'logoLightPath'], favicon: ['faviconUrl', 'faviconPath'], compartilhar: ['shareImageUrl', 'shareImagePath'],
}

export async function removeLogoAction(slot: string = 'principal'): Promise<LookResult> {
  const ctx = await storeForAction()
  if (!ctx) return { ok: false, message: 'Nenhuma loja selecionada.' }
  if (!LOGO_SLOTS.includes(slot as LogoSlot)) return { ok: false, message: 'Tipo inválido.' }
  const [u, p] = SLOT_FIELDS[slot as LogoSlot]
  const old = ctx.store[p]
  await prisma.store.update({ where: { id: ctx.store.id }, data: { [u]: null, [p]: null } })
  if (old) await deleteMediaFile(old)
  revalidatePath('/painel', 'layout')
  return { ok: true, message: 'Imagem removida.' }
}

// ---------- Banners (sem limite; só os ativos aparecem na loja) ----------

/** Link do banner: nenhum, categoria ou produto DESTA loja, ou endereço externo http(s). false = inválido. */
async function resolveBannerLink(storeId: string, kind: string, value: string): Promise<string | null | false> {
  const v = value.trim()
  if (!kind || !v) return null
  if (kind === 'categoria') {
    const c = await prisma.category.findFirst({ where: { storeId, slug: v.slice(0, 80) }, select: { slug: true } })
    return c ? bannerLinkOk(`/c/${c.slug}`) ?? false : false
  }
  if (kind === 'produto') {
    const last = v.replace(/[?#].*$/, '').replace(/\/+$/, '').split('/').pop() || ''
    const id = productIdFromParam(last)
    const p = id ? await prisma.product.findFirst({ where: { id, storeId }, select: { id: true, title: true } }) : null
    return p ? bannerLinkOk(productPath(p)) ?? false : false
  }
  if (kind === 'url') return externalLinkOk(v) ?? false
  return false
}

/** Apaga o arquivo só se nenhum outro banner usa (a mesma imagem enviada duas vezes vira o mesmo arquivo). */
async function deleteIfUnused(path: string | null | undefined, exceptId: string) {
  if (!path) return
  const used = await prisma.storeBanner.count({ where: { id: { not: exceptId }, OR: [{ imagePath: path }, { mobilePath: path }] } })
  if (!used) await deleteMediaFile(path)
}

function fileOf(fd: FormData, key: string): File | null {
  const f = fd.get(key)
  return f && typeof f !== 'string' && f.size ? f : null
}

async function readImage(f: File): Promise<Buffer> {
  if (f.size > MAX_UPLOAD_BYTES) throw new MediaError(`“${f.name}” é maior que 10 MB.`)
  if (!/^image\/(jpeg|png|webp)$/.test(f.type)) throw new MediaError(`“${f.name}”: use JPG, PNG ou WebP.`)
  return Buffer.from(await f.arrayBuffer())
}

/** Um banner por imagem enviada (dá para mandar várias de uma vez). Entram no fim da fila, ativos e sem link. */
export async function addBannersAction(fd: FormData): Promise<LookResult> {
  const ctx = await storeForAction()
  if (!ctx) return { ok: false, message: 'Nenhuma loja selecionada.' }
  const files = fd.getAll('images').filter((f): f is File => typeof f !== 'string' && f.size > 0)
  if (!files.length) return { ok: false, message: 'Escolha pelo menos uma imagem.' }
  const last = await prisma.storeBanner.aggregate({ where: { storeId: ctx.store.id }, _max: { position: true } })
  let pos = (last._max.position ?? -1) + 1
  let added = 0
  const failed: string[] = []
  for (const f of files.slice(0, 20)) {
    try {
      const d = await saveImage(ctx.store.id, await readImage(f), BANNER_DESKTOP.width)
      await prisma.storeBanner.create({ data: { storeId: ctx.store.id, imageUrl: d.url, imagePath: d.path, width: d.width, height: d.height, position: pos++, active: true } })
      added++
    } catch (e) {
      failed.push(e instanceof MediaError ? e.message : `“${f.name}” não pôde ser lida.`)
    }
  }
  if (added) await audit({ actor: ctx.actor, action: 'store.banner', targetType: 'store', targetId: ctx.store.id, summary: `Adicionou ${added} banner(s) na loja ${ctx.store.name}` })
  revalidatePath('/painel', 'layout')
  if (!added) return { ok: false, message: failed[0] || 'Nenhuma imagem pôde ser usada.' }
  return { ok: true, message: `${added} ${added === 1 ? 'banner adicionado' : 'banners adicionados'}.${failed.length ? ` Ficaram de fora: ${failed.join(' ')}` : ''}` }
}

/** Edita um banner desta loja: link, texto alternativo, ativo e a imagem do celular (enviar/remover). */
export async function updateBannerAction(id: string, fd: FormData): Promise<LookResult> {
  const ctx = await storeForAction()
  if (!ctx) return { ok: false, message: 'Nenhuma loja selecionada.' }
  const b = await prisma.storeBanner.findFirst({ where: { id: z.string().max(40).parse(id), storeId: ctx.store.id } })
  if (!b) return { ok: false, message: 'Banner não encontrado.' }
  const link = await resolveBannerLink(ctx.store.id, String(fd.get('linkKind') || ''), String(fd.get('linkValue') || ''))
  if (link === false) return { ok: false, message: 'Link inválido: escolha um produto ou categoria desta loja, ou um endereço que comece com https://.', errors: { link: 'Link inválido.' } }
  const data: Record<string, unknown> = { link, alt: String(fd.get('alt') || '').trim().slice(0, 120) || null, active: fd.get('active') === '1' }
  let oldMobile: string | null = null
  try {
    const mob = fileOf(fd, 'mobile')
    if (mob) {
      const m = await saveImage(ctx.store.id, await readImage(mob), BANNER_MOBILE.width)
      data.mobileUrl = m.url
      data.mobilePath = m.path
      oldMobile = b.mobilePath
    } else if (fd.get('removeMobile') === '1') {
      data.mobileUrl = null
      data.mobilePath = null
      oldMobile = b.mobilePath
    }
    const desk = fileOf(fd, 'image')
    if (desk) {
      const d = await saveImage(ctx.store.id, await readImage(desk), BANNER_DESKTOP.width)
      Object.assign(data, { imageUrl: d.url, imagePath: d.path, width: d.width, height: d.height })
      if (b.imagePath && b.imagePath !== d.path) await deleteIfUnused(b.imagePath, b.id)
    }
  } catch (e) {
    return { ok: false, message: e instanceof MediaError ? e.message : 'Não foi possível salvar a imagem.' }
  }
  await prisma.storeBanner.update({ where: { id: b.id }, data })
  if (oldMobile && oldMobile !== data.mobilePath) await deleteIfUnused(oldMobile, b.id)
  revalidatePath('/painel', 'layout')
  return { ok: true, message: 'Banner salvo.' }
}

/** Nova ordem (arrastar ou setas): precisa ter exatamente os banners desta loja. */
export async function reorderBannersAction(ids: string[]): Promise<LookResult> {
  const ctx = await storeForAction()
  if (!ctx) return { ok: false, message: 'Nenhuma loja selecionada.' }
  const current = await prisma.storeBanner.findMany({ where: { storeId: ctx.store.id }, select: { id: true } })
  const order = reorderIds(current.map((b) => b.id), ids)
  if (!order) return { ok: false, message: 'A lista de banners mudou. Atualize a página.' }
  await prisma.$transaction(order.map((id, k) => prisma.storeBanner.update({ where: { id }, data: { position: k } })))
  revalidatePath('/painel', 'layout')
  return { ok: true, message: 'Ordem salva.' }
}

export async function deleteBannerAction(id: string): Promise<LookResult> {
  const ctx = await storeForAction()
  if (!ctx) return { ok: false, message: 'Nenhuma loja selecionada.' }
  // Sempre pela loja atual: banner de outra loja = não encontrado.
  const b = await prisma.storeBanner.findFirst({ where: { id: z.string().max(40).parse(id), storeId: ctx.store.id } })
  if (!b) return { ok: false, message: 'Banner não encontrado.' }
  await prisma.storeBanner.delete({ where: { id: b.id } })
  await deleteIfUnused(b.imagePath, b.id)
  await deleteIfUnused(b.mobilePath, b.id)
  revalidatePath('/painel', 'layout')
  return { ok: true, message: 'Banner removido.' }
}
