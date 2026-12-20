// Produto da loja → anúncio do Mercado Livre (funções puras, testadas). Quem chama a API é o publish.ts.
//
// Dois jeitos de anunciar, conforme a categoria/conta:
//  - clássico: um anúncio com `title` e as opções em `variations[]`
//  - User Products ("preço por variação"): um anúncio por opção, todos com o mesmo `family_name` e sem `title`
//    (o ML recusa `title` junto com `family_name`).
import { createHash } from 'node:crypto'

export interface MlValue { id: string; name: string }
export interface MlCategoryAttr {
  id: string; name: string; value_type?: string; values?: MlValue[]; allowed_units?: MlValue[]; hint?: string
  /** a API manda objeto ({ required: true }); aceita lista também */
  tags?: Record<string, boolean> | string[]
}
export interface MlChart { id: string | number; names?: Record<string, string>; type?: string; rows?: { id: string | number; attributes?: { id: string; values?: { id?: string; name?: string }[] }[] }[] }

export type Answer = { id?: string; name: string }
export type Answers = Record<string, Answer>
export interface MissingField { id: string; name: string; kind: 'select' | 'text' | 'number_unit' | 'chart' | 'category'; values?: MlValue[]; units?: string[]; hint?: string }
export interface ItemAttr { id: string; value_id?: string; value_name?: string }

/** Uma opção vendável da loja: o produto sem opções, ou cada opção ativa. */
export interface PubUnit { variantId: string | null; sku: string | null; color: string | null; size: string | null; name: string | null; priceCents: number; qty: number; tracked: boolean }

export const hasTag = (a: MlCategoryAttr, t: string) => (Array.isArray(a.tags) ? a.tags.includes(t) : !!a.tags?.[t])
const isRequired = (a: MlCategoryAttr) => (hasTag(a, 'required') || hasTag(a, 'catalog_required')) && !hasTag(a, 'read_only')

/** Preço no ML = preço da loja + acréscimo, em reais. */
export const mlPrice = (cents: number, pct: number) => Math.round((cents * (100 + pct)) / 100) / 100
export const cut = (s: string, n: number) => (s.length <= n ? s : s.slice(0, n).replace(/\s+\S*$/, '') || s.slice(0, n)).trim()
const same = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase()

export function unitsFor(
  p: { sku: string | null; priceCents: number; stock: number | null; variants: { id: string; name: string; color: string | null; size: string | null; sku: string | null; priceCents: number | null; stock: number | null; active: boolean }[] },
  noStockQty: number,
): PubUnit[] {
  const qty = (s: number | null) => (s == null ? noStockQty : Math.max(0, s))
  if (!p.variants.length) return [{ variantId: null, sku: p.sku, color: null, size: null, name: null, priceCents: p.priceCents, qty: qty(p.stock), tracked: p.stock != null }]
  return p.variants.filter((v) => v.active).map((v) => ({
    variantId: v.id, sku: v.sku, color: v.color, size: v.size, name: v.name, priceCents: v.priceCents ?? p.priceCents, qty: qty(v.stock), tracked: v.stock != null,
  }))
}

/** Atributos que a publicação preenche sozinha (não pergunta ao lojista). */
const AUTO = new Set(['BRAND', 'MODEL', 'GTIN', 'EMPTY_GTIN_REASON', 'SELLER_SKU', 'COLOR', 'SIZE', 'SIZE_GRID_ID', 'SIZE_GRID_ROW_ID', 'ITEM_CONDITION'])
const YES_NO: MlValue[] = [{ id: '242085', name: 'Sim' }, { id: '242084', name: 'Não' }]

function fieldOf(a: MlCategoryAttr): MissingField {
  const vt = a.value_type || 'string'
  if (vt === 'boolean') return { id: a.id, name: a.name, kind: 'select', values: a.values?.length ? a.values : YES_NO, hint: a.hint }
  if (vt === 'list') return { id: a.id, name: a.name, kind: 'select', values: a.values || [], hint: a.hint }
  if (vt === 'number_unit') return { id: a.id, name: a.name, kind: 'number_unit', units: (a.allowed_units || []).map((u) => u.name || u.id), hint: a.hint }
  return { id: a.id, name: a.name, kind: 'text', values: a.values?.length ? a.values : undefined, hint: a.hint }
}

/** Tudo da ficha técnica que o lojista pode precisar responder nesta categoria (respondido ou não). */
export function askableFields(attrs: MlCategoryAttr[], units: PubUnit[]): MissingField[] {
  const out: MissingField[] = []
  for (const a of attrs) {
    if (!isRequired(a)) continue
    if (a.id === 'COLOR' || a.id === 'SIZE') {
      // Só pergunta se alguma opção não tem: aí a resposta vale para o produto todo.
      if (units.some((u) => !(a.id === 'COLOR' ? u.color : u.size))) out.push(fieldOf(a))
      continue
    }
    if (!AUTO.has(a.id)) out.push(fieldOf(a))
  }
  return out
}

export function buildAttributes(attrs: MlCategoryAttr[], ctx: { brand: string; model: string; answers: Answers; units: PubUnit[] }) {
  const byId = new Map(attrs.map((a) => [a.id, a]))
  const common: ItemAttr[] = []
  const put = (id: string, a: Answer) => { if (!common.some((x) => x.id === id)) common.push(a.id ? { id, value_id: a.id, value_name: a.name } : { id, value_name: a.name }) }
  const pick = (a: MlCategoryAttr | undefined, re: RegExp) => a?.values?.find((v) => re.test(v.name)) ?? a?.values?.[0]

  if (byId.has('BRAND')) put('BRAND', ctx.answers.BRAND ?? { name: cut(ctx.brand, 60) })
  if (byId.has('MODEL')) put('MODEL', ctx.answers.MODEL ?? { name: cut(ctx.model, 60) })
  if (ctx.answers.GTIN?.name) put('GTIN', ctx.answers.GTIN)
  else if (byId.has('EMPTY_GTIN_REASON')) {
    const v = ctx.answers.EMPTY_GTIN_REASON ?? pick(byId.get('EMPTY_GTIN_REASON'), /n[ãa]o (tem|possui)|sem c[óo]digo|does not have|no tiene/i)
    if (v) put('EMPTY_GTIN_REASON', v)
  }
  if (byId.has('ITEM_CONDITION')) { const v = pick(byId.get('ITEM_CONDITION'), /^(novo|new|nuevo)$/i); if (v) put('ITEM_CONDITION', v) }

  const fields = askableFields(attrs, ctx.units)
  const missing = fields.filter((f) => !ctx.answers[f.id]?.name?.trim())
  // Respostas da ficha (obrigatórias ou não) que existem nesta categoria.
  for (const [id, a] of Object.entries(ctx.answers)) {
    if (!a?.name?.trim() || !byId.has(id) || AUTO.has(id)) continue
    put(id, a)
  }
  return {
    common, missing,
    usesColor: byId.has('COLOR') && (ctx.units.some((u) => u.color) || !!ctx.answers.COLOR),
    usesSize: byId.has('SIZE') && (ctx.units.some((u) => u.size) || !!ctx.answers.SIZE),
    needsChart: byId.has('SIZE_GRID_ID'),
  }
}

/** Tabela de medidas que tem linha para todos os tamanhos. Devolve a linha de cada tamanho (com o nome do jeito que está na tabela). */
export function pickChart(charts: MlChart[], sizes: string[]) {
  const want = [...new Set(sizes.filter(Boolean))]
  if (!want.length) return null
  for (const c of charts) {
    const rows = new Map<string, { rowId: string; size: string }>()
    for (const r of c.rows || []) {
      const attrs = r.attributes || []
      const sizeAttr = attrs.find((a) => a.id === 'SIZE') ?? attrs.find((a) => a.values?.some((v) => want.some((w) => same(v.name, w))))
      for (const v of sizeAttr?.values || []) if (v.name) rows.set(v.name.trim().toLowerCase(), { rowId: String(r.id), size: v.name.trim() })
    }
    if (want.every((w) => rows.has(w.trim().toLowerCase()))) return { chartId: String(c.id), rows }
  }
  return null
}

export interface UnitAttrs { combos: ItemAttr[]; extra: ItemAttr[] }

/** Cor/tamanho (o que diferencia a opção) e o resto que é só dela (SKU, linha da tabela de medidas). */
export function unitAttrs(u: PubUnit, o: { usesColor: boolean; usesSize: boolean; answers: Answers; rows?: Map<string, { rowId: string; size: string }> | null }): UnitAttrs {
  const color = u.color ?? o.answers.COLOR?.name ?? null
  const size = u.size ?? o.answers.SIZE?.name ?? null
  const row = size && o.rows ? o.rows.get(size.trim().toLowerCase()) : undefined
  const combos: ItemAttr[] = []
  if (o.usesColor && color) combos.push({ id: 'COLOR', value_name: color })
  if (o.usesSize && size) combos.push({ id: 'SIZE', value_name: row?.size ?? size })
  const extra: ItemAttr[] = []
  if (u.sku) extra.push({ id: 'SELLER_SKU', value_name: u.sku })
  if (row) extra.push({ id: 'SIZE_GRID_ROW_ID', value_name: row.rowId })
  return { combos, extra }
}

/** Fotos da opção: as do gerador de mockup da cor dela + as que não são de cor nenhuma (ou todas, se sobrar nada). */
export function picturesFor(color: string | null, images: { id: string; mockupKey: string | null }[]): string[] {
  const own = color ? images.filter((i) => i.mockupKey && same(i.mockupKey.split(':')[0], color)) : []
  const generic = images.filter((i) => !i.mockupKey)
  const list = [...own, ...generic]
  return (list.length ? list : images).map((i) => i.id)
}

interface BodyBase { categoryId: string; listingType: string; common: ItemAttr[]; pct: number; chartId?: string | null }
const base = (o: BodyBase) => ({ category_id: o.categoryId, currency_id: 'BRL', buying_mode: 'buy_it_now', listing_type_id: o.listingType, condition: 'new' })
const withChart = (attrs: ItemAttr[], chartId?: string | null) => (chartId ? [...attrs, { id: 'SIZE_GRID_ID', value_name: chartId }] : attrs)

/** Anúncio clássico: produto simples, ou um anúncio com as opções em variations[]. */
export function classicBody(o: BodyBase & { title: string; pictures: string[]; units: { u: PubUnit; a: UnitAttrs; pictures: string[] }[] }) {
  const pictures = o.pictures.map((id) => ({ id }))
  if (o.units.length === 1 && !o.units[0].u.variantId) {
    const { u, a } = o.units[0]
    return { ...base(o), title: o.title, price: mlPrice(u.priceCents, o.pct), available_quantity: u.qty, pictures, attributes: withChart([...o.common, ...a.combos, ...a.extra], o.chartId) }
  }
  return {
    ...base(o), title: o.title, price: Math.max(...o.units.map((x) => mlPrice(x.u.priceCents, o.pct))), pictures, attributes: withChart(o.common, o.chartId),
    variations: o.units.map((x) => variationBody(x, o.pct)),
  }
}

export const variationBody = (x: { u: PubUnit; a: UnitAttrs; pictures: string[] }, pct: number) =>
  ({ attribute_combinations: x.a.combos, price: mlPrice(x.u.priceCents, pct), available_quantity: x.u.qty, picture_ids: x.pictures, attributes: x.a.extra })

/** User Products: um anúncio para a opção, unido aos outros pelo family_name. */
export function familyBody(o: BodyBase & { familyName: string; u: PubUnit; a: UnitAttrs; pictures: string[] }) {
  return {
    ...base(o), family_name: o.familyName, price: mlPrice(o.u.priceCents, o.pct), available_quantity: o.u.qty, pictures: o.pictures.map((id) => ({ id })),
    attributes: withChart([...o.common, ...o.a.combos, ...o.a.extra], o.chartId),
  }
}

/** Qual variação o ML criou para cada opção (pelas cores/tamanhos; na falta, pela ordem). */
export function matchVariations(created: { variations?: { id: number | string; attribute_combinations?: { id: string; value_name?: string | null }[] }[] }, wanted: ItemAttr[][]): (string | null)[] {
  const vs = created.variations || []
  const key = (list: { id: string; value_name?: string | null }[]) => list.map((c) => `${c.id}=${(c.value_name || '').trim().toLowerCase()}`).sort().join('|')
  const used = new Set<string>()
  return wanted.map((w, i) => {
    const hit = vs.find((v) => !used.has(String(v.id)) && key(v.attribute_combinations || []) === key(w)) ?? (vs.length === wanted.length && !used.has(String(vs[i]?.id)) ? vs[i] : undefined)
    if (!hit) return null
    used.add(String(hit.id))
    return String(hit.id)
  })
}

/** Título, descrição e fotos: mudou algum, manda de novo. */
export const contentHash = (title: string, description: string, imageIds: string[]) => createHash('sha1').update(JSON.stringify([title, description, imageIds])).digest('hex').slice(0, 20)

/** Pelo erro, o ML quer o outro jeito de anunciar? */
export function modeHint(causes: { code: string; message: string }[]): 'family' | 'classic' | null {
  const t = causes.map((c) => `${c.code} ${c.message}`).join(' ').toLowerCase()
  if (/family_name/.test(t) && /(required|obrigat|requerid)/.test(t)) return 'family'
  if (/\[title\]/.test(t) && /invalid/.test(t)) return 'family'
  if (/variation/.test(t) && /(not allowed|não permit|no permit|user.?product)/.test(t)) return 'family'
  if (/family_name/.test(t) && /invalid/.test(t)) return 'classic'
  return null
}

/** Atributos que o ML disse que faltam ("The attributes [GENDER, MATERIAL] are required…"). */
export function missingAttrIds(causes: { code: string; message: string }[]): string[] {
  const out = new Set<string>()
  for (const c of causes) {
    if (!/attribute|atribut/i.test(c.code + c.message) || !/missing|required|obrigat|falt/i.test(c.code + c.message)) continue
    for (const m of c.message.matchAll(/\[([A-Z0-9_, ]+)\]/g)) for (const id of m[1].split(/[,\s]+/)) if (id) out.add(id)
  }
  return [...out]
}
