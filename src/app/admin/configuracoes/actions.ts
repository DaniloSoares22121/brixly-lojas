'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { prisma } from '@/lib/db'
import { requireSuperadmin } from '@/lib/auth'
import { audit } from '@/lib/audit'
import { AsaasClient, AsaasError } from '@/lib/asaas'
import { decrypt, encrypt, hasEncryptionKey } from '@/lib/crypto'
import { getSettings, webhookToken } from '@/lib/settings'
import { publicOrigin } from '@/lib/request'
import { PLATFORM_EVENTS, ensureAsaasWebhook, generateAsaasToken, isValidAsaasToken } from '@/lib/asaas-webhook'

export interface SettingsFormState { ok?: boolean; message?: string; error?: string }

const actor = (a: { id: string; name: string }) => ({ type: 'SUPERADMIN' as const, id: a.id, name: a.name })

const asaasSchema = z.object({
  env: z.enum(['SANDBOX', 'PRODUCTION']),
  apiKey: z.string().trim().max(400),
})

async function testWith(client: AsaasClient) {
  const info = await client.commercialInfo()
  let balance: number | null = null
  try {
    balance = (await client.balance()).balance
  } catch {}
  return { name: info.companyName || info.name || 'Conta Asaas', personType: info.personType, status: info.status, balance }
}

/**
 * Cria/atualiza SOZINHO o webhook da plataforma no Asaas (sem passo manual). Se o token salvo não passa nas regras do
 * Asaas (ou não existe), gera outro antes. Grava o id do webhook e o último erro para a tela.
 */
async function syncPlatformWebhook(admin: { email: string }, opts: { rotate?: boolean } = {}): Promise<{ ok: boolean; message: string }> {
  const s = await getSettings()
  if (!s.asaasApiKeyEnc) return { ok: false, message: 'Salve a chave da API primeiro.' }
  let token = opts.rotate ? null : webhookToken(s)
  if (!token || !isValidAsaasToken(token)) token = generateAsaasToken()
  const client = new AsaasClient({ apiKey: decrypt(s.asaasApiKeyEnc), env: s.asaasEnv })
  const r = await ensureAsaasWebhook(client, {
    name: 'Brixly Lojas', url: `${await publicOrigin()}/api/webhooks/asaas`, email: admin.email, authToken: token, events: PLATFORM_EVENTS, knownId: s.asaasWebhookId,
  })
  if (r.ok) {
    await prisma.settings.update({ where: { id: 1 }, data: { webhookTokenEnc: encrypt(token), asaasWebhookId: r.id, asaasWebhookSyncedAt: new Date(), asaasWebhookError: null } })
    return { ok: true, message: r.action === 'created' ? 'Webhook criado no Asaas.' : 'Webhook atualizado no Asaas.' }
  }
  // Falhou: o token antigo continua valendo (o Asaas não recebeu o novo).
  await prisma.settings.update({ where: { id: 1 }, data: { asaasWebhookError: r.error, asaasWebhookSyncedAt: new Date() } })
  return { ok: false, message: r.error }
}

export async function syncWebhookAction(): Promise<{ ok: boolean; message: string }> {
  const admin = await requireSuperadmin()
  const r = await syncPlatformWebhook(admin)
  await audit({ actor: actor(admin), action: 'settings.webhook_sync', targetType: 'settings', summary: r.ok ? 'Sincronizou o webhook do Asaas' : 'Falhou ao configurar o webhook do Asaas', meta: { ok: r.ok } })
  revalidatePath('/admin/configuracoes')
  return r
}

export async function saveAsaasAction(_: SettingsFormState, fd: FormData): Promise<SettingsFormState> {
  const admin = await requireSuperadmin()
  if (!hasEncryptionKey()) return { error: 'ENCRYPTION_KEY não está configurada no servidor. Sem ela a chave não pode ser guardada com segurança.' }
  const parsed = asaasSchema.safeParse({ env: fd.get('env'), apiKey: String(fd.get('apiKey') || '') })
  if (!parsed.success) return { error: 'Dados inválidos.' }
  const { env, apiKey } = parsed.data
  const current = await getSettings()

  if (apiKey) {
    if (!apiKey.startsWith('$aact_')) return { error: 'Essa não parece uma chave do Asaas (ela começa com $aact_).' }
    if (env === 'PRODUCTION' && apiKey.startsWith('$aact_hmlg_')) return { error: 'Essa chave é do sandbox. Escolha o ambiente Sandbox ou cole a chave de produção.' }
    if (env === 'SANDBOX' && apiKey.startsWith('$aact_prod_')) return { error: 'Essa chave é de produção. Escolha o ambiente Produção ou cole a chave do sandbox.' }
  } else if (!current.asaasApiKeyEnc) {
    return { error: 'Cole a chave da API do Asaas.' }
  } else if (env !== current.asaasEnv) {
    return { error: 'Ao trocar de ambiente, cole a chave da API do novo ambiente.' }
  }

  const keyToTest = apiKey || decrypt(current.asaasApiKeyEnc!)
  let account: Awaited<ReturnType<typeof testWith>> | null = null
  let testError: string | null = null
  try {
    account = await testWith(new AsaasClient({ apiKey: keyToTest, env }))
  } catch (e) {
    testError = e instanceof AsaasError ? e.message : 'Não foi possível testar a conexão.'
  }
  if (testError && apiKey) return { error: `A chave não funcionou: ${testError}` }

  await prisma.settings.update({
    where: { id: 1 },
    data: {
      asaasEnv: env,
      ...(apiKey ? { asaasApiKeyEnc: encrypt(apiKey), asaasApiKeyLast4: apiKey.slice(-4) } : {}),
      ...(account ? { asaasAccountName: account.name, asaasCheckedAt: new Date() } : {}),
    },
  })
  await audit({ actor: actor(admin), action: 'settings.asaas', targetType: 'settings', summary: `${apiKey ? 'Salvou a chave' : 'Atualizou'} do Asaas (${env === 'PRODUCTION' ? 'produção' : 'sandbox'})`, meta: { env, last4: apiKey ? apiKey.slice(-4) : current.asaasApiKeyLast4 } })
  // Webhook configurado sozinho no Asaas.
  const wh = account ? await syncPlatformWebhook(admin) : null
  revalidatePath('/admin', 'layout')
  const base = account ? `Conectado à conta ${account.name}.` : 'Configuração salva.'
  if (wh && !wh.ok) return { ok: true, message: `${base} Atenção: ${wh.message}` }
  return { ok: true, message: wh ? `${base} Webhook configurado automaticamente.` : base }
}

export async function testAsaasAction(): Promise<{ ok: boolean; message: string; account?: { name: string; personType?: string; status?: string; balance: number | null } }> {
  const admin = await requireSuperadmin()
  const s = await getSettings()
  if (!s.asaasApiKeyEnc) return { ok: false, message: 'Salve a chave da API primeiro.' }
  try {
    const account = await testWith(new AsaasClient({ apiKey: decrypt(s.asaasApiKeyEnc), env: s.asaasEnv }))
    await prisma.settings.update({ where: { id: 1 }, data: { asaasAccountName: account.name, asaasCheckedAt: new Date() } })
    const wh = await syncPlatformWebhook(admin)
    revalidatePath('/admin/configuracoes')
    return { ok: true, message: `Conexão OK: ${account.name}${wh.ok ? ' · webhook em dia' : ` · ${wh.message}`}`, account }
  } catch (e) {
    return { ok: false, message: e instanceof AsaasError ? e.message : 'Falha ao testar: ' + (e as Error).message }
  }
}

export async function removeAsaasKeyAction(): Promise<{ ok: boolean; message: string }> {
  const admin = await requireSuperadmin()
  await prisma.settings.update({ where: { id: 1 }, data: { asaasApiKeyEnc: null, asaasApiKeyLast4: null, asaasAccountName: null, asaasCheckedAt: null } })
  await audit({ actor: actor(admin), action: 'settings.asaas_remove', targetType: 'settings', summary: 'Removeu a chave do Asaas' })
  revalidatePath('/admin', 'layout')
  return { ok: true, message: 'Chave removida.' }
}

export async function regenerateWebhookTokenAction(): Promise<{ ok: boolean; message: string }> {
  const admin = await requireSuperadmin()
  if (!hasEncryptionKey()) return { ok: false, message: 'ENCRYPTION_KEY não está configurada no servidor.' }
  const s = await getSettings()
  if (!s.asaasApiKeyEnc) {
    await prisma.settings.update({ where: { id: 1 }, data: { webhookTokenEnc: encrypt(generateAsaasToken()) } })
    revalidatePath('/admin/configuracoes')
    return { ok: true, message: 'Token gerado. Ele vai para o Asaas sozinho quando a chave for salva.' }
  }
  // Token novo só vale depois que o Asaas aceitar (senão os avisos seriam recusados).
  const r = await syncPlatformWebhook(admin, { rotate: true })
  await audit({ actor: actor(admin), action: 'settings.webhook_token', targetType: 'settings', summary: r.ok ? 'Trocou o token do webhook (Asaas atualizado sozinho)' : 'Falhou ao trocar o token do webhook', meta: { ok: r.ok } })
  revalidatePath('/admin/configuracoes')
  return r.ok ? { ok: true, message: 'Novo token gerado e já atualizado no Asaas.' } : r
}

const billingSchema = z.object({
  billingPreference: z.enum(['PIX_AUTOMATICO', 'ASSINATURA_PIX']),
  defaultDueDay: z.coerce.number().int().min(1).max(28),
  finePercent: z.string().trim().max(10),
  interestPercent: z.string().trim().max(10),
})

function percent(s: string, max: number) {
  if (!s) return null
  const n = Number(s.replace(',', '.'))
  if (!Number.isFinite(n) || n < 0 || n > max) return undefined
  return n === 0 ? null : Math.round(n * 100) / 100
}

export async function saveBillingAction(_: SettingsFormState, fd: FormData): Promise<SettingsFormState> {
  const admin = await requireSuperadmin()
  const parsed = billingSchema.safeParse(Object.fromEntries(['billingPreference', 'defaultDueDay', 'finePercent', 'interestPercent'].map((k) => [k, String(fd.get(k) ?? '')])))
  if (!parsed.success) return { error: 'Confira os campos.' }
  const fine = percent(parsed.data.finePercent, 2)
  const interest = percent(parsed.data.interestPercent, 10)
  if (fine === undefined) return { error: 'Multa entre 0 e 2% (limite do Código de Defesa do Consumidor).' }
  if (interest === undefined) return { error: 'Juros ao mês entre 0 e 10%.' }
  await getSettings()
  await prisma.settings.update({
    where: { id: 1 },
    data: { billingPreference: parsed.data.billingPreference, defaultDueDay: parsed.data.defaultDueDay, finePercent: fine, interestPercent: interest },
  })
  await audit({ actor: actor(admin), action: 'settings.billing', targetType: 'settings', summary: 'Alterou os padrões de cobrança', meta: { ...parsed.data, fine, interest } })
  revalidatePath('/admin', 'layout')
  return { ok: true, message: 'Padrões de cobrança salvos.' }
}
