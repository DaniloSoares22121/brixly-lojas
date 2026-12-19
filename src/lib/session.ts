// Cookies de sessão assinados (JWT HS256). Funcionam no middleware (edge) e no servidor.
// São três cookies separados, cada um com o seu papel, para nunca misturar as sessões:
//   bl_sessao  → superadmin
//   bl_cliente → o próprio cliente (lojista)
//   bl_suporte → superadmin entrando como suporte num cliente (curto e auditado)
import { SignJWT, jwtVerify } from 'jose'

export const SESSION_COOKIE = 'bl_sessao'
export const CLIENT_COOKIE = 'bl_cliente'
export const SUPPORT_COOKIE = 'bl_suporte'
export const SESSION_DAYS = 7
export const CLIENT_DAYS = 30
export const SUPPORT_HOURS = 2

export interface SessionPayload {
  sub: string
  role: 'SUPERADMIN'
  v: number
}
export interface ClientSessionPayload {
  sub: string
  role: 'CLIENT'
  v: number
}
export interface SupportSessionPayload {
  /** id do cliente atendido */
  sub: string
  role: 'SUPPORT'
  /** id da SupportSession (auditoria) */
  sid: string
  /** id do superadmin */
  adm: string
}

function secret() {
  const s = process.env.SESSION_SECRET || ''
  if (s.length < 32) throw new Error('SESSION_SECRET ausente ou curto (mínimo 32 caracteres).')
  return new TextEncoder().encode(s)
}

async function sign(sub: string, claims: Record<string, unknown>, exp: string) {
  return new SignJWT(claims).setProtectedHeader({ alg: 'HS256' }).setSubject(sub).setIssuedAt().setExpirationTime(exp).sign(secret())
}

async function verify(token: string | undefined) {
  if (!token) return null
  try {
    const { payload } = await jwtVerify(token, secret(), { algorithms: ['HS256'] })
    return typeof payload.sub === 'string' ? payload : null
  } catch {
    return null
  }
}

export function signSession(p: SessionPayload) {
  return sign(p.sub, { role: 'SUPERADMIN', v: p.v }, `${SESSION_DAYS}d`)
}

export async function verifySession(token: string | undefined): Promise<SessionPayload | null> {
  const p = await verify(token)
  if (!p || p.role !== 'SUPERADMIN') return null
  return { sub: p.sub!, role: 'SUPERADMIN', v: Number(p.v) || 0 }
}

export function signClientSession(p: ClientSessionPayload) {
  return sign(p.sub, { role: 'CLIENT', v: p.v }, `${CLIENT_DAYS}d`)
}

export async function verifyClientSession(token: string | undefined): Promise<ClientSessionPayload | null> {
  const p = await verify(token)
  if (!p || p.role !== 'CLIENT') return null
  return { sub: p.sub!, role: 'CLIENT', v: Number(p.v) || 0 }
}

export function signSupportSession(p: SupportSessionPayload) {
  return sign(p.sub, { role: 'SUPPORT', sid: p.sid, adm: p.adm }, `${SUPPORT_HOURS}h`)
}

export async function verifySupportSession(token: string | undefined): Promise<SupportSessionPayload | null> {
  const p = await verify(token)
  if (!p || p.role !== 'SUPPORT' || typeof p.sid !== 'string' || typeof p.adm !== 'string') return null
  return { sub: p.sub!, role: 'SUPPORT', sid: p.sid, adm: p.adm }
}
