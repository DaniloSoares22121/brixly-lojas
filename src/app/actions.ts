'use server'

import { timingSafeEqual } from 'node:crypto'
import bcrypt from 'bcryptjs'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { prisma } from '@/lib/db'
import { endSession, hasSuperadmin, startSession } from '@/lib/auth'
import { clearFailures, isBlocked, registerFailure } from '@/lib/rate-limit'

export interface FormState {
  error?: string
  fields?: Record<string, string>
}

async function clientIp() {
  const h = await headers()
  return (h.get('x-real-ip') || h.get('x-forwarded-for')?.split(',')[0] || 'local').trim()
}

// Hash fixo para gastar o mesmo tempo quando o e-mail não existe (não revela quem tem conta).
const DUMMY_HASH = '$2b$12$C6UzMDM.H6dfI/f/IKcEeO5n0y9k5bJfH0q7o1m2t1yJp1mRrXK8u'

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Informe um e-mail válido.'),
  password: z.string().min(1, 'Informe a senha.'),
})

export async function loginAction(_: FormState, fd: FormData): Promise<FormState> {
  const parsed = loginSchema.safeParse({ email: fd.get('email'), password: fd.get('password') })
  const email = String(fd.get('email') || '').trim().toLowerCase()
  if (!parsed.success) return { error: parsed.error.issues[0].message, fields: { email } }

  const ip = await clientIp()
  if (isBlocked(ip, email)) return { error: 'Muitas tentativas. Espere 15 minutos e tente de novo.', fields: { email } }

  const user = await prisma.user.findUnique({ where: { email: parsed.data.email } })
  const ok = await bcrypt.compare(parsed.data.password, user?.passwordHash || DUMMY_HASH)
  if (!user || !ok || user.role !== 'SUPERADMIN') {
    registerFailure(ip, email)
    return { error: 'E-mail ou senha incorretos.', fields: { email } }
  }

  clearFailures(ip, email)
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } })
  await startSession(user)
  redirect('/admin')
}

const setupSchema = z
  .object({
    name: z.string().trim().min(2, 'Informe seu nome.').max(80),
    email: z.string().trim().toLowerCase().email('Informe um e-mail válido.'),
    password: z
      .string()
      .min(10, 'A senha precisa de pelo menos 10 caracteres.')
      .max(200)
      .refine((s) => /[a-zA-Z]/.test(s) && /\d/.test(s), 'Use letras e números na senha.'),
    confirm: z.string(),
    code: z.string().trim().min(1, 'Informe o código de instalação.'),
  })
  .refine((d) => d.password === d.confirm, { message: 'As senhas não conferem.', path: ['confirm'] })

function sameCode(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

export async function setupAction(_: FormState, fd: FormData): Promise<FormState> {
  const raw = Object.fromEntries(['name', 'email', 'password', 'confirm', 'code'].map((k) => [k, String(fd.get(k) || '')]))
  const fields = { name: raw.name, email: raw.email }
  const parsed = setupSchema.safeParse(raw)
  if (!parsed.success) return { error: parsed.error.issues[0].message, fields }

  const ip = await clientIp()
  if (isBlocked(ip, 'setup')) return { error: 'Muitas tentativas. Espere 15 minutos e tente de novo.', fields }
  const expected = process.env.SETUP_CODE || ''
  if (!expected || !sameCode(parsed.data.code, expected)) {
    registerFailure(ip, 'setup')
    return { error: 'Código de instalação inválido.', fields }
  }

  const passwordHash = await bcrypt.hash(parsed.data.password, 12)
  // Trava: dois pedidos ao mesmo tempo não criam dois superadmins.
  const created = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(918273)`
    if ((await tx.user.count({ where: { role: 'SUPERADMIN' } })) > 0) return null
    return tx.user.create({ data: { name: parsed.data.name, email: parsed.data.email, passwordHash, role: 'SUPERADMIN', lastLoginAt: new Date() } })
  })
  if (!created) redirect('/entrar')

  await startSession(created)
  redirect('/admin')
}

export async function logoutAction() {
  await endSession()
  redirect('/entrar')
}

export async function setupNeeded() {
  return !(await hasSuperadmin())
}
