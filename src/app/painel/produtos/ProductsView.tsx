'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, useTransition } from 'react'
import FilterBar from '@/components/admin/FilterBar'
import Pagination from '@/components/painel/Pagination'
import { ActionsMenu, ConfirmDialog, Toggle, useToast } from '@/components/ui/client'
import { Badge, Card, EmptyState, btnPrimary, btnSecondary } from '@/components/ui'
import { IconBox, IconCheck, IconCopy, IconDashboard, IconEdit, IconEye, IconImage, IconLock, IconMenu, IconPercent, IconPlus, IconRefresh, IconTrash, IconTruck, IconUnlock } from '@/components/icons'
import { formatCents, maskMoneyInput, timeAgo } from '@/lib/format'
import { bulkSetActiveAction, bulkSetCategoryAction, createCustomAction, deleteProductAction, duplicateProductAction, quickPriceAction, setProductActiveAction } from './actions'
import ProductViewDrawer from './ProductViewDrawer'

type Row = {
  id: string; title: string; sku: string | null; image: string | null; variants: number; costCents: number | null; priceCents: number; manual: boolean
  profitCents: number | null; marginPercent: number | null; stock: number | null; active: boolean; category: string | null; source: 'SUPPLIER' | 'MANUAL'; deletable: boolean; isCustom: boolean; canCustom: boolean; removed: boolean
}

function Thumb({ src, alt, size = 'size-12' }: { src: string | null; alt: string; size?: string }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} loading="lazy" className={`${size} shrink-0 rounded-xl bg-slate-100 object-cover ring-1 ring-slate-200`} />
  ) : (
    <span className={`grid ${size} shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-400 ring-1 ring-slate-200`} title="Sem foto"><IconImage className="size-5" /></span>
  )
}

function Margin({ r }: { r: Row }) {
  if (r.marginPercent == null) return <span className="text-xs text-slate-400">sem custo</span>
  const tone = r.marginPercent < 15 ? 'text-rose-600' : r.marginPercent < 30 ? 'text-amber-600' : 'text-emerald-600'
  return <span className={`text-xs font-semibold tabular-nums ${tone}`}>lucro {formatCents(r.profitCents!)} · {r.marginPercent.toLocaleString('pt-BR')}%</span>
}

/** Preço com edição rápida: clique, digite e Enter (vazio = volta para a regra). */
function PriceCell({ r }: { r: Row }) {
  const toast = useToast()
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState('')
  const [pending, start] = useTransition()
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { if (editing) input.current?.select() }, [editing])
  const save = () => start(async () => {
    const res = await quickPriceAction(r.id, value)
    toast(res.message, res.ok ? 'success' : 'error')
    if (res.ok) setEditing(false)
  })
  if (editing) {
    return (
      <form onSubmit={(e) => { e.preventDefault(); save() }} className="flex items-center justify-end gap-1">
        <span className="text-xs text-slate-400">R$</span>
        <input ref={input} value={value} onChange={(e) => setValue(maskMoneyInput(e.target.value))} onKeyDown={(e) => e.key === 'Escape' && setEditing(false)} onBlur={() => !pending && setEditing(false)}
          inputMode="numeric" aria-label={`Novo preço de ${r.title}`} placeholder="regra" className="w-24 rounded-lg border-0 bg-white px-2 py-1 text-right text-sm font-semibold tabular-nums ring-2 ring-indigo-500 outline-none" disabled={pending} />
      </form>
    )
  }
  return (
    <button type="button" onClick={() => { setValue(maskMoneyInput(String(r.priceCents))); setEditing(true) }} title="Clique para mudar o preço"
      className="group -mr-1 rounded-lg px-1 py-0.5 text-right hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500">
      <span className="flex items-center justify-end gap-1.5 font-semibold tabular-nums text-slate-900">
        {r.manual && <span className="rounded bg-slate-100 px-1 text-[10px] font-medium text-slate-500" title="Preço definido à mão">manual</span>}
        {formatCents(r.priceCents)}
        <IconEdit className="size-3.5 text-slate-300 group-hover:text-indigo-500" />
      </span>
      <Margin r={r} />
    </button>
  )
}

export default function ProductsView({ products, categories, filters, counts, total, page, perPage, supplier, reviewed }: {
  products: Row[]
  categories: { id: string; name: string }[]
  filters: { q: string; status: string; categoria: string; foto: string; origem: string }
  counts: { all: number; ativo: number; inativo: number }
  total: number
  page: number
  perPage: number
  supplier: { connected: boolean; syncing: boolean; lastSyncAt: string | null } | null
  reviewed: boolean
}) {
  const toast = useToast()
  const router = useRouter()
  const [sel, setSel] = useState<Set<string>>(new Set())
  // Seleção em massa só no modo "Selecionar" (sem caixinhas na tela normal).
  const [selecting, setSelecting] = useState(false)
  const stopSelecting = () => { setSelecting(false); setSel(new Set()) }
  const [pending, start] = useTransition()
  const [moveTo, setMoveTo] = useState('')
  const [view, setView] = useState<'lista' | 'grade'>('lista')
  const [viewing, setViewing] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<{ kind: 'toggle' | 'delete'; row: Row } | null>(null)
  const filtered = !!(filters.q || filters.status || filters.categoria || filters.foto || filters.origem)
  const allOnPage = products.length > 0 && products.every((p) => sel.has(p.id))

  useEffect(() => { try { const v = localStorage.getItem('bl_produtos_vista'); if (v === 'grade' || v === 'lista') setView(v) } catch {} }, [])
  const setVista = (v: 'lista' | 'grade') => { setView(v); try { localStorage.setItem('bl_produtos_vista', v) } catch {} }

  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const toggleAll = () => setSel(allOnPage ? new Set() : new Set(products.map((p) => p.id)))
  const run = (fn: () => Promise<{ ok: boolean; message: string; id?: string }>, after?: (r: { ok: boolean; id?: string }) => void) => start(async () => {
    const r = await fn()
    toast(r.message, r.ok ? 'success' : 'error')
    if (r.ok) stopSelecting()
    after?.(r)
  })

  const menu = (p: Row) => (
    <ActionsMenu label={`Ações de ${p.title}`} items={[
      { label: 'Visualizar', icon: <IconEye className="size-4" />, onSelect: () => setViewing(p.id) },
      { label: 'Editar', icon: <IconEdit className="size-4" />, onSelect: () => router.push(`/painel/produtos/${p.id}`) },
      p.active
        ? { label: 'Desativar', icon: <IconLock className="size-4" />, onSelect: () => setConfirm({ kind: 'toggle', row: p }) }
        : { label: 'Ativar na loja', icon: <IconUnlock className="size-4" />, onSelect: () => setConfirm({ kind: 'toggle', row: p }) },
      { label: 'Clonar', icon: <IconCopy className="size-4" />, onSelect: () => run(() => duplicateProductAction(p.id), (r) => r.id && router.push(`/painel/produtos/${r.id}`)) },
      ...(p.canCustom ? [{ label: 'Criar personalizado', icon: <IconImage className="size-4" />, onSelect: () => run(() => createCustomAction(p.id), (r) => r.id && router.push(`/painel/produtos/${r.id}`)) }] : []),
      ...(p.deletable ? [{ label: 'Excluir', icon: <IconTrash className="size-4" />, danger: true, onSelect: () => setConfirm({ kind: 'delete', row: p }) }] : []),
    ]} />
  )
  const status = (p: Row) => p.active ? <Badge tone="green">Ativo</Badge> : p.removed ? <Badge tone="red">Indisponível</Badge> : <Badge tone="slate">Rascunho</Badge>

  return (
    <div className="space-y-6 subir">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm text-slate-600">{counts.all} {counts.all === 1 ? 'produto' : 'produtos'} · <span className="font-semibold text-emerald-700">{counts.ativo} na loja</span> · {counts.inativo} desativados</p>
          {supplier && (
            <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-500" suppressHydrationWarning>
              {supplier.syncing ? <IconRefresh className="size-3.5 animate-spin text-indigo-500" /> : <IconTruck className="size-3.5" />}
              {supplier.syncing ? 'Sincronizando com o Drop System…' : supplier.lastSyncAt ? `Drop System sincronizado ${timeAgo(new Date(supplier.lastSyncAt))}` : 'Drop System conectado'}
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <div className="flex rounded-xl bg-slate-100 p-1" role="radiogroup" aria-label="Modo de exibição">
            {([['lista', 'Lista', IconMenu], ['grade', 'Grade', IconDashboard]] as const).map(([v, label, Icon]) => (
              <button key={v} type="button" role="radio" aria-checked={view === v} onClick={() => setVista(v)} title={label}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition ${view === v ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>
                <Icon className="size-4" /><span className="hidden sm:inline">{label}</span>
              </button>
            ))}
          </div>
          {products.length > 0 && (selecting
            ? <button type="button" onClick={stopSelecting} className={btnSecondary}>Cancelar seleção</button>
            : <button type="button" onClick={() => setSelecting(true)} className={btnSecondary}><IconCheck className="size-4" /> Selecionar</button>)}
          <Link href="/painel/produtos/precificacao" className={btnSecondary}><IconPercent className="size-4" /> Regra de preço</Link>
          <Link href="/painel/produtos/novo" className={btnPrimary}><IconPlus className="size-4" /> Novo produto</Link>
        </div>
      </div>

      <FilterBar placeholder="Buscar por nome ou SKU" q={filters.q}
        tabs={{ name: 'status', value: filters.status, options: [
          { value: '', label: 'Todos', count: counts.all },
          { value: 'ativo', label: 'Ativos', count: counts.ativo },
          { value: 'inativo', label: 'Desativados', count: counts.inativo },
        ] }}
        selects={[
          { name: 'categoria', label: 'Categoria', value: filters.categoria, options: [{ value: '', label: 'Todas as categorias' }, { value: 'sem', label: 'Sem categoria' }, ...categories.map((c) => ({ value: c.id, label: c.name }))] },
          { name: 'foto', label: 'Fotos', value: filters.foto, options: [{ value: '', label: 'Com e sem foto' }, { value: 'sem', label: 'Só sem foto' }] },
          { name: 'origem', label: 'Origem', value: filters.origem, options: [{ value: '', label: 'Todas as origens' }, { value: 'fornecedor', label: 'Do fornecedor' }, { value: 'manual', label: 'Criados por mim' }] },
        ]} />

      {selecting && (
        <div className="sticky top-20 z-10 flex flex-col gap-3 rounded-2xl bg-gray-900 px-4 py-3 text-white shadow-xl ring-1 ring-white/10 sm:flex-row sm:items-center" role="region" aria-label="Ações em massa">
          <div className="flex items-center gap-3">
            <p className="text-sm font-semibold">{sel.size ? `${sel.size} ${sel.size === 1 ? 'selecionado' : 'selecionados'}` : 'Toque nos produtos para selecionar'}</p>
            <button type="button" onClick={toggleAll} className="rounded-lg px-2 py-1 text-xs font-semibold text-indigo-200 ring-1 ring-white/20 hover:bg-white/10">{allOnPage ? 'Limpar página' : 'Selecionar página'}</button>
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
            <button disabled={pending || !sel.size} onClick={() => run(() => bulkSetActiveAction([...sel], true))} className="rounded-lg bg-emerald-500 px-3 py-1.5 text-sm font-semibold text-white hover:bg-emerald-400 disabled:opacity-60">Ativar</button>
            <button disabled={pending || !sel.size} onClick={() => run(() => bulkSetActiveAction([...sel], false))} className="rounded-lg bg-white/10 px-3 py-1.5 text-sm font-semibold ring-1 ring-white/25 hover:bg-white/20 disabled:opacity-60">Desativar</button>
            <label className="flex items-center gap-2">
              <span className="sr-only">Mover para a categoria</span>
              <select value={moveTo} onChange={(e) => setMoveTo(e.target.value)} className="min-w-48 rounded-lg border-0 bg-white/10 py-1.5 pl-3 pr-8 text-sm text-white ring-1 ring-white/25 [&>option]:bg-white [&>option]:text-gray-900">
                <option value="">Mover para categoria…</option>
                <option value="__none">Sem categoria</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <button disabled={pending || !moveTo || !sel.size} onClick={() => run(() => bulkSetCategoryAction([...sel], moveTo === '__none' ? null : moveTo))} className="rounded-lg bg-indigo-500 px-3 py-1.5 text-sm font-semibold text-white hover:bg-indigo-400 disabled:opacity-50">Mover</button>
            <button onClick={stopSelecting} className="rounded-lg px-2 py-1.5 text-sm font-semibold text-gray-200 hover:text-white">Cancelar</button>
          </div>
        </div>
      )}

      {products.length === 0 ? (
        <Card>
          {filtered ? (
            <EmptyState icon={<IconBox className="size-6" />} title="Nenhum produto encontrado" text="Nenhum produto bate com a busca ou os filtros escolhidos." />
          ) : (
            <EmptyState icon={<IconBox className="size-6" />} title="Sua loja ainda não tem produtos"
              text={supplier ? 'O catálogo do Drop System entra sozinho. Você também pode cadastrar um produto seu.' : 'Conecte o Drop System para trazer o catálogo inteiro (fotos, variações e custo) ou cadastre um produto à mão.'}
              action={<div className="flex flex-wrap justify-center gap-2">{!supplier && <Link href="/painel/configuracoes/fornecedor" className={btnPrimary}><IconTruck className="size-4" /> Conectar fornecedor</Link>}<Link href="/painel/produtos/novo" className={btnSecondary}><IconPlus className="size-4" /> Novo produto</Link></div>} />
          )}
        </Card>
      ) : view === 'grade' ? (
        <>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 2xl:grid-cols-5">
            {products.map((p) => (
              <li key={p.id} className={`group relative flex flex-col overflow-hidden rounded-2xl bg-white shadow-sm ring-1 transition hover:shadow-md ${sel.has(p.id) ? 'ring-2 ring-indigo-500' : 'ring-slate-200/70'}`}>
                <button type="button" onClick={() => (selecting ? toggle(p.id) : setViewing(p.id))} className="relative block aspect-square w-full bg-slate-100" aria-label={selecting ? `Selecionar ${p.title}` : `Visualizar ${p.title}`} aria-pressed={selecting ? sel.has(p.id) : undefined}>
                  {p.image ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.image} alt="" loading="lazy" className="size-full object-cover transition group-hover:scale-[1.02]" />
                  ) : <span className="grid size-full place-items-center text-slate-400"><IconImage className="size-8" /></span>}
                  <span className="absolute left-2 top-2">{status(p)}</span>
                </button>
                {selecting && <input type="checkbox" checked={sel.has(p.id)} onChange={() => toggle(p.id)} aria-label={`Selecionar ${p.title}`} className="absolute right-2 top-2 size-5 rounded border-slate-300 text-indigo-600 shadow focus:ring-indigo-500" />}
                <div className="flex flex-1 flex-col gap-1 p-3">
                  <Link href={`/painel/produtos/${p.id}`} title={p.title} className="line-clamp-2 text-sm font-semibold leading-snug text-slate-900 hover:text-indigo-700">{p.title}</Link>
                  <p className="truncate text-xs text-slate-500" title={p.category || undefined}>{p.category || 'Sem categoria'}</p>
                  <div className="mt-auto flex items-end justify-between gap-1 pt-2">
                    <PriceCell r={p} />
                    {menu(p)}
                  </div>
                </div>
              </li>
            ))}
          </ul>
          <Card><Pagination page={page} total={total} perPage={perPage} /></Card>
        </>
      ) : (
        <Card className="overflow-hidden">
          <ul className="divide-y divide-slate-100 md:hidden">
            {products.map((p) => (
              <li key={p.id} className="flex items-center gap-3 px-4 py-3">
                {selecting && <input type="checkbox" checked={sel.has(p.id)} onChange={() => toggle(p.id)} aria-label={`Selecionar ${p.title}`} className="size-5 shrink-0 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500" />}
                <button type="button" onClick={() => (selecting ? toggle(p.id) : setViewing(p.id))} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                  <Thumb src={p.image} alt="" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-slate-900">{p.title}</span>
                    <span className="block truncate text-xs text-slate-600">{formatCents(p.priceCents)} · {p.stock == null ? 'sob encomenda' : `${p.stock} em estoque`}</span>
                    <span className="mt-1 block">{status(p)}</span>
                  </span>
                </button>
                {menu(p)}
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/60 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  {selecting && <th scope="col" className="w-10 py-3 pl-5"><input type="checkbox" checked={allOnPage} onChange={toggleAll} aria-label="Selecionar todos desta página" className="size-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500" /></th>}
                  <th scope="col" className={`${selecting ? 'px-3' : 'pl-5 pr-3'} py-3`}>Produto</th>
                  <th scope="col" className="hidden px-3 py-3 xl:table-cell">Categoria</th>
                  <th scope="col" className="px-3 py-3 text-right">Custo</th>
                  <th scope="col" className="px-3 py-3 text-right">Preço</th>
                  <th scope="col" className="hidden px-3 py-3 text-right lg:table-cell">Estoque</th>
                  <th scope="col" className="px-3 py-3">Na loja</th>
                  <th scope="col" className="w-12 py-3 pr-4"><span className="sr-only">Ações</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {products.map((p) => (
                  <tr key={p.id} className={`transition hover:bg-slate-50/70 ${sel.has(p.id) ? 'bg-indigo-50/40' : ''}`}>
                    {selecting && <td className="py-3 pl-5"><input type="checkbox" checked={sel.has(p.id)} onChange={() => toggle(p.id)} aria-label={`Selecionar ${p.title}`} className="size-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500" /></td>}
                    <td className={`w-full max-w-0 ${selecting ? 'px-3' : 'pl-5 pr-3'} py-3`}>
                      <button type="button" onClick={() => (selecting ? toggle(p.id) : setViewing(p.id))} className="group flex w-full min-w-0 items-center gap-3 text-left" title={p.title}>
                        <Thumb src={p.image} alt="" />
                        <span className="min-w-0">
                          <span className="block truncate font-semibold text-slate-900 group-hover:text-indigo-700">{p.title}</span>
                          <span className="block truncate text-xs text-slate-500">
                            <span className="font-mono">{p.sku || 'sem SKU'}</span>{p.variants ? ` · ${p.variants} variações` : ''}{p.source === 'SUPPLIER' ? ' · Drop System' : ''}{p.isCustom ? ' · personalizado' : ''}{p.removed ? ' · indisponível no fornecedor' : ''}
                          </span>
                        </span>
                      </button>
                    </td>
                    <td className="hidden max-w-40 truncate px-3 py-3 text-slate-700 xl:table-cell" title={p.category || undefined}>{p.category || <span className="text-xs text-slate-400">—</span>}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-slate-600">{p.costCents != null ? formatCents(p.costCents) : '—'}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right"><PriceCell r={p} /></td>
                    <td className="hidden whitespace-nowrap px-3 py-3 text-right tabular-nums text-slate-700 lg:table-cell">{p.stock == null ? <span className="text-xs text-slate-500">sob encomenda</span> : p.stock}</td>
                    <td className="px-3 py-3"><Toggle checked={p.active} label={`${p.title} ativo na loja`} disabled={pending} onChange={() => setConfirm({ kind: 'toggle', row: p })} /></td>
                    <td className="py-3 pr-4 text-right">{menu(p)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={page} total={total} perPage={perPage} />
        </Card>
      )}
      {!reviewed && counts.all > 0 && <p className="text-center text-xs text-slate-500">Dica: depois de conferir preços e fotos, marque “Já revisei meus produtos” no Dashboard.</p>}

      {viewing && <ProductViewDrawer id={viewing} onClose={() => setViewing(null)} />}
      <ConfirmDialog open={!!confirm} onClose={() => setConfirm(null)} pending={pending} danger={confirm?.kind === 'delete' || !!confirm?.row.active}
        title={confirm?.kind === 'delete' ? 'Excluir produto?' : confirm?.row.active ? 'Desativar produto?' : 'Ativar na loja?'}
        confirmLabel={confirm?.kind === 'delete' ? 'Excluir' : confirm?.row.active ? 'Desativar' : 'Ativar'}
        text={confirm?.kind === 'delete'
          ? <>O produto <strong>{confirm.row.title}</strong> e as fotos dele serão apagados. Se ele já tiver pedidos, só será desativado.</>
          : confirm?.row.active ? <><strong>{confirm.row.title}</strong> some da loja até você ativar de novo.</> : <><strong>{confirm?.row.title}</strong> passa a aparecer na loja por {confirm ? formatCents(confirm.row.priceCents) : ''}.</>}
        onConfirm={() => {
          const c = confirm!
          if (c.kind === 'delete') run(() => deleteProductAction(c.row.id), () => { setConfirm(null); router.refresh() })
          else run(() => setProductActiveAction(c.row.id, !c.row.active), () => setConfirm(null))
        }} />
    </div>
  )
}
