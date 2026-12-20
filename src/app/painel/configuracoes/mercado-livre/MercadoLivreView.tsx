'use client'

import Link from 'next/link'
import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ConfirmDialog, Toggle, useToast } from '@/components/ui/client'
import { Badge, Card, CardHeader, btnPrimary, btnSecondary, inputBase } from '@/components/ui'
import { IconAlert, IconCheck, IconExternal, IconLink, IconLock, IconRefresh } from '@/components/icons'
import { formatCents, formatDateTime, timeAgo } from '@/lib/format'
import { connectMlAction, disconnectMlAction, mlStatusAction, saveMlPublishSettingsAction, setMlAutoSyncAction, syncMlAction } from './actions'

type Publish = { markupPct: number; listingType: string; brand: string; storeName: string; noStockQty: number; publishAll: boolean; published: number; queued: number; needsInfo: number; errors: number }
type Conn = { nickname: string | null; status: 'CONNECTED' | 'ERROR'; autoSync: boolean; busy: boolean; connectedAt: string; lastSyncAt: string | null; lastSyncOk: boolean | null; lastSyncError: string | null }

const OUTCOME: Record<string, [boolean, string]> = {
  ok: [true, 'Conta conectada! Seus anúncios já estão vindo para a loja.'],
  cancelado: [false, 'A autorização foi cancelada no Mercado Livre. Nada foi conectado.'],
  expirou: [false, 'O pedido de conexão expirou. Clique em “Conectar Mercado Livre” de novo.'],
  'outra-loja': [false, 'Essa conta do Mercado Livre já está conectada em outra loja. Desconecte lá antes.'],
  colaborador: [false, 'Entre com a conta principal do Mercado Livre: login de colaborador não pode autorizar.'],
  reservada: [false, 'Essa conta do Mercado Livre já é usada pelo Financio e não pode ser ligada a uma loja (nada mudou nela). Para conectar outra, saia dela no Mercado Livre e tente de novo.'],
  erro: [false, 'O Mercado Livre não confirmou a conexão. Tente de novo em alguns minutos.'],
}
const PHASE: Record<string, string> = { anuncios: 'Lendo seus anúncios…', estoque: 'Acertando estoque e preços…', novos: 'Trazendo anúncios novos com fotos…', publicando: 'Publicando produtos da loja no Mercado Livre…' }

export default function MercadoLivreView({ conn, imported, linked, problems, outcome, publish }: {
  conn: Conn | null; imported: number; linked: number; problems: { id: string; productId: string; title: string; error: string }[]; outcome: string | null; publish: Publish | null
}) {
  const toast = useToast()
  const router = useRouter()
  const [pending, start] = useTransition()
  const [confirmOff, setConfirmOff] = useState(false)
  const [live, setLive] = useState<{ busy: boolean; progress: { phase?: string; done?: number; total?: number } | null } | null>(null)
  const busy = live?.busy ?? conn?.busy ?? false

  // Acompanha a sincronização enquanto ela roda.
  useEffect(() => {
    if (!busy) return
    let stop = false
    const tick = async () => {
      const s = await mlStatusAction()
      if (stop || !s) return
      setLive(s)
      if (!s.busy) router.refresh()
    }
    const t = setInterval(tick, 2500)
    tick()
    return () => { stop = true; clearInterval(t) }
  }, [busy, router])

  const connect = () => start(async () => {
    const r = await connectMlAction()
    if (r.ok && r.url) window.location.assign(r.url)
    else toast(r.message, 'error')
  })
  const note = outcome ? OUTCOME[outcome] : null
  const notice = note && !(note[0] && !conn) && (
    <p role="status" className={`flex items-start gap-2 rounded-xl px-4 py-3 text-sm ring-1 ${note[0] ? 'bg-emerald-50 text-emerald-800 ring-emerald-200' : 'bg-rose-50 text-rose-700 ring-rose-200'}`}>
      {note[0] ? <IconCheck className="mt-0.5 size-4 shrink-0" /> : <IconAlert className="mt-0.5 size-4 shrink-0" />} {note[1]}
    </p>
  )

  if (!conn) {
    return (
      <div className="space-y-6 subir">
        {notice}
        <div className="grid gap-6 lg:grid-cols-5">
          <Card className="lg:col-span-3">
            <CardHeader title="Conectar o Mercado Livre" subtitle="Seus anúncios entram na loja sozinhos" />
            <div className="space-y-4 p-5 text-sm text-slate-600">
              <p>Você vai para o site do Mercado Livre, entra na sua conta e clica em autorizar. Não precisa criar aplicativo nem copiar código.</p>
              <button type="button" onClick={connect} disabled={pending} className={btnPrimary}><IconExternal className="size-4" /> {pending ? 'Abrindo…' : 'Conectar Mercado Livre'}</button>
              <p className="flex items-start gap-2 text-xs text-slate-500"><IconLock className="mt-0.5 size-3.5 shrink-0" /> Não vemos a sua senha. Use a conta principal: login de colaborador não consegue autorizar.</p>
            </div>
          </Card>
          <Card className="lg:col-span-2">
            <CardHeader title="O que acontece depois" />
            <ol className="space-y-4 p-5 text-sm text-slate-600">
              {[
                ['Anúncios viram produtos', 'Nome, fotos, descrição, preço, cores e tamanhos dos anúncios ativos.'],
                ['Sem produto repetido', 'Se o código (SKU) já existe na loja, só ligamos um ao outro.'],
                ['Estoque nos dois lados', 'Vendeu na loja, baixa no Mercado Livre. Vendeu lá, baixa na loja.'],
                ['Da loja para o ML', 'Escolha produtos da loja para virar anúncio, com o acréscimo de preço que quiser.'],
              ].map(([t, d], i) => (
                <li key={t} className="flex gap-3">
                  <span className="grid size-7 shrink-0 place-items-center rounded-full bg-indigo-50 text-xs font-bold text-indigo-600 ring-1 ring-indigo-100">{i + 1}</span>
                  <span><strong className="block text-slate-900">{t}</strong>{d}</span>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>
    )
  }

  const p = live?.progress
  return (
    <div className="space-y-6 subir">
      {notice}
      <Card>
        <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
          <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-amber-300 to-yellow-500 text-slate-900 shadow-lg"><IconLink className="size-6" /></span>
          <div className="min-w-0 flex-1">
            <h2 className="flex flex-wrap items-center gap-2 text-base font-semibold text-slate-900">Mercado Livre {conn.status === 'CONNECTED' ? <Badge tone="green">Conectado</Badge> : <Badge tone="red">Precisa reconectar</Badge>}</h2>
            <p className="truncate text-sm text-slate-500" suppressHydrationWarning>{conn.nickname ?? 'Sua conta'} · conectado em {formatDateTime(new Date(conn.connectedAt))}</p>
          </div>
          {conn.status === 'CONNECTED' ? (
            <button type="button" disabled={pending || busy} onClick={() => start(async () => { const r = await syncMlAction(); toast(r.message, r.ok ? 'success' : 'error'); if (r.ok) setLive({ busy: true, progress: null }) })} className={btnPrimary}>
              <IconRefresh className={`size-4 ${busy ? 'animate-spin' : ''}`} /> {busy ? 'Sincronizando…' : 'Sincronizar agora'}
            </button>
          ) : <button type="button" onClick={connect} disabled={pending} className={btnPrimary}>Conectar de novo</button>}
        </div>
        {busy ? (
          <p className="mx-5 mb-5 rounded-xl bg-indigo-50/60 px-4 py-3 text-sm text-indigo-900 ring-1 ring-indigo-100" aria-live="polite">
            {PHASE[p?.phase || ''] || 'Na fila…'}{(p?.phase === 'novos' || p?.phase === 'publicando') && p.total ? ` ${p.done} de ${p.total}` : ''} <span className="text-xs text-indigo-700/80">Pode sair desta tela.</span>
          </p>
        ) : (
          <dl className="grid grid-cols-2 gap-px border-t border-slate-100 bg-slate-100 sm:grid-cols-4">
            {[
              ['Vieram do Mercado Livre', String(imported)],
              ['Já estavam na loja', String(linked)],
              ['Última sincronização', conn.lastSyncAt ? timeAgo(new Date(conn.lastSyncAt)) || '—' : 'Ainda não'],
              ['Resultado', conn.lastSyncOk == null ? '—' : conn.lastSyncOk ? 'Tudo certo' : 'Com avisos'],
            ].map(([k, v]) => <div key={k} className="bg-white px-5 py-4" suppressHydrationWarning><dt className="text-xs text-slate-500">{k}</dt><dd className="mt-1 text-sm font-semibold text-slate-900">{v}</dd></div>)}
          </dl>
        )}
        {!busy && conn.lastSyncError && <p className="border-t border-slate-100 px-5 py-3 text-xs text-amber-700">{conn.lastSyncError}</p>}
        {!busy && problems.length > 0 && (
          <ul className="space-y-1 border-t border-slate-100 px-5 py-3 text-xs text-slate-600">
            {problems.map((x) => <li key={x.id}><Link href={`/painel/produtos/${x.productId}`} className="font-medium text-slate-900 underline">{x.title}</Link>: {x.error}</li>)}
          </ul>
        )}
      </Card>

      {publish && <PublishCard publish={publish} connected={conn.status === 'CONNECTED'} />}

      <Card>
        <CardHeader title="Preferências" />
        <div className="divide-y divide-slate-100">
          <div className="flex items-center justify-between gap-4 px-5 py-4">
            <div>
              <p className="text-sm font-medium text-slate-900">Sincronizar sozinho a cada 15 minutos</p>
              <p className="mt-0.5 text-xs text-slate-500">Anúncios novos, preço, fotos e estoque. Desligado, o estoque deixa de acompanhar.</p>
            </div>
            <Toggle checked={conn.autoSync} disabled={pending} label="Sincronização automática" onChange={(v) => start(async () => { const r = await setMlAutoSyncAction(v); toast(r.message); router.refresh() })} />
          </div>
          <div className="flex flex-wrap items-center gap-3 px-5 py-4">
            <Link href="/painel/produtos" className={btnSecondary}>Ver produtos</Link>
            <button type="button" onClick={() => setConfirmOff(true)} className="ml-auto rounded-xl px-3 py-2 text-sm font-medium text-rose-600 hover:bg-rose-50">Desconectar</button>
          </div>
        </div>
      </Card>

      <ConfirmDialog open={confirmOff} onClose={() => setConfirmOff(false)} danger title="Desconectar o Mercado Livre?" confirmLabel="Desconectar" pending={pending}
        text="Os produtos continuam na loja, mas preço, fotos e estoque param de acompanhar o Mercado Livre."
        onConfirm={() => start(async () => { const r = await disconnectMlAction(); toast(r.message); setConfirmOff(false); setLive(null); router.refresh() })} />
    </div>
  )
}

const LISTING: [string, string, string][] = [
  ['gold_special', 'Clássico', 'Tarifa menor, sem parcelamento sem juros.'],
  ['gold_pro', 'Premium', 'Tarifa maior, com parcelamento sem juros e mais exposição.'],
]

/** Loja → Mercado Livre: preferências e atalho para escolher os produtos. */
function PublishCard({ publish, connected }: { publish: Publish; connected: boolean }) {
  const toast = useToast()
  const router = useRouter()
  const [pending, start] = useTransition()
  const [f, setF] = useState({ markupPct: String(publish.markupPct), listingType: publish.listingType, brand: publish.brand, noStockQty: String(publish.noStockQty), publishAll: publish.publishAll })
  const dirty = f.markupPct !== String(publish.markupPct) || f.listingType !== publish.listingType || f.brand !== publish.brand || f.noStockQty !== String(publish.noStockQty) || f.publishAll !== publish.publishAll
  const example = 10000 * (1 + (Number(f.markupPct) || 0) / 100)
  const save = () => start(async () => {
    const r = await saveMlPublishSettingsAction({ markupPct: Number(f.markupPct), listingType: f.listingType, brand: f.brand, noStockQty: Number(f.noStockQty), publishAll: f.publishAll })
    toast(r.message, r.ok ? 'success' : 'error')
    if (r.ok) router.refresh()
  })
  const label = 'mb-1.5 block text-sm font-medium text-slate-700'
  return (
    <Card>
      <div id="publicar" className="scroll-mt-24" />
      <CardHeader title="Publicar produtos da loja no Mercado Livre" subtitle="Você escolhe quais vão. Depois, preço, nome, fotos e estoque acompanham a loja."
        action={<Link href="/painel/configuracoes/mercado-livre/publicar" className={btnPrimary}>Escolher produtos</Link>} />
      <dl className="grid grid-cols-2 gap-px border-b border-slate-100 bg-slate-100 sm:grid-cols-4">
        {([['No Mercado Livre', publish.published, 'publicados'], ['Na fila', publish.queued, 'fila'], ['Falta informação', publish.needsInfo, 'falta'], ['Não publicaram', publish.errors, 'erro']] as const).map(([k, v, q]) => (
          <Link key={k} href={`/painel/configuracoes/mercado-livre/publicar?f=${q}`} className="bg-white px-5 py-3 hover:bg-slate-50">
            <dt className="text-xs text-slate-500">{k}</dt><dd className={`mt-0.5 text-sm font-semibold ${q === 'falta' && v ? 'text-amber-700' : q === 'erro' && v ? 'text-rose-600' : 'text-slate-900'}`}>{v}</dd>
          </Link>
        ))}
      </dl>
      <div className="grid gap-5 p-5 sm:grid-cols-2">
        <label className="block">
          <span className={label}>Acréscimo sobre o preço da loja</span>
          <div className="relative">
            <input type="number" min={0} max={300} inputMode="numeric" value={f.markupPct} onChange={(e) => setF({ ...f, markupPct: e.target.value })} className={`${inputBase} pr-9`} />
            <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-sm text-slate-400">%</span>
          </div>
          <span className="mt-1 block text-xs text-slate-500">Para cobrir a tarifa do Mercado Livre. Ex.: R$ 100,00 na loja → {formatCents(Math.round(example))} no ML.</span>
        </label>
        <div>
          <span className={label}>Tipo de anúncio</span>
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Tipo de anúncio">
            {LISTING.map(([v, t, d]) => (
              <button key={v} type="button" role="radio" aria-checked={f.listingType === v} onClick={() => setF({ ...f, listingType: v })}
                className={`rounded-xl px-3 py-2.5 text-left ring-1 ring-inset ${f.listingType === v ? 'bg-indigo-50 ring-indigo-400' : 'bg-white ring-slate-200 hover:bg-slate-50'}`}>
                <strong className="block text-sm text-slate-900">{t}</strong><span className="text-xs text-slate-500">{d}</span>
              </button>
            ))}
          </div>
        </div>
        <label className="block">
          <span className={label}>Marca</span>
          <input value={f.brand} onChange={(e) => setF({ ...f, brand: e.target.value })} maxLength={60} placeholder={publish.storeName} className={inputBase} />
          <span className="mt-1 block text-xs text-slate-500">Vai na ficha técnica de todos os anúncios. Vazio = nome da loja.</span>
        </label>
        <label className="block">
          <span className={label}>Quantidade à venda para produtos sob encomenda</span>
          <input type="number" min={1} max={9999} inputMode="numeric" value={f.noStockQty} onChange={(e) => setF({ ...f, noStockQty: e.target.value })} className={inputBase} />
          <span className="mt-1 block text-xs text-slate-500">Produto sem controle de estoque aparece no ML com esta quantidade, sempre reposta.</span>
        </label>
      </div>
      <div className="flex flex-col gap-4 border-t border-slate-100 px-5 py-4 sm:flex-row sm:items-center">
        <div className="flex flex-1 items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-slate-900">Publicar todos os produtos ativos</p>
            <p className="mt-0.5 text-xs text-slate-500">Os que você criar depois também vão sozinhos. Desligado, só vão os que você escolher.</p>
          </div>
          <Toggle checked={f.publishAll} disabled={pending || !connected} label="Publicar todos" onChange={(v) => setF({ ...f, publishAll: v })} />
        </div>
        <button type="button" onClick={save} disabled={pending || !dirty} className={`${btnPrimary} sm:ml-4`}>{pending ? 'Salvando…' : 'Salvar'}</button>
      </div>
    </Card>
  )
}
