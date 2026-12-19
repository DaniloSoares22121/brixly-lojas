'use client'

import { useActionState, useEffect, useState, useTransition } from 'react'
import { useFormStatus } from 'react-dom'
import { ConfirmDialog, CopyButton, useToast } from '@/components/ui/client'
import { Badge, Card, CardHeader, btnPrimary, btnSecondary, inputBase } from '@/components/ui'
import { IconAlert, IconCheck, IconKey, IconPix, IconRefresh, IconShield, IconActivity, IconWallet } from '@/components/icons'
import { formatDateTime } from '@/lib/format'
import { regenerateWebhookTokenAction, removeAsaasKeyAction, saveAsaasAction, saveBillingAction, syncWebhookAction, testAsaasAction, type SettingsFormState } from './actions'

interface Props {
  encryptionReady: boolean
  asaas: { configured: boolean; env: 'SANDBOX' | 'PRODUCTION'; last4: string | null; accountName: string | null; checkedAt: string | null }
  webhook: { url: string; token: string | null; id: string | null; syncedAt: string | null; error: string | null }
  billing: { preference: 'PIX_AUTOMATICO' | 'ASSINATURA_PIX'; eligibility: string | null; ineligibleReasons: string | null; defaultDueDay: number; finePercent: string; interestPercent: string }
}

function Submit({ children, pending: label }: { children: React.ReactNode; pending: string }) {
  const { pending } = useFormStatus()
  return (
    <button type="submit" disabled={pending} className={btnPrimary}>
      {pending && <span className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden />}
      {pending ? label : children}
    </button>
  )
}

function useResultToast(state: SettingsFormState) {
  const toast = useToast()
  useEffect(() => {
    if (state.ok && state.message) toast(state.message)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state])
}

function Alert({ text }: { text?: string }) {
  if (!text) return null
  return <div role="alert" className="flex items-start gap-2.5 rounded-xl bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700 ring-1 ring-rose-200"><IconAlert className="mt-0.5 size-4 shrink-0" />{text}</div>
}

function Radio({ name, value, checked, onChange, title, text, badge }: { name: string; value: string; checked: boolean; onChange: (v: string) => void; title: string; text: string; badge?: React.ReactNode }) {
  return (
    <label className={`relative flex cursor-pointer gap-3 rounded-xl p-4 ring-1 transition ${checked ? 'bg-indigo-50/60 ring-2 ring-indigo-500' : 'bg-white ring-slate-200 hover:ring-slate-300'}`}>
      <input type="radio" name={name} value={value} checked={checked} onChange={() => onChange(value)} className="mt-0.5 size-4 accent-indigo-600" />
      <span className="min-w-0">
        <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900">{title}{badge}</span>
        <span className="mt-0.5 block text-xs leading-relaxed text-slate-500">{text}</span>
      </span>
    </label>
  )
}

export default function SettingsView({ encryptionReady, asaas, webhook, billing }: Props) {
  const toast = useToast()
  const [asaasState, asaasAction] = useActionState<SettingsFormState, FormData>(saveAsaasAction, {})
  const [billingState, billingFormAction] = useActionState<SettingsFormState, FormData>(saveBillingAction, {})
  useResultToast(asaasState)
  useResultToast(billingState)
  const [env, setEnv] = useState<string>(asaas.env)
  const [pref, setPref] = useState<string>(billing.preference)
  const [testing, startTest] = useTransition()
  const [test, setTest] = useState<Awaited<ReturnType<typeof testAsaasAction>> | null>(null)
  const [confirmToken, setConfirmToken] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [showToken, setShowToken] = useState(false)
  const [pending, start] = useTransition()

  const runTest = () => startTest(async () => {
    const r = await testAsaasAction()
    setTest(r)
    toast(r.message, r.ok ? 'success' : 'error')
  })

  const modeLabel =
    billing.preference === 'ASSINATURA_PIX'
      ? { tone: 'slate' as const, title: 'Assinatura Pix mensal', text: 'Cada mês o Asaas gera uma cobrança Pix; o cliente paga pelo QR ou copia e cola.' }
      : billing.eligibility === 'INELIGIBLE'
        ? { tone: 'amber' as const, title: 'Assinatura Pix (reserva)', text: `A conta não está elegível ao Pix Automático${billing.ineligibleReasons ? ` (${billing.ineligibleReasons})` : ''}. As novas assinaturas saem como Pix comum até a conta ficar elegível.` }
        : billing.eligibility === 'ELIGIBLE'
          ? { tone: 'green' as const, title: 'Pix Automático', text: 'Conta elegível. O cliente autoriza uma vez pagando o primeiro Pix e os próximos meses são debitados sozinhos.' }
          : { tone: 'indigo' as const, title: 'Pix Automático (preferencial)', text: 'Tenta o Pix Automático em cada assinatura. Se a conta não for elegível, o Asaas cria a assinatura Pix comum e o cliente aparece como “Assinatura Pix” no Financeiro.' }

  return (
    <div className="mx-auto max-w-4xl space-y-6 subir">
      <div>
        <h2 className="sr-only">Configurações</h2>
        <p className="text-sm text-slate-500">Sua conta do Asaas, o webhook e as regras da mensalidade.</p>
      </div>

      {!encryptionReady && (
        <Alert text="ENCRYPTION_KEY não está definida no servidor. Adicione-a ao .env (32 bytes em base64) para poder salvar a chave do Asaas." />
      )}

      {/* Modo ativo */}
      <div className="flex flex-col gap-4 rounded-2xl bg-gradient-to-br from-indigo-600 via-violet-600 to-fuchsia-600 p-5 text-white shadow-lg shadow-indigo-600/20 sm:flex-row sm:items-center">
        <div className="grid size-12 shrink-0 place-items-center rounded-xl bg-white/15 ring-1 ring-white/25"><IconPix className="size-6" /></div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-indigo-100">Modo de cobrança ativo</p>
          <p className="mt-0.5 text-lg font-bold">{modeLabel.title}</p>
          <p className="mt-1 text-sm text-indigo-100/90">{modeLabel.text}</p>
        </div>
      </div>

      {/* Conta Asaas */}
      <Card>
        <CardHeader title="Conta do Asaas" subtitle="A chave fica cifrada (AES-256-GCM) e nunca mais é mostrada — só os 4 últimos caracteres."
          action={asaas.configured ? <Badge tone={asaas.env === 'PRODUCTION' ? 'green' : 'amber'}>{asaas.env === 'PRODUCTION' ? 'Produção' : 'Sandbox'}</Badge> : <Badge tone="slate">Não conectado</Badge>} />
        <form action={asaasAction} className="space-y-5 p-5">
          <Alert text={asaasState.error} />
          {asaas.configured && (
            <div className="flex flex-col gap-3 rounded-xl bg-slate-50 p-4 ring-1 ring-slate-200 sm:flex-row sm:items-center">
              <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-600 ring-1 ring-emerald-100"><IconCheck className="size-5" /></div>
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-semibold text-slate-900">{test?.account?.name || asaas.accountName || 'Chave salva'}</p>
                <p className="text-slate-500">
                  Chave terminando em <span className="font-mono font-semibold text-slate-700">…{asaas.last4}</span>
                  {asaas.checkedAt && <> · testada em {formatDateTime(new Date(asaas.checkedAt))}</>}
                </p>
                {test?.account && (
                  <p className="mt-1 text-xs text-slate-500">
                    {test.account.personType === 'JURIDICA' ? 'Pessoa jurídica' : test.account.personType === 'FISICA' ? 'Pessoa física (Pix Automático exige PJ)' : ''}
                    {test.account.status ? ` · cadastro ${test.account.status === 'APPROVED' ? 'aprovado' : test.account.status}` : ''}
                    {test.account.balance !== null ? ` · saldo ${test.account.balance.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}` : ''}
                  </p>
                )}
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={runTest} disabled={testing} className={btnSecondary}>
                  <IconRefresh className={`size-4 ${testing ? 'animate-spin' : ''}`} /> {testing ? 'Testando…' : 'Testar conexão'}
                </button>
                <button type="button" onClick={() => setConfirmRemove(true)} className="rounded-xl px-3 text-sm font-medium text-rose-600 hover:bg-rose-50">Remover</button>
              </div>
            </div>
          )}

          <fieldset>
            <legend className="mb-2 text-sm font-medium text-slate-700">Ambiente</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <Radio name="env" value="SANDBOX" checked={env === 'SANDBOX'} onChange={setEnv} title="Sandbox" text="Para testes. Nada é cobrado de verdade (api-sandbox.asaas.com)." />
              <Radio name="env" value="PRODUCTION" checked={env === 'PRODUCTION'} onChange={setEnv} title="Produção" text="Cobranças reais nos clientes (api.asaas.com)." />
            </div>
          </fieldset>

          <label className="block">
            <span className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-slate-700"><IconKey className="size-4 text-slate-400" /> Chave da API {asaas.configured && <span className="font-normal text-slate-400">(deixe em branco para manter)</span>}</span>
            <input name="apiKey" type="password" autoComplete="off" spellCheck={false} placeholder={asaas.configured ? `•••••••••••••••• ${asaas.last4}` : '$aact_…'} className={`${inputBase} font-mono`} />
            <span className="mt-1.5 block text-xs text-slate-500">No Asaas: Integrações → Chaves de API. A de produção começa com <code>$aact_prod_</code>; a do sandbox com <code>$aact_hmlg_</code>.</span>
          </label>

          <div className="flex justify-end"><Submit pending="Salvando e testando…">Salvar e testar</Submit></div>
        </form>
      </Card>

      {/* Webhook */}
      <Card>
        <CardHeader title="Webhook" subtitle="É por aqui que o Asaas avisa pagamentos, vencimentos e o Pix Automático. Configurado sozinho ao salvar a chave." action={<IconActivity className="size-5 text-slate-400" />} />
        <div className="space-y-4 p-5">
          {!asaas.configured ? (
            <p className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-600 ring-1 ring-slate-200">Salve a chave da API acima: o webhook é criado no Asaas automaticamente, com token próprio e todos os eventos.</p>
          ) : webhook.id && !webhook.error ? (
            <div className="flex flex-col gap-3 rounded-xl bg-emerald-50 p-4 ring-1 ring-emerald-200 sm:flex-row sm:items-center">
              <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-white text-emerald-600 ring-1 ring-emerald-200"><IconCheck className="size-5" /></div>
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-semibold text-emerald-900">Webhook configurado automaticamente ✓</p>
                <p className="text-emerald-800/80">Fila ativa, envio sequencial, eventos de cobrança e Pix Automático{webhook.syncedAt ? ` · conferido em ${formatDateTime(new Date(webhook.syncedAt))}` : ''}</p>
              </div>
              <button type="button" disabled={pending} onClick={() => start(async () => { const r = await syncWebhookAction(); toast(r.message, r.ok ? 'success' : 'error') })} className={btnSecondary}><IconRefresh className={`size-4 ${pending ? 'animate-spin' : ''}`} /> Sincronizar de novo</button>
            </div>
          ) : (
            <div className="flex flex-col gap-3 rounded-xl bg-amber-50 p-4 ring-1 ring-amber-200 sm:flex-row sm:items-center">
              <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-white text-amber-600 ring-1 ring-amber-200"><IconAlert className="size-5" /></div>
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-semibold text-amber-900">Webhook ainda não configurado</p>
                <p className="break-words text-amber-800/90">{webhook.error || 'Clique em configurar para criar o webhook no Asaas.'}</p>
              </div>
              <button type="button" disabled={pending} onClick={() => start(async () => { const r = await syncWebhookAction(); toast(r.message, r.ok ? 'success' : 'error') })} className={btnPrimary}><IconRefresh className={`size-4 ${pending ? 'animate-spin' : ''}`} /> Configurar agora</button>
            </div>
          )}
          <details className="group rounded-xl ring-1 ring-slate-200">
            <summary className="cursor-pointer select-none px-4 py-3 text-sm font-medium text-slate-600 hover:text-slate-900">Detalhes técnicos</summary>
            <div className="space-y-4 border-t border-slate-100 px-4 py-4">
              <div>
                <p className="mb-1.5 text-xs font-medium text-slate-500">URL</p>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <code className="flex-1 truncate rounded-xl bg-slate-50 px-3.5 py-2.5 font-mono text-sm text-slate-800 ring-1 ring-slate-200">{webhook.url}</code>
                  <CopyButton value={webhook.url} />
                </div>
              </div>
              <div>
                <p className="mb-1.5 text-xs font-medium text-slate-500">Token (header asaas-access-token)</p>
                {webhook.token ? (
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <code className="flex-1 truncate rounded-xl bg-slate-50 px-3.5 py-2.5 font-mono text-sm text-slate-800 ring-1 ring-slate-200">{showToken ? webhook.token : `${'•'.repeat(24)}${webhook.token.slice(-4)}`}</code>
                    <div className="flex gap-2">
                      <button type="button" onClick={() => setShowToken((s) => !s)} className={btnSecondary}>{showToken ? 'Ocultar' : 'Mostrar'}</button>
                      <button type="button" onClick={() => setConfirmToken(true)} className={btnSecondary} title="Gerar outro token"><IconRefresh className="size-4" /><span className="sr-only sm:not-sr-only">Trocar token</span></button>
                    </div>
                  </div>
                ) : <p className="text-sm text-slate-500">Gerado sozinho quando a chave é salva.</p>}
              </div>
              {webhook.id && <p className="text-xs text-slate-500">ID do webhook no Asaas: <span className="font-mono">{webhook.id}</span></p>}
            </div>
          </details>
        </div>
      </Card>

      {/* Cobrança */}
      <Card>
        <CardHeader title="Cobrança da mensalidade" subtitle="Vale para as próximas assinaturas criadas no Asaas." action={<IconWallet className="size-5 text-slate-400" />} />
        <form action={billingFormAction} className="space-y-5 p-5">
          <Alert text={billingState.error} />
          <fieldset>
            <legend className="mb-2 text-sm font-medium text-slate-700">Forma de cobrança</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <Radio name="billingPreference" value="PIX_AUTOMATICO" checked={pref === 'PIX_AUTOMATICO'} onChange={setPref} title="Pix Automático" badge={<Badge tone="indigo">Recomendado</Badge>}
                text="O cliente autoriza uma vez e o Asaas debita todo mês. Exige conta PJ elegível; senão vira assinatura Pix comum." />
              <Radio name="billingPreference" value="ASSINATURA_PIX" checked={pref === 'ASSINATURA_PIX'} onChange={setPref} title="Assinatura Pix"
                text="O Asaas gera um Pix por mês e o cliente paga manualmente (QR ou copia e cola)." />
            </div>
          </fieldset>
          <div className="grid gap-5 sm:grid-cols-3">
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-slate-700">Dia de vencimento padrão</span>
              <select name="defaultDueDay" defaultValue={billing.defaultDueDay} className={inputBase}>
                {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>Dia {d}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-slate-700">Multa por atraso <span className="font-normal text-slate-400">(opcional)</span></span>
              <div className="relative">
                <input name="finePercent" inputMode="decimal" defaultValue={billing.finePercent} placeholder="2" className={`${inputBase} pr-9`} />
                <span className="pointer-events-none absolute inset-y-0 right-3.5 flex items-center text-sm text-slate-400">%</span>
              </div>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-slate-700">Juros ao mês <span className="font-normal text-slate-400">(opcional)</span></span>
              <div className="relative">
                <input name="interestPercent" inputMode="decimal" defaultValue={billing.interestPercent} placeholder="1" className={`${inputBase} pr-9`} />
                <span className="pointer-events-none absolute inset-y-0 right-3.5 flex items-center text-sm text-slate-400">%</span>
              </div>
            </label>
          </div>
          <div className="flex justify-end"><Submit pending="Salvando…">Salvar padrões</Submit></div>
        </form>
      </Card>

      <ConfirmDialog open={confirmToken} onClose={() => setConfirmToken(false)} pending={pending} confirmLabel="Trocar token"
        title="Trocar o token do webhook?"
        text="Geramos um token novo e já atualizamos o webhook no Asaas. Se o Asaas não aceitar, o token atual continua valendo."
        onConfirm={() => start(async () => { const r = await regenerateWebhookTokenAction(); toast(r.message, r.ok ? 'success' : 'error'); setConfirmToken(false); setShowToken(true) })} />
      <ConfirmDialog open={confirmRemove} onClose={() => setConfirmRemove(false)} pending={pending} danger confirmLabel="Remover chave" title="Remover a chave do Asaas?"
        text="Novas cobranças deixam de ser geradas e a sincronização para. As assinaturas que já existem no Asaas continuam lá."
        onConfirm={() => start(async () => { const r = await removeAsaasKeyAction(); toast(r.message); setConfirmRemove(false); setTest(null) })} />
    </div>
  )
}
