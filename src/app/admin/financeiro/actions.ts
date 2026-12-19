'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { prisma } from '@/lib/db'
import { requireSuperadmin } from '@/lib/auth'
import { audit } from '@/lib/audit'
import { ensureBilling } from '@/lib/billing'

export async function syncBillingAction(clientId: string): Promise<{ ok: boolean; message: string }> {
  const admin = await requireSuperadmin()
  const id = z.string().min(1).max(40).parse(clientId)
  const client = await prisma.client.findUnique({ where: { id }, select: { name: true, asaasSubscriptionId: true } })
  if (!client) return { ok: false, message: 'Cliente não encontrado.' }
  const r = await ensureBilling(id)
  await audit({
    actor: { type: 'SUPERADMIN', id: admin.id, name: admin.name }, action: client.asaasSubscriptionId ? 'billing.sync' : 'billing.create', targetType: 'client', targetId: id,
    summary: `${client.asaasSubscriptionId ? 'Sincronizou' : 'Gerou'} a cobrança de ${client.name}${r.ok ? '' : ' (falhou)'}`, meta: r.ok ? { mode: r.mode } : { error: r.error },
  })
  revalidatePath('/admin', 'layout')
  if (!r.ok) return { ok: false, message: r.error }
  return { ok: true, message: client.asaasSubscriptionId ? 'Cobrança sincronizada com o Asaas.' : `Cobrança criada (${r.mode === 'PIX_AUTOMATICO' ? 'Pix Automático' : 'assinatura Pix'}).` }
}
