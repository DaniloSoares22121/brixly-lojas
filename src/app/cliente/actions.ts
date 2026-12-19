'use server'

import bcrypt from 'bcryptjs'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { prisma } from '@/lib/db'
import { audit } from '@/lib/audit'
import { clearSupportCookie, endClientSession, startClientSession } from '@/lib/client-auth'
import { clearFailures, isBlocked, registerFailure } from '@/lib/rate-limit'
import { clientIp } from '@/lib/request'
import { SUPPORT_COOKIE, verifySupportSession } from '@/lib/session'
import type { FormState } from '@/app/actions'

const DUMMY_HASH = '$2b$12$C6UzMDM.H6dfI/f/IKcEeO5n0y9k5bJfH0q7o1m2t1yJp1mRrXK8u'

const schema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email('Informe um e-mail válido.')),
  password: z.string().min(1, 'Informe a senha.').max(200),
})

export async function clientLoginAction(_: FormState, fd: FormData): Promise<FormState> {
  const email = String(fd.get('email') || '').trim().toLowerCase().slice(0, 200)
  const parsed = schema.safeParse({ email, password: String(fd.get('password') || '') })
  if (!parsed.success) return { error: parsed.error.issues[0].message, fields: { email } }

  const ip = await clientIp()
  const key = `cliente:${email}`
  if (isBlocked(ip, key)) return { error: 'Muitas tentativas. Espere 15 minutos e tente de novo.', fields: { email } }

  const c = await prisma.client.findUnique({ where: { email: parsed.data.email } })
  const ok = await bcrypt.compare(parsed.data.password, c?.passwordHash || DUMMY_HASH)
  if (!c || !ok) {
    registerFailure(ip, key)
    return { error: 'E-mail ou senha incorretos.', fields: { email } }
  }
  // Só diz que está bloqueado para quem acertou a senha (não revela contas a estranhos).
  if (c.status !== 'ACTIVE') return { error: 'Seu acesso está bloqueado. Fale com o suporte da Brixly.', fields: { email } }

  clearFailures(ip, key)
  await prisma.client.update({ where: { id: c.id }, data: { lastAccessAt: new Date() } })
  await audit({ actor: { type: 'CLIENT', id: c.id, name: c.name }, action: 'client.login', targetType: 'client', targetId: c.id, summary: `${c.name} entrou no painel`, ip })
  await startClientSession(c)
  redirect('/painel')
}

export async function clientLogoutAction() {
  await endClientSession()
  redirect('/cliente/entrar')
}

/** Encerra o modo suporte e volta ao superadmin. */
export async function endSupportAction() {
  const jar = await cookies()
  const s = await verifySupportSession(jar.get(SUPPORT_COOKIE)?.value)
  if (s) {
    const session = await prisma.supportSession.findUnique({ where: { id: s.sid }, include: { client: { select: { name: true } }, superadmin: { select: { name: true } } } })
    if (session && !session.endedAt) {
      await prisma.supportSession.update({ where: { id: session.id }, data: { endedAt: new Date() } })
      await audit({
        actor: { type: 'SUPERADMIN', id: session.superadminId, name: session.superadmin.name }, action: 'support.end', targetType: 'client', targetId: session.clientId,
        summary: `Saiu do suporte em ${session.client.name}`, meta: { supportSessionId: session.id, minutos: Math.round((Date.now() - session.startedAt.getTime()) / 60000) },
      })
    }
  }
  await clearSupportCookie()
  redirect('/admin/clientes')
}
