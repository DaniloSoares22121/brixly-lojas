'use server'

import { revalidatePath } from 'next/cache'
import { Prisma } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '@/lib/db'
import { requireSuperadmin } from '@/lib/auth'
import { audit } from '@/lib/audit'
import { slugify } from '@/lib/format'
import { SLUG_RE } from '@/lib/storefront/reserved'
import { SLUG_FORMAT, SLUG_TAKEN, storeSlugProblem } from '@/lib/storefront/slug-check'
import { notifyWorker } from '@/lib/storefront/worker-sync'

export interface StoreFormState { ok?: boolean; message?: string; errors?: Record<string, string> }

const schema = z.object({
  name: z.string().trim().min(2, 'Informe o nome da loja.').max(80),
  slug: z.string().trim().toLowerCase().max(40, SLUG_FORMAT).regex(SLUG_RE, SLUG_FORMAT),
  clientId: z.string().min(1, 'Escolha o cliente dono da loja.').max(40),
})

export async function createStoreAction(_: StoreFormState, fd: FormData): Promise<StoreFormState> {
  const admin = await requireSuperadmin()
  const name = String(fd.get('name') || '')
  const parsed = schema.safeParse({ name, slug: String(fd.get('slug') || '') || slugify(name), clientId: String(fd.get('clientId') || '') })
  if (!parsed.success) {
    const errors: Record<string, string> = {}
    for (const i of parsed.error.issues) errors[String(i.path[0])] ??= i.message
    return { errors }
  }
  const client = await prisma.client.findUnique({ where: { id: parsed.data.clientId }, select: { id: true, name: true } })
  if (!client) return { errors: { clientId: 'Cliente não encontrado.' } }
  // {slug}.brixly.com.br: não pode ser reservado, de outra loja nem de um site do Brixly Sites.
  const problem = await storeSlugProblem(prisma, parsed.data.slug)
  if (problem) return { errors: { slug: problem } }
  try {
    const store = await prisma.store.create({ data: parsed.data })
    await notifyWorker(prisma, store.slug, store.id)
    await audit({ actor: { type: 'SUPERADMIN', id: admin.id, name: admin.name }, action: 'store.create', targetType: 'store', targetId: store.id, summary: `Criou a loja ${store.name} para ${client.name}` })
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return { errors: { slug: SLUG_TAKEN } }
    throw e
  }
  revalidatePath('/admin', 'layout')
  return { ok: true, message: 'Loja criada!' }
}

export async function setStoreStatusAction(storeId: string, active: boolean) {
  const admin = await requireSuperadmin()
  const id = z.string().min(1).max(40).parse(storeId)
  const store = await prisma.store.update({ where: { id }, data: { status: active ? 'ACTIVE' : 'INACTIVE' } })
  await notifyWorker(prisma, store.slug, store.id)
  await audit({ actor: { type: 'SUPERADMIN', id: admin.id, name: admin.name }, action: active ? 'store.activate' : 'store.deactivate', targetType: 'store', targetId: id, summary: `${active ? 'Ativou' : 'Desativou'} a loja ${store.name}` })
  revalidatePath('/admin', 'layout')
  return { ok: true, message: `Loja ${active ? 'ativada' : 'desativada'}.` }
}
