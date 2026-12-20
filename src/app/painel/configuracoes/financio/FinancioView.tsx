'use client'

import Link from 'next/link'
import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ConfirmDialog, Toggle, useToast } from '@/components/ui/client'
import { Badge, Card, CardHeader, btnPrimary, btnSecondary } from '@/components/ui'
import { IconCheck, IconCopy, IconLock, IconWhatsapp } from '@/components/icons'
import { formatDateTime, timeAgo } from '@/lib/format'
import { financioCodeAction, financioStatusAction, setAutoSendAction, unlinkFinancioAction } from './actions'

type Link_ = { linkedAt: string; lastUsedAt: string | null; phone: string | null }

const CAN: [string, string][] = [
  ['Avisa cada venda', 'Da loja e do Mercado Livre, na hora, no seu WhatsApp.'],
  ['Manda o pedido ao Drop System', 'Sozinho. Com saldo na carteira, paga; sem saldo, te manda o Pix pronto para copiar.'],
  ['Muda produtos por mensagem', 'Preço, nome, estoque, pausar ou ativar, na loja e no Mercado Livre.'],
  ['Analisa seus anúncios', 'Visitas, vendas e conversão: diz o que está parado e o que vale ajustar.'],
  ['Perguntas do Mercado Livre', 'Te mostra cada pergunta nova e responde do jeito que você pedir.'],
]

export default function FinancioView({ ready, phone, link, supplier, ml }: {
  ready: boolean; phone: string | null; link: Link_ | null; supplier: { connected: boolean; autoSend: boolean } | null; ml: { connected: boolean; nickname: string | null } | null
}) {
  const toast = useToast()
  const router = useRouter()
  const [pending, start] = useTransition()
  const [code, setCode] = useState<{ code: string; url: string; expiresAt: string } | null>(null)
  const [confirmOff, setConfirmOff] = useState(false)

  // Enquanto o lojista está no WhatsApp, a tela confere se o código já foi usado.
  useEffect(() => {
    if (!code || link) return
    const t = setInterval(async () => {
      if ((await financioStatusAction()).linked) { clearInterval(t); setCode(null); toast('Financio ligado à sua loja!', 'success'); router.refresh() }
    }, 3000)
    return () => clearInterval(t)
  }, [code, link, router, toast])

  const generate = () => start(async () => {
    const r = await financioCodeAction()
    if (!r.ok || !r.code || !r.url) return toast(r.message, 'error')
    setCode({ code: r.code, url: r.url, expiresAt: r.expiresAt! })
    window.open(r.url, '_blank', 'noopener')
  })

  return (
    <div className="space-y-6 subir">
      <Card>
        <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
          <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-emerald-400 to-green-600 text-white shadow-lg"><IconWhatsapp className="size-6" /></span>
          <div className="min-w-0 flex-1">
            <h2 className="flex flex-wrap items-center gap-2 text-base font-semibold text-slate-900">
              Financio no WhatsApp {link ? <Badge tone="green">Ligado</Badge> : <Badge tone="slate">Desligado</Badge>}
            </h2>
            <p className="text-sm text-slate-500" suppressHydrationWarning>
              {link
                ? <>Ligado em {formatDateTime(new Date(link.linkedAt))}{link.phone ? ` pelo número +${link.phone}` : ''}{link.lastUsedAt ? ` · usou a loja ${timeAgo(new Date(link.lastUsedAt))}` : ''}</>
                : 'Seu assistente que cuida da loja e do Mercado Livre pelo WhatsApp.'}
            </p>
          </div>
          {link ? (
            phone && <a href={`https://wa.me/${phone.replace(/\D/g, '')}`} target="_blank" rel="noopener noreferrer" className={btnSecondary}><IconWhatsapp className="size-4" /> Abrir conversa</a>
          ) : (
            <button type="button" onClick={generate} disabled={pending || !ready} className={btnPrimary}><IconWhatsapp className="size-4" /> {pending ? 'Gerando…' : 'Ligar pelo WhatsApp'}</button>
          )}
        </div>
        {!ready && !link && <p className="border-t border-slate-100 px-5 py-3 text-xs text-amber-700">O WhatsApp do Financio ainda não foi configurado no servidor (FINANCIO_WHATSAPP).</p>}
        {code && !link && (
          <div className="space-y-3 border-t border-slate-100 bg-emerald-50/50 px-5 py-4 text-sm text-slate-700" aria-live="polite">
            <p>Abrimos o WhatsApp com a mensagem pronta. <strong>É só enviar.</strong> Se não abriu, mande este código para {phone}:</p>
            <div className="flex flex-wrap items-center gap-2">
              <code className="rounded-lg bg-white px-3 py-1.5 font-mono text-base font-bold tracking-wider text-slate-900 ring-1 ring-slate-200">{code.code}</code>
              <button type="button" className={btnSecondary} onClick={() => { navigator.clipboard?.writeText(code.code); toast('Código copiado.') }}><IconCopy className="size-4" /> Copiar</button>
              <a href={code.url} target="_blank" rel="noopener noreferrer" className={btnSecondary}><IconWhatsapp className="size-4" /> Abrir o WhatsApp de novo</a>
            </div>
            <p className="text-xs text-slate-500" suppressHydrationWarning>Vale até {formatDateTime(new Date(code.expiresAt))} e só uma vez. Esta tela atualiza sozinha quando ligar.</p>
          </div>
        )}
      </Card>

      <div className="grid gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader title="O que o Financio faz por você" />
          <ul className="space-y-4 p-5 text-sm text-slate-600">
            {CAN.map(([t, d]) => (
              <li key={t} className="flex gap-3">
                <span className="grid size-7 shrink-0 place-items-center rounded-full bg-emerald-50 text-emerald-600 ring-1 ring-emerald-100"><IconCheck className="size-4" /></span>
                <span><strong className="block text-slate-900">{t}</strong>{d}</span>
              </li>
            ))}
          </ul>
          <p className="flex items-start gap-2 border-t border-slate-100 px-5 py-3 text-xs text-slate-500"><IconLock className="mt-0.5 size-3.5 shrink-0" /> Antes de mudar várias coisas de uma vez, ele confirma com você. Tudo o que ele faz fica registrado.</p>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader title="Conexões" />
          <ul className="divide-y divide-slate-100 text-sm">
            <li className="flex items-center justify-between gap-3 px-5 py-3">
              <span>Mercado Livre{ml?.nickname ? <span className="block text-xs text-slate-500">{ml.nickname}</span> : null}</span>
              {ml ? (ml.connected ? <Badge tone="green">Conectado</Badge> : <Badge tone="red">Reconectar</Badge>) : <Link href="/painel/configuracoes/mercado-livre" className="text-xs font-medium text-indigo-600 underline">Conectar</Link>}
            </li>
            <li className="flex items-center justify-between gap-3 px-5 py-3">
              <span>Drop System (fornecedor)</span>
              {supplier ? (supplier.connected ? <Badge tone="green">Conectado</Badge> : <Badge tone="red">Com erro</Badge>) : <Link href="/painel/configuracoes/fornecedor" className="text-xs font-medium text-indigo-600 underline">Conectar</Link>}
            </li>
          </ul>
        </Card>
      </div>

      <Card>
        <CardHeader title="Automático" />
        <div className="divide-y divide-slate-100">
          <div className="flex items-center justify-between gap-4 px-5 py-4">
            <div>
              <p className="text-sm font-medium text-slate-900">Mandar pedidos pagos sozinho para o Drop System</p>
              <p className="mt-0.5 text-xs text-slate-500">
                Da loja e do Mercado Livre. Com saldo na carteira do Drop System paga na hora; sem saldo gera o Pix{link ? ' e o Financio te manda no WhatsApp (e manda de novo a cada 3 h até pagar)' : ' (ligue o Financio para receber o Pix no WhatsApp)'}. Vale para pedidos pagos a partir de agora.
              </p>
              {!supplier && <p className="mt-1 text-xs text-amber-700">Conecte o Drop System em Configurações › Fornecedor para usar.</p>}
            </div>
            <Toggle checked={!!supplier?.autoSend} disabled={pending || !supplier} label="Envio automático ao Drop System"
              onChange={(v) => start(async () => { const r = await setAutoSendAction(v); toast(r.message, r.ok ? 'success' : 'error'); router.refresh() })} />
          </div>
          {link && (
            <div className="flex flex-wrap items-center gap-3 px-5 py-4">
              <Link href="/painel/pedidos/mercado-livre" className={btnSecondary}>Vendas do Mercado Livre</Link>
              <button type="button" onClick={() => setConfirmOff(true)} className="ml-auto rounded-xl px-3 py-2 text-sm font-medium text-rose-600 hover:bg-rose-50">Desligar o Financio</button>
            </div>
          )}
        </div>
      </Card>

      <ConfirmDialog open={confirmOff} onClose={() => setConfirmOff(false)} danger title="Desligar o Financio da loja?" confirmLabel="Desligar" pending={pending}
        text="Ele para de avisar as vendas e não consegue mais ver nem mudar nada na loja. Dá para ligar de novo quando quiser."
        onConfirm={() => start(async () => { const r = await unlinkFinancioAction(); toast(r.message); setConfirmOff(false); router.refresh() })} />
    </div>
  )
}
