'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { prisma } from '@/lib/db'
import { audit } from '@/lib/audit'
import { storeForAction } from '@/lib/store-context'
import { mlClientFor } from '@/lib/mercadolivre/client'
import { sendMlOrderToSupplier } from '@/lib/dropsystem/marketplace'

/** Lança a venda do ML no Drop System agora (ou gera o Pix de novo / anexa a etiqueta). */
export async function sendMlSaleAction(id: string): Promise<{ ok: boolean; message: string }> {
  const ctx = await storeForAction()
  if (!ctx) return { ok: false, message: 'Nenhuma loja selecionada.' }
  const sale = await prisma.mlOrder.findFirst({ where: { id: z.string().min(1).max(40).parse(id), storeId: ctx.store.id }, select: { id: true } })
  if (!sale) return { ok: false, message: 'Venda não encontrada.' }
  const r = await sendMlOrderToSupplier(prisma, ctx.store.id, sale.id, { ml: mlClientFor(prisma, ctx.store.id) }, { manual: true, actorName: ctx.actor.name ?? undefined })
  await audit({ actor: ctx.actor, action: r.ok ? 'mlorder.sent_to_supplier' : 'mlorder.supplier_failed', targetType: 'mlorder', targetId: sale.id, summary: r.ok ? `Lançou a venda do ML no Drop System: ${r.message}` : `Falhou ao lançar a venda do ML no Drop System: ${r.error}` })
  revalidatePath('/painel/pedidos/mercado-livre')
  return r.ok ? { ok: true, message: r.message } : { ok: false, message: r.error }
}
