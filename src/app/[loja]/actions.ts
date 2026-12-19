'use server'
// Ações públicas da vitrine (sem login). Tudo é conferido aqui: loja ativa, limites por IP, campos e — principalmente —
// preço e frete recalculados do banco/fornecedor (o navegador só diz quais itens e quantos).
import { z } from 'zod'
import { prisma } from '@/lib/db'
import { audit } from '@/lib/audit'
import { clientIp } from '@/lib/request'
import { allowHit } from '@/lib/rate-limit'
import { isValidCpf, isValidPhone, onlyDigits } from '@/lib/format'
import { sanitizeCart } from '@/lib/storefront/cart'
import { CheckoutError, createStorefrontOrder, isOrderToken, priceCart, quoteCheckout, type PricedItem } from '@/lib/storefront/checkout'
import { appOrigin, getPayMethods, getStore, linkBase, suggestProducts } from '@/lib/storefront/data'
import { productPath, storeHref, type StoreRef } from '@/lib/storefront/links'
import { startOrderPayment, type PayMethod } from '@/lib/storefront/payment'

/** Item como o navegador vê: sem custo, sem referência do fornecedor. */
export interface PublicCartItem {
  key: string
  productId: string
  variantId: string | null
  title: string
  variantName: string | null
  image: string | null
  href: string
  quantity: number
  unitPriceCents: number
  totalCents: number
  maxQuantity: number
}

export interface CartSummary { items: PublicCartItem[]; subtotalCents: number; problems: string[] }
export interface QuoteSummary extends CartSummary {
  shippingCents: number
  shippingService: string | null
  etaDays: number | null
  totalCents: number
}

function toPublic(ref: StoreRef, i: PricedItem): PublicCartItem {
  return {
    key: `${i.productId}:${i.variantId || ''}`, productId: i.productId, variantId: i.variantId, title: i.title, variantName: i.variantName, image: i.image,
    href: storeHref(ref, productPath({ id: i.productId, title: i.title })), quantity: i.quantity, unitPriceCents: i.unitPriceCents, totalCents: i.totalCents,
    maxQuantity: Math.min(20, i.stock ?? 20),
  }
}

async function activeStore(slug: unknown) {
  if (typeof slug !== 'string') return null
  const s = await getStore(slug)
  // base = como o comprador chegou (subdomínio ou lojas.brixly.com.br/{slug}): links e volta do pagamento seguem igual.
  return s && s.status === 'ACTIVE' ? { ...s, base: await linkBase(s.slug) } : null
}

/** Carrinho com preços do banco (página do carrinho e resumo do checkout). */
export async function cartAction(slug: string, rawLines: unknown): Promise<{ ok: true; cart: CartSummary } | { ok: false; error: string }> {
  const ip = await clientIp()
  if (!allowHit(`carrinho:${ip}`, 120, 5 * 60_000)) return { ok: false, error: 'Muitas tentativas seguidas. Espere um pouco.' }
  const store = await activeStore(slug)
  if (!store) return { ok: false, error: 'Loja indisponível.' }
  const cart = await priceCart(prisma, store.id, sanitizeCart(rawLines))
  return { ok: true, cart: { items: cart.items.map((i) => toPublic(store, i)), subtotalCents: cart.subtotalCents, problems: cart.problems } }
}

/** Frete para o CEP (itens do fornecedor: cotação do Drop System; próprios: frete fixo da loja). */
export async function quoteAction(slug: string, rawLines: unknown, zipcode: string): Promise<{ ok: true; quote: QuoteSummary } | { ok: false; error: string }> {
  const ip = await clientIp()
  if (!allowHit(`frete:${ip}`, 30, 5 * 60_000)) return { ok: false, error: 'Muitas cotações seguidas. Espere alguns minutos.' }
  const store = await activeStore(slug)
  if (!store) return { ok: false, error: 'Loja indisponível.' }
  try {
    const q = await quoteCheckout(prisma, store, sanitizeCart(rawLines), String(zipcode || ''))
    return {
      ok: true,
      quote: {
        items: q.items.map((i) => toPublic(store, i)), subtotalCents: q.subtotalCents, problems: q.problems,
        shippingCents: q.shipping.totalCents, shippingService: q.shipping.service, etaDays: q.shipping.etaDays, totalCents: q.totalCents,
      },
    }
  } catch (e) {
    if (e instanceof CheckoutError) return { ok: false, error: e.message }
    console.error('[vitrine frete]', (e as Error).message)
    return { ok: false, error: 'Não foi possível calcular o frete agora. Tente de novo em instantes.' }
  }
}

const buyerSchema = z.object({
  name: z.string().trim().min(3, 'Informe seu nome completo.').max(80).refine((v) => v.split(/\s+/).length >= 2, 'Informe nome e sobrenome.'),
  email: z.email('E-mail inválido.').trim().toLowerCase().max(120),
  phone: z.string().refine(isValidPhone, 'WhatsApp inválido (com DDD).').transform(onlyDigits),
  cpf: z.string().refine(isValidCpf, 'CPF inválido.').transform(onlyDigits),
  zipcode: z.string().transform(onlyDigits).pipe(z.string().length(8, 'CEP precisa de 8 números.')),
  street: z.string().trim().min(2, 'Informe a rua.').max(120),
  number: z.string().trim().min(1, 'Informe o número (ou S/N).').max(20),
  complement: z.string().trim().max(80),
  district: z.string().trim().min(2, 'Informe o bairro.').max(80),
  city: z.string().trim().min(2, 'Informe a cidade.').max(80),
  state: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, 'UF com 2 letras.'),
})

export interface PlaceOrderResult { ok: boolean; error?: string; errors?: Record<string, string>; url?: string; quote?: QuoteSummary }

/** Cria o pedido (PENDENTE) e gera o pagamento. Limite por IP + campo isca contra robôs. */
export async function placeOrderAction(slug: string, payload: {
  lines: unknown; buyer: Record<string, unknown>; method: string; expectedTotalCents: number; website?: string
}): Promise<PlaceOrderResult> {
  const ip = await clientIp()
  // Campo isca escondido: gente não preenche, robô sim.
  if (payload?.website) return { ok: false, error: 'Não foi possível concluir o pedido.' }
  if (!allowHit(`pedido:${ip}`, 8, 10 * 60_000)) return { ok: false, error: 'Muitos pedidos seguidos deste aparelho. Espere alguns minutos.' }
  const store = await activeStore(slug)
  if (!store) return { ok: false, error: 'Loja indisponível.' }
  const pay = await getPayMethods(store.id, store.defaultPaymentProvider)
  if (!pay) return { ok: false, error: 'Esta loja ainda não está recebendo pedidos.' }

  const b = payload?.buyer || {}
  const g = (k: string) => String(b[k] ?? '')
  const parsed = buyerSchema.safeParse({ name: g('name'), email: g('email'), phone: g('phone'), cpf: g('cpf'), zipcode: g('zipcode'), street: g('street'), number: g('number'), complement: g('complement'), district: g('district'), city: g('city'), state: g('state') })
  if (!parsed.success) {
    const errors: Record<string, string> = {}
    for (const i of parsed.error.issues) errors[String(i.path[0])] ??= i.message
    return { ok: false, error: 'Confira os campos destacados.', errors }
  }
  const lines = sanitizeCart(payload.lines)
  if (!lines.length) return { ok: false, error: 'Seu carrinho está vazio.' }
  const expected = Number.isInteger(payload.expectedTotalCents) ? payload.expectedTotalCents : null
  const method: PayMethod = payload.method === 'pix' && pay.pix ? 'pix' : 'card'

  let created
  try {
    created = await createStorefrontOrder(prisma, store, lines, parsed.data, { expectedTotalCents: expected })
  } catch (e) {
    if (e instanceof CheckoutError) {
      if (e.code === 'TOTAL_CHANGED' || e.code === 'CART_CHANGED') {
        const again = await quoteAction(slug, lines, parsed.data.zipcode)
        return { ok: false, error: e.message, ...(again.ok ? { quote: again.quote } : {}) }
      }
      return { ok: false, error: e.message }
    }
    console.error('[vitrine pedido]', (e as Error).message)
    return { ok: false, error: 'Não foi possível concluir o pedido agora. Tente de novo em instantes.' }
  }
  const { order } = created
  await audit({
    actor: { type: 'SYSTEM', name: 'Vitrine' }, action: 'order.storefront', targetType: 'order', targetId: order.id, ip,
    summary: `Pedido #${order.number} feito na loja ${store.name}`, meta: { storeId: store.id, totalCents: order.totalCents },
  }).catch(() => {})
  // Pagamento: se falhar, o pedido existe e a página dele oferece "tentar de novo".
  await startOrderPayment(prisma, { orderId: order.id, store, method, origin: await appOrigin() })
  return { ok: true, url: storeHref(store, `/pedido/${order.token}`) }
}

/** Página do pedido: gerar (de novo) o Pix ou o link de pagamento. */
export async function payOrderAction(slug: string, token: string, method: string): Promise<{ ok: boolean; error?: string }> {
  const ip = await clientIp()
  if (!allowHit(`pagar:${ip}`, 6, 10 * 60_000)) return { ok: false, error: 'Muitas tentativas seguidas. Espere alguns minutos.' }
  const store = await activeStore(slug)
  if (!store || typeof token !== 'string' || !isOrderToken(token)) return { ok: false, error: 'Pedido não encontrado.' }
  const order = await prisma.order.findFirst({ where: { storeId: store.id, publicToken: token }, select: { id: true, status: true, pixPayload: true, paymentUrl: true } })
  if (!order) return { ok: false, error: 'Pedido não encontrado.' }
  if (order.status !== 'PENDING') return { ok: false, error: 'Este pedido não está aguardando pagamento.' }
  const m: PayMethod = method === 'pix' ? 'pix' : 'card'
  // Já tem o que foi pedido? não gera outra cobrança.
  if ((m === 'pix' && order.pixPayload) || (m === 'card' && order.paymentUrl && !order.pixPayload)) return { ok: true }
  const r = await startOrderPayment(prisma, { orderId: order.id, store, method: m, origin: await appOrigin() })
  return r.ok ? { ok: true } : { ok: false, error: r.error }
}

export interface Suggestion { id: string; title: string; href: string; image: string | null; priceCents: number }

/** Sugestões da busca enquanto o comprador digita (até 6). */
export async function suggestAction(slug: string, q: string): Promise<Suggestion[]> {
  const ip = await clientIp()
  if (!allowHit(`sugestao:${ip}`, 120, 60_000)) return []
  const store = await activeStore(slug)
  if (!store || typeof q !== 'string') return []
  const cards = await suggestProducts(store.id, q)
  return cards.map((c) => ({ id: c.id, title: c.title, href: storeHref(store, productPath(c)), image: c.image?.url ?? null, priceCents: c.priceCents }))
}
