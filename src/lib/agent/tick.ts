// Volta do worker (a cada 3 min, e logo depois de uma venda) para cada loja ligada ao Financio ou com envio automático:
//  1. vendas novas do Mercado Livre entram na loja (e viram aviso)
//  2. vendas pagas (do ML e da loja) vão sozinhas para o Drop System, se o lojista ligou o envio automático
//  3. avisos: venda paga na loja, pergunta nova no ML, conta do ML desconectada
import type { PrismaClient } from '@prisma/client'
import { mlClientFor, MlError, type MlFetch } from '../mercadolivre/client'
import { importMlOrders } from '../mercadolivre/orders'
import { OPEN_STATES, sendMlOrderToSupplier } from '../dropsystem/marketplace'
import { sendOrderToSupplier } from '../dropsystem/orders'
import type { FetchLike } from '../dropsystem/client'
import { orderNo } from '../order-status'
import { brl, emitAgentEvent } from './events'

export interface AgentTickResult { mlNew: number; mlSent: number; storeSent: number; events: number; errors: string[] }

export async function agentTick(prisma: PrismaClient, storeId: string, opts: { mlFetch?: MlFetch; dropFetch?: FetchLike; now?: Date } = {}): Promise<AgentTickResult> {
  const now = opts.now ?? new Date()
  const r: AgentTickResult = { mlNew: 0, mlSent: 0, storeSent: 0, events: 0, errors: [] }
  const [link, ml, supplier] = await Promise.all([
    prisma.agentLink.findUnique({ where: { storeId } }),
    prisma.mlConnection.findUnique({ where: { storeId } }),
    prisma.supplierConnection.findUnique({ where: { storeId } }),
  ])
  const auto = !!supplier?.autoSendOrders && !!supplier.autoSendSince

  // 1 e 2: Mercado Livre
  if (ml?.status === 'CONNECTED') {
    const api = mlClientFor(prisma, storeId, opts.mlFetch)
    try {
      r.mlNew = (await importMlOrders(prisma, api, ml, now)).created
      if (auto) {
        const open = await prisma.mlOrder.findMany({ where: { storeId, status: 'paid', supplierState: { in: [...OPEN_STATES] }, paidAt: { gte: supplier!.autoSendSince! }, attempts: { lt: 8 } }, orderBy: { paidAt: 'asc' }, take: 20, select: { id: true } })
        for (const o of open) {
          const out = await sendMlOrderToSupplier(prisma, storeId, o.id, { ml: api, fetch: opts.dropFetch, now: () => now.getTime() })
          if (out.ok && ['pix', 'paid', 'paid_no_label'].includes(out.state)) r.mlSent++
          if (!out.ok) r.errors.push(out.error)
        }
      }
      if (link) r.events += await newQuestions(prisma, storeId, api, ml.mlUserId)
    } catch (e) {
      r.errors.push((e as Error).message)
      if (e instanceof MlError && e.reconnect) r.events += await once(prisma, storeId, 'ml.reconnect', '⚠️ O Mercado Livre desconectou a sua conta da loja. Entre em Configurações › Mercado Livre e conecte de novo, senão as vendas e o estoque param de sincronizar.')
    }
  } else if (ml?.status === 'ERROR') {
    r.events += await once(prisma, storeId, 'ml.reconnect', '⚠️ O Mercado Livre desconectou a sua conta da loja. Entre em Configurações › Mercado Livre e conecte de novo, senão as vendas e o estoque param de sincronizar.')
  }

  // 3: vendas da loja
  if (link) {
    const paid = await prisma.order.findMany({ where: { storeId, status: 'PAID', paidAt: { gt: link.ordersSeenAt } }, orderBy: { paidAt: 'asc' }, take: 30, include: { items: { select: { title: true, quantity: true } } } })
    for (const o of paid) {
      await emitAgentEvent(prisma, storeId, 'order.paid', `🛍️ Venda paga na loja! Pedido ${orderNo(o.number, o.id)} — ${brl(o.totalCents)}${o.customerName ? `, ${o.customerName}` : ''}: ${o.items.map((i) => `${i.quantity}x ${i.title}`).join(' + ')}.${auto ? '' : ' Para mandar ao Drop System, é só me pedir.'}`, { orderId: o.id })
      r.events++
    }
    if (paid.length) await prisma.agentLink.update({ where: { storeId }, data: { ordersSeenAt: paid[paid.length - 1].paidAt! } })
  }
  if (auto) {
    const pending = await prisma.order.findMany({
      where: { storeId, status: 'PAID', fulfillmentStatus: 'PENDING', supplierIdempotencyKey: null, supplierError: null, paidAt: { gte: supplier!.autoSendSince! }, items: { some: { product: { OR: [{ supplierRef: { not: null } }, { catalogProductId: { not: null } }] } } } },
      orderBy: { paidAt: 'asc' }, take: 10, select: { id: true, number: true },
    })
    if (pending.length) {
      const owner = await prisma.store.findUniqueOrThrow({ where: { id: storeId }, select: { client: { select: { name: true, email: true, cpf: true } } } })
      for (const p of pending) {
        const out = await sendOrderToSupplier(prisma, storeId, p.id, { name: owner.client.name, email: owner.client.email, document: owner.client.cpf }, 'Envio automático', { fetch: opts.dropFetch })
        const after = await prisma.order.findUniqueOrThrow({ where: { id: p.id }, select: { supplierOrderNumber: true, supplierPixCode: true, supplierTotalCents: true, supplierPaymentStatus: true } })
        const no = orderNo(p.number, p.id)
        if (!out.ok) {
          await emitAgentEvent(prisma, storeId, 'supplier.problem', `⚠️ Não consegui mandar o pedido ${no} da loja ao Drop System: ${out.error}`, { orderId: p.id })
          r.errors.push(out.error)
        } else if (after.supplierPixCode) {
          await emitAgentEvent(prisma, storeId, 'supplier.pix', `🧾 O pedido ${no} da loja virou o pedido ${after.supplierOrderNumber ?? ''} no Drop System (${brl(after.supplierTotalCents ?? 0)}). A carteira não cobria, então gerei o Pix. Ele vence em 10 minutos:\n\n${after.supplierPixCode}`, { orderId: p.id, pix: after.supplierPixCode })
          r.storeSent++
        } else {
          await emitAgentEvent(prisma, storeId, 'supplier.sent', `🧾 O pedido ${no} da loja foi para o Drop System (pedido ${after.supplierOrderNumber ?? ''}) e já foi pago com o saldo da carteira (${brl(after.supplierTotalCents ?? 0)}).`, { orderId: p.id })
          r.storeSent++
        }
      }
    }
  }
  return r
}

/** Aviso que só sai uma vez por dia (ex.: reconectar o ML). */
async function once(prisma: PrismaClient, storeId: string, type: 'ml.reconnect', text: string) {
  const recent = await prisma.agentEvent.count({ where: { storeId, type, createdAt: { gt: new Date(Date.now() - 86_400_000) } } })
  if (recent) return 0
  return (await emitAgentEvent(prisma, storeId, type, text)) ? 1 : 0
}

/** Pergunta nova sem resposta no ML → aviso (cada pergunta uma vez). */
async function newQuestions(prisma: PrismaClient, storeId: string, api: ReturnType<typeof mlClientFor>, sellerId: string) {
  const qs = await api.unansweredQuestions(sellerId, 30)
  if (!qs.length) return 0
  const seen = new Set((await prisma.agentEvent.findMany({ where: { storeId, type: 'ml.question' }, orderBy: { id: 'desc' }, take: 300, select: { data: true } }))
    .map((e) => String((e.data as { questionId?: string } | null)?.questionId ?? '')))
  const fresh = qs.filter((q) => !seen.has(String(q.id))).reverse()
  if (!fresh.length) return 0
  const titles = new Map((await prisma.mlListing.findMany({ where: { storeId, mlItemId: { in: fresh.map((q) => q.item_id || '') } }, select: { mlItemId: true, product: { select: { title: true } } } })).map((l) => [l.mlItemId, l.product?.title]))
  let n = 0
  for (const q of fresh) {
    const title = titles.get(q.item_id || '') || q.item_id || 'um anúncio'
    await emitAgentEvent(prisma, storeId, 'ml.question', `❓ Pergunta nova no Mercado Livre em “${title}”:\n"${String(q.text || '').slice(0, 500)}"\n\nQuer que eu responda? Me diz o que falar (ou peça para eu sugerir).`, { questionId: String(q.id), itemId: q.item_id })
    n++
  }
  return n
}
