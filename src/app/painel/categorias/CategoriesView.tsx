'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState, useTransition } from 'react'
import { ConfirmDialog, Dialog, Drawer, Toggle, useToast, ActionsMenu } from '@/components/ui/client'
import { Badge, Card, EmptyState, btnPrimary, btnSecondary, inputBase } from '@/components/ui'
import { IconAlert, IconBox, IconEdit, IconGrip, IconImage, IconPlus, IconSearch, IconTag, IconTrash } from '@/components/icons'
import { slugify } from '@/lib/format'
import SeoPanel, { type SeoValues } from '@/components/painel/SeoPanel'
import { parseKeywords, seoScore, suggestCategorySeo } from '@/lib/seo'
import { storeUrl } from '@/lib/storefront/links'
import { categoryProductsAction, deleteCategoryAction, reorderCategoriesAction, saveCategoryAction, setCategoryActiveAction, setCategoryProductsAction } from './actions'

type Cat = { id: string; name: string; slug: string; imageUrl: string | null; active: boolean; fromSupplier: boolean; products: number; activeProducts: number; seoTitle: string; seoDescription: string; seoKeywords: string }

export default function CategoriesView({ categories: initial, uncategorized, storeSlug, storeName }: { categories: Cat[]; uncategorized: number; storeSlug: string; storeName: string }) {
  const toast = useToast()
  const [cats, setCats] = useState(initial)
  const [drag, setDrag] = useState<number | null>(null)
  const [editing, setEditing] = useState<Cat | 'new' | null>(null)
  const [deleting, setDeleting] = useState<Cat | null>(null)
  const [managing, setManaging] = useState<Cat | null>(null)
  const [pending, start] = useTransition()
  const key = initial.map((c) => `${c.id}:${c.name}:${c.active}:${c.products}:${c.imageUrl}`).join()
  useEffect(() => setCats(initial), [key]) // eslint-disable-line react-hooks/exhaustive-deps

  const persist = (list: Cat[]) => {
    setCats(list)
    start(async () => {
      const r = await reorderCategoriesAction(list.map((c) => c.id))
      toast(r.message, r.ok ? 'success' : 'error')
    })
  }
  const move = (from: number, to: number) => {
    if (to < 0 || to >= cats.length || from === to) return
    const l = [...cats]
    const [it] = l.splice(from, 1)
    l.splice(to, 0, it)
    persist(l)
  }

  const newBtn = <button onClick={() => setEditing('new')} className={btnPrimary}><IconPlus className="size-4" /> Nova categoria</button>

  return (
    <div className="space-y-6 subir">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <p className="text-sm text-slate-500">
          {cats.length} {cats.length === 1 ? 'categoria' : 'categorias'} · arraste para mudar a ordem do menu da loja
          {uncategorized > 0 && <> · <Link href="/painel/produtos?categoria=sem" className="font-medium text-amber-700 hover:underline">{uncategorized} {uncategorized === 1 ? 'produto sem categoria' : 'produtos sem categoria'}</Link></>}
        </p>
        {newBtn}
      </div>

      <Card className="overflow-hidden">
        {cats.length === 0 ? (
          <EmptyState icon={<IconTag className="size-6" />} title="Nenhuma categoria ainda" text="Categorias organizam o menu da sua loja (ex.: Camisetas, Calçados, Bolsas). As do Drop System são criadas sozinhas na sincronização." action={newBtn} />
        ) : (
          <ul className="divide-y divide-slate-100">
            {cats.map((c, i) => (
              <li key={c.id} draggable onDragStart={() => setDrag(i)} onDragEnd={() => setDrag(null)} onDragOver={(e) => drag !== null && e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (drag !== null) move(drag, i); setDrag(null) }}
                className={`flex items-center gap-3 px-4 py-3 transition sm:px-5 ${drag === i ? 'bg-indigo-50/60 opacity-60' : 'hover:bg-slate-50/70'}`}>
                <span className="hidden cursor-grab text-slate-300 sm:block" aria-hidden><IconGrip className="size-5" /></span>
                <div className="flex flex-col sm:hidden">
                  <button onClick={() => move(i, i - 1)} disabled={i === 0 || pending} className="h-5 px-1 text-slate-400 disabled:opacity-30" aria-label={`Subir ${c.name}`}>▲</button>
                  <button onClick={() => move(i, i + 1)} disabled={i === cats.length - 1 || pending} className="h-5 px-1 text-slate-400 disabled:opacity-30" aria-label={`Descer ${c.name}`}>▼</button>
                </div>
                {c.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={c.imageUrl} alt="" className="size-11 shrink-0 rounded-xl object-cover ring-1 ring-slate-200" />
                ) : (
                  <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-indigo-50 to-fuchsia-50 text-indigo-500 ring-1 ring-indigo-100"><IconTag className="size-5" /></span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 truncate font-semibold text-slate-900">{c.name}{c.fromSupplier && <span className="hidden sm:inline"><Badge tone="violet">Drop System</Badge></span>}</p>
                  <p className="truncate text-xs text-slate-500"><span className="font-mono">/{c.slug}</span> · {c.products} {c.products === 1 ? 'produto' : 'produtos'} ({c.activeProducts} ativos)</p>
                </div>
                <div className="hidden items-center gap-2 sm:flex">
                  <span className="text-xs text-slate-500">{c.active ? 'Visível' : 'Escondida'}</span>
                  <Toggle checked={c.active} label={`Mostrar ${c.name} na loja`} onChange={(v) => { setCats((l) => l.map((x) => (x.id === c.id ? { ...x, active: v } : x))); start(async () => { const r = await setCategoryActiveAction(c.id, v); toast(r.message, r.ok ? 'success' : 'error') }) }} />
                </div>
                <div className="hidden flex-col sm:flex">
                  <button onClick={() => move(i, i - 1)} disabled={i === 0 || pending} className="px-1 text-xs text-slate-400 hover:text-slate-700 disabled:opacity-30" aria-label={`Subir ${c.name}`}>▲</button>
                  <button onClick={() => move(i, i + 1)} disabled={i === cats.length - 1 || pending} className="px-1 text-xs text-slate-400 hover:text-slate-700 disabled:opacity-30" aria-label={`Descer ${c.name}`}>▼</button>
                </div>
                <ActionsMenu label={`Ações da categoria ${c.name}`} items={[
                  { label: 'Editar', icon: <IconEdit className="size-4" />, onSelect: () => setEditing(c) },
                  { label: 'Escolher produtos', icon: <IconBox className="size-4" />, onSelect: () => setManaging(c) },
                  { label: c.active ? 'Esconder da loja' : 'Mostrar na loja', icon: <IconTag className="size-4" />, onSelect: () => start(async () => { const r = await setCategoryActiveAction(c.id, !c.active); toast(r.message, r.ok ? 'success' : 'error') }) },
                  { label: 'Apagar', icon: <IconTrash className="size-4" />, onSelect: () => setDeleting(c), danger: true },
                ]} />
              </li>
            ))}
          </ul>
        )}
      </Card>

      {editing && <CategoryDialog key={editing === 'new' ? 'new' : editing.id} cat={editing === 'new' ? null : editing} storeSlug={storeSlug} storeName={storeName} onClose={() => setEditing(null)} />}
      {managing && <ProductsDrawer cat={managing} onClose={() => setManaging(null)} />}
      <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} danger title="Apagar categoria?" confirmLabel="Apagar" pending={pending}
        text={<>A categoria <strong>{deleting?.name}</strong> será apagada. Os {deleting?.products ?? 0} produtos dela continuam na loja, só que sem categoria.</>}
        onConfirm={() => start(async () => { const r = await deleteCategoryAction(deleting!.id); toast(r.message, r.ok ? 'success' : 'error'); setDeleting(null) })} />
    </div>
  )
}

function CategoryDialog({ cat, storeSlug, storeName, onClose }: { cat: Cat | null; storeSlug: string; storeName: string; onClose: () => void }) {
  const toast = useToast()
  const [pending, start] = useTransition()
  const [name, setName] = useState(cat?.name ?? '')
  const [slug, setSlug] = useState(cat?.slug ?? '')
  const [touched, setTouched] = useState(!!cat)
  const [active, setActive] = useState(cat?.active ?? true)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [preview, setPreview] = useState<string | null>(cat?.imageUrl ?? null)
  const [remove, setRemove] = useState(false)
  const [seo, setSeo] = useState<SeoValues>({ title: cat?.seoTitle ?? '', description: cat?.seoDescription ?? '', keywords: cat?.seoKeywords ?? '' })
  const [seoOpen, setSeoOpen] = useState(false)
  const autoSeo = useMemo(() => suggestCategorySeo({ name: name || 'Categoria', storeName, count: cat?.activeProducts }), [name, storeName, cat?.activeProducts])
  const seoNow = seoScore({ title: seo.title || autoSeo.title, description: seo.description || autoSeo.description, keywords: parseKeywords(seo.keywords || autoSeo.keywords) })
  const Err = ({ k }: { k: string }) => errors[k] ? <p className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-rose-600"><IconAlert className="size-3.5" />{errors[k]}</p> : null
  return (
    <Dialog open onClose={onClose} wide title={cat ? 'Editar categoria' : 'Nova categoria'}>
      <form className="space-y-4" noValidate onSubmit={(e) => {
        e.preventDefault()
        const fd = new FormData(e.currentTarget)
        fd.set('active', active ? '1' : '0')
        if (remove) fd.set('removeImage', '1')
        fd.set('seoTitle', seo.title); fd.set('seoDescription', seo.description); fd.set('seoKeywords', seo.keywords)
        start(async () => {
          const r = await saveCategoryAction(cat?.id ?? null, fd)
          setErrors(r.errors || {})
          toast(r.message, r.ok ? 'success' : 'error')
          if (r.ok) onClose()
        })
      }}>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-slate-700">Nome</span>
          <input name="name" value={name} onChange={(e) => { setName(e.target.value); if (!touched) setSlug(slugify(e.target.value)) }} placeholder="Ex.: Camisetas" className={inputBase} autoFocus />
          <Err k="name" />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-slate-700">Endereço na loja</span>
          <div className="flex items-center rounded-xl bg-white shadow-sm ring-1 ring-inset ring-slate-200 focus-within:ring-2 focus-within:ring-indigo-500">
            <span className="truncate pl-3.5 text-sm text-slate-400">{storeSlug}…/</span>
            <input name="slug" value={slug} onChange={(e) => { setTouched(true); setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '')) }} className="block w-full min-w-0 rounded-xl border-0 bg-transparent px-1 py-2.5 font-mono text-sm outline-none" />
          </div>
          <Err k="slug" />
        </label>
        <div>
          <span className="mb-1.5 block text-sm font-medium text-slate-700">Imagem <span className="font-normal text-slate-400">(opcional)</span></span>
          <div className="flex items-center gap-3">
            {preview && !remove ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={preview} alt="" className="size-16 rounded-xl object-cover ring-1 ring-slate-200" />
            ) : (
              <span className="grid size-16 place-items-center rounded-xl bg-slate-100 text-slate-400 ring-1 ring-slate-200"><IconImage className="size-6" /></span>
            )}
            <label className={`${btnSecondary} cursor-pointer`}>
              Escolher
              <input type="file" name="image" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) { setPreview(URL.createObjectURL(f)); setRemove(false) } }} />
            </label>
            {preview && !remove && <button type="button" onClick={() => setRemove(true)} className="text-sm font-medium text-rose-600 hover:underline">Remover</button>}
          </div>
        </div>
        <div>
          <button type="button" onClick={() => setSeoOpen((o) => !o)} aria-expanded={seoOpen}
            className="flex w-full items-center justify-between rounded-xl bg-slate-50 px-4 py-3 text-left ring-1 ring-slate-200/70 transition hover:bg-slate-100">
            <span className="text-sm font-medium text-slate-800">SEO no Google <span className="font-normal text-slate-500">· nota {seoNow.score}</span></span>
            <span className={`text-slate-400 transition ${seoOpen ? 'rotate-180' : ''}`} aria-hidden>▾</span>
          </button>
          {seoOpen && (
            <div className="subir mt-3">
              <SeoPanel values={seo} onChange={setSeo} auto={autoSeo} url={storeUrl({ slug: storeSlug }, `/c/${slug || 'categoria'}`)} siteName={storeName} imageUrl={preview && !remove ? preview : null} errors={errors} />
            </div>
          )}
        </div>
        <div className="flex items-center justify-between rounded-xl bg-slate-50 px-4 py-3 ring-1 ring-slate-200/70">
          <span className="text-sm font-medium text-slate-800">{active ? 'Visível na loja' : 'Escondida da loja'}</span>
          <Toggle checked={active} onChange={setActive} label="Categoria visível na loja" />
        </div>
        <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} className={btnSecondary}>Cancelar</button>
          <button type="submit" disabled={pending} className={btnPrimary}>{pending ? 'Salvando…' : cat ? 'Salvar' : 'Criar categoria'}</button>
        </div>
      </form>
    </Dialog>
  )
}

function ProductsDrawer({ cat, onClose }: { cat: Cat; onClose: () => void }) {
  const toast = useToast()
  const [items, setItems] = useState<Awaited<ReturnType<typeof categoryProductsAction>>>(null)
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [q, setQ] = useState('')
  const [pending, start] = useTransition()
  useEffect(() => {
    categoryProductsAction(cat.id).then((r) => {
      setItems(r)
      setSel(new Set((r || []).filter((p) => p.inThis).map((p) => p.id)))
    })
  }, [cat.id])
  const shown = useMemo(() => (items || []).filter((p) => !q || `${p.title} ${p.sku || ''}`.toLowerCase().includes(q.toLowerCase())), [items, q])
  return (
    <Drawer open onClose={onClose} title={`Produtos em ${cat.name}`} subtitle={`${sel.size} selecionados`}
      footer={<>
        <button type="button" onClick={onClose} className={btnSecondary}>Cancelar</button>
        <button type="button" disabled={pending || !items} className={btnPrimary} onClick={() => start(async () => { const r = await setCategoryProductsAction(cat.id, [...sel]); toast(r.message, r.ok ? 'success' : 'error'); if (r.ok) onClose() })}>{pending ? 'Salvando…' : 'Salvar'}</button>
      </>}>
      <div className="relative mb-4">
        <IconSearch className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar produto" aria-label="Buscar produto" className={`${inputBase} pl-10`} />
      </div>
      {!items ? (
        <div className="space-y-2" aria-busy="true">{Array.from({ length: 6 }).map((_, i) => <div key={i} className="h-12 animate-pulse rounded-xl bg-slate-100" />)}</div>
      ) : shown.length === 0 ? (
        <p className="py-10 text-center text-sm text-slate-500">Nenhum produto.</p>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-xl ring-1 ring-slate-200">
          {shown.map((p) => (
            <li key={p.id}>
              <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-slate-50">
                <input type="checkbox" checked={sel.has(p.id)} onChange={() => setSel((s) => { const n = new Set(s); if (n.has(p.id)) n.delete(p.id); else n.add(p.id); return n })} className="size-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500" />
                {p.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.image} alt="" className="size-9 rounded-lg object-cover ring-1 ring-slate-200" />
                ) : <span className="grid size-9 place-items-center rounded-lg bg-slate-100 text-slate-400"><IconImage className="size-4" /></span>}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-slate-800">{p.title}</span>
                  <span className="block truncate text-xs text-slate-500">{p.other ? `Hoje em: ${p.other}` : p.inThis ? 'Já está aqui' : 'Sem categoria'}{p.active ? '' : ' · desativado'}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </Drawer>
  )
}
