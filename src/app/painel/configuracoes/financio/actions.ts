'use server'

import { revalidatePath } from 'next/cache'
import { prisma } from '@/lib/db'
import { audit } from '@/lib/audit'
import { storeForAction } from '@/lib/store-context'
import { financioWhatsapp, newLinkCode, whatsappLink } from '@/lib/agent/link'
import { enqueueAgentTick } from '@/lib/jobs'

export interface FinancioResult { ok: boolean; message: string; code?: string; url?: string; expiresAt?: string }
const NO_STORE: FinancioResult = { ok: false, message: 'Nenhuma loja selecionada.' }
const PATH = '/painel/configuracoes/financio'

/** Gera o código e o link do WhatsApp com ele já escrito. */
export async function financioCodeAction(): Promise<FinancioResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  if (!financioWhatsapp()) return { ok: false, message: 'O WhatsApp do Financio ainda não foi configurado no servidor.' }
  const { code, expiresAt } = await newLinkCode(prisma, ctx.store.id)
  await audit({ actor: ctx.actor, action: 'agent.code', targetType: 'store', targetId: ctx.store.id, summary: 'Gerou o código para ligar o Financio (WhatsApp)' })
  return { ok: true, message: 'Código gerado.', code, url: whatsappLink(code), expiresAt: expiresAt.toISOString() }
}

/** Já ligou? (a tela pergunta enquanto o lojista está no WhatsApp) */
export async function financioStatusAction(): Promise<{ linked: boolean }> {
  const ctx = await storeForAction()
  if (!ctx) return { linked: false }
  return { linked: !!(await prisma.agentLink.count({ where: { storeId: ctx.store.id } })) }
}

export async function unlinkFinancioAction(): Promise<FinancioResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  await prisma.agentLink.deleteMany({ where: { storeId: ctx.store.id } })
  await prisma.agentLinkCode.deleteMany({ where: { storeId: ctx.store.id } })
  await audit({ actor: ctx.actor, action: 'agent.unlink', targetType: 'store', targetId: ctx.store.id, summary: 'Desligou o Financio (WhatsApp) da loja' })
  revalidatePath(PATH)
  return { ok: true, message: 'Financio desligado. Ele não lê nem muda mais nada na sua loja.' }
}

/** Pedido pago vai sozinho ao Drop System (paga com a carteira ou gera o Pix). Só vale para pedidos pagos daqui pra frente. */
export async function setAutoSendAction(on: boolean): Promise<FinancioResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  const conn = await prisma.supplierConnection.findUnique({ where: { storeId: ctx.store.id } })
  if (!conn) return { ok: false, message: 'Conecte o Drop System em Configurações › Fornecedor primeiro.' }
  await prisma.supplierConnection.update({ where: { id: conn.id }, data: { autoSendOrders: on, ...(on && !conn.autoSendOrders ? { autoSendSince: new Date() } : {}) } })
  await audit({ actor: ctx.actor, action: on ? 'supplier.autosend_on' : 'supplier.autosend_off', targetType: 'store', targetId: ctx.store.id, summary: on ? 'Ligou o envio automático de pedidos ao Drop System' : 'Desligou o envio automático de pedidos ao Drop System' })
  if (on) await enqueueAgentTick(prisma, ctx.store.id)
  revalidatePath(PATH)
  return { ok: true, message: on ? 'Pronto: pedidos pagos a partir de agora vão sozinhos para o Drop System.' : 'Envio automático desligado.' }
}
