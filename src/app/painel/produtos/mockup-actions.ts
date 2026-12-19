'use server'

import { revalidatePath } from 'next/cache'
import { readFile } from 'node:fs/promises'
import { z } from 'zod'
import { prisma } from '@/lib/db'
import { audit } from '@/lib/audit'
import { storeForAction } from '@/lib/store-context'
import { deleteMediaFile, MediaError, resolveMediaPath, saveImage } from '@/lib/media'
import { renderMockup, type StampInput } from '@/lib/mockup'
import { garmentKindOf, GARMENT_LABEL, MOCKUP_COLORS, sidesFor } from '@/lib/mockup-shapes'

export interface MockupResult { ok: boolean; message: string; created?: number }

const MAX_COLORS = 6

/** Apaga o arquivo só se nenhuma foto (de nenhum produto) ainda aponta para ele: nomes por hash podem se repetir. */
async function dropUnusedFiles(paths: (string | null)[]) {
  for (const path of new Set(paths.filter((x): x is string => !!x))) {
    if (!(await prisma.productImage.count({ where: { path } }))) await deleteMediaFile(path)
  }
}

/**
 * Gera as fotos do produto na(s) cor(es) escolhida(s), com as estampas do lojista (frente e/ou costas).
 * As fotos geradas antes são trocadas; as outras fotos do produto ficam, depois das novas.
 */
export async function generateMockupsAction(productId: string, colorIds: string[]): Promise<MockupResult> {
  const ctx = await storeForAction()
  if (!ctx) return { ok: false, message: 'Nenhuma loja selecionada.' }
  const ids = z.array(z.string().max(20)).max(MAX_COLORS).safeParse(colorIds)
  if (!ids.success) return { ok: false, message: `Escolha até ${MAX_COLORS} cores.` }
  const colors = ids.data.map((id) => MOCKUP_COLORS.find((c) => c.id === id)).filter((c): c is NonNullable<typeof c> => !!c)
  if (!colors.length) return { ok: false, message: 'Escolha pelo menos uma cor.' }

  const p = await prisma.product.findFirst({
    where: { id: z.string().max(40).parse(productId), storeId: ctx.store.id },
    include: { category: { select: { name: true } }, artworks: { orderBy: { position: 'asc' } }, images: { orderBy: { position: 'asc' } } },
  })
  if (!p) return { ok: false, message: 'Produto não encontrado.' }
  const kind = garmentKindOf(`${p.title} ${p.category?.name ?? ''}`)
  if (!kind) return { ok: false, message: 'Ainda não temos molde para este tipo de peça (só camiseta, baby look, regata e moletom).' }

  const stamps: StampInput[] = []
  for (const a of p.artworks) {
    const abs = resolveMediaPath(a.path)
    if (!abs) continue
    try {
      stamps.push({ png: await readFile(abs), placementName: a.placementName })
    } catch {
      return { ok: false, message: `O arquivo da estampa "${a.placementName}" sumiu do servidor. Envie de novo.` }
    }
  }
  const sides = sidesFor(kind, p.artworks.map((a) => a.placementName))

  // Gera tudo antes de mexer no banco: se uma foto falhar, nada muda.
  const made: { url: string; path: string; width: number; height: number; key: string; alt: string }[] = []
  try {
    for (const c of colors) {
      for (const side of sides) {
        const buf = await renderMockup(kind, side, c.hex, stamps)
        const img = await saveImage(ctx.store.id, buf)
        made.push({ ...img, key: `${c.id}:${side}`, alt: `${p.title} — ${GARMENT_LABEL[kind].toLowerCase()} ${c.name.toLowerCase()}${side === 'back' ? ' (costas)' : ''}` })
      }
    }
  } catch (e) {
    await dropUnusedFiles(made.map((m) => m.path))
    return { ok: false, message: e instanceof MediaError ? e.message : 'Não foi possível gerar as fotos agora.' }
  }

  const old = p.images.filter((i) => i.mockupKey)
  const keep = p.images.filter((i) => !i.mockupKey)
  await prisma.$transaction([
    prisma.productImage.deleteMany({ where: { id: { in: old.map((i) => i.id) } } }),
    ...made.map((m, k) => prisma.productImage.create({
      data: { productId: p.id, url: m.url, path: m.path, width: m.width, height: m.height, source: 'UPLOAD', mockupKey: m.key, alt: m.alt, position: k },
    })),
    ...keep.map((i, k) => prisma.productImage.update({ where: { id: i.id }, data: { position: made.length + k } })),
    prisma.product.update({ where: { id: p.id }, data: { imagesEdited: true } }),
  ])
  await dropUnusedFiles(old.map((i) => i.path))

  await audit({ actor: ctx.actor, action: 'product.mockup', targetType: 'product', targetId: p.id, summary: `Gerou ${made.length} foto(s) de mockup de ${p.title}`, meta: { colors: colors.map((c) => c.id), sides } })
  revalidatePath('/painel', 'layout')
  return { ok: true, message: `${made.length} ${made.length === 1 ? 'foto gerada' : 'fotos geradas'}! Já são as primeiras do produto na loja.`, created: made.length }
}

/** Apaga as fotos geradas pelo mockup (as outras ficam). */
export async function removeMockupsAction(productId: string): Promise<MockupResult> {
  const ctx = await storeForAction()
  if (!ctx) return { ok: false, message: 'Nenhuma loja selecionada.' }
  const p = await prisma.product.findFirst({ where: { id: z.string().max(40).parse(productId), storeId: ctx.store.id }, include: { images: { orderBy: { position: 'asc' } } } })
  if (!p) return { ok: false, message: 'Produto não encontrado.' }
  const old = p.images.filter((i) => i.mockupKey)
  if (!old.length) return { ok: true, message: 'Não há fotos geradas.' }
  const keep = p.images.filter((i) => !i.mockupKey)
  await prisma.$transaction([
    prisma.productImage.deleteMany({ where: { id: { in: old.map((i) => i.id) } } }),
    ...keep.map((i, k) => prisma.productImage.update({ where: { id: i.id }, data: { position: k } })),
  ])
  await dropUnusedFiles(old.map((i) => i.path))
  revalidatePath('/painel', 'layout')
  return { ok: true, message: `${old.length} foto(s) gerada(s) removida(s).` }
}
