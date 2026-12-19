'use client'

import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useToast } from '@/components/ui/client'
import { Card, CardHeader, btnPrimary } from '@/components/ui'
import { GARMENT_LABEL, MOCKUP_COLORS, previewSvg, sideOf, sidesFor, type GarmentKind, type Side } from '@/lib/mockup-shapes'
import { generateMockupsAction, removeMockupsAction } from './mockup-actions'

export type MockupInfo = { kind: GarmentKind; prints: { url: string; placementName: string }[]; defaults: string[]; generated: number }

/**
 * Gerador de fotos: a peça na cor escolhida com as estampas do lojista. Prévia instantânea no navegador (o mesmo molde
 * do servidor); "Gerar" cria as fotos de verdade e elas viram as primeiras do produto.
 */
export default function MockupCard({ productId, info }: { productId: string; info: MockupInfo }) {
  const toast = useToast()
  const router = useRouter()
  const [pending, start] = useTransition()
  const [picked, setPicked] = useState<string[]>(info.defaults.length ? info.defaults : ['branca', 'preta'])
  const [shown, setShown] = useState(picked[0] ?? 'branca')
  const sides = sidesFor(info.prints.map((p) => p.placementName))
  const [chosenSide, setSide] = useState<Side>(sides[0])
  const side = sides.includes(chosenSide) ? chosenSide : sides[0]
  const color = MOCKUP_COLORS.find((c) => c.id === shown) ?? MOCKUP_COLORS[0]
  const svg = useMemo(() => previewSvg(info.kind, side, color.hex, info.prints.map((p) => ({ href: p.url, placementName: p.placementName })), `mk${side}`), [info, side, color.hex])
  const total = picked.length * sides.length
  const printable = info.prints.filter((p) => sideOf(p.placementName))
  const label = GARMENT_LABEL[info.kind].toLowerCase()

  const toggle = (id: string) => {
    setShown(id)
    setPicked((list) => (list.includes(id) ? (list.length > 1 ? list.filter((x) => x !== id) : list) : list.length >= 6 ? list : [...list, id]))
  }

  return (
    <Card className="overflow-hidden">
      <CardHeader
        title={printable.length ? 'Fotos com a sua estampa' : 'Fotos da peça em cores'}
        subtitle={printable.length ? `A ${label} pronta, na cor que você escolher. Vira a foto da loja.` : `Troque o desenho do fornecedor por fotos da ${label} nas cores que você vende.`} />
      <div className="grid gap-5 p-5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div>
          <div className="relative overflow-hidden rounded-2xl ring-1 ring-slate-200">
            <div key={`${shown}-${side}`} className="fade-in aspect-square [&>svg]:size-full" dangerouslySetInnerHTML={{ __html: svg }} role="img" aria-label={`Prévia: ${label} ${color.name}${side === 'back' ? ', costas' : ''}`} />
            <span className="absolute left-3 top-3 rounded-full bg-white/90 px-2.5 py-1 text-[11px] font-semibold text-slate-700 shadow-sm backdrop-blur">Prévia · {color.name}</span>
          </div>
          {sides.length > 1 && (
            <div className="mt-3 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1" role="radiogroup" aria-label="Lado">
              {sides.map((s) => (
                <button key={s} type="button" role="radio" aria-checked={side === s} onClick={() => setSide(s)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${side === s ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>{s === 'front' ? 'Frente' : 'Costas'}</button>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-col">
          <p className="text-sm font-semibold text-slate-800">Cores <span className="font-normal text-slate-500">· até 6</span></p>
          <div className="mt-2 grid grid-cols-5 gap-2" role="group" aria-label="Cores das fotos">
            {MOCKUP_COLORS.map((c) => {
              const on = picked.includes(c.id)
              return (
                <button key={c.id} type="button" onClick={() => toggle(c.id)} title={c.name} aria-pressed={on} aria-label={c.name}
                  className={`relative grid aspect-square place-items-center rounded-full ring-1 ring-black/10 transition hover:scale-110 ${on ? 'outline outline-2 outline-offset-2 outline-indigo-600' : ''}`}
                  style={{ background: c.hex }}>
                  {on && <span className={`text-sm font-black ${['preta', 'marinho', 'royal', 'vermelha', 'verde'].includes(c.id) ? 'text-white' : 'text-slate-900'}`} aria-hidden>✓</span>}
                </button>
              )
            })}
          </div>
          <p className="mt-2 text-xs text-slate-500">{picked.map((id) => MOCKUP_COLORS.find((c) => c.id === id)?.name).join(', ')}</p>

          {info.prints.length > printable.length && (
            <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 ring-1 ring-amber-100">Estampa de manga/nuca não aparece na foto (só frente e costas).</p>
          )}

          <div className="mt-auto space-y-2 pt-5">
            <button type="button" disabled={pending} className={`${btnPrimary} w-full`}
              onClick={() => start(async () => {
                const r = await generateMockupsAction(productId, picked)
                toast(r.message, r.ok ? 'success' : 'error')
                if (r.ok) router.refresh()
              })}>
              {pending ? 'Gerando as fotos…' : `✦ Gerar ${total} ${total === 1 ? 'foto' : 'fotos'}`}
            </button>
            <p className="text-center text-[11px] text-slate-500">
              {info.generated ? `Troca as ${info.generated} fotos geradas antes. ` : ''}As suas outras fotos continuam, depois destas.
            </p>
            {info.generated > 0 && (
              <button type="button" disabled={pending} onClick={() => start(async () => { const r = await removeMockupsAction(productId); toast(r.message, r.ok ? 'success' : 'error'); if (r.ok) router.refresh() })}
                className="block w-full text-center text-xs font-medium text-rose-600 hover:underline">Remover as fotos geradas</button>
            )}
          </div>
        </div>
      </div>
    </Card>
  )
}
