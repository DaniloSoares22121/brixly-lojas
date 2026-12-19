'use client'

import Link from 'next/link'
import { useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ConfirmDialog, CopyButton, Dialog, useToast } from '@/components/ui/client'
import { Card, CardHeader, btnPrimary, btnSecondary, inputBase } from '@/components/ui'
import { IconAlert, IconCheck, IconLink, IconTruck, IconX } from '@/components/icons'
import { cancelOrderAction, markDeliveredAction, markShippedAction, paymentLinkAction, previewSupplierAction, refundOrderAction, sendToSupplierAction, updateShippingAction } from '../actions'
import type { SupplierPreview } from '@/lib/dropsystem/orders'
import { lookupCep } from '@/lib/cep'
import { formatCents, maskCep } from '@/lib/format'

export type ShipAddress = { zipcode: string; street: string; number: string; complement: string; district: string; city: string; state: string }

export default function OrderActions({ order, supplierConnected, hasPayment, address }: {
  order: { id: string; status: string; fulfillmentStatus: string; paymentUrl: string | null; provider: string | null; canRefund: boolean; hasExternal: boolean; supplierSent: boolean }
  address: ShipAddress
  supplierConnected: boolean
  hasPayment: boolean
}) {
  const toast = useToast()
  const router = useRouter()
  const [pending, start] = useTransition()
  const [ship, setShip] = useState(false)
  const [addr, setAddr] = useState(false)
  const [preview, setPreview] = useState<SupplierPreview | null>(null)
  const [loadingPreview, setLoadingPreview] = useState(false)
  // Antes de enviar: consulta (sem criar nada) quanto o Drop System vai cobrar e mostra o lucro do pedido.
  const openSend = async () => {
    setLoadingPreview(true)
    try { setPreview(await previewSupplierAction(order.id)) } catch { setPreview({ ok: false, error: 'Não consegui consultar o Drop System agora.' }) } finally { setLoadingPreview(false) }
    setConfirm('send')
  }
  const [confirm, setConfirm] = useState<'send' | 'cancel' | 'refund' | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const run = (fn: () => Promise<{ ok: boolean; message: string }>, after?: () => void) => start(async () => {
    const r = await fn()
    toast(r.message, r.ok ? 'success' : 'error')
    after?.()
    router.refresh()
  })
  const paid = order.status === 'PAID'

  return (
    <Card>
      <CardHeader title="Próximo passo" />
      <div className="space-y-3 p-5">
        {order.status === 'PENDING' && (
          <>
            <p className="text-sm text-slate-600">Aguardando o pagamento do cliente. Assim que o pagamento cair, o pedido muda sozinho para “Pago”.</p>
            {order.paymentUrl ? (
              <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
                <p className="truncate font-mono text-xs text-slate-600">{order.paymentUrl}</p>
                <div className="mt-2"><CopyButton value={order.paymentUrl} label="Copiar link de pagamento" /></div>
              </div>
            ) : hasPayment ? (
              <button disabled={pending} onClick={() => run(() => paymentLinkAction(order.id))} className={`${btnSecondary} w-full`}><IconLink className="size-4" /> Gerar link de pagamento</button>
            ) : (
              <Link href="/painel/configuracoes/pagamentos" className="block text-sm font-medium text-indigo-600 hover:underline">Configure um meio de pagamento →</Link>
            )}
            <button disabled={pending} onClick={() => setConfirm('cancel')} className={`${btnSecondary} w-full text-rose-600`}><IconX className="size-4" /> Cancelar pedido</button>
          </>
        )}

        {paid && order.fulfillmentStatus === 'PENDING' && (
          <>
            <p className="text-sm text-slate-600">Pago! Agora mande para o fornecedor separar e entregar ao cliente.</p>
            {supplierConnected ? (
              <button disabled={pending || loadingPreview} onClick={openSend} className={`${btnPrimary} w-full`}><IconTruck className="size-4" /> {pending ? 'Enviando…' : loadingPreview ? 'Consultando o Drop System…' : 'Enviar ao fornecedor'}</button>
            ) : (
              <Link href="/painel/configuracoes/fornecedor" className={`${btnPrimary} w-full`}><IconTruck className="size-4" /> Conectar o Drop System</Link>
            )}
            <button disabled={pending} onClick={() => setAddr(true)} className={`${btnSecondary} w-full`}>Corrigir endereço</button>
            <button disabled={pending} onClick={() => setShip(true)} className={`${btnSecondary} w-full`}>Já enviei por conta própria</button>
            {order.canRefund && order.hasExternal && <button disabled={pending} onClick={() => setConfirm('refund')} className="w-full text-center text-sm font-medium text-rose-600 hover:underline">Estornar pagamento</button>}
          </>
        )}

        {paid && order.fulfillmentStatus === 'SENT_TO_SUPPLIER' && (
          <>
            <p className="text-sm text-slate-600">O fornecedor recebeu o pedido. O código de rastreio chega sozinho quando ele despachar (verificamos a cada 15 minutos).</p>
            <button disabled={pending} onClick={() => setShip(true)} className={`${btnSecondary} w-full`}><IconTruck className="size-4" /> Informar rastreio à mão</button>
          </>
        )}

        {paid && order.fulfillmentStatus === 'SHIPPED' && (
          <>
            <p className="text-sm text-slate-600">A caminho do cliente.</p>
            <button disabled={pending} onClick={() => run(() => markDeliveredAction(order.id))} className={`${btnPrimary} w-full`}><IconCheck className="size-4" /> Marcar como entregue</button>
            <button disabled={pending} onClick={() => setShip(true)} className={`${btnSecondary} w-full`}>Corrigir rastreio</button>
          </>
        )}

        {paid && order.fulfillmentStatus === 'DELIVERED' && <p className="flex items-center gap-2 text-sm font-medium text-emerald-700"><IconCheck className="size-4" /> Pedido concluído.</p>}
        {order.status === 'CANCELLED' && <p className="text-sm text-slate-600">Pedido cancelado.</p>}
        {order.status === 'REFUNDED' && <p className="text-sm text-slate-600">Pagamento estornado ao cliente.</p>}
      </div>

      <ConfirmDialog open={confirm === 'send'} onClose={() => setConfirm(null)} title="Enviar ao fornecedor?" pending={pending}
        danger={!!preview && preview.ok && preview.profitCents < 0}
        confirmLabel={preview && preview.ok && preview.profitCents < 0 ? 'Enviar mesmo assim' : 'Enviar agora'}
        text={<SendPreview preview={preview} />}
        onConfirm={() => run(() => sendToSupplierAction(order.id), () => setConfirm(null))} />
      <ConfirmDialog open={confirm === 'cancel'} onClose={() => setConfirm(null)} danger title="Cancelar pedido?" confirmLabel="Cancelar pedido" pending={pending}
        text="O pedido fica como cancelado. Se o cliente pagar depois, o pagamento ainda é registrado."
        onConfirm={() => run(() => cancelOrderAction(order.id), () => setConfirm(null))} />
      <ConfirmDialog open={confirm === 'refund'} onClose={() => setConfirm(null)} danger title="Estornar o pagamento?" confirmLabel="Estornar" pending={pending}
        text="O valor total volta para o cliente pelo mesmo meio de pagamento. Não dá para desfazer."
        onConfirm={() => run(() => refundOrderAction(order.id), () => setConfirm(null))} />

      {addr && <AddressDialog orderId={order.id} initial={address} onClose={() => setAddr(false)} />}

      <Dialog open={ship} onClose={() => setShip(false)} title="Pedido enviado">
        <form className="space-y-4" noValidate onSubmit={(e) => {
          e.preventDefault()
          const fd = new FormData(e.currentTarget)
          start(async () => {
            const r = await markShippedAction(order.id, fd)
            setErrors(r.errors || {})
            toast(r.message, r.ok ? 'success' : 'error')
            if (r.ok) { setShip(false); router.refresh() }
          })
        }}>
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-slate-700">Código de rastreio</span>
            <input name="trackingCode" placeholder="Ex.: AA123456789BR" className={`${inputBase} font-mono uppercase`} autoFocus />
            {errors.trackingCode && <p className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-rose-600"><IconAlert className="size-3.5" />{errors.trackingCode}</p>}
          </label>
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-slate-700">Transportadora <span className="font-normal text-slate-400">(opcional)</span></span>
            <input name="carrier" placeholder="Correios, Jadlog…" className={inputBase} />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-slate-700">Link de rastreio <span className="font-normal text-slate-400">(opcional)</span></span>
            <input name="trackingUrl" type="url" placeholder="https://…" className={inputBase} />
            {errors.trackingUrl && <p className="mt-1.5 text-xs font-medium text-rose-600">{errors.trackingUrl}</p>}
          </label>
          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <button type="button" onClick={() => setShip(false)} className={btnSecondary}>Cancelar</button>
            <button type="submit" disabled={pending} className={btnPrimary}>{pending ? 'Salvando…' : 'Marcar como enviado'}</button>
          </div>
        </form>
      </Dialog>
    </Card>
  )
}

// Corrigir o endereço de entrega antes de mandar ao fornecedor (CEP com busca automática, como no cadastro de clientes).
function AddressDialog({ orderId, initial, onClose }: { orderId: string; initial: ShipAddress; onClose: () => void }) {
  const toast = useToast()
  const router = useRouter()
  const [pending, start] = useTransition()
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [cep, setCep] = useState(initial.zipcode ? maskCep(initial.zipcode) : '')
  const [cepState, setCepState] = useState<'idle' | 'loading' | 'notfound' | 'error' | 'ok'>('idle')
  const formRef = useRef<HTMLFormElement>(null)

  async function onCep(v: string) {
    const m = maskCep(v)
    setCep(m)
    if (m.replace(/\D/g, '').length !== 8) { setCepState('idle'); return }
    setCepState('loading')
    try {
      const r = await lookupCep(m)
      if (!r) { setCepState('notfound'); return }
      const f = formRef.current!
      const set = (n: string, val: string) => { const el = f.elements.namedItem(n) as HTMLInputElement | null; if (el && val) el.value = val }
      set('street', r.street); set('district', r.district); set('city', r.city); set('state', r.state)
      setCepState('ok')
      ;(f.elements.namedItem('number') as HTMLInputElement | null)?.focus()
    } catch {
      setCepState('error')
    }
  }
  const err = (name: string) => errors[name] && <p className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-rose-600"><IconAlert className="size-3.5" />{errors[name]}</p>
  const field = (name: keyof ShipAddress, label: string, extraClass = '', maxLength?: number) => (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-slate-700">{label}</span>
      <input name={name} defaultValue={initial[name]} maxLength={maxLength} className={`${inputBase} ${extraClass}`} />
      {err(name)}
    </label>
  )
  const cepHint = { loading: 'Buscando endereço…', notfound: 'Esse CEP não existe nos Correios. Confira com o cliente.', error: 'Não consegui buscar o CEP agora: preencha à mão.', ok: 'Endereço preenchido. Confira o número.', idle: '' }[cepState]

  return (
    <Dialog open onClose={onClose} title="Corrigir endereço de entrega">
      <form ref={formRef} className="space-y-4" noValidate onSubmit={(e) => {
        e.preventDefault()
        const fd = new FormData(e.currentTarget)
        start(async () => {
          const r = await updateShippingAction(orderId, fd)
          setErrors(r.errors || {})
          toast(r.message, r.ok ? 'success' : 'error')
          if (r.ok) { onClose(); router.refresh() }
        })
      }}>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-slate-700">CEP</span>
          <input name="zipcode" value={cep} onChange={(e) => onCep(e.target.value)} inputMode="numeric" placeholder="00000-000" className={`${inputBase} font-mono`} autoFocus />
          {errors.zipcode ? err('zipcode')
            : cepHint && <p className={`mt-1.5 text-xs font-medium ${cepState === 'ok' ? 'text-emerald-600' : cepState === 'notfound' ? 'text-rose-600' : 'text-slate-500'}`}>{cepHint}</p>}
        </label>
        {field('street', 'Rua')}
        <div className="grid grid-cols-2 gap-3">
          {field('number', 'Número')}
          {field('complement', 'Complemento (opcional)')}
        </div>
        {field('district', 'Bairro')}
        <div className="grid grid-cols-[1fr_5rem] gap-3">
          {field('city', 'Cidade')}
          {field('state', 'UF', 'uppercase', 2)}
        </div>
        <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} className={btnSecondary}>Cancelar</button>
          <button type="submit" disabled={pending} className={btnPrimary}>{pending ? 'Salvando…' : 'Salvar endereço'}</button>
        </div>
      </form>
    </Dialog>
  )
}

function SendPreview({ preview }: { preview: SupplierPreview | null }) {
  const row = (k: string, v: string, strong = false) => (
    <div className={`flex justify-between gap-4 ${strong ? 'border-t border-slate-200 pt-1.5 font-semibold text-slate-900' : ''}`}><dt>{k}</dt><dd className="tabular-nums">{v}</dd></div>
  )
  if (!preview || !preview.ok) {
    return (
      <div className="space-y-2">
        {preview && !preview.ok && <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-800 ring-1 ring-amber-200">{preview.error}</p>}
        <p>O pedido será criado no Drop System com o endereço do cliente e o frete deles.</p>
      </div>
    )
  }
  const loss = preview.profitCents < 0
  return (
    <div className="space-y-3">
      <p>O pedido será criado no Drop System com o endereço do cliente. Valores de agora:</p>
      <dl className="space-y-1 rounded-xl bg-slate-50 px-4 py-3 ring-1 ring-slate-200">
        {row(preview.artworkCents ? 'Peças + estampas no fornecedor' : 'Peças no fornecedor', formatCents(preview.itemsCents))}
        {preview.artworkLabel && <p className="text-xs text-slate-500">{preview.artworkLabel}</p>}
        {row(`Frete até o cliente${preview.carrier ? ` (${preview.carrier}${preview.etaDays ? `, ~${preview.etaDays} dias` : ''})` : ''}`, formatCents(preview.shippingCents))}
        {row('Você paga ao Drop System', formatCents(preview.supplierCents), true)}
        {row('O cliente pagou', formatCents(preview.receivedCents))}
        <div className={`flex justify-between gap-4 font-semibold ${loss ? 'text-rose-600' : 'text-emerald-600'}`}><dt>{loss ? 'Prejuízo' : 'Lucro'}</dt><dd className="tabular-nums">{formatCents(Math.abs(preview.profitCents))}</dd></div>
      </dl>
      {loss && <p className="rounded-lg bg-rose-50 px-3 py-2 font-medium text-rose-700 ring-1 ring-rose-200">Este pedido sai no prejuízo: o frete real do Drop System é maior do que o cobrado do cliente.</p>}
      <p>{preview.payWith === 'wallet'
        ? `Seu saldo na carteira do Drop System (${formatCents(preview.walletCents ?? 0)}) cobre: o pedido já sai pago com o saldo.`
        : `Depois aparece o Pix para pagar o fornecedor (vale 10 minutos)${preview.walletCents != null ? `; o saldo da carteira (${formatCents(preview.walletCents)}) não cobre` : ''}.`}</p>
    </div>
  )
}
