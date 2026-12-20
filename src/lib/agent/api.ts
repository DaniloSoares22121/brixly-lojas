// O que o Financio pode ler e mudar na loja (rotas em app/api/agente/v1). Tudo por loja: o token só abre a loja dele.
// Respostas curtas e em português, porque vão para a IA do Financio e dela para o WhatsApp do lojista.
import type { Prisma, PrismaClient } from '@prisma/client'
import { z } from 'zod'
import { mlClientFor, MlError, type MlClient } from '../mercadolivre/client'
import type { MlItem } from '../mercadolivre/mapping'
import { sendMlOrderToSupplier } from '../dropsystem/marketplace'
import { sendOrderToSupplier } from '../dropsystem/orders'
import { DropSystemClient } from '../dropsystem/client'
import { decrypt } from '../crypto'
import { enqueueAgentTick, enqueueMlSync } from '../jobs'
import { htmlToText, sanitizeHtml, textToHtml } from '../richtext'
import { orderNo } from '../order-status'
import { productPath, storeUrl } from '../storefront/links'

export class AgentError extends Error {
  constructor(message: string, public status = 400) { super(message) }
}

type Ctx = { prisma: PrismaClient; storeId: string; actor: string }

const DAY = 86_400_000
const real = (c: number | null | undefined) => (c == null ? null : Math.round(c) / 100)
const ago = (days: number) => new Date(Date.now() - days * DAY)
/** Meia-noite de hoje em Brasília (UTC-3). */
const startOfToday = () => { const d = new Date(Date.now() - 3 * 3600_000); d.setUTCHours(0, 0, 0, 0); return new Date(d.getTime() + 3 * 3600_000) }

async function audit(c: Ctx, action: string, summary: string, targetId?: string, meta?: Prisma.InputJsonValue) {
  await c.prisma.auditLog.create({ data: { actorType: 'SYSTEM', actorName: c.actor, action, summary: summary.slice(0, 500), targetType: action.split('.')[1], targetId, meta } })
}

function ml(c: Ctx) { return mlClientFor(c.prisma, c.storeId) }

async function mlConnected(c: Ctx) {
  const conn = await c.prisma.mlConnection.findUnique({ where: { storeId: c.storeId } })
  if (!conn) throw new AgentError('A loja não tem o Mercado Livre conectado (Configurações › Mercado Livre no painel).')
  if (conn.status !== 'CONNECTED') throw new AgentError('O Mercado Livre desconectou: o lojista precisa conectar de novo em Configurações › Mercado Livre.')
  return conn
}

// ---------- Resumo ----------

export async function summary(c: Ctx) {
  const { prisma, storeId } = c
  const store = await prisma.store.findUniqueOrThrow({ where: { id: storeId }, include: { client: { select: { name: true } }, mercadoLivre: true, supplier: true } })
  const sales = async (from: Date) => {
    const [loja, mlS] = await Promise.all([
      prisma.order.aggregate({ where: { storeId, status: 'PAID', paidAt: { gte: from } }, _count: true, _sum: { totalCents: true } }),
      prisma.mlOrder.aggregate({ where: { storeId, status: 'paid', paidAt: { gte: from } }, _count: true, _sum: { totalCents: true } }),
    ])
    return { loja: { pedidos: loja._count, total: real(loja._sum.totalCents ?? 0) }, mercadoLivre: { vendas: mlS._count, total: real(mlS._sum.totalCents ?? 0) } }
  }
  const [hoje, d7, d30, total, ativos, semEstoque, pubs, mlPend, storePend] = await Promise.all([
    sales(startOfToday()), sales(ago(7)), sales(ago(30)),
    prisma.product.count({ where: { storeId } }),
    prisma.product.count({ where: { storeId, active: true } }),
    prisma.product.count({ where: { storeId, active: true, OR: [{ stock: 0 }, { variants: { some: { active: true, stock: 0 } } }] } }),
    prisma.mlPublish.groupBy({ by: ['status'], where: { storeId }, _count: true }),
    prisma.mlOrder.groupBy({ by: ['supplierState'], where: { storeId, status: 'paid', paidAt: { gte: ago(30) } }, _count: true }),
    prisma.order.count({ where: { storeId, status: 'PAID', fulfillmentStatus: 'PENDING' } }),
  ])
  const st = (s: string) => pubs.find((p) => p.status === s)?._count ?? 0
  const ms = (s: string) => mlPend.find((p) => p.supplierState === s)?._count ?? 0
  const m = store.mercadoLivre
  const pend: string[] = []
  if (storePend) pend.push(`${storePend} pedido(s) da loja pago(s) e ainda não enviado(s) ao fornecedor`)
  if (ms('pix')) pend.push(`${ms('pix')} venda(s) do ML com Pix do Drop System esperando pagamento`)
  if (ms('mixed') + ms('unmapped') + ms('error')) pend.push(`${ms('mixed') + ms('unmapped') + ms('error')} venda(s) do ML que não consegui lançar sozinho no Drop System`)
  if (m && ms('new') && !store.supplier?.autoSendOrders) pend.push(`${ms('new')} venda(s) do ML ainda não lançada(s) no Drop System (envio automático desligado)`)
  if (st('NEEDS_INFO')) pend.push(`${st('NEEDS_INFO')} produto(s) esperando informação para publicar no ML`)
  if (st('ERROR')) pend.push(`${st('ERROR')} produto(s) com erro ao publicar no ML`)
  if (m?.status === 'ERROR') pend.push('o Mercado Livre desconectou: precisa conectar de novo no painel')
  return {
    loja: { nome: store.name, endereco: storeUrl(store), ativa: store.status === 'ACTIVE', dono: store.client.name },
    vendas: { hoje, ultimos7dias: d7, ultimos30dias: d30 },
    produtos: { total, ativos, comVariacaoOuProdutoSemEstoque: semEstoque },
    mercadoLivre: m ? {
      conectado: m.status === 'CONNECTED', conta: m.nickname, ultimaSincronizacao: m.lastSyncAt, erro: m.lastSyncError,
      publicarDaLoja: { acrescimoPct: m.markupPct, tipo: m.listingType === 'gold_pro' ? 'Premium' : 'Clássico', publicarTudo: m.publishAll, publicados: st('PUBLISHED'), naFila: st('QUEUED'), faltaInformacao: st('NEEDS_INFO'), comErro: st('ERROR') },
    } : null,
    fornecedor: store.supplier ? { conectado: store.supplier.status === 'CONNECTED', conta: store.supplier.accountName ?? store.supplier.email, envioAutomatico: store.supplier.autoSendOrders } : null,
    pendencias: pend,
  }
}

// ---------- Produtos ----------

const productInclude = {
  variants: { orderBy: { position: 'asc' as const }, select: { id: true, name: true, color: true, size: true, sku: true, priceCents: true, stock: true, active: true } },
  images: { orderBy: { position: 'asc' as const }, take: 1, select: { url: true } },
  mlListings: { select: { mlItemId: true, mlVariationId: true, origin: true, groupKey: true, permalink: true, variantId: true } },
  mlPublish: { select: { status: true, enabled: true, lastError: true, missing: true } },
  category: { select: { name: true } },
}
type ProductRow = Prisma.ProductGetPayload<{ include: typeof productInclude }>

function mlInfo(p: ProductRow) {
  const fromMl = p.mlListings.some((l) => l.origin === 'ML' && !l.groupKey.startsWith('p:'))
  const items = [...new Set(p.mlListings.map((l) => l.mlItemId))]
  if (!items.length && !p.mlPublish) return null
  return {
    origem: fromMl ? 'veio do Mercado Livre (preço, título e descrição seguem o anúncio)' : p.mlPublish ? 'publicado pela loja (o ML segue a loja)' : 'ligado pelo SKU',
    anuncios: items, link: p.mlListings.find((l) => l.permalink)?.permalink ?? null,
    publicacao: p.mlPublish ? { status: p.mlPublish.status, ligada: p.mlPublish.enabled, erro: p.mlPublish.lastError, falta: p.mlPublish.missing } : null,
  }
}

function productOut(p: ProductRow, store: { slug: string }, full = false) {
  return {
    id: p.id, titulo: p.title, preco: real(p.priceCents), precoDe: real(p.compareAtCents), custo: real(p.costCents), sku: p.sku, ativo: p.active,
    estoque: p.variants.length ? null : p.stock, origem: p.source === 'SUPPLIER' ? 'Drop System' : p.mlListings.some((l) => l.origin === 'ML' && !l.groupKey.startsWith('p:')) ? 'Mercado Livre' : 'manual',
    categoria: p.category?.name ?? null, link: storeUrl(store, productPath(p)), foto: p.images[0]?.url ?? null,
    variacoes: p.variants.map((v) => ({ id: v.id, nome: v.name, cor: v.color, tamanho: v.size, sku: v.sku, preco: real(v.priceCents ?? p.priceCents), estoque: v.stock, ativa: v.active })),
    mercadoLivre: mlInfo(p),
    ...(full ? { descricao: htmlToText(p.description).slice(0, 4000), indisponivelNoFornecedor: !!p.supplierRemovedAt } : {}),
  }
}

export async function listProducts(c: Ctx, q: URLSearchParams) {
  const busca = (q.get('busca') || '').trim().slice(0, 80)
  const page = Math.max(1, Number(q.get('pagina')) || 1)
  const filtro = q.get('filtro') // ativos | inativos | sem_estoque | no_ml | fora_do_ml
  const where: Prisma.ProductWhereInput = {
    storeId: c.storeId,
    ...(busca ? { OR: [{ title: { contains: busca, mode: 'insensitive' } }, { sku: { contains: busca, mode: 'insensitive' } }, { variants: { some: { sku: { contains: busca, mode: 'insensitive' } } } }] } : {}),
    ...(filtro === 'ativos' ? { active: true } : filtro === 'inativos' ? { active: false } : filtro === 'sem_estoque' ? { OR: [{ stock: 0 }, { variants: { some: { stock: 0 } } }] } : filtro === 'no_ml' ? { mlListings: { some: {} } } : filtro === 'fora_do_ml' ? { mlListings: { none: {} }, active: true } : {}),
  }
  const store = await c.prisma.store.findUniqueOrThrow({ where: { id: c.storeId }, select: { slug: true } })
  const [total, rows] = await Promise.all([
    c.prisma.product.count({ where }),
    c.prisma.product.findMany({ where, include: productInclude, orderBy: { updatedAt: 'desc' }, skip: (page - 1) * 30, take: 30 }),
  ])
  return { total, pagina: page, porPagina: 30, produtos: rows.map((p) => productOut(p, store)) }
}

async function product(c: Ctx, id: string) {
  const p = await c.prisma.product.findFirst({ where: { id: z.string().min(1).max(40).parse(id), storeId: c.storeId }, include: productInclude })
  if (!p) throw new AgentError('Produto não encontrado.', 404)
  return p
}

export async function getProduct(c: Ctx, id: string) {
  const store = await c.prisma.store.findUniqueOrThrow({ where: { id: c.storeId }, select: { slug: true } })
  return productOut(await product(c, id), store, true)
}

const money = z.number().positive().max(1_000_000)
const productPatch = z.object({
  titulo: z.string().trim().min(3).max(150).optional(),
  descricao: z.string().trim().max(20_000).optional(),
  preco: money.optional(),
  precoDe: money.nullable().optional(),
  ativo: z.boolean().optional(),
  estoque: z.number().int().min(0).max(100_000).nullable().optional(),
  variacoes: z.array(z.object({ id: z.string().min(1).max(40), preco: money.nullable().optional(), estoque: z.number().int().min(0).max(100_000).nullable().optional(), ativa: z.boolean().optional() })).max(200).optional(),
}).strict()

/**
 * Altera o produto da loja. Produto que veio do ML: muda no anúncio do ML também (lá é a origem; senão a próxima
 * sincronização desfaria). Produto publicado pela loja: a sincronização leva a mudança para o ML (com o acréscimo).
 */
export async function patchProduct(c: Ctx, id: string, body: unknown) {
  const d = productPatch.parse(body)
  const p = await product(c, id)
  const isSupplier = p.source === 'SUPPLIER'
  const notes: string[] = []
  if (d.ativo && p.supplierRemovedAt) throw new AgentError('A peça está indisponível no Drop System: não dá para ativar agora.')
  if (d.ativo && (d.preco ?? real(p.priceCents)!) <= 0) throw new AgentError('Defina o preço antes de ativar.')
  if (isSupplier && (d.estoque !== undefined || d.variacoes?.some((v) => v.estoque !== undefined))) notes.push('O estoque de peça do Drop System vem do fornecedor: não mudei o estoque.')

  const data: Prisma.ProductUpdateInput = {}
  if (d.titulo !== undefined && d.titulo !== p.title) { data.title = d.titulo; data.titleEdited = true }
  if (d.descricao !== undefined) { data.description = sanitizeHtml(textToHtml(d.descricao)) || null; data.descriptionEdited = true }
  if (d.preco !== undefined) { data.priceCents = Math.round(d.preco * 100); data.manualPriceCents = Math.round(d.preco * 100) }
  const newPrice = d.preco !== undefined ? Math.round(d.preco * 100) : p.priceCents
  if (d.precoDe !== undefined) data.compareAtCents = d.precoDe == null ? null : Math.round(d.precoDe * 100)
  const compare = d.precoDe !== undefined ? (d.precoDe == null ? null : Math.round(d.precoDe * 100)) : p.compareAtCents
  if (compare != null && compare <= newPrice) { if (d.precoDe != null) throw new AgentError('O preço "de" precisa ser maior que o preço de venda.'); data.compareAtCents = null }
  if (d.ativo !== undefined) data.active = d.ativo
  if (d.estoque !== undefined && !isSupplier) {
    if (p.variants.length) throw new AgentError('Esse produto tem variações: mude o estoque de cada variação.')
    data.stock = d.estoque
  }
  const variantOps: Prisma.PrismaPromise<unknown>[] = []
  for (const v of d.variacoes || []) {
    if (!p.variants.some((x) => x.id === v.id)) throw new AgentError(`Variação ${v.id} não é desse produto.`)
    variantOps.push(c.prisma.productVariant.update({
      where: { id: v.id },
      data: { ...(v.preco !== undefined ? { priceCents: v.preco == null ? null : Math.round(v.preco * 100) } : {}), ...(v.estoque !== undefined && !isSupplier ? { stock: v.estoque } : {}), ...(v.ativa !== undefined ? { active: v.ativa } : {}) },
    }))
  }

  // Veio do ML: aplica no anúncio primeiro (se o ML recusar, não muda nada na loja).
  const own = p.mlListings.filter((l) => l.origin === 'ML' && !l.groupKey.startsWith('p:'))
  if (own.length) {
    await mlConnected(c)
    const api = ml(c)
    for (const itemId of [...new Set(own.map((l) => l.mlItemId))]) {
      const item = await api.item(itemId)
      const body: Record<string, unknown> = {}
      if (d.titulo !== undefined && d.titulo !== p.title) {
        if ((item.sold_quantity ?? 0) > 0) notes.push(`O título do anúncio ${itemId} não muda no ML porque ele já tem vendas (regra do ML); mudei só na loja.`)
        else if (!item.family_name) body.title = d.titulo
      }
      if (d.ativo !== undefined && ['active', 'paused'].includes(item.status)) body.status = d.ativo ? 'active' : 'paused'
      const vPrices = new Map((d.variacoes || []).filter((v) => v.preco !== undefined).map((v) => [v.id, v.preco]))
      if (item.variations?.length && (d.preco !== undefined || vPrices.size)) {
        const base = d.preco ?? real(p.priceCents)!
        body.variations = item.variations.map((mv) => {
          const link = own.find((l) => l.mlItemId === itemId && l.mlVariationId === String(mv.id))
          const variant = p.variants.find((v) => v.id === link?.variantId)
          let price: number | undefined
          if (link?.variantId && vPrices.has(link.variantId)) price = vPrices.get(link.variantId) ?? base // null = volta ao preço do produto
          else if (d.preco !== undefined && variant?.priceCents == null) price = d.preco // variação sem preço próprio segue o produto
          return price != null ? { id: mv.id, price } : { id: mv.id }
        })
      } else if (d.preco !== undefined) body.price = d.preco
      if (Object.keys(body).length) await api.updateItem(itemId, body)
      if (d.descricao !== undefined) await api.setDescription(itemId, d.descricao, false)
    }
    notes.push('Mudei também no anúncio do Mercado Livre.')
  }

  await c.prisma.$transaction([c.prisma.product.update({ where: { id: p.id }, data }), ...variantOps])
  const published = !!p.mlPublish?.enabled
  if (published || p.mlListings.length) await enqueueMlSync(c.prisma, c.storeId)
  if (published && !own.length) notes.push('O anúncio no Mercado Livre é atualizado em instantes (preço com o acréscimo configurado).')
  await audit(c, 'agent.product.update', `Financio alterou o produto ${p.title}: ${Object.keys(d).join(', ')}`, p.id, d as Prisma.InputJsonValue)
  return { ok: true, produto: await getProduct(c, p.id), avisos: notes }
}

/** Publica ou tira do ML produtos da loja (mesma fila do painel). */
export async function setOnMl(c: Ctx, body: unknown) {
  const d = z.object({ produtos: z.array(z.string().min(1).max(40)).min(1).max(200), acao: z.enum(['publicar', 'despublicar']) }).parse(body)
  await mlConnected(c)
  const products = await c.prisma.product.findMany({ where: { storeId: c.storeId, id: { in: d.produtos } }, select: { id: true, title: true, active: true, mlListings: { select: { origin: true, groupKey: true } } } })
  if (!products.length) throw new AgentError('Nenhum desses produtos é da loja.', 404)
  if (d.acao === 'publicar') {
    const fromMl = products.filter((p) => p.mlListings.some((l) => l.origin === 'ML' && !l.groupKey.startsWith('p:')))
    const ok = products.filter((p) => !fromMl.includes(p))
    for (const p of ok) await c.prisma.mlPublish.upsert({ where: { productId: p.id }, create: { storeId: c.storeId, productId: p.id }, update: { enabled: true, lastError: null } })
    await c.prisma.mlPublish.updateMany({ where: { storeId: c.storeId, productId: { in: ok.map((p) => p.id) }, status: { in: ['ERROR', 'OFF'] } }, data: { status: 'QUEUED' } })
    await enqueueMlSync(c.prisma, c.storeId)
    await audit(c, 'agent.ml.publish', `Financio pôs ${ok.length} produto(s) na fila do Mercado Livre`, undefined, { ids: ok.map((p) => p.id) })
    return { ok: true, naFila: ok.length, jaVieramDoMl: fromMl.map((p) => p.title), inativosNaLoja: ok.filter((p) => !p.active).map((p) => p.title), aviso: 'A publicação começa em alguns segundos. Se faltar informação (ex.: gênero, marca), o produto fica "falta informação" e o lojista completa no painel em Configurações › Mercado Livre › Publicar.' }
  }
  const r = await c.prisma.mlPublish.updateMany({ where: { storeId: c.storeId, productId: { in: products.map((p) => p.id) }, enabled: true }, data: { enabled: false } })
  await c.prisma.mlPublish.deleteMany({ where: { storeId: c.storeId, productId: { in: products.map((p) => p.id) }, enabled: false, product: { mlListings: { none: {} } } } })
  if (r.count) await enqueueMlSync(c.prisma, c.storeId)
  await audit(c, 'agent.ml.unpublish', `Financio tirou ${r.count} produto(s) do Mercado Livre`, undefined, { ids: products.map((p) => p.id) })
  return { ok: true, pausados: r.count, aviso: r.count ? 'Os anúncios serão pausados no Mercado Livre em instantes.' : 'Nenhum desses estava publicado pela loja (anúncio que veio do ML se pausa com "ativo": false no produto).' }
}

// ---------- Pedidos ----------

export async function listOrders(c: Ctx, q: URLSearchParams) {
  const dias = Math.min(90, Math.max(1, Number(q.get('dias')) || 30))
  const origem = q.get('origem') // loja | ml | (as duas)
  const from = ago(dias)
  const out: Record<string, unknown> = { dias }
  if (origem !== 'ml') {
    const rows = await c.prisma.order.findMany({ where: { storeId: c.storeId, createdAt: { gte: from }, status: { not: 'PENDING' } }, orderBy: { createdAt: 'desc' }, take: 50, include: { items: { select: { title: true, variantName: true, quantity: true } } } })
    out.loja = rows.map((o) => ({
      id: o.id, numero: orderNo(o.number, o.id), status: o.status, pagoEm: o.paidAt, total: real(o.totalCents), cliente: o.customerName, cidade: o.shipCity ? `${o.shipCity}/${o.shipState}` : null,
      itens: o.items.map((i) => `${i.quantity}x ${i.title}${i.variantName ? ` (${i.variantName})` : ''}`), entrega: o.fulfillmentStatus, rastreio: o.trackingCode,
      fornecedor: o.supplierOrderNumber ? { pedido: o.supplierOrderNumber, pagamento: o.supplierPaymentStatus, status: o.supplierStatus, pix: o.supplierPaymentStatus === 'paid' ? null : o.supplierPixCode, total: real(o.supplierTotalCents) } : o.supplierError ? { erro: o.supplierError } : null,
    }))
  }
  if (origem !== 'loja') {
    const rows = await c.prisma.mlOrder.findMany({ where: { storeId: c.storeId, createdAt: { gte: from } }, orderBy: { createdAt: 'desc' }, take: 50, include: { items: { select: { title: true, quantity: true } } } })
    out.mercadoLivre = rows.map((o) => ({
      id: o.id, envio: o.shipmentId, pedidosMl: o.mlOrderIds, status: o.status, pagoEm: o.paidAt, total: real(o.totalCents), comprador: o.buyer, envioMl: o.shipStatus,
      itens: o.items.map((i) => `${i.quantity}x ${i.title}`),
      fornecedor: { situacao: SUPPLIER_STATE[o.supplierState] ?? o.supplierState, pedido: o.supplierOrderNumber, total: real(o.supplierTotalCents), pix: o.supplierState === 'pix' ? o.supplierPixCode : null, erro: o.supplierError },
    }))
  }
  return out
}

export const SUPPLIER_STATE: Record<string, string> = {
  new: 'ainda não lançado no Drop System', not_drop: 'não é produto do Drop System', mixed: 'mistura produto do Drop System com outro (lançar na mão)',
  unmapped: 'tem anúncio sem produto ligado na loja (lançar na mão)', pix: 'lançado; Pix esperando pagamento', paid_no_label: 'pago; esperando a etiqueta do ML para anexar',
  paid: 'pago e com etiqueta: com o fornecedor', cancelled: 'cancelado', error: 'erro ao lançar (tentando de novo)',
}

/** Manda um pedido (da loja ou do ML) ao Drop System agora. */
export async function sendToSupplier(c: Ctx, id: string) {
  const clean = z.string().min(1).max(40).parse(id)
  const mlOrder = await c.prisma.mlOrder.findFirst({ where: { id: clean, storeId: c.storeId }, select: { id: true } })
  if (mlOrder) {
    await mlConnected(c)
    const r = await sendMlOrderToSupplier(c.prisma, c.storeId, mlOrder.id, { ml: ml(c) }, { manual: true, actorName: c.actor })
    await audit(c, 'agent.order.supplier', `Financio mandou a venda do ML ${clean} ao Drop System: ${r.ok ? r.message : r.error}`, clean)
    const after = await c.prisma.mlOrder.findUniqueOrThrow({ where: { id: mlOrder.id }, select: { supplierPixCode: true, supplierState: true } })
    if (!r.ok) throw new AgentError(r.error)
    return { ok: true, mensagem: r.message, pix: after.supplierState === 'pix' ? after.supplierPixCode : null }
  }
  const order = await c.prisma.order.findFirst({ where: { storeId: c.storeId, OR: [{ id: clean }, ...(/^\d+$/.test(clean.replace('#', '')) ? [{ number: Number(clean.replace('#', '')) }] : [])] }, select: { id: true, number: true } })
  if (!order) throw new AgentError('Pedido não encontrado.', 404)
  const owner = await c.prisma.store.findUniqueOrThrow({ where: { id: c.storeId }, select: { client: { select: { name: true, email: true, cpf: true } } } })
  const r = await sendOrderToSupplier(c.prisma, c.storeId, order.id, { name: owner.client.name, email: owner.client.email, document: owner.client.cpf }, c.actor)
  await audit(c, 'agent.order.supplier', `Financio mandou o pedido ${orderNo(order.number, order.id)} ao Drop System: ${r.ok ? r.message : r.error}`, order.id)
  if (!r.ok) throw new AgentError(r.error)
  const after = await c.prisma.order.findUniqueOrThrow({ where: { id: order.id }, select: { supplierPixCode: true, supplierPaymentStatus: true } })
  return { ok: true, mensagem: r.message, pix: after.supplierPaymentStatus === 'paid' ? null : after.supplierPixCode }
}

// ---------- Fornecedor ----------

export async function supplier(c: Ctx) {
  const conn = await c.prisma.supplierConnection.findUnique({ where: { storeId: c.storeId } })
  if (!conn) throw new AgentError('A loja não tem o Drop System conectado (Configurações › Fornecedor no painel).')
  const saldo = await new DropSystemClient({ email: conn.email, password: decrypt(conn.passwordEnc) }).walletBalance().catch((e) => { throw new AgentError(`Não consegui ler o saldo no Drop System: ${(e as Error).message}`, 502) })
  const pix = await c.prisma.mlOrder.findMany({ where: { storeId: c.storeId, supplierState: 'pix' }, select: { id: true, supplierOrderNumber: true, supplierTotalCents: true, supplierPixCode: true, supplierPixAt: true } })
  return {
    conta: conn.accountName ?? conn.email, saldoCarteira: saldo, envioAutomatico: conn.autoSendOrders,
    pixPendentes: pix.map((p) => ({ venda: p.id, pedido: p.supplierOrderNumber, total: real(p.supplierTotalCents), geradoEm: p.supplierPixAt, pix: p.supplierPixCode, aviso: 'o Pix vence 10 min depois de gerado; a cada 3 h sem pagar eu gero outro, e com saldo na carteira pago sozinho' })),
  }
}

export async function patchSettings(c: Ctx, body: unknown) {
  const d = z.object({ envioAutomatico: z.boolean().optional(), mlAcrescimoPct: z.number().int().min(0).max(200).optional() }).strict().parse(body)
  const out: string[] = []
  if (d.envioAutomatico !== undefined) {
    const conn = await c.prisma.supplierConnection.findUnique({ where: { storeId: c.storeId } })
    if (!conn) throw new AgentError('A loja não tem o Drop System conectado.')
    await c.prisma.supplierConnection.update({ where: { id: conn.id }, data: { autoSendOrders: d.envioAutomatico, ...(d.envioAutomatico && !conn.autoSendOrders ? { autoSendSince: new Date() } : {}) } })
    out.push(d.envioAutomatico ? 'Envio automático ligado: vendas pagas a partir de agora vão sozinhas para o Drop System.' : 'Envio automático desligado.')
    if (d.envioAutomatico) await enqueueAgentTick(c.prisma, c.storeId)
  }
  if (d.mlAcrescimoPct !== undefined) {
    await mlConnected(c)
    await c.prisma.mlConnection.update({ where: { storeId: c.storeId }, data: { markupPct: d.mlAcrescimoPct } })
    await enqueueMlSync(c.prisma, c.storeId)
    out.push(`Acréscimo no preço do ML agora é ${d.mlAcrescimoPct}% (vale para os produtos publicados pela loja).`)
  }
  await audit(c, 'agent.settings.update', `Financio mudou configurações: ${out.join(' ')}`, undefined, d as Prisma.InputJsonValue)
  return { ok: true, mensagens: out }
}

// ---------- Mercado Livre ----------

/** Anúncios com preço, estoque, vendas, visitas (30 dias) e conversão: base para a IA analisar. */
export async function mlListings(c: Ctx, q: URLSearchParams) {
  const conn = await mlConnected(c)
  const api = ml(c)
  const status = q.get('status') === 'pausados' ? 'paused' : 'active'
  const ids = status === 'active' ? await api.activeItemIds(conn.mlUserId) : (await c.prisma.mlListing.findMany({ where: { storeId: c.storeId }, distinct: ['mlItemId'], select: { mlItemId: true } })).map((l) => l.mlItemId)
  const busca = (q.get('busca') || '').toLowerCase()
  const { found } = await api.items(ids.slice(0, 200))
  const items = found.filter((i) => i.status === status && (!busca || i.title.toLowerCase().includes(busca)))
  const visits = await api.visits(items.map((i) => i.id)).catch(() => new Map<string, number>())
  const links = new Map((await c.prisma.mlListing.findMany({ where: { storeId: c.storeId, mlItemId: { in: items.map((i) => i.id) } }, select: { mlItemId: true, productId: true, origin: true, groupKey: true } })).map((l) => [l.mlItemId, l]))
  const sold30 = await c.prisma.mlOrderItem.groupBy({ by: ['mlItemId'], where: { mlItemId: { in: items.map((i) => i.id) }, mlOrder: { storeId: c.storeId, status: 'paid', paidAt: { gte: ago(30) } } }, _sum: { quantity: true } })
  return {
    total: items.length, limite: ids.length > 200 ? 'mostrando os 200 primeiros' : undefined,
    anuncios: items.map((i) => {
      const v = visits.get(i.id) ?? null
      const s30 = sold30.find((x) => x.mlItemId === i.id)?._sum.quantity ?? 0
      const l = links.get(i.id)
      return {
        id: i.id, titulo: i.title, preco: i.price, precoOriginal: i.original_price ?? null, estoque: i.variations?.length ? i.variations.reduce((a, x) => a + Number(x.available_quantity || 0), 0) : i.available_quantity ?? 0,
        variacoes: i.variations?.length ?? 0, vendidosTotal: i.sold_quantity ?? 0, vendidos30dias: s30, visitas30dias: v, conversao30dias: v ? `${((s30 / v) * 100).toFixed(1)}%` : null,
        fotos: i.pictures?.length ?? 0, full: i.shipping?.logistic_type === 'fulfillment', status: i.status, link: i.permalink,
        naLoja: l?.productId ? { produto: l.productId, origem: l.groupKey.startsWith('p:') ? 'publicado pela loja' : l.origin === 'ML' ? 'veio do ML' : 'ligado pelo SKU' } : null,
      }
    }),
  }
}

export async function mlListing(c: Ctx, itemId: string) {
  await mlConnected(c)
  const api = ml(c)
  const i = await api.item(z.string().regex(/^MLB\d{5,15}$/).parse(itemId)).catch((e) => { throw e instanceof MlError && e.status === 404 ? new AgentError('Anúncio não encontrado.', 404) : e })
  const [desc, visits] = await Promise.all([api.description(i.id), api.visits([i.id]).catch(() => new Map<string, number>())])
  return {
    id: i.id, titulo: i.title, preco: i.price, precoOriginal: i.original_price ?? null, status: i.status, subStatus: i.sub_status ?? [], categoria: i.category_id, vendidos: i.sold_quantity ?? 0,
    visitas30dias: visits.get(i.id) ?? null, estoque: i.available_quantity ?? 0, fotos: i.pictures?.length ?? 0, link: i.permalink, full: i.shipping?.logistic_type === 'fulfillment',
    variacoes: (i.variations || []).map((v) => ({ id: String(v.id), preco: v.price, estoque: v.available_quantity, atributos: (v.attribute_combinations || []).map((a) => `${a.name}: ${a.value_name}`).join(', '), sku: v.seller_custom_field })),
    fichaTecnica: (i.attributes || []).filter((a) => a.value_name).map((a) => `${a.name ?? a.id}: ${a.value_name}`).slice(0, 60),
    descricao: desc.slice(0, 4000),
  }
}

const mlPatch = z.object({
  titulo: z.string().trim().min(3).max(150).optional(),
  preco: money.optional(),
  estoque: z.number().int().min(0).max(100_000).optional(),
  status: z.enum(['ativo', 'pausado']).optional(),
  descricao: z.string().trim().max(50_000).optional(),
  variacoes: z.array(z.object({ id: z.string().min(1).max(30), preco: money.optional(), estoque: z.number().int().min(0).max(100_000).optional() })).max(200).optional(),
}).strict()

/** Muda um anúncio do ML direto (qualquer anúncio da conta). Se ele for de produto publicado pela loja, a loja manda. */
export async function patchMlListing(c: Ctx, itemId: string, body: unknown) {
  const d = mlPatch.parse(body)
  await mlConnected(c)
  const api = ml(c)
  const id = z.string().regex(/^MLB\d{5,15}$/).parse(itemId)
  const link = await c.prisma.mlListing.findFirst({ where: { storeId: c.storeId, mlItemId: id }, select: { groupKey: true, productId: true } })
  if (link?.groupKey.startsWith('p:') && (d.preco !== undefined || d.titulo !== undefined || d.descricao !== undefined || d.variacoes?.some((v) => v.preco !== undefined))) {
    throw new AgentError(`Esse anúncio foi publicado pela loja: preço, título e descrição seguem o produto da loja (${link.productId}). Mude o produto da loja (o ML acompanha com o acréscimo configurado).`)
  }
  const item: MlItem = await api.item(id)
  const out: Record<string, unknown> = {}
  const notes: string[] = []
  if (d.titulo !== undefined) {
    if ((item.sold_quantity ?? 0) > 0) notes.push('O ML não deixa mudar o título de anúncio que já vendeu: título mantido.')
    else if (item.family_name) notes.push('Anúncio do modelo novo do ML (família): o título é gerado pelo ML, não dá para mudar.')
    else out.title = d.titulo
  }
  if (d.status) out.status = d.status === 'ativo' ? 'active' : 'paused'
  if (item.variations?.length) {
    if (d.estoque !== undefined) throw new AgentError('Esse anúncio tem variações: mande o estoque por variação.')
    const vs = new Map((d.variacoes || []).map((v) => [v.id, v]))
    for (const v of vs.keys()) if (!item.variations.some((x) => String(x.id) === v)) throw new AgentError(`A variação ${v} não é desse anúncio.`)
    if (vs.size || d.preco !== undefined) {
      out.variations = item.variations.map((x) => {
        const v = vs.get(String(x.id))
        const price = v?.preco ?? d.preco
        return { id: x.id, ...(price !== undefined ? { price } : {}), ...(v?.estoque !== undefined ? { available_quantity: v.estoque } : {}) }
      })
    }
  } else {
    if (d.preco !== undefined) out.price = d.preco
    if (d.estoque !== undefined) out.available_quantity = d.estoque
    if (d.variacoes?.length) throw new AgentError('Esse anúncio não tem variações.')
  }
  if (item.shipping?.logistic_type === 'fulfillment' && (d.estoque !== undefined || d.variacoes?.some((v) => v.estoque !== undefined))) throw new AgentError('Anúncio no Full: o estoque é o que está no armazém do ML, não dá para mudar.')
  if (Object.keys(out).length) await api.updateItem(id, out)
  if (d.descricao !== undefined) await api.setDescription(id, d.descricao, false)
  if (link?.productId) await enqueueMlSync(c.prisma, c.storeId)
  await audit(c, 'agent.ml.update', `Financio alterou o anúncio ${id} no ML: ${Object.keys(d).join(', ')}`, id, d as Prisma.InputJsonValue)
  return { ok: true, avisos: [...notes, ...(link?.productId ? ['A loja acompanha a mudança na próxima sincronização (em instantes).'] : [])], anuncio: await mlListing(c, id) }
}

export async function mlQuestions(c: Ctx) {
  const conn = await mlConnected(c)
  const api: MlClient = ml(c)
  const qs = await api.unansweredQuestions(conn.mlUserId, 50)
  const titles = new Map<string, string>()
  if (qs.length) for (const i of (await api.items([...new Set(qs.map((q) => q.item_id || ''))].filter(Boolean))).found) titles.set(i.id, i.title)
  return { semResposta: qs.map((q) => ({ id: String(q.id), anuncio: q.item_id, titulo: titles.get(q.item_id || '') ?? null, pergunta: q.text, em: q.date_created })) }
}

export async function answerQuestion(c: Ctx, questionId: string, body: unknown) {
  const d = z.object({ texto: z.string().trim().min(2).max(2000) }).parse(body)
  const conn = await mlConnected(c)
  const api = ml(c)
  const qid = z.string().regex(/^\d{3,20}$/).parse(questionId)
  const q = await api.question(qid).catch(() => null)
  if (!q) throw new AgentError('Pergunta não encontrada.', 404)
  const item = q.item_id ? await api.item(q.item_id).catch(() => null) : null
  if (!item || String(item.seller_id) !== conn.mlUserId) throw new AgentError('Essa pergunta não é de um anúncio desta conta.', 404)
  if (q.status && q.status !== 'UNANSWERED') throw new AgentError('Essa pergunta já foi respondida.')
  await api.answer(qid, d.texto)
  await audit(c, 'agent.ml.answer', `Financio respondeu a pergunta ${qid} no ML`, qid, { texto: d.texto })
  return { ok: true }
}

// ---------- Avisos ----------

export async function events(c: Ctx, q: URLSearchParams) {
  const after = Math.max(0, Number(q.get('depois')) || 0)
  const rows = await c.prisma.agentEvent.findMany({ where: { storeId: c.storeId, id: { gt: after } }, orderBy: { id: 'asc' }, take: 50 })
  return { eventos: rows.map((e) => ({ id: e.id, tipo: e.type, texto: e.text, dados: e.data, em: e.createdAt })), ultimo: rows.length ? rows[rows.length - 1].id : after }
}

