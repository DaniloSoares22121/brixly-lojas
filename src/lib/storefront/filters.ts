// Filtros e ordenação da listagem da vitrine (puro, testável). Toda consulta montada aqui começa pelo storeId.
import type { Prisma } from '@prisma/client'
import { parseMoneyToCents } from '../format'

export const SORTS = { relevancia: 'Relevância', 'menor-preco': 'Menor preço', 'maior-preco': 'Maior preço', 'mais-vendidos': 'Mais vendidos', novidades: 'Novidades' } as const
export type Sort = keyof typeof SORTS

export interface ListFilters {
  q: string
  categoria: string | null
  minCents: number | null
  maxCents: number | null
  cor: string | null
  tamanho: string | null
  ordem: Sort
  pagina: number
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? ''

/** searchParams da URL → filtros limpos (texto cortado, números válidos, ordem conhecida). */
export function parseFilters(sp: Record<string, string | string[] | undefined>): ListFilters {
  const money = (v: string) => {
    const c = v.trim() ? parseMoneyToCents(v) : null
    return c != null && c >= 0 && c < 100_000_000 ? c : null
  }
  const ordem = one(sp.ordem) as Sort
  const text = (v: string, n: number) => v.trim().slice(0, n) || null
  return {
    q: one(sp.q).trim().slice(0, 80),
    categoria: text(one(sp.categoria), 80),
    minCents: money(one(sp.min)),
    maxCents: money(one(sp.max)),
    cor: text(one(sp.cor), 40),
    tamanho: text(one(sp.tamanho), 20),
    ordem: ordem in SORTS ? ordem : 'relevancia',
    pagina: Math.max(1, Math.min(200, Math.floor(Number(one(sp.pagina))) || 1)),
  }
}

/** where do Prisma para os produtos visíveis da loja com os filtros. */
export function productWhere(storeId: string, f: Pick<ListFilters, 'q' | 'minCents' | 'maxCents' | 'cor' | 'tamanho'>, categoryId?: string | null): Prisma.ProductWhereInput {
  const and: Prisma.ProductWhereInput[] = []
  if (f.q) {
    const words = f.q.split(/\s+/).filter(Boolean).slice(0, 6)
    and.push({ OR: [{ sku: { equals: f.q, mode: 'insensitive' } }, { AND: words.map((w) => ({ title: { contains: w, mode: 'insensitive' as const } })) }] })
  }
  if (f.minCents != null) and.push({ priceCents: { gte: f.minCents } })
  if (f.maxCents != null) and.push({ priceCents: { lte: f.maxCents } })
  if (f.cor || f.tamanho) {
    and.push({
      variants: {
        some: {
          active: true, stock: { not: 0 },
          ...(f.cor ? { color: { equals: f.cor, mode: 'insensitive' as const } } : {}),
          ...(f.tamanho ? { size: { equals: f.tamanho, mode: 'insensitive' as const } } : {}),
        },
      },
    })
  }
  return { storeId, active: true, supplierRemovedAt: null, ...(categoryId ? { categoryId } : {}), ...(and.length ? { AND: and } : {}) }
}

export function productOrder(sort: Sort, hasQuery: boolean): Prisma.ProductOrderByWithRelationInput[] {
  switch (sort) {
    case 'menor-preco': return [{ priceCents: 'asc' }, { id: 'asc' }]
    case 'maior-preco': return [{ priceCents: 'desc' }, { id: 'asc' }]
    case 'novidades': return [{ createdAt: 'desc' }, { id: 'asc' }]
    default: return hasQuery ? [{ title: 'asc' }, { id: 'asc' }] : [{ createdAt: 'desc' }, { id: 'asc' }]
  }
}

/** Monta a query string da listagem mudando só o que foi pedido (volta à página 1 quando muda filtro). */
export function filtersQuery(f: ListFilters, patch: Partial<Record<'q' | 'categoria' | 'min' | 'max' | 'cor' | 'tamanho' | 'ordem' | 'pagina', string | number | null>>): string {
  const cur: Record<string, string | null> = {
    q: f.q || null, categoria: f.categoria, min: f.minCents != null ? String(f.minCents / 100) : null, max: f.maxCents != null ? String(f.maxCents / 100) : null,
    cor: f.cor, tamanho: f.tamanho, ordem: f.ordem === 'relevancia' ? null : f.ordem, pagina: null,
  }
  for (const [k, v] of Object.entries(patch)) cur[k] = v == null || v === '' ? null : String(v)
  if (cur.pagina === '1') cur.pagina = null
  const u = new URLSearchParams()
  for (const [k, v] of Object.entries(cur)) if (v) u.set(k, v)
  const s = u.toString()
  return s ? `?${s}` : ''
}

/** Cor da amostra a partir do nome (Preto, Azul Marinho…). null = mostra só o nome. */
const SWATCH: Record<string, string> = {
  preto: '#111111', branco: '#ffffff', 'off white': '#f5f1e6', offwhite: '#f5f1e6', cinza: '#9ca3af', 'cinza mescla': '#b8bcc2', mescla: '#b8bcc2', chumbo: '#4b5058',
  grafite: '#3f4349', azul: '#2563eb', 'azul marinho': '#1e2a4a', marinho: '#1e2a4a', 'azul royal': '#1d4ed8', 'azul claro': '#93c5fd', 'azul bebe': '#bfdbfe', 'azul bebê': '#bfdbfe',
  vermelho: '#dc2626', vinho: '#7f1d1d', bordo: '#7f1d1d', 'bordô': '#7f1d1d', rosa: '#f472b6', 'rosa bebe': '#fbcfe8', 'rosa bebê': '#fbcfe8', pink: '#ec4899', lilas: '#c4b5fd', 'lilás': '#c4b5fd',
  roxo: '#7c3aed', verde: '#16a34a', 'verde militar': '#4b5320', 'verde bandeira': '#15803d', 'verde agua': '#99f6e4', 'verde água': '#99f6e4', amarelo: '#facc15', laranja: '#f97316',
  marrom: '#78350f', bege: '#e7d8bd', caramelo: '#b45309', nude: '#e8c4a8', dourado: '#d4a017', prata: '#c0c0c0', 'areia': '#e2d3b5', 'creme': '#f3e9d2', jeans: '#3b5b85', 'tie dye': '',
}
export function swatchColor(name: string): string | null {
  const k = name.trim().toLowerCase()
  return SWATCH[k] || SWATCH[k.normalize('NFD').replace(/[̀-ͯ]/g, '')] || null
}
