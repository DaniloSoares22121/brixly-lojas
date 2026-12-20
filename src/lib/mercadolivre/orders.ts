// Vendas do Mercado Livre na loja (para o painel, para o Financio avisar no WhatsApp e para lançar no Drop System).
// Agrupa por ENVIO: um carrinho com 2 anúncios é 1 caixa/1 etiqueta. NÃO mexe no estoque: a venda já baixou o estoque
// no ML e a sincronização de anúncios traz essa diferença para a loja (planStock).
import type { MlConnection, PrismaClient } from '@prisma/client'
import { brl, emitAgentEvent } from '../agent/events'
import type { MlClient, MlOrderRaw } from './client'

const PAID = new Set(['paid', 'partially_refunded'])
const DAY = 86_400_000

export interface MlSaleGroup {
  shipmentId: string
  mlOrderIds: string[]
  buyer: string | null
  paid: boolean
  cancelled: boolean
  totalCents: number
  paidAt: Date | null
  items: { mlItemId: string; mlVariationId: string; sku: string | null; title: string; quantity: number; unitPriceCents: number }[]
}

/** Pedidos do ML → vendas por envio (puro). Sem envio (retirada/“a combinar”) vira "o<id do pedido>". */
export function groupSales(orders: MlOrderRaw[]): MlSaleGroup[] {
  const map = new Map<string, MlSaleGroup & { statuses: string[] }>()
  for (const o of orders) {
    const ship = o.shipping?.id ? String(o.shipping.id) : `o${o.id}`
    const g = map.get(ship) ?? { shipmentId: ship, mlOrderIds: [], buyer: o.buyer?.nickname ?? null, paid: false, cancelled: false, totalCents: 0, paidAt: null, items: [], statuses: [] }
    map.set(ship, g)
    if (g.mlOrderIds.includes(String(o.id))) continue
    g.mlOrderIds.push(String(o.id))
    g.statuses.push(String(o.status || ''))
    if (!PAID.has(String(o.status))) continue
    g.totalCents += Math.round(Number(o.total_amount || 0) * 100)
    const at = o.date_closed || o.date_created
    if (at && (!g.paidAt || new Date(at) > g.paidAt)) g.paidAt = new Date(at)
    for (const i of o.order_items || []) {
      g.items.push({
        mlItemId: String(i.item?.id || ''), mlVariationId: i.item?.variation_id != null ? String(i.item.variation_id) : '',
        sku: (i.item?.seller_sku || i.item?.seller_custom_field || null) as string | null, title: String(i.item?.title || 'Produto'),
        quantity: Number(i.quantity || 1), unitPriceCents: Math.round(Number(i.unit_price || 0) * 100),
      })
    }
  }
  return [...map.values()].map(({ statuses, ...g }) => ({ ...g, paid: g.items.length > 0, cancelled: statuses.length > 0 && statuses.every((s) => s === 'cancelled' || s === 'invalid') }))
}

/** Texto curto da venda: "2x Camiseta Preta M + 1x Boné". */
export const saleTitle = (items: { quantity: number; title: string }[]) => items.map((i) => `${i.quantity}x ${i.title}`).join(' + ').slice(0, 400)

/**
 * Busca as vendas dos últimos dias e grava as novas. Vendas de antes de conectar a conta não entram (já foram tratadas
 * fora daqui). Devolve quantas novas e quantas canceladas.
 */
export async function importMlOrders(prisma: PrismaClient, api: MlClient, conn: Pick<MlConnection, 'storeId' | 'mlUserId' | 'createdAt'>, now = new Date()) {
  const from = new Date(Math.max(conn.createdAt.getTime() - DAY, now.getTime() - 10 * DAY))
  const groups = groupSales(await api.orders(conn.mlUserId, from))
  if (!groups.length) return { created: 0, cancelled: 0 }
  const known = new Map((await prisma.mlOrder.findMany({ where: { storeId: conn.storeId, shipmentId: { in: groups.map((g) => g.shipmentId) } } })).map((o) => [o.shipmentId, o]))
  const links = await prisma.mlListing.findMany({
    where: { storeId: conn.storeId, mlItemId: { in: [...new Set(groups.flatMap((g) => g.items.map((i) => i.mlItemId)))] } },
    select: { mlItemId: true, mlVariationId: true, productId: true, variantId: true },
  })
  const linkOf = (itemId: string, variationId: string) => links.find((l) => l.mlItemId === itemId && l.mlVariationId === variationId) ?? links.find((l) => l.mlItemId === itemId && !variationId)
  let created = 0, cancelled = 0
  for (const g of groups.reverse()) {
    const old = known.get(g.shipmentId)
    if (old) {
      if (g.cancelled && old.status !== 'cancelled') {
        await prisma.mlOrder.update({ where: { id: old.id }, data: { status: 'cancelled', mlOrderIds: g.mlOrderIds, ...(['new', 'error', 'not_drop', 'mixed', 'unmapped'].includes(old.supplierState) ? { supplierState: 'cancelled' } : {}) } })
        const items = await prisma.mlOrderItem.findMany({ where: { mlOrderId: old.id }, select: { quantity: true, title: true } })
        await emitAgentEvent(prisma, conn.storeId, 'ml.cancelled', `↩️ Venda do Mercado Livre cancelada: ${saleTitle(items)} (${brl(old.totalCents)}).${old.supplierOrderNumber ? ` O pedido ${old.supplierOrderNumber} já está no Drop System: cancela lá antes que eles produzam.` : ''}`, { mlOrderId: old.id })
        cancelled++
      } else if (g.mlOrderIds.length !== old.mlOrderIds.length && g.paid) {
        await prisma.mlOrder.update({ where: { id: old.id }, data: { mlOrderIds: g.mlOrderIds } })
      }
      continue
    }
    if (!g.paid || !g.paidAt || g.paidAt < conn.createdAt) continue
    const row = await prisma.mlOrder.create({
      data: {
        storeId: conn.storeId, shipmentId: g.shipmentId, mlOrderIds: g.mlOrderIds, buyer: g.buyer, totalCents: g.totalCents, paidAt: g.paidAt,
        items: { create: g.items.map((i) => ({ ...i, productId: linkOf(i.mlItemId, i.mlVariationId)?.productId ?? null, variantId: linkOf(i.mlItemId, i.mlVariationId)?.variantId ?? null })) },
      },
    }).catch((e) => ((e as { code?: string }).code === 'P2002' ? null : Promise.reject(e)))
    if (!row) continue
    created++
    await emitAgentEvent(prisma, conn.storeId, 'ml.order', `🛒 Venda no Mercado Livre! ${saleTitle(g.items)} — ${brl(g.totalCents)}${g.buyer ? `, comprador ${g.buyer}` : ''}.`, { mlOrderId: row.id, shipmentId: g.shipmentId, totalCents: g.totalCents })
  }
  return { created, cancelled }
}
