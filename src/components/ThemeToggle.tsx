'use client'

import { useEffect, useState } from 'react'

import { THEME_COOKIE, type Theme } from '@/lib/theme'

function apply(t: Theme) {
  const dark = t === 'dark' || (t === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.classList.toggle('dark', dark)
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light'
}

function readCookie(): Theme {
  const m = document.cookie.match(new RegExp(`(?:^|; )${THEME_COOKIE}=(light|dark|system)`))
  return (m?.[1] as Theme) || 'system'
}

const Sun = () => <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
const Moon = () => <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z" /></svg>
const Monitor = () => <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden><rect x="2" y="4" width="20" height="13" rx="2" /><path d="M8 21h8M12 17v4" /></svg>

const OPTIONS: { value: Theme; label: string; Icon: () => React.ReactElement }[] = [
  { value: 'light', label: 'Claro', Icon: Sun },
  { value: 'dark', label: 'Escuro', Icon: Moon },
  { value: 'system', label: 'Sistema', Icon: Monitor },
]

/** Seletor Claro / Escuro / Sistema. compact = só ícones (telas de entrada). */
export default function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const [theme, setTheme] = useState<Theme>('system')
  useEffect(() => setTheme(readCookie()), [])
  useEffect(() => {
    if (theme !== 'system') return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const on = () => apply('system')
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [theme])

  function choose(t: Theme) {
    setTheme(t)
    document.cookie = `${THEME_COOKIE}=${t}; path=/; max-age=31536000; samesite=lax`
    apply(t)
  }

  if (compact) {
    return (
      <div role="radiogroup" aria-label="Tema" className="inline-flex gap-0.5 rounded-xl bg-slate-100 p-1">
        {OPTIONS.map(({ value, label, Icon }) => (
          <button key={value} type="button" role="radio" aria-checked={theme === value} aria-label={`Tema ${label.toLowerCase()}`} title={label} onClick={() => choose(value)}
            className={`grid size-8 place-items-center rounded-lg transition focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${theme === value ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>
            <Icon />
          </button>
        ))}
      </div>
    )
  }
  // No menu do usuário: 3 colunas iguais, ícone em cima e nome embaixo (cabe em qualquer largura do menu).
  return (
    <div role="radiogroup" aria-label="Tema" className="grid w-full grid-cols-3 gap-0.5 rounded-xl bg-slate-100 p-1">
      {OPTIONS.map(({ value, label, Icon }) => (
        <button key={value} type="button" role="radio" aria-checked={theme === value} onClick={() => choose(value)}
          className={`flex min-w-0 flex-col items-center gap-0.5 rounded-lg px-1 py-1.5 text-[11px] font-semibold leading-tight transition focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${theme === value ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>
          <Icon />
          <span className="max-w-full truncate">{label}</span>
        </button>
      ))}
    </div>
  )
}
