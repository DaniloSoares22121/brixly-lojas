'use client'

import Link from 'next/link'
import { useEffect, useState, useTransition } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Dialog, useToast } from '@/components/ui/client'
import { Badge, Card, btnPrimary, btnSecondary, inputBase } from '@/components/ui'
import { IconAlert, IconArrowLeft, IconExternal, IconImage, IconSearch } from '@/components/icons'
import { formatCents } from '@/lib/format'
import type { Answers, MissingField } from '@/lib/mercadolivre/publish-plan'
import { mlFieldsAction, publishMlAction, saveMlInfoAction, searchMlCategoriesAction, unpublishMlAction, type MlCategoryOption } from '../actions'

type Status = 'QUEUED' | 'PUBLISHED' | 'NEEDS_INFO' | 'ERROR' | 'OFF'
export interface PublishRow {
  id: string; title: string; image: string | null; active: boolean; options: number; priceCents: number; mlPrice: number; stock: number | null
  linkedBySku: boolean; permalink: string | null; listingError: string | null
  pub: { status: Status; enabled: boolean; lastError: string | null; category: MlCategoryOption | null; missing: MissingField[] } | null
}

const FILTERS: [string, string][] = [['', 'Todos'], ['fora', 'Fora do ML'], ['publicados', 'Publicados'], ['fila', 'Na fila'], ['falta', 'Falta informação'], ['erro', 'Com erro'], ['pausados', 'Tirados do ML']]

function statusOf(r: PublishRow): { tone: 'green' | 'amber' | 'red' | 'slate' | 'indigo'; text: string } {
  if (r.linkedBySku) return { tone: 'indigo', text: 'Ligado a um anúncio' }
  if (!r.pub) return { tone: 'slate', text: 'Fora do ML' }
  if (!r.pub.enabled) return { tone: 'slate', text: r.pub.status === 'OFF' ? 'Pausado no ML' : 'Pausando…' }
  return ({
    QUEUED: { tone: 'indigo', text: 'Na fila' }, PUBLISHED: { tone: 'green', text: 'No Mercado Livre' }, NEEDS_INFO: { tone: 'amber', text: 'Falta informação' },
    ERROR: { tone: 'red', text: 'Não publicou' }, OFF: { tone: 'slate', text: 'Pausado no ML' },
  } as const)[r.pub.status]
}

export default function PublishView({ rows, total, page, perPage, q, filter, markupPct, connected, counts }: {
  rows: PublishRow[]; total: number; page: number; perPage: number; q: string; filter: string; markupPct: number; connected: boolean
  counts: { published: number; queued: number; needsInfo: number; errors: number }
}) {
  const toast = useToast()
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const [pending, start] = useTransition()
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [search, setSearch] = useState(q)
  const [editing, setEditing] = useState<PublishRow | null>(null)
  const selectable = rows.filter((r) => !r.linkedBySku)
  const allOn = selectable.length > 0 && selectable.every((r) => selected.has(r.id))

  // Enquanto houver algo na fila, atualiza a lista sozinho.
  useEffect(() => {
    if (!counts.queued) return
    const t = setInterval(() => router.refresh(), 5000)
    return () => clearInterval(t)
  }, [counts.queued, router])

  const go = (next: Record<string, string>) => {
    const sp = new URLSearchParams(params.toString())
    for (const [k, v] of Object.entries(next)) if (v) sp.set(k, v); else sp.delete(k)
    if (!('p' in next)) sp.delete('p')
    setSelected(new Set())
    router.push(`${pathname}?${sp}`)
  }
  const act = (fn: () => Promise<{ ok: boolean; message: string }>) => start(async () => {
    const r = await fn()
    toast(r.message, r.ok ? 'success' : 'error')
    if (r.ok) { setSelected(new Set()); router.refresh() }
  })
  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const pages = Math.max(1, Math.ceil(total / perPage))

  return (
    <div className="space-y-6 subir">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/painel/configuracoes/mercado-livre" className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-900"><IconArrowLeft className="size-4" /> Mercado Livre</Link>
      </div>

      <Card>
        <div className="flex flex-col gap-1 border-b border-slate-100 px-5 py-4">
          <h2 className="text-[15px] font-semibold text-slate-900">Publicar produtos da loja no Mercado Livre</h2>
          <p className="text-xs text-slate-500">
            Preço no ML = preço da loja {markupPct ? <>+ <strong>{markupPct}%</strong></> : <>(sem acréscimo)</>}. Depois de publicado, preço, nome, descrição e fotos seguem a loja; o estoque acompanha nos dois lados.
            {' '}<Link href="/painel/configuracoes/mercado-livre#publicar" className="underline">Mudar o acréscimo</Link>
          </p>
        </div>
        <dl className="grid grid-cols-2 gap-px bg-slate-100 sm:grid-cols-4">
          {([['No Mercado Livre', counts.published, 'publicados'], ['Na fila', counts.queued, 'fila'], ['Falta informação', counts.needsInfo, 'falta'], ['Não publicaram', counts.errors, 'erro']] as const).map(([k, v, f]) => (
            <button key={k} type="button" onClick={() => go({ f })} className="bg-white px-5 py-3 text-left hover:bg-slate-50">
              <dt className="text-xs text-slate-500">{k}</dt><dd className="mt-0.5 text-sm font-semibold text-slate-900">{v}</dd>
            </button>
          ))}
        </dl>
      </Card>

      {!connected && <p className="flex items-start gap-2 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700 ring-1 ring-rose-200"><IconAlert className="mt-0.5 size-4 shrink-0" /> A conta do Mercado Livre precisa ser conectada de novo antes de publicar.</p>}

      <Card>
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 lg:flex-row lg:items-center">
          <form onSubmit={(e) => { e.preventDefault(); go({ q: search.trim() }) }} className="relative lg:w-72">
            <IconSearch className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por nome ou SKU" className={`${inputBase} pl-9`} aria-label="Buscar produto" />
          </form>
          <div className="flex flex-wrap gap-1.5">
            {FILTERS.map(([f, label]) => (
              <button key={f} type="button" onClick={() => go({ f })} className={`rounded-full px-3 py-1.5 text-xs font-semibold ring-1 ring-inset ${filter === f ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white text-slate-600 ring-slate-200 hover:bg-slate-50'}`}>{label}</button>
            ))}
          </div>
        </div>

        {selected.size > 0 && (
          <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 bg-indigo-50/60 px-4 py-3 text-sm">
            <span className="font-medium text-indigo-900">{selected.size} selecionado{selected.size > 1 ? 's' : ''}</span>
            <button type="button" disabled={pending || !connected} onClick={() => act(() => publishMlAction([...selected]))} className={btnPrimary}>Publicar no Mercado Livre</button>
            <button type="button" disabled={pending} onClick={() => act(() => unpublishMlAction([...selected]))} className={btnSecondary}>Tirar do Mercado Livre</button>
            <button type="button" onClick={() => setSelected(new Set())} className="ml-auto text-xs font-medium text-indigo-700 hover:underline">Limpar seleção</button>
          </div>
        )}

        {rows.length === 0 ? (
          <p className="px-5 py-12 text-center text-sm text-slate-500">{q || filter ? 'Nenhum produto com esse filtro.' : 'Nenhum produto da loja ainda.'}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-left text-xs font-medium text-slate-500">
                  <th className="w-10 px-4 py-3"><input type="checkbox" checked={allOn} onChange={() => setSelected(allOn ? new Set() : new Set(selectable.map((r) => r.id)))} aria-label="Selecionar todos" className="size-4 rounded border-slate-300 accent-indigo-600" /></th>
                  <th className="px-2 py-3">Produto</th>
                  <th className="px-3 py-3 text-right">Na loja</th>
                  <th className="px-3 py-3 text-right">No ML</th>
                  <th className="px-3 py-3">Situação</th>
                  <th className="px-4 py-3 text-right"><span className="sr-only">Ações</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => {
                  const st = statusOf(r)
                  const why = r.linkedBySku ? 'Já estava no Mercado Livre com o mesmo SKU: o estoque acompanha.' : r.pub?.status === 'NEEDS_INFO' ? r.pub.missing.map((m) => m.name).join(', ') : r.pub?.lastError || r.listingError
                  return (
                    <tr key={r.id} className={selected.has(r.id) ? 'bg-indigo-50/40' : ''}>
                      <td className="px-4 py-3 align-top">
                        {!r.linkedBySku && <input type="checkbox" checked={selected.has(r.id)} onChange={() => toggle(r.id)} aria-label={`Selecionar ${r.title}`} className="mt-2.5 size-4 rounded border-slate-300 accent-indigo-600" />}
                      </td>
                      <td className="px-2 py-3">
                        <div className="flex items-center gap-3">
                          {r.image
                            // eslint-disable-next-line @next/next/no-img-element
                            ? <img src={r.image} alt="" className="size-11 shrink-0 rounded-lg object-cover ring-1 ring-slate-200" />
                            : <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-400"><IconImage className="size-5" /></span>}
                          <div className="min-w-0">
                            <Link href={`/painel/produtos/${r.id}`} className="line-clamp-1 font-medium text-slate-900 hover:underline">{r.title}</Link>
                            <p className="text-xs text-slate-500">
                              {r.options ? `${r.options} opç${r.options > 1 ? 'ões' : 'ão'}` : 'Sem opções'} · {r.stock == null ? 'sob encomenda' : `${r.stock} em estoque`}{!r.active && ' · desativado na loja'}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right text-slate-600">{formatCents(r.priceCents)}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-right font-medium text-slate-900">{r.linkedBySku ? '—' : formatCents(r.mlPrice)}</td>
                      <td className="max-w-xs px-3 py-3">
                        <Badge tone={st.tone}>{st.text}</Badge>
                        {why && <p className={`mt-1 line-clamp-2 text-xs ${r.pub?.status === 'ERROR' || r.listingError ? 'text-rose-600' : 'text-slate-500'}`} title={why}>{r.pub?.status === 'NEEDS_INFO' ? `Falta: ${why}` : why}</p>}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {r.permalink && <a href={r.permalink} target="_blank" rel="noreferrer" className="grid size-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700" title="Ver anúncio" aria-label="Ver anúncio no Mercado Livre"><IconExternal className="size-4" /></a>}
                          {!r.linkedBySku && r.pub?.enabled && (r.pub.status === 'NEEDS_INFO' || r.pub.status === 'ERROR' || r.pub.status === 'QUEUED') && (
                            <button type="button" onClick={() => setEditing(r)} className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50">{r.pub.status === 'NEEDS_INFO' ? 'Completar' : 'Ficha técnica'}</button>
                          )}
                          {!r.linkedBySku && (!r.pub || !r.pub.enabled || r.pub.status === 'ERROR') && (
                            <button type="button" disabled={pending || !connected} onClick={() => act(() => publishMlAction([r.id]))} className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50">{r.pub?.status === 'ERROR' && r.pub.enabled ? 'Tentar de novo' : 'Publicar'}</button>
                          )}
                          {r.pub?.enabled && r.pub.status === 'PUBLISHED' && (
                            <button type="button" disabled={pending} onClick={() => act(() => unpublishMlAction([r.id]))} className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-500 hover:bg-slate-100">Tirar do ML</button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}

        {pages > 1 && (
          <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-xs text-slate-500">
            <span>{total} produtos · página {page} de {pages}</span>
            <div className="flex gap-2">
              <button type="button" disabled={page <= 1} onClick={() => go({ p: String(page - 1) })} className={btnSecondary}>Anterior</button>
              <button type="button" disabled={page >= pages} onClick={() => go({ p: String(page + 1) })} className={btnSecondary}>Próxima</button>
            </div>
          </div>
        )}
      </Card>

      {editing && <InfoDialog row={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); router.refresh() }} />}
    </div>
  )
}

/** Categoria e ficha técnica do produto no Mercado Livre. */
function InfoDialog({ row, onClose, onSaved }: { row: PublishRow; onClose: () => void; onSaved: () => void }) {
  const toast = useToast()
  const [pending, start] = useTransition()
  const [category, setCategory] = useState<MlCategoryOption | null>(row.pub?.category ?? null)
  const [changedCategory, setChangedCategory] = useState(false)
  const [query, setQuery] = useState(row.title)
  const [options, setOptions] = useState<MlCategoryOption[] | null>(null)
  const [fields, setFields] = useState<MissingField[] | null>(null)
  const [values, setValues] = useState<Answers>({})
  const [reuse, setReuse] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const missingIds = new Set(row.pub?.missing.map((m) => m.id))

  useEffect(() => {
    if (!category) { setFields([]); return }
    let stop = false
    setFields(null)
    mlFieldsAction(row.id, category.id).then((r) => {
      if (stop) return
      if (!r.ok) { setError(r.message || 'Não consegui ler a ficha técnica.'); setFields([]); return }
      setError(null)
      setFields(r.fields)
      setValues((v) => ({ ...r.values, ...v }))
    })
    return () => { stop = true }
  }, [category, row.id])

  const searchCats = () => start(async () => {
    const r = await searchMlCategoriesAction(query)
    if (!r.ok) toast(r.message || 'Não consegui buscar.', 'error')
    setOptions(r.options)
  })
  const set = (id: string, a: { id?: string; name: string } | null) => setValues((v) => { const n = { ...v }; if (a && a.name.trim()) n[id] = a; else delete n[id]; return n })
  const save = () => start(async () => {
    const r = await saveMlInfoAction(row.id, { category: changedCategory ? category : null, answers: values, reuse })
    toast(r.message, r.ok ? 'success' : 'error')
    if (r.ok) onSaved()
  })
  const label = 'mb-1.5 block text-sm font-medium text-slate-700'

  return (
    <Dialog open onClose={onClose} title="Dados para o Mercado Livre" wide>
      <p className="text-sm text-slate-500">{row.title}</p>
      <div className="mt-4 space-y-5">
        <div>
          <span className={label}>Categoria no Mercado Livre</span>
          {category && !options ? (
            <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-3.5 py-2.5 text-sm ring-1 ring-slate-200">
              <span className="min-w-0 truncate"><strong className="text-slate-900">{category.name}</strong>{category.path && <span className="text-slate-500"> · {category.path}</span>}</span>
              <button type="button" onClick={() => setOptions([])} className="shrink-0 text-xs font-semibold text-indigo-700 hover:underline">Trocar</button>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex gap-2">
                <input value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); searchCats() } }} placeholder="Ex.: camiseta feminina" className={inputBase} aria-label="Buscar categoria" />
                <button type="button" onClick={searchCats} disabled={pending} className={btnSecondary}>Buscar</button>
              </div>
              {options && options.length > 0 && (
                <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl ring-1 ring-slate-200">
                  {options.map((o) => (
                    <li key={o.id}><button type="button" onClick={() => { setCategory(o); setChangedCategory(o.id !== row.pub?.category?.id); setOptions(null); setValues({}) }} className="block w-full px-3.5 py-2.5 text-left text-sm hover:bg-indigo-50">
                      <strong className="text-slate-900">{o.name}</strong>{o.path && <span className="text-slate-500"> · {o.path}</span>}
                    </button></li>
                  ))}
                </ul>
              )}
              {options && !options.length && <p className="text-xs text-slate-500">Escreva o que o produto é e clique em buscar. O Mercado Livre sugere as categorias.</p>}
            </div>
          )}
        </div>

        {error && <p className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700 ring-1 ring-rose-200">{error}</p>}
        {category && fields == null && <p className="text-sm text-slate-500">Lendo a ficha técnica da categoria…</p>}
        {fields && fields.length > 0 && (
          <div className="space-y-4">
            <p className="text-xs text-slate-500">Marca, modelo, cor, tamanho e SKU vão sozinhos. Responda só o que a categoria pede a mais.</p>
            {fields.map((f) => (
              <label key={f.id} className="block">
                <span className={label}>{f.name}{missingIds.has(f.id) && !values[f.id] && <span className="ml-1.5 text-xs font-semibold text-amber-700">obrigatório</span>}</span>
                {f.kind === 'select' ? (
                  <select value={values[f.id]?.id ?? ''} onChange={(e) => { const v = f.values?.find((x) => x.id === e.target.value); set(f.id, v ? { id: v.id, name: v.name } : null) }} className={inputBase}>
                    <option value="">Escolha…</option>
                    {f.values?.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                  </select>
                ) : (
                  <>
                    <input value={values[f.id]?.name ?? ''} onChange={(e) => set(f.id, { name: e.target.value })} list={f.values?.length ? `ml-${f.id}` : undefined}
                      placeholder={f.kind === 'number_unit' ? `Ex.: 10 ${f.units?.[0] ?? ''}`.trim() : f.kind === 'chart' ? 'Número da tabela de medidas' : ''} className={inputBase} />
                    {f.values?.length ? <datalist id={`ml-${f.id}`}>{f.values.map((v) => <option key={v.id} value={v.name} />)}</datalist> : null}
                  </>
                )}
                {(f.hint || (f.kind === 'number_unit' && f.units?.length)) && <span className="mt-1 block text-xs text-slate-500">{f.hint || `Unidades: ${f.units!.join(', ')}`}</span>}
              </label>
            ))}
            <label className="flex items-start gap-2 text-sm text-slate-600">
              <input type="checkbox" checked={reuse} onChange={(e) => setReuse(e.target.checked)} className="mt-0.5 size-4 rounded border-slate-300 accent-indigo-600" />
              Usar as mesmas respostas nos outros produtos desta categoria
            </label>
          </div>
        )}
        {fields && fields.length === 0 && category && !error && <p className="text-sm text-slate-500">Esta categoria não pede nada além do que já vai sozinho.</p>}
      </div>
      <div className="mt-6 flex justify-end gap-2">
        <button type="button" onClick={onClose} className={btnSecondary}>Cancelar</button>
        <button type="button" onClick={save} disabled={pending || !category || fields == null} className={btnPrimary}>{pending ? 'Salvando…' : 'Salvar e publicar'}</button>
      </div>
    </Dialog>
  )
}
