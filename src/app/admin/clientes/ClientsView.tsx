'use client'

import { useState, useTransition } from 'react'
import FilterBar from '@/components/admin/FilterBar'
import { ActionsMenu, ConfirmDialog, useToast } from '@/components/ui/client'
import { Avatar, Badge, Card, EmptyState, btnPrimary } from '@/components/ui'
import { IconEdit, IconLifebuoy, IconLock, IconPlus, IconUnlock, IconUsers, IconWhatsapp } from '@/components/icons'
import { formatCents, formatDateTime, maskCpf, maskPhone, timeAgo, waLink } from '@/lib/format'
import ClientFormModal, { type EditableClient } from './ClientForm'
import { setClientBlockedAction, startSupportAction } from './actions'

type Row = EditableClient & { lastAccessAt: string | null; status: 'ACTIVE' | 'BLOCKED'; createdAt: string }

export default function ClientsView({ clients, counts, filters, defaultDueDay }: {
  clients: Row[]
  counts: { all: number; ACTIVE: number; BLOCKED: number }
  filters: { q: string; status: string }
  defaultDueDay: number
}) {
  const toast = useToast()
  const [modal, setModal] = useState<{ open: boolean; client: Row | null; key: number }>({ open: false, client: null, key: 0 })
  const [confirm, setConfirm] = useState<Row | null>(null)
  const [pending, start] = useTransition()

  const openNew = () => setModal((m) => ({ open: true, client: null, key: m.key + 1 }))
  const openEdit = (c: Row) => setModal((m) => ({ open: true, client: c, key: m.key + 1 }))

  function doBlock() {
    if (!confirm) return
    const c = confirm
    start(async () => {
      const r = await setClientBlockedAction(c.id, c.status === 'ACTIVE')
      toast(r.message, r.ok ? 'success' : 'error')
      setConfirm(null)
    })
  }

  function support(c: Row) {
    start(async () => {
      const r = await startSupportAction(c.id)
      if (r && !r.ok) toast(r.message, 'error')
    })
  }

  const filtered = !!(filters.q || filters.status)

  return (
    <div className="space-y-6 subir">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="sr-only">Clientes</h2>
          <p className="text-sm text-slate-500">{counts.all} {counts.all === 1 ? 'cliente cadastrado' : 'clientes cadastrados'} · {counts.ACTIVE} ativos · {counts.BLOCKED} bloqueados</p>
        </div>
        <button onClick={openNew} className={btnPrimary}><IconPlus className="size-4" /> Novo cliente</button>
      </div>

      <FilterBar placeholder="Buscar por nome, e-mail, CPF ou WhatsApp" q={filters.q}
        tabs={{ name: 'status', value: filters.status, options: [
          { value: '', label: 'Todos', count: counts.all },
          { value: 'ACTIVE', label: 'Ativos', count: counts.ACTIVE },
          { value: 'BLOCKED', label: 'Bloqueados', count: counts.BLOCKED },
        ] }} />

      <Card className="overflow-hidden">
        {clients.length === 0 ? (
          filtered ? (
            <EmptyState icon={<IconUsers className="size-6" />} title="Nenhum cliente encontrado" text="Ajuste a busca ou o filtro de status para ver mais resultados." />
          ) : (
            <EmptyState icon={<IconUsers className="size-6" />} title="Nenhum cliente ainda" text="Cadastre o primeiro lojista com login, senha e mensalidade. A cobrança via Pix é criada no Asaas automaticamente."
              action={<button onClick={openNew} className={btnPrimary}><IconPlus className="size-4" /> Cadastrar primeiro cliente</button>} />
          )
        ) : (
          <>
            {/* Tabela (telas médias e grandes) */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/60 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    <th scope="col" className="px-5 py-3">Nome</th>
                    <th scope="col" className="px-4 py-3">WhatsApp</th>
                    <th scope="col" className="px-4 py-3">CPF</th>
                    <th scope="col" className="px-4 py-3">Último acesso</th>
                    <th scope="col" className="px-4 py-3 text-right">Mensalidade</th>
                    <th scope="col" className="px-4 py-3">Status</th>
                    <th scope="col" className="w-14 px-3 py-3"><span className="sr-only">Ações</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {clients.map((c) => (
                    <tr key={c.id} className="transition hover:bg-slate-50/70">
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          <Avatar name={c.name} size="sm" />
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-slate-900">{c.name}</p>
                            <p className="truncate text-xs text-slate-500">{c.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5">
                        <a href={waLink(c.whatsapp)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-slate-700 hover:text-emerald-600">
                          <IconWhatsapp className="size-4 text-emerald-500" /> {maskPhone(c.whatsapp)}
                        </a>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 tabular-nums text-slate-600">{maskCpf(c.cpf)}</td>
                      <td className="whitespace-nowrap px-4 py-3.5">
                        {c.lastAccessAt ? (
                          <span title={formatDateTime(new Date(c.lastAccessAt))} className="text-slate-700">{timeAgo(new Date(c.lastAccessAt))}</span>
                        ) : (
                          <span className="text-slate-400">Nunca acessou</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-right font-semibold tabular-nums text-slate-900">
                        {formatCents(c.monthlyFeeCents)}
                        <span className="block text-xs font-normal text-slate-500">vence dia {c.dueDay}</span>
                      </td>
                      <td className="px-4 py-3.5">{c.status === 'ACTIVE' ? <Badge tone="green">Ativo</Badge> : <Badge tone="red">Bloqueado</Badge>}</td>
                      <td className="px-3 py-3.5 text-right"><RowMenu c={c} onEdit={openEdit} onBlock={setConfirm} onSupport={support} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Cartões (celular) */}
            <ul className="divide-y divide-slate-100 md:hidden">
              {clients.map((c) => (
                <li key={c.id} className="flex gap-3 p-4">
                  <Avatar name={c.name} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-slate-900">{c.name}</p>
                        <p className="truncate text-xs text-slate-500">{c.email}</p>
                      </div>
                      <RowMenu c={c} onEdit={openEdit} onBlock={setConfirm} onSupport={support} />
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-600">
                      {c.status === 'ACTIVE' ? <Badge tone="green">Ativo</Badge> : <Badge tone="red">Bloqueado</Badge>}
                      <span className="font-semibold text-slate-900">{formatCents(c.monthlyFeeCents)}</span>
                      <a href={waLink(c.whatsapp)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1"><IconWhatsapp className="size-3.5 text-emerald-500" />{maskPhone(c.whatsapp)}</a>
                    </div>
                    <p className="mt-1.5 text-xs text-slate-500">CPF {maskCpf(c.cpf)} · {c.lastAccessAt ? `acessou ${timeAgo(new Date(c.lastAccessAt))}` : 'nunca acessou'}</p>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>

      {modal.open && (
        <ClientFormModal key={modal.key} open onClose={() => setModal((m) => ({ ...m, open: false }))} client={modal.client} defaultDueDay={defaultDueDay} />
      )}

      <ConfirmDialog
        open={!!confirm}
        onClose={() => setConfirm(null)}
        onConfirm={doBlock}
        pending={pending}
        danger={confirm?.status === 'ACTIVE'}
        title={confirm?.status === 'ACTIVE' ? 'Bloquear cliente?' : 'Desbloquear cliente?'}
        confirmLabel={confirm?.status === 'ACTIVE' ? 'Bloquear' : 'Desbloquear'}
        text={confirm?.status === 'ACTIVE'
          ? <><strong className="text-slate-900">{confirm?.name}</strong> não vai conseguir entrar no painel e as sessões abertas dele serão encerradas. A cobrança no Asaas continua.</>
          : <><strong className="text-slate-900">{confirm?.name}</strong> volta a conseguir entrar no painel com o e-mail e a senha atuais.</>}
      />
    </div>
  )
}

function RowMenu({ c, onEdit, onBlock, onSupport }: { c: Row; onEdit: (c: Row) => void; onBlock: (c: Row) => void; onSupport: (c: Row) => void }) {
  return (
    <ActionsMenu label={`Ações de ${c.name}`} items={[
      { label: 'Editar', icon: <IconEdit className="size-4" />, onSelect: () => onEdit(c) },
      { label: 'Entrar como suporte', icon: <IconLifebuoy className="size-4" />, onSelect: () => onSupport(c) },
      c.status === 'ACTIVE'
        ? { label: 'Bloquear', icon: <IconLock className="size-4" />, onSelect: () => onBlock(c), danger: true }
        : { label: 'Desbloquear', icon: <IconUnlock className="size-4" />, onSelect: () => onBlock(c) },
    ]} />
  )
}
