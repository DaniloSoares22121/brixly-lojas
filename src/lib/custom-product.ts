// "Personalizado pronto": peça base do Drop System + estampas do lojista (PNG por local de impressão).
// Sem dependências do Next. As consultas ao Drop System são só de LEITURA (peça, linhagem e locais).
import type { PrismaClient } from '@prisma/client'
import sharp from 'sharp'
import { createHash } from 'node:crypto'
import { mkdir, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { placementSizeCm, placementsForProduct, type ArtworkPlacement, type FetchLike } from './dropsystem/client'
import { supplierRefOf } from './dropsystem/mapping'
import { MEDIA_URL, MediaError, mediaDir, resolveMediaPath } from './media'
import { effectivePrice, ruleFromStore } from './pricing'
import { supplierClientFor } from './storefront/checkout'

/** PNG de estampa: até 20 MB (o nginx aceita 25 MB por envio). */
export const MAX_STAMP_BYTES = 20 * 1024 * 1024
/** Referência de qualidade: 300 dpi; abaixo de 150 dpi a impressão fica visivelmente pixelada. */
export const STAMP_DPI = 300
const MIN_DPI = 150

export class CustomError extends Error {}

/** Locais permitidos para a peça base do produto (consulta o Drop System com a conta da loja). */
export async function artOptions(prisma: PrismaClient, storeId: string, productId: string, opts: { fetch?: FetchLike } = {}) {
  const p = await prisma.product.findFirst({ where: { id: productId, storeId }, include: { catalogProduct: { select: { externalId: true } } } })
  if (!p) throw new CustomError('Produto não encontrado.')
  const ref = p.source === 'SUPPLIER' ? supplierRefOf(p) : null
  if (!ref) throw new CustomError('Personalizado só a partir de um produto do Drop System.')
  const conn = await prisma.supplierConnection.findUnique({ where: { storeId }, select: { storeId: true, email: true, passwordEnc: true } })
  if (!conn) throw new CustomError('Conecte o Drop System em Configurações › Fornecedor primeiro.')
  const client = supplierClientFor(conn, opts.fetch)
  const info = await client.artInfo(ref)
  const all = info.acceptsArt ? await client.artworkPlacements() : []
  return { product: p, ref, acceptsArt: info.acceptsArt, placements: info.acceptsArt ? placementsForProduct(all, info.ancestors) : [] }
}

export interface StampCheck { width: number; height: number; hasAlpha: boolean; warnings: string[] }

/** Confere o PNG: só PNG; avisa sem transparência e resolução baixa para o tamanho do local (~300 dpi). */
export async function checkStamp(buf: Buffer, placementName: string): Promise<StampCheck> {
  if (buf.length > MAX_STAMP_BYTES) throw new MediaError('Estampa maior que 20 MB.')
  let meta
  try {
    meta = await sharp(buf, { limitInputPixels: 120_000_000 }).metadata()
  } catch {
    throw new MediaError('Arquivo não é uma imagem válida.')
  }
  if (meta.format !== 'png') throw new MediaError('A estampa precisa ser PNG.')
  const width = meta.width || 0, height = meta.height || 0
  const warnings: string[] = []
  if (!meta.hasAlpha) warnings.push('A estampa não tem fundo transparente: o fundo vai ser impresso junto.')
  const size = placementSizeCm(placementName)
  if (size) {
    const need = { w: Math.round((size.w / 2.54) * STAMP_DPI), h: Math.round((size.h / 2.54) * STAMP_DPI) }
    const dpi = Math.min(width / (size.w / 2.54), height / (size.h / 2.54))
    if (dpi < MIN_DPI) warnings.push(`Resolução baixa para ${size.w}x${size.h} cm (cerca de ${Math.round(dpi)} dpi). O ideal é ${need.w}x${need.h} px (300 dpi).`)
  }
  return { width, height, hasAlpha: !!meta.hasAlpha, warnings }
}

/** Grava o PNG como está (sem converter: a gráfica precisa do original) em MEDIA_DIR/<loja>/<hash>.png. */
export async function saveStamp(storeId: string, buf: Buffer): Promise<{ url: string; path: string }> {
  if (!/^[a-z0-9]+$/i.test(storeId)) throw new MediaError('Loja inválida.')
  const name = createHash('sha256').update(buf).digest('hex').slice(0, 32)
  const rel = `${storeId}/${name}.png`
  const abs = resolveMediaPath(rel)!
  await mkdir(join(mediaDir(), storeId), { recursive: true })
  try {
    await stat(abs)
  } catch {
    await writeFile(abs, buf)
  }
  return { url: `${MEDIA_URL}/${rel}`, path: rel }
}

/** Custo do personalizado = peça (custo da conta da loja ou do catálogo) + soma dos locais; preço segue a regra se não for manual. */
export async function recomputeCustomCost(prisma: PrismaClient, productId: string) {
  const p = await prisma.product.findUnique({ where: { id: productId }, include: { store: true, artworks: true, catalogProduct: { select: { costCents: true } } } })
  if (!p) return
  const fee = p.artworks.reduce((a, x) => a + x.placementPriceCents, 0)
  const base = p.accountCostCents ?? p.catalogProduct?.costCents ?? null
  if (base == null) return
  const costCents = base + fee
  await prisma.product.update({
    where: { id: p.id },
    data: { costCents, priceCents: effectivePrice({ costCents, manualPriceCents: p.manualPriceCents, priceCents: p.priceCents }, ruleFromStore(p.store)) },
  })
}

/** Resumo para a tela: peça + locais = custo; lucro com o preço de venda. */
export function customSummary(p: { priceCents: number; accountCostCents: number | null; catalogCostCents: number | null }, arts: { placementName: string; placementPriceCents: number }[]) {
  const piece = p.accountCostCents ?? p.catalogCostCents ?? 0
  const fee = arts.reduce((a, x) => a + x.placementPriceCents, 0)
  return { pieceCents: piece, artworkCents: fee, costCents: piece + fee, profitCents: p.priceCents - piece - fee }
}

export type { ArtworkPlacement }
