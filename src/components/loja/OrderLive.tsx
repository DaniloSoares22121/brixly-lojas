'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useState, useTransition } from 'react'
import { IconCard, IconCheck, IconCopy, IconPix } from '@/components/icons'
import { formatCents } from '@/lib/format'
import { payOrderAction } from '@/app/[loja]/actions'

/** Pedido aguardando pagamento: Pix (QR + copia e cola) ou link, e atualização sozinha a cada poucos segundos. */
export default function OrderLive({ slug, token, pending, pix, paymentUrl, totalCents, methods }: {
  slug: string; token: string; pending: boolean
  pix: { payload: string; qr: string | null } | null
  paymentUrl: string | null
  totalCents: number
  methods: { pix: boolean; card: boolean } | null
}) {
  const router = useRouter()
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState('')
  const [busy, start] = useTransition()

  // Atualiza a página (status do pagamento) a cada 5 s por até 30 min; pausa com a aba escondida.
  useEffect(() => {
    if (!pending) return
    const started = Date.now()
    const t = setInterval(() => {
      if (Date.now() - started > 30 * 60_000) return clearInterval(t)
      if (document.visibilityState === 'visible') router.refresh()
    }, 5000)
    return () => clearInterval(t)
  }, [pending, router])

  async function copy() {
    if (!pix) return
    try {
      await navigator.clipboard.writeText(pix.payload)
    } catch {
      const ta = document.createElement('textarea')
      ta.value = pix.payload
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      ta.remove()
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 2500)
  }

  function pay(method: 'pix' | 'card') {
    setError('')
    start(async () => {
      const r = await payOrderAction(slug, token, method)
      if (!r.ok) setError(r.error || 'Não foi possível gerar o pagamento.')
      router.refresh()
    })
  }

  const alt = (
    <div className="mt-4 flex flex-wrap justify-center gap-x-4 gap-y-2 text-sm">
      {methods?.pix && !pix && <button type="button" disabled={busy} onClick={() => pay('pix')} className="inline-flex items-center gap-1.5 font-semibold text-gray-700 underline underline-offset-2"><IconPix className="size-4" /> Pagar com Pix</button>}
      {methods?.card && (pix || !paymentUrl) && <button type="button" disabled={busy} onClick={() => pay('card')} className="inline-flex items-center gap-1.5 font-semibold text-gray-700 underline underline-offset-2"><IconCard className="size-4" /> {methods.pix ? 'Pagar com cartão' : 'Gerar link de pagamento'}</button>}
    </div>
  )

  return (
    <section className="mt-8 rounded-2xl bg-gray-50 p-5 text-center sm:p-6">
      <p className="text-sm text-gray-600">Total a pagar</p>
      <p className="text-3xl font-bold tabular-nums">{formatCents(totalCents)}</p>
      {pix ? (
        <>
          {pix.qr && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`data:image/png;base64,${pix.qr}`} alt="QR Code do Pix" width={220} height={220} className="mx-auto mt-5 rounded-xl bg-white p-2 ring-1 ring-gray-200" />
          )}
          <p className="mt-4 text-sm text-gray-700">Abra o app do seu banco, escolha <strong>Pix copia e cola</strong> e cole o código:</p>
          <p className="mx-auto mt-2 max-w-md break-all rounded-lg bg-white px-3 py-2 font-mono text-[11px] text-gray-600 ring-1 ring-gray-200">{pix.payload}</p>
          <button type="button" onClick={copy} className="mt-3 inline-flex items-center gap-2 rounded-xl bg-[var(--loja)] px-5 py-3 text-sm font-bold text-[var(--loja-fg)]">
            {copied ? <IconCheck className="size-4" /> : <IconCopy className="size-4" />}{copied ? 'Código copiado!' : 'Copiar código Pix'}
          </button>
        </>
      ) : paymentUrl ? (
        <a href={paymentUrl} className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[var(--loja)] px-6 py-3.5 text-sm font-bold text-[var(--loja-fg)]">
          <IconCard className="size-4" /> Ir para o pagamento
        </a>
      ) : (
        <p className="mt-4 text-sm text-gray-700">{methods ? 'O pagamento ainda não foi gerado.' : 'Esta loja não está recebendo pagamentos agora. Fale com a loja.'}</p>
      )}
      {methods && alt}
      {error && <p className="mt-3 text-sm font-medium text-rose-600" role="alert">{error}</p>}
      <p className="mt-5 flex items-center justify-center gap-2 text-xs text-gray-500">
        <span className="size-2 animate-pulse rounded-full bg-amber-500" aria-hidden /> Esperando o pagamento — esta página atualiza sozinha.
      </p>
    </section>
  )
}
