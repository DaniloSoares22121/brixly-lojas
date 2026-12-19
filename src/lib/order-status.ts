// Situação do pedido para a tela (pura). Pagamento e entrega são separados no banco e combinados aqui.

export type Stage = 'AGUARDANDO_PAGAMENTO' | 'PAGO' | 'NO_FORNECEDOR' | 'ENVIADO' | 'ENTREGUE' | 'CANCELADO' | 'ESTORNADO'
export type ToneName = 'green' | 'red' | 'amber' | 'slate' | 'indigo' | 'violet'

export const STAGE_LABEL: Record<Stage, string> = {
  AGUARDANDO_PAGAMENTO: 'Aguardando pagamento',
  PAGO: 'Pago',
  NO_FORNECEDOR: 'Enviado ao fornecedor',
  ENVIADO: 'Enviado',
  ENTREGUE: 'Entregue',
  CANCELADO: 'Cancelado',
  ESTORNADO: 'Estornado',
}
export const STAGE_TONE: Record<Stage, ToneName> = {
  AGUARDANDO_PAGAMENTO: 'amber', PAGO: 'indigo', NO_FORNECEDOR: 'violet', ENVIADO: 'indigo', ENTREGUE: 'green', CANCELADO: 'slate', ESTORNADO: 'red',
}
export const STAGES_FLOW: Stage[] = ['AGUARDANDO_PAGAMENTO', 'PAGO', 'NO_FORNECEDOR', 'ENVIADO', 'ENTREGUE']

export function orderStage(o: { status: string; fulfillmentStatus: string }): Stage {
  if (o.status === 'CANCELLED') return 'CANCELADO'
  if (o.status === 'REFUNDED') return 'ESTORNADO'
  if (o.status === 'PENDING') return 'AGUARDANDO_PAGAMENTO'
  switch (o.fulfillmentStatus) {
    case 'SENT_TO_SUPPLIER': return 'NO_FORNECEDOR'
    case 'SHIPPED': return 'ENVIADO'
    case 'DELIVERED': return 'ENTREGUE'
    default: return 'PAGO'
  }
}

/** Filtro da lista de pedidos (situação) → where do Prisma. */
export function stageWhere(stage: string): Record<string, unknown> | null {
  switch (stage) {
    case 'AGUARDANDO_PAGAMENTO': return { status: 'PENDING' }
    case 'PAGO': return { status: 'PAID', fulfillmentStatus: 'PENDING' }
    case 'NO_FORNECEDOR': return { status: 'PAID', fulfillmentStatus: 'SENT_TO_SUPPLIER' }
    case 'ENVIADO': return { status: 'PAID', fulfillmentStatus: 'SHIPPED' }
    case 'ENTREGUE': return { status: 'PAID', fulfillmentStatus: 'DELIVERED' }
    case 'CANCELADO': return { status: 'CANCELLED' }
    case 'ESTORNADO': return { status: 'REFUNDED' }
    default: return null
  }
}

export const PAYMENT_LABEL: Record<string, string> = { PENDING: 'Pendente', PAID: 'Pago', REFUNDED: 'Estornado', CANCELLED: 'Cancelado' }
export const PAYMENT_TONE: Record<string, ToneName> = { PENDING: 'amber', PAID: 'green', REFUNDED: 'red', CANCELLED: 'slate' }

export const METHOD_LABEL: Record<string, string> = { pix: 'Pix', credit_card: 'Cartão de crédito', debit_card: 'Cartão de débito', boleto: 'Boleto', account_money: 'Saldo Mercado Pago' }
export function methodLabel(m: string | null | undefined) {
  if (!m) return 'Não informado'
  return METHOD_LABEL[m] || m
}

export function orderNo(n: number | null | undefined, id: string) {
  return n ? `#${n}` : `#${id.slice(-6).toUpperCase()}`
}
