'use client'

import { useActionState } from 'react'
import { loginAction, type FormState } from '@/app/actions'
import { ErrorBox, Field, PasswordField, SubmitButton } from '@/components/fields'

export default function LoginForm() {
  const [state, action] = useActionState<FormState, FormData>(loginAction, {})
  return (
    <form action={action} className="space-y-5" noValidate>
      <ErrorBox message={state.error} />
      <Field label="E-mail" name="email" type="email" autoComplete="username" defaultValue={state.fields?.email} placeholder="voce@empresa.com.br" autoFocus />
      <PasswordField label="Senha" name="password" autoComplete="current-password" />
      <SubmitButton pending="Entrando…">Entrar no painel</SubmitButton>
      <p className="flex items-center justify-center gap-2 pt-2 text-xs text-slate-400">
        <svg viewBox="0 0 20 20" className="size-3.5" fill="currentColor" aria-hidden><path fillRule="evenodd" d="M10 1a4.5 4.5 0 00-4.5 4.5V9H5a2 2 0 00-2 2v6a2 2 0 002 2h10a2 2 0 002-2v-6a2 2 0 00-2-2h-.5V5.5A4.5 4.5 0 0010 1zm3 8V5.5a3 3 0 10-6 0V9h6z" clipRule="evenodd" /></svg>
        Conexão segura · acesso restrito ao superadmin
      </p>
    </form>
  )
}
