// Contas do Mercado Livre que outro sistema nosso já usa com o MESMO app (ex.: o Financio, com o app "Financio Danilo").
// O ML só aceita o último refresh token gerado: quando uma dessas contas autoriza aqui, o token do outro sistema cai.
// Por isso a conta não é ligada à loja, e os tokens novos vão para o arquivo do outro sistema, que segue funcionando.
//
//   ML_RESERVED_ACCOUNTS=1325516244:/root/emdia/ml-tokens.json   (vários: separados por vírgula)
//
// Formato do arquivo: o do Financio ({ access_token, refresh_token, user_id, expira_ms, ... }). Ele relê o arquivo a cada uso.
import { readFileSync, renameSync, writeFileSync } from 'node:fs'

export function reservedTokenFile(mlUserId: string, env = process.env.ML_RESERVED_ACCOUNTS): string | null {
  for (const part of String(env || '').split(',')) {
    const i = part.indexOf(':')
    if (i > 0 && part.slice(0, i).trim() === String(mlUserId) && part.slice(i + 1).trim()) return part.slice(i + 1).trim()
  }
  return null
}

/** Grava os tokens novos no arquivo do outro sistema, mantendo os campos que ele já tinha. Troca atômica. */
export function handOverTokens(file: string, mlUserId: string, t: { accessToken: string; refreshToken: string; expiresAt: Date }, now = new Date()) {
  let old: Record<string, unknown> = {}
  try { old = JSON.parse(readFileSync(file, 'utf8')) } catch {}
  const next = {
    ...old, access_token: t.accessToken, refresh_token: t.refreshToken, user_id: Number(mlUserId) || mlUserId,
    expira_ms: t.expiresAt.getTime(), renovado_em: now.toISOString(), renovado_por: 'brixly-lojas',
  }
  const tmp = `${file}.brixly-${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(next), { mode: 0o600 })
  renameSync(tmp, file)
}
