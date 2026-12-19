'use client'

import { useId, useMemo, useState } from 'react'
import { Card, CardHeader, inputBase } from '@/components/ui'
import { DESCRIPTION_MAX, parseKeywords, seoScore, TITLE_MAX, type SeoFields } from '@/lib/seo'

export type SeoValues = { title: string; description: string; keywords: string }

const LEVEL = {
  bom: { ring: '#10b981', text: 'text-emerald-600 dark:text-emerald-400', label: 'Ótimo' },
  medio: { ring: '#f59e0b', text: 'text-amber-600 dark:text-amber-400', label: 'Dá para melhorar' },
  fraco: { ring: '#f43f5e', text: 'text-rose-600 dark:text-rose-400', label: 'Fraco' },
} as const

/** Anel da nota (0–100) que enche ao mudar. */
function ScoreRing({ score, level }: { score: number; level: keyof typeof LEVEL }) {
  const r = 26
  const c = 2 * Math.PI * r
  return (
    <div className="relative grid size-16 shrink-0 place-items-center" role="img" aria-label={`Nota de SEO ${score} de 100`}>
      <svg viewBox="0 0 64 64" className="absolute inset-0 -rotate-90">
        <circle cx="32" cy="32" r={r} fill="none" strokeWidth="6" className="stroke-slate-100 dark:stroke-slate-800" />
        <circle cx="32" cy="32" r={r} fill="none" strokeWidth="6" strokeLinecap="round" stroke={LEVEL[level].ring}
          strokeDasharray={c} strokeDashoffset={c * (1 - score / 100)} style={{ transition: 'stroke-dashoffset .6s cubic-bezier(.2,.8,.2,1), stroke .3s' }} />
      </svg>
      <span className={`text-lg font-black tabular-nums ${LEVEL[level].text}`}>{score}</span>
    </div>
  )
}

/** Contador de letras com barrinha (verde no ponto ideal, âmbar perto, vermelho passou). */
function Meter({ len, ideal, max }: { len: number; ideal: [number, number]; max: number }) {
  const tone = len > max ? 'bg-rose-500' : len >= ideal[0] && len <= ideal[1] ? 'bg-emerald-500' : 'bg-amber-400'
  return (
    <div className="mt-1.5 flex items-center gap-2">
      <div className="h-1 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
        <div className={`h-full rounded-full transition-all duration-300 ${tone}`} style={{ width: `${Math.min(100, (len / max) * 100)}%` }} />
      </div>
      <span className={`text-[11px] tabular-nums ${len > max ? 'font-semibold text-rose-600' : 'text-slate-500'}`}>{len}/{max}</span>
    </div>
  )
}

function KeywordInput({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  const list = parseKeywords(value)
  const [draft, setDraft] = useState('')
  const id = useId()
  const add = (text: string) => {
    const next = parseKeywords([...list, ...text.split(',')].join(','))
    onChange(next.join(', '))
    setDraft('')
  }
  return (
    <div className={`${inputBase} flex min-h-11 flex-wrap items-center gap-1.5 !py-1.5`} onClick={() => document.getElementById(id)?.focus()}>
      {list.map((k, i) => (
        <span key={k} className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold ${i === 0 ? 'bg-indigo-600 text-white' : 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300'}`}>
          {i === 0 && <span className="sr-only">Principal:</span>}
          {k}
          <button type="button" onClick={() => onChange(list.filter((x) => x !== k).join(', '))} aria-label={`Remover ${k}`} className="-mr-0.5 rounded px-0.5 opacity-70 hover:opacity-100">×</button>
        </span>
      ))}
      {list.length < 10 && (
        <input id={id} value={draft} onChange={(e) => (e.target.value.includes(',') ? add(e.target.value) : setDraft(e.target.value))}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && draft.trim()) { e.preventDefault(); add(draft) }
            if (e.key === 'Backspace' && !draft && list.length) onChange(list.slice(0, -1).join(', '))
          }}
          onBlur={() => draft.trim() && add(draft)}
          placeholder={list.length ? 'Mais uma…' : placeholder} aria-label="Adicionar palavra-chave"
          className="min-w-[8rem] flex-1 border-0 bg-transparent p-1 text-sm outline-none placeholder:text-slate-400" />
      )}
    </div>
  )
}

/**
 * Painel de SEO: nota com checklist, campos (vazio = automático), palavras-chave em chips e prévias do Google e do
 * WhatsApp. Usado no produto, na categoria e na loja. Os valores ficam no componente pai (que salva).
 */
export default function SeoPanel({
  values, onChange, auto, url, imageUrl, priceLabel, images, bodyLength, siteName, errors = {},
}: {
  values: SeoValues
  onChange: (v: SeoValues) => void
  auto: SeoFields
  url: string
  imageUrl?: string | null
  priceLabel?: string | null
  images?: number
  bodyLength?: number
  siteName: string
  errors?: Record<string, string>
}) {
  const [tab, setTab] = useState<'google' | 'whatsapp'>('google')
  const [open, setOpen] = useState(false)
  const title = values.title.trim() || auto.title
  const description = values.description.trim() || auto.description
  const keywords = parseKeywords(values.keywords || auto.keywords)
  const result = useMemo(() => seoScore({ title, description, keywords, images, bodyLength }), [title, description, keywords.join(), images, bodyLength]) // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof SeoValues) => (v: string) => onChange({ ...values, [k]: v })
  const usingAuto = !values.title.trim() && !values.description.trim() && !values.keywords.trim()
  const display = url.replace(/^https?:\/\//, '').replace(/\/$/, '').split('/')
  const host = display[0]

  return (
    <Card className="overflow-hidden">
      <CardHeader title="SEO · Google e WhatsApp" subtitle="Como sua página aparece nas buscas e quando alguém compartilha o link"
        action={(
          <button type="button" onClick={() => onChange({ title: auto.title, description: auto.description, keywords: auto.keywords })}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-indigo-700 active:scale-[.98]">
            <span aria-hidden>✦</span> Gerar automático
          </button>
        )} />

      <div className="flex items-center gap-4 border-b border-slate-100 px-5 py-4 dark:border-slate-800">
        <ScoreRing score={result.score} level={result.level} />
        <div className="min-w-0 flex-1">
          <p className={`text-sm font-bold ${LEVEL[result.level].text}`}>{LEVEL[result.level].label}</p>
          <p className="text-xs text-slate-500">{result.checks.filter((c) => c.ok).length} de {result.checks.length} itens ok{usingAuto ? ' · usando o texto automático' : ''}</p>
          <button type="button" onClick={() => setOpen((o) => !o)} className="mt-1 text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400" aria-expanded={open}>
            {open ? 'Esconder dicas' : 'Ver o que melhorar'}
          </button>
        </div>
      </div>
      {open && (
        <ul className="space-y-2 border-b border-slate-100 bg-slate-50/60 px-5 py-4 text-sm dark:border-slate-800 dark:bg-slate-900/40">
          {result.checks.map((c) => (
            <li key={c.label} className="flex gap-2.5">
              <span className={`mt-0.5 grid size-4 shrink-0 place-items-center rounded-full text-[10px] font-black text-white ${c.ok ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'}`} aria-hidden>{c.ok ? '✓' : ''}</span>
              <span>
                <span className={c.ok ? 'text-slate-700 dark:text-slate-300' : 'font-semibold text-slate-900 dark:text-slate-100'}>{c.label}</span>
                {!c.ok && c.tip && <span className="block text-xs text-slate-500">{c.tip}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}

      <div className="space-y-4 p-5">
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800" role="tablist" aria-label="Prévia">
          {(['google', 'whatsapp'] as const).map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${tab === t ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white' : 'text-slate-500 hover:text-slate-800'}`}>
              {t === 'google' ? 'Google' : 'WhatsApp'}
            </button>
          ))}
        </div>

        {tab === 'google' ? (
          <div key="g" className="fade-in rounded-xl bg-white p-4 font-[arial,sans-serif] ring-1 ring-slate-200">
            <div className="flex items-center gap-2.5">
              <span className="grid size-7 place-items-center overflow-hidden rounded-full bg-slate-100 text-[11px] font-bold text-slate-600 ring-1 ring-slate-200">{siteName[0]?.toUpperCase()}</span>
              <span className="min-w-0 leading-tight">
                <span className="block truncate text-sm text-[#202124]">{siteName}</span>
                <span className="block truncate text-xs text-[#4d5156]">{host}{display.length > 1 ? ` › ${display.slice(1).join(' › ')}` : ''}</span>
              </span>
            </div>
            <p className="mt-2 line-clamp-1 text-xl leading-snug text-[#1a0dab]">{title}</p>
            <p className="mt-1 line-clamp-2 text-sm leading-snug text-[#4d5156]">{priceLabel && <span className="text-[#70757a]">{priceLabel} · </span>}{description}</p>
          </div>
        ) : (
          <div key="w" className="fade-in rounded-xl bg-[#efeae2] p-4" style={{ backgroundImage: 'radial-gradient(rgba(0,0,0,.04) 1px, transparent 1px)', backgroundSize: '14px 14px' }}>
            <div className="ml-auto max-w-[19rem] overflow-hidden rounded-lg rounded-tr-none bg-[#d9fdd3] p-1 shadow-sm">
              <div className="overflow-hidden rounded-md bg-[#f0f2f5]">
                {imageUrl ? <img src={imageUrl} alt="" className="aspect-[1.91/1] w-full bg-white object-contain" /> : <div className="grid aspect-[1.91/1] place-items-center bg-slate-200 text-xs text-slate-500">sem imagem</div>}
                <div className="px-2.5 py-2">
                  <p className="line-clamp-1 text-[13px] font-semibold text-[#111b21]">{title}</p>
                  <p className="line-clamp-2 text-xs text-[#667781]">{description}</p>
                  <p className="mt-0.5 truncate text-[11px] text-[#667781]">{host}</p>
                </div>
              </div>
              <p className="px-1.5 pb-0.5 pt-1 text-[13px] text-[#027eb5] underline">{url}</p>
              <p className="pr-1.5 text-right text-[10px] text-[#667781]">12:00 ✓✓</p>
            </div>
          </div>
        )}

        <div>
          <label className="text-xs font-semibold text-slate-700 dark:text-slate-300" htmlFor="seo-title">Título no Google</label>
          <input id="seo-title" value={values.title} onChange={(e) => set('title')(e.target.value)} placeholder={auto.title} maxLength={90} className={`${inputBase} mt-1`} aria-invalid={!!errors.seoTitle} />
          <Meter len={title.length} ideal={[25, TITLE_MAX]} max={TITLE_MAX} />
          {errors.seoTitle && <p className="mt-1 text-xs font-medium text-rose-600">{errors.seoTitle}</p>}
        </div>
        <div>
          <label className="text-xs font-semibold text-slate-700 dark:text-slate-300" htmlFor="seo-desc">Descrição no Google</label>
          <textarea id="seo-desc" value={values.description} onChange={(e) => set('description')(e.target.value)} placeholder={auto.description} maxLength={300} rows={3} className={`${inputBase} mt-1 resize-y`} aria-invalid={!!errors.seoDescription} />
          <Meter len={description.length} ideal={[70, DESCRIPTION_MAX]} max={DESCRIPTION_MAX} />
          {errors.seoDescription && <p className="mt-1 text-xs font-medium text-rose-600">{errors.seoDescription}</p>}
        </div>
        <div>
          <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">Palavras-chave <span className="font-normal text-slate-500">(a primeira é a principal · Enter ou vírgula para adicionar)</span></p>
          <div className="mt-1"><KeywordInput value={values.keywords} onChange={set('keywords')} placeholder={auto.keywords || 'ex.: camiseta oversized, camiseta preta'} /></div>
          {!values.keywords.trim() && auto.keywords && <p className="mt-1 text-[11px] text-slate-500">Automático: {auto.keywords}</p>}
        </div>
        <p className="text-[11px] text-slate-500">Deixe em branco para usar o texto automático. O Google pode levar alguns dias para atualizar.</p>
      </div>
    </Card>
  )
}
