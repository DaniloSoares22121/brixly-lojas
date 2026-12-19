// Regras de exibição das cobranças (puras, testáveis).

export type ChargeView = 'PAGO' | 'PENDENTE' | 'VENCIDO' | 'SEM_COBRANCA' | 'ESTORNADO' | 'CANCELADO'

/** Situação de uma cobrança para a tela. today = "AAAA-MM-DD" (Brasília). */
export function chargeView(c: { status: string; dueDate: Date } | null | undefined, today: string): ChargeView {
  if (!c) return 'SEM_COBRANCA'
  switch (c.status) {
    case 'PAID': return 'PAGO'
    case 'OVERDUE': return 'VENCIDO'
    case 'REFUNDED': return 'ESTORNADO'
    case 'CANCELLED': return 'CANCELADO'
    default: return c.dueDate.toISOString().slice(0, 10) < today ? 'VENCIDO' : 'PENDENTE'
  }
}

export const CHARGE_LABEL: Record<ChargeView, string> = {
  PAGO: 'Pago', PENDENTE: 'Pendente', VENCIDO: 'Vencido', SEM_COBRANCA: 'Sem cobrança', ESTORNADO: 'Estornado', CANCELADO: 'Cancelado',
}

export const CHARGE_TONE = {
  PAGO: 'green', PENDENTE: 'amber', VENCIDO: 'red', SEM_COBRANCA: 'slate', ESTORNADO: 'violet', CANCELADO: 'slate',
} as const

export const PIX_AUTH_LABEL: Record<string, string> = {
  CREATED: 'Aguardando autorização', ACTIVE: 'Autorizado', CANCELLED: 'Cancelado', REFUSED: 'Recusado', EXPIRED: 'Expirado',
}
