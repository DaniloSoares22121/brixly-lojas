// Avisos para o Financio (assistente de WhatsApp). Ele lê /api/agente/v1/eventos em ordem pelo id e manda cada texto
// ao lojista. Só grava quando a loja está ligada ao Financio (sem ligação ninguém leria).
import type { Prisma, PrismaClient } from '@prisma/client'

export type AgentEventType =
  | 'order.paid' | 'ml.order' | 'ml.cancelled' | 'ml.question'
  | 'supplier.sent' | 'supplier.pix' | 'supplier.paid' | 'supplier.label' | 'supplier.problem'
  | 'ml.reconnect' | 'ml.publish'

type Db = Pick<PrismaClient, 'agentLink' | 'agentEvent'>

export async function emitAgentEvent(prisma: Db, storeId: string, type: AgentEventType, text: string, data?: Prisma.InputJsonValue) {
  if (!(await prisma.agentLink.count({ where: { storeId } }))) return null
  return prisma.agentEvent.create({ data: { storeId, type, text: text.slice(0, 3500), data } })
}

/** Apaga avisos com mais de 30 dias (o Financio já leu há muito tempo). */
export function pruneAgentEvents(prisma: Db, now = new Date()) {
  return prisma.agentEvent.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - 30 * 86_400_000) } } })
}

export const brl = (cents: number) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
