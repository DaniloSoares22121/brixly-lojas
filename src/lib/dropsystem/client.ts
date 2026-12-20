// Cliente do Drop System (dropsystem.com.br). Não existe API oficial: o site é um app Lovable + Supabase e estas são as
// mesmas chamadas que o próprio site faz (mapeadas em financio-integracoes/dropsystem-mapeamento.md e já usadas em
// produção no Financio, services/emdia/anuncios.mjs, para ler o catálogo e as fotos).
//
//   Login ........ POST {SUPA}/auth/v1/token?grant_type=password  { email, password }  → access_token, user.id
//   Catálogo ..... GET  {SUPA}/rest/v1/product_categories?active=eq.true&level=eq.2   (produtos; level 1 = categorias)
//   Fotos privadas POST {SUPA}/storage/v1/object/sign/product-media { expiresIn, paths }  (galeria "pm:<caminho>")
//   Frete ........ POST {SUPA}/functions/v1/quote-shipping { zipcode, items:[{category_id, quantity}], declaredValue }
//   Pedido + Pix . POST {SUPA}/functions/v1/create-pix-payment { amount, idempotencyKey, payWith, orderDraft, payer }
//   Pedidos ...... GET  {SUPA}/rest/v1/orders?external_id=eq.order-<idempotencyKey>
//   Locais de arte GET  {SUPA}/rest/v1/artwork_placements?active=eq.true&select=id,name,price,category_ids&order=display_order
//   Estampa ...... POST {SUPA}/storage/v1/object/customization-stamps/<userId>/<chave>/<item>-<arte>.png  (PNG, x-upsert)
//
// Sem dependências do Next nem do banco: recebe um fetch para os testes.

export const DROP_SUPABASE = 'https://ycyrkaqkggpolfsekoqb.supabase.co'
// Chave pública (anon) do app: está no JavaScript do site dropsystem.com.br; sozinha não abre nada sem o login.
export const DROP_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InljeXJrYXFrZ2dwb2xmc2Vrb3FiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjcwMzc5MzIsImV4cCI6MjA4MjYxMzkzMn0.psvy1gzXwM2xy8FlBL4-7oCX6r0e8yAXEZSfhnhSpi8'

export type FetchLike = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string | Uint8Array; signal?: AbortSignal }) => Promise<{
  ok: boolean
  status: number
  text(): Promise<string>
  arrayBuffer(): Promise<ArrayBuffer>
}>

export class DropSystemError extends Error {
  constructor(message: string, public status = 0, public body?: unknown) {
    super(message)
    this.name = 'DropSystemError'
  }
}

/** Produto como vem do Drop System (só os campos que usamos; todos opcionais porque o fornecedor pode mudar). */
export interface DropProduct {
  id: string
  name?: string | null
  sku?: string | null
  price?: number | string | null
  platform_margin?: number | string | null
  product_kind?: string | null
  department?: string | null
  colors?: string[] | null
  sizes?: string[] | null
  material?: string | null
  description?: string | null
  detail_content?: string | null
  descricao?: string | null
  weight_grams?: number | null
  package_width?: number | null
  package_depth?: number | null
  package_height?: number | null
  cover_image_url?: string | null
  media_gallery?: { type?: string; url?: string }[] | null
  parent_id?: string | null
  level?: number | null
  stock?: number | null
  active?: boolean | null
}

export interface DropCategory { id: string; name?: string | null; parent_id?: string | null; level?: number | null; display_order?: number | null }

export const PRODUCT_FIELDS =
  'id,name,sku,price,platform_margin,product_kind,department,colors,sizes,material,description,detail_content,weight_grams,package_width,package_depth,package_height,cover_image_url,media_gallery,parent_id,level'

export interface CreateOrderInput {
  amountCents: number
  idempotencyKey: string
  orderDraft: Record<string, unknown>
  payer: { name: string; email: string; document: string }
  payWith?: 'pix' | 'wallet'
}

export interface CreatedSupplierOrder {
  orderId: string | null
  orderNumber: string | null
  pixCode: string | null
  paidWithWallet: boolean
  raw: unknown
}

export class DropSystemClient {
  private token: string | null = null
  private tokenUntil = 0
  userId: string | null = null
  userEmail: string | null = null
  private fetchImpl: FetchLike

  constructor(private opts: { email: string; password: string; fetch?: FetchLike; timeoutMs?: number }) {
    this.fetchImpl = opts.fetch ?? (globalThis.fetch as unknown as FetchLike)
  }

  private async raw(path: string, init: { method?: string; headers?: Record<string, string>; body?: unknown }) {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), this.opts.timeoutMs ?? 30_000)
    try {
      return await this.fetchImpl(`${DROP_SUPABASE}${path}`, {
        method: init.method || 'GET',
        headers: { apikey: DROP_ANON_KEY, 'content-type': 'application/json', ...(init.headers || {}) },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: ctrl.signal,
      })
    } catch (e) {
      throw new DropSystemError(`Não foi possível falar com o Drop System: ${(e as Error).message}`)
    } finally {
      clearTimeout(timer)
    }
  }

  private static async json(res: { text(): Promise<string> }) {
    const t = await res.text()
    try {
      return t ? JSON.parse(t) : null
    } catch {
      return t
    }
  }

  /** Faz login (e-mail e senha da conta de revendedor). Lança erro claro se recusar. */
  async login() {
    const res = await this.raw('/auth/v1/token?grant_type=password', { method: 'POST', body: { email: this.opts.email, password: this.opts.password } })
    const d = (await DropSystemClient.json(res)) as { access_token?: string; expires_in?: number; user?: { id?: string; email?: string } } | null
    if (!res.ok || !d?.access_token) {
      if (res.status === 400 || res.status === 401) throw new DropSystemError('E-mail ou senha do Drop System incorretos.', res.status)
      throw new DropSystemError(`O Drop System não aceitou o login (HTTP ${res.status}).`, res.status, d)
    }
    this.token = d.access_token
    this.tokenUntil = Date.now() + (Number(d.expires_in) || 3600) * 1000
    this.userId = d.user?.id ?? null
    this.userEmail = d.user?.email ?? null
    return { userId: this.userId, email: this.userEmail }
  }

  private async auth() {
    if (!this.token || this.tokenUntil < Date.now() + 60_000) await this.login()
    return { authorization: `Bearer ${this.token}` }
  }

  async request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
    const res = await this.raw(path, { method, body, headers: await this.auth() })
    const d = await DropSystemClient.json(res)
    if (!res.ok) {
      const msg = (d as { message?: string; error?: string } | null)?.message || (d as { error?: string } | null)?.error
      throw new DropSystemError(`Drop System respondeu HTTP ${res.status}${msg ? `: ${msg}` : ''}`, res.status, d)
    }
    return d as T
  }

  listProducts() {
    return this.request<DropProduct[]>(`/rest/v1/product_categories?active=eq.true&level=eq.2&select=${PRODUCT_FIELDS}&order=display_order`)
  }

  listCategories() {
    return this.request<DropCategory[]>(`/rest/v1/product_categories?active=eq.true&level=eq.1&select=id,name,parent_id,level,display_order&order=display_order`)
  }

  /** Preço ATUAL (centavos) dos produtos ativos, lido na hora de enviar o pedido (o Drop System recusa preço velho). */
  async currentPrices(ids: string[]): Promise<Map<string, { priceCents: number; name: string | null }>> {
    const out = new Map<string, { priceCents: number; name: string | null }>()
    const uniq = [...new Set(ids)].filter((id) => /^[0-9a-f-]{8,40}$/i.test(id))
    if (!uniq.length) return out
    const rows = await this.request<{ id: string; name?: string | null; price?: number | string | null }[]>(
      `/rest/v1/product_categories?active=eq.true&id=in.(${uniq.join(',')})&select=id,name,price`,
    )
    for (const r of rows) if (r.price != null && Number.isFinite(Number(r.price))) out.set(r.id, { priceCents: Math.round(Number(r.price) * 100), name: r.name ?? null })
    return out
  }

  /** Links assinados (1 h) das fotos da galeria privada. */
  async signMedia(paths: string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>()
    if (!paths.length) return out
    const r = await this.request<{ path?: string; signedURL?: string; signedUrl?: string }[]>('/storage/v1/object/sign/product-media', 'POST', { expiresIn: 3600, paths })
    r.forEach((a, i) => {
      const s = a.signedURL || a.signedUrl
      if (s) out.set(a.path || paths[i], `${DROP_SUPABASE}/storage/v1${s}`)
    })
    return out
  }

  async download(url: string): Promise<Buffer> {
    const res = await this.fetchImpl(url)
    if (!res.ok) throw new DropSystemError(`foto HTTP ${res.status}`, res.status)
    return Buffer.from(await res.arrayBuffer())
  }

  /** Cotação de frete do Drop System para o CEP do cliente. `reason` vem quando não dá (ex.: "CEP de destino não encontrado"). */
  quoteShipping(input: { zipcode: string; items: { category_id: string; quantity: number }[]; declaredValue: number }) {
    return this.request<{ available?: boolean; reason?: string; price?: number; etaDays?: number; carrier?: string; service?: string }>('/functions/v1/quote-shipping', 'POST', input)
  }

  /**
   * Saldo da carteira do revendedor, em reais. O site chama rpc/get_wallet_balance com o id do PERFIL
   * (profiles.id, diferente do id do login), como na tela /carteira.
   */
  async walletBalance(): Promise<number> {
    await this.auth()
    const prof = await this.request<{ id: string }[]>(`/rest/v1/profiles?user_id=eq.${encodeURIComponent(this.userId || '')}&select=id&limit=1`)
    if (!prof[0]?.id) throw new DropSystemError('Perfil de revendedor não encontrado no Drop System.')
    const v = await this.request<number | string | null>('/rest/v1/rpc/get_wallet_balance', 'POST', { p_reseller_id: prof[0].id })
    const n = Number(v ?? 0)
    if (!Number.isFinite(n)) throw new DropSystemError('Saldo da carteira veio em formato inesperado.')
    return n
  }

  /**
   * Cria o pedido no Drop System (o pedido não duplica: external_id = order-<idempotencyKey>).
   * payWith 'pix' devolve o Pix para pagar; 'wallet' desconta do saldo da carteira (resposta com paidWithWallet).
   */
  async createOrder(input: CreateOrderInput): Promise<CreatedSupplierOrder> {
    const r = await this.request<Record<string, unknown>>('/functions/v1/create-pix-payment', 'POST', {
      amount: input.amountCents,
      idempotencyKey: input.idempotencyKey,
      payWith: input.payWith ?? 'pix',
      orderDraft: input.orderDraft,
      payer: input.payer,
    })
    return parseCreatedOrder(r)
  }

  /** Locais de impressão ativos (preço em centavos). categoryIds vazio = vale para todas as peças. */
  async artworkPlacements(): Promise<ArtworkPlacement[]> {
    const rows = await this.request<{ id: string; name?: string | null; price?: number | string | null; category_ids?: string[] | null }[]>(
      '/rest/v1/artwork_placements?active=eq.true&select=id,name,price,category_ids&order=display_order',
    )
    return rows.map((r) => ({ id: String(r.id), name: String(r.name || 'Local'), priceCents: Math.round(Number(r.price || 0) * 100), categoryIds: (r.category_ids || []).map(String) }))
  }

  /** A peça aceita estampa? E a linhagem dela (a peça e os pais via parent_id, até 5 níveis), para filtrar os locais. */
  async artInfo(productId: string): Promise<{ acceptsArt: boolean; ancestors: string[] }> {
    const ancestors: string[] = []
    let acceptsArt = false
    let id: string | null = productId
    for (let level = 0; id && level < 6; level++) {
      if (!/^[0-9a-f-]{8,40}$/i.test(id)) break
      const rows: { id: string; parent_id?: string | null; product_kind?: string | null; accepts_custom_art?: boolean | null }[] = await this.request(
        `/rest/v1/product_categories?id=eq.${id}&select=id,parent_id,product_kind,accepts_custom_art&limit=1`,
      )
      const r = rows[0]
      if (!r) break
      if (level === 0) acceptsArt = r.product_kind === 'customizable' && r.accepts_custom_art !== false
      ancestors.push(String(r.id))
      id = r.parent_id ? String(r.parent_id) : null
    }
    return { acceptsArt, ancestors }
  }

  /** Sobe o PNG da estampa no armazenamento do Drop System (upsert: reenviar o mesmo caminho não duplica). */
  async uploadStamp(path: string, png: Uint8Array): Promise<void> {
    const auth = await this.auth()
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), this.opts.timeoutMs ?? 60_000)
    let res
    try {
      res = await this.fetchImpl(`${DROP_SUPABASE}/storage/v1/object/customization-stamps/${path.split('/').map(encodeURIComponent).join('/')}`, {
        method: 'POST', headers: { apikey: DROP_ANON_KEY, ...auth, 'content-type': 'image/png', 'x-upsert': 'true', 'cache-control': '3600' }, body: png, signal: ctrl.signal,
      })
    } catch (e) {
      throw new DropSystemError(`Não foi possível enviar a estampa ao Drop System: ${(e as Error).message}`)
    } finally {
      clearTimeout(timer)
    }
    if (!res.ok) throw new DropSystemError(`O Drop System recusou a estampa (HTTP ${res.status}).`, res.status)
  }

  /** Sobe a etiqueta do marketplace (PDF) no armazenamento do Drop System; devolve o caminho que vai no pedido. */
  async uploadLabel(key: string, pdf: Uint8Array): Promise<string> {
    const auth = await this.auth()
    const path = `${this.userId}/${key}.pdf`
    let res
    try {
      res = await this.fetchImpl(`${DROP_SUPABASE}/storage/v1/object/shipping-labels/${path.split('/').map(encodeURIComponent).join('/')}`, {
        method: 'POST', headers: { apikey: DROP_ANON_KEY, ...auth, 'content-type': 'application/pdf', 'x-upsert': 'true' }, body: pdf, signal: AbortSignal.timeout(60_000),
      })
    } catch (e) {
      throw new DropSystemError(`Não foi possível enviar a etiqueta ao Drop System: ${(e as Error).message}`)
    }
    if (!res.ok) throw new DropSystemError(`O Drop System recusou a etiqueta (HTTP ${res.status}).`, res.status)
    return path
  }

  /** Anexa a etiqueta a um pedido já pago que estava esperando por ela (o botão "Anexar etiqueta" do site). */
  async attachLabel(orderId: string, path: string) {
    await this.request<unknown>('/rest/v1/rpc/reseller_attach_order_label', 'POST', { p_order_id: orderId, p_path: path })
  }

  /** Pedido no Drop System pela chave de idempotência (status, pagamento e rastreio). */
  async findOrder(idempotencyKey: string) {
    const rows = await this.request<SupplierOrderRow[]>(
      `/rest/v1/orders?external_id=eq.${encodeURIComponent(`order-${idempotencyKey}`)}&select=id,order_number,status,payment_status,tracking_code,total_value,created_at&limit=1`,
    )
    return rows[0] ?? null
  }
}

export interface ArtworkPlacement { id: string; name: string; priceCents: number; categoryIds: string[] }

/** Locais que valem para a peça: lista vazia = todos; senão algum ancestral da peça (ela ou um pai) na lista. */
export function placementsForProduct(placements: ArtworkPlacement[], ancestors: string[]): ArtworkPlacement[] {
  const set = new Set(ancestors)
  return placements.filter((p) => !p.categoryIds.length || p.categoryIds.some((c) => set.has(c)))
}

/** Tamanho do local em cm a partir do nome ("Peito 24x30" → 24 × 30). null se o nome não traz. */
export function placementSizeCm(name: string): { w: number; h: number } | null {
  const m = name.match(/(\d+(?:[.,]\d+)?)\s*[xX×]\s*(\d+(?:[.,]\d+)?)/)
  if (!m) return null
  const w = Number(m[1].replace(',', '.')), h = Number(m[2].replace(',', '.'))
  return w > 0 && h > 0 ? { w, h } : null
}

export interface SupplierOrderRow { id: string; order_number?: string | number | null; status?: string | null; payment_status?: string | null; tracking_code?: string | null; total_value?: number | null }

/** A resposta do create-pix-payment não é documentada: procura os campos pelos nomes que o site usa. */
export function parseCreatedOrder(r: unknown): CreatedSupplierOrder {
  const o = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>
  const nested = (k: string) => (o[k] && typeof o[k] === 'object' ? (o[k] as Record<string, unknown>) : {})
  const order = { ...nested('order'), ...nested('data') }
  const payment = { ...nested('payment'), ...nested('pix') }
  const str = (...v: unknown[]) => {
    for (const x of v) if ((typeof x === 'string' && x) || typeof x === 'number') return String(x)
    return null
  }
  return {
    orderId: str(o.order_id, o.orderId, order.id, order.order_id),
    orderNumber: str(o.order_number, o.orderNumber, order.order_number),
    pixCode: str(o.pix_code, o.pixCode, o.qr_code, o.copy_paste, payment.pix_code, payment.qr_code, payment.code, payment.copy_paste),
    paidWithWallet: o.paidWithWallet === true || o.paid_with_wallet === true,
    raw: r,
  }
}
