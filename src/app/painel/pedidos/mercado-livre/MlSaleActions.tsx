'use client'

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useToast } from '@/components/ui/client'
import { btnSecondary } from '@/components/ui'
import { IconTruck } from '@/components/icons'
import { sendMlSaleAction } from './actions'

export default function MlSaleActions({ id, state }: { id: string; state: string }) {
  const toast = useToast()
  const router = useRouter()
  const [pending, start] = useTransition()
  const label = state === 'pix' ? 'Gerar Pix de novo' : state === 'paid_no_label' ? 'Anexar etiqueta' : 'Mandar ao Drop System'
  return (
    <button type="button" disabled={pending} className={btnSecondary}
      onClick={() => start(async () => { const r = await sendMlSaleAction(id); toast(r.message, r.ok ? 'success' : 'error'); router.refresh() })}>
      <IconTruck className="size-4" /> {pending ? 'Enviando…' : label}
    </button>
  )
}
