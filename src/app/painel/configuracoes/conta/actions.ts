'use server'

import bcrypt from 'bcryptjs'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { prisma } from '@/lib/db'
import { audit } from '@/lib/audit'
import { panelContext } from '@/lib/store-context'
import { startClientSession } from '@/lib/client-auth'
import { isValidPhone, onlyDigits } from '@/lib/format'
import { clientIp } from '@/lib/request'
import { clearFailures, isBlocked, registerFailure } from '@/lib/rate-limit'

export interface AccountResult { ok: boolean; message: string; errors?: Record<string, string> }

const pwSchema = z.object({
  current: z.string().min(1, 'Informe a senha atual.').max(200),
  password: z.string().min(10, 'A nova senha precisa de pelo menos 10 caracteres.').max(200).refine((s) => /[a-zA-Z]/.test(s) && /\d/.test(s), 'Use letras e números.'),
  confirm: z.string().max(200),
}).refine((d) => d.password === d.confirm, { message: 'As senhas não conferem.', path: ['confirm'] })
  .refine((d) => d.password !== d.current, { message: 'A nova senha precisa ser diferente da atual.', path: ['password'] })

/** Troca a senha do lojista e derruba as outras sessões (sessionVersion + 1); a sessão atual continua. */
export async function changePasswordAction(fd: FormData): Promise<AccountResult> {
  const { viewer, actor } = await panelContext()
  if (viewer.mode === 'support') return { ok: false, message: 'No modo suporte não é possível trocar a senha do lojista.' }
  const parsed = pwSchema.safeParse({ current: String(fd.get('current') || ''), password: String(fd.get('password') || ''), confirm: String(fd.get('confirm') || '') })
  if (!parsed.success) {
    const errors: Record<string, string> = {}
    for (const i of parsed.error.issues) errors[String(i.path[0])] ??= i.message
    return { ok: false, message: 'Confira os campos.', errors }
  }
  const ip = await clientIp()
  const key = `senha:${viewer.client.id}`
  if (isBlocked(ip, key)) return { ok: false, message: 'Muitas tentativas. Espere 15 minutos.' }
  const c = await prisma.client.findUnique({ where: { id: viewer.client.id } })
  if (!c || !(await bcrypt.compare(parsed.data.current, c.passwordHash))) {
    registerFailure(ip, key)
    return { ok: false, message: 'Senha atual incorreta.', errors: { current: 'Senha atual incorreta.' } }
  }
  clearFailures(ip, key)
  const updated = await prisma.client.update({
    where: { id: c.id },
    data: { passwordHash: await bcrypt.hash(parsed.data.password, 12), sessionVersion: { increment: 1 } },
    select: { id: true, sessionVersion: true },
  })
  await startClientSession(updated)
  await audit({ actor, action: 'client.password_change', targetType: 'client', targetId: c.id, summary: `${c.name} trocou a senha (outras sessões encerradas)`, ip })
  return { ok: true, message: 'Senha trocada. Os outros aparelhos foram desconectados.' }
}

const profileSchema = z.object({
  name: z.string().trim().min(2, 'Informe seu nome.').max(80),
  whatsapp: z.string().trim().max(20).refine((v) => isValidPhone(v), 'WhatsApp inválido (com DDD).'),
})

export async function saveProfileAction(fd: FormData): Promise<AccountResult> {
  const { viewer, actor } = await panelContext()
  const parsed = profileSchema.safeParse({ name: String(fd.get('name') || ''), whatsapp: String(fd.get('whatsapp') || '') })
  if (!parsed.success) {
    const errors: Record<string, string> = {}
    for (const i of parsed.error.issues) errors[String(i.path[0])] ??= i.message
    return { ok: false, message: 'Confira os campos.', errors }
  }
  await prisma.client.update({ where: { id: viewer.client.id }, data: { name: parsed.data.name, whatsapp: onlyDigits(parsed.data.whatsapp) } })
  await audit({ actor, action: 'client.profile', targetType: 'client', targetId: viewer.client.id, summary: `Atualizou os dados do lojista ${parsed.data.name}` })
  revalidatePath('/painel', 'layout')
  return { ok: true, message: 'Dados salvos.' }
}
