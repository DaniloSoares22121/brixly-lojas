'use client'
// Efeitos da vitrine sem biblioteca (Web Animations API). Todos respeitam "reduzir movimento" do sistema.

const PULSE = 'bl-carrinho-pulse'

export function reducedMotion(): boolean {
  return typeof window === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** O ícone do carrinho visível (cabeçalho fixo). */
function cartTarget(): Element | null {
  return [...document.querySelectorAll('[data-cart-target]')].find((el) => (el as HTMLElement).offsetParent !== null) ?? null
}

/**
 * A foto do produto "voa" em curva até o carrinho, encolhendo e girando um pouco; o carrinho dá um pulinho ao chegar.
 * Devolve uma promessa que resolve quando termina (ou na hora, sem animação).
 */
export function flyToCart(source: Element | null | undefined): Promise<void> {
  const target = cartTarget()
  const img = source instanceof HTMLImageElement ? source : source?.querySelector('img')
  if (!img || !target || reducedMotion()) { pulseCart(); return Promise.resolve() }
  const a = img.getBoundingClientRect()
  const b = target.getBoundingClientRect()
  if (!a.width || !a.height) { pulseCart(); return Promise.resolve() }
  const size = Math.min(a.width, a.height, 220)
  const ghost = img.cloneNode() as HTMLImageElement
  ghost.removeAttribute('srcset')
  ghost.src = img.currentSrc || img.src
  Object.assign(ghost.style, {
    position: 'fixed', left: `${a.left + (a.width - size) / 2}px`, top: `${a.top + (a.height - size) / 2}px`, width: `${size}px`, height: `${size}px`,
    objectFit: 'contain', zIndex: '9999', pointerEvents: 'none', borderRadius: '16px', background: '#fff',
    boxShadow: '0 18px 40px -12px rgba(0,0,0,.35)', willChange: 'transform, opacity',
  } as CSSStyleDeclaration)
  ghost.alt = ''
  document.body.appendChild(ghost)
  const dx = b.left + b.width / 2 - (a.left + a.width / 2)
  const dy = b.top + b.height / 2 - (a.top + a.height / 2)
  const end = 28 / size
  const anim = ghost.animate([
    { transform: 'translate(0,0) scale(1) rotate(0deg)', opacity: 1 },
    { transform: `translate(${dx * 0.35}px, ${dy * 0.35 - 90}px) scale(${0.55 + end / 2}) rotate(-8deg)`, opacity: 1, offset: 0.45 },
    { transform: `translate(${dx}px, ${dy}px) scale(${end}) rotate(12deg)`, opacity: 0.35 },
  ], { duration: 720, easing: 'cubic-bezier(.5,.05,.4,1)' })
  return anim.finished.catch(() => undefined).then(() => { ghost.remove(); pulseCart() })
}

/** Faz o carrinho do cabeçalho pular (ouvido pelo StoreHeader). */
export function pulseCart() {
  window.dispatchEvent(new Event(PULSE))
}

export function onCartPulse(fn: () => void) {
  window.addEventListener(PULSE, fn)
  return () => window.removeEventListener(PULSE, fn)
}

/** Chuva de confete (pagamento confirmado). Canvas temporário, some sozinho. */
export function confetti(colors: string[] = ['#6366f1', '#ec4899', '#f59e0b', '#10b981', '#06b6d4']) {
  if (reducedMotion()) return
  const canvas = document.createElement('canvas')
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const w = window.innerWidth, h = window.innerHeight
  canvas.width = w * dpr; canvas.height = h * dpr
  Object.assign(canvas.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: '9999' } as CSSStyleDeclaration)
  canvas.setAttribute('aria-hidden', 'true')
  document.body.appendChild(canvas)
  const ctx = canvas.getContext('2d')
  if (!ctx) { canvas.remove(); return }
  ctx.scale(dpr, dpr)
  const parts = Array.from({ length: 160 }, (_, i) => {
    const fromLeft = i % 2 === 0
    return {
      x: fromLeft ? -10 : w + 10, y: h * 0.65, vx: (fromLeft ? 1 : -1) * (6 + Math.random() * 9), vy: -(10 + Math.random() * 12),
      s: 6 + Math.random() * 6, r: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.35, c: colors[i % colors.length], shape: i % 3,
    }
  })
  const t0 = performance.now()
  const frame = (t: number) => {
    const k = (t - t0) / 1000
    ctx.clearRect(0, 0, w, h)
    for (const p of parts) {
      p.vy += 0.42; p.vx *= 0.985; p.vy *= 0.985; p.x += p.vx; p.y += p.vy; p.r += p.vr
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.globalAlpha = Math.max(0, 1 - Math.max(0, k - 2.2) / 0.8); ctx.fillStyle = p.c
      if (p.shape === 0) ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2)
      else if (p.shape === 1) { ctx.beginPath(); ctx.arc(0, 0, p.s / 3, 0, Math.PI * 2); ctx.fill() }
      else { ctx.beginPath(); ctx.moveTo(0, -p.s / 2); ctx.lineTo(p.s / 2, p.s / 2); ctx.lineTo(-p.s / 2, p.s / 2); ctx.fill() }
      ctx.restore()
    }
    if (k < 3) requestAnimationFrame(frame)
    else canvas.remove()
  }
  requestAnimationFrame(frame)
}
