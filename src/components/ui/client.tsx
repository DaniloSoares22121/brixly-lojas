'use client'

import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { IconCheck, IconCopy, IconDots, IconX, IconAlert } from '@/components/icons'
import { btnDanger, btnPrimary, btnSecondary } from './index'

// ---------- foco preso dentro do diálogo ----------
function useDialog(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const prev = document.activeElement as HTMLElement | null
    const node = ref.current
    const first = node?.querySelector<HTMLElement>('[autofocus], input:not([type=hidden]), select, textarea, button')
    first?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
      if (e.key === 'Tab' && node) {
        const f = Array.from(node.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), select, textarea, [tabindex]:not([tabindex="-1"])'))
        if (!f.length) return
        const a = f[0], z = f[f.length - 1]
        if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus() }
        else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus() }
      }
    }
    document.addEventListener('keydown', onKey)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
      prev?.focus?.()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])
  return ref
}

function Portal({ children }: { children: React.ReactNode }) {
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  return mounted ? createPortal(children, document.body) : null
}

/** Modal em tela cheia (formulários grandes). */
export function FullScreenModal({ open, onClose, title, subtitle, children, footer }: {
  open: boolean; onClose: () => void; title: string; subtitle?: string; children: React.ReactNode; footer?: React.ReactNode
}) {
  const ref = useDialog(open, onClose)
  const id = useId()
  if (!open) return null
  return (
    <Portal>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={id} className="modal-in fixed inset-0 z-50 flex flex-col bg-slate-50">
        <div className="h-1 w-full bg-gradient-to-r from-indigo-500 via-violet-500 to-fuchsia-500" aria-hidden />
        <header className="border-b border-slate-200 bg-white">
          <div className="mx-auto flex max-w-4xl items-center gap-4 px-4 py-4 sm:px-6">
            <div className="min-w-0 flex-1">
              <h2 id={id} className="truncate text-xl font-bold tracking-tight text-slate-900">{title}</h2>
              {subtitle && <p className="mt-0.5 truncate text-sm text-slate-500">{subtitle}</p>}
            </div>
            <button type="button" onClick={onClose} className="grid size-10 place-items-center rounded-xl text-slate-500 transition hover:bg-slate-100 hover:text-slate-800" aria-label="Fechar">
              <IconX />
            </button>
          </div>
        </header>
        <div className="flex-1 overflow-y-auto">
          <div className="mx-auto max-w-4xl px-4 py-6 sm:px-6 sm:py-8">{children}</div>
        </div>
        {footer && (
          <footer className="border-t border-slate-200 bg-white/95 backdrop-blur">
            <div className="mx-auto flex max-w-4xl flex-col-reverse gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-end sm:px-6">{footer}</div>
          </footer>
        )}
      </div>
    </Portal>
  )
}

/** Diálogo pequeno centralizado. */
export function Dialog({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode; wide?: boolean }) {
  const ref = useDialog(open, onClose)
  const id = useId()
  if (!open) return null
  return (
    <Portal>
      <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4">
        <div className="fade-in absolute inset-0 bg-black/40 backdrop-blur-md" onClick={onClose} aria-hidden />
        <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={id}
          className={`modal-in relative max-h-[92vh] w-full overflow-y-auto rounded-t-2xl bg-white p-6 shadow-2xl ring-1 ring-slate-200 sm:rounded-2xl ${wide ? 'sm:max-w-xl' : 'sm:max-w-md'}`}>
          <div className="flex items-start justify-between gap-4">
            <h2 id={id} className="text-lg font-bold tracking-tight text-slate-900">{title}</h2>
            <button type="button" onClick={onClose} className="-mr-2 -mt-1 grid size-9 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Fechar">
              <IconX className="size-5" />
            </button>
          </div>
          <div className="mt-3">{children}</div>
        </div>
      </div>
    </Portal>
  )
}

export function ConfirmDialog({ open, onClose, onConfirm, title, text, confirmLabel, danger, pending }: {
  open: boolean; onClose: () => void; onConfirm: () => void; title: string; text: React.ReactNode; confirmLabel: string; danger?: boolean; pending?: boolean
}) {
  return (
    <Dialog open={open} onClose={onClose} title={title}>
      <div className="flex gap-4">
        <div className={`grid size-11 shrink-0 place-items-center rounded-full ${danger ? 'bg-rose-50 text-rose-600' : 'bg-indigo-50 text-indigo-600'}`}>
          <IconAlert className="size-5" />
        </div>
        <div className="text-sm leading-relaxed text-slate-600">{text}</div>
      </div>
      <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" onClick={onClose} className={btnSecondary}>Cancelar</button>
        <button type="button" onClick={onConfirm} disabled={pending} className={danger ? btnDanger : btnPrimary} autoFocus>
          {pending ? 'Aguarde…' : confirmLabel}
        </button>
      </div>
    </Dialog>
  )
}

/** Menu de "3 pontinhos" acessível (setas, Esc, clique fora). */
export function ActionsMenu({ label, items }: {
  label: string
  items: { label: string; icon?: React.ReactNode; onSelect: () => void; danger?: boolean; disabled?: boolean }[]
}) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ top: number; left: number; up: boolean } | null>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)

  const place = useCallback(() => {
    const r = btn.current?.getBoundingClientRect()
    if (!r) return
    const up = window.innerHeight - r.bottom < 220
    setPos({ top: up ? r.top - 8 : r.bottom + 8, left: Math.max(8, r.right - 224), up })
  }, [])

  useEffect(() => {
    if (!open) return
    place()
    const close = (e: Event) => {
      if (e.type === 'mousedown' && (menu.current?.contains(e.target as Node) || btn.current?.contains(e.target as Node))) return
      setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      const els = Array.from(menu.current?.querySelectorAll<HTMLElement>('[role=menuitem]:not([disabled])') || [])
      const i = els.indexOf(document.activeElement as HTMLElement)
      if (e.key === 'Escape') { setOpen(false); btn.current?.focus() }
      else if (e.key === 'ArrowDown') { e.preventDefault(); els[(i + 1) % els.length]?.focus() }
      else if (e.key === 'ArrowUp') { e.preventDefault(); els[(i - 1 + els.length) % els.length]?.focus() }
      else if (e.key === 'Tab') setOpen(false)
    }
    document.addEventListener('mousedown', close)
    // Rolar a página reposiciona o menu (fechar no scroll fazia o menu sumir no celular).
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', close)
    document.addEventListener('keydown', onKey)
    requestAnimationFrame(() => menu.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus())
    return () => {
      document.removeEventListener('mousedown', close)
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', close)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, place])

  return (
    <>
      <button ref={btn} type="button" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open} aria-label={label}
        className="grid size-9 place-items-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500">
        <IconDots className="size-5" />
      </button>
      {open && pos && (
        <Portal>
          <div ref={menu} role="menu" aria-label={label}
            style={{ top: pos.top, left: pos.left, transform: pos.up ? 'translateY(-100%)' : undefined }}
            className="fade-in fixed z-50 w-56 rounded-xl bg-white p-1.5 shadow-xl ring-1 ring-slate-200">
            {items.map((it) => (
              <button key={it.label} role="menuitem" type="button" disabled={it.disabled}
                onClick={() => { setOpen(false); it.onSelect() }}
                className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium outline-none transition disabled:opacity-40 ${it.danger ? 'text-rose-600 hover:bg-rose-50 focus:bg-rose-50' : 'text-slate-700 hover:bg-slate-100 focus:bg-slate-100'}`}>
                {it.icon && <span className={it.danger ? 'text-rose-500' : 'text-slate-400'}>{it.icon}</span>}
                {it.label}
              </button>
            ))}
          </div>
        </Portal>
      )}
    </>
  )
}

// ---------- Avisos (toast) ----------
type Toast = { id: number; text: string; tone: 'success' | 'error' | 'info' }
const ToastCtx = createContext<(text: string, tone?: Toast['tone']) => void>(() => {})
export const useToast = () => useContext(ToastCtx)

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const push = useCallback((text: string, tone: Toast['tone'] = 'success') => {
    const id = Date.now() + Math.random()
    setToasts((t) => [...t, { id, text, tone }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === 'error' ? 7000 : 4500)
  }, [])
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[60] flex flex-col items-center gap-2 px-4 sm:bottom-6 sm:items-end sm:px-6" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} role="status"
            className={`modal-in pointer-events-auto flex max-w-md items-start gap-3 rounded-xl px-4 py-3 text-sm font-medium shadow-xl ring-1 ${
              t.tone === 'error' ? 'bg-rose-600 text-white ring-rose-700' : t.tone === 'info' ? 'bg-gray-900 text-white ring-gray-800' : 'bg-emerald-600 text-white ring-emerald-700'
            }`}>
            {t.tone === 'error' ? <IconAlert className="mt-0.5 size-4 shrink-0" /> : <IconCheck className="mt-0.5 size-4 shrink-0" />}
            {t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  )
}

export function CopyButton({ value, label = 'Copiar', className }: { value: string; label?: string; className?: string }) {
  const [done, setDone] = useState(false)
  return (
    <button type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value)
        } catch {
          const ta = document.createElement('textarea')
          ta.value = value
          document.body.appendChild(ta)
          ta.select()
          document.execCommand('copy')
          ta.remove()
        }
        setDone(true)
        setTimeout(() => setDone(false), 1800)
      }}
      className={className || btnSecondary}>
      {done ? <IconCheck className="size-4 text-emerald-600" /> : <IconCopy className="size-4" />}
      <span aria-live="polite">{done ? 'Copiado!' : label}</span>
    </button>
  )
}

/** Painel lateral (detalhes sem sair da lista). No celular ocupa a tela toda. */
export function Drawer({ open, onClose, title, subtitle, children, footer }: {
  open: boolean; onClose: () => void; title: string; subtitle?: string; children: React.ReactNode; footer?: React.ReactNode
}) {
  const ref = useDialog(open, onClose)
  const id = useId()
  if (!open) return null
  return (
    <Portal>
      <div className="fixed inset-0 z-50 flex justify-end">
        <div className="fade-in absolute inset-0 bg-gray-950/50 backdrop-blur-sm" onClick={onClose} aria-hidden />
        <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={id} className="drawer-in relative flex h-full w-full max-w-lg flex-col bg-white shadow-2xl">
          <header className="flex items-start gap-4 border-b border-slate-200 px-5 py-4">
            <div className="min-w-0 flex-1">
              <h2 id={id} className="truncate text-lg font-bold tracking-tight text-slate-900">{title}</h2>
              {subtitle && <p className="mt-0.5 truncate text-sm text-slate-500">{subtitle}</p>}
            </div>
            <button type="button" onClick={onClose} className="grid size-9 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Fechar">
              <IconX className="size-5" />
            </button>
          </header>
          <div className="flex-1 overflow-y-auto px-5 py-5">{children}</div>
          {footer && <footer className="flex flex-col-reverse gap-2 border-t border-slate-200 px-5 py-4 sm:flex-row sm:justify-end">{footer}</footer>}
        </div>
      </div>
    </Portal>
  )
}

/** Interruptor acessível (role=switch). */
export function Toggle({ checked, onChange, label, disabled, name }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean; name?: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 disabled:opacity-50 ${checked ? 'bg-gradient-to-r from-indigo-600 to-fuchsia-600' : 'bg-slate-200'}`}>
      {name && <input type="hidden" name={name} value={checked ? '1' : '0'} />}
      <span className={`inline-block size-5 rounded-full bg-white shadow transition ${checked ? 'translate-x-5' : 'translate-x-0.5'}`} />
    </button>
  )
}

/**
 * Formulário em diálogo central (parte da tela), fundo escurecido e desfocado, corpo com rolagem própria.
 * Esc / clique fora fecham; com alterações não salvas pede confirmação antes.
 */
export function FormDialog({ open, onClose, title, subtitle, children, footer, dirty }: {
  open: boolean; onClose: () => void; title: string; subtitle?: string; children: React.ReactNode; footer?: React.ReactNode; dirty?: boolean
}) {
  const tryClose = () => { if (!dirty || window.confirm('Descartar as alterações?')) onClose() }
  const ref = useDialog(open, tryClose)
  const id = useId()
  if (!open) return null
  return (
    <Portal>
      <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6">
        <div className="fade-in absolute inset-0 bg-black/40 backdrop-blur-md" onClick={tryClose} aria-hidden />
        <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={id}
          className="modal-in relative flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl ring-1 ring-slate-200 sm:max-w-2xl sm:rounded-2xl">
          <div className="h-1 w-full shrink-0 bg-gradient-to-r from-indigo-500 via-violet-500 to-fuchsia-500" aria-hidden />
          <header className="flex shrink-0 items-start gap-4 border-b border-slate-100 px-6 py-4">
            <div className="min-w-0 flex-1">
              <h2 id={id} className="truncate text-lg font-bold tracking-tight text-slate-900">{title}</h2>
              {subtitle && <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>}
            </div>
            <button type="button" onClick={tryClose} className="-mr-2 grid size-9 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800" aria-label="Fechar"><IconX className="size-5" /></button>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">{children}</div>
          {footer && <footer className="flex shrink-0 flex-col-reverse gap-2 border-t border-slate-100 bg-slate-50/60 px-6 py-4 sm:flex-row sm:justify-end">{footer}</footer>}
        </div>
      </div>
    </Portal>
  )
}
