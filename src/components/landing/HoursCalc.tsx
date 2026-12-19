'use client'

import { useId, useState } from 'react'
import { monthlyHours } from '@/lib/landing'

/** "Quantos pedidos por dia?" → horas por mês digitando pedido. A pessoa calcula a própria dor. */
export default function HoursCalc({ minutesPerOrder }: { minutesPerOrder: number }) {
  const [orders, setOrders] = useState(15)
  const id = useId()
  const hours = monthlyHours(orders, minutesPerOrder)
  const days = Math.floor(hours / 8)
  return (
    <div className="bv-calc">
      <label htmlFor={id} className="bv-calc-q">Quantos pedidos você faz por dia?</label>
      <div className="bv-calc-row">
        <input id={id} type="range" min={1} max={100} value={orders} onChange={(e) => setOrders(Number(e.target.value))}
          aria-valuetext={`${orders} pedidos por dia`} />
        <output htmlFor={id} className="bv-calc-n">{orders}</output>
      </div>
      <p className="bv-calc-out" aria-live="polite">
        <strong>{hours} h</strong> por mês copiando pedido.
        {days >= 1 && <> São <strong>{days} {days === 1 ? 'dia' : 'dias'}</strong> de trabalho de 8 horas.</>}
      </p>
      <p className="bv-calc-note">Estimativa: {minutesPerOrder} min por pedido digitado à mão, 30 dias por mês.</p>
    </div>
  )
}
