import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import AuthShell from '@/components/AuthShell'
import { currentClient } from '@/lib/client-auth'
import ClientLoginForm from './ClientLoginForm'

export const metadata: Metadata = { title: 'Entrar — Lojista' }
export const dynamic = 'force-dynamic'

export default async function ClienteEntrarPage() {
  if (await currentClient()) redirect('/painel')
  return (
    <AuthShell badge="Área do lojista" title="Entre na sua loja" subtitle="Use o e-mail e a senha que a Brixly enviou para você." variant="client">
      <ClientLoginForm />
    </AuthShell>
  )
}
