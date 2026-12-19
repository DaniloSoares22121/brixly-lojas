'use server'

import { revalidatePath } from 'next/cache'
import { prisma } from '@/lib/db'
import { audit } from '@/lib/audit'
import { storeForAction } from '@/lib/store-context'
import { cleanSeoInput } from '@/lib/seo'

export interface SeoResult { ok: boolean; message: string; errors?: Record<string, string> }

/** SEO da página inicial da loja (vazio = automático). */
export async function saveStoreSeoAction(fd: FormData): Promise<SeoResult> {
  const ctx = await storeForAction()
  if (!ctx) return { ok: false, message: 'Nenhuma loja selecionada.' }
  const seo = cleanSeoInput({ title: fd.get('seoTitle'), description: fd.get('seoDescription'), keywords: fd.get('seoKeywords') })
  if (Object.keys(seo.errors).length) return { ok: false, message: 'Confira os campos.', errors: seo.errors }
  await prisma.store.update({ where: { id: ctx.store.id }, data: seo.data })
  await audit({ actor: ctx.actor, action: 'store.seo', targetType: 'store', targetId: ctx.store.id, summary: `Atualizou o SEO da loja ${ctx.store.name}` })
  revalidatePath('/painel', 'layout')
  return { ok: true, message: 'SEO salvo. O Google atualiza na próxima visita dele (pode levar alguns dias).' }
}
