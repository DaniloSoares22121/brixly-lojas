'use client'

import Link from 'next/link'
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ConfirmDialog, Dialog, Toggle, useToast } from '@/components/ui/client'
import { Badge, Card, CardHeader, btnPrimary, btnSecondary, inputBase } from '@/components/ui'
import { IconAlert, IconArrowLeft, IconEye, IconGrip, IconImage, IconLink, IconRefresh, IconStar, IconTrash, IconUpload, IconEdit, IconCopy } from '@/components/icons'
import { formatCents, maskMoneyInput, parseMoneyToCents, slugify } from '@/lib/format'
import { DEFAULT_PRICING, effectivePrice, profitOf, type PricingRule } from '@/lib/pricing'
import { htmlToText, toDisplayHtml } from '@/lib/richtext'
import ProductViewDrawer from './ProductViewDrawer'
import SeoPanel, { type SeoValues } from '@/components/painel/SeoPanel'
import { suggestProductSeo } from '@/lib/seo'
import { productPath, storeUrl } from '@/lib/storefront/links'
import CustomArtworkCard from './CustomArtworkCard'
import MockupCard, { type MockupInfo } from './MockupCard'
import {
  addVideoLinkAction, createCustomAction, deleteImageAction, deleteProductAction, duplicateProductAction, reorderImagesAction, replaceImageAction, saveProductAction, saveVariantsAction, updateMediaAction,
} from './actions'

export type EditorMedia = { id: string; url: string; kind: 'IMAGE' | 'VIDEO' | 'EMBED'; posterUrl: string | null; alt: string | null; source: 'SUPPLIER' | 'UPLOAD'; hidden: boolean }
export type EditorProduct = {
  id: string; title: string; description: string; sku: string; source: 'SUPPLIER' | 'MANUAL'; deletable?: boolean; artworkable?: boolean; canCreateCustom?: boolean; isCustom?: boolean; customIssue?: string | null; costCents: number | null; priceCents: number; manualPriceCents: number | null
  compareAtCents: number | null; stock: number | null; active: boolean; categoryId: string | null; removed: boolean; supplierRef: string | null
  mercadoLivre?: { fromMl: boolean; url: string | null } | null
  media: EditorMedia[]
  variants: { id: string; name: string; sku: string | null; priceCents: number | null; stock: number | null; active: boolean }[]
  views: number; sold: number
  seoTitle?: string; seoDescription?: string; seoKeywords?: string; colors?: string[]
  mockup?: MockupInfo | null
}

const money = (c: number | null | undefined) => (c != null ? maskMoneyInput(String(c)) : '')

function Err({ msg }: { msg?: string }) {
  return msg ? <p className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-rose-600" role="alert"><IconAlert className="size-3.5" />{msg}</p> : null
}

function MoneyInput(props: { name?: string; value: string; onChange: (v: string) => void; label: string; placeholder?: string; invalid?: boolean }) {
  return (
    <div className="relative">
      <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-slate-500">R$</span>
      <input name={props.name} inputMode="numeric" value={props.value} onChange={(e) => props.onChange(maskMoneyInput(e.target.value))} placeholder={props.placeholder ?? '0,00'}
        aria-label={props.label} aria-invalid={props.invalid} className={`${inputBase} pl-10 tabular-nums`} />
    </div>
  )
}

// ---------- Editor de texto (negrito, itálico, listas, título, link) ----------
function RichText({ initial, onChange }: { initial: string; onChange: (html: string) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [empty, setEmpty] = useState(!initial)
  useEffect(() => { if (ref.current) ref.current.innerHTML = initial }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const cmd = (c: string, v?: string) => {
    ref.current?.focus()
    document.execCommand(c, false, v)
    const html = ref.current?.innerHTML || ''
    setEmpty(!htmlToText(html))
    onChange(html)
  }
  const B = ({ c, v, label, children }: { c: string; v?: string; label: string; children: React.ReactNode }) => (
    <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd(c, v)} title={label} aria-label={label}
      className="grid h-8 min-w-8 place-items-center rounded-lg px-2 text-sm font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900">{children}</button>
  )
  return (
    <div className="overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-inset ring-slate-200 focus-within:ring-2 focus-within:ring-indigo-500">
      <div className="flex flex-wrap items-center gap-0.5 border-b border-slate-100 bg-slate-50/60 px-2 py-1" role="toolbar" aria-label="Formatação">
        <B c="bold" label="Negrito"><b>N</b></B>
        <B c="italic" label="Itálico"><i>I</i></B>
        <B c="underline" label="Sublinhado"><u>S</u></B>
        <span className="mx-1 h-5 w-px bg-slate-200" aria-hidden />
        <B c="formatBlock" v="h3" label="Título">T</B>
        <B c="formatBlock" v="p" label="Parágrafo">¶</B>
        <B c="insertUnorderedList" label="Lista com marcadores">• —</B>
        <B c="insertOrderedList" label="Lista numerada">1.</B>
        <B c="createLink" v="" label="Link"><IconLink className="size-4" /></B>
        <B c="removeFormat" label="Limpar formatação">⌫</B>
      </div>
      <div ref={ref} contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true" aria-label="Descrição do produto"
        data-placeholder="Conte o que o produto tem de bom: material, medidas, como usar…" data-empty={empty}
        onInput={(e) => { const html = (e.target as HTMLDivElement).innerHTML; setEmpty(!htmlToText(html)); onChange(html) }}
        onPaste={(e) => { e.preventDefault(); const text = e.clipboardData.getData('text/plain'); document.execCommand('insertText', false, text) }}
        onKeyDown={(e) => { if (e.key === 'k' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); const url = prompt('Endereço do link (https://…)'); if (url && /^https?:\/\//.test(url)) cmd('createLink', url) } }}
        className="rich min-h-48 max-h-[32rem] overflow-y-auto px-4 py-3 text-sm leading-relaxed text-slate-800 outline-none" />
    </div>
  )
}

// ---------- Mídia ----------
type Upload = { key: string; name: string; preview: string | null; progress: number; error?: string; isVideo: boolean }

function uploadFile(productId: string, file: File, onProgress: (p: number) => void): Promise<EditorMedia> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('PUT', `/api/painel/midia?produto=${encodeURIComponent(productId)}`)
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream')
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100))
    xhr.onload = () => {
      let body: { ok?: boolean; error?: string; media?: EditorMedia } = {}
      try { body = JSON.parse(xhr.responseText) } catch {}
      if (xhr.status === 200 && body.media) resolve(body.media)
      else reject(new Error(body.error || (xhr.status === 413 ? 'Arquivo grande demais.' : 'Falha no envio.')))
    }
    xhr.onerror = () => reject(new Error('Sem conexão.'))
    xhr.send(file)
  })
}

const ACCEPT = 'image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime'
function checkFile(f: File) {
  const isVideo = f.type.startsWith('video/')
  if (!isVideo && !/^image\/(jpeg|png|webp)$/.test(f.type)) return `${f.name}: use JPG, PNG, WebP, MP4, WebM ou MOV.`
  if (!isVideo && f.size > 10 * 1024 * 1024) return `${f.name}: foto maior que 10 MB.`
  if (isVideo && f.size > 95 * 1024 * 1024) return `${f.name}: vídeo maior que 95 MB.`
  return null
}

function MediaManager({ productId, media: initial, queued, onQueue }: { productId: string | null; media: EditorMedia[]; queued: File[]; onQueue: (f: File[]) => void }) {
  const toast = useToast()
  const router = useRouter()
  const [media, setMedia] = useState(initial)
  const [uploads, setUploads] = useState<Upload[]>([])
  const [drag, setDrag] = useState<number | null>(null)
  const [over, setOver] = useState(false)
  const [, start] = useTransition()
  const [linkOpen, setLinkOpen] = useState(false)
  const [altFor, setAltFor] = useState<EditorMedia | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const replaceRef = useRef<HTMLInputElement>(null)
  const replaceId = useRef<string | null>(null)
  const serverKey = initial.map((m) => `${m.id}:${m.url}:${m.hidden}:${m.alt}`).join()
  useEffect(() => setMedia(initial), [serverKey]) // eslint-disable-line react-hooks/exhaustive-deps

  const addFiles = useCallback(async (list: FileList | File[] | null) => {
    const files = Array.from(list || [])
    if (!files.length) return
    const bad = files.map(checkFile).filter(Boolean)
    if (bad.length) toast(bad[0]!, 'error')
    const ok = files.filter((f) => !checkFile(f))
    if (!productId) { onQueue([...queued, ...ok]); return }
    const items = ok.map((f) => ({ f, u: { key: `${f.name}-${f.size}-${Math.random()}`, name: f.name, preview: f.type.startsWith('image/') ? URL.createObjectURL(f) : null, progress: 0, isVideo: f.type.startsWith('video/') } as Upload }))
    setUploads((u) => [...u, ...items.map((x) => x.u)])
    let done = 0
    // 2 envios por vez
    const queue = [...items]
    const worker = async () => {
      for (let it = queue.shift(); it; it = queue.shift()) {
        const { f, u } = it
        try {
          const m = await uploadFile(productId, f, (p) => setUploads((list) => list.map((x) => (x.key === u.key ? { ...x, progress: p } : x))))
          setMedia((l) => [...l, m])
          setUploads((list) => list.filter((x) => x.key !== u.key))
          done++
        } catch (e) {
          setUploads((list) => list.map((x) => (x.key === u.key ? { ...x, error: (e as Error).message } : x)))
        }
      }
    }
    await Promise.all([worker(), worker()])
    if (done) { toast(`${done} ${done === 1 ? 'arquivo enviado' : 'arquivos enviados'}.`); router.refresh() }
  }, [productId, queued, onQueue, toast, router])

  const persist = (list: EditorMedia[]) => {
    setMedia(list)
    start(async () => {
      const r = await reorderImagesAction(productId!, list.map((i) => i.id))
      if (!r.ok) { toast(r.message, 'error'); setMedia(initial) }
    })
  }
  const move = (from: number, to: number) => {
    if (to < 0 || to >= media.length || from === to) return
    const l = [...media]
    const [it] = l.splice(from, 1)
    l.splice(to, 0, it)
    persist(l)
  }

  const zone = (
    <button type="button" onClick={() => fileRef.current?.click()}
      className={`flex w-full flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-8 text-center transition ${over ? 'border-indigo-400 bg-indigo-50/60' : 'border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/30'}`}>
      <IconUpload className="size-7 text-indigo-500" />
      <span className="mt-2 text-sm font-semibold text-slate-800">Arraste fotos e vídeos aqui ou clique para escolher</span>
      <span className="mt-1 text-xs text-slate-500">Fotos JPG, PNG ou WebP até 10 MB (viram WebP) · vídeos MP4, WebM ou MOV até 95 MB</span>
    </button>
  )

  return (
    <Card>
      <CardHeader title="Fotos e vídeos" subtitle="A primeira é a capa. Arraste para mudar a ordem." action={productId ? (
        <button type="button" onClick={() => setLinkOpen(true)} className={btnSecondary}><IconLink className="size-4" /> Link do YouTube</button>
      ) : undefined} />
      <div className="space-y-4 p-5" onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { if (e.dataTransfer.files.length) { e.preventDefault(); setOver(false); addFiles(e.dataTransfer.files) } }}>
        <input ref={fileRef} type="file" accept={ACCEPT} multiple className="sr-only" tabIndex={-1} aria-label="Escolher fotos e vídeos" onChange={(e) => { addFiles(e.target.files); e.target.value = '' }} />
        <input ref={replaceRef} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1} aria-label="Escolher foto nova"
          onChange={async (e) => {
            const f = e.target.files?.[0]; e.target.value = ''
            if (!f || !replaceId.current) return
            const fd = new FormData(); fd.set('file', f)
            const r = await replaceImageAction(replaceId.current, fd)
            toast(r.message, r.ok ? 'success' : 'error'); router.refresh()
          }} />
        {!productId && queued.length > 0 && (
          <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4">
            {queued.map((f, i) => (
              <li key={`${f.name}-${i}`} className="relative overflow-hidden rounded-xl bg-slate-100 ring-1 ring-slate-200">
                {f.type.startsWith('image/') ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={URL.createObjectURL(f)} alt="" className="aspect-square w-full object-cover" />
                ) : <span className="grid aspect-square place-items-center bg-gray-800 text-xs font-semibold text-white">Vídeo</span>}
                <button type="button" onClick={() => onQueue(queued.filter((_, k) => k !== i))} className="absolute right-1.5 top-1.5 grid size-7 place-items-center rounded-lg bg-white/90 text-slate-600 shadow" aria-label={`Tirar ${f.name}`}><IconTrash className="size-4" /></button>
                {i === 0 && <span className="absolute left-1.5 top-1.5 rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-bold uppercase text-white">Capa</span>}
              </li>
            ))}
          </ul>
        )}
        {!productId && queued.length > 0 && <p className="text-xs text-slate-500">Os arquivos são enviados quando você criar o produto.</p>}
        {media.length > 0 && (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
            {media.map((m, i) => (
              <li key={m.id} draggable onDragStart={() => setDrag(i)} onDragEnd={() => setDrag(null)} onDragOver={(e) => { if (drag !== null) e.preventDefault() }} onDrop={(e) => { if (drag !== null) { e.preventDefault(); e.stopPropagation(); move(drag, i); setDrag(null) } }}
                className={`group relative overflow-hidden rounded-xl bg-slate-100 ring-1 transition ${i === 0 ? 'ring-2 ring-indigo-500' : 'ring-slate-200'} ${drag === i ? 'opacity-40' : ''} ${m.hidden ? 'opacity-50' : ''}`}>
                <div className="relative aspect-square">
                  {m.kind === 'IMAGE' || m.posterUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={m.kind === 'IMAGE' ? m.url : m.posterUrl!} alt={m.alt || `Mídia ${i + 1}`} className="size-full object-cover" loading="lazy" />
                  ) : <span className="grid size-full place-items-center bg-gray-800 text-xs font-semibold text-white">{m.kind === 'EMBED' ? 'Vimeo' : 'Vídeo'}</span>}
                  {m.kind !== 'IMAGE' && <span className="absolute inset-0 grid place-items-center" aria-hidden><span className="grid size-9 place-items-center rounded-full bg-gray-900/70 text-white"><svg viewBox="0 0 24 24" className="ml-0.5 size-4" fill="currentColor"><path d="M8 5v14l11-7z" /></svg></span></span>}
                  <div className="absolute left-2 top-2 flex flex-col items-start gap-1">
                    {i === 0 && <span className="inline-flex items-center gap-1 rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white shadow"><IconStar className="size-3" /> Capa</span>}
                    {m.source === 'SUPPLIER' && <span className="rounded-full bg-white/95 px-2 py-0.5 text-[10px] font-semibold text-slate-700 shadow-sm">do fornecedor</span>}
                    {m.hidden && <span className="rounded-full bg-gray-900/80 px-2 py-0.5 text-[10px] font-semibold text-white">escondida</span>}
                  </div>
                  <span className="absolute right-2 top-2 hidden size-7 cursor-grab place-items-center rounded-lg bg-white/90 text-slate-500 shadow-sm sm:grid" aria-hidden><IconGrip className="size-4" /></span>
                </div>
                <div className="flex items-center justify-between gap-0.5 bg-white px-1.5 py-1">
                  <div className="flex">
                    <button type="button" onClick={() => move(i, i - 1)} disabled={i === 0} className="grid size-7 place-items-center rounded-md text-slate-600 hover:bg-slate-100 disabled:opacity-30" aria-label={`Mover mídia ${i + 1} para a esquerda`}>‹</button>
                    <button type="button" onClick={() => move(i, i + 1)} disabled={i === media.length - 1} className="grid size-7 place-items-center rounded-md text-slate-600 hover:bg-slate-100 disabled:opacity-30" aria-label={`Mover mídia ${i + 1} para a direita`}>›</button>
                  </div>
                  <div className="flex">
                    {i !== 0 && <button type="button" onClick={() => move(i, 0)} className="grid size-7 place-items-center rounded-md text-slate-600 hover:bg-indigo-50 hover:text-indigo-600" title="Usar como capa" aria-label={`Usar mídia ${i + 1} como capa`}><IconStar className="size-4" /></button>}
                    <button type="button" onClick={() => setAltFor(m)} className="grid size-7 place-items-center rounded-md text-slate-600 hover:bg-slate-100" title="Texto alternativo" aria-label={`Texto alternativo da mídia ${i + 1}`}><IconEdit className="size-4" /></button>
                    {m.kind === 'IMAGE' && <button type="button" onClick={() => { replaceId.current = m.id; replaceRef.current?.click() }} className="grid size-7 place-items-center rounded-md text-slate-600 hover:bg-slate-100" title="Trocar" aria-label={`Trocar a mídia ${i + 1}`}><IconRefresh className="size-4" /></button>}
                    {m.source === 'SUPPLIER' ? (
                      <button type="button" onClick={() => start(async () => { const r = await updateMediaAction(m.id, { hidden: !m.hidden }); toast(r.message, r.ok ? 'success' : 'error'); if (r.ok) setMedia((l) => l.map((x) => (x.id === m.id ? { ...x, hidden: !x.hidden } : x))) })}
                        className="grid size-7 place-items-center rounded-md text-slate-600 hover:bg-slate-100" title={m.hidden ? 'Mostrar na loja' : 'Esconder da loja'} aria-label={m.hidden ? `Mostrar a mídia ${i + 1}` : `Esconder a mídia ${i + 1}`}><IconEye className="size-4" /></button>
                    ) : (
                      <button type="button" onClick={() => start(async () => { const r = await deleteImageAction(m.id); toast(r.message, r.ok ? 'success' : 'error'); if (r.ok) setMedia((l) => l.filter((x) => x.id !== m.id)) })}
                        className="grid size-7 place-items-center rounded-md text-slate-600 hover:bg-rose-50 hover:text-rose-600" title="Apagar" aria-label={`Apagar a mídia ${i + 1}`}><IconTrash className="size-4" /></button>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
        {uploads.length > 0 && (
          <ul className="space-y-2" aria-live="polite">
            {uploads.map((u) => (
              <li key={u.key} className="flex items-center gap-3 rounded-xl bg-slate-50 p-2 ring-1 ring-slate-200">
                {u.preview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={u.preview} alt="" className="size-10 rounded-lg object-cover" />
                ) : <span className="grid size-10 place-items-center rounded-lg bg-gray-800 text-[10px] font-bold text-white">{u.isVideo ? 'VÍDEO' : ''}</span>}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-slate-800" title={u.name}>{u.name}</p>
                  {u.error ? <p className="text-xs font-medium text-rose-600">{u.error}</p> : (
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-valuenow={u.progress} aria-valuemin={0} aria-valuemax={100} aria-label={`Enviando ${u.name}`}>
                      <div className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-fuchsia-500 transition-all" style={{ width: `${u.progress}%` }} />
                    </div>
                  )}
                </div>
                <span className="w-12 text-right text-xs tabular-nums text-slate-600">{u.error ? '' : u.progress === 100 ? 'salvando' : `${u.progress}%`}</span>
                {u.error && <button type="button" onClick={() => setUploads((l) => l.filter((x) => x.key !== u.key))} className="text-xs font-medium text-slate-600 hover:underline">Fechar</button>}
              </li>
            ))}
          </ul>
        )}
        {zone}
      </div>

      <Dialog open={linkOpen} onClose={() => setLinkOpen(false)} title="Vídeo do YouTube ou Vimeo">
        <form className="space-y-4" onSubmit={(e) => {
          e.preventDefault()
          const link = String(new FormData(e.currentTarget).get('link') || '')
          start(async () => { const r = await addVideoLinkAction(productId!, link); toast(r.message, r.ok ? 'success' : 'error'); if (r.ok) { setLinkOpen(false); router.refresh() } })
        }}>
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-slate-700">Link do vídeo</span>
            <input name="link" type="url" required placeholder="https://www.youtube.com/watch?v=…" className={inputBase} autoFocus />
          </label>
          <div className="flex justify-end gap-2"><button type="button" onClick={() => setLinkOpen(false)} className={btnSecondary}>Cancelar</button><button className={btnPrimary}>Adicionar</button></div>
        </form>
      </Dialog>
      <Dialog open={!!altFor} onClose={() => setAltFor(null)} title="Texto alternativo">
        <form className="space-y-4" onSubmit={(e) => {
          e.preventDefault()
          const alt = String(new FormData(e.currentTarget).get('alt') || '')
          const m = altFor!
          start(async () => { const r = await updateMediaAction(m.id, { alt }); toast(r.message, r.ok ? 'success' : 'error'); if (r.ok) { setMedia((l) => l.map((x) => (x.id === m.id ? { ...x, alt } : x))); setAltFor(null) } })
        }}>
          <p className="text-sm text-slate-600">Descreva a foto para quem usa leitor de tela e para o Google. Ex.: “Camiseta preta lisa, frente”.</p>
          <input name="alt" defaultValue={altFor?.alt ?? ''} maxLength={200} className={inputBase} autoFocus aria-label="Texto alternativo" />
          <div className="flex justify-end gap-2"><button type="button" onClick={() => setAltFor(null)} className={btnSecondary}>Cancelar</button><button className={btnPrimary}>Salvar</button></div>
        </form>
      </Dialog>
    </Card>
  )
}

// ---------- Editor ----------
type VariantRow = { id: string; name: string; sku: string; price: string; stock: string; active: boolean }

export default function ProductEditor({ product, categories, rule, isNew, storeName, storeSlug }: { product: EditorProduct | null; categories: { id: string; name: string }[]; rule: PricingRule; isNew?: boolean; storeName: string; storeSlug?: string }) {
  const toast = useToast()
  const router = useRouter()
  const p = product
  const isSupplier = p?.source === 'SUPPLIER'
  const [pending, start] = useTransition()
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [dirty, setDirty] = useState(false)
  const [title, setTitle] = useState(p?.title ?? '')
  const [description, setDescription] = useState(toDisplayHtml(p?.description))
  const [active, setActive] = useState(p?.active ?? true)
  const [priceMode, setPriceMode] = useState<'rule' | 'manual'>(p && p.manualPriceCents == null && p.costCents != null ? 'rule' : 'manual')
  const [price, setPrice] = useState(money(p?.manualPriceCents ?? p?.priceCents))
  const [cost, setCost] = useState(money(p?.costCents))
  const [compareAt, setCompareAt] = useState(money(p?.compareAtCents))
  const [categoryId, setCategoryId] = useState(p?.categoryId ?? '')
  const [sku, setSku] = useState(p?.sku ?? '')
  const [stock, setStock] = useState(p?.stock != null ? String(p.stock) : '')
  const [variants, setVariants] = useState<VariantRow[]>((p?.variants || []).map((v) => ({ id: v.id, name: v.name, sku: v.sku ?? '', price: money(v.priceCents), stock: v.stock != null ? String(v.stock) : '', active: v.active })))
  const [variantsDirty, setVariantsDirty] = useState(false)
  const [seo, setSeo] = useState<SeoValues>({ title: p?.seoTitle ?? '', description: p?.seoDescription ?? '', keywords: p?.seoKeywords ?? '' })
  const [queued, setQueued] = useState<File[]>([])
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [viewing, setViewing] = useState(false)
  const touch = <T,>(set: (v: T) => void) => (v: T) => { set(v); setDirty(true) }

  const costCents = isSupplier ? p!.costCents : parseMoneyToCents(cost || '')
  const preview = useMemo(() => {
    const manual = priceMode === 'manual' ? parseMoneyToCents(price || '') : null
    const value = effectivePrice({ costCents, manualPriceCents: manual, priceCents: 0 }, rule)
    return { value, ...profitOf(value, costCents) }
  }, [priceMode, price, costCents, rule])
  const ruleValue = costCents ? effectivePrice({ costCents, manualPriceCents: null }, rule) : null

  // Proteção: sair com alterações não salvas.
  useEffect(() => {
    if (!dirty && !variantsDirty && !queued.length) return
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [dirty, variantsDirty, queued.length])

  const formRef = useRef<HTMLFormElement>(null)
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); formRef.current?.requestSubmit() } }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [])

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fd = new FormData()
    Object.entries({ title, description, sku, categoryId, priceMode, price: priceMode === 'manual' ? price : '', compareAt, cost, stock, active: active ? '1' : '0', seoTitle: seo.title, seoDescription: seo.description, seoKeywords: seo.keywords }).forEach(([k, v]) => fd.set(k, v))
    start(async () => {
      const r = await saveProductAction(p?.id ?? null, fd)
      setErrors(r.errors || {})
      if (!r.ok) { toast(r.message, 'error'); return }
      if (p && variantsDirty) {
        const v = await saveVariantsAction(p.id, variants)
        if (!v.ok) { toast(v.message, 'error'); return }
        setVariantsDirty(false)
      }
      setDirty(false)
      if (!p && r.id) {
        // Produto novo: envia os arquivos escolhidos e abre a edição.
        let failed = 0
        for (const f of queued) { try { await uploadFile(r.id, f, () => {}) } catch { failed++ } }
        setQueued([])
        toast(failed ? `Produto criado. ${failed} arquivo(s) não foram enviados.` : 'Produto criado!', failed ? 'error' : 'success')
        router.replace(`/painel/produtos/${r.id}`)
        return
      }
      toast('Alterações salvas.')
      router.refresh()
    })
  }

  const categoryName = categories.find((c) => c.id === categoryId)?.name ?? null
  const bodyText = htmlToText(description)
  const autoSeo = useMemo(() => suggestProductSeo({ title: title || 'Nome do produto', description: bodyText, categoryName, storeName, colors: p?.colors }), [title, bodyText, categoryName, storeName, p?.colors])
  const shopSlug = storeSlug || slugify(storeName) || 'sua-loja'
  const publicUrl = storeUrl({ slug: shopSlug }, productPath({ id: p?.id ?? 'novo', title: title || 'produto' }))
  const visibleMedia = (p?.media || []).filter((m) => !m.hidden && m.kind === 'IMAGE')

  return (
    <div className="subir pb-24">
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <Link href="/painel/produtos" className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"><IconArrowLeft className="size-4" /> Produtos</Link>
          <h2 className="mt-1 truncate text-2xl font-bold tracking-tight text-slate-900" title={title}>{isNew ? 'Novo produto' : title || p!.title}</h2>
          {p && (
            <p className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-600">
              {isSupplier ? <Badge tone="violet">Drop System</Badge> : !p.mercadoLivre?.fromMl && <Badge tone="slate">Criado por você</Badge>}
              {p.mercadoLivre && <Badge tone="amber">{p.mercadoLivre.fromMl ? 'Veio do Mercado Livre' : 'Ligado ao Mercado Livre'}</Badge>}
              {p.isCustom && <Badge tone="indigo">Personalizado</Badge>}
              {p.removed && <Badge tone="red">Indisponível no fornecedor</Badge>}
              <span>{p.views} visitas · {p.sold} vendidos</span>
            </p>
          )}
        </div>
        {p && (
          <div className="flex shrink-0 flex-wrap gap-2">
            {p.canCreateCustom && <button type="button" disabled={pending} onClick={() => start(async () => { const r = await createCustomAction(p.id); toast(r.message, r.ok ? 'success' : 'error'); if (r.ok && r.id) router.push(`/painel/produtos/${r.id}`) })} className={btnSecondary}><IconUpload className="size-4" /> Criar personalizado</button>}
            <button type="button" disabled={pending} onClick={() => start(async () => { const r = await duplicateProductAction(p.id); toast(r.message, r.ok ? 'success' : 'error'); if (r.ok && r.id) router.push(`/painel/produtos/${r.id}`) })} className={btnSecondary}><IconCopy className="size-4" /> Clonar</button>
            <button type="button" onClick={() => setViewing(true)} className={btnSecondary}><IconEye className="size-4" /> Visualizar</button>
          </div>
        )}
      </div>

      {p?.mercadoLivre?.fromMl && (
        <p className="mb-6 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200">
          Nome, descrição, preço e fotos deste produto seguem o anúncio: mude no Mercado Livre e a loja acompanha. Estoque, categoria e SEO você muda aqui.
          {p.mercadoLivre.url && <> <a href={p.mercadoLivre.url} target="_blank" rel="noopener" className="font-semibold underline">Abrir o anúncio</a></>}
        </p>
      )}

      <form ref={formRef} onSubmit={submit} noValidate className="grid gap-6 lg:grid-cols-3 [&>*]:min-w-0">
        <div className="min-w-0 space-y-6 lg:col-span-2">
          <Card>
            <CardHeader title="Informações" subtitle={isSupplier ? 'Veio do fornecedor. O que você editar aqui não é sobrescrito pela sincronização.' : undefined} />
            <div className="space-y-4 p-5">
              <label className="block">
                <span className="mb-1.5 flex justify-between text-sm font-medium text-slate-700">Título <span className="text-xs font-normal text-slate-500">{title.length}/150</span></span>
                <input value={title} onChange={(e) => touch(setTitle)(e.target.value)} className={inputBase} maxLength={150} aria-invalid={!!errors.title} placeholder="Ex.: Camiseta básica 100% algodão" />
                <Err msg={errors.title} />
              </label>
              <div>
                <span className="mb-1.5 block text-sm font-medium text-slate-700">Descrição</span>
                <RichText initial={description} onChange={touch(setDescription)} />
                <Err msg={errors.description} />
              </div>
            </div>
          </Card>

          {p?.customIssue && <p className="flex items-start gap-2 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700 ring-1 ring-rose-200"><IconAlert className="mt-0.5 size-4 shrink-0" />{p.customIssue} Ele saiu do ar sozinho.</p>}

          <MediaManager productId={p?.id ?? null} media={p?.media ?? []} queued={queued} onQueue={setQueued} />

          {p?.artworkable && <CustomArtworkCard productId={p.id} />}
          {p?.mockup && <MockupCard productId={p.id} info={p.mockup} />}

          {variants.length > 0 && (
            <Card className="overflow-hidden">
              <CardHeader title={`Variações (${variants.length})`} subtitle="Preço vazio = preço do produto. Desative o que não quer vender." />
              <div className="max-h-[28rem] overflow-auto">
                <table className="w-full min-w-[560px] text-left text-sm">
                  <thead className="sticky top-0 z-[1] bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    <tr><th scope="col" className="px-5 py-2.5">Variação</th><th scope="col" className="px-2 py-2.5">SKU</th><th scope="col" className="px-2 py-2.5">Preço</th><th scope="col" className="px-2 py-2.5">Estoque</th><th scope="col" className="px-5 py-2.5 text-right">Vender</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {variants.map((v, k) => {
                      const upd = (patch: Partial<VariantRow>) => { setVariants((l) => l.map((x, j) => (j === k ? { ...x, ...patch } : x))); setVariantsDirty(true) }
                      return (
                        <tr key={v.id} className={v.active ? '' : 'opacity-60'}>
                          <td className="whitespace-nowrap px-5 py-2 font-medium text-slate-800">{v.name}</td>
                          <td className="px-2 py-2"><input value={v.sku} onChange={(e) => upd({ sku: e.target.value })} aria-label={`SKU de ${v.name}`} className="w-36 rounded-lg border-0 bg-white px-2 py-1.5 font-mono text-xs ring-1 ring-inset ring-slate-200 focus:ring-2 focus:ring-indigo-500 outline-none" /></td>
                          <td className="px-2 py-2"><input value={v.price} onChange={(e) => upd({ price: maskMoneyInput(e.target.value) })} placeholder={formatCents(preview.value).replace('R$', '').trim()} inputMode="numeric" aria-label={`Preço de ${v.name}`} className="w-24 rounded-lg border-0 bg-white px-2 py-1.5 text-right text-sm tabular-nums ring-1 ring-inset ring-slate-200 focus:ring-2 focus:ring-indigo-500 outline-none" /></td>
                          <td className="px-2 py-2"><input value={v.stock} onChange={(e) => upd({ stock: e.target.value.replace(/\D/g, '').slice(0, 6) })} disabled={isSupplier} placeholder="—" title={isSupplier ? 'Estoque do fornecedor' : undefined} inputMode="numeric" aria-label={`Estoque de ${v.name}`} className="w-20 rounded-lg border-0 bg-white px-2 py-1.5 text-right text-sm tabular-nums ring-1 ring-inset ring-slate-200 focus:ring-2 focus:ring-indigo-500 outline-none disabled:bg-slate-50" /></td>
                          <td className="px-5 py-2 text-right"><Toggle checked={v.active} label={`Vender ${v.name}`} onChange={(val) => upd({ active: val })} /></td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          <SeoPanel values={seo} onChange={(v) => { setSeo(v); setDirty(true) }} auto={autoSeo} url={publicUrl} siteName={storeName} errors={errors}
            imageUrl={visibleMedia[0]?.url ?? null} images={visibleMedia.length} bodyLength={bodyText.length} priceLabel={preview.value ? formatCents(preview.value) : null} />
        </div>

        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader title="Status" />
            <div className="space-y-3 p-5">
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1" role="radiogroup" aria-label="Status do produto">
                {([[true, 'Ativo'], [false, 'Rascunho']] as const).map(([v, label]) => (
                  <button key={label} type="button" role="radio" aria-checked={active === v} onClick={() => touch(setActive)(v)}
                    className={`rounded-lg px-3 py-2 text-sm font-semibold transition ${active === v ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>{label}</button>
                ))}
              </div>
              <p className="text-xs text-slate-600">{active ? 'Aparece na loja e pode ser vendido.' : 'Fica escondido da loja enquanto você termina.'}</p>
            </div>
          </Card>

          <Card>
            <CardHeader title="Preço e margem" subtitle={`Regra da loja: custo + ${rule.markupPercent.toLocaleString('pt-BR')}% · sugerido pelo estudo: ${DEFAULT_PRICING.markupPercent}%`} />
            <div className="space-y-4 p-5">
              <div>
                <span className="mb-1.5 block text-sm font-medium text-slate-700">Custo {isSupplier && <span className="font-normal text-slate-500">(Drop System)</span>}</span>
                {isSupplier ? <p className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-sm font-semibold tabular-nums text-slate-900 ring-1 ring-inset ring-slate-200">{p!.costCents != null ? formatCents(p!.costCents) : '—'}</p>
                  : <MoneyInput value={cost} onChange={touch(setCost)} label="Custo" invalid={!!errors.cost} />}
                <Err msg={errors.cost} />
              </div>
              <fieldset>
                <legend className="mb-1.5 block text-sm font-medium text-slate-700">Preço de venda</legend>
                <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1" role="radiogroup" aria-label="Como calcular o preço">
                  {(['rule', 'manual'] as const).map((m) => (
                    <button key={m} type="button" role="radio" aria-checked={priceMode === m} onClick={() => touch(setPriceMode)(m)} disabled={m === 'rule' && !costCents}
                      className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition disabled:opacity-40 ${priceMode === m ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>
                      {m === 'rule' ? 'Pela regra' : 'À mão'}
                    </button>
                  ))}
                </div>
                {priceMode === 'manual' ? <div className="mt-3"><MoneyInput value={price} onChange={touch(setPrice)} label="Preço de venda" invalid={!!errors.price} /></div>
                  : <p className="mt-3 text-xs text-slate-600">Pela regra fica <strong className="text-slate-900">{ruleValue ? formatCents(ruleValue) : '—'}</strong> e acompanha o custo do fornecedor.</p>}
                <Err msg={errors.price} />
              </fieldset>
              <div className="rounded-xl bg-gradient-to-br from-slate-50 to-indigo-50/50 p-4 ring-1 ring-slate-200/70">
                <div className="flex items-center justify-between gap-2 text-center">
                  <div className="min-w-0"><p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Custo</p><p className="mt-1 text-sm font-bold tabular-nums text-slate-700">{costCents != null ? formatCents(costCents) : '—'}</p></div>
                  <span className="text-slate-400" aria-hidden>→</span>
                  <div className="min-w-0"><p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Preço</p><p className="mt-1 text-sm font-bold tabular-nums text-slate-900">{formatCents(preview.value)}</p></div>
                  <span className="text-slate-400" aria-hidden>→</span>
                  <div className="min-w-0"><p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Lucro</p><p className={`mt-1 text-sm font-bold tabular-nums ${preview.profitCents == null ? 'text-slate-500' : preview.profitCents < 0 ? 'text-rose-600' : 'text-emerald-600'}`}>{preview.profitCents == null ? '—' : `${formatCents(preview.profitCents)}`}</p><p className="text-[11px] font-semibold tabular-nums text-slate-600">{preview.marginPercent == null ? '' : `${preview.marginPercent.toLocaleString('pt-BR')}%`}</p></div>
                </div>
                <p className="mt-3 text-center text-[11px] text-slate-600">Antes da taxa do pagamento, do imposto e do frete.</p>
              </div>
              <label className="block">
                <span className="mb-1.5 block text-sm font-medium text-slate-700">Preço “de” <span className="font-normal text-slate-500">(opcional, aparece riscado)</span></span>
                <MoneyInput value={compareAt} onChange={touch(setCompareAt)} label="Preço de" invalid={!!errors.compareAt} />
                <Err msg={errors.compareAt} />
              </label>
            </div>
          </Card>

          <Card>
            <CardHeader title="Organização" />
            <div className="space-y-4 p-5">
              <label className="block">
                <span className="mb-1.5 block text-sm font-medium text-slate-700">Categoria</span>
                <select value={categoryId} onChange={(e) => touch(setCategoryId)(e.target.value)} className={inputBase}>
                  <option value="">Sem categoria</option>
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                <Err msg={errors.categoryId} />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-sm font-medium text-slate-700">SKU {isSupplier && <span className="font-normal text-slate-500">(do fornecedor)</span>}</span>
                <input value={sku} onChange={(e) => touch(setSku)(e.target.value)} readOnly={isSupplier} className={`${inputBase} font-mono ${isSupplier ? 'bg-slate-50 text-slate-600' : ''}`} maxLength={60} />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-sm font-medium text-slate-700">Estoque</span>
                <input value={stock} onChange={(e) => touch(setStock)(e.target.value.replace(/\D/g, '').slice(0, 7))} inputMode="numeric" readOnly={isSupplier} placeholder={isSupplier ? 'Sob encomenda (fornecedor)' : 'Vazio = sob encomenda'} className={`${inputBase} tabular-nums ${isSupplier ? 'bg-slate-50 text-slate-600' : ''}`} />
                <Err msg={errors.stock} />
              </label>
            </div>
          </Card>
        </div>

        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur lg:left-[var(--sidebar-w,16rem)]">
          <div className="flex items-center gap-3 px-4 py-3 sm:px-6 lg:px-8">
            <p className={`hidden min-w-0 flex-1 truncate text-sm sm:block ${dirty || variantsDirty || queued.length ? 'font-medium text-amber-700' : 'text-slate-500'}`}>
              {dirty || variantsDirty || queued.length ? '● Alterações não salvas' : isNew ? 'Preencha e crie o produto' : 'Tudo salvo'}
              <span className="ml-2 hidden text-xs text-slate-400 lg:inline">Ctrl+S salva</span>
            </p>
            {p && (p.deletable ?? p.source === 'MANUAL') && <button type="button" onClick={() => setConfirmDelete(true)} className="rounded-xl px-3 py-2 text-sm font-medium text-rose-600 hover:bg-rose-50"><IconTrash className="mr-1 inline size-4" />Excluir</button>}
            <Link href="/painel/produtos" className={`${btnSecondary} ml-auto sm:ml-0`}>Voltar</Link>
            <button type="submit" disabled={pending} className={btnPrimary}>{pending ? 'Salvando…' : isNew ? 'Criar produto' : 'Salvar'}</button>
          </div>
        </div>
      </form>

      {viewing && p && <ProductViewDrawer id={p.id} onClose={() => setViewing(false)} />}
      <ConfirmDialog open={confirmDelete} onClose={() => setConfirmDelete(false)} danger title="Excluir produto?" confirmLabel="Excluir" pending={pending}
        text={<>O produto <strong>{p?.title}</strong> e as fotos dele serão apagados. Se ele já tiver pedidos, só será desativado.</>}
        onConfirm={() => start(async () => { const r = await deleteProductAction(p!.id); if (r) { toast(r.message, r.ok ? 'success' : 'error'); setConfirmDelete(false) } })} />
    </div>
  )
}
