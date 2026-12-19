'use client'

import { useState } from 'react'
import { useFormStatus } from 'react-dom'

const base =
  'block w-full rounded-xl border-0 bg-white px-4 py-3 text-slate-900 shadow-sm ring-1 ring-inset ring-slate-200 placeholder:text-slate-400 transition outline-none focus:outline-none focus:ring-2 focus:ring-inset focus:ring-indigo-500 sm:text-[15px]'

export function Field({ label, name, type = 'text', autoComplete, defaultValue, placeholder, autoFocus, hint }: {
  label: string; name: string; type?: string; autoComplete?: string; defaultValue?: string; placeholder?: string; autoFocus?: boolean; hint?: string
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-slate-700">{label}</span>
      <input name={name} type={type} autoComplete={autoComplete} defaultValue={defaultValue} placeholder={placeholder} autoFocus={autoFocus} required className={base} />
      {hint && <span className="mt-1.5 block text-xs text-slate-500">{hint}</span>}
    </label>
  )
}

export function PasswordField({ label, name, autoComplete, onChange, autoFocus }: {
  label: string; name: string; autoComplete: string; onChange?: (v: string) => void; autoFocus?: boolean
}) {
  const [show, setShow] = useState(false)
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-slate-700">{label}</span>
      <div className="relative">
        <input name={name} type={show ? 'text' : 'password'} autoComplete={autoComplete} required autoFocus={autoFocus}
          onChange={(e) => onChange?.(e.target.value)} className={`${base} pr-12`} placeholder="••••••••••" />
        <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? 'Esconder senha' : 'Mostrar senha'}
          className="absolute inset-y-0 right-0 grid w-12 place-items-center rounded-r-xl text-slate-400 transition hover:text-indigo-600">
          {show ? (
            <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden><path d="M3 3l18 18M10.6 10.6a2 2 0 002.8 2.8M9.9 5.1A9.8 9.8 0 0112 5c5 0 9 4.5 10 7a12.6 12.6 0 01-3.1 4.3M6.1 6.1A12.8 12.8 0 002 12c1 2.5 5 7 10 7a9.9 9.9 0 004.2-.9" strokeLinecap="round" /></svg>
          ) : (
            <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden><path d="M2 12c1-2.5 5-7 10-7s9 4.5 10 7c-1 2.5-5 7-10 7S3 14.5 2 12z" /><circle cx="12" cy="12" r="3" /></svg>
          )}
        </button>
      </div>
    </label>
  )
}

export function SubmitButton({ children, pending: pendingText }: { children: React.ReactNode; pending: string }) {
  const { pending } = useFormStatus()
  return (
    <button type="submit" disabled={pending}
      className="group relative flex w-full items-center justify-center gap-2 overflow-hidden rounded-xl bg-gradient-to-r from-indigo-600 to-fuchsia-600 px-4 py-3.5 text-[15px] font-semibold text-white shadow-lg shadow-indigo-600/25 transition hover:shadow-xl hover:shadow-fuchsia-600/30 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-80">
      <span className="absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/20 to-transparent transition duration-700 group-hover:translate-x-full" aria-hidden />
      {pending && <svg className="size-5 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden><circle cx="12" cy="12" r="10" stroke="currentColor" strokeOpacity=".3" strokeWidth="3" /><path d="M22 12a10 10 0 00-10-10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" /></svg>}
      {pending ? pendingText : children}
    </button>
  )
}

export function ErrorBox({ message }: { message?: string }) {
  if (!message) return null
  return (
    <div role="alert" className="flex items-start gap-3 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700 ring-1 ring-rose-200">
      <svg viewBox="0 0 20 20" className="mt-0.5 size-4 shrink-0" fill="currentColor" aria-hidden><path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-8-4a1 1 0 00-1 1v3a1 1 0 102 0V7a1 1 0 00-1-1zm0 8a1 1 0 100-2 1 1 0 000 2z" clipRule="evenodd" /></svg>
      {message}
    </div>
  )
}
