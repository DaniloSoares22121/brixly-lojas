'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { prisma } from '@/lib/db'
import { audit } from '@/lib/audit'
import { storeForAction } from '@/lib/store-context'
import { decrypt, encrypt, hasEncryptionKey, randomToken } from '@/lib/crypto'
import { publicOrigin } from '@/lib/request'
import { AsaasClient } from '@/lib/asaas'
import { STORE_EVENTS, ensureAsaasWebhook, generateAsaasToken, isValidAsaasToken } from '@/lib/asaas-webhook'
import { checkMpTokenFormat, mercadoPago } from '@/lib/payments/mercadopago'
import { asaasStore, checkAsaasKeyFormat } from '@/lib/payments/asaas'
import { infinitePay, normalizeInfiniteTag } from '@/lib/payments/infinitepay'
import { webhookUrl } from '@/lib/payments'
import { PROVIDER_LABEL, ProviderError, type ProviderId } from '@/lib/payments/types'

export interface PayResult { ok: boolean; message: string; errors?: Record<string, string> }
const NO_STORE: PayResult = { ok: false, message: 'Nenhuma loja selecionada.' }
const providerSchema = z.enum(['MERCADO_PAGO', 'INFINITEPAY', 'ASAAS'])
const errMsg = (e: unknown) => (e instanceof ProviderError ? e.message : `Falha na conexão: ${(e as Error).message}`)

function done(message: string, ok = true): PayResult {
  revalidatePath('/painel', 'layout')
  return { ok, message }
}

async function upsertAccount(storeId: string, provider: ProviderId, data: Record<string, unknown>) {
  const existing = await prisma.storePaymentAccount.findUnique({ where: { storeId_provider: { storeId, provider } } })
  const anyActive = await prisma.storePaymentAccount.count({ where: { storeId, active: true } })
  const acc = existing
    ? await prisma.storePaymentAccount.update({ where: { id: existing.id }, data })
    : await prisma.storePaymentAccount.create({ data: { storeId, provider, active: true, ...data } })
  // Primeiro meio configurado vira o padrão.
  if (!anyActive) await prisma.store.update({ where: { id: storeId }, data: { defaultPaymentProvider: provider } })
  return acc
}

/** Asaas da loja: cria/atualiza o webhook por loja SOZINHO (URL própria + token próprio). */
async function syncStoreAsaasWebhook(storeId: string, email: string): Promise<{ ok: boolean; message: string }> {
  const acc = await prisma.storePaymentAccount.findUnique({ where: { storeId_provider: { storeId, provider: 'ASAAS' } } })
  if (!acc?.credentialEnc) return { ok: false, message: 'Salve a chave do Asaas primeiro.' }
  let token = acc.webhookSecretEnc ? decrypt(acc.webhookSecretEnc) : null
  if (!token || !isValidAsaasToken(token)) token = generateAsaasToken()
  const client = new AsaasClient({ apiKey: decrypt(acc.credentialEnc), env: 'PRODUCTION' })
  const r = await ensureAsaasWebhook(client, {
    name: 'Brixly Lojas — pedidos da loja', url: webhookUrl(await publicOrigin(), storeId, 'ASAAS'), email, authToken: token, events: STORE_EVENTS, knownId: acc.webhookExternalId,
  })
  if (r.ok) {
    await prisma.storePaymentAccount.update({ where: { id: acc.id }, data: { webhookSecretEnc: encrypt(token), webhookExternalId: r.id, webhookSyncedAt: new Date(), webhookError: null } })
    return { ok: true, message: r.action === 'created' ? 'Webhook criado no Asaas.' : 'Webhook atualizado no Asaas.' }
  }
  await prisma.storePaymentAccount.update({ where: { id: acc.id }, data: { webhookError: r.error, webhookSyncedAt: new Date() } })
  return { ok: false, message: r.error }
}

export async function saveMercadoPagoAction(fd: FormData): Promise<PayResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  if (!hasEncryptionKey()) return { ok: false, message: 'O servidor está sem a chave de criptografia. Fale com o suporte.' }
  const token = String(fd.get('accessToken') || '').trim().slice(0, 300)
  const secret = String(fd.get('webhookSecret') || '').trim().slice(0, 200)
  const sid = ctx.store.id
  const existing = await prisma.storePaymentAccount.findUnique({ where: { storeId_provider: { storeId: sid, provider: 'MERCADO_PAGO' } } })
  if (!token && !existing?.credentialEnc) return { ok: false, message: 'Cole o Access Token de produção.', errors: { accessToken: 'Obrigatório.' } }
  if (token) {
    const bad = checkMpTokenFormat(token)
    if (bad) return { ok: false, message: bad, errors: { accessToken: bad } }
  }
  if (secret && !/^[A-Za-z0-9]{16,128}$/.test(secret)) return { ok: false, message: 'Assinatura secreta inválida.', errors: { webhookSecret: 'Copie a assinatura secreta exatamente como o Mercado Pago mostra.' } }
  let account
  try {
    account = await mercadoPago({ accessToken: token || decrypt(existing!.credentialEnc!) }).account()
  } catch (e) {
    return { ok: false, message: errMsg(e), errors: { accessToken: errMsg(e) } }
  }
  await upsertAccount(sid, 'MERCADO_PAGO', {
    ...(token ? { credentialEnc: encrypt(token), credentialLast4: token.slice(-4) } : {}),
    ...(secret ? { webhookSecretEnc: encrypt(secret) } : {}),
    accountName: account.name, checkedAt: new Date(), lastError: null,
    // Mercado Pago: o webhook vai em cada cobrança (notification_url), nada a configurar no painel deles.
    webhookSyncedAt: new Date(), webhookError: null,
  })
  await audit({ actor: ctx.actor, action: 'payments.credentials', targetType: 'store', targetId: sid, summary: `Salvou as credenciais do Mercado Pago da loja ${ctx.store.name}`, meta: { provider: 'MERCADO_PAGO', last4: token ? token.slice(-4) : existing?.credentialLast4, secret: !!secret } })
  return done(`Mercado Pago conectado: ${account.name}.`)
}

export async function saveInfinitePayAction(fd: FormData): Promise<PayResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  if (!hasEncryptionKey()) return { ok: false, message: 'O servidor está sem a chave de criptografia. Fale com o suporte.' }
  const handle = normalizeInfiniteTag(String(fd.get('handle') || ''))
  if (!handle) return { ok: false, message: 'InfiniteTag inválida.', errors: { handle: 'Use a sua InfiniteTag, ex.: $minhaloja (letras, números, _ . -).' } }
  const sid = ctx.store.id
  const existing = await prisma.storePaymentAccount.findUnique({ where: { storeId_provider: { storeId: sid, provider: 'INFINITEPAY' } } })
  await upsertAccount(sid, 'INFINITEPAY', {
    handle, accountName: `$${handle}`, lastError: null, checkedAt: null,
    // Token aleatório na URL do webhook (a InfinitePay não assina os avisos); a URL vai em cada link de pagamento.
    ...(existing?.webhookSecretEnc ? {} : { webhookSecretEnc: encrypt(randomToken(24)) }),
    webhookSyncedAt: new Date(), webhookError: null,
  })
  await audit({ actor: ctx.actor, action: 'payments.credentials', targetType: 'store', targetId: sid, summary: `Salvou a InfiniteTag da loja ${ctx.store.name}`, meta: { provider: 'INFINITEPAY', handle } })
  return done(`InfiniteTag $${handle} salva. Use “Testar” para gerar um link de R$ 1,00 e conferir.`)
}

export async function saveAsaasStoreAction(fd: FormData): Promise<PayResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  if (!hasEncryptionKey()) return { ok: false, message: 'O servidor está sem a chave de criptografia. Fale com o suporte.' }
  const key = String(fd.get('apiKey') || '').trim().slice(0, 300)
  const bad = checkAsaasKeyFormat(key)
  if (bad) return { ok: false, message: bad, errors: { apiKey: bad } }
  let account
  try {
    account = await asaasStore({ apiKey: key }).account()
  } catch (e) {
    return { ok: false, message: errMsg(e), errors: { apiKey: errMsg(e) } }
  }
  const sid = ctx.store.id
  await upsertAccount(sid, 'ASAAS', { credentialEnc: encrypt(key), credentialLast4: key.slice(-4), accountName: account.name, checkedAt: new Date(), lastError: null })
  const client = await prisma.client.findUnique({ where: { id: ctx.viewer.client.id }, select: { email: true } })
  const wh = await syncStoreAsaasWebhook(sid, client!.email)
  await audit({ actor: ctx.actor, action: 'payments.credentials', targetType: 'store', targetId: sid, summary: `Salvou a chave do Asaas da loja ${ctx.store.name}`, meta: { provider: 'ASAAS', last4: key.slice(-4), webhook: wh.ok } })
  return done(wh.ok ? `Asaas conectado: ${account.name}. Webhook configurado automaticamente.` : `Asaas conectado: ${account.name}. Atenção: ${wh.message}`, true)
}

export async function syncAsaasWebhookAction(): Promise<PayResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  const client = await prisma.client.findUnique({ where: { id: ctx.viewer.client.id }, select: { email: true } })
  const r = await syncStoreAsaasWebhook(ctx.store.id, client!.email)
  return done(r.message, r.ok)
}

export async function testProviderAction(provider: string): Promise<PayResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  const p = providerSchema.parse(provider)
  const acc = await prisma.storePaymentAccount.findUnique({ where: { storeId_provider: { storeId: ctx.store.id, provider: p } } })
  if (!acc) return { ok: false, message: 'Configure primeiro.' }
  try {
    let name = acc.accountName
    if (p === 'MERCADO_PAGO') name = (await mercadoPago({ accessToken: decrypt(acc.credentialEnc!) }).account()).name
    if (p === 'ASAAS') name = (await asaasStore({ apiKey: decrypt(acc.credentialEnc!) }).account()).name
    if (p === 'INFINITEPAY') {
      // A InfinitePay não tem consulta de conta: o teste cria um link de R$ 1,00 (não cobra nada) com a sua tag.
      const r = await infinitePay({ handle: acc.handle! }).createCheckout({
        orderId: `teste-${Date.now()}`, orderNumber: null, amountCents: 100, description: 'Teste de conexão Brixly',
        customer: { name: ctx.viewer.client.name }, items: [{ title: 'Teste de conexão Brixly Lojas', quantity: 1, unitPriceCents: 100 }],
        notificationUrl: webhookUrl(await publicOrigin(), ctx.store.id, 'INFINITEPAY', acc.webhookSecretEnc ? decrypt(acc.webhookSecretEnc) : null),
      })
      await prisma.storePaymentAccount.update({ where: { id: acc.id }, data: { checkedAt: new Date(), lastError: null } })
      return done(`InfiniteTag OK — link de teste criado: ${r.url}`)
    }
    await prisma.storePaymentAccount.update({ where: { id: acc.id }, data: { accountName: name, checkedAt: new Date(), lastError: null } })
    if (p === 'ASAAS') {
      const client = await prisma.client.findUnique({ where: { id: ctx.viewer.client.id }, select: { email: true } })
      const wh = await syncStoreAsaasWebhook(ctx.store.id, client!.email)
      return done(`Conexão OK: ${name}${wh.ok ? ' · webhook em dia' : ` · ${wh.message}`}`)
    }
    return done(`Conexão OK: ${name}`)
  } catch (e) {
    await prisma.storePaymentAccount.update({ where: { id: acc.id }, data: { lastError: errMsg(e).slice(0, 300) } })
    return done(errMsg(e), false)
  }
}

export async function setProviderActiveAction(provider: string, active: boolean): Promise<PayResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  const p = providerSchema.parse(provider)
  const acc = await prisma.storePaymentAccount.findUnique({ where: { storeId_provider: { storeId: ctx.store.id, provider: p } } })
  if (!acc || (!acc.credentialEnc && !acc.handle)) return { ok: false, message: 'Configure as credenciais primeiro.' }
  await prisma.storePaymentAccount.update({ where: { id: acc.id }, data: { active } })
  if (!active && ctx.store.defaultPaymentProvider === p) {
    const other = await prisma.storePaymentAccount.findFirst({ where: { storeId: ctx.store.id, active: true } })
    await prisma.store.update({ where: { id: ctx.store.id }, data: { defaultPaymentProvider: other?.provider ?? null } })
  }
  if (active && !ctx.store.defaultPaymentProvider) await prisma.store.update({ where: { id: ctx.store.id }, data: { defaultPaymentProvider: p } })
  return done(`${PROVIDER_LABEL[p]} ${active ? 'ativado' : 'desativado'} na loja.`)
}

export async function setDefaultProviderAction(provider: string): Promise<PayResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  const p = providerSchema.parse(provider)
  const acc = await prisma.storePaymentAccount.findUnique({ where: { storeId_provider: { storeId: ctx.store.id, provider: p } } })
  if (!acc?.active) return { ok: false, message: 'Ative esse meio de pagamento antes.' }
  await prisma.store.update({ where: { id: ctx.store.id }, data: { defaultPaymentProvider: p } })
  return done(`${PROVIDER_LABEL[p]} é o meio de pagamento padrão.`)
}

export async function removeProviderAction(provider: string): Promise<PayResult> {
  const ctx = await storeForAction()
  if (!ctx) return NO_STORE
  const p = providerSchema.parse(provider)
  const r = await prisma.storePaymentAccount.deleteMany({ where: { storeId: ctx.store.id, provider: p } })
  if (!r.count) return { ok: false, message: 'Nada para remover.' }
  if (ctx.store.defaultPaymentProvider === p) {
    const other = await prisma.storePaymentAccount.findFirst({ where: { storeId: ctx.store.id, active: true } })
    await prisma.store.update({ where: { id: ctx.store.id }, data: { defaultPaymentProvider: other?.provider ?? null } })
  }
  await audit({ actor: ctx.actor, action: 'payments.remove', targetType: 'store', targetId: ctx.store.id, summary: `Removeu o ${PROVIDER_LABEL[p]} da loja ${ctx.store.name}`, meta: { provider: p } })
  return done(`${PROVIDER_LABEL[p]} removido.`)
}
