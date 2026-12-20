// Ligação loja ↔ Financio (assistente de WhatsApp).
//
//  1. No painel o lojista gera um código "LOJA-ABCD-EFGH" (vale 30 min, uso único) e o botão abre o WhatsApp do
//     Financio com o código já escrito.
//  2. O Financio recebe a mensagem e chama POST /api/agente/v1/vincular com o segredo do servidor (FINANCIO_API_SECRET).
//  3. Aqui o código vira um token da loja (só o hash fica no banco). Com ele o Financio lê e altera a loja.
// Um código novo ou uma nova ligação troca o token: o antigo para de funcionar na hora.
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import type { PrismaClient } from '@prisma/client'

export const CODE_TTL_MS = 30 * 60_000
/** Só letras (sem I e O): não confunde com os códigos de 6 números que o Financio já usa. */
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
export const CODE_RE = /\bLOJA-([A-Z]{4})-([A-Z]{4})\b/i

const sha = (v: string) => createHash('sha256').update(v).digest('hex')

export function normalizeCode(text: string): string | null {
  const m = String(text || '').toUpperCase().match(CODE_RE)
  return m ? `LOJA-${m[1]}-${m[2]}` : null
}

export async function newLinkCode(prisma: PrismaClient, storeId: string, now = new Date()) {
  const pick = () => Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join('')
  const code = `LOJA-${pick()}-${pick()}`
  const expiresAt = new Date(now.getTime() + CODE_TTL_MS)
  await prisma.$transaction([
    prisma.agentLinkCode.deleteMany({ where: { storeId } }),
    prisma.agentLinkCode.create({ data: { storeId, codeHash: sha(code), expiresAt } }),
  ])
  return { code, expiresAt }
}

/** Troca o código por um token novo da loja. null = código errado, usado ou vencido. */
export async function redeemLinkCode(prisma: PrismaClient, rawCode: string, phone: string | null, now = new Date()) {
  const code = normalizeCode(rawCode)
  if (!code) return null
  const row = await prisma.agentLinkCode.findUnique({ where: { codeHash: sha(code) } })
  if (!row || row.usedAt || row.expiresAt <= now) return null
  const taken = await prisma.agentLinkCode.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: now } })
  if (!taken.count) return null
  const token = `bxl_${randomBytes(32).toString('base64url')}`
  const cleanPhone = phone ? phone.replace(/\D/g, '').slice(0, 20) || null : null
  await prisma.agentLink.upsert({
    where: { storeId: row.storeId },
    create: { storeId: row.storeId, tokenHash: sha(token), phone: cleanPhone, linkedAt: now, ordersSeenAt: now },
    update: { tokenHash: sha(token), phone: cleanPhone, linkedAt: now, ordersSeenAt: now },
  })
  return { token, storeId: row.storeId }
}

/** Loja do token (Authorization: Bearer bxl_…). Loja ou cliente inativo não entra. */
export async function storeForToken(prisma: PrismaClient, header: string | null) {
  const token = String(header || '').replace(/^Bearer\s+/i, '').trim()
  if (!/^bxl_[A-Za-z0-9_-]{40,60}$/.test(token)) return null
  const link = await prisma.agentLink.findUnique({ where: { tokenHash: sha(token) }, include: { store: { include: { client: { select: { id: true, name: true, status: true } } } } } })
  if (!link || link.store.status !== 'ACTIVE' || link.store.client.status !== 'ACTIVE') return null
  if (!link.lastUsedAt || Date.now() - link.lastUsedAt.getTime() > 5 * 60_000) await prisma.agentLink.update({ where: { id: link.id }, data: { lastUsedAt: new Date() } })
  return link
}

/** Segredo do servidor do Financio (só ele pode trocar código por token). */
export function serverSecretOk(header: string | null) {
  const want = process.env.FINANCIO_API_SECRET?.trim() || ''
  const got = String(header || '').trim()
  if (want.length < 32 || got.length !== want.length) return false
  return timingSafeEqual(Buffer.from(got), Buffer.from(want))
}

/** Número do WhatsApp do Financio (só dígitos) e o link que abre a conversa com o código. */
export function financioWhatsapp() {
  return (process.env.FINANCIO_WHATSAPP || '').replace(/\D/g, '')
}

export function whatsappLink(code: string) {
  const text = `Oi, Financio! Quero ligar minha loja: ${code}`
  return `https://wa.me/${financioWhatsapp()}?text=${encodeURIComponent(text)}`
}
