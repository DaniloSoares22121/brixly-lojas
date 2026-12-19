import type { Metadata } from 'next'
import { prisma } from '@/lib/db'
import { panelContext } from '@/lib/store-context'
import AccountView from './AccountView'

export const metadata: Metadata = { title: 'Minha conta' }
export const dynamic = 'force-dynamic'

export default async function ContaPage() {
  const { viewer, stores } = await panelContext()
  const c = await prisma.client.findUnique({ where: { id: viewer.client.id }, select: { name: true, email: true, whatsapp: true, cpf: true, createdAt: true, lastAccessAt: true, monthlyFeeCents: true, dueDay: true } })
  return (
    <AccountView
      support={viewer.mode === 'support'}
      client={{ name: c!.name, email: c!.email, whatsapp: c!.whatsapp, cpf: c!.cpf, createdAt: c!.createdAt.toISOString(), monthlyFeeCents: c!.monthlyFeeCents, dueDay: c!.dueDay }}
      stores={stores.map((s) => ({ name: s.name, slug: s.slug, status: s.status }))}
    />
  )
}
