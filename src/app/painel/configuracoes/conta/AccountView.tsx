'use client'

import { useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { PasswordField } from '@/components/fields'
import { useToast } from '@/components/ui/client'
import { Badge, Card, CardHeader, btnPrimary, inputBase } from '@/components/ui'
import { IconAlert, IconLock } from '@/components/icons'
import { formatCents, formatDate, maskCpf, maskPhone } from '@/lib/format'
import { changePasswordAction, saveProfileAction } from './actions'

function Err({ msg }: { msg?: string }) {
  return msg ? <span className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-rose-600"><IconAlert className="size-3.5" />{msg}</span> : null
}

export default function AccountView({ support, client, stores }: {
  support: boolean
  client: { name: string; email: string; whatsapp: string; cpf: string; createdAt: string; monthlyFeeCents: number; dueDay: number }
  stores: { name: string; slug: string; status: string }[]
}) {
  const toast = useToast()
  const router = useRouter()
  const [pending, start] = useTransition()
  const [pErr, setPErr] = useState<Record<string, string>>({})
  const [wErr, setWErr] = useState<Record<string, string>>({})
  const [wa, setWa] = useState(maskPhone(client.whatsapp))
  const pwForm = useRef<HTMLFormElement>(null)

  return (
    <div className="grid gap-6 subir lg:grid-cols-2">
      <Card>
        <CardHeader title="Dados do lojista" subtitle={`Cliente Brixly desde ${formatDate(new Date(client.createdAt))}`} />
        <form className="space-y-4 p-5" noValidate onSubmit={(e) => {
          e.preventDefault()
          const fd = new FormData(e.currentTarget)
          fd.set('whatsapp', wa)
          start(async () => { const r = await saveProfileAction(fd); setPErr(r.errors || {}); toast(r.message, r.ok ? 'success' : 'error'); if (r.ok) router.refresh() })
        }}>
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-slate-700">Nome</span>
            <input name="name" defaultValue={client.name} className={inputBase} />
            <Err msg={pErr.name} />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-slate-700">WhatsApp</span>
            <input value={wa} onChange={(e) => setWa(maskPhone(e.target.value))} inputMode="tel" className={inputBase} />
            <Err msg={pErr.whatsapp} />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <div><p className="mb-1.5 text-sm font-medium text-slate-700">E-mail de acesso</p><p className="truncate rounded-xl bg-slate-50 px-3.5 py-2.5 text-sm text-slate-600 ring-1 ring-inset ring-slate-200">{client.email}</p></div>
            <div><p className="mb-1.5 text-sm font-medium text-slate-700">CPF</p><p className="rounded-xl bg-slate-50 px-3.5 py-2.5 font-mono text-sm text-slate-600 ring-1 ring-inset ring-slate-200">{maskCpf(client.cpf)}</p></div>
          </div>
          <p className="text-xs text-slate-500">Para mudar o e-mail ou o CPF, fale com o suporte da Brixly.</p>
          <div className="flex justify-end"><button disabled={pending} className={btnPrimary}>{pending ? 'Salvando…' : 'Salvar dados'}</button></div>
        </form>
      </Card>

      <div className="space-y-6">
        <Card>
          <CardHeader title="Trocar senha" subtitle="Ao trocar, os outros aparelhos são desconectados." />
          {support ? (
            <p className="flex items-center gap-2 p-5 text-sm text-slate-500"><IconLock className="size-4" /> No modo suporte a senha do lojista não pode ser trocada.</p>
          ) : (
            <form ref={pwForm} className="space-y-4 p-5" noValidate onSubmit={(e) => {
              e.preventDefault()
              const fd = new FormData(e.currentTarget)
              start(async () => {
                const r = await changePasswordAction(fd)
                setWErr(r.errors || {})
                toast(r.message, r.ok ? 'success' : 'error')
                if (r.ok) pwForm.current?.reset()
              })
            }}>
              <div><PasswordField name="current" label="Senha atual" autoComplete="current-password" /><Err msg={wErr.current} /></div>
              <div><PasswordField name="password" label="Nova senha" autoComplete="new-password" /><Err msg={wErr.password} /></div>
              <div><PasswordField name="confirm" label="Repita a nova senha" autoComplete="new-password" /><Err msg={wErr.confirm} /></div>
              <p className="text-xs text-slate-500">Mínimo 10 caracteres, com letras e números.</p>
              <div className="flex justify-end"><button disabled={pending} className={btnPrimary}>{pending ? 'Trocando…' : 'Trocar senha'}</button></div>
            </form>
          )}
        </Card>
        <Card>
          <CardHeader title="Plano Brixly" />
          <dl className="space-y-3 p-5 text-sm">
            <div className="flex justify-between"><dt className="text-slate-500">Mensalidade</dt><dd className="font-semibold tabular-nums">{formatCents(client.monthlyFeeCents)}</dd></div>
            <div className="flex justify-between"><dt className="text-slate-500">Vencimento</dt><dd className="font-semibold">Dia {client.dueDay}</dd></div>
            <div>
              <dt className="mb-2 text-slate-500">Suas lojas</dt>
              <dd className="space-y-2">{stores.map((s) => <p key={s.slug} className="flex items-center justify-between gap-2"><span className="truncate font-medium text-slate-800">{s.name}</span>{s.status === 'ACTIVE' ? <Badge tone="green">Ativa</Badge> : <Badge tone="slate">Inativa</Badge>}</p>)}</dd>
            </div>
          </dl>
        </Card>
      </div>
    </div>
  )
}
