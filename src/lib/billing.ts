import 'server-only'
import { prisma } from './db'
import { AsaasError, mapPaymentStatus, type AsaasClient, type AsaasPayment } from './asaas'
import { asaasFromSettings, getSettings } from './settings'
import { dayKey, dueDateFor, monthKey, onlyDigits } from './format'

/** Próximo vencimento a partir de amanhã no dia escolhido ("AAAA-MM-DD"). */
export function nextDueDate(dueDay: number, now = new Date()) {
  const today = dayKey(now)
  let month = monthKey(now)
  let due = dueDateFor(month, dueDay).toISOString().slice(0, 10)
  if (due <= today) {
    const [y, m] = month.split('-').map(Number)
    const t = new Date(Date.UTC(y, m, 1))
    month = `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}`
    due = dueDateFor(month, dueDay).toISOString().slice(0, 10)
  }
  return due
}

function errMsg(e: unknown) {
  if (e instanceof AsaasError) return e.message
  return (e as Error)?.message || 'Erro desconhecido.'
}

async function upsertPayment(clientId: string, p: AsaasPayment) {
  const status = p.deleted ? 'CANCELLED' : mapPaymentStatus(p.status)
  const paid = p.clientPaymentDate || p.paymentDate || p.confirmedDate
  const data = {
    clientId,
    referenceMonth: p.dueDate.slice(0, 7),
    amountCents: Math.round(p.value * 100),
    dueDate: new Date(`${p.dueDate.slice(0, 10)}T00:00:00Z`),
    status,
    asaasStatus: p.status,
    asaasSubscriptionId: p.subscription || null,
    invoiceUrl: p.invoiceUrl || null,
    paidAt: status === 'PAID' && paid ? new Date(`${paid.slice(0, 10)}T15:00:00Z`) : null,
  } as const
  return prisma.charge.upsert({ where: { asaasPaymentId: p.id }, create: { ...data, asaasPaymentId: p.id }, update: data })
}

async function refreshPix(asaas: AsaasClient, chargeId: string, paymentId: string) {
  try {
    const qr = await asaas.pixQrCode(paymentId)
    await prisma.charge.update({
      where: { id: chargeId },
      data: { pixPayload: qr.payload, pixQrImage: qr.encodedImage, pixExpiresAt: qr.expirationDate ? new Date(qr.expirationDate.replace(' ', 'T') + '-03:00') : null },
    })
  } catch {
    // QR indisponível (ex.: conta sem chave Pix): fica só o link da fatura.
  }
}

/**
 * Garante cliente + assinatura no Asaas e sincroniza as cobranças e a autorização do Pix Automático.
 * Pode ser chamada quantas vezes quiser (não duplica).
 */
export async function ensureBilling(clientId: string): Promise<{ ok: true; mode: string } | { ok: false; error: string }> {
  const settings = await getSettings()
  let asaas: AsaasClient | null
  try {
    asaas = asaasFromSettings(settings)
  } catch (e) {
    return { ok: false, error: errMsg(e) }
  }
  if (!asaas) return { ok: false, error: 'Configure a chave do Asaas em Configurações para gerar cobranças.' }

  const client = await prisma.client.findUnique({ where: { id: clientId } })
  if (!client) return { ok: false, error: 'Cliente não encontrado.' }

  try {
    let customerId = client.asaasCustomerId
    if (!customerId) {
      const found = await asaas.findCustomersByCpf(client.cpf)
      const existing = found.data.find((c) => !c.deleted && (!c.externalReference || c.externalReference === client.id))
      customerId = existing?.id ?? (await asaas.createCustomer({ name: client.name, cpfCnpj: client.cpf, email: client.email, mobilePhone: onlyDigits(client.whatsapp), externalReference: client.id })).id
      await prisma.client.update({ where: { id: client.id }, data: { asaasCustomerId: customerId } })
    }

    let subscriptionId = client.asaasSubscriptionId
    if (!subscriptionId) {
      const sub = await asaas.createSubscription({
        customer: customerId,
        billingType: 'PIX',
        value: client.monthlyFeeCents / 100,
        nextDueDate: nextDueDate(client.dueDay),
        cycle: 'MONTHLY',
        description: 'Mensalidade Brixly Lojas',
        externalReference: client.id,
        ...(settings.finePercent ? { fine: { value: Number(settings.finePercent), type: 'PERCENTAGE' as const } } : {}),
        ...(settings.interestPercent ? { interest: { value: Number(settings.interestPercent) } } : {}),
        // Sem "OPTIONAL" explícito: se a conta não for elegível, o Asaas cria a assinatura Pix comum em vez de recusar.
        ...(settings.billingPreference === 'ASSINATURA_PIX' ? { pixAutomaticAuthorizationMode: 'DISABLED' as const } : {}),
      })
      subscriptionId = sub.id
      await prisma.client.update({ where: { id: client.id }, data: { asaasSubscriptionId: subscriptionId } })
    }

    // Cobranças já geradas pela assinatura.
    const payments = await asaas.subscriptionPayments(subscriptionId)
    let pending: { chargeId: string; paymentId: string; due: string } | null = null
    for (const p of payments.data) {
      const ch = await upsertPayment(client.id, p)
      if ((ch.status === 'PENDING' || ch.status === 'OVERDUE') && (!pending || p.dueDate < pending.due)) pending = { chargeId: ch.id, paymentId: p.id, due: p.dueDate }
    }
    if (pending) await refreshPix(asaas, pending.chargeId, pending.paymentId)

    // Pix Automático: o Asaas cria a autorização junto com a assinatura quando a conta é elegível.
    let mode: 'PIX_AUTOMATICO' | 'ASSINATURA_PIX' = 'ASSINATURA_PIX'
    let auth: { id: string; status: string } | null = null
    if (settings.billingPreference === 'PIX_AUTOMATICO') {
      try {
        const list = await asaas.listPixAutomaticAuthorizations({ subscriptionId, limit: 10 })
        const a = list.data.find((x) => x.status === 'ACTIVE') || list.data.find((x) => x.status === 'CREATED') || list.data[0]
        if (a) {
          auth = { id: a.id, status: a.status }
          mode = 'PIX_AUTOMATICO'
        }
      } catch {
        // Endpoint indisponível para a conta: segue como assinatura Pix.
      }
    }

    await prisma.client.update({
      where: { id: client.id },
      data: {
        billingMode: mode,
        pixAuthorizationId: auth?.id ?? null,
        pixAuthorizationStatus: auth?.status ?? null,
        billingError: null,
        billingSyncedAt: new Date(),
      },
    })
    return { ok: true, mode }
  } catch (e) {
    const error = errMsg(e)
    await prisma.client.update({ where: { id: client.id }, data: { billingError: error.slice(0, 500) } })
    return { ok: false, error }
  }
}

/** Atualiza o valor da assinatura no Asaas quando a mensalidade muda. */
export async function updateSubscriptionValue(clientId: string): Promise<string | null> {
  const client = await prisma.client.findUnique({ where: { id: clientId } })
  if (!client?.asaasSubscriptionId) return null
  try {
    const asaas = asaasFromSettings(await getSettings())
    if (!asaas) return null
    await asaas.updateSubscription(client.asaasSubscriptionId, { value: client.monthlyFeeCents / 100, updatePendingPayments: true })
    return null
  } catch (e) {
    return errMsg(e)
  }
}
