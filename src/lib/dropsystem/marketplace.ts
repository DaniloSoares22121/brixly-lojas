// Venda do Mercado Livre → pedido no Drop System, sozinho (o mesmo fluxo do Financio, pedidos_drop.mjs):
//
//  - Um pedido por ENVIO do ML (uma etiqueta = uma caixa). Chave de idempotência fixa "ml-<envio>": repetir nunca
//    duplica lá, nem se o Financio do dono também lançar a mesma venda.
//  - Etiqueta ainda presa no prazo de produção do anúncio: entra como "label_pending" (eles produzem) e a etiqueta é
//    anexada quando o ML liberar (rpc reseller_attach_order_label).
//  - Pagamento: com saldo na carteira do Drop System paga sozinho; sem saldo gera o Pix e avisa no WhatsApp. O Pix vence
//    em ~10 min; a cada 3 h sem pagar gera de novo, e assim que a carteira cobrir paga sozinho.
//  - Venda que mistura peça do Drop System com outra coisa, ou com anúncio que não está ligado a produto da loja, não
//    vai sozinha (é uma caixa só): avisa para ver na mão.
import { readFile } from 'node:fs/promises'
import { Prisma, type PrismaClient } from '@prisma/client'
import { decrypt } from '../crypto'
import { resolveMediaPath } from '../media'
import { brl, emitAgentEvent } from '../agent/events'
import type { MlClient } from '../mercadolivre/client'
import { DropSystemClient, DropSystemError, type FetchLike } from './client'
import { buildMarketplaceDraft, OrderNotReady, supplierRefOf, type ItemArtwork, type OrderItemForSupplier } from './mapping'

export const PIX_AGAIN_MS = 3 * 3600_000
/** Estados que ainda pedem trabalho. */
export const OPEN_STATES = ['new', 'pix', 'paid_no_label', 'error'] as const

export type MlSendOutcome = { ok: true; state: string; message: string } | { ok: false; error: string }

export interface MlSendDeps {
  ml: MlClient
  fetch?: FetchLike
  readFile?: (mediaPath: string) => Promise<Uint8Array>
  now?: () => number
}

const ITEMS = {
  include: {
    product: {
      select: {
        title: true, supplierRef: true, costCents: true, catalogProduct: { select: { externalId: true } },
        artworks: { orderBy: { position: 'asc' as const }, select: { placementId: true, placementName: true, placementPriceCents: true, path: true, notes: true } },
      },
    },
    variant: { select: { color: true, size: true, sku: true } },
  },
}

async function readMedia(path: string): Promise<Uint8Array> {
  const abs = resolveMediaPath(path)
  if (!abs) throw new OrderNotReady('Arquivo de estampa inválido.')
  try {
    return await readFile(abs)
  } catch {
    throw new OrderNotReady('O arquivo de uma estampa sumiu do servidor. Envie a estampa de novo no produto.')
  }
}

/** Quais itens são do Drop System: decide se a venda vai sozinha. */
export function classifyItems(items: { productId: string | null; supplierRef: string | null }[]): 'drop' | 'not_drop' | 'mixed' | 'unmapped' {
  const drop = items.filter((i) => i.supplierRef).length
  if (!drop) return 'not_drop'
  if (drop === items.length) return 'drop'
  return items.some((i) => !i.productId) ? 'unmapped' : 'mixed'
}

/**
 * Trata uma venda do ML (idempotente: pode rodar quantas vezes quiser). `manual` = clique no painel ou pedido pelo
 * WhatsApp; sem ele só roda se o envio automático estiver ligado.
 */
export async function sendMlOrderToSupplier(prisma: PrismaClient, storeId: string, mlOrderId: string, deps: MlSendDeps, opts: { manual?: boolean; actorName?: string } = {}): Promise<MlSendOutcome> {
  const now = deps.now ?? Date.now
  const o = await prisma.mlOrder.findFirst({ where: { id: mlOrderId, storeId }, include: { items: ITEMS } })
  if (!o) return { ok: false, error: 'Venda não encontrada.' }
  if (o.status !== 'paid') return { ok: false, error: 'Essa venda foi cancelada no Mercado Livre.' }
  if (o.supplierState === 'paid') return { ok: true, state: 'paid', message: `Já está no Drop System (pedido ${o.supplierOrderNumber ?? '—'}) e pago.` }
  const conn = await prisma.supplierConnection.findUnique({ where: { storeId } })
  if (!conn) return { ok: false, error: 'Conecte o Drop System em Configurações › Fornecedor primeiro.' }
  if (!opts.manual && (!conn.autoSendOrders || !conn.autoSendSince || !o.paidAt || o.paidAt < conn.autoSendSince)) return { ok: true, state: o.supplierState, message: 'Envio automático desligado.' }

  const key = `ml-${o.shipmentId}`
  const items: (OrderItemForSupplier & { productId: string | null })[] = o.items.map((i) => ({
    productId: i.productId, supplierRef: supplierRefOf(i.product), sku: i.variant?.sku ?? i.sku, title: i.product?.title ?? i.title,
    color: i.variant?.color ?? null, size: i.variant?.size ?? null, quantity: i.quantity, unitPriceCents: i.unitPriceCents, unitCostCents: i.product?.costCents ?? null,
    artworks: (i.product?.artworks || []).map((a): ItemArtwork => ({ placementId: a.placementId, name: a.placementName, priceCents: a.placementPriceCents, path: a.path, notes: a.notes })),
  }))
  const titles = o.items.map((i) => `${i.quantity}x ${i.title}`).join(' + ')
  const set = (data: Parameters<typeof prisma.mlOrder.update>[0]['data']) => prisma.mlOrder.update({ where: { id: o.id }, data })
  const event = (type: Parameters<typeof emitAgentEvent>[2], text: string, data?: object) => emitAgentEvent(prisma, storeId, type, text, { mlOrderId: o.id, shipmentId: o.shipmentId, ...data })

  const kind = classifyItems(items)
  if (kind !== 'drop') {
    if (o.supplierState === 'new' || opts.manual) {
      await set({ supplierState: kind, supplierError: null })
      if (kind === 'mixed' || kind === 'unmapped') {
        const why = kind === 'mixed' ? 'mistura produto do Drop System com produto de outro lugar na mesma caixa' : 'tem anúncio que não está ligado a um produto da loja'
        await event('supplier.problem', `⚠️ A venda do Mercado Livre (${titles}) ${why}. A etiqueta do ML é uma só, então não lancei no Drop System sozinho: precisa ver na mão.`)
      }
    }
    return kind === 'not_drop' ? { ok: false, error: 'Nenhum item dessa venda é do Drop System.' } : { ok: false, error: kind === 'mixed' ? 'A venda mistura produto do Drop System com outro: lance na mão.' : 'Um anúncio dessa venda não está ligado a produto da loja.' }
  }

  const client = new DropSystemClient({ email: conn.email, password: decrypt(conn.passwordEnc), fetch: deps.fetch })
  try {
    // Situação do envio no ML: cancelado? Full (o ML que despacha)? etiqueta liberada?
    let ready = false
    if (!o.shipmentId.startsWith('o')) {
      const sh = await deps.ml.shipment(o.shipmentId)
      const shipStatus = `${sh.status ?? ''}${sh.substatus ? `/${sh.substatus}` : ''}`
      if (shipStatus !== o.shipStatus) await set({ shipStatus })
      if ((sh.logistic_type ?? sh.logistic?.type) === 'fulfillment') {
        await set({ supplierState: 'not_drop', supplierError: null })
        return { ok: false, error: 'Essa venda é do Full: quem despacha é o Mercado Livre.' }
      }
      if (sh.status === 'cancelled' || sh.status === 'not_delivered') {
        await set({ supplierState: 'cancelled' })
        if (o.supplierOrderNumber) await event('supplier.problem', `⚠️ A venda do Mercado Livre (${titles}) foi cancelada, mas o pedido ${o.supplierOrderNumber} já está no Drop System. Cancela lá antes que eles produzam.`)
        return { ok: false, error: 'O envio foi cancelado no Mercado Livre.' }
      }
      ready = sh.status === 'ready_to_ship'
    } else {
      throw new OrderNotReady('Venda sem envio do Mercado Livre (retirada ou “a combinar”): sem etiqueta não dá para lançar no Drop System.')
    }

    // Pago e esperando a etiqueta: anexa quando o ML liberar.
    if (o.supplierState === 'paid_no_label') {
      if (!ready) return { ok: true, state: o.supplierState, message: 'Pago; a etiqueta sai quando acabar o prazo de produção do anúncio.' }
      return attach(prisma, o, client, deps.ml, key, event)
    }

    // Já existe lá (outra tentativa ou o Financio do dono) e foi pago?
    const prior = await client.findOrder(key).catch(() => null)
    if (prior && String(prior.payment_status || '').toLowerCase() === 'paid') {
      const number = prior.order_number != null ? String(prior.order_number) : o.supplierOrderNumber
      await set({ supplierOrderId: prior.id, supplierOrderNumber: number, supplierState: o.supplierLabelPath ? 'paid' : 'paid_no_label', supplierPaidAt: new Date(now()), supplierPixCode: null, supplierError: null })
      await event('supplier.paid', `✅ Pedido ${number ?? ''} do Drop System pago. Já está liberado pra produção.${o.supplierLabelPath ? '' : ' A etiqueta do ML eu anexo quando sair.'}`)
      if (!o.supplierLabelPath && ready) return attach(prisma, { ...o, supplierOrderId: prior.id, supplierOrderNumber: number }, client, deps.ml, key, event)
      return { ok: true, state: 'paid', message: `Pedido ${number ?? ''} pago no Drop System.` }
    }

    // Rascunho (feito uma vez; vai igual quando o Pix vence).
    let draft = o.supplierDraft as Record<string, unknown> | null
    let total = o.supplierTotalCents
    let labelPath = o.supplierLabelPath
    if (!draft || total == null) {
      const prices = await client.currentPrices(items.map((i) => i.supplierRef!).filter(Boolean))
      const placements = items.some((i) => i.artworks?.length) ? new Map((await client.artworkPlacements()).map((p) => [p.id, { name: p.name, priceCents: p.priceCents }])) : new Map()
      if (items.some((i) => i.artworks?.length)) {
        if (!client.userId) await client.login()
        const read = deps.readFile ?? readMedia
        for (const [ii, item] of items.entries()) {
          for (const [ai, art] of (item.artworks || []).entries()) {
            const remote = `${client.userId}/${key}/${ii}-${ai}.png`
            await client.uploadStamp(remote, await read(art.path))
            art.remotePath = remote
          }
        }
      }
      if (ready && !labelPath) labelPath = await client.uploadLabel(key, await deps.ml.shipmentLabel(o.shipmentId))
      const built = buildMarketplaceDraft({ items }, prices, placements, labelPath)
      draft = built.draft
      total = built.amountCents
      await set({ supplierDraft: draft as object, supplierTotalCents: total, supplierLabelPath: labelPath })
    }

    const walletCents = await client.walletBalance().then((v) => Math.round(v * 100)).catch(() => null)
    const covers = walletCents != null && walletCents >= total
    if (!covers && !opts.manual && o.supplierState === 'pix' && o.supplierPixAt && now() - o.supplierPixAt.getTime() < PIX_AGAIN_MS) {
      return { ok: true, state: 'pix', message: 'Pix já enviado; esperando o pagamento.' }
    }
    const payer = await prisma.store.findUniqueOrThrow({ where: { id: storeId }, select: { client: { select: { name: true, email: true, cpf: true } } } })
    const created = await client.createOrder({
      amountCents: total, idempotencyKey: key, orderDraft: draft, payWith: covers ? 'wallet' : 'pix',
      payer: { name: payer.client.name, email: payer.client.email, document: payer.client.cpf },
    })
    const number = created.orderNumber ?? o.supplierOrderNumber ?? (prior?.order_number != null ? String(prior.order_number) : null)
    const supplierOrderId = created.orderId ?? prior?.id ?? o.supplierOrderId
    const paid = created.paidWithWallet || (covers && !created.pixCode)
    const noLabel = !labelPath
    const about = noLabel ? 'A etiqueta do ML sai quando acabar o prazo de produção do anúncio; eu anexo no pedido sozinho.' : 'Etiqueta do ML anexada.'
    const first = o.supplierState === 'new' || o.supplierState === 'error'
    if (paid) {
      await set({ supplierOrderId, supplierOrderNumber: number, supplierState: noLabel ? 'paid_no_label' : 'paid', supplierPaidAt: new Date(now()), supplierPixCode: null, supplierError: null, attempts: 0 })
      await event('supplier.sent', `🧾 Venda do Mercado Livre virou o pedido ${number ?? ''} no Drop System e já foi pago com o saldo da carteira (${brl(total)}). ${titles}. ${about}`, { paid: true, totalCents: total })
      return { ok: true, state: noLabel ? 'paid_no_label' : 'paid', message: `Pedido ${number ?? ''} criado e pago com o saldo da carteira (${brl(total)}).` }
    }
    if (!created.pixCode) throw new DropSystemError('O Drop System não devolveu o Pix nem confirmou o pagamento.')
    await set({ supplierOrderId, supplierOrderNumber: number, supplierState: 'pix', supplierPixCode: created.pixCode, supplierPixAt: new Date(now()), supplierError: null, attempts: 0 })
    const wallet = !first ? (walletCents != null ? ` A carteira tem ${brl(walletCents)}.` : '') : walletCents != null ? ` A carteira tem ${brl(walletCents)}, então gerei o Pix.` : ' Gerei o Pix.'
    await event('supplier.pix', `${first ? '🧾 Venda do Mercado Livre virou o pedido' : '⏰ O Pix do pedido'} ${number ?? ''} ${first ? `no Drop System (${brl(total)}): ${titles}. ${about}` : `do Drop System (${brl(total)}) ainda não foi pago, então gerei outro.`}${wallet} Ele vence em 10 minutos:\n\n${created.pixCode}\n\nSe preferir, recarrega a carteira do Drop System com pelo menos ${brl(total)} que eu pago sozinho.`, { pix: created.pixCode, totalCents: total })
    return { ok: true, state: 'pix', message: `Pedido ${number ?? ''} criado no Drop System. Pague o Pix (${brl(total)}) em até 10 minutos.` }
  } catch (e) {
    const msg = e instanceof OrderNotReady || e instanceof DropSystemError ? e.message : `Erro ao lançar no Drop System: ${(e as Error).message}`
    const attempts = o.attempts + 1
    // Preço mudou lá desde o rascunho: faz outro na próxima.
    const stale = e instanceof DropSystemError && e.status === 409
    await set({ supplierError: msg.slice(0, 300), attempts, ...(o.supplierState === 'new' ? { supplierState: 'error' } : {}), ...(stale ? { supplierDraft: Prisma.DbNull, supplierTotalCents: null } : {}) })
    if (!opts.manual && (attempts === 3 || (e instanceof OrderNotReady && attempts === 1))) {
      await event('supplier.problem', `⚠️ Não consegui lançar no Drop System a venda do Mercado Livre (${titles}): ${msg} ${e instanceof OrderNotReady ? 'Precisa ver na mão.' : 'Vou continuar tentando; se preferir, lança na mão.'}`)
    }
    return { ok: false, error: msg }
  }
}

async function attach(
  prisma: PrismaClient, o: { id: string; shipmentId: string; supplierOrderId: string | null; supplierOrderNumber: string | null }, client: DropSystemClient, ml: MlClient, key: string,
  event: (type: 'supplier.label', text: string) => Promise<unknown>,
): Promise<MlSendOutcome> {
  let orderId = o.supplierOrderId
  if (!orderId || orderId.startsWith('order-')) orderId = (await client.findOrder(key))?.id ?? null
  if (!orderId) throw new DropSystemError(`Não achei o pedido ${o.supplierOrderNumber ?? ''} no Drop System para anexar a etiqueta.`)
  const path = await client.uploadLabel(key, await ml.shipmentLabel(o.shipmentId))
  await client.attachLabel(orderId, path)
  await prisma.mlOrder.update({ where: { id: o.id }, data: { supplierOrderId: orderId, supplierLabelPath: path, supplierState: 'paid', supplierError: null } })
  await event('supplier.label', `📦 Etiqueta do Mercado Livre anexada ao pedido ${o.supplierOrderNumber ?? ''} no Drop System. Agora é com eles: produzir e postar.`)
  return { ok: true, state: 'paid', message: 'Etiqueta anexada ao pedido no Drop System.' }
}
