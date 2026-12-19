'use client'

import Link from 'next/link'
import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { PasswordField } from '@/components/fields'
import { ConfirmDialog, Toggle, useToast } from '@/components/ui/client'
import { Badge, Card, CardHeader, btnPrimary, btnSecondary, inputBase } from '@/components/ui'
import { IconAlert, IconBox, IconCheck, IconLock, IconRefresh, IconTruck } from '@/components/icons'
import { formatDateTime, timeAgo } from '@/lib/format'
import { connectSupplierAction, disconnectSupplierAction, setAutoPublishAction, setAutoSyncAction, supplierStatusAction, syncNowAction } from './actions'

type Conn = {
  email: string; status: 'CONNECTED' | 'ERROR'; autoSync: boolean; syncing: boolean; queued: boolean; lastSyncAt: string | null; lastSyncOk: boolean | null
  lastSyncError: string | null; progress: Record<string, number | string> | null; connectedAt: string; accountNote: string | null
}

const PHASE: Record<string, string> = { fila: 'Na fila…', login: 'Entrando no Drop System…', catalogo: 'Atualizando o catálogo do Drop System (só o que mudou)…', produtos: 'Trazendo produtos, variações e fotos…', fim: 'Concluído', erro: 'Erro' }

export default function SupplierView({ conn, autoPublish, products, activeProducts, catalog }: {
  conn: Conn | null; autoPublish: boolean; products: number; activeProducts: number
  catalog: { lastSyncedAt: string | null; count: number; ok: boolean | null; syncing: boolean } | null
}) {
  const toast = useToast()
  const router = useRouter()
  const [pending, start] = useTransition()
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [reconnect, setReconnect] = useState(false)
  const [confirmOff, setConfirmOff] = useState(false)
  const [live, setLive] = useState<{ syncing: boolean; queued: boolean; progress: Record<string, number | string> | null; products: number } | null>(null)
  const busy = live ? live.syncing || live.queued : !!conn && (conn.syncing || conn.queued)

  // Acompanha a sincronização enquanto ela roda (a cada 2 s).
  useEffect(() => {
    if (!busy) return
    let stop = false
    const tick = async () => {
      const s = await supplierStatusAction()
      if (stop || !s) return
      setLive({ syncing: s.syncing, queued: s.queued, progress: s.syncProgress as Record<string, number | string> | null, products: s.products })
      if (!s.syncing && !s.queued) router.refresh()
    }
    const t = setInterval(tick, 2000)
    tick()
    return () => { stop = true; clearInterval(t) }
  }, [busy, router])

  const progress = live?.progress ?? conn?.progress ?? null
  const done = Number(progress?.done || 0), total = Number(progress?.total || 0)
  const pct = total ? Math.round((done / total) * 100) : 0

  const connectForm = (
    <form className="space-y-4" noValidate onSubmit={(e) => {
      e.preventDefault()
      const fd = new FormData(e.currentTarget)
      start(async () => {
        const r = await connectSupplierAction(fd)
        setErrors(r.errors || {})
        toast(r.message, r.ok ? 'success' : 'error')
        if (r.ok) { setReconnect(false); setLive({ syncing: false, queued: true, progress: { phase: 'fila', done: 0, total: 0 }, products }) ; router.refresh() }
      })
    }}>
      <label className="block">
        <span className="mb-1.5 block text-sm font-medium text-slate-700">E-mail da conta Drop System</span>
        <input name="email" type="email" autoComplete="off" defaultValue={conn?.email ?? ''} placeholder="voce@email.com" className={inputBase} />
        {errors.email && <span className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-rose-600"><IconAlert className="size-3.5" />{errors.email}</span>}
      </label>
      <div>
        <PasswordField name="password" label="Senha do Drop System" autoComplete="new-password" />
        {errors.password && <span className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-rose-600"><IconAlert className="size-3.5" />{errors.password}</span>}
      </div>
      <p className="flex items-start gap-2 text-xs text-slate-500"><IconLock className="mt-0.5 size-3.5 shrink-0" /> Fazemos login no Drop System para conferir. A senha fica cifrada (AES-256) e só é usada para sincronizar o catálogo e criar os pedidos.</p>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        {reconnect && <button type="button" onClick={() => setReconnect(false)} className={btnSecondary}>Cancelar</button>}
        <button type="submit" disabled={pending} className={btnPrimary}>{pending ? 'Conectando…' : 'Conectar e sincronizar'}</button>
      </div>
    </form>
  )

  if (!conn) {
    return (
      <div className="grid gap-6 subir lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader title="Conectar o Drop System" subtitle="Só o e-mail e a senha que você usa no dropsystem.com.br" />
          <div className="p-5">{connectForm}</div>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader title="O que acontece depois" />
          <ol className="space-y-4 p-5 text-sm text-slate-600">
            {[
              ['Catálogo completo', 'Produtos, cores e tamanhos, fotos e custo chegam sozinhos, com o preço pela sua regra.'],
              ['Sempre atualizado', 'A cada 30 minutos conferimos o Drop System: custo novo, produto novo, produto que saiu.'],
              ['Pedido em 1 clique', 'Pedido pago vai para o Drop System com o endereço do cliente; você só paga o Pix do fornecedor.'],
              ['Rastreio automático', 'Quando o fornecedor despachar, o código de rastreio aparece no pedido.'],
            ].map(([t, d], i) => (
              <li key={t} className="flex gap-3">
                <span className="grid size-7 shrink-0 place-items-center rounded-full bg-indigo-50 text-xs font-bold text-indigo-600 ring-1 ring-indigo-100">{i + 1}</span>
                <span><strong className="block text-slate-900">{t}</strong>{d}</span>
              </li>
            ))}
          </ol>
        </Card>
      </div>
    )
  }

  return (
    <div className="space-y-6 subir">
      <Card>
        <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
          <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-orange-400 to-rose-500 text-white shadow-lg"><IconTruck className="size-6" /></span>
          <div className="min-w-0 flex-1">
            <h2 className="flex flex-wrap items-center gap-2 text-base font-semibold text-slate-900">Drop System {conn.status === 'CONNECTED' ? <Badge tone="green">Conectado</Badge> : <Badge tone="red">Login recusado</Badge>}</h2>
            <p className="truncate text-sm text-slate-500">{conn.email} · conectado em {formatDateTime(new Date(conn.connectedAt))}</p>
            <p className="mt-0.5 text-xs font-medium text-slate-600" suppressHydrationWarning>{catalog?.lastSyncedAt ? `Catálogo atualizado ${timeAgo(new Date(catalog.lastSyncedAt))} · ${catalog.count} produtos` : 'Catálogo ainda não carregado'}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={pending || busy} onClick={() => start(async () => { const r = await syncNowAction(); toast(r.message, r.ok ? 'success' : 'error'); setLive({ syncing: false, queued: true, progress: { phase: 'fila', done: 0, total: 0 }, products }) })} className={btnPrimary}>
              <IconRefresh className={`size-4 ${busy ? 'animate-spin' : ''}`} /> {busy ? 'Sincronizando…' : 'Sincronizar agora'}
            </button>
            <button type="button" onClick={() => setReconnect(true)} className={btnSecondary}>Trocar senha</button>
          </div>
        </div>

        {conn.status === 'ERROR' && !reconnect && (
          <p role="alert" className="mx-5 mb-4 flex items-start gap-2 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700 ring-1 ring-rose-200"><IconAlert className="mt-0.5 size-4 shrink-0" /> O Drop System recusou o login (a senha pode ter mudado). Clique em “Trocar senha”.</p>
        )}

        {busy ? (
          <div className="mx-5 mb-5 rounded-xl bg-indigo-50/60 p-4 ring-1 ring-indigo-100" aria-live="polite">
            <div className="flex items-center justify-between text-sm">
              <span className="font-medium text-indigo-900">{PHASE[String(progress?.phase || 'fila')] || 'Sincronizando…'}</span>
              {total > 0 && <span className="tabular-nums text-indigo-700">{done} de {total}</span>}
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-indigo-100" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Progresso da sincronização">
              <div className={`h-full rounded-full bg-gradient-to-r from-indigo-500 to-fuchsia-500 transition-all ${total ? '' : 'w-1/4 animate-pulse'}`} style={total ? { width: `${pct}%` } : undefined} />
            </div>
            <p className="mt-2 text-xs text-indigo-700/80">Pode sair desta tela: a sincronização continua no servidor.</p>
          </div>
        ) : (
          <dl className="grid grid-cols-2 gap-px border-t border-slate-100 bg-slate-100 sm:grid-cols-4">
            {[
              ['Produtos do fornecedor', String(live?.products ?? products)],
              ['Ativos na loja', String(activeProducts)],
              ['Última sincronização', conn.lastSyncAt ? timeAgo(new Date(conn.lastSyncAt)) || '—' : 'Nunca'],
              ['Resultado', conn.lastSyncOk == null ? '—' : conn.lastSyncOk ? 'Tudo certo' : 'Com avisos'],
            ].map(([k, v]) => (
              <div key={k} className="bg-white px-5 py-4" suppressHydrationWarning><dt className="text-xs text-slate-500">{k}</dt><dd className="mt-1 text-sm font-semibold text-slate-900">{v}</dd></div>
            ))}
          </dl>
        )}
        {!busy && conn.accountNote && <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-600">{conn.accountNote} Esses custos são conferidos na sua conta a cada sincronização.</p>}
        {!busy && conn.lastSyncError && <p className="border-t border-slate-100 px-5 py-3 text-xs text-amber-700">{conn.lastSyncError}</p>}
      </Card>

      {reconnect && <Card><CardHeader title="Atualizar login do Drop System" /><div className="p-5">{connectForm}</div></Card>}

      <Card>
        <CardHeader title="Preferências" />
        <div className="divide-y divide-slate-100">
          <div className="flex items-center justify-between gap-4 px-5 py-4">
            <div>
              <p className="text-sm font-medium text-slate-900">Sincronizar sozinho a cada 30 minutos</p>
              <p className="mt-0.5 text-xs text-slate-500">Custo, estoque, produtos novos e os que saíram do catálogo.</p>
            </div>
            <Toggle checked={conn.autoSync} disabled={pending} label="Sincronização automática" onChange={(v) => start(async () => { const r = await setAutoSyncAction(v); toast(r.message); router.refresh() })} />
          </div>
          <div className="flex items-center justify-between gap-4 px-5 py-4">
            <div>
              <p className="text-sm font-medium text-slate-900">Produtos novos entram publicados</p>
              <p className="mt-0.5 text-xs text-slate-500">{autoPublish ? 'Publicar automaticamente: aparecem na loja assim que chegam.' : 'Entrar desativado: você revisa e ativa em Produtos.'}</p>
            </div>
            <Toggle checked={autoPublish} disabled={pending} label="Publicar produtos novos automaticamente" onChange={(v) => start(async () => { const r = await setAutoPublishAction(v); toast(r.message); router.refresh() })} />
          </div>
          <div className="flex flex-wrap items-center gap-3 px-5 py-4">
            <Link href="/painel/produtos?origem=fornecedor" className={btnSecondary}><IconBox className="size-4" /> Ver produtos do fornecedor</Link>
            <Link href="/painel/produtos/precificacao" className={btnSecondary}><IconCheck className="size-4" /> Regra de preço</Link>
            <button type="button" onClick={() => setConfirmOff(true)} className="ml-auto rounded-xl px-3 py-2 text-sm font-medium text-rose-600 hover:bg-rose-50">Desconectar</button>
          </div>
        </div>
      </Card>

      <ConfirmDialog open={confirmOff} onClose={() => setConfirmOff(false)} danger title="Desconectar o Drop System?" confirmLabel="Desconectar" pending={pending}
        text="Apagamos o login daqui e paramos de sincronizar. Os produtos continuam na loja, mas pedidos novos não vão mais para o fornecedor sozinhos."
        onConfirm={() => start(async () => { const r = await disconnectSupplierAction(); toast(r.message); setConfirmOff(false); router.refresh() })} />
    </div>
  )
}
