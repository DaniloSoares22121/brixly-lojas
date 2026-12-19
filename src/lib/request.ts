import 'server-only'
import { headers } from 'next/headers'

export async function clientIp() {
  const h = await headers()
  return (h.get('x-real-ip') || h.get('x-forwarded-for')?.split(',')[0] || 'local').trim().slice(0, 64)
}

export async function userAgent() {
  return ((await headers()).get('user-agent') || '').slice(0, 300)
}

/** URL pública do sistema (para montar a URL do webhook). */
export async function publicOrigin() {
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/$/, '')
  const h = await headers()
  const host = h.get('x-forwarded-host') || h.get('host') || 'lojas.brixly.com.br'
  const proto = h.get('x-forwarded-proto') || (host.startsWith('localhost') ? 'http' : 'https')
  return `${proto}://${host}`
}
