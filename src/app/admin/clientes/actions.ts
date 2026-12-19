'use server'

import bcrypt from 'bcryptjs'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { Prisma } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '@/lib/db'
import { requireSuperadmin } from '@/lib/auth'
import { audit } from '@/lib/audit'
import { ensureBilling, updateSubscriptionValue } from '@/lib/billing'
import { setSupportCookie } from '@/lib/client-auth'
import { isValidCpf, isValidPhone, onlyDigits, parseMoneyToCents } from '@/lib/format'
import { clientIp, userAgent } from '@/lib/request'

export interface ClientFormState {
  ok?: boolean
  message?: string
  warning?: string
  errors?: Record<string, string>
}

const idSchema = z.string().min(1).max(40)

const clientSchema = z
  .object({
    id: z.string().max(40).optional(),
    name: z.string().trim().min(2, 'Informe o nome completo.').max(120, 'Nome muito longo.'),
    whatsapp: z.string().refine(isValidPhone, 'WhatsApp inválido. Use DDD + número.'),
    cpf: z.string().refine(isValidCpf, 'CPF inválido. Confira os números.'),
    email: z.string().trim().toLowerCase().pipe(z.email('Informe um e-mail válido.')),
    password: z.string().max(200),
    confirm: z.string().max(200),
    monthlyFee: z.string(),
    dueDay: z.coerce.number({ message: 'Escolha o dia de vencimento.' }).int().min(1, 'Dia entre 1 e 28.').max(28, 'Dia entre 1 e 28.'),
    notes: z.string().max(2000, 'Observações muito longas (máx. 2000).').optional(),
  })
  .superRefine((d, ctx) => {
    const editing = !!d.id
    if (!editing || d.password) {
      if (d.password.length < 8) ctx.addIssue({ code: 'custom', path: ['password'], message: 'A senha precisa de pelo menos 8 caracteres.' })
      else if (!/[a-zA-Z]/.test(d.password) || !/\d/.test(d.password)) ctx.addIssue({ code: 'custom', path: ['password'], message: 'Use letras e números na senha.' })
      if (d.password !== d.confirm) ctx.addIssue({ code: 'custom', path: ['confirm'], message: 'As senhas não conferem.' })
    }
    const cents = parseMoneyToCents(d.monthlyFee)
    if (cents === null || cents <= 0) ctx.addIssue({ code: 'custom', path: ['monthlyFee'], message: 'Informe o valor da mensalidade.' })
    else if (cents < 500) ctx.addIssue({ code: 'custom', path: ['monthlyFee'], message: 'O Asaas exige no mínimo R$ 5,00.' })
    else if (cents > 100_000_00) ctx.addIssue({ code: 'custom', path: ['monthlyFee'], message: 'Valor alto demais.' })
  })

export async function saveClientAction(_: ClientFormState, fd: FormData): Promise<ClientFormState> {
  const admin = await requireSuperadmin()
  const raw = Object.fromEntries(['id', 'name', 'whatsapp', 'cpf', 'email', 'password', 'confirm', 'monthlyFee', 'dueDay', 'notes'].map((k) => [k, String(fd.get(k) ?? '')]))
  if (!raw.id) delete (raw as Record<string, string | undefined>).id
  const parsed = clientSchema.safeParse(raw)
  if (!parsed.success) {
    const errors: Record<string, string> = {}
    for (const i of parsed.error.issues) errors[String(i.path[0])] ??= i.message
    return { errors, message: 'Confira os campos destacados.' }
  }
  const d = parsed.data
  const cpf = onlyDigits(d.cpf)
  const data = {
    name: d.name,
    whatsapp: onlyDigits(d.whatsapp),
    cpf,
    email: d.email,
    monthlyFeeCents: parseMoneyToCents(d.monthlyFee)!,
    dueDay: d.dueDay,
    notes: d.notes?.trim() || null,
  }

  // Duplicados com mensagem amigável (o índice único no banco é a garantia final).
  const dup = await prisma.client.findFirst({ where: { OR: [{ cpf }, { email: d.email }], NOT: d.id ? { id: d.id } : undefined }, select: { cpf: true, email: true } })
  if (dup) {
    return { errors: dup.cpf === cpf ? { cpf: 'Já existe um cliente com este CPF.' } : { email: 'Este e-mail já é usado por outro cliente.' }, message: 'Confira os campos destacados.' }
  }

  try {
    if (d.id) {
      const before = await prisma.client.findUnique({ where: { id: d.id } })
      if (!before) return { message: 'Cliente não encontrado.' }
      const pw = d.password ? { passwordHash: await bcrypt.hash(d.password, 12), sessionVersion: { increment: 1 } } : {}
      await prisma.client.update({ where: { id: d.id }, data: { ...data, ...pw } })
      const changed = (Object.keys(data) as (keyof typeof data)[]).filter((k) => before[k] !== data[k])
      if (d.password) changed.push('senha' as never)
      await audit({
        actor: { type: 'SUPERADMIN', id: admin.id, name: admin.name }, action: 'client.update', targetType: 'client', targetId: d.id,
        summary: `Editou o cliente ${data.name}`, meta: { campos: changed },
      })
      let warning: string | undefined
      if (before.monthlyFeeCents !== data.monthlyFeeCents && before.asaasSubscriptionId) {
        const err = await updateSubscriptionValue(d.id)
        warning = err
          ? `Salvo, mas o Asaas não aceitou o novo valor: ${err}`
          : before.billingMode === 'PIX_AUTOMATICO'
            ? 'Valor atualizado no Asaas. A mudança de valor cancela a autorização do Pix Automático: o cliente precisa autorizar de novo.'
            : undefined
      }
      revalidatePath('/admin', 'layout')
      return { ok: true, message: 'Cliente atualizado.', warning }
    }

    const created = await prisma.client.create({ data: { ...data, passwordHash: await bcrypt.hash(d.password, 12) } })
    await audit({ actor: { type: 'SUPERADMIN', id: admin.id, name: admin.name }, action: 'client.create', targetType: 'client', targetId: created.id, summary: `Cadastrou o cliente ${created.name}` })

    let warning: string | undefined
    const s = await prisma.settings.findUnique({ where: { id: 1 }, select: { asaasApiKeyEnc: true } })
    if (s?.asaasApiKeyEnc) {
      const r = await ensureBilling(created.id)
      warning = r.ok ? undefined : `Cliente criado, mas a cobrança no Asaas falhou: ${r.error} Tente de novo em Financeiro.`
    } else {
      warning = 'Cliente criado. Configure o Asaas em Configurações para gerar a mensalidade.'
    }
    revalidatePath('/admin', 'layout')
    return { ok: true, message: 'Cliente cadastrado!', warning }
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return { message: 'CPF ou e-mail já cadastrado.' }
    throw e
  }
}

export async function setClientBlockedAction(clientId: string, block: boolean): Promise<{ ok: boolean; message: string }> {
  const admin = await requireSuperadmin()
  const id = idSchema.parse(clientId)
  const client = await prisma.client.findUnique({ where: { id } })
  if (!client) return { ok: false, message: 'Cliente não encontrado.' }
  await prisma.client.update({
    where: { id },
    // Bloquear derruba as sessões abertas do cliente.
    data: block ? { status: 'BLOCKED', sessionVersion: { increment: 1 } } : { status: 'ACTIVE' },
  })
  await audit({
    actor: { type: 'SUPERADMIN', id: admin.id, name: admin.name }, action: block ? 'client.block' : 'client.unblock', targetType: 'client', targetId: id,
    summary: `${block ? 'Bloqueou' : 'Desbloqueou'} o cliente ${client.name}`,
  })
  let message = block ? `${client.name} foi bloqueado.` : `${client.name} foi desbloqueado.`
  if (!block && !client.asaasSubscriptionId) {
    const s = await prisma.settings.findUnique({ where: { id: 1 }, select: { asaasApiKeyEnc: true } })
    if (s?.asaasApiKeyEnc) {
      const r = await ensureBilling(id)
      if (!r.ok) message += ` (Cobrança não gerada: ${r.error})`
    }
  }
  revalidatePath('/admin', 'layout')
  return { ok: true, message }
}

export async function startSupportAction(clientId: string) {
  const admin = await requireSuperadmin()
  const id = idSchema.parse(clientId)
  const client = await prisma.client.findUnique({ where: { id }, select: { id: true, name: true } })
  if (!client) return { ok: false, message: 'Cliente não encontrado.' }
  const ip = await clientIp()
  // Fecha sessões de suporte esquecidas deste superadmin antes de abrir outra.
  await prisma.supportSession.updateMany({ where: { superadminId: admin.id, endedAt: null }, data: { endedAt: new Date() } })
  const session = await prisma.supportSession.create({ data: { superadminId: admin.id, clientId: id, ip, userAgent: await userAgent() } })
  await setSupportCookie({ clientId: id, sessionId: session.id, superadminId: admin.id })
  await audit({
    actor: { type: 'SUPERADMIN', id: admin.id, name: admin.name }, action: 'support.start', targetType: 'client', targetId: id, ip,
    summary: `Entrou como suporte em ${client.name}`, meta: { supportSessionId: session.id },
  })
  redirect('/painel')
}
