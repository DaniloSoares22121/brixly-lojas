// API do Mercado Livre em nome do lojista (OAuth authorization_code + PKCE). Sem dependências do Next (roda no worker).
//
//  - Um app só (ML_CLIENT_ID/ML_CLIENT_SECRET) e muitos vendedores: cada loja guarda os próprios tokens, cifrados.
//  - O access token dura ~6 h; o refresh token é de USO ÚNICO (cada renovação devolve outro). Por isso só mlAccessToken()
//    renova, com a linha da conexão travada: site e worker nunca renovam ao mesmo tempo.
//  - Nunca coloca corpo de erro do OAuth em mensagem ou log: pode ecoar token.
import { createHash, randomBytes } from 'node:crypto'
import type { PrismaClient } from '@prisma/client'
import { decrypt, encrypt } from '../crypto'
import type { MlItem } from './mapping'
import type { MlCategoryAttr, MlChart } from './publish-plan'

export interface MlCategoryGuess { domain_id?: string; domain_name?: string; category_id: string; category_name?: string }

export type MlFetch = typeof fetch

export interface MlOrderRaw {
  id: number | string
  status?: string
  date_created?: string
  date_closed?: string
  total_amount?: number
  pack_id?: number | string | null
  buyer?: { id?: number; nickname?: string; first_name?: string; last_name?: string }
  shipping?: { id?: number | string | null }
  order_items?: { item?: { id?: string; title?: string; seller_sku?: string | null; seller_custom_field?: string | null; variation_id?: number | string | null }; quantity?: number; unit_price?: number }[]
}

export interface MlShipment { id: number | string; status?: string; substatus?: string | null; logistic_type?: string; logistic?: { type?: string } }

export interface MlQuestion { id: number | string; item_id?: string; text?: string; status?: string; date_created?: string; from?: { id?: number } }

export class MlError extends Error {
  constructor(message: string, public status = 0, public reconnect = false, public causes: MlCause[] = []) { super(message) }
}

/** Motivo de recusa que a API de anúncios devolve (texto do próprio ML, sem dado sensível). */
export interface MlCause { code: string; message: string; type?: string }

/** Os motivos de erro (não os avisos) de uma resposta 4xx da API de anúncios. */
export function causesOf(body: unknown): MlCause[] {
  const b = (body || {}) as { cause?: unknown; message?: unknown; error?: unknown }
  const list = Array.isArray(b.cause) ? b.cause as { code?: unknown; message?: unknown; type?: unknown }[] : []
  const out: MlCause[] = list.filter((c) => c && c.type !== 'warning' && (c.message || c.code)).map((c) => ({ code: String(c.code ?? ''), message: String(c.message ?? '').slice(0, 300), type: c.type ? String(c.type) : undefined }))
  if (!out.length && (b.message || b.error)) out.push({ code: String(b.error ?? ''), message: String(b.message ?? '').slice(0, 300) })
  return out.slice(0, 5)
}

const RECONNECT = 'O Mercado Livre encerrou a autorização. Conecte a conta de novo.'

export function mlConfig() {
  const clientId = process.env.ML_CLIENT_ID?.trim(), clientSecret = process.env.ML_CLIENT_SECRET?.trim()
  return {
    ready: !!clientId && !!clientSecret, clientId: clientId || '', clientSecret: clientSecret || '',
    // Trocáveis só para testar contra um servidor simulado.
    api: (process.env.ML_API_URL || 'https://api.mercadolibre.com').replace(/\/$/, ''),
    auth: (process.env.ML_AUTH_URL || 'https://auth.mercadolivre.com.br').replace(/\/$/, ''),
  }
}

// ---------- OAuth ----------

export function newOAuthRequest(redirectUri: string) {
  const c = mlConfig()
  const state = randomBytes(24).toString('base64url'), verifier = randomBytes(48).toString('base64url')
  const q = new URLSearchParams({
    response_type: 'code', client_id: c.clientId, redirect_uri: redirectUri, state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
  })
  return { state, verifier, url: `${c.auth}/authorization?${q}` }
}

export interface MlTokens { accessToken: string; refreshToken: string; userId: string; expiresAt: Date }

async function tokenRequest(fields: Record<string, string>, f: MlFetch): Promise<MlTokens> {
  const c = mlConfig()
  if (!c.ready) throw new MlError('A integração com o Mercado Livre não está configurada no servidor.')
  let r: Response
  try {
    r = await f(`${c.api}/oauth/token`, {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams({ client_id: c.clientId, client_secret: c.clientSecret, ...fields }).toString(), signal: AbortSignal.timeout(20_000),
    })
  } catch {
    throw new MlError('Não consegui falar com o Mercado Livre agora.')
  }
  const d = (await r.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; user_id?: number | string; expires_in?: number; error?: string }
  if (!r.ok || !d.access_token) {
    const dead = d.error === 'invalid_grant'
    const operator = d.error === 'invalid_operator_user_id'
    throw new MlError(operator ? 'Entre com a conta principal do Mercado Livre (login de colaborador não pode autorizar).' : dead ? RECONNECT : `O Mercado Livre recusou a autorização (${r.status}).`, r.status, dead)
  }
  if (!d.refresh_token) throw new MlError('O app do Mercado Livre está sem a permissão de acesso offline.')
  return { accessToken: d.access_token, refreshToken: d.refresh_token, userId: String(d.user_id ?? ''), expiresAt: new Date(Date.now() + (Number(d.expires_in) || 21_600) * 1000) }
}

export const exchangeCode = (code: string, verifier: string, redirectUri: string, f: MlFetch = fetch) =>
  tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: verifier }, f)

/** Access token válido da loja; renova se faltar menos de 10 min. */
export async function mlAccessToken(prisma: PrismaClient, storeId: string, f: MlFetch = fetch): Promise<string> {
  const fresh = (d: Date) => d.getTime() - Date.now() > 10 * 60_000
  const c = await prisma.mlConnection.findUnique({ where: { storeId } })
  if (!c) throw new MlError('Mercado Livre não conectado.')
  if (c.status === 'ERROR') throw new MlError(RECONNECT, 0, true)
  if (fresh(c.expiresAt)) return decrypt(c.accessTokenEnc)
  try {
    return await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "MlConnection" WHERE id = ${c.id} FOR UPDATE`
      const now = await tx.mlConnection.findUniqueOrThrow({ where: { id: c.id } })
      if (fresh(now.expiresAt)) return decrypt(now.accessTokenEnc)
      const t = await tokenRequest({ grant_type: 'refresh_token', refresh_token: decrypt(now.refreshTokenEnc) }, f)
      await tx.mlConnection.update({ where: { id: c.id }, data: { accessTokenEnc: encrypt(t.accessToken), refreshTokenEnc: encrypt(t.refreshToken), expiresAt: t.expiresAt } })
      return t.accessToken
    }, { timeout: 30_000, maxWait: 10_000 })
  } catch (e) {
    if (e instanceof MlError && e.reconnect) await prisma.mlConnection.updateMany({ where: { id: c.id }, data: { status: 'ERROR', lastSyncOk: false, lastSyncError: e.message } })
    throw e
  }
}

// ---------- API ----------

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export class MlClient {
  constructor(private token: () => Promise<string>, private f: MlFetch = fetch) {}

  private async call<T>(path: string, init: { method?: string; body?: unknown; form?: FormData } = {}): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      let r: Response
      try {
        r = await this.f(mlConfig().api + path, {
          method: init.method || 'GET',
          headers: { authorization: `Bearer ${await this.token()}`, accept: 'application/json', ...(init.body ? { 'content-type': 'application/json' } : {}) },
          body: init.form ?? (init.body ? JSON.stringify(init.body) : undefined), signal: AbortSignal.timeout(init.form ? 60_000 : 30_000),
        })
      } catch (e) {
        if (e instanceof MlError) throw e
        throw new MlError('Não consegui falar com o Mercado Livre agora.')
      }
      if (r.ok) return (r.status === 204 ? {} : await r.json().catch(() => ({}))) as T
      if ((r.status === 429 || r.status >= 500) && attempt < 4) { await sleep(attempt * 1500); continue }
      if (r.status === 429) throw new MlError('O Mercado Livre pediu para esperar (muitas consultas). Tentamos de novo em alguns minutos.', 429)
      const causes = r.status >= 400 && r.status < 500 ? causesOf(await r.json().catch(() => null)) : []
      const why = causes.map((c) => c.message || c.code).filter(Boolean).join(' · ')
      throw new MlError(why ? `O Mercado Livre recusou: ${why}` : `O Mercado Livre respondeu ${r.status}.`, r.status, false, causes)
    }
  }

  me() { return this.call<{ id: number; nickname?: string; tags?: string[] }>('/users/me') }

  /** Todos os anúncios ativos (scan: sem o limite de 1000 da busca comum). */
  async activeItemIds(userId: string): Promise<string[]> {
    const ids = new Set<string>()
    let scroll = ''
    for (let i = 0; i < 1000; i++) {
      const q = new URLSearchParams({ search_type: 'scan', status: 'active', limit: '100', ...(scroll ? { scroll_id: scroll } : {}) })
      const r = await this.call<{ results?: string[]; scroll_id?: string }>(`/users/${encodeURIComponent(userId)}/items/search?${q}`)
      if (!r.results?.length) break
      for (const id of r.results) ids.add(id)
      if (!r.scroll_id) break
      scroll = r.scroll_id
    }
    return [...ids]
  }

  /** Anúncios em lotes de 20. `missing` = o ML disse que não existe mais (404); outros erros não entram em nenhum dos dois. */
  async items(ids: string[]): Promise<{ found: MlItem[]; missing: string[] }> {
    const found: MlItem[] = [], missing: string[] = []
    for (let i = 0; i < ids.length; i += 20) {
      const lot = ids.slice(i, i + 20)
      const rows = await this.call<{ code: number; body: MlItem }[]>(`/items?ids=${lot.join(',')}&include_attributes=all`)
      rows.forEach((r, k) => { if (r.code === 200) found.push(r.body); else if (r.code === 404) missing.push(r.body?.id || lot[k]) })
    }
    return { found, missing }
  }

  item(id: string) { return this.call<MlItem>(`/items/${encodeURIComponent(id)}?include_attributes=all`) }

  async description(id: string): Promise<string> {
    try {
      return (await this.call<{ plain_text?: string }>(`/items/${encodeURIComponent(id)}/description`)).plain_text || ''
    } catch (e) {
      if (e instanceof MlError && e.status === 404) return ''
      throw e
    }
  }

  async categoryName(id: string) { return (await this.call<{ name?: string }>(`/categories/${encodeURIComponent(id)}`)).name || null }

  /** Estoque. Em anúncio com variações vão TODOS os ids: a variação que fica de fora do PUT é apagada pelo ML. */
  setStock(item: MlItem, qty: Map<string, number>) {
    const body = item.variations?.length
      ? { variations: item.variations.map((v) => (qty.has(String(v.id)) ? { id: v.id, available_quantity: qty.get(String(v.id)) } : { id: v.id })) }
      : { available_quantity: qty.get('') }
    return this.call<unknown>(`/items/${encodeURIComponent(item.id)}`, { method: 'PUT', body })
  }

  // ----- Publicar -----

  /** Categorias que o ML sugere para um título (a primeira é a mais provável). */
  async predictCategories(q: string): Promise<MlCategoryGuess[]> {
    const r = await this.call<MlCategoryGuess[]>(`/sites/MLB/domain_discovery/search?limit=6&q=${encodeURIComponent(q.slice(0, 120))}`)
    return (Array.isArray(r) ? r : []).filter((x) => x.category_id)
  }

  category(id: string) { return this.call<{ id: string; name?: string; settings?: { max_title_length?: number; max_pictures_per_item?: number } }>(`/categories/${encodeURIComponent(id)}`) }

  categoryAttributes(id: string) { return this.call<MlCategoryAttr[]>(`/categories/${encodeURIComponent(id)}/attributes`) }

  /** Foto em JPEG; o ML devolve o id que vai no anúncio. */
  async uploadPicture(jpeg: Buffer): Promise<string> {
    const form = new FormData()
    form.append('file', new Blob([new Uint8Array(jpeg)], { type: 'image/jpeg' }), 'foto.jpg')
    const r = await this.call<{ id?: string }>('/pictures/items/upload', { method: 'POST', form })
    if (!r.id) throw new MlError('O Mercado Livre não aceitou a foto.')
    return r.id
  }

  createItem(body: unknown) { return this.call<MlItem>('/items', { method: 'POST', body }) }

  updateItem(id: string, body: unknown) { return this.call<MlItem>(`/items/${encodeURIComponent(id)}`, { method: 'PUT', body }) }

  async setDescription(id: string, text: string, isNew: boolean) {
    await this.call<unknown>(`/items/${encodeURIComponent(id)}/description${isNew ? '' : '?api_version=2'}`, { method: isNew ? 'POST' : 'PUT', body: { plain_text: text } })
  }

  /** Tabelas de medidas (moda) que servem para o domínio, gênero e marca. */
  async searchCharts(body: unknown): Promise<MlChart[]> {
    return (await this.call<{ charts?: MlChart[] }>('/catalog/charts/search', { method: 'POST', body })).charts || []
  }

  chart(id: string) { return this.call<MlChart>(`/catalog/charts/${encodeURIComponent(id)}`) }

  // ----- Vendas, envios, perguntas -----

  /** Vendas da conta desde uma data (mais novas primeiro), até `max`. */
  async orders(sellerId: string, from: Date, max = 200): Promise<MlOrderRaw[]> {
    const out: MlOrderRaw[] = []
    for (let offset = 0; offset < max; offset += 50) {
      const q = new URLSearchParams({ seller: sellerId, sort: 'date_desc', limit: '50', offset: String(offset), 'order.date_created.from': from.toISOString().replace('Z', '-00:00') })
      const r = await this.call<{ results?: MlOrderRaw[]; paging?: { total?: number } }>(`/orders/search?${q}`)
      out.push(...(r.results || []))
      if (!r.results?.length || out.length >= (r.paging?.total ?? 0)) break
    }
    return out
  }

  order(id: string) { return this.call<MlOrderRaw>(`/orders/${encodeURIComponent(id)}`) }

  shipment(id: string) { return this.call<MlShipment>(`/shipments/${encodeURIComponent(id)}`) }

  /** Etiqueta do envio em PDF (só sai quando o envio está pronto para despachar). */
  async shipmentLabel(id: string): Promise<Buffer> {
    const r = await this.f(`${mlConfig().api}/shipment_labels?shipment_ids=${encodeURIComponent(id)}&response_type=pdf`, {
      headers: { authorization: `Bearer ${await this.token()}` }, signal: AbortSignal.timeout(30_000),
    })
    if (!r.ok) throw new MlError(`A etiqueta do Mercado Livre não saiu (${r.status}).`, r.status)
    return Buffer.from(await r.arrayBuffer())
  }

  /** Perguntas sem resposta nos anúncios da conta. */
  async unansweredQuestions(sellerId: string, limit = 50) {
    const r = await this.call<{ questions?: MlQuestion[] }>(`/questions/search?seller_id=${encodeURIComponent(sellerId)}&status=UNANSWERED&sort_fields=date_created&sort_types=DESC&limit=${limit}&api_version=4`)
    return r.questions || []
  }

  question(id: string) { return this.call<MlQuestion>(`/questions/${encodeURIComponent(id)}?api_version=4`) }

  answer(questionId: string, text: string) { return this.call<unknown>('/answers', { method: 'POST', body: { question_id: Number(questionId), text } }) }

  /** Visitas de cada anúncio nos últimos `days` dias (ids em lotes de 50). */
  async visits(ids: string[], days = 30): Promise<Map<string, number>> {
    const out = new Map<string, number>()
    for (let i = 0; i < ids.length; i += 50) {
      const lot = ids.slice(i, i + 50)
      const r = await this.call<{ item_id?: string; total_visits?: number }[] | Record<string, number>>(`/items/visits?ids=${lot.join(',')}&date_from=${new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10)}&date_to=${new Date().toISOString().slice(0, 10)}`)
      if (Array.isArray(r)) for (const v of r) { if (v.item_id) out.set(v.item_id, Number(v.total_visits) || 0) }
      else for (const [k, v] of Object.entries(r || {})) out.set(k, Number(v) || 0)
    }
    return out
  }

  /** Baixa foto do anúncio: só dos servidores de imagem do Mercado Livre. */
  async picture(url: string): Promise<Buffer> {
    const u = new URL(url)
    const local = !!process.env.ML_API_URL && u.origin === new URL(mlConfig().api).origin
    if (!local && !(u.protocol === 'https:' && /(^|\.)mlstatic\.com$/.test(u.hostname))) throw new MlError('Endereço de foto inesperado.')
    const r = await this.f(url, { signal: AbortSignal.timeout(30_000), redirect: 'error' })
    if (!r.ok) throw new MlError(`Foto respondeu ${r.status}.`, r.status)
    return Buffer.from(await r.arrayBuffer())
  }
}

export const mlClientFor = (prisma: PrismaClient, storeId: string, f: MlFetch = fetch) => new MlClient(() => mlAccessToken(prisma, storeId, f), f)
