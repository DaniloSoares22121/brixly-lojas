'use client'

import Link from 'next/link'
import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useToast } from '@/components/ui/client'
import { Card, CardHeader, btnPrimary } from '@/components/ui'
import { IconImage } from '@/components/icons'
import SeoPanel, { type SeoValues } from '@/components/painel/SeoPanel'
import type { SeoFields } from '@/lib/seo'
import { saveStoreSeoAction } from './actions'

type Row = { id: string; title: string; image: string | null; score: number; level: 'bom' | 'medio' | 'fraco'; custom: boolean; todo: string[] }

const TONE = { bom: 'bg-emerald-500', medio: 'bg-amber-400', fraco: 'bg-rose-500' }

/** Número que sobe de 0 até o valor (efeito de painel "vivo"). */
function CountUp({ value, suffix = '' }: { value: number; suffix?: string }) {
  const [n, setN] = useState(0)
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setN(value); return }
    let raf = 0
    const t0 = performance.now()
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / 900)
      setN(Math.round(value * (1 - Math.pow(1 - k, 3))))
      if (k < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value])
  return <>{n}{suffix}</>
}

export default function SeoSettingsView({ store, auto, products, stats, sitemap }: {
  store: { name: string; url: string; image: string | null; seoTitle: string; seoDescription: string; seoKeywords: string }
  auto: SeoFields
  products: Row[]
  stats: { total: number; avg: number; good: number; weak: number }
  sitemap: string
}) {
  const toast = useToast()
  const router = useRouter()
  const [pending, start] = useTransition()
  const [seo, setSeo] = useState<SeoValues>({ title: store.seoTitle, description: store.seoDescription, keywords: store.seoKeywords })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [dirty, setDirty] = useState(false)

  const save = () => {
    const fd = new FormData()
    fd.set('seoTitle', seo.title); fd.set('seoDescription', seo.description); fd.set('seoKeywords', seo.keywords)
    start(async () => {
      const r = await saveStoreSeoAction(fd)
      setErrors(r.errors || {})
      toast(r.message, r.ok ? 'success' : 'error')
      if (r.ok) { setDirty(false); router.refresh() }
    })
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: 'Nota média dos produtos', value: stats.avg, suffix: '/100', accent: stats.avg >= 80 ? 'text-emerald-600' : stats.avg >= 50 ? 'text-amber-600' : 'text-rose-600' },
          { label: 'Produtos na loja', value: stats.total, suffix: '', accent: 'text-slate-900' },
          { label: 'Com SEO ótimo', value: stats.good, suffix: '', accent: 'text-emerald-600' },
          { label: 'Precisam de atenção', value: stats.weak, suffix: '', accent: 'text-rose-600' },
        ].map((s, i) => (
          <Card key={s.label} className="subir p-4" >
            <div style={{ animationDelay: `${i * 70}ms` }}>
              <p className="text-xs font-medium text-slate-500">{s.label}</p>
              <p className={`mt-1 text-2xl font-black tabular-nums tracking-tight ${s.accent}`}><CountUp value={s.value} suffix={s.suffix} /></p>
            </div>
          </Card>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <div className="space-y-3">
          <SeoPanel values={seo} onChange={(v) => { setSeo(v); setDirty(true) }} auto={auto} url={store.url} siteName={store.name} imageUrl={store.image} errors={errors} />
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-slate-500">Página inicial da loja. Cada produto e categoria tem o próprio SEO na tela dele.</p>
            <button type="button" onClick={save} disabled={pending || !dirty} className={btnPrimary}>{pending ? 'Salvando…' : 'Salvar SEO'}</button>
          </div>
        </div>

        <Card className="overflow-hidden">
          <CardHeader title="Produtos para melhorar" subtitle="Os de nota mais baixa primeiro. Clique para abrir e ajustar." />
          {products.length ? (
            <ul className="divide-y divide-slate-100">
              {products.map((p) => (
                <li key={p.id}>
                  <Link href={`/painel/produtos/${p.id}`} className="group flex items-center gap-3 px-5 py-3 transition hover:bg-slate-50">
                    {p.image
                      // eslint-disable-next-line @next/next/no-img-element
                      ? <img src={p.image} alt="" className="size-10 shrink-0 rounded-lg bg-white object-contain ring-1 ring-slate-200" />
                      : <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-400"><IconImage className="size-5" /></span>}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-slate-800 group-hover:text-slate-950">{p.title}</span>
                      <span className="block truncate text-xs text-slate-500">{p.todo.length ? `Falta: ${p.todo[0].toLowerCase()}${p.todo.length > 1 ? ` e mais ${p.todo.length - 1}` : ''}` : 'Tudo certo'}{p.custom ? ' · editado' : ''}</span>
                    </span>
                    <span className="flex w-20 shrink-0 items-center gap-2">
                      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100"><span className={`block h-full rounded-full ${TONE[p.level]}`} style={{ width: `${p.score}%` }} /></span>
                      <span className="w-6 text-right text-xs font-bold tabular-nums text-slate-700">{p.score}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : <p className="px-5 py-8 text-center text-sm text-slate-500">Nenhum produto ativo ainda.</p>}
          <div className="border-t border-slate-100 bg-slate-50/60 px-5 py-3 text-xs text-slate-500">
            Mapa do site para o Google Search Console: <a href={sitemap} target="_blank" rel="noopener" className="break-all font-mono text-indigo-600 hover:underline">{sitemap}</a>
          </div>
        </Card>
      </div>
    </div>
  )
}
