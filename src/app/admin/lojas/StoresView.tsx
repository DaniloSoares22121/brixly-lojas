'use client'

import { startTransition, useActionState, useEffect, useState, useTransition } from 'react'
import FilterBar from '@/components/admin/FilterBar'
import { ActionsMenu, Dialog, useToast } from '@/components/ui/client'
import { Badge, Card, EmptyState, StatCard, btnPrimary, btnSecondary, inputBase } from '@/components/ui'
import { IconBag, IconPlus, IconStore, IconTrendUp, IconCash, IconLock, IconUnlock, IconAlert } from '@/components/icons'
import { formatCents, formatDate, slugify } from '@/lib/format'
import { createStoreAction, setStoreStatusAction, type StoreFormState } from './actions'

type StoreRow = { id: string; name: string; slug: string; status: 'ACTIVE' | 'INACTIVE'; createdAt: string; client: { id: string; name: string }; monthCents: number; totalCents: number }

export default function StoresView({ stores, clients, filters, counts, sums }: {
  stores: StoreRow[]
  clients: { id: string; name: string }[]
  filters: { q: string; clientId: string; status: string }
  counts: { all: number; ACTIVE: number; INACTIVE: number }
  sums: { month: number; total: number }
}) {
  const toast = useToast()
  const [creating, setCreating] = useState(0)
  const [, start] = useTransition()
  const filtered = !!(filters.q || filters.clientId || filters.status)

  const toggle = (s: StoreRow) => start(async () => {
    const r = await setStoreStatusAction(s.id, s.status !== 'ACTIVE')
    toast(r.message)
  })

  const newBtn = (
    <button onClick={() => setCreating((n) => n + 1)} className={btnPrimary} disabled={!clients.length} title={!clients.length ? 'Cadastre um cliente primeiro' : undefined}>
      <IconPlus className="size-4" /> Nova loja
    </button>
  )

  return (
    <div className="space-y-6 subir">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="sr-only">Lojas</h2>
          <p className="text-sm text-slate-500">{counts.all} {counts.all === 1 ? 'loja' : 'lojas'} · {counts.ACTIVE} ativas</p>
        </div>
        {newBtn}
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Lojas ativas" value={counts.ACTIVE} hint={`${counts.INACTIVE} inativas`} icon={<IconStore className="size-5" />} tone="indigo" />
        <StatCard label="Faturamento no mês" value={formatCents(sums.month)} hint="Pedidos pagos neste mês" icon={<IconTrendUp className="size-5" />} tone="emerald" />
        <StatCard label="Faturamento total" value={formatCents(sums.total)} hint="Desde o início" icon={<IconCash className="size-5" />} tone="fuchsia" />
      </div>

      <FilterBar placeholder="Buscar loja por nome ou endereço" q={filters.q}
        tabs={{ name: 'status', value: filters.status, options: [
          { value: '', label: 'Todas', count: counts.all },
          { value: 'ACTIVE', label: 'Ativas', count: counts.ACTIVE },
          { value: 'INACTIVE', label: 'Inativas', count: counts.INACTIVE },
        ] }}
        selects={[{ name: 'cliente', label: 'Filtrar por cliente', value: filters.clientId, options: [{ value: '', label: 'Todos os clientes' }, ...clients.map((c) => ({ value: c.id, label: c.name }))] }]} />

      <Card className="overflow-hidden">
        {stores.length === 0 ? (
          filtered ? (
            <EmptyState icon={<IconStore className="size-6" />} title="Nenhuma loja encontrada" text="Nenhuma loja bate com a busca ou os filtros escolhidos." />
          ) : (
            <EmptyState icon={<IconBag className="size-6" />} title="Nenhuma loja por aqui ainda"
              text={clients.length ? 'Quando os lojistas criarem as lojas, elas aparecem aqui com o faturamento de cada uma. Você também pode criar uma agora.' : 'Cadastre um cliente primeiro; depois as lojas dele aparecem aqui com o faturamento de cada uma.'}
              action={clients.length ? newBtn : undefined} />
          )
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/60 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <th scope="col" className="px-5 py-3">Loja</th>
                  <th scope="col" className="px-4 py-3">Cliente dono</th>
                  <th scope="col" className="px-4 py-3 text-right">Faturamento no mês</th>
                  <th scope="col" className="px-4 py-3 text-right">Faturamento total</th>
                  <th scope="col" className="px-4 py-3">Status</th>
                  <th scope="col" className="px-4 py-3">Criada em</th>
                  <th scope="col" className="w-14 px-3 py-3"><span className="sr-only">Ações</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {stores.map((s) => (
                  <tr key={s.id} className="transition hover:bg-slate-50/70">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-3">
                        <span className="grid size-9 place-items-center rounded-xl bg-gradient-to-br from-indigo-50 to-fuchsia-50 text-indigo-600 ring-1 ring-indigo-100"><IconStore className="size-4" /></span>
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-slate-900">{s.name}</p>
                          <a href={`https://${s.slug}.brixly.com.br`} target="_blank" rel="noopener" className="block truncate font-mono text-xs text-slate-500 hover:text-indigo-600">{s.slug}.brixly.com.br</a>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-slate-700">{s.client.name}</td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-right font-semibold tabular-nums text-slate-900">{formatCents(s.monthCents)}</td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-right tabular-nums text-slate-600">{formatCents(s.totalCents)}</td>
                    <td className="px-4 py-3.5">{s.status === 'ACTIVE' ? <Badge tone="green">Ativa</Badge> : <Badge tone="slate">Inativa</Badge>}</td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-slate-600">{formatDate(new Date(s.createdAt))}</td>
                    <td className="px-3 py-3.5 text-right">
                      <ActionsMenu label={`Ações da loja ${s.name}`} items={[
                        s.status === 'ACTIVE'
                          ? { label: 'Desativar loja', icon: <IconLock className="size-4" />, onSelect: () => toggle(s), danger: true }
                          : { label: 'Ativar loja', icon: <IconUnlock className="size-4" />, onSelect: () => toggle(s) },
                      ]} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {creating > 0 && <NewStoreDialog key={creating} clients={clients} defaultClient={filters.clientId} onClose={() => setCreating(0)} />}
    </div>
  )
}

function Submit({ pending }: { pending: boolean }) {
  return <button type="submit" disabled={pending} className={btnPrimary}>{pending ? 'Criando…' : 'Criar loja'}</button>
}

function NewStoreDialog({ clients, defaultClient, onClose }: { clients: { id: string; name: string }[]; defaultClient: string; onClose: () => void }) {
  const toast = useToast()
  const [state, action, pending] = useActionState<StoreFormState, FormData>(createStoreAction, {})
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [slugTouched, setSlugTouched] = useState(false)
  const [clientId, setClientId] = useState(defaultClient)
  useEffect(() => {
    if (state.ok) { toast(state.message || 'Loja criada!'); onClose() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state])
  const err = state.errors || {}
  const Err = ({ k }: { k: string }) => err[k] ? <p className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-rose-600"><IconAlert className="size-3.5" />{err[k]}</p> : null
  return (
    <Dialog open onClose={onClose} title="Nova loja">
      <form className="space-y-4" noValidate onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); startTransition(() => action(fd)) }}>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-slate-700">Cliente dono</span>
          <select name="clientId" value={clientId} onChange={(e) => setClientId(e.target.value)} className={inputBase}>
            <option value="">Escolha…</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <Err k="clientId" />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-slate-700">Nome da loja</span>
          <input name="name" value={name} onChange={(e) => { setName(e.target.value); if (!slugTouched) setSlug(slugify(e.target.value).slice(0, 40).replace(/-+$/, '')) }} placeholder="Ex.: Moda da Maria" className={inputBase} />
          <Err k="name" />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-slate-700">Endereço da loja</span>
          <div className="flex items-center rounded-xl bg-white shadow-sm ring-1 ring-inset ring-slate-200 focus-within:ring-2 focus-within:ring-indigo-500">
            <input name="slug" value={slug} maxLength={40} onChange={(e) => { setSlugTouched(true); setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '')) }} placeholder="moda-da-maria" className="block w-full rounded-xl border-0 bg-transparent py-2.5 pl-3.5 pr-1 font-mono text-sm outline-none" />
            <span className="pr-3.5 text-sm text-slate-400">.brixly.com.br</span>
          </div>
          <Err k="slug" />
        </label>
        <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} className={btnSecondary}>Cancelar</button>
          <Submit pending={pending} />
        </div>
      </form>
    </Dialog>
  )
}
