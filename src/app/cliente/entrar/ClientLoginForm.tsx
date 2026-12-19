'use client'

import { useActionState } from 'react'
import type { FormState } from '@/app/actions'
import { clientLoginAction } from '@/app/cliente/actions'
import { ErrorBox, Field, PasswordField, SubmitButton } from '@/components/fields'

export default function ClientLoginForm() {
  const [state, action] = useActionState<FormState, FormData>(clientLoginAction, {})
  return (
    <form action={action} className="space-y-5" noValidate>
      <ErrorBox message={state.error} />
      <Field label="E-mail" name="email" type="email" autoComplete="username" defaultValue={state.fields?.email} placeholder="voce@sualoja.com.br" autoFocus />
      <PasswordField label="Senha" name="password" autoComplete="current-password" />
      <SubmitButton pending="Entrando…">Entrar no meu painel</SubmitButton>
      <p className="text-center text-xs text-slate-400">Esqueceu a senha? Fale com o suporte da Brixly pelo WhatsApp.</p>
    </form>
  )
}
