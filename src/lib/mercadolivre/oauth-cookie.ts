// Pedido de autorização em andamento: state + verifier (PKCE) + loja, cifrados num cookie curto do próprio navegador.
// Assim só quem clicou em "Conectar" consegue concluir, e a conta cai na loja certa.
import 'server-only'
import { cookies } from 'next/headers'
import { decrypt, encrypt } from '../crypto'

const COOKIE = 'bl_ml'
const MINUTES = 15

export interface PendingOAuth { state: string; verifier: string; storeId: string; redirectUri: string }

export async function savePending(p: PendingOAuth) {
  ;(await cookies()).set(COOKIE, encrypt(JSON.stringify({ ...p, exp: Date.now() + MINUTES * 60_000 })), {
    httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/api/ml', maxAge: MINUTES * 60,
  })
}

export async function readPending(): Promise<PendingOAuth | null> {
  try {
    const p = JSON.parse(decrypt((await cookies()).get(COOKIE)?.value ?? '')) as PendingOAuth & { exp: number }
    return p.exp > Date.now() ? p : null
  } catch {
    return null
  }
}

export const PENDING_COOKIE = { name: COOKIE, path: '/api/ml' }
