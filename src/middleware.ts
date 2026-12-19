import { NextResponse, type NextRequest } from 'next/server'
import { CLIENT_COOKIE, SESSION_COOKIE, SUPPORT_COOKIE, verifyClientSession, verifySession, verifySupportSession } from '@/lib/session'
import { STORE_ROOT_DOMAIN } from '@/lib/storefront/links'
import { AREA_HEADER, BASE_HEADER, BASE_SUBDOMAIN, WORKER_SLUG_HEADER, routeStorefront } from '@/lib/storefront/reserved'

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl
  const route = routeStorefront(pathname, req.headers.get(WORKER_SLUG_HEADER))

  // Vitrine: pública, sem login. Os cabeçalhos internos são SEMPRE definidos aqui (nunca aceitos de fora).
  if (route.kind === 'redirect') {
    // Link antigo com o slug no caminho dentro do subdomínio: manda para o caminho limpo no MESMO subdomínio.
    const sub = req.headers.get(WORKER_SLUG_HEADER)!.trim().toLowerCase()
    return NextResponse.redirect(`https://${sub}.${STORE_ROOT_DOMAIN}${route.to}${req.nextUrl.search}`, 308)
  }
  const headers = new Headers(req.headers)
  headers.delete(AREA_HEADER)
  headers.delete(BASE_HEADER)
  if (route.kind === 'rewrite') {
    headers.set(AREA_HEADER, 'loja')
    headers.set(BASE_HEADER, BASE_SUBDOMAIN)
    const url = req.nextUrl.clone()
    url.pathname = route.to
    return NextResponse.rewrite(url, { request: { headers } })
  }
  if (route.kind === 'store') {
    headers.set(AREA_HEADER, 'loja')
    headers.set(BASE_HEADER, route.base)
    return NextResponse.next({ request: { headers } })
  }

  // Barra cedo quem chega sem sessão válida (as páginas e as ações conferem de novo no banco).
  if (/^\/admin(\/|$)/.test(pathname)) {
    const ok = await verifySession(req.cookies.get(SESSION_COOKIE)?.value)
    if (!ok) return NextResponse.redirect(new URL('/entrar', req.url))
    return NextResponse.next({ request: { headers } })
  }
  // /painel: o próprio cliente ou um superadmin em modo suporte.
  if (/^\/painel(\/|$)/.test(pathname)) {
    const client = await verifyClientSession(req.cookies.get(CLIENT_COOKIE)?.value)
    const support = await verifySupportSession(req.cookies.get(SUPPORT_COOKIE)?.value)
    if (!client && !support) return NextResponse.redirect(new URL('/cliente/entrar', req.url))
  }
  return NextResponse.next({ request: { headers } })
}

export const config = { matcher: ['/((?!_next/|api/|media/|icon|favicon).*)'] }
