'use client'

import { useCallback, useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useToast } from '@/components/ui/client'
import { Badge, Card, CardHeader, btnSecondary, inputBase } from '@/components/ui'
import { IconAlert, IconTrash, IconUpload } from '@/components/icons'
import { formatCents } from '@/lib/format'
import { artworkPanelAction, removeArtworkAction, saveArtworkNotesAction, type ArtworkPanel } from './actions'

/** Estampas do personalizado: um PNG por local de impressão permitido para a peça base no Drop System. */
export default function CustomArtworkCard({ productId }: { productId: string }) {
  const toast = useToast()
  const router = useRouter()
  const [data, setData] = useState<ArtworkPanel | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [warnings, setWarnings] = useState<Record<string, string[]>>({})
  const [pending, start] = useTransition()
  const target = useRef<string | null>(null)
  const file = useRef<HTMLInputElement>(null)

  const load = useCallback(() => artworkPanelAction(productId).then(setData), [productId])
  useEffect(() => { void load() }, [load])

  async function upload(placementId: string, f: File) {
    if (f.type !== 'image/png') return toast('A estampa precisa ser PNG.', 'error')
    if (f.size > 20 * 1024 * 1024) return toast('Estampa maior que 20 MB.', 'error')
    setBusy(placementId)
    try {
      const res = await fetch(`/api/painel/midia?estampa=${encodeURIComponent(productId)}&local=${encodeURIComponent(placementId)}`, { method: 'PUT', headers: { 'content-type': 'image/png' }, body: f })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) return toast(d.error || 'Não foi possível enviar a estampa.', 'error')
      setWarnings((w) => ({ ...w, [placementId]: d.warnings || [] }))
      toast(d.warnings?.length ? 'Estampa enviada (veja os avisos).' : 'Estampa enviada.', d.warnings?.length ? 'info' : 'success')
      await load()
      router.refresh()
    } finally {
      setBusy(null)
    }
  }

  if (!data) return <Card><CardHeader title="Estampas" subtitle="Carregando os locais de impressão do Drop System…" /><div className="h-24 animate-pulse bg-slate-50" /></Card>
  if (!data.ok) return <Card><CardHeader title="Estampas" /><p className="flex items-start gap-2 p-5 text-sm text-slate-600"><IconAlert className="mt-0.5 size-4 shrink-0 text-amber-500" />{data.message}</p></Card>
  if (!data.acceptsArt) return <Card><CardHeader title="Estampas" /><p className="p-5 text-sm text-slate-600">Esta peça não aceita estampa no Drop System.</p></Card>

  const byPlacement = new Map((data.artworks || []).map((a) => [a.placementId, a]))
  const s = data.summary!
  return (
    <Card className="overflow-hidden">
      <CardHeader title="Estampas" subtitle="Um PNG por local, de preferência com fundo transparente e em 300 dpi. Depois, gere as fotos do produto estampado logo abaixo." />
      <input ref={file} type="file" accept="image/png" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f && target.current) void upload(target.current, f); e.target.value = '' }} />
      <ul className="divide-y divide-slate-100">
        {(data.placements || []).map((pl) => {
          const a = byPlacement.get(pl.id)
          const warn = warnings[pl.id] || []
          return (
            <li key={pl.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-start">
              <span className="grid size-20 shrink-0 place-items-center overflow-hidden rounded-xl ring-1 ring-slate-200" style={{ backgroundImage: 'repeating-conic-gradient(#e2e8f0 0 25%, #fff 0 50%)', backgroundSize: '14px 14px' }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {a ? <img src={a.url} alt={`Estampa ${pl.name}`} className="max-h-full max-w-full object-contain" /> : <IconUpload className="size-6 text-slate-300" />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-slate-900">{pl.name} <span className="font-normal text-slate-500">· {formatCents(pl.priceCents)}</span></p>
                <p className="text-xs text-slate-500">{pl.idealPx ? `Ideal: ${pl.idealPx}` : 'PNG em alta resolução'}{a?.width ? ` · enviada: ${a.width}x${a.height} px` : ''}</p>
                {a && !a.hasAlpha && <p className="mt-1"><Badge tone="amber">Sem fundo transparente</Badge></p>}
                {warn.map((w) => <p key={w} className="mt-1 flex items-start gap-1 text-xs text-amber-700"><IconAlert className="mt-px size-3.5 shrink-0" />{w}</p>)}
                {a && (
                  <input defaultValue={a.notes} maxLength={300} placeholder="Observação para a gráfica (opcional)" aria-label={`Observação de ${pl.name}`}
                    onBlur={(e) => { if (e.target.value !== a.notes) start(async () => { const r = await saveArtworkNotesAction(a.id, e.target.value); toast(r.message, r.ok ? 'success' : 'error'); void load() }) }}
                    className={`${inputBase} mt-2 py-2 text-xs`} />
                )}
              </div>
              <div className="flex shrink-0 gap-2">
                <button type="button" disabled={busy !== null} onClick={() => { target.current = pl.id; file.current?.click() }} className={btnSecondary}>
                  <IconUpload className="size-4" /> {busy === pl.id ? 'Enviando…' : a ? 'Trocar' : 'Enviar PNG'}
                </button>
                {a && (
                  <button type="button" disabled={pending} aria-label={`Remover estampa ${pl.name}`} onClick={() => start(async () => { const r = await removeArtworkAction(a.id); toast(r.message, r.ok ? 'success' : 'error'); await load(); router.refresh() })}
                    className="grid size-10 place-items-center rounded-xl text-slate-500 ring-1 ring-inset ring-slate-200 hover:bg-rose-50 hover:text-rose-600"><IconTrash className="size-4" /></button>
                )}
              </div>
            </li>
          )
        })}
      </ul>
      <dl className="grid grid-cols-2 gap-3 border-t border-slate-100 bg-slate-50/60 px-5 py-4 text-sm sm:grid-cols-4">
        <div><dt className="text-xs text-slate-500">Peça</dt><dd className="font-semibold tabular-nums">{formatCents(s.pieceCents)}</dd></div>
        <div><dt className="text-xs text-slate-500">Estampas</dt><dd className="font-semibold tabular-nums">{formatCents(s.artworkCents)}</dd></div>
        <div><dt className="text-xs text-slate-500">Custo no Drop System</dt><dd className="font-semibold tabular-nums">{formatCents(s.costCents)}</dd></div>
        <div><dt className="text-xs text-slate-500">Lucro (preço {formatCents(s.priceCents)})</dt><dd className={`font-semibold tabular-nums ${s.profitCents < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>{formatCents(s.profitCents)}</dd></div>
      </dl>
    </Card>
  )
}
