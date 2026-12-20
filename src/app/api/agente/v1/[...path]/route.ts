// API do Financio (assistente de WhatsApp) para a loja. Servidor a servidor, sem cookie nem CORS.
//
//   POST  /api/agente/v1/vincular                 x-financio-segredo: <FINANCIO_API_SECRET>   { codigo, telefone }
//   ----- daqui para baixo: Authorization: Bearer <token da loja> -----
//   GET   /api/agente/v1/resumo
//   GET   /api/agente/v1/produtos?busca=&filtro=ativos|inativos|sem_estoque|no_ml|fora_do_ml&pagina=
//   GET   /api/agente/v1/produtos/<id>
//   PATCH /api/agente/v1/produtos/<id>            { titulo?, descricao?, preco?, precoDe?, ativo?, estoque?, variacoes?: [{ id, preco?, estoque?, ativa? }] }
//   POST  /api/agente/v1/produtos/mercado-livre   { produtos: [id], acao: "publicar" | "despublicar" }
//   GET   /api/agente/v1/pedidos?origem=loja|ml&dias=
//   POST  /api/agente/v1/pedidos/<id>/fornecedor  (manda ao Drop System agora; id da loja, número "#1001" ou venda do ML)
//   GET   /api/agente/v1/fornecedor               (saldo da carteira e Pix pendentes)
//   PATCH /api/agente/v1/configuracoes            { envioAutomatico?, mlAcrescimoPct? }
//   GET   /api/agente/v1/ml/anuncios?status=pausados&busca=
//   GET   /api/agente/v1/ml/anuncios/<MLB…>
//   PATCH /api/agente/v1/ml/anuncios/<MLB…>        { titulo?, preco?, estoque?, status?: ativo|pausado, descricao?, variacoes? }
//   GET   /api/agente/v1/ml/perguntas
//   POST  /api/agente/v1/ml/perguntas/<id>         { texto }
//   GET   /api/agente/v1/eventos?depois=<id>
//   DELETE /api/agente/v1/vinculo                  (o lojista desligou o Financio)
import { NextResponse } from 'next/server'
import { ZodError } from 'zod'
import { prisma } from '@/lib/db'
import { redeemLinkCode, serverSecretOk, storeForToken } from '@/lib/agent/link'
import * as api from '@/lib/agent/api'
import { MlError } from '@/lib/mercadolivre/client'
import { storeUrl } from '@/lib/storefront/links'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ path: string[] }> }

const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { 'cache-control': 'no-store' } })

async function body(req: Request) {
  const t = await req.text()
  if (t.length > 100_000) throw new api.AgentError('Corpo grande demais.', 413)
  if (!t) return {}
  try {
    return JSON.parse(t)
  } catch {
    throw new api.AgentError('JSON inválido.')
  }
}

async function handle(req: Request, { params }: Params) {
  const path = (await params).path
  const route = `${req.method} ${path.map((p, i) => (i > 0 && /^(c[a-z0-9]{20,30}|MLB\d+|\d+|#?\d+)$/i.test(p) ? ':id' : p)).join('/')}`
  const id = path[1] && path[0] !== 'ml' ? decodeURIComponent(path[1]) : decodeURIComponent(path[2] || '')
  try {
    if (route === 'POST vincular') {
      if (!serverSecretOk(req.headers.get('x-financio-segredo'))) return json({ erro: 'não autorizado' }, 401)
      const b = await body(req)
      const r = await redeemLinkCode(prisma, String(b.codigo || ''), b.telefone ? String(b.telefone) : null)
      if (!r) return json({ erro: 'Código inválido, já usado ou vencido. Gere outro no painel da loja (Configurações › Financio).' }, 404)
      const store = await prisma.store.findUniqueOrThrow({ where: { id: r.storeId }, include: { client: { select: { name: true, email: true, whatsapp: true } }, mercadoLivre: { select: { nickname: true, status: true } }, supplier: { select: { status: true } } } })
      await prisma.auditLog.create({ data: { actorType: 'SYSTEM', actorName: 'Financio', action: 'agent.link', summary: `Loja ${store.name} ligada ao Financio (WhatsApp)`, targetType: 'store', targetId: store.id } })
      const last = await prisma.agentEvent.findFirst({ where: { storeId: store.id }, orderBy: { id: 'desc' }, select: { id: true } })
      return json({
        token: r.token,
        ultimoEvento: last?.id ?? 0,
        loja: { id: store.id, nome: store.name, endereco: storeUrl(store), mercadoLivre: store.mercadoLivre ? { conta: store.mercadoLivre.nickname, conectado: store.mercadoLivre.status === 'CONNECTED' } : null, dropSystem: store.supplier ? store.supplier.status === 'CONNECTED' : false },
        dono: { nome: store.client.name, email: store.client.email, whatsapp: store.client.whatsapp },
      })
    }

    const link = await storeForToken(prisma, req.headers.get('authorization'))
    if (!link) return json({ erro: 'Token inválido ou loja desligada do Financio.' }, 401)
    const c = { prisma, storeId: link.storeId, actor: 'Financio (WhatsApp)' }
    const q = new URL(req.url).searchParams
    switch (route) {
      case 'GET resumo': return json(await api.summary(c))
      case 'GET produtos': return json(await api.listProducts(c, q))
      case 'POST produtos/mercado-livre': return json(await api.setOnMl(c, await body(req)))
      case 'GET produtos/:id': return json(await api.getProduct(c, id))
      case 'PATCH produtos/:id': return json(await api.patchProduct(c, id, await body(req)))
      case 'GET pedidos': return json(await api.listOrders(c, q))
      case 'POST pedidos/:id/fornecedor': return json(await api.sendToSupplier(c, id))
      case 'GET fornecedor': return json(await api.supplier(c))
      case 'PATCH configuracoes': return json(await api.patchSettings(c, await body(req)))
      case 'GET ml/anuncios': return json(await api.mlListings(c, q))
      case 'GET ml/anuncios/:id': return json(await api.mlListing(c, id))
      case 'PATCH ml/anuncios/:id': return json(await api.patchMlListing(c, id, await body(req)))
      case 'GET ml/perguntas': return json(await api.mlQuestions(c))
      case 'POST ml/perguntas/:id': return json(await api.answerQuestion(c, id, await body(req)))
      case 'GET eventos': return json(await api.events(c, q))
      case 'DELETE vinculo':
        await prisma.agentLink.delete({ where: { id: link.id } })
        await prisma.auditLog.create({ data: { actorType: 'SYSTEM', actorName: 'Financio', action: 'agent.unlink', summary: 'Financio desligado pelo WhatsApp', targetType: 'store', targetId: link.storeId } })
        return json({ ok: true })
      default:
        return json({ erro: `rota desconhecida: ${route}` }, 404)
    }
  } catch (e) {
    if (e instanceof api.AgentError) return json({ erro: e.message }, e.status)
    if (e instanceof ZodError) return json({ erro: 'Dados inválidos: ' + e.issues.map((i) => `${i.path.join('.') || 'corpo'}: ${i.message}`).join('; ') }, 400)
    if (e instanceof MlError) return json({ erro: e.message }, e.status === 429 ? 429 : 502)
    console.error(`[agente ${route}]`, (e as Error).message)
    return json({ erro: 'Erro interno na loja. Tente de novo em instantes.' }, 500)
  }
}

export const GET = handle
export const POST = handle
export const PATCH = handle
export const DELETE = handle
