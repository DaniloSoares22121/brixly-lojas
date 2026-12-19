'use client'

import Link from 'next/link'
import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import FilterBar from '@/components/admin/FilterBar'
import Pagination from '@/components/painel/Pagination'
import { ActionsMenu, Drawer, FormDialog, useToast } from '@/components/ui/client'
import { lookupCep } from '@/lib/cep'
import { Avatar, Badge, Card, EmptyState, btnPrimary, btnSecondary, inputBase } from '@/components/ui'
import { IconAlert, IconEdit, IconEye, IconPlus, IconReceipt, IconUserPlus, IconUsers, IconWhatsapp } from '@/components/icons'
import { formatCents, formatDate, maskCep, maskCpf, maskPhone, onlyDigits, timeAgo, waLink } from '@/lib/format'
import { orderNo, orderStage, STAGE_LABEL, STAGE_TONE } from '@/lib/order-status'
import { customerDetailsAction, saveCustomerAction } from './actions'

type Row = { id: string; name: string; email: string | null; whatsapp: string | null; cpf: string | null; city: string | null; state: string | null; orders: number; spentCents: number; lastOrderAt: string | null }
type Details = NonNullable<Awaited<ReturnType<typeof customerDetailsAction>>>

export default function CustomersView({ customers, filters, total, all, page, perPage, openId }: {
  customers: Row[]; filters: { q: string; filtro: string }; total: number; all: number; page: number; perPage: number; openId: string | null
}) {
  const [open, setOpen] = useState<string | null>(openId)
  const [editing, setEditing] = useState<Details | 'new' | null>(null)
  const filtered = !!(filters.q || filters.filtro)
  const newBtn = <button onClick={() => setEditing('new')} className={btnPrimary}><IconPlus className="size-4" /> Novo cliente</button>
  const openEdit = async (id: string) => { const d = await customerDetailsAction(id); if (d) setEditing(d) }
  const menu = (c: Row) => (
    <ActionsMenu label={`Ações de ${c.name}`} items={[
      { label: 'Visualizar', icon: <IconEye className="size-4" />, onSelect: () => setOpen(c.id) },
      { label: 'Editar', icon: <IconEdit className="size-4" />, onSelect: () => openEdit(c.id) },
      { label: 'Ver pedidos', icon: <IconReceipt className="size-4" />, onSelect: () => { window.location.href = `/painel/pedidos?q=${encodeURIComponent(c.name)}` } },
      ...(c.whatsapp ? [{ label: 'Abrir WhatsApp', icon: <IconWhatsapp className="size-4" />, onSelect: () => window.open(waLink(c.whatsapp!), '_blank', 'noopener') }] : []),
    ]} />
  )

  return (
    <div className="space-y-6 subir">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <p className="text-sm text-slate-500">{all} {all === 1 ? 'cliente' : 'clientes'} na loja</p>
        {newBtn}
      </div>
      <FilterBar placeholder="Buscar por nome, e-mail, WhatsApp, CPF ou cidade" q={filters.q}
        tabs={{ name: 'filtro', value: filters.filtro, options: [
          { value: '', label: 'Todos' }, { value: 'compraram', label: 'Já compraram' }, { value: 'recorrentes', label: 'Recorrentes' }, { value: 'sem-pedido', label: 'Sem pedido' },
        ] }} />

      <Card className="overflow-hidden">
        {customers.length === 0 ? (
          filtered ? <EmptyState icon={<IconUsers className="size-6" />} title="Ninguém encontrado" text="Nenhum cliente bate com a busca ou o filtro." />
            : <EmptyState icon={<IconUserPlus className="size-6" />} title="Nenhum cliente ainda" text="Quem comprar na sua loja entra aqui sozinho. Você também pode cadastrar clientes à mão (ex.: vendas pelo WhatsApp)." action={newBtn} />
        ) : (
          <>
            <ul className="divide-y divide-slate-100 md:hidden">
              {customers.map((c) => (
                <li key={c.id}>
                  <div className="flex items-center gap-1 pr-2"><button onClick={() => setOpen(c.id)} className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left hover:bg-slate-50">
                    <Avatar name={c.name} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-slate-900">{c.name}</span>
                      <span className="block truncate text-xs text-slate-500">{c.orders} {c.orders === 1 ? 'pedido' : 'pedidos'} · {formatCents(c.spentCents)}{c.city ? ` · ${c.city}` : ''}</span>
                    </span>
                  </button>{menu(c)}</div>
                </li>
              ))}
            </ul>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[900px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/60 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    <th scope="col" className="px-5 py-3">Cliente</th>
                    <th scope="col" className="px-3 py-3">WhatsApp</th>
                    <th scope="col" className="px-3 py-3">CPF</th>
                    <th scope="col" className="px-3 py-3">Cidade</th>
                    <th scope="col" className="px-3 py-3 text-right">Pedidos</th>
                    <th scope="col" className="px-3 py-3 text-right">Total gasto</th>
                    <th scope="col" className="px-3 py-3">Último pedido</th>
                    <th scope="col" className="w-12 py-3 pr-4"><span className="sr-only">Ações</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {customers.map((c) => (
                    <tr key={c.id} className="cursor-pointer transition hover:bg-slate-50/70" onClick={() => setOpen(c.id)}>
                      <td className="px-5 py-3">
                        <button className="flex items-center gap-3 text-left" onClick={(e) => { e.stopPropagation(); setOpen(c.id) }}>
                          <Avatar name={c.name} size="sm" />
                          <span className="min-w-0">
                            <span className="block max-w-56 truncate font-semibold text-slate-900" title={c.name}>{c.name}</span>
                            <span className="block truncate text-xs text-slate-500">{c.email || 'sem e-mail'}</span>
                          </span>
                        </button>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-slate-600">{c.whatsapp ? maskPhone(c.whatsapp) : '—'}</td>
                      <td className="whitespace-nowrap px-3 py-3 font-mono text-xs text-slate-600">{c.cpf ? maskCpf(c.cpf) : '—'}</td>
                      <td className="px-3 py-3 text-slate-600">{c.city ? `${c.city}${c.state ? `/${c.state}` : ''}` : '—'}</td>
                      <td className="px-3 py-3 text-right tabular-nums text-slate-700">{c.orders}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums text-slate-900">{formatCents(c.spentCents)}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-slate-600" suppressHydrationWarning>{c.lastOrderAt ? timeAgo(new Date(c.lastOrderAt)) : <span className="text-xs text-slate-500">nunca</span>}</td>
                      <td className="py-3 pr-4 text-right" onClick={(e) => e.stopPropagation()}>{menu(c)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={page} total={total} perPage={perPage} />
          </>
        )}
      </Card>

      {open && <CustomerDrawer id={open} onClose={() => setOpen(null)} onEdit={(d) => setEditing(d)} />}
      {editing && <CustomerForm key={editing === 'new' ? 'new' : editing.id} customer={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={(id) => { setEditing(null); setOpen(id) }} />}
    </div>
  )
}

function CustomerDrawer({ id, onClose, onEdit }: { id: string; onClose: () => void; onEdit: (d: Details) => void }) {
  const [d, setD] = useState<Details | null | undefined>(undefined)
  useEffect(() => { setD(undefined); customerDetailsAction(id).then(setD) }, [id])
  const paid = d?.orders.filter((o) => o.status === 'PAID') ?? []
  const spent = paid.reduce((a, o) => a + o.totalCents, 0)
  return (
    <Drawer open onClose={onClose} title={d?.name || 'Cliente'} subtitle={d ? `Cliente desde ${formatDate(new Date(d.createdAt))}` : undefined}
      footer={d ? <>
        {d.whatsapp && <a href={waLink(d.whatsapp)} target="_blank" rel="noreferrer" className={btnSecondary}><IconWhatsapp className="size-4 text-emerald-600" /> WhatsApp</a>}
        <button onClick={() => onEdit(d)} className={btnPrimary}><IconEdit className="size-4" /> Editar</button>
      </> : undefined}>
      {d === undefined ? (
        <div className="space-y-3" aria-busy="true">{Array.from({ length: 5 }).map((_, i) => <div key={i} className="h-10 animate-pulse rounded-xl bg-slate-100" />)}</div>
      ) : d === null ? (
        <p className="py-10 text-center text-sm text-slate-500">Cliente não encontrado.</p>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-3 gap-3">
            {[['Pedidos', String(d.orders.length)], ['Total gasto', formatCents(spent)], ['Ticket médio', formatCents(paid.length ? Math.round(spent / paid.length) : 0)]].map(([k, v]) => (
              <div key={k} className="rounded-xl bg-slate-50 p-3 text-center ring-1 ring-slate-200/70"><p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{k}</p><p className="mt-1 text-sm font-bold tabular-nums text-slate-900">{v}</p></div>
            ))}
          </div>
          <dl className="grid grid-cols-1 gap-x-4 gap-y-3 text-sm sm:grid-cols-2">
            {[
              ['E-mail', d.email], ['WhatsApp', d.whatsapp ? maskPhone(d.whatsapp) : null], ['CPF', d.cpf ? maskCpf(d.cpf) : null], ['CEP', d.zipcode ? d.zipcode.replace(/(\d{5})(\d{3})/, '$1-$2') : null],
              ['Endereço', [d.street, d.number, d.complement].filter(Boolean).join(', ') || null], ['Bairro / cidade', [d.district, d.city && `${d.city}${d.state ? `/${d.state}` : ''}`].filter(Boolean).join(' · ') || null],
            ].map(([k, v]) => (
              <div key={k as string}><dt className="text-xs font-medium text-slate-500">{k}</dt><dd className="mt-0.5 break-words text-slate-900">{v || <span className="text-slate-400">—</span>}</dd></div>
            ))}
          </dl>
          {d.notes && <div className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-200/70"><p className="text-xs font-semibold uppercase tracking-wide text-amber-700">Anotações</p><p className="mt-1 whitespace-pre-wrap">{d.notes}</p></div>}
          <div>
            <h3 className="mb-2 text-sm font-semibold text-slate-900">Pedidos</h3>
            {d.orders.length === 0 ? <p className="rounded-xl bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">Nenhum pedido ainda.</p> : (
              <ul className="divide-y divide-slate-100 rounded-xl ring-1 ring-slate-200">
                {d.orders.map((o) => {
                  const st = orderStage(o)
                  return (
                    <li key={o.id}>
                      <Link href={`/painel/pedidos/${o.id}`} className="flex items-center gap-3 px-3 py-2.5 hover:bg-slate-50">
                        <IconReceipt className="size-4 text-slate-400" />
                        <span className="min-w-0 flex-1"><span className="block text-sm font-medium text-slate-800">{orderNo(o.number, o.id)}</span><span className="block text-xs text-slate-500">{formatDate(new Date(o.createdAt))}</span></span>
                        <Badge tone={STAGE_TONE[st]}>{STAGE_LABEL[st]}</Badge>
                        <span className="w-20 text-right text-sm font-semibold tabular-nums">{formatCents(o.totalCents)}</span>
                      </Link>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </Drawer>
  )
}

function CustomerForm({ customer, onClose, onSaved }: { customer: Details | null; onClose: () => void; onSaved: (id: string) => void }) {
  const toast = useToast()
  const router = useRouter()
  const [pending, start] = useTransition()
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [dirty, setDirty] = useState(false)
  const [wa, setWa] = useState(customer?.whatsapp ? maskPhone(customer.whatsapp) : '')
  const [cpf, setCpf] = useState(customer?.cpf ? maskCpf(customer.cpf) : '')
  const [cep, setCep] = useState(customer?.zipcode ? maskCep(customer.zipcode) : '')
  const [cepState, setCepState] = useState<'idle' | 'loading' | 'notfound' | 'error' | 'ok'>('idle')
  const formRef = useRef<HTMLFormElement>(null)
  const formId = 'customer-form'

  // CEP completo → preenche rua, bairro, cidade e UF e leva o foco para o Número.
  async function onCep(v: string) {
    const m = maskCep(v)
    setCep(m)
    setDirty(true)
    if (onlyDigits(m).length !== 8) { setCepState('idle'); return }
    setCepState('loading')
    try {
      const r = await lookupCep(m)
      if (!r) { setCepState('notfound'); return }
      const f = formRef.current!
      const set = (n: string, val: string) => { const el = f.elements.namedItem(n) as HTMLInputElement | null; if (el && val) el.value = val }
      set('street', r.street); set('district', r.district); set('city', r.city); set('state', r.state)
      setCepState('ok')
      ;(f.elements.namedItem('number') as HTMLInputElement | null)?.focus()
    } catch {
      setCepState('error')
    }
  }
  const cancel = () => { if (!dirty || window.confirm('Descartar as alterações?')) onClose() }

  return (
    <FormDialog open onClose={onClose} dirty={dirty} title={customer ? 'Editar cliente' : 'Novo cliente'} subtitle="Só o nome é obrigatório. Digite o CEP e o endereço se preenche sozinho."
      footer={<>
        <button type="button" onClick={cancel} className={btnSecondary}>Cancelar</button>
        <button type="submit" form={formId} disabled={pending} className={btnPrimary}>{pending ? 'Salvando…' : 'Salvar cliente'}</button>
      </>}>
      <form ref={formRef} id={formId} noValidate className="space-y-6" onChange={() => setDirty(true)} onSubmit={(e) => {
        e.preventDefault()
        const fd = new FormData(e.currentTarget)
        fd.set('whatsapp', wa)
        fd.set('cpf', cpf)
        fd.set('zipcode', cep)
        start(async () => {
          const r = await saveCustomerAction(customer?.id ?? null, fd)
          setErrors(r.errors || {})
          toast(r.message, r.ok ? 'success' : 'error')
          if (r.ok && r.id) { setDirty(false); router.refresh(); onSaved(r.id) }
        })
      }}>
        <section>
          <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">Contato</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <F errors={errors} name="name" label="Nome completo" def={customer?.name} className="sm:col-span-2" autoFocus autoComplete="off" />
            <F errors={errors} name="email" label="E-mail" def={customer?.email} type="email" inputMode="email" autoComplete="off" />
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-slate-700">WhatsApp</span>
              <input value={wa} onChange={(e) => setWa(maskPhone(e.target.value))} inputMode="tel" placeholder="(11) 98765-4321" className={inputBase} />
              {errors.whatsapp && <p className="mt-1.5 text-xs font-medium text-rose-600">{errors.whatsapp}</p>}
            </label>
            <label className="block sm:max-w-xs">
              <span className="mb-1.5 block text-sm font-medium text-slate-700">CPF</span>
              <input value={cpf} onChange={(e) => setCpf(maskCpf(e.target.value))} inputMode="numeric" placeholder="000.000.000-00" className={inputBase} />
              {errors.cpf && <p className="mt-1.5 text-xs font-medium text-rose-600">{errors.cpf}</p>}
            </label>
          </div>
        </section>
        <section>
          <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">Endereço de entrega</h3>
          <div className="grid gap-4 sm:grid-cols-6">
            <label className="block sm:col-span-2">
              <span className="mb-1.5 block text-sm font-medium text-slate-700">CEP</span>
              <div className="relative">
                <input value={cep} onChange={(e) => onCep(e.target.value)} inputMode="numeric" placeholder="00000-000" className={`${inputBase} pr-9`} aria-describedby="cep-status" autoComplete="postal-code" />
                {cepState === 'loading' && <span className="absolute right-3 top-1/2 size-4 -translate-y-1/2 animate-spin rounded-full border-2 border-indigo-200 border-t-indigo-600" aria-hidden />}
              </div>
              <p id="cep-status" aria-live="polite" className={`mt-1.5 min-h-4 text-xs font-medium ${cepState === 'ok' ? 'text-emerald-600' : cepState === 'loading' ? 'text-slate-500' : 'text-rose-600'}`}>
                {cepState === 'loading' ? 'Buscando endereço…' : cepState === 'notfound' ? 'CEP não encontrado.' : cepState === 'error' ? 'Não deu para buscar agora; preencha à mão.' : cepState === 'ok' ? 'Endereço preenchido.' : errors.zipcode || ''}
              </p>
            </label>
            <F errors={errors} name="street" label="Rua" def={customer?.street} className="sm:col-span-4" autoComplete="address-line1" />
            <F errors={errors} name="number" label="Número" def={customer?.number} className="sm:col-span-2" inputMode="numeric" />
            <F errors={errors} name="complement" label="Complemento" def={customer?.complement} className="sm:col-span-4" />
            <F errors={errors} name="district" label="Bairro" def={customer?.district} className="sm:col-span-2" />
            <F errors={errors} name="city" label="Cidade" def={customer?.city} className="sm:col-span-3" />
            <F errors={errors} name="state" label="UF" def={customer?.state} maxLength={2} className="sm:col-span-1" style={{ textTransform: 'uppercase' }} />
          </div>
        </section>
        <section>
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-slate-700">Anotações</span>
            <textarea name="notes" defaultValue={customer?.notes ?? ''} rows={3} className={inputBase} maxLength={1000} />
          </label>
        </section>
      </form>
    </FormDialog>
  )
}

function F({ name, label, className = '', def, errors, ...rest }: { name: string; label: string; className?: string; def?: string | null; errors: Record<string, string> } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1.5 block text-sm font-medium text-slate-700">{label}</span>
      <input name={name} defaultValue={def ?? ''} className={inputBase} aria-invalid={!!errors[name]} {...rest} />
      {errors[name] && <p className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-rose-600"><IconAlert className="size-3.5" />{errors[name]}</p>}
    </label>
  )
}
