'use client'

import { useState, useTransition } from 'react'
import { useToast } from '@/components/ui/client'
import { Card, CardHeader, btnPrimary, btnSecondary, inputBase } from '@/components/ui'
import { IconExternal, IconPlus, IconTrash } from '@/components/icons'
import { ctaHref, videoEmbed, type Landing } from '@/lib/landing'
import { saveLandingAction } from './actions'

type Path = (string | number)[]

/** Copia o objeto trocando o valor no caminho (sem mutar o estado). */
function setAt<T>(obj: T, path: Path, value: unknown): T {
  if (!path.length) return value as T
  const [k, ...rest] = path
  const copy: any = Array.isArray(obj) ? [...obj] : { ...(obj as object) }
  copy[k] = setAt((obj as any)[k], rest, value)
  return copy
}

function Field({ label, hint, count, max, children }: { label: string; hint?: string; count?: number; max?: number; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="flex items-baseline justify-between gap-2 text-sm font-medium text-slate-800">
        {label}
        {max !== undefined && <span className={`text-[11px] tabular-nums ${(count ?? 0) > max ? 'text-rose-600' : 'text-slate-400'}`}>{count ?? 0}/{max}</span>}
      </span>
      <span className="mt-1.5 block">{children}</span>
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  )
}

export default function LandingEditor({ initial }: { initial: Landing }) {
  const toast = useToast()
  const [v, setV] = useState<Landing>(initial)
  const [dirty, setDirty] = useState(false)
  const [pending, start] = useTransition()
  const set = (path: Path, value: unknown) => { setV((cur) => setAt(cur, path, value)); setDirty(true) }

  const input = (path: Path, value: string, max: number, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <input className={inputBase} value={value} maxLength={max} onChange={(e) => set(path, e.target.value)} {...props} />
  )
  const area = (path: Path, value: string, max: number, rows = 3) => (
    <textarea className={`${inputBase} resize-y`} rows={rows} value={value} maxLength={max} onChange={(e) => set(path, e.target.value)} />
  )
  const lines = (path: Path, items: string[], rows = 6) => (
    <textarea className={`${inputBase} resize-y`} rows={rows} value={items.join('\n')}
      onChange={(e) => set(path, e.target.value.split('\n').map((l) => l.slice(0, 90)).slice(0, 10))}
      onBlur={(e) => set(path, e.target.value.split('\n').map((l) => l.trim()).filter(Boolean))} />
  )

  const save = () => start(async () => {
    const r = await saveLandingAction(v)
    toast(r.message, r.ok ? 'success' : 'error')
    if (r.ok) setDirty(false)
  })

  const video = videoEmbed(v.video.url)

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-28 subir">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500">O que aparece em <span className="font-medium text-slate-700">lojas.brixly.com.br</span> para quem ainda não é cliente. Seção sem conteúdo não aparece.</p>
        <a href="/" target="_blank" rel="noreferrer" className={btnSecondary}><IconExternal className="size-4" /> Ver página</a>
      </div>

      <Card>
        <CardHeader title="Topo" subtitle="A primeira coisa que a pessoa lê. Curto e direto." />
        <div className="grid gap-4 p-5">
          <Field label="Nome da marca" count={v.brand.length} max={40}>{input(['brand'], v.brand, 40)}</Field>
          <Field label="Título" count={v.headline.length} max={80}>{input(['headline'], v.headline, 80)}</Field>
          <Field label="Frase de apoio" count={v.subheadline.length} max={260}>{area(['subheadline'], v.subheadline, 260)}</Field>
        </div>
      </Card>

      <Card>
        <CardHeader title="Botão principal" subtitle="Para onde vai quem quer contratar." />
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <Field label="Texto do botão" count={v.cta.label.length} max={60}>{input(['cta', 'label'], v.cta.label, 60)}</Field>
          <Field label="Leva para">
            <select className={inputBase} value={v.cta.kind} onChange={(e) => set(['cta', 'kind'], e.target.value)}>
              <option value="whatsapp">Conversa no WhatsApp</option>
              <option value="link">Um link (cadastro, checkout, outra página)</option>
            </select>
          </Field>
          {v.cta.kind === 'whatsapp' ? (
            <>
              <Field label="Número do WhatsApp" hint="Com DDD. Ex.: (11) 98888-7777">{input(['cta', 'whatsapp'], v.cta.whatsapp, 20, { inputMode: 'tel', placeholder: '(11) 98888-7777' })}</Field>
              <Field label="Mensagem que já vem escrita" count={v.cta.message.length} max={200}>{input(['cta', 'message'], v.cta.message, 200)}</Field>
            </>
          ) : (
            <div className="sm:col-span-2">
              <Field label="Link" hint="Endereço completo (https://…) ou um caminho do sistema, como /cliente/entrar.">{input(['cta', 'url'], v.cta.url, 300, { placeholder: 'https://' })}</Field>
            </div>
          )}
          <div className="sm:col-span-2">
            <Field label="Observação embaixo do botão (opcional)" hint="Ex.: condição de teste ou garantia. Só escreva o que for verdade." count={v.cta.note.length} max={80}>{input(['cta', 'note'], v.cta.note, 80)}</Field>
          </div>
          <p className="text-xs text-slate-500 sm:col-span-2">Destino atual: <code className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700">{ctaHref(v.cta)}</code></p>
        </div>
      </Card>

      <Card>
        <CardHeader title="Vídeo (VSL)" subtitle="Aparece logo abaixo do topo. Vazio = sem vídeo." />
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <Field label="Link do vídeo" hint="YouTube, Vimeo ou arquivo .mp4">{input(['video', 'url'], v.video.url, 300, { placeholder: 'https://www.youtube.com/watch?v=…' })}</Field>
          <Field label="Legenda" count={v.video.caption.length} max={80}>{input(['video', 'caption'], v.video.caption, 80)}</Field>
          {v.video.url && !video && <p className="text-xs text-rose-600 sm:col-span-2">Esse link não é de vídeo do YouTube, do Vimeo nem um arquivo .mp4. A página não vai mostrar o vídeo.</p>}
        </div>
      </Card>

      <Card>
        <CardHeader title="Antes do Brixly" subtitle="O trabalho manual de cada pedido. É o que a pessoa reconhece do próprio dia." />
        <div className="grid gap-4 p-5">
          <Field label="Título" count={v.before.title.length} max={80}>{input(['before', 'title'], v.before.title, 80)}</Field>
          <Field label="Passos manuais" hint="Um por linha, até 10.">{lines(['before', 'items'], v.before.items)}</Field>
          <Field label="Minutos por pedido digitado (estimativa da calculadora)" hint="A página mostra como estimativa.">
            <input type="number" min={1} max={30} className={`${inputBase} max-w-32`} value={v.before.minutesPerOrder}
              onChange={(e) => set(['before', 'minutesPerOrder'], Math.max(1, Math.min(30, Number(e.target.value) || 1)))} />
          </Field>
        </div>
      </Card>

      <Card>
        <CardHeader title="Como funciona" subtitle="As três etapas impressas no cupom." />
        <div className="grid gap-4 p-5">
          {v.steps.map((s, i) => (
            <div key={i} className="grid gap-3 sm:grid-cols-[12rem_1fr]">
              <Field label={`Etapa ${i + 1}`} count={s.title.length} max={40}>{input(['steps', i, 'title'], s.title, 40)}</Field>
              <Field label="Explicação" count={s.text.length} max={160}>{input(['steps', i, 'text'], s.text, 160)}</Field>
            </div>
          ))}
        </div>
      </Card>

      <Card>
        <CardHeader title="Bônus: loja própria" action={<Toggle checked={v.bonus.show} onChange={(c) => set(['bonus', 'show'], c)} label="Mostrar" />} />
        {v.bonus.show && (
          <div className="grid gap-4 p-5">
            <Field label="Título" count={v.bonus.title.length} max={80}>{input(['bonus', 'title'], v.bonus.title, 80)}</Field>
            <Field label="Texto" count={v.bonus.text.length} max={300}>{area(['bonus', 'text'], v.bonus.text, 300)}</Field>
          </div>
        )}
      </Card>

      <Card>
        <CardHeader title="Preço" subtitle="Aparece como o total do cupom." action={<Toggle checked={v.price.show} onChange={(c) => set(['price', 'show'], c)} label="Mostrar" />} />
        {v.price.show && (
          <div className="grid gap-4 p-5 sm:grid-cols-3">
            <Field label="Nome do plano" count={v.price.plan.length} max={40}>{input(['price', 'plan'], v.price.plan, 40, { placeholder: 'Plano Completo' })}</Field>
            <Field label="Valor (R$)" hint="Ex.: 97,00">{input(['price', 'amount'], v.price.amount, 20, { inputMode: 'decimal', placeholder: '97,00' })}</Field>
            <Field label="Por">{input(['price', 'period'], v.price.period, 20, { placeholder: 'mês' })}</Field>
            <div className="sm:col-span-3"><Field label="O que inclui" hint="Um item por linha.">{lines(['price', 'items'], v.price.items, 5)}</Field></div>
            <div className="sm:col-span-3"><Field label="Observação" count={v.price.note.length} max={140}>{input(['price', 'note'], v.price.note, 140)}</Field></div>
          </div>
        )}
      </Card>

      <Repeater title="Números" subtitle="Só números reais (ex.: lojistas ativos, pedidos enviados). Vazio = seção escondida." max={4}
        items={v.stats} empty={{ value: '', label: '' }} onChange={(x) => set(['stats'], x)}
        render={(it, i) => (
          <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
            <Field label="Número">{input(['stats', i, 'value'], it.value, 20, { placeholder: '1.200' })}</Field>
            <Field label="O que é">{input(['stats', i, 'label'], it.label, 60, { placeholder: 'pedidos enviados ao Drop System' })}</Field>
          </div>
        )} />

      <Repeater title="Depoimentos" subtitle="De clientes reais, com autorização. Vazio = seção escondida." max={6}
        items={v.testimonials} empty={{ name: '', role: '', text: '', photoUrl: '' }} onChange={(x) => set(['testimonials'], x)}
        render={(it, i) => (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Nome">{input(['testimonials', i, 'name'], it.name, 60)}</Field>
            <Field label="Quem é" hint="Ex.: vende moda feminina na Shopee">{input(['testimonials', i, 'role'], it.role, 60)}</Field>
            <div className="sm:col-span-2"><Field label="Depoimento" count={it.text.length} max={400}>{area(['testimonials', i, 'text'], it.text, 400)}</Field></div>
            <div className="sm:col-span-2"><Field label="Foto (link, opcional)">{input(['testimonials', i, 'photoUrl'], it.photoUrl, 300, { placeholder: 'https://' })}</Field></div>
          </div>
        )} />

      <Repeater title="Perguntas frequentes" max={12}
        items={v.faq} empty={{ q: '', a: '' }} onChange={(x) => set(['faq'], x)}
        render={(it, i) => (
          <div className="grid gap-3">
            <Field label="Pergunta">{input(['faq', i, 'q'], it.q, 140)}</Field>
            <Field label="Resposta" count={it.a.length} max={600}>{area(['faq', i, 'a'], it.a, 600)}</Field>
          </div>
        )} />

      <Card>
        <CardHeader title="Fechamento" subtitle="O último chamado, antes do rodapé." />
        <div className="grid gap-4 p-5">
          <Field label="Título" count={v.closing.headline.length} max={80}>{input(['closing', 'headline'], v.closing.headline, 80)}</Field>
          <Field label="Texto" count={v.closing.text.length} max={200}>{input(['closing', 'text'], v.closing.text, 200)}</Field>
        </div>
      </Card>

      <Card>
        <CardHeader title="SEO" subtitle="Como a página aparece no Google e quando o link é compartilhado." />
        <div className="grid gap-4 p-5">
          <Field label="Título no Google" count={v.seo.title.length} max={70}>{input(['seo', 'title'], v.seo.title, 70)}</Field>
          <Field label="Descrição no Google" count={v.seo.description.length} max={170}>{area(['seo', 'description'], v.seo.description, 170, 2)}</Field>
          <Field label="Palavras-chave" hint="Separadas por vírgula. Ex.: integração mercado livre drop system">{area(['seo', 'keywords'], v.seo.keywords, 400, 2)}</Field>
          <Field label="Imagem de compartilhamento (link, opcional)" hint="1200×630. Vazio = a página gera uma automaticamente.">{input(['seo', 'ogImageUrl'], v.seo.ogImageUrl, 300, { placeholder: 'https://' })}</Field>
          <div className="rounded-xl bg-slate-50 p-4 ring-1 ring-slate-100">
            <p className="text-xs text-slate-500">Prévia no Google</p>
            <p className="mt-1 truncate text-[17px] text-[#1a0dab]">{v.seo.title || v.headline}</p>
            <p className="text-xs text-emerald-800">lojas.brixly.com.br</p>
            <p className="mt-0.5 line-clamp-2 text-sm text-slate-600">{v.seo.description}</p>
          </div>
        </div>
      </Card>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur lg:pl-72">
        <div className="mx-auto flex max-w-4xl items-center justify-end gap-3">
          <span className="text-sm text-slate-500">{dirty ? 'Alterações não salvas' : 'Tudo salvo'}</span>
          <button type="button" className={btnPrimary} disabled={pending || !dirty} onClick={save}>{pending ? 'Salvando…' : 'Salvar página'}</button>
        </div>
      </div>
    </div>
  )
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className="flex items-center gap-2 text-sm text-slate-600">
      {label}
      <span className={`relative h-5 w-9 rounded-full transition ${checked ? 'bg-indigo-600' : 'bg-slate-300'}`}>
        <span className={`absolute top-0.5 size-4 rounded-full bg-white shadow transition-all ${checked ? 'left-[18px]' : 'left-0.5'}`} />
      </span>
    </button>
  )
}

function Repeater<T>({ title, subtitle, items, empty, max, onChange, render }: {
  title: string; subtitle?: string; items: T[]; empty: T; max: number; onChange: (items: T[]) => void; render: (item: T, i: number) => React.ReactNode
}) {
  return (
    <Card>
      <CardHeader title={title} subtitle={subtitle} action={items.length < max && (
        <button type="button" className={btnSecondary} onClick={() => onChange([...items, empty])}><IconPlus className="size-4" /> Adicionar</button>
      )} />
      {items.length ? (
        <ul className="divide-y divide-slate-100">
          {items.map((it, i) => (
            <li key={i} className="relative p-5 pr-14">
              {render(it, i)}
              <button type="button" aria-label="Remover" onClick={() => onChange(items.filter((_, j) => j !== i))}
                className="absolute right-4 top-5 rounded-lg p-2 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"><IconTrash className="size-4" /></button>
            </li>
          ))}
        </ul>
      ) : <p className="p-5 text-sm text-slate-500">Nada cadastrado. A seção não aparece na página.</p>}
    </Card>
  )
}
