// Pedidos no fornecedor: "Enviar ao fornecedor" (1 clique) e atualização periódica de status/rastreio.
// Sem dependências do Next (o worker usa a atualização).
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import type { PrismaClient } from '@prisma/client'
import { decrypt } from '../crypto'
import { resolveMediaPath } from '../media'
import { DropSystemClient, DropSystemError, type FetchLike } from './client'
import { buildOrderDraft, itemArtworksOf, mapSupplierStatus, OrderNotReady, supplierItemsOf, supplierRefOf, type ItemArtwork, type OrderItemForSupplier, type PlacementPrices } from './mapping'

type ReadFileFn = (mediaPath: string) => Promise<Uint8Array>

async function readMedia(path: string): Promise<Uint8Array> {
  const abs = resolveMediaPath(path)
  if (!abs) throw new OrderNotReady('Arquivo de estampa inválido.')
  try {
    return await readFile(abs)
  } catch {
    throw new OrderNotReady('O arquivo de uma estampa sumiu do servidor. Envie a estampa de novo no produto.')
  }
}

const PRODUCT_FOR_SUPPLIER = {
  select: {
    supplierRef: true, costCents: true, catalogProduct: { select: { externalId: true } },
    artworks: { orderBy: { position: 'asc' as const }, select: { placementId: true, placementName: true, placementPriceCents: true, path: true, notes: true } },
  },
}

type ProductForSupplier = {
  supplierRef: string | null; costCents: number | null; catalogProduct: { externalId: string } | null
  artworks: { placementId: string; placementName: string; placementPriceCents: number; path: string; notes: string | null }[]
}

/** Item do pedido → item para o fornecedor. Estampas: a foto guardada no item na compra; pedido antigo/manual usa as do produto. */
function toSupplierItem(i: {
  sku: string | null; title: string; color: string | null; size: string | null; quantity: number; unitPriceCents: number; unitCostCents: number | null; artworks?: unknown
  product: ProductForSupplier | null
}): OrderItemForSupplier {
  const snap = itemArtworksOf(i.artworks)
  const arts: ItemArtwork[] = snap.length ? snap : (i.product?.artworks || []).map((a) => ({ placementId: a.placementId, name: a.placementName, priceCents: a.placementPriceCents, path: a.path, notes: a.notes }))
  return {
    supplierRef: supplierRefOf(i.product), sku: i.sku, title: i.title, color: i.color, size: i.size, quantity: i.quantity,
    unitPriceCents: i.unitPriceCents, unitCostCents: i.unitCostCents ?? i.product?.costCents ?? null, artworks: arts,
  }
}

/** Preço de agora dos locais de impressão (só consulta se algum item tem estampa). */
async function livePlacements(client: DropSystemClient, items: OrderItemForSupplier[]): Promise<PlacementPrices> {
  if (!items.some((i) => i.artworks?.length)) return new Map()
  return new Map((await client.artworkPlacements()).map((p) => [p.id, { name: p.name, priceCents: p.priceCents }]))
}

/** "Estampas: Peito R$ 5,90 + Costas R$ 7,00" */
export function artworkLabel(items: { artworks: { name: string; priceCents: number }[]; quantity: number }[]): string | null {
  const brl = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
  const arts = items.flatMap((i) => i.artworks.map((a) => `${a.name} ${brl(a.priceCents)}${i.quantity > 1 ? ` (×${i.quantity})` : ''}`))
  return arts.length ? `Estampas: ${arts.join(' + ')}` : null
}

export type SendResult = { ok: true; message: string } | { ok: false; error: string }

/**
 * Cria o pedido no Drop System para um pedido PAGO. Idempotente: a chave fica gravada no pedido antes de chamar, então
 * um segundo clique (ou uma nova tentativa depois de erro de rede) reaproveita a mesma chave e o Drop System não duplica.
 */
export async function sendOrderToSupplier(
  prisma: PrismaClient, storeId: string, orderId: string, payer: { name: string; email: string; document: string }, actorName: string, opts: { fetch?: FetchLike; readFile?: ReadFileFn } = {},
): Promise<SendResult> {
  const order = await prisma.order.findFirst({ where: { id: orderId, storeId }, include: { items: { include: { product: PRODUCT_FOR_SUPPLIER } } } })
  if (!order) return { ok: false, error: 'Pedido não encontrado.' }
  if (order.status !== 'PAID') return { ok: false, error: 'Só pedidos pagos vão para o fornecedor.' }
  if (order.supplierOrderId || (order.fulfillmentStatus !== 'PENDING')) return { ok: false, error: 'Este pedido já foi enviado ao fornecedor.' }
  const conn = await prisma.supplierConnection.findUnique({ where: { storeId } })
  if (!conn) return { ok: false, error: 'Conecte o Drop System em Configurações › Fornecedor primeiro.' }

  const input = { ...order, items: order.items.map(toSupplierItem) }

  const key = order.supplierIdempotencyKey || randomUUID()
  if (!order.supplierIdempotencyKey) await prisma.order.update({ where: { id: order.id }, data: { supplierIdempotencyKey: key } })

  const client = new DropSystemClient({ email: conn.email, password: decrypt(conn.passwordEnc), fetch: opts.fetch })
  try {
    // Já existe lá (tentativa anterior que caiu no meio)? Só registra.
    const prior = await client.findOrder(key).catch(() => null)
    let supplierOrderId: string | null = prior?.id ?? null
    let supplierNumber: string | null = prior?.order_number != null ? String(prior.order_number) : null
    let pix: string | null = null
    let paidWithWallet = false
    let walletBalance: number | null = null
    let amountCents: number | null = prior?.total_value != null ? Math.round(Number(prior.total_value) * 100) : null
    if (!prior) {
      // Preço atual de cada produto lá (o servidor deles recusa com 409 "Os preços mudaram" se o valor não bater).
      const prices = await client.currentPrices(input.items.map((i) => i.supplierRef).filter((x): x is string => !!x))
      const placements = await livePlacements(client, input.items)
      const { itemsCents } = supplierItemsOf(input, prices, placements)
      // Frete do Drop System até o cliente final (valor declarado = itens a preço do fornecedor, como no site).
      let shippingCents = 0
      const zipcode = (order.shipZipcode || '').replace(/\D/g, '')
      try {
        const q = await client.quoteShipping({
          zipcode,
          items: input.items.filter((i) => i.supplierRef).map((i) => ({ category_id: i.supplierRef!, quantity: i.quantity })),
          declaredValue: Number((itemsCents / 100).toFixed(2)),
        })
        if (q?.available === false) return fail(prisma, order.id, shippingRefusal(zipcode, q.reason))
        shippingCents = Math.round(Number(q?.price || 0) * 100)
      } catch (e) {
        if (e instanceof OrderNotReady) throw e
        return fail(prisma, order.id, `Não consegui cotar o frete no Drop System: ${(e as Error).message}`)
      }
      // Estampas: sobe os PNGs (caminho fixo por pedido/item/arte + upsert: reenviar não duplica).
      if (input.items.some((i) => i.artworks?.length)) {
        if (!client.userId) await client.login()
        const read = opts.readFile ?? readMedia
        for (const [ii, item] of input.items.entries()) {
          for (const [ai, art] of (item.artworks || []).entries()) {
            const remote = `${client.userId}/${key}/${ii}-${ai}.png`
            await client.uploadStamp(remote, await read(art.path))
            art.remotePath = remote
          }
        }
      }
      const { amountCents: amount, draft } = buildOrderDraft(input, shippingCents, prices, placements)
      // Saldo na carteira do Drop System cobre o pedido? Paga com ele (sem Pix). Se não der para ler o saldo, segue no Pix.
      walletBalance = await client.walletBalance().catch(() => null)
      const payWith = walletBalance != null && Math.round(walletBalance * 100) >= amount ? 'wallet' : 'pix'
      const created = await client.createOrder({ amountCents: amount, idempotencyKey: key, orderDraft: draft, payer, payWith })
      amountCents = amount
      paidWithWallet = created.paidWithWallet || (payWith === 'wallet' && !created.pixCode)
      pix = paidWithWallet ? null : created.pixCode
      supplierOrderId = created.orderId
      supplierNumber = created.orderNumber
      if (!supplierOrderId) {
        const row = await client.findOrder(key).catch(() => null)
        supplierOrderId = row?.id ?? null
        supplierNumber = supplierNumber ?? (row?.order_number != null ? String(row.order_number) : null)
      }
    }
    const now = new Date()
    await prisma.order.update({
      where: { id: order.id },
      data: {
        fulfillmentStatus: 'SENT_TO_SUPPLIER', supplierOrderId: supplierOrderId ?? `order-${key}`, supplierOrderNumber: supplierNumber, supplierStatus: 'pending',
        ...(paidWithWallet ? { supplierPaymentStatus: 'paid' } : {}),
        supplierTotalCents: amountCents, supplierPixCode: pix, supplierPixExpiresAt: pix ? new Date(now.getTime() + 10 * 60_000) : null,
        supplierSentAt: now, supplierSyncedAt: now, supplierError: null,
      },
    })
    const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
    const how = paidWithWallet ? ' — pago com o saldo da carteira' : pix ? ` — Pix do fornecedor gerado${walletBalance != null ? ` (saldo da carteira ${brl(walletBalance)} não cobria)` : ''}` : ''
    await prisma.orderEvent.create({
      data: { orderId: order.id, type: 'supplier.sent', actorName, message: `Enviado ao fornecedor${supplierNumber ? ` (pedido ${supplierNumber} no Drop System)` : ''}${how}`, meta: { amountCents, paidWithWallet, walletBalance } },
    })
    if (paidWithWallet) return { ok: true, message: `Pedido criado e pago com o saldo da sua carteira no Drop System${amountCents != null ? ` (${brl(amountCents / 100)})` : ''}.` }
    return { ok: true, message: pix ? 'Pedido criado no Drop System. Pague o Pix do fornecedor em até 10 minutos.' : 'Pedido criado no Drop System.' }
  } catch (e) {
    if (e instanceof OrderNotReady) return fail(prisma, order.id, e.message)
    const msg = e instanceof DropSystemError ? e.message : `Erro ao enviar: ${(e as Error).message}`
    return fail(prisma, order.id, msg)
  }
}

export type SupplierPreview =
  | { ok: true; receivedCents: number; itemsCents: number; shippingCents: number; supplierCents: number; profitCents: number; walletCents: number | null; payWith: 'wallet' | 'pix'; carrier: string | null; etaDays: number | null; artworkCents: number; artworkLabel: string | null }
  | { ok: false; error: string }

/**
 * Prévia SEM criar nada: quanto o Drop System vai cobrar (peças a preço de hoje + frete cotado até o cliente), quanto o
 * cliente pagou e o lucro. Mostrada antes do "Enviar agora" (03/12/2026: o frete real até Manaus era R$ 36,73 e o
 * cliente tinha pago R$ 12,90; o pedido saiu no prejuízo sem ninguém ver).
 */
export async function previewSupplierOrder(prisma: PrismaClient, storeId: string, orderId: string, opts: { fetch?: FetchLike } = {}): Promise<SupplierPreview> {
  const order = await prisma.order.findFirst({ where: { id: orderId, storeId }, include: { items: { include: { product: PRODUCT_FOR_SUPPLIER } } } })
  if (!order) return { ok: false, error: 'Pedido não encontrado.' }
  const conn = await prisma.supplierConnection.findUnique({ where: { storeId } })
  if (!conn) return { ok: false, error: 'Conecte o Drop System em Configurações › Fornecedor primeiro.' }
  const items = order.items.map(toSupplierItem)
  const client = new DropSystemClient({ email: conn.email, password: decrypt(conn.passwordEnc), fetch: opts.fetch })
  try {
    const prices = await client.currentPrices(items.map((i) => i.supplierRef).filter((x): x is string => !!x))
    const placements = await livePlacements(client, items)
    const { itemsCents, artworkCents, items: checked } = supplierItemsOf({ items }, prices, placements)
    const zipcode = (order.shipZipcode || '').replace(/\D/g, '')
    const q = await client.quoteShipping({ zipcode, items: items.filter((i) => i.supplierRef).map((i) => ({ category_id: i.supplierRef!, quantity: i.quantity })), declaredValue: Number((itemsCents / 100).toFixed(2)) })
    if (q?.available === false) return { ok: false, error: shippingRefusal(zipcode, q.reason) }
    const shippingCents = Math.round(Number(q?.price || 0) * 100)
    const supplierCents = itemsCents + shippingCents
    const walletCents = await client.walletBalance().then((v) => Math.round(v * 100)).catch(() => null)
    return {
      ok: true, receivedCents: order.totalCents, itemsCents, shippingCents, supplierCents, profitCents: order.totalCents - supplierCents,
      walletCents, payWith: walletCents != null && walletCents >= supplierCents ? 'wallet' : 'pix', carrier: [q?.carrier, q?.service].filter(Boolean).join(' ') || null, etaDays: q?.etaDays ?? null,
      artworkCents, artworkLabel: artworkLabel(checked),
    }
  } catch (e) {
    if (e instanceof OrderNotReady) return { ok: false, error: e.message }
    return { ok: false, error: e instanceof DropSystemError ? e.message : `Não consegui consultar o Drop System: ${(e as Error).message}` }
  }
}

/**
 * Frete recusado: diz o motivo real (o Drop System cota pela SuperFrete/Correios). `buyer` = texto para o comprador na
 * vitrine (sem falar de Drop System nem de botões do painel).
 */
export function shippingRefusal(zipcode: string, reason?: string | null, audience: 'seller' | 'buyer' = 'seller') {
  const cep = zipcode.replace(/(\d{5})(\d{3})/, '$1-$2') || '(vazio)'
  const notFound = /cep[^.]*n[ãa]o encontrado|destination_postcode/i.test(reason || '')
  if (audience === 'buyer') {
    return notFound
      ? `O CEP ${cep} não foi encontrado nos Correios. Confira o número e tente de novo.`
      : `Ainda não entregamos no CEP ${cep}. Confira o número ou use outro endereço.`
  }
  if (notFound) {
    return `O CEP ${cep} do pedido não existe nos Correios. Corrija o endereço de entrega (botão “Corrigir endereço”) e envie de novo.`
  }
  const why = String(reason || '').replace(/^Super Frete \[\d+\]:\s*/i, '').replace(/[{}"[\]]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160)
  return `O Drop System não conseguiu cotar o frete para o CEP ${cep}${why ? ` (${why})` : ''}. Confira o endereço de entrega e tente de novo.`
}

async function fail(prisma: PrismaClient, orderId: string, error: string): Promise<SendResult> {
  await prisma.order.update({ where: { id: orderId }, data: { supplierError: error.slice(0, 300) } })
  return { ok: false, error }
}

/** Atualiza status e rastreio dos pedidos enviados ao fornecedor (worker, a cada ~15 min). */
export async function refreshSupplierOrders(prisma: PrismaClient, storeId: string, opts: { fetch?: FetchLike } = {}) {
  const conn = await prisma.supplierConnection.findUnique({ where: { storeId } })
  if (!conn) return { checked: 0, changed: 0 }
  const orders = await prisma.order.findMany({ where: { storeId, fulfillmentStatus: { in: ['SENT_TO_SUPPLIER', 'SHIPPED'] }, supplierIdempotencyKey: { not: null } }, take: 100, orderBy: { supplierSentAt: 'asc' } })
  if (!orders.length) return { checked: 0, changed: 0 }
  const client = new DropSystemClient({ email: conn.email, password: decrypt(conn.passwordEnc), fetch: opts.fetch })
  let changed = 0
  for (const o of orders) {
    const row = await client.findOrder(o.supplierIdempotencyKey!).catch(() => null)
    if (!row) continue
    const m = mapSupplierStatus(row)
    const data: Record<string, unknown> = { supplierStatus: row.status ?? null, supplierPaymentStatus: row.payment_status ?? null, supplierSyncedAt: new Date() }
    if (row.order_number != null) data.supplierOrderNumber = String(row.order_number)
    const events: { type: string; message: string }[] = []
    if (row.tracking_code && row.tracking_code !== o.trackingCode) {
      data.trackingCode = row.tracking_code
      events.push({ type: 'tracking', message: `Código de rastreio recebido do fornecedor: ${row.tracking_code}` })
    }
    if (m.fulfillment === 'SHIPPED' && o.fulfillmentStatus === 'SENT_TO_SUPPLIER') {
      data.fulfillmentStatus = 'SHIPPED'
      data.shippedAt = new Date()
      events.push({ type: 'shipped', message: 'Fornecedor despachou o pedido' })
    }
    if (m.fulfillment === 'DELIVERED' && o.fulfillmentStatus !== 'DELIVERED') {
      data.fulfillmentStatus = 'DELIVERED'
      data.deliveredAt = new Date()
      events.push({ type: 'delivered', message: 'Pedido entregue (segundo o fornecedor)' })
    }
    if (row.status !== o.supplierStatus && !events.length) events.push({ type: 'supplier.status', message: `Fornecedor: ${m.label}` })
    await prisma.order.update({ where: { id: o.id }, data })
    for (const ev of events) await prisma.orderEvent.create({ data: { orderId: o.id, type: ev.type, message: ev.message, actorName: 'Drop System' } })
    if (events.length) changed++
  }
  return { checked: orders.length, changed }
}
