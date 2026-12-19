'use client'

import Link from 'next/link'
import { useState, useTransition } from 'react'
import FilterBar from '@/components/admin/FilterBar'
import { ActionsMenu, CopyButton, Dialog, useToast } from '@/components/ui/client'
import { Avatar, Badge, Card, EmptyState, StatCard, btnPrimary, btnSecondary } from '@/components/ui'
import { IconAlert, IconCash, IconExternal, IconHourglass, IconPix, IconRefresh, IconSettings, IconTrendUp, IconWallet, IconWhatsapp, IconPlus } from '@/components/icons'
import { CHARGE_LABEL, CHARGE_TONE, PIX_AUTH_LABEL, type ChargeView } from '@/lib/charges'
import { formatCents, formatDate, formatDateOnly, shortMonth, waLink } from '@/lib/format'
import { syncBillingAction } from './actions'

export interface FinanceRow {
  id: string
  name: string
  whatsapp: string
  clientStatus: 'ACTIVE' | 'BLOCKED'
  feeCents: number
  view: ChargeView
  amountCents: number
  dueDate: string
  paidAt: string | null
  invoiceUrl: string | null
  pixPayload: string | null
  pixQrImage: string | null
  linkDue: string | null
  hasSubscription: boolean
  billingMode: 'PIX_AUTOMATICO' | 'ASSINATURA_PIX' | null
  pixAuthorizationStatus: string | null
  billingError: string | null
  overdueCount: number
}

export default function FinanceView({ rows, total, counts, filters, month, summary, asaas }: {
  rows: FinanceRow[]
  total: number
  counts: Record<string, number>
  filters: { q: string; situacao: string }
  month: string
  summary: { mrr: number; activeCount: number; received: number; receivedCount: number; open: number; openCount: number; overdue: number; defaulters: number }
  asaas: { configured: boolean; env: 'SANDBOX' | 'PRODUCTION' }
}) {
  const toast = useToast()
  const [busy, setBusy] = useState<string | null>(null)
  const [, start] = useTransition()
  const [pix, setPix] = useState<FinanceRow | null>(null)

  function sync(r: FinanceRow) {
    setBusy(r.id)
    start(async () => {
      const res = await syncBillingAction(r.id)
      toast(res.message, res.ok ? 'success' : 'error')
      setBusy(null)
    })
  }

  return (
    <div className="space-y-6 subir">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="sr-only">Financeiro</h2>
          <p className="text-sm text-slate-500">Mensalidades de {shortMonth(month)} · cobradas via Pix pelo Asaas</p>
        </div>
        {asaas.configured && (
          <Badge tone={asaas.env === 'PRODUCTION' ? 'green' : 'amber'}>Asaas {asaas.env === 'PRODUCTION' ? 'produção' : 'sandbox'}</Badge>
        )}
      </div>

      {!asaas.configured && (
        <div className="flex flex-col gap-3 rounded-2xl bg-gradient-to-r from-indigo-50 to-fuchsia-50 p-5 ring-1 ring-indigo-100 sm:flex-row sm:items-center">
          <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-white text-indigo-600 shadow-sm ring-1 ring-indigo-100"><IconSettings className="size-5" /></div>
          <div className="flex-1">
            <p className="font-semibold text-slate-900">Conecte sua conta do Asaas</p>
            <p className="text-sm text-slate-600">Cole a chave da API em Configurações para gerar as mensalidades por Pix Automático e acompanhar os pagamentos aqui.</p>
          </div>
          <Link href="/admin/configuracoes" className={btnPrimary}>Configurar Asaas</Link>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="MRR" value={formatCents(summary.mrr)} hint={`${summary.activeCount} ${summary.activeCount === 1 ? 'cliente ativo' : 'clientes ativos'}`} icon={<IconTrendUp className="size-5" />} tone="indigo" />
        <StatCard label="Recebido no mês" value={formatCents(summary.received)} hint={`${summary.receivedCount} ${summary.receivedCount === 1 ? 'pagamento' : 'pagamentos'}`} icon={<IconCash className="size-5" />} tone="emerald" />
        <StatCard label="Em aberto" value={formatCents(summary.open)} hint={`${summary.openCount} a vencer`} icon={<IconHourglass className="size-5" />} tone="amber" />
        <StatCard label="Vencido" value={formatCents(summary.overdue)} hint={`${summary.defaulters} ${summary.defaulters === 1 ? 'inadimplente' : 'inadimplentes'}`} icon={<IconAlert className="size-5" />} tone="rose" />
      </div>

      <FilterBar placeholder="Buscar cliente" q={filters.q}
        tabs={{ name: 'situacao', value: filters.situacao, options: [
          { value: '', label: 'Todos', count: total },
          { value: 'PAGO', label: 'Pagos', count: counts.PAGO || 0 },
          { value: 'PENDENTE', label: 'Pendentes', count: counts.PENDENTE || 0 },
          { value: 'VENCIDO', label: 'Vencidos', count: counts.VENCIDO || 0 },
          { value: 'SEM_COBRANCA', label: 'Sem cobrança', count: counts.SEM_COBRANCA || 0 },
        ] }} />

      <Card className="overflow-hidden">
        {rows.length === 0 ? (
          total === 0 ? (
            <EmptyState icon={<IconWallet className="size-6" />} title="Nenhuma mensalidade ainda" text="Quando você cadastrar clientes, as mensalidades deles aparecem aqui: quem pagou, quem está pendente e quem venceu."
              action={<Link href="/admin/clientes" className={btnPrimary}><IconPlus className="size-4" /> Cadastrar cliente</Link>} />
          ) : (
            <EmptyState icon={<IconWallet className="size-6" />} title="Nada por aqui" text="Nenhum cliente nesta situação. Ótimo sinal se o filtro é “Vencidos”!" />
          )
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/60 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <th scope="col" className="px-5 py-3">Cliente</th>
                  <th scope="col" className="px-4 py-3">Situação</th>
                  <th scope="col" className="px-4 py-3 text-right">Valor</th>
                  <th scope="col" className="px-4 py-3">Vencimento</th>
                  <th scope="col" className="px-4 py-3">Pago em</th>
                  <th scope="col" className="px-4 py-3">Cobrança</th>
                  <th scope="col" className="w-14 px-3 py-3"><span className="sr-only">Ações</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr key={r.id} className="transition hover:bg-slate-50/70">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-3">
                        <Avatar name={r.name} size="sm" />
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-slate-900">{r.name}{r.clientStatus === 'BLOCKED' && <span className="ml-2 align-middle text-xs font-medium text-rose-600">bloqueado</span>}</p>
                          <p className="truncate text-xs text-slate-500">
                            {r.billingMode === 'PIX_AUTOMATICO' ? (
                              <>Pix Automático · {PIX_AUTH_LABEL[r.pixAuthorizationStatus || ''] || '—'}</>
                            ) : r.billingMode === 'ASSINATURA_PIX' ? 'Assinatura Pix mensal' : r.hasSubscription ? 'Assinatura no Asaas' : 'Sem assinatura no Asaas'}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex flex-col items-start gap-1">
                        <Badge tone={CHARGE_TONE[r.view]}>{CHARGE_LABEL[r.view]}</Badge>
                        {r.overdueCount > 0 && r.view !== 'VENCIDO' && <span className="text-xs font-medium text-rose-600">{r.overdueCount} vencida(s) antes</span>}
                        {r.billingError && <span className="max-w-56 truncate text-xs text-rose-600" title={r.billingError}>⚠ {r.billingError}</span>}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-right font-semibold tabular-nums text-slate-900">{formatCents(r.amountCents)}</td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-slate-600">{formatDateOnly(new Date(r.dueDate))}</td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-slate-600">{r.paidAt ? formatDate(new Date(r.paidAt)) : '—'}</td>
                    <td className="whitespace-nowrap px-4 py-3.5">
                      {r.invoiceUrl ? (
                        <a href={r.invoiceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-indigo-600 hover:text-indigo-800">
                          Ver fatura <IconExternal className="size-3.5" />
                        </a>
                      ) : <span className="text-slate-400">—</span>}
                    </td>
                    <td className="px-3 py-3.5 text-right">
                      {busy === r.id ? (
                        <span className="inline-grid size-9 place-items-center"><span className="size-4 animate-spin rounded-full border-2 border-indigo-200 border-t-indigo-600" aria-label="Processando" /></span>
                      ) : (
                        <ActionsMenu label={`Cobrança de ${r.name}`} items={[
                          r.hasSubscription
                            ? { label: 'Sincronizar com o Asaas', icon: <IconRefresh className="size-4" />, onSelect: () => sync(r), disabled: !asaas.configured }
                            : { label: 'Gerar cobrança', icon: <IconPlus className="size-4" />, onSelect: () => sync(r), disabled: !asaas.configured },
                          { label: 'Pix e reenviar no WhatsApp', icon: <IconWhatsapp className="size-4" />, onSelect: () => setPix(r), disabled: !r.pixPayload && !r.invoiceUrl },
                        ]} />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {pix && <PixDialog row={pix} onClose={() => setPix(null)} />}
    </div>
  )
}

function PixDialog({ row, onClose }: { row: FinanceRow; onClose: () => void }) {
  const first = row.name.split(' ')[0]
  const auto = row.billingMode === 'PIX_AUTOMATICO' && row.pixAuthorizationStatus !== 'ACTIVE'
  const due = row.linkDue ? formatDateOnly(new Date(row.linkDue)) : formatDateOnly(new Date(row.dueDate))
  const msg = [
    `Olá, ${first}! Aqui está a mensalidade da Brixly Lojas (${formatCents(row.amountCents)}, vencimento ${due}).`,
    auto ? 'Pagando este Pix você já autoriza o Pix Automático: os próximos meses são debitados sozinhos, sem precisar fazer nada.' : '',
    row.pixPayload ? `Pix copia e cola:\n${row.pixPayload}` : '',
    row.invoiceUrl ? `Ou pague pelo link: ${row.invoiceUrl}` : '',
  ].filter(Boolean).join('\n\n')

  return (
    <Dialog open onClose={onClose} title={`Pix de ${row.name}`} wide>
      {auto && (
        <p className="mb-4 flex items-start gap-2 rounded-xl bg-indigo-50 px-3.5 py-2.5 text-sm text-indigo-800 ring-1 ring-indigo-100">
          <IconPix className="mt-0.5 size-4 shrink-0" />
          Este QR também autoriza o Pix Automático. Depois de pago, as próximas mensalidades são debitadas automaticamente.
        </p>
      )}
      <div className="grid gap-5 sm:grid-cols-[180px_1fr]">
        <div className="grid place-items-center rounded-2xl bg-white p-3 ring-1 ring-slate-200">
          {row.pixQrImage ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`data:image/png;base64,${row.pixQrImage}`} alt="QR Code Pix da mensalidade" className="size-40" />
          ) : (
            <div className="grid size-40 place-items-center text-center text-xs text-slate-400">QR indisponível — use o link da fatura</div>
          )}
        </div>
        <div className="min-w-0 space-y-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Valor · vencimento</p>
            <p className="text-lg font-bold text-slate-900">{formatCents(row.amountCents)} <span className="text-sm font-medium text-slate-500">· {due}</span></p>
          </div>
          {row.pixPayload && (
            <div>
              <p className="mb-1 text-xs font-medium uppercase tracking-wide text-slate-500">Pix copia e cola</p>
              <p className="max-h-20 overflow-y-auto break-all rounded-lg bg-slate-50 p-2.5 font-mono text-[11px] leading-relaxed text-slate-700 ring-1 ring-slate-200">{row.pixPayload}</p>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {row.pixPayload && <CopyButton value={row.pixPayload} label="Copiar Pix" />}
            {row.invoiceUrl && <a href={row.invoiceUrl} target="_blank" rel="noopener noreferrer" className={btnSecondary}><IconExternal className="size-4" /> Fatura</a>}
          </div>
        </div>
      </div>
      <a href={waLink(row.whatsapp, msg)} target="_blank" rel="noopener noreferrer"
        className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-emerald-600/20 transition hover:bg-emerald-500">
        <IconWhatsapp className="size-5" /> Enviar pelo WhatsApp
      </a>
    </Dialog>
  )
}
