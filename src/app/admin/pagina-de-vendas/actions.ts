'use server'

import { revalidatePath } from 'next/cache'
import { prisma } from '@/lib/db'
import { requireSuperadmin } from '@/lib/auth'
import { audit } from '@/lib/audit'
import { landingSchema } from '@/lib/landing'

export interface LandingSaveResult { ok: boolean; message: string }

/** Salva o conteúdo da página de vendas (/) inteiro. */
export async function saveLandingAction(data: unknown): Promise<LandingSaveResult> {
  const user = await requireSuperadmin()
  const parsed = landingSchema.safeParse(data)
  if (!parsed.success) {
    const first = parsed.error.issues[0]
    return { ok: false, message: `Confira o campo "${first?.path.join(' › ') || 'desconhecido'}": ${first?.message ?? 'valor inválido'}.` }
  }
  const landing = parsed.data
  await prisma.settings.upsert({ where: { id: 1 }, create: { id: 1, landing }, update: { landing } })
  await audit({ actor: { type: 'SUPERADMIN', id: user.id, name: user.name }, action: 'landing.update', targetType: 'settings', summary: 'Atualizou a página de vendas' })
  revalidatePath('/')
  return { ok: true, message: 'Página de vendas atualizada.' }
}
