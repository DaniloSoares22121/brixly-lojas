import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import AuthShell from '@/components/AuthShell'
import { hasSuperadmin } from '@/lib/auth'
import SetupForm from './SetupForm'

export const metadata: Metadata = { title: 'Primeiro acesso' }
export const dynamic = 'force-dynamic'

export default async function PrimeiroAcessoPage() {
  if (await hasSuperadmin()) redirect('/entrar')
  return (
    <AuthShell badge="Primeiro acesso" title="Crie o superadmin" subtitle="É a conta dona do sistema. Depois desta, esta tela não aparece mais.">
      <SetupForm />
    </AuthShell>
  )
}
