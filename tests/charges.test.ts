import { describe, expect, it } from 'vitest'
import { chargeView } from '@/lib/charges'

const d = (s: string) => new Date(`${s}T00:00:00Z`)

describe('situação da cobrança', () => {
  it('classifica', () => {
    expect(chargeView(null, '2026-12-02')).toBe('SEM_COBRANCA')
    expect(chargeView({ status: 'PAID', dueDate: d('2026-12-01') }, '2026-12-02')).toBe('PAGO')
    expect(chargeView({ status: 'PENDING', dueDate: d('2026-12-10') }, '2026-12-02')).toBe('PENDENTE')
    expect(chargeView({ status: 'PENDING', dueDate: d('2026-12-02') }, '2026-12-02')).toBe('PENDENTE')
    expect(chargeView({ status: 'PENDING', dueDate: d('2026-12-01') }, '2026-12-02')).toBe('VENCIDO')
    expect(chargeView({ status: 'OVERDUE', dueDate: d('2026-12-01') }, '2026-12-02')).toBe('VENCIDO')
    expect(chargeView({ status: 'REFUNDED', dueDate: d('2026-12-01') }, '2026-12-02')).toBe('ESTORNADO')
  })
})
