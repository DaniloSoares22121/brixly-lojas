'use client'

import { useActionState, useState } from 'react'
import { setupAction, type FormState } from '@/app/actions'
import { ErrorBox, Field, PasswordField, SubmitButton } from '@/components/fields'

function strength(p: string) {
  let s = 0
  if (p.length >= 10) s++
  if (p.length >= 14) s++
  if (/[a-z]/.test(p) && /[A-Z]/.test(p)) s++
  if (/\d/.test(p)) s++
  if (/[^A-Za-z0-9]/.test(p)) s++
  return Math.min(s, 4)
}
const LABELS = ['Muito fraca', 'Fraca', 'Razoável', 'Boa', 'Forte']
const COLORS = ['bg-rose-500', 'bg-orange-500', 'bg-amber-400', 'bg-lime-500', 'bg-emerald-500']

export default function SetupForm() {
  const [state, action] = useActionState<FormState, FormData>(setupAction, {})
  const [pw, setPw] = useState('')
  const s = strength(pw)
  return (
    <form action={action} className="space-y-5" noValidate>
      <ErrorBox message={state.error} />
      <Field label="Seu nome" name="name" autoComplete="name" defaultValue={state.fields?.name} placeholder="Danilo" autoFocus />
      <Field label="E-mail" name="email" type="email" autoComplete="username" defaultValue={state.fields?.email} placeholder="voce@empresa.com.br" />
      <div>
        <PasswordField label="Senha" name="password" autoComplete="new-password" onChange={setPw} />
        <div className="mt-2 flex items-center gap-3">
          <div className="flex flex-1 gap-1.5" aria-hidden>
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className={`h-1.5 flex-1 rounded-full transition-colors ${pw && i < Math.max(s, 1) ? COLORS[s] : 'bg-slate-200'}`} />
            ))}
          </div>
          <span className="whitespace-nowrap text-right text-xs text-slate-500">{pw ? LABELS[s] : 'Mín. 10 caracteres'}</span>
        </div>
      </div>
      <PasswordField label="Confirme a senha" name="confirm" autoComplete="new-password" />
      <Field label="Código de instalação" name="code" autoComplete="off" placeholder="Código recebido na instalação" hint="Protege este primeiro acesso: só quem tem o código cria o superadmin." />
      <SubmitButton pending="Criando…">Criar superadmin e entrar</SubmitButton>
    </form>
  )
}
