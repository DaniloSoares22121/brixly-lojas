// Dados de DEMONSTRAÇÃO só para a loja de teste "Vila Aurora Moda" (cliente teste.vilaaurora@brixly.com.br).
//
//   node scripts/demo-loja-teste.mjs criar     → cria ~40 clientes, ~120 pedidos (90 dias) e cliques da vitrine
//   node scripts/demo-loja-teste.mjs limpar    → apaga TUDO que é demonstração dessa loja (e só isso)
//
// Rode na pasta do app (cd /root/brixly-lojas/app), que tem o .env. Marcação de tudo que é demo:
//   clientes e pedidos: notes começa com "[demo]"; cliques: visitorHash começa com "demo-";
//   pedidos "no fornecedor" têm supplierOrderNumber "DEMO-…" e NENHUMA chave de idempotência (o worker não consulta o
//   Drop System para eles). Nada aqui chama API de pagamento, fornecedor, e-mail ou WhatsApp.
import { PrismaClient } from '@prisma/client'

try { process.loadEnvFile('.env') } catch {}
const prisma = new PrismaClient()
const TEST_EMAIL = 'teste.vilaaurora@brixly.com.br'
const TEST_SLUG = 'vila-aurora-moda'
const TAG = '[demo]'

const client = await prisma.client.findUnique({ where: { email: TEST_EMAIL } })
const store = client && (await prisma.store.findFirst({ where: { clientId: client.id, slug: TEST_SLUG } }))
if (!store) { console.error('Loja de teste não encontrada. Nada foi feito.'); process.exit(1) }

async function limpar() {
  const orders = await prisma.order.deleteMany({ where: { storeId: store.id, notes: { startsWith: TAG } } })
  const customers = await prisma.customer.deleteMany({ where: { storeId: store.id, notes: { startsWith: TAG } } })
  const events = await prisma.storeEvent.deleteMany({ where: { storeId: store.id, visitorHash: { startsWith: 'demo-' } } })
  console.log(JSON.stringify({ loja: store.name, pedidosApagados: orders.count, clientesApagados: customers.count, cliquesApagados: events.count }))
}

let seed = 20261202
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
const pick = (a) => a[Math.floor(rnd() * a.length)]
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1))
const slug = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.|\.$/g, '')

function cpf() {
  const d = Array.from({ length: 9 }, () => int(0, 9))
  for (const len of [9, 10]) { let s = 0; for (let k = 0; k < len; k++) s += d[k] * (len + 1 - k); d.push(((s * 10) % 11) % 10) }
  return d.join('')
}

async function criar() {
  await limpar()
  const products = await prisma.product.findMany({ where: { storeId: store.id, priceCents: { gt: 0 } }, include: { variants: { where: { active: true }, take: 12 } } })
  if (!products.length) { console.error('A loja não tem produtos com preço.'); process.exit(1) }

  const FIRST = ['Ana', 'Beatriz', 'Bruna', 'Camila', 'Carolina', 'Daniela', 'Eduarda', 'Fernanda', 'Gabriela', 'Helena', 'Isabela', 'Júlia', 'Larissa', 'Letícia', 'Mariana', 'Natália', 'Patrícia', 'Rafaela', 'Sofia', 'Vanessa', 'André', 'Bruno', 'Carlos', 'Diego', 'Felipe', 'Gustavo', 'João Pedro', 'Lucas', 'Mateus', 'Rafael', 'Thiago', 'Vinícius']
  const LAST = ['Silva', 'Souza', 'Oliveira', 'Santos', 'Pereira', 'Costa', 'Rodrigues', 'Almeida', 'Nascimento', 'Lima', 'Araújo', 'Fernandes', 'Carvalho', 'Gomes', 'Martins', 'Rocha', 'Ribeiro', 'Barbosa', 'Cardoso', 'Teixeira']
  // CEPs REAIS (conferidos no ViaCEP em 03/12/2026) com a rua e o bairro deles: o frete do Drop System recusa CEP
  // inventado ("CEP de destino não encontrado"), e os pedidos de demonstração precisam poder ir ao fornecedor.
  const PLACES = [
    ['São Paulo', 'SP', '01310100', 11, 'Avenida Paulista', 'Bela Vista'], ['Campinas', 'SP', '13010111', 19, 'Rua General Osório', 'Centro'],
    ['Santos', 'SP', '11010000', 13, 'Praça Visconde de Mauá', 'Centro'], ['Rio de Janeiro', 'RJ', '22041001', 21, 'Avenida Atlântica', 'Copacabana'],
    ['Niterói', 'RJ', '24020005', 21, 'Avenida Visconde do Rio Branco', 'Centro'], ['Belo Horizonte', 'MG', '30130010', 31, 'Praça Sete de Setembro', 'Centro'],
    ['Uberlândia', 'MG', '38400100', 34, 'Avenida Floriano Peixoto', 'Centro'], ['Curitiba', 'PR', '80020000', 41, 'Rua Voluntários da Pátria', 'Centro'],
    ['Londrina', 'PR', '86010000', 43, 'Rua Professor João Cândido', 'Centro'], ['Florianópolis', 'SC', '88010000', 48, 'Rua Felipe Schmidt', 'Centro'],
    ['Porto Alegre', 'RS', '90010000', 51, 'Rua Siqueira Campos', 'Centro Histórico'], ['Goiânia', 'GO', '74003010', 62, 'Praça Doutor Pedro Ludovico Teixeira', 'Setor Central'],
    ['Brasília', 'DF', '70040010', 61, 'SBN Quadra 1', 'Asa Norte'], ['Salvador', 'BA', '40140130', 71, 'Avenida Oceânica', 'Barra'],
    ['Recife', 'PE', '50010000', 81, 'Avenida Guararapes', 'Santo Antônio'], ['Fortaleza', 'CE', '60025000', 85, 'Rua Senador Pompeu', 'Centro'],
    ['Belém', 'PA', '66010000', 91, 'Avenida Presidente Vargas', 'Campina'], ['Manaus', 'AM', '69005000', 92, 'Rua Marechal Deodoro', 'Centro'],
  ]
  const now = Date.now()

  const customers = []
  for (let c = 0; c < 40; c++) {
    const f = pick(FIRST), l = pick(LAST), [city, uf, zipcode, ddd, street, district] = pick(PLACES)
    customers.push(await prisma.customer.create({ data: {
      storeId: store.id, name: `${f} ${l}`, email: `${slug(f)}.${slug(l)}${c + 1}@exemplo.com.br`, whatsapp: `${ddd}9${int(1000, 9999)}${int(1000, 9999)}`, cpf: cpf(),
      zipcode, street, number: String(int(10, 2800)), district, city, state: uf,
      notes: `${TAG} cliente de demonstração`, createdAt: new Date(now - int(1, 120) * 86400000),
    } }))
  }

  const popular = products.slice(0, Math.min(10, products.length))
  let number = store.nextOrderNumber
  const PAY = [['ASAAS', 'pix'], ['ASAAS', 'boleto'], ['ASAAS', 'credit_card'], ['MERCADO_PAGO', 'pix'], ['MERCADO_PAGO', 'credit_card'], ['MERCADO_PAGO', 'pix'], ['INFINITEPAY', 'pix'], ['INFINITEPAY', 'credit_card']]
  const LABEL = { pix: 'Pix', credit_card: 'cartão', boleto: 'boleto' }
  const PROV = { ASAAS: 'Asaas', MERCADO_PAGO: 'Mercado Pago', INFINITEPAY: 'InfinitePay' }
  let made = 0
  for (let o = 0; o < 120; o++) {
    const daysAgo = Math.floor(Math.pow(rnd(), 1.25) * 89)
    const hourBr = pick([8, 9, 10, 11, 12, 12, 13, 14, 15, 16, 18, 19, 20, 20, 21, 21, 22, 23])
    const created = new Date(now - daysAgo * 86400000)
    created.setUTCHours((hourBr + 3) % 24, int(0, 59), int(0, 59), 0)
    if (created.getTime() > now) created.setTime(now - int(10, 600) * 60000)
    const cust = rnd() < 0.4 ? customers[int(0, 11)] : pick(customers)
    const items = []
    for (let k = 0, n = rnd() < 0.7 ? 1 : int(2, 3); k < n; k++) {
      const p = rnd() < 0.6 ? pick(popular) : pick(products)
      const v = p.variants.length ? pick(p.variants) : null
      const q = rnd() < 0.8 ? 1 : 2
      items.push({ productId: p.id, variantId: v?.id ?? null, title: p.title, variantName: v?.name ?? null, color: v?.color ?? null, size: v?.size ?? null, sku: v?.sku ?? p.sku, quantity: q, unitPriceCents: v?.priceCents ?? p.priceCents, unitCostCents: p.costCents, totalCents: (v?.priceCents ?? p.priceCents) * q })
    }
    const subtotal = items.reduce((a, x) => a + x.totalCents, 0)
    const shipping = subtotal >= 19900 ? 0 : pick([1290, 1590, 1890])
    const total = subtotal + shipping
    const [provider, method] = pick(PAY)
    const roll = rnd()
    let status = 'PAID', ful = 'DELIVERED'
    if (daysAgo <= 2 && roll < 0.3) { status = 'PENDING'; ful = 'PENDING' }
    else if (roll < 0.07) { status = 'CANCELLED'; ful = 'PENDING' }
    else if (roll < 0.11) { status = 'REFUNDED'; ful = 'PENDING' }
    else if (daysAgo <= 2) ful = pick(['PENDING', 'PENDING', 'SENT_TO_SUPPLIER'])
    else if (daysAgo <= 7) ful = pick(['SENT_TO_SUPPLIER', 'SHIPPED', 'SHIPPED'])
    else if (daysAgo <= 12) ful = pick(['SHIPPED', 'DELIVERED'])
    const paidAt = status === 'PAID' || status === 'REFUNDED' ? new Date(created.getTime() + int(1, 50) * 60000) : null
    const toSupplier = ['SENT_TO_SUPPLIER', 'SHIPPED', 'DELIVERED'].includes(ful)
    const tracking = ful === 'SHIPPED' || ful === 'DELIVERED' ? `QX${int(100000000, 999999999)}BR` : null
    const supplierCost = items.reduce((a, x) => a + (x.unitCostCents ?? 0) * x.quantity, 0) + 1490
    const no = number++
    const order = await prisma.order.create({ data: {
      storeId: store.id, number: no, totalCents: total, subtotalCents: subtotal, shippingCents: shipping, status, paidAt, createdAt: created,
      customerId: cust.id, customerName: cust.name, customerEmail: cust.email, customerPhone: cust.whatsapp, customerCpf: cust.cpf,
      shipZipcode: cust.zipcode, shipStreet: cust.street, shipNumber: cust.number, shipDistrict: cust.district, shipCity: cust.city, shipState: cust.state,
      paymentProvider: provider, paymentMethod: status === 'PENDING' ? null : method, paymentExternalId: status === 'PENDING' ? null : `demo-${provider.toLowerCase()}-${no}`,
      paymentUrl: status === 'PENDING' ? null : null,
      refundedAt: status === 'REFUNDED' ? new Date(paidAt.getTime() + 2 * 86400000) : null, cancelledAt: status === 'CANCELLED' ? new Date(created.getTime() + 86400000) : null,
      fulfillmentStatus: ful, trackingCode: tracking, carrier: tracking ? 'Correios' : null,
      trackingUrl: tracking ? `https://rastreamento.correios.com.br/app/index.php?objeto=${tracking}` : null,
      shippedAt: tracking ? new Date(created.getTime() + 2 * 86400000) : null, deliveredAt: ful === 'DELIVERED' ? new Date(created.getTime() + 7 * 86400000) : null,
      supplierIdempotencyKey: null, supplierOrderId: toSupplier ? `demo-${no}` : null, supplierOrderNumber: toSupplier ? `DEMO-${50000 + no}` : null,
      supplierStatus: ful === 'SENT_TO_SUPPLIER' ? 'processing' : toSupplier ? 'shipped' : null, supplierPaymentStatus: toSupplier ? 'paid' : null,
      supplierTotalCents: toSupplier ? supplierCost : null, supplierSentAt: toSupplier ? new Date(created.getTime() + 3600000) : null,
      supplierSyncedAt: toSupplier ? new Date(now - int(2, 14) * 60000) : null,
      notes: `${TAG} pedido de demonstração (sem pagamento nem pedido real no fornecedor)`,
      items: { create: items },
    } })
    const ev = [{ type: 'created', message: 'Pedido feito na loja', actorName: 'Loja', createdAt: created }]
    if (paidAt) ev.push({ type: 'payment.paid', message: `Pagamento confirmado (${LABEL[method]}) · ${PROV[provider]}`, actorName: 'Pagamento', createdAt: paidAt })
    if (toSupplier) ev.push({ type: 'supplier.sent', message: `Enviado ao fornecedor (pedido ${order.supplierOrderNumber} — demonstração)`, actorName: 'Marina Lopes', createdAt: order.supplierSentAt })
    if (tracking) ev.push({ type: 'tracking', message: `Código de rastreio: ${tracking}`, actorName: 'Drop System', createdAt: order.shippedAt })
    if (order.deliveredAt) ev.push({ type: 'delivered', message: 'Pedido entregue', actorName: 'Correios', createdAt: order.deliveredAt })
    if (status === 'CANCELLED') ev.push({ type: 'cancelled', message: 'Pedido cancelado (pagamento não feito)', actorName: 'Marina Lopes', createdAt: order.cancelledAt })
    if (status === 'REFUNDED') ev.push({ type: 'payment.refunded', message: `Pagamento estornado ao cliente · ${PROV[provider]}`, actorName: 'Marina Lopes', createdAt: order.refundedAt })
    await prisma.orderEvent.createMany({ data: ev.map((e) => ({ ...e, orderId: order.id })) })
    made++
  }
  await prisma.store.update({ where: { id: store.id }, data: { nextOrderNumber: number } })

  // Cliques da vitrine (90 dias) para os relatórios de mais clicados e conversão.
  const events = []
  for (let d = 0; d < 90; d++) {
    const visitors = int(20, 55)
    for (let k = 0; k < visitors * 2; k++) {
      const p = rnd() < 0.55 ? pick(popular) : pick(products)
      const at = new Date(now - d * 86400000 - int(0, 86000) * 1000)
      const vh = `demo-${d}-${int(1, visitors)}`
      events.push({ storeId: store.id, productId: p.id, type: 'VIEW', visitorHash: vh, createdAt: at })
      if (rnd() < 0.12) events.push({ storeId: store.id, productId: p.id, type: 'ADD_TO_CART', visitorHash: vh, createdAt: new Date(at.getTime() + 60000) })
    }
  }
  for (let i = 0; i < events.length; i += 1000) await prisma.storeEvent.createMany({ data: events.slice(i, i + 1000) })
  console.log(JSON.stringify({ loja: store.name, clientes: customers.length, pedidos: made, cliques: events.length }))
}

const cmd = process.argv[2]
if (cmd === 'criar') await criar()
else if (cmd === 'limpar') await limpar()
else console.log('Uso: node scripts/demo-loja-teste.mjs criar | limpar')
await prisma.$disconnect()
