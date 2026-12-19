'use client'

import { useEffect } from 'react'
import { confetti } from './fx'

/** Confete uma única vez por pedido quando o pagamento aparece confirmado (o comprador acabou de pagar). */
export default function PaidCelebration({ orderKey, colors }: { orderKey: string; colors: string[] }) {
  useEffect(() => {
    const key = `bl-festa-${orderKey}`
    try {
      if (localStorage.getItem(key)) return
      localStorage.setItem(key, '1')
    } catch {
      // sem armazenamento: comemora mesmo assim
    }
    const t = setTimeout(() => confetti(colors), 250)
    return () => clearTimeout(t)
  }, [orderKey]) // eslint-disable-line react-hooks/exhaustive-deps
  return null
}
