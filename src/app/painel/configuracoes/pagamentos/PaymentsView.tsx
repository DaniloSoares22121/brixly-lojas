'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ConfirmDialog, CopyButton, Toggle, useToast } from '@/components/ui/client'
import { Badge, Card, btnPrimary, btnSecondary, inputBase } from '@/components/ui'
import { IconAlert, IconCheck, IconKey, IconRefresh, IconShield, IconStar } from '@/components/icons'
import { formatDateTime } from '@/lib/format'
import { PROVIDER_LABEL, type ProviderId } from '@/lib/payments/types'
import {
  removeProviderAction, saveAsaasStoreAction, saveInfinitePayAction, saveMercadoPagoAction, setDefaultProviderAction, setProviderActiveAction, syncAsaasWebhookAction, testProviderAction,
} from './actions'

type Acc = {
  configured: boolean; active: boolean; last4: string | null; handle: string | null; accountName: string | null; checkedAt: string | null; lastError: string | null
  hasSecret: boolean; webhookOk: boolean; webhookError: string | null; webhookSyncedAt: string | null
} | null

const BRAND: Record<ProviderId, { color: string; initials: string; tagline: string }> = {
  MERCADO_PAGO: { color: 'from-sky-400 to-blue-600', initials: 'MP', tagline: 'Pix e cartão em até 12x. Checkout conhecido pelos clientes.' },
  INFINITEPAY: { color: 'from-emerald-400 to-green-600', initials: 'IP', tagline: 'Só a sua InfiniteTag. Link de pagamento com Pix e cartão.' },
  ASAAS: { color: 'from-indigo-500 to-violet-600', initials: 'AS', tagline: 'Pix, boleto e cartão. Cobrança e estorno pela API.' },
}

export default function PaymentsView({ defaultProvider, mp, ip, asaas, urls }: {
  defaultProvider: ProviderId | null; mp: Acc; ip: Acc; asaas: Acc; urls: { mp: string; asaas: string; ip: string }
}) {
  const active = [mp?.active && 'MERCADO_PAGO', ip?.active && 'INFINITEPAY', asaas?.active && 'ASAAS'].filter(Boolean) as ProviderId[]
  return (
    <div className="space-y-6 subir">
      <div className="flex flex-col gap-3 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70 sm:flex-row sm:items-center">
        <div className="grid size-11 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-600 ring-1 ring-emerald-100"><IconShield className="size-5" /></div>
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-semibold text-slate-900">Só contas de produção — dinheiro de verdade</p>
          <p className="text-slate-500">As chaves ficam cifradas (AES-256) e nunca mais aparecem inteiras. Os avisos de pagamento (webhooks) são configurados sozinhos.</p>
        </div>
        <div className="text-sm sm:text-right">
          <p className="text-xs text-slate-500">Meio padrão</p>
          <p className="font-semibold text-slate-900">{defaultProvider ? PROVIDER_LABEL[defaultProvider] : 'Nenhum'}</p>
        </div>
      </div>
      {active.length === 0 && (
        <p role="alert" className="flex items-center gap-2 rounded-xl bg-amber-50 px-4 py-3 text-sm font-medium text-amber-800 ring-1 ring-amber-200"><IconAlert className="size-4" /> Nenhum meio de pagamento ativo: a loja ainda não consegue receber.</p>
      )}

      <ProviderCard id="MERCADO_PAGO" acc={mp} isDefault={defaultProvider === 'MERCADO_PAGO'} webhookText="o endereço vai junto com cada cobrança (notification_url). Nada para configurar no Mercado Pago."
        form={(errors) => (
          <>
            <Field name="accessToken" label="Access Token de produção" placeholder={mp?.last4 ? `APP_USR-•••••••••••• ${mp.last4}` : 'APP_USR-…'} secret error={errors.accessToken}
              hint="Mercado Pago › Suas integrações › sua aplicação › Credenciais de produção › Access Token." />
            <Field name="webhookSecret" label="Assinatura secreta do webhook (opcional)" placeholder={mp?.hasSecret ? '•••••••• (salva)' : 'Deixe vazio se não tiver'} secret error={errors.webhookSecret}
              hint="Se você criou webhooks no painel do Mercado Pago, cole a assinatura secreta para validarmos o x-signature. Sem ela, cada aviso é conferido direto na API do Mercado Pago." />
          </>
        )}
        save={saveMercadoPagoAction} url={urls.mp} />

      <ProviderCard id="INFINITEPAY" acc={ip} isDefault={defaultProvider === 'INFINITEPAY'} webhookText="o endereço vai em cada link de pagamento e todo aviso é conferido na InfinitePay antes de marcar como pago."
        form={(errors) => (
          <Field name="handle" label="InfiniteTag" placeholder={ip?.handle ?? 'minhaloja'} error={errors.handle} prefix="$"
            hint="É só colocar a sua tag (aparece no app InfinitePay, ex.: $minhaloja). Não precisa de chave." defaultValue={ip?.handle ?? ''} />
        )}
        save={saveInfinitePayAction} url={null} />

      <ProviderCard id="ASAAS" acc={asaas} isDefault={defaultProvider === 'ASAAS'}
        webhookText={asaas?.webhookOk ? 'Webhook configurado automaticamente na sua conta Asaas ✓' : asaas?.webhookError || 'Criado sozinho na sua conta Asaas quando você salva a chave.'}
        webhookResync={asaas?.configured ? syncAsaasWebhookAction : undefined}
        form={(errors) => (
          <Field name="apiKey" label="Chave de API de produção" placeholder={asaas?.last4 ? `$aact_prod_•••••••• ${asaas.last4}` : '$aact_prod_…'} secret error={errors.apiKey}
            hint="Asaas › Integrações › Chaves de API. Precisa ser a de PRODUÇÃO ($aact_prod_). Chave de sandbox é recusada." />
        )}
        save={saveAsaasStoreAction} url={urls.asaas} />
    </div>
  )
}

function Field({ name, label, placeholder, hint, error, secret, prefix, defaultValue }: { name: string; label: string; placeholder: string; hint: string; error?: string; secret?: boolean; prefix?: string; defaultValue?: string }) {
  return (
    <label className="block">
      <span className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-slate-700">{secret && <IconKey className="size-4 text-slate-400" />}{label}</span>
      <div className="relative">
        {prefix && <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-sm text-slate-400">{prefix}</span>}
        <input name={name} type={secret ? 'password' : 'text'} autoComplete="off" spellCheck={false} placeholder={placeholder} defaultValue={defaultValue}
          className={`${inputBase} font-mono ${prefix ? 'pl-7' : ''}`} aria-invalid={!!error} />
      </div>
      {error ? <span className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-rose-600"><IconAlert className="size-3.5" />{error}</span> : <span className="mt-1.5 block text-xs text-slate-500">{hint}</span>}
    </label>
  )
}

function ProviderCard({ id, acc, isDefault, form, save, webhookText, webhookResync, url }: {
  id: ProviderId; acc: Acc; isDefault: boolean; form: (errors: Record<string, string>) => React.ReactNode; save: (fd: FormData) => Promise<{ ok: boolean; message: string; errors?: Record<string, string> }>
  webhookText: string; webhookResync?: () => Promise<{ ok: boolean; message: string }>; url: string | null
}) {
  const toast = useToast()
  const router = useRouter()
  const [pending, start] = useTransition()
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [editing, setEditing] = useState(!acc?.configured)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const b = BRAND[id]
  const run = (fn: () => Promise<{ ok: boolean; message: string; errors?: Record<string, string> }>, after?: (ok: boolean) => void) => start(async () => {
    const r = await fn()
    setErrors(r.errors || {})
    toast(r.message, r.ok ? 'success' : 'error')
    after?.(r.ok)
    router.refresh()
  })

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
        <span className={`grid size-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br text-sm font-black text-white shadow-lg ${b.color}`} aria-hidden>{b.initials}</span>
        <div className="min-w-0 flex-1">
          <h2 className="flex flex-wrap items-center gap-2 text-base font-semibold text-slate-900">
            {PROVIDER_LABEL[id]}
            {acc?.configured ? (acc.active ? <Badge tone="green">Ativo</Badge> : <Badge tone="slate">Desativado</Badge>) : <Badge tone="slate">Não configurado</Badge>}
            {isDefault && <Badge tone="indigo">Padrão</Badge>}
          </h2>
          <p className="mt-0.5 text-sm text-slate-500">{acc?.configured ? `${acc.accountName || 'Conta conectada'}${acc.last4 ? ` · chave …${acc.last4}` : ''}${acc.checkedAt ? ` · testado ${formatDateTime(new Date(acc.checkedAt))}` : ''}` : b.tagline}</p>
          {acc?.lastError && <p className="mt-1 text-xs font-medium text-rose-600">{acc.lastError}</p>}
        </div>
        {acc?.configured && (
          <div className="flex items-center gap-3">
            <span className="text-sm text-slate-500">Na loja</span>
            <Toggle checked={acc.active} label={`Usar ${PROVIDER_LABEL[id]} na loja`} disabled={pending} onChange={(v) => run(() => setProviderActiveAction(id, v))} />
          </div>
        )}
      </div>

      {acc?.configured && (
        <div className={`mx-5 mb-4 flex flex-col gap-2 rounded-xl px-4 py-3 text-sm ring-1 sm:flex-row sm:items-center ${id === 'ASAAS' && !acc.webhookOk ? 'bg-amber-50 text-amber-900 ring-amber-200' : 'bg-emerald-50 text-emerald-900 ring-emerald-200'}`}>
          {id === 'ASAAS' && !acc.webhookOk ? <IconAlert className="size-4 shrink-0" /> : <IconCheck className="size-4 shrink-0" />}
          <p className="min-w-0 flex-1"><strong className="font-semibold">Webhook automático{id === 'ASAAS' && !acc.webhookOk ? ' pendente' : ' ✓'}</strong> — {webhookText}</p>
          {webhookResync && <button type="button" disabled={pending} onClick={() => run(webhookResync)} className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-white/80 px-3 py-1.5 text-xs font-semibold ring-1 ring-current/20 hover:bg-white"><IconRefresh className={`size-3.5 ${pending ? 'animate-spin' : ''}`} /> Sincronizar</button>}
        </div>
      )}

      {editing ? (
        <form className="space-y-4 border-t border-slate-100 bg-slate-50/50 p-5" noValidate onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); run(() => save(fd), (ok) => ok && setEditing(false)) }}>
          {form(errors)}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            {acc?.configured && <button type="button" onClick={() => setEditing(false)} className={btnSecondary}>Cancelar</button>}
            <button type="submit" disabled={pending} className={btnPrimary}>{pending ? 'Validando…' : 'Salvar e validar'}</button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2 border-t border-slate-100 px-5 py-3">
          <button type="button" disabled={pending} onClick={() => run(() => testProviderAction(id))} className={btnSecondary}><IconRefresh className={`size-4 ${pending ? 'animate-spin' : ''}`} /> Testar conexão</button>
          <button type="button" onClick={() => setEditing(true)} className={btnSecondary}><IconKey className="size-4" /> Trocar credenciais</button>
          {acc?.active && !isDefault && <button type="button" disabled={pending} onClick={() => run(() => setDefaultProviderAction(id))} className={btnSecondary}><IconStar className="size-4" /> Tornar padrão</button>}
          <button type="button" onClick={() => setConfirmRemove(true)} className="ml-auto rounded-xl px-3 py-2 text-sm font-medium text-rose-600 hover:bg-rose-50">Remover</button>
        </div>
      )}
      {url && acc?.configured && (
        <details className="border-t border-slate-100 px-5 py-3 text-sm">
          <summary className="cursor-pointer select-none font-medium text-slate-500 hover:text-slate-800">Detalhes técnicos</summary>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <code className="flex-1 truncate rounded-xl bg-slate-50 px-3.5 py-2.5 font-mono text-xs text-slate-700 ring-1 ring-slate-200">{url}</code>
            <CopyButton value={url} label="Copiar URL" />
          </div>
          {acc.webhookSyncedAt && <p className="mt-2 text-xs text-slate-500">Webhook conferido em {formatDateTime(new Date(acc.webhookSyncedAt))}.</p>}
        </details>
      )}
      <ConfirmDialog open={confirmRemove} onClose={() => setConfirmRemove(false)} danger title={`Remover ${PROVIDER_LABEL[id]}?`} confirmLabel="Remover" pending={pending}
        text="As credenciais são apagadas daqui e a loja para de oferecer esse meio de pagamento. Pedidos já pagos não mudam."
        onConfirm={() => run(() => removeProviderAction(id), () => { setConfirmRemove(false); setEditing(true) })} />
    </Card>
  )
}
