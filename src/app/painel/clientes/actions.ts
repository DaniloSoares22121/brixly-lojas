'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { prisma } from '@/lib/db'
import { storeForAction } from '@/lib/store-context'
import { isValidCpf, isValidPhone, onlyDigits } from '@/lib/format'

export interface CustomerResult { ok: boolean; message: string; errors?: Record<string, string>; id?: string }

const opt = (max: number) => z.string().trim().max(max)
const schema = z.object({
  name: z.string().trim().min(2, 'Informe o nome.').max(120),
  email: z.union([z.literal(''), z.string().trim().toLowerCase().pipe(z.email('E-mail inválido.'))]),
  whatsapp: opt(20).refine((v) => !v || isValidPhone(v), 'WhatsApp inválido (com DDD).'),
  cpf: opt(14).refine((v) => !v || isValidCpf(v), 'CPF inválido.'),
  zipcode: opt(9).refine((v) => !v || onlyDigits(v).length === 8, 'CEP com 8 números.'),
  street: opt(120), number: opt(20), complement: opt(60), district: opt(80), city: opt(80),
  state: opt(2).refine((v) => !v || /^[A-Za-z]{2}$/.test(v), 'UF com 2 letras.'),
  notes: opt(1000),
})

export async function saveCustomerAction(customerId: string | null, fd: FormData): Promise<CustomerResult> {
  const ctx = await storeForAction()
  if (!ctx) return { ok: false, message: 'Nenhuma loja selecionada.' }
  const raw = Object.fromEntries(Object.keys(schema.shape).map((k) => [k, String(fd.get(k) ?? '')]))
  const parsed = schema.safeParse(raw)
  if (!parsed.success) {
    const errors: Record<string, string> = {}
    for (const i of parsed.error.issues) errors[String(i.path[0])] ??= i.message
    return { ok: false, message: 'Confira os campos destacados.', errors }
  }
  const d = parsed.data
  const data = {
    name: d.name, email: d.email || null, whatsapp: onlyDigits(d.whatsapp) || null, cpf: onlyDigits(d.cpf) || null, zipcode: onlyDigits(d.zipcode) || null,
    street: d.street || null, number: d.number || null, complement: d.complement || null, district: d.district || null, city: d.city || null,
    state: d.state ? d.state.toUpperCase() : null, notes: d.notes || null,
  }
  const sid = ctx.store.id
  if (data.email) {
    const dup = await prisma.customer.findFirst({ where: { storeId: sid, email: data.email, ...(customerId ? { id: { not: customerId } } : {}) }, select: { id: true } })
    if (dup) return { ok: false, message: 'Confira os campos destacados.', errors: { email: 'Já existe um cliente com esse e-mail.' } }
  }
  if (customerId) {
    const r = await prisma.customer.updateMany({ where: { id: z.string().max(40).parse(customerId), storeId: sid }, data })
    if (!r.count) return { ok: false, message: 'Cliente não encontrado.' }
    revalidatePath('/painel', 'layout')
    return { ok: true, message: 'Cliente salvo.', id: customerId }
  }
  const c = await prisma.customer.create({ data: { ...data, storeId: sid } })
  revalidatePath('/painel', 'layout')
  return { ok: true, message: 'Cliente cadastrado.', id: c.id }
}

/** Detalhes para o painel lateral (sempre da loja atual). */
export async function customerDetailsAction(customerId: string) {
  const ctx = await storeForAction()
  if (!ctx) return null
  const c = await prisma.customer.findFirst({
    where: { id: z.string().max(40).parse(customerId), storeId: ctx.store.id },
    include: { orders: { orderBy: { createdAt: 'desc' }, take: 20, select: { id: true, number: true, totalCents: true, status: true, fulfillmentStatus: true, createdAt: true } } },
  })
  if (!c) return null
  return {
    ...c,
    createdAt: c.createdAt.toISOString(), updatedAt: c.updatedAt.toISOString(),
    orders: c.orders.map((o) => ({ ...o, createdAt: o.createdAt.toISOString() })),
  }
}
