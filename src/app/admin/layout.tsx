import { cookies } from 'next/headers'
import AdminShell from '@/components/admin/AdminShell'
import { ToastProvider } from '@/components/ui/client'
import { requireSuperadmin } from '@/lib/auth'

export const dynamic = 'force-dynamic'

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requireSuperadmin()
  const collapsed = (await cookies()).get('bl_sidebar')?.value === '1'
  return (
    <ToastProvider>
      <AdminShell user={{ name: user.name, email: user.email }} initialCollapsed={collapsed}>
        {children}
      </AdminShell>
    </ToastProvider>
  )
}
