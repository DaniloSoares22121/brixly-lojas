import { NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/db'
import { safeEqual } from '@/lib/crypto'
import { getSettings, webhookToken } from '@/lib/settings'
import { processAsaasWebhook, type AsaasWebhookBody, type WebhookStore } from '@/lib/webhook'

export const dynamic = 'force-dynamic'

const store: WebhookStore = {
  async claimEvent(id, event) {
    try {
      await prisma.webhookEvent.create({ data: { id, event } })
      return true
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return false
      throw e
    }
  },
  async releaseEvent(id) {
    await prisma.webhookEvent.deleteMany({ where: { id, processedAt: null } })
  },
  async markProcessed(id) {
    await prisma.webhookEvent.update({ where: { id }, data: { processedAt: new Date() } })
  },
  async findClientIdByCustomer(customerId) {
    return (await prisma.client.findUnique({ where: { asaasCustomerId: customerId }, select: { id: true } }))?.id ?? null
  },
  async findClientIdByAuthorization(authorizationId) {
    return (await prisma.client.findUnique({ where: { pixAuthorizationId: authorizationId }, select: { id: true } }))?.id ?? null
  },
  async getChargeStatus(paymentId) {
    return (await prisma.charge.findUnique({ where: { asaasPaymentId: paymentId }, select: { status: true } }))?.status ?? null
  },
  async upsertCharge(paymentId, data) {
    await prisma.charge.upsert({ where: { asaasPaymentId: paymentId }, create: { ...data, asaasPaymentId: paymentId }, update: data })
  },
  async updateClientPix(clientId, data) {
    await prisma.client.update({ where: { id: clientId }, data: { ...data, billingMode: 'PIX_AUTOMATICO' } })
  },
  async setEligibility(status, reasons) {
    await prisma.settings.upsert({
      where: { id: 1 },
      create: { id: 1, pixAutomaticEligibility: status, pixAutomaticIneligibleReasons: reasons },
      update: { pixAutomaticEligibility: status, pixAutomaticIneligibleReasons: reasons },
    })
  },
  async audit({ action, summary, clientId, meta }) {
    await prisma.auditLog.create({
      data: { actorType: 'SYSTEM', actorName: 'Asaas', action, summary, targetType: clientId ? 'client' : undefined, targetId: clientId ?? undefined, meta: meta as Prisma.InputJsonValue },
    })
  },
}

export async function POST(req: Request) {
  const settings = await getSettings()
  const expected = webhookToken(settings)
  const got = req.headers.get('asaas-access-token') || ''
  if (!expected || !got || !safeEqual(got, expected)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }

  const raw = await req.text()
  if (raw.length > 512_000) return NextResponse.json({ error: 'too large' }, { status: 413 })
  let body: AsaasWebhookBody
  try {
    body = JSON.parse(raw)
  } catch {
    return NextResponse.json({ error: 'invalid json' }, { status: 400 })
  }

  try {
    const r = await processAsaasWebhook(store, body, raw)
    return NextResponse.json({ received: true, ...r })
  } catch (e) {
    console.error('[webhook asaas]', (e as Error).message)
    return NextResponse.json({ error: 'processing failed' }, { status: 500 })
  }
}
