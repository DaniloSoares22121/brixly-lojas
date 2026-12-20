import { mlConfig } from '@/lib/mercadolivre/client'
import SettingsTabs from './SettingsTabs'

export default function ConfiguracoesLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <SettingsTabs mercadoLivre={mlConfig().ready} />
      {children}
    </div>
  )
}
