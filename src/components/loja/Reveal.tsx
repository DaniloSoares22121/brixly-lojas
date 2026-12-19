'use client'

import { useEffect, useRef, useState } from 'react'

/**
 * Mostra o bloco subindo suavemente quando ele entra na tela (filhos em cascata com .reveal-stagger).
 * Sem JavaScript, ou com "reduzir movimento", aparece normal. O que já está na tela ao carregar não anima (sem piscar).
 */
export default function Reveal({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<'idle' | 'armed' | 'in'>('idle')
  useEffect(() => {
    const el = ref.current
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) return
    if (el.getBoundingClientRect().top < window.innerHeight * 0.92) return
    setState('armed')
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { setState('in'); io.disconnect() }
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return <div ref={ref} className={`${state === 'idle' ? '' : `reveal ${state === 'in' ? 'is-in' : ''}`} ${className}`.trim()}>{children}</div>
}
