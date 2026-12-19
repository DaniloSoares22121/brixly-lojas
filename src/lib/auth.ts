import 'server-only'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { prisma } from './db'
import { SESSION_COOKIE, SESSION_DAYS, signSession, verifySession } from './session'

export async function hasSuperadmin() {
  return (await prisma.user.count({ where: { role: 'SUPERADMIN' } })) > 0
}

export async function startSession(user: { id: string; sessionVersion: number }) {
  const token = await signSession({ sub: user.id, role: 'SUPERADMIN', v: user.sessionVersion })
  const jar = await cookies()
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_DAYS * 86400,
  })
}

export async function endSession() {
  const jar = await cookies()
  jar.delete(SESSION_COOKIE)
}

/** Superadmin logado (confere no banco: usuário existe e a sessão não foi invalidada). */
export async function currentSuperadmin() {
  const jar = await cookies()
  const s = await verifySession(jar.get(SESSION_COOKIE)?.value)
  if (!s) return null
  const user = await prisma.user.findUnique({ where: { id: s.sub }, select: { id: true, name: true, email: true, role: true, sessionVersion: true, lastLoginAt: true } })
  if (!user || user.role !== 'SUPERADMIN' || user.sessionVersion !== s.v) return null
  return user
}

export async function requireSuperadmin() {
  const u = await currentSuperadmin()
  if (!u) redirect('/entrar')
  return u
}
