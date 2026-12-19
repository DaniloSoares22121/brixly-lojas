'use server'

import { revalidatePath } from 'next/cache'
import { Prisma } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '@/lib/db'
import { storeForAction } from '@/lib/store-context'
import { slugify } from '@/lib/format'
import { deleteMediaFile, MediaError, saveImage } from '@/lib/media'
import { cleanSeoInput } from '@/lib/seo'

export interface CatResult { ok: boolean; message: string; errors?: Record<string, string> }
const NO_STORE: CatResult = { ok: false, message: 'Nenhuma loja selecionada.' }
const idSchema = z.string().min(1).max(40)

const schema = z.object({
  name: z.string().trim().min(2, 'Informe o nome.').max(60, 'Máximo 60 caracteres.'),
  slug: z.string().trim().toLowerCase().min(2, 'Mínimo 2 caracteres.').max(60).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use letras minúsculas, números e hífen.'),
  active: z.enum(['0', '1']),
})

function ok(message: string): CatResult {
  revalidatePath('/painel', 'layout')
  return { ok: true, message }
}

export async function saveCategoryAction(categoryId: string | null, fd: FormData): Promise<CatResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  const name = String(fd.get('name') || '')
  const parsed = schema.safeParse({ name, slug: String(fd.get('slug') || '') || slugify(name), active: String(fd.get('active') || '1') })
  if (!parsed.success) {
    const errors: Record<string, string> = {}
    for (const i of parsed.error.issues) errors[String(i.path[0])] ??= i.message
    return { ok: false, message: 'Confira os campos.', errors }
  }
  // SEO só é tocado quando o formulário manda os campos (telas antigas não apagam o que já foi salvo).
  const hasSeo = fd.has('seoTitle') || fd.has('seoDescription') || fd.has('seoKeywords')
  const seo = cleanSeoInput({ title: fd.get('seoTitle'), description: fd.get('seoDescription'), keywords: fd.get('seoKeywords') })
  if (hasSeo && Object.keys(seo.errors).length) return { ok: false, message: 'Confira os campos.', errors: seo.errors }
  const seoData = hasSeo ? seo.data : {}
  const sid = ctx.store.id
  let cat
  try {
    if (categoryId) {
      const existing = await prisma.category.findFirst({ where: { id: idSchema.parse(categoryId), storeId: sid } })
      if (!existing) return { ok: false, message: 'Categoria não encontrada.' }
      cat = await prisma.category.update({ where: { id: existing.id }, data: { name: parsed.data.name, slug: parsed.data.slug, active: parsed.data.active === '1', ...seoData } })
    } else {
      const last = await prisma.category.aggregate({ where: { storeId: sid }, _max: { position: true } })
      cat = await prisma.category.create({ data: { storeId: sid, name: parsed.data.name, slug: parsed.data.slug, active: parsed.data.active === '1', ...seoData, position: (last._max.position ?? -1) + 1 } })
    }
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return { ok: false, message: 'Confira os campos.', errors: { slug: 'Já existe uma categoria com esse endereço.' } }
    throw e
  }
  const file = fd.get('image')
  if (file && typeof file === 'object' && 'arrayBuffer' in file && file.size > 0) {
    try {
      const img = await saveImage(sid, Buffer.from(await (file as File).arrayBuffer()))
      await prisma.category.update({ where: { id: cat.id }, data: { imageUrl: img.url } })
    } catch (e) {
      return { ok: false, message: e instanceof MediaError ? `Categoria salva, mas a imagem não: ${e.message}` : 'Categoria salva, mas a imagem não pôde ser processada.' }
    }
  } else if (fd.get('removeImage') === '1') {
    await prisma.category.update({ where: { id: cat.id }, data: { imageUrl: null } })
    if (cat.imageUrl?.startsWith('/media/')) await deleteMediaFile(cat.imageUrl.slice('/media/'.length))
  }
  return ok(categoryId ? 'Categoria salva.' : 'Categoria criada.')
}

export async function deleteCategoryAction(categoryId: string): Promise<CatResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  const cat = await prisma.category.findFirst({ where: { id: idSchema.parse(categoryId), storeId: ctx.store.id } })
  if (!cat) return { ok: false, message: 'Categoria não encontrada.' }
  // Produtos ficam sem categoria (onDelete: SetNull) e marcados como "editados": a sincronização não recria a ligação
  // (e só recria a categoria do fornecedor se chegar um produto NOVO dela).
  await prisma.product.updateMany({ where: { storeId: ctx.store.id, categoryId: cat.id }, data: { categoryEdited: true } })
  await prisma.category.delete({ where: { id: cat.id } })
  return ok('Categoria apagada. Os produtos dela ficaram sem categoria.')
}

export async function reorderCategoriesAction(ordered: string[]): Promise<CatResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  const list = z.array(idSchema).max(500).parse(ordered)
  const mine = await prisma.category.findMany({ where: { storeId: ctx.store.id }, select: { id: true } })
  const set = new Set(mine.map((c) => c.id))
  if (list.length !== set.size || !list.every((id) => set.has(id))) return { ok: false, message: 'Lista desatualizada. Recarregue a página.' }
  await prisma.$transaction(list.map((id, i) => prisma.category.update({ where: { id }, data: { position: i } })))
  return ok('Ordem salva.')
}

export async function setCategoryActiveAction(categoryId: string, active: boolean): Promise<CatResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  const r = await prisma.category.updateMany({ where: { id: idSchema.parse(categoryId), storeId: ctx.store.id }, data: { active } })
  if (!r.count) return { ok: false, message: 'Categoria não encontrada.' }
  return ok(active ? 'Categoria visível na loja.' : 'Categoria escondida da loja.')
}

/** Define exatamente quais produtos ficam nesta categoria. */
export async function setCategoryProductsAction(categoryId: string, productIds: string[]): Promise<CatResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  const sid = ctx.store.id
  const cat = await prisma.category.findFirst({ where: { id: idSchema.parse(categoryId), storeId: sid } })
  if (!cat) return { ok: false, message: 'Categoria não encontrada.' }
  const list = z.array(idSchema).max(5000).parse(productIds)
  await prisma.$transaction([
    prisma.product.updateMany({ where: { storeId: sid, categoryId: cat.id, id: { notIn: list } }, data: { categoryId: null, categoryEdited: true } }),
    prisma.product.updateMany({ where: { storeId: sid, id: { in: list } }, data: { categoryId: cat.id, categoryEdited: true } }),
  ])
  return ok(`${list.length} ${list.length === 1 ? 'produto' : 'produtos'} em ${cat.name}.`)
}

export async function categoryProductsAction(categoryId: string) {
  const ctx = await storeForAction()
  if (!ctx) return null
  const cat = await prisma.category.findFirst({ where: { id: idSchema.parse(categoryId), storeId: ctx.store.id }, select: { id: true } })
  if (!cat) return null
  const products = await prisma.product.findMany({
    where: { storeId: ctx.store.id }, orderBy: { title: 'asc' }, take: 2000,
    select: { id: true, title: true, sku: true, active: true, categoryId: true, category: { select: { name: true } }, images: { take: 1, orderBy: { position: 'asc' }, select: { url: true } } },
  })
  return products.map((p) => ({ id: p.id, title: p.title, sku: p.sku, active: p.active, inThis: p.categoryId === cat.id, other: p.categoryId && p.categoryId !== cat.id ? p.category?.name ?? null : null, image: p.images[0]?.url ?? null }))
}
