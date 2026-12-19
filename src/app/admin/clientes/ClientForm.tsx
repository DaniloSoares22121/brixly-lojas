'use client'

import { startTransition, useActionState, useEffect, useId, useState } from 'react'
import { saveClientAction, type ClientFormState } from './actions'
import { FullScreenModal, useToast } from '@/components/ui/client'
import { btnPrimary, btnSecondary, inputBase } from '@/components/ui'
import { IconAlert, IconCheck } from '@/components/icons'
import { isValidCpf, isValidPhone, maskCpf, maskMoneyInput, maskPhone } from '@/lib/format'

export interface EditableClient {
  id: string
  name: string
  email: string
  whatsapp: string
  cpf: string
  monthlyFeeCents: number
  dueDay: number
  notes: string | null
}

function strength(p: string) {
  let s = 0
  if (p.length >= 8) s++
  if (p.length >= 12) s++
  if (/[a-z]/.test(p) && /[A-Z]/.test(p)) s++
  if (/\d/.test(p)) s++
  if (/[^A-Za-z0-9]/.test(p)) s++
  return Math.min(s, 4)
}
const LABELS = ['Muito fraca', 'Fraca', 'Razoável', 'Boa', 'Forte']
const COLORS = ['bg-rose-500', 'bg-orange-500', 'bg-amber-400', 'bg-lime-500', 'bg-emerald-500']

function FormField({ label, error, hint, children, htmlFor, valid }: { label: string; error?: string; hint?: string; children: React.ReactNode; htmlFor: string; valid?: boolean }) {
  return (
    <div>
      <label htmlFor={htmlFor} className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-slate-700">
        {label}
        {valid && !error && <IconCheck className="size-3.5 text-emerald-500" />}
      </label>
      {children}
      {error ? (
        <p id={`${htmlFor}-err`} className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-rose-600"><IconAlert className="size-3.5" />{error}</p>
      ) : hint ? (
        <p className="mt-1.5 text-xs text-slate-500">{hint}</p>
      ) : null}
    </div>
  )
}

function Section({ title, text, children }: { title: string; text: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-6 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70 sm:p-6 md:grid-cols-[220px_1fr]">
      <div>
        <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
        <p className="mt-1 text-xs leading-relaxed text-slate-500">{text}</p>
      </div>
      <div className="grid gap-5 sm:grid-cols-2">{children}</div>
    </section>
  )
}

function Submit({ editing, pending }: { editing: boolean; pending: boolean }) {
  return (
    <button type="submit" form="client-form" disabled={pending} className={`${btnPrimary} sm:min-w-44`}>
      {pending && <span className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden />}
      {pending ? 'Salvando…' : editing ? 'Salvar alterações' : 'Cadastrar cliente'}
    </button>
  )
}

export default function ClientFormModal({ open, onClose, client, defaultDueDay }: { open: boolean; onClose: () => void; client: EditableClient | null; defaultDueDay: number }) {
  const editing = !!client
  const toast = useToast()
  const [state, action, pending] = useActionState<ClientFormState, FormData>(saveClientAction, {})
  const uid = useId()
  const f = (n: string) => `${uid}-${n}`

  const [name, setName] = useState(client?.name ?? '')
  const [whatsapp, setWhatsapp] = useState(client ? maskPhone(client.whatsapp) : '')
  const [cpf, setCpf] = useState(client ? maskCpf(client.cpf) : '')
  const [email, setEmail] = useState(client?.email ?? '')
  const [pw, setPw] = useState('')
  const [confirm, setConfirm] = useState('')
  const [fee, setFee] = useState(client ? maskMoneyInput(String(client.monthlyFeeCents)) : '')
  const [dueDay, setDueDay] = useState(String(client?.dueDay ?? defaultDueDay))
  const [notes, setNotes] = useState(client?.notes ?? '')
  const [touched, setTouched] = useState<Record<string, boolean>>({})

  useEffect(() => {
    if (state.ok) {
      toast(state.message || 'Salvo!')
      if (state.warning) toast(state.warning, 'info')
      onClose()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state])

  const err = state.errors || {}
  const s = strength(pw)
  const cpfDigits = cpf.replace(/\D/g, '')
  const localCpfError = touched.cpf && cpfDigits.length === 11 && !isValidCpf(cpf) ? 'CPF inválido. Confira os números.' : undefined
  const localPhoneError = touched.whatsapp && whatsapp && !isValidPhone(whatsapp) ? 'WhatsApp incompleto.' : undefined
  const localConfirmError = confirm && pw !== confirm ? 'As senhas não conferem.' : undefined
  const blur = (k: string) => () => setTouched((t) => ({ ...t, [k]: true }))
  const ring = (e?: string) => (e ? `${inputBase} ring-rose-300 focus:ring-rose-500` : inputBase)

  return (
    <FullScreenModal open={open} onClose={onClose}
      title={editing ? `Editar ${client!.name}` : 'Novo cliente'}
      subtitle={editing ? 'Altere os dados e salve. A senha só muda se você preencher.' : 'Cadastre o lojista com o login e a senha que ele vai usar.'}
      footer={<><button type="button" onClick={onClose} className={btnSecondary}>Cancelar</button><Submit editing={editing} pending={pending} /></>}>
      <form id="client-form" noValidate className="space-y-6"
        // Envio manual: evita o reset automático do formulário (perderia o que foi digitado ao mostrar erros).
        onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); startTransition(() => action(fd)) }}>
        {client && <input type="hidden" name="id" value={client.id} />}
        {state.message && !state.ok && (
          <div role="alert" className="flex items-center gap-3 rounded-xl bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700 ring-1 ring-rose-200">
            <IconAlert className="size-4 shrink-0" /> {state.message}
          </div>
        )}

        <Section title="Dados do cliente" text="Quem é o lojista. O CPF é conferido pelos dígitos verificadores e não pode repetir.">
          <div className="sm:col-span-2">
            <FormField label="Nome completo" htmlFor={f('name')} error={err.name}>
              <input id={f('name')} name="name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" placeholder="Maria da Silva" className={ring(err.name)} aria-invalid={!!err.name} autoFocus />
            </FormField>
          </div>
          <FormField label="WhatsApp" htmlFor={f('whatsapp')} error={err.whatsapp || localPhoneError} valid={isValidPhone(whatsapp)}>
            <input id={f('whatsapp')} name="whatsapp" inputMode="tel" value={whatsapp} onChange={(e) => setWhatsapp(maskPhone(e.target.value))} onBlur={blur('whatsapp')} placeholder="(11) 98765-4321" className={ring(err.whatsapp || localPhoneError)} aria-invalid={!!(err.whatsapp || localPhoneError)} />
          </FormField>
          <FormField label="CPF" htmlFor={f('cpf')} error={err.cpf || localCpfError} valid={isValidCpf(cpf)}>
            <input id={f('cpf')} name="cpf" inputMode="numeric" value={cpf} onChange={(e) => setCpf(maskCpf(e.target.value))} onBlur={blur('cpf')} placeholder="000.000.000-00" className={ring(err.cpf || localCpfError)} aria-invalid={!!(err.cpf || localCpfError)} />
          </FormField>
        </Section>

        <Section title="Acesso" text="Login e senha que o cliente usa em /cliente/entrar. Você define e repassa para ele.">
          <div className="sm:col-span-2">
            <FormField label="E-mail de login" htmlFor={f('email')} error={err.email}>
              <input id={f('email')} name="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" placeholder="cliente@email.com" className={ring(err.email)} aria-invalid={!!err.email} />
            </FormField>
          </div>
          <div>
            <FormField label={editing ? 'Nova senha' : 'Senha'} htmlFor={f('password')} error={err.password} hint={editing ? 'Deixe em branco para manter a senha atual.' : undefined}>
              <input id={f('password')} name="password" type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" placeholder={editing ? 'Deixe em branco para manter' : 'Mín. 8, letras e números'} className={ring(err.password)} aria-invalid={!!err.password} />
            </FormField>
            {pw && (
              <div className="mt-2 flex items-center gap-3" aria-live="polite">
                <div className="flex flex-1 gap-1.5" aria-hidden>
                  {[0, 1, 2, 3].map((i) => <span key={i} className={`h-1.5 flex-1 rounded-full transition-colors ${i < Math.max(s, 1) ? COLORS[s] : 'bg-slate-200'}`} />)}
                </div>
                <span className="whitespace-nowrap text-xs text-slate-500">{LABELS[s]}</span>
              </div>
            )}
          </div>
          <FormField label="Confirme a senha" htmlFor={f('confirm')} error={err.confirm || localConfirmError} valid={!!pw && pw === confirm}>
            <input id={f('confirm')} name="confirm" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" placeholder="Repita a senha" className={ring(err.confirm || localConfirmError)} aria-invalid={!!(err.confirm || localConfirmError)} />
          </FormField>
        </Section>

        <Section title="Mensalidade" text="Cobrada todo mês via Pix pelo Asaas (Pix Automático quando a conta permite).">
          <FormField label="Valor da mensalidade" htmlFor={f('fee')} error={err.monthlyFee}>
            <div className="relative">
              <span className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-sm font-medium text-slate-400">R$</span>
              <input id={f('fee')} name="monthlyFee" inputMode="numeric" value={fee} onChange={(e) => setFee(maskMoneyInput(e.target.value))} placeholder="0,00" className={`${ring(err.monthlyFee)} pl-10 tabular-nums`} aria-invalid={!!err.monthlyFee} />
            </div>
          </FormField>
          <FormField label="Dia de vencimento" htmlFor={f('due')} error={err.dueDay}>
            <select id={f('due')} name="dueDay" value={dueDay} onChange={(e) => setDueDay(e.target.value)} className={ring(err.dueDay)}>
              {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>Todo dia {d}</option>)}
            </select>
          </FormField>
        </Section>

        <Section title="Observações" text="Anotações internas. O cliente não vê.">
          <div className="sm:col-span-2">
            <FormField label="Observações" htmlFor={f('notes')} error={err.notes}>
              <textarea id={f('notes')} name="notes" rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} placeholder="Ex.: indicado pelo João, negociar desconto em março…" className={ring(err.notes)} />
            </FormField>
          </div>
        </Section>
      </form>
    </FullScreenModal>
  )
}
