import { redirect } from 'next/navigation'
import { currentSuperadmin, hasSuperadmin } from '@/lib/auth'

export const dynamic = 'force-dynamic'

export default async function Home() {
  if (!(await hasSuperadmin())) redirect('/primeiro-acesso')
  redirect((await currentSuperadmin()) ? '/admin' : '/entrar')
}
