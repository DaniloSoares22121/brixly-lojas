'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Toggle, useToast } from '@/components/ui/client'
import { Badge, Card, CardHeader, btnPrimary, btnSecondary, inputBase } from '@/components/ui'
import { IconChevronDown, IconExternal, IconGrip, IconImage, IconTrash, IconUpload } from '@/components/icons'
import { BANNER_DESKTOP, BANNER_MOBILE, externalLinkOk, isExternalLink } from '@/lib/storefront/appearance'
import { addBannersAction, deleteBannerAction, reorderBannersAction, updateBannerAction } from './actions'

export type BannerRow = { id: string; imageUrl: string; mobileUrl: string | null; link: string | null; alt: string | null; active: boolean }

function kindOf(link: string | null): 'none' | 'produto' | 'categoria' | 'url' {
  if (!link) return 'none'
  if (isExternalLink(link)) return 'url'
  return link.startsWith('/c/') ? 'categoria' : 'produto'
}

function BannerEditor({ b, n, total, products, categories, onMove, dragProps }: {
  b: BannerRow; n: number; total: number; products: { title: string; path: string }[]; categories: { name: string; slug: string }[]
  onMove: (dir: -1 | 1) => void; dragProps: React.HTMLAttributes<HTMLLIElement> & { draggable: boolean }
}) {
  const toast = useToast()
  const router = useRouter()
  const [pending, start] = useTransition()
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState(kindOf(b.link))
  const [value, setValue] = useState(kindOf(b.link) === 'categoria' ? b.link!.slice(3) : b.link || '')
  const [active, setActive] = useState(b.active)
  const [alt, setAlt] = useState(b.alt || '')
  const [removeMobile, setRemoveMobile] = useState(false)
  const mobile = useRef<HTMLInputElement>(null)
  const image = useRef<HTMLInputElement>(null)
  const urlBad = kind === 'url' && value.trim() !== '' && !externalLinkOk(value)

  function save(overrides: Partial<{ active: boolean }> = {}) {
    const fd = new FormData()
    fd.set('linkKind', kind === 'none' ? '' : kind)
    fd.set('linkValue', kind === 'none' ? '' : value)
    fd.set('alt', alt)
    fd.set('active', (overrides.active ?? active) ? '1' : '0')
    if (removeMobile) fd.set('removeMobile', '1')
    const m = mobile.current?.files?.[0]
    if (m) fd.set('mobile', m)
    const d = image.current?.files?.[0]
    if (d) fd.set('image', d)
    start(async () => {
      const r = await updateBannerAction(b.id, fd)
      toast(r.message, r.ok ? 'success' : 'error')
      if (r.ok) { setRemoveMobile(false); if (mobile.current) mobile.current.value = ''; if (image.current) image.current.value = ''; router.refresh() }
    })
  }

  const linkLabel = !b.link ? 'Sem link' : isExternalLink(b.link) ? `Abre ${b.link} (nova aba)` : b.link.startsWith('/c/') ? `Categoria: ${categories.find((c) => `/c/${c.slug}` === b.link)?.name || b.link}` : `Produto: ${products.find((p) => p.path === b.link)?.title || b.link}`

  return (
    <li {...dragProps} className={`bg-white ${dragProps.className || ''}`}>
      <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
        <div className="flex items-center gap-2">
          <span className="hidden cursor-grab text-slate-400 active:cursor-grabbing sm:block" title="Arraste para mudar a ordem" aria-hidden><IconGrip className="size-5" /></span>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={b.imageUrl} alt={b.alt || ''} className={`aspect-[16/5] w-full rounded-lg object-cover ring-1 ring-slate-200 sm:w-52 ${b.active ? '' : 'opacity-40 grayscale'}`} draggable={false} />
        </div>
        <div className="min-w-0 flex-1 text-sm">
          <p className="flex flex-wrap items-center gap-2 font-semibold text-slate-900">Banner {n} {b.active ? <Badge tone="green">Ativo</Badge> : <Badge tone="slate">Inativo</Badge>}{b.mobileUrl && <Badge tone="indigo">Com versão de celular</Badge>}</p>
          <p className="mt-0.5 truncate text-xs text-slate-500">{linkLabel}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Toggle checked={active} label={`Banner ${n} ativo`} onChange={(v) => { setActive(v); save({ active: v }) }} disabled={pending} />
          <button type="button" disabled={pending || n === 1} onClick={() => onMove(-1)} className={btnSecondary} aria-label={`Subir banner ${n}`}>↑</button>
          <button type="button" disabled={pending || n === total} onClick={() => onMove(1)} className={btnSecondary} aria-label={`Descer banner ${n}`}>↓</button>
          <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className={btnSecondary}>Editar <IconChevronDown className={`size-4 transition ${open ? 'rotate-180' : ''}`} /></button>
          <button type="button" disabled={pending} onClick={() => start(async () => { const r = await deleteBannerAction(b.id); toast(r.message, r.ok ? 'success' : 'error'); router.refresh() })}
            className="grid size-10 place-items-center rounded-xl text-slate-500 ring-1 ring-inset ring-slate-200 hover:bg-rose-50 hover:text-rose-600" aria-label={`Remover banner ${n}`}><IconTrash className="size-4" /></button>
        </div>
      </div>
      {open && (
        <div className="grid gap-4 border-t border-slate-100 bg-slate-50/60 p-4 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-slate-700">Ao clicar, levar para</span>
            <select value={kind} onChange={(e) => { setKind(e.target.value as typeof kind); setValue('') }} className={inputBase}>
              <option value="none">Nenhum lugar</option>
              <option value="produto">Um produto da loja</option>
              {categories.length > 0 && <option value="categoria">Uma categoria da loja</option>}
              <option value="url">Outro endereço (abre em nova aba)</option>
            </select>
          </label>
          {kind === 'produto' ? (
            <label className="block"><span className="mb-1.5 block text-sm font-medium text-slate-700">Produto</span>
              <select value={value} onChange={(e) => setValue(e.target.value)} className={inputBase}><option value="">Escolha…</option>{products.map((p) => <option key={p.path} value={p.path}>{p.title}</option>)}</select>
            </label>
          ) : kind === 'categoria' ? (
            <label className="block"><span className="mb-1.5 block text-sm font-medium text-slate-700">Categoria</span>
              <select value={value} onChange={(e) => setValue(e.target.value)} className={inputBase}><option value="">Escolha…</option>{categories.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}</select>
            </label>
          ) : kind === 'url' ? (
            <label className="block"><span className="mb-1.5 block text-sm font-medium text-slate-700">Endereço</span>
              <input value={value} onChange={(e) => setValue(e.target.value)} inputMode="url" placeholder="https://instagram.com/minhaloja" className={inputBase} aria-invalid={urlBad} />
              {urlBad && <span className="mt-1 block text-xs font-medium text-rose-600">Use um endereço completo que comece com https://</span>}
            </label>
          ) : <span className="hidden sm:block" />}
          <label className="block sm:col-span-2"><span className="mb-1.5 block text-sm font-medium text-slate-700">Texto alternativo (o que a imagem mostra, para leitores de tela)</span>
            <input value={alt} maxLength={120} onChange={(e) => setAlt(e.target.value)} placeholder="Ex.: Coleção de verão com até 30% de desconto" className={inputBase} />
          </label>
          <div>
            <p className="mb-1.5 text-sm font-medium text-slate-700">Trocar imagem do computador <span className="font-normal text-slate-500">({BANNER_DESKTOP.label})</span></p>
            <input ref={image} type="file" accept="image/jpeg,image/png,image/webp" className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-white file:px-3 file:py-2 file:text-sm file:font-semibold file:ring-1 file:ring-slate-200" />
          </div>
          <div>
            <p className="mb-1.5 text-sm font-medium text-slate-700">Imagem do celular <span className="font-normal text-slate-500">(opcional, {BANNER_MOBILE.label})</span></p>
            {b.mobileUrl && !removeMobile && (
              <div className="mb-2 flex items-center gap-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={b.mobileUrl} alt="" className="size-14 rounded-lg object-cover ring-1 ring-slate-200" />
                <button type="button" onClick={() => setRemoveMobile(true)} className="text-xs font-semibold text-rose-600 hover:underline">Remover versão de celular</button>
              </div>
            )}
            <input ref={mobile} type="file" accept="image/jpeg,image/png,image/webp" className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-white file:px-3 file:py-2 file:text-sm file:font-semibold file:ring-1 file:ring-slate-200" />
            <p className="mt-1 text-xs text-slate-500">Sem ela, o celular mostra a imagem do computador inteira, sem cortar.</p>
          </div>
          <div className="flex justify-end gap-2 sm:col-span-2">
            <button type="button" onClick={() => setOpen(false)} className={btnSecondary}>Fechar</button>
            <button type="button" disabled={pending || urlBad || ((kind === 'produto' || kind === 'categoria' || kind === 'url') && !value.trim())} onClick={() => save()} className={btnPrimary}>{pending ? 'Salvando…' : 'Salvar banner'}</button>
          </div>
        </div>
      )}
    </li>
  )
}

/** Banners da loja: quantos quiser, vários de uma vez, ordem arrastando (ou setas), link, ativo, versão de celular. */
export default function BannerManager({ banners, products, categories, storeUrl }: { banners: BannerRow[]; products: { title: string; path: string }[]; categories: { name: string; slug: string }[]; storeUrl: string }) {
  const toast = useToast()
  const router = useRouter()
  const [list, setList] = useState(banners)
  const [drag, setDrag] = useState<number | null>(null)
  const [uploading, setUploading] = useState<{ done: number; total: number } | null>(null)
  const [, start] = useTransition()
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => setList(banners), [banners])

  function persist(next: BannerRow[]) {
    setList(next)
    start(async () => { const r = await reorderBannersAction(next.map((b) => b.id)); if (!r.ok) toast(r.message, 'error'); router.refresh() })
  }
  function move(from: number, to: number) {
    if (to < 0 || to >= list.length || from === to) return
    const next = [...list]
    const [x] = next.splice(from, 1)
    next.splice(to, 0, x)
    persist(next)
  }

  async function upload(files: FileList) {
    const arr = [...files]
    setUploading({ done: 0, total: arr.length })
    let ok = 0
    // uma imagem por envio: nada de estourar o limite de tamanho com muitas fotos grandes
    for (const [k, f] of arr.entries()) {
      const fd = new FormData()
      fd.append('images', f)
      const r = await addBannersAction(fd)
      if (r.ok) ok++
      else toast(r.message, 'error')
      setUploading({ done: k + 1, total: arr.length })
    }
    setUploading(null)
    if (input.current) input.current.value = ''
    if (ok) toast(`${ok} ${ok === 1 ? 'banner adicionado' : 'banners adicionados'}.`)
    router.refresh()
  }

  const activeCount = list.filter((b) => b.active).length
  return (
    <Card className="overflow-hidden">
      <CardHeader title={`Banners (${activeCount} ${activeCount === 1 ? 'ativo' : 'ativos'} de ${list.length})`}
        subtitle={`Passam sozinhos no topo da loja, como slide. Computador: ${BANNER_DESKTOP.label} · celular (opcional): ${BANNER_MOBILE.label}. Arraste para mudar a ordem.`}
        action={<a href={storeUrl} target="_blank" rel="noopener" className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-indigo-600 hover:text-indigo-800"><IconExternal className="size-4" /> Ver na loja</a>} />
      <div className="border-b border-slate-100 p-4">
        <input ref={input} type="file" multiple accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => e.target.files?.length && upload(e.target.files)} />
        <button type="button" disabled={!!uploading} onClick={() => input.current?.click()}
          className="flex w-full flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-slate-300 px-4 py-6 text-sm text-slate-600 transition hover:border-indigo-400 hover:bg-indigo-50/40 disabled:opacity-60"
          onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (e.dataTransfer.files.length) upload(e.dataTransfer.files) }}>
          <IconUpload className="size-6 text-indigo-500" />
          <span className="font-semibold text-slate-800">{uploading ? `Enviando ${uploading.done} de ${uploading.total}…` : 'Adicionar banners'}</span>
          <span className="text-xs">Escolha ou solte uma ou várias imagens (JPG, PNG ou WebP). Cada imagem vira um banner.</span>
        </button>
      </div>
      {list.length === 0 ? (
        <p className="flex items-center gap-2 p-5 text-sm text-slate-500"><IconImage className="size-4" /> Sem banners: a loja mostra um banner automático com a sua cor e a sua frase.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {list.map((b, k) => (
            <BannerEditor key={b.id} b={b} n={k + 1} total={list.length} products={products} categories={categories} onMove={(dir) => move(k, k + dir)}
              dragProps={{
                draggable: true,
                onDragStart: (e) => { setDrag(k); e.dataTransfer.effectAllowed = 'move' },
                onDragOver: (e) => e.preventDefault(),
                onDrop: (e) => { e.preventDefault(); if (drag != null) move(drag, k); setDrag(null) },
                onDragEnd: () => setDrag(null),
                className: drag === k ? 'opacity-50' : '',
              }} />
          ))}
        </ul>
      )}
    </Card>
  )
}
