'use client'

import { useEffect } from 'react'

/**
 * Avanço de bobina: cupons marcados com data-feed "saem da impressora" (linha a linha) quando entram na tela.
 * Sem JS, sem IntersectionObserver ou com "reduzir movimento", tudo já aparece impresso.
 */
export default function Feed() {
  useEffect(() => {
    if (!('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const root = document.documentElement
    const els = [...document.querySelectorAll<HTMLElement>('[data-feed]')]
    const below = els.filter((el) => el.getBoundingClientRect().top > window.innerHeight * 0.9)
    below.forEach((el) => el.classList.add('bv-armed'))
    root.classList.add('bv-motion')
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue
        e.target.classList.add('bv-fed')
        io.unobserve(e.target)
      }
    }, { rootMargin: '0px 0px -12% 0px' })
    below.forEach((el) => io.observe(el))
    return () => io.disconnect()
  }, [])
  return null
}
