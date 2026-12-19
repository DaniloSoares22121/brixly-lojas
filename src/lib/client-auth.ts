import 'server-only'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { prisma } from './db'
import { currentSuperadmin } from './auth'
import {
  CLIENT_COOKIE, CLIENT_DAYS, SUPPORT_COOKIE, SUPPORT_HOURS,
  signClientSession, signSupportSession, verifyClientSession, verifySupportSession,
} from './session'

const cookieBase = { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax' as const, path: '/' }

export async function startClientSession(c: { id: string; sessionVersion: number }) {
  const token = await signClientSession({ sub: c.id, role: 'CLIENT', v: c.sessionVersion })
  ;(await cookies()).set(CLIENT_COOKIE, token, { ...cookieBase, maxAge: CLIENT_DAYS * 86400 })
}

export async function endClientSession() {
  ;(await cookies()).delete(CLIENT_COOKIE)
}

export async function setSupportCookie(p: { clientId: string; sessionId: string; superadminId: string }) {
  const token = await signSupportSession({ sub: p.clientId, role: 'SUPPORT', sid: p.sessionId, adm: p.superadminId })
  ;(await cookies()).set(SUPPORT_COOKIE, token, { ...cookieBase, maxAge: SUPPORT_HOURS * 3600 })
}

export async function clearSupportCookie() {
  ;(await cookies()).delete(SUPPORT_COOKIE)
}

const clientSelect = { id: true, name: true, email: true, status: true, sessionVersion: true, lastAccessAt: true, monthlyFeeCents: true, dueDay: true } as const

export type PanelViewer =
  | { mode: 'client'; client: { id: string; name: string; email: string } }
  | { mode: 'support'; client: { id: string; name: string; email: string }; superadmin: { id: string; name: string }; supportSessionId: string }

/** Sessão de suporte válida: cookie assinado + superadmin logado + registro aberto no banco. */
export async function currentSupport() {
  const jar = await cookies()
  const s = await verifySupportSession(jar.get(SUPPORT_COOKIE)?.value)
  if (!s) return null
  const admin = await currentSuperadmin()
  if (!admin || admin.id !== s.adm) return null
  const session = await prisma.supportSession.findUnique({ where: { id: s.sid } })
  if (!session || session.endedAt || session.clientId !== s.sub || session.superadminId !== admin.id) return null
  const client = await prisma.client.findUnique({ where: { id: s.sub }, select: clientSelect })
  if (!client) return null
  return { admin, client, session }
}

/** O próprio cliente logado (bloqueado ou com sessão invalidada = deslogado). */
export async function currentClient() {
  const jar = await cookies()
  const s = await verifyClientSession(jar.get(CLIENT_COOKIE)?.value)
  if (!s) return null
  const c = await prisma.client.findUnique({ where: { id: s.sub }, select: clientSelect })
  if (!c || c.status !== 'ACTIVE' || c.sessionVersion !== s.v) return null
  return c
}

/** Quem está vendo o /painel. O suporte tem prioridade e nunca mexe no lastAccessAt do cliente. */
export async function requirePanelViewer(): Promise<PanelViewer> {
  const support = await currentSupport()
  if (support) {
    return {
      mode: 'support',
      client: { id: support.client.id, name: support.client.name, email: support.client.email },
      superadmin: { id: support.admin.id, name: support.admin.name },
      supportSessionId: support.session.id,
    }
  }
  const c = await currentClient()
  if (!c) redirect('/cliente/entrar')
  return { mode: 'client', client: { id: c.id, name: c.name, email: c.email } }
}
