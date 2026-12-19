import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import AuthShell from '@/components/AuthShell'
import { currentSuperadmin, hasSuperadmin } from '@/lib/auth'
import LoginForm from './LoginForm'

export const metadata: Metadata = { title: 'Entrar' }
export const dynamic = 'force-dynamic'

export default async function EntrarPage() {
  if (!(await hasSuperadmin())) redirect('/primeiro-acesso')
  if (await currentSuperadmin()) redirect('/admin')
  return (
    <AuthShell title="Bem-vindo de volta" subtitle="Entre com seu e-mail e senha de superadmin.">
      <LoginForm />
    </AuthShell>
  )
}
