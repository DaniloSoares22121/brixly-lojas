// Fotos das lojas: convertidas para WebP (máx. 1600 px), guardadas em disco em MEDIA_DIR/<loja>/<hash>.webp e servidas
// pelo nginx em /media/ (alias para /var/www/brixly-lojas-media/). Fora da VPS, a rota src/app/media/[...path] serve o
// mesmo arquivo. Sem dependências do Next: usado também pelo worker (sincronização do fornecedor).
import { createHash } from 'node:crypto'
import { mkdir, unlink, writeFile, stat } from 'node:fs/promises'
import { join, normalize, sep } from 'node:path'
import sharp from 'sharp'

export const MEDIA_URL = '/media'
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024
const MAX_SIDE = 1600
const ALLOWED = new Set(['jpeg', 'png', 'webp'])

export function mediaDir() {
  return process.env.MEDIA_DIR || '/var/www/brixly-lojas-media'
}

/** Caminho relativo seguro → absoluto dentro da pasta de mídia (ou null se tentar sair dela). */
export function resolveMediaPath(rel: string): string | null {
  const root = normalize(mediaDir())
  const abs = normalize(join(root, rel))
  if (!abs.startsWith(root + sep)) return null
  return abs
}

export class MediaError extends Error {}

/** Converte (jpg/png/webp) e grava. Devolve url pública, caminho relativo e tamanho final. */
export async function saveImage(storeId: string, input: Buffer, maxSide = MAX_SIDE): Promise<{ url: string; path: string; width: number; height: number }> {
  if (!/^[a-z0-9]+$/i.test(storeId)) throw new MediaError('Loja inválida.')
  if (input.length > MAX_UPLOAD_BYTES) throw new MediaError('Foto maior que 10 MB.')
  let meta
  try {
    meta = await sharp(input, { limitInputPixels: 50_000_000 }).metadata()
  } catch {
    throw new MediaError('Arquivo não é uma imagem válida.')
  }
  if (!meta.format || !ALLOWED.has(meta.format)) throw new MediaError('Use fotos JPG, PNG ou WebP.')
  const { data, info } = await sharp(input, { limitInputPixels: 50_000_000 })
    .rotate()
    .resize(maxSide, maxSide, { fit: "inside", withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer({ resolveWithObject: true })
  const name = createHash('sha256').update(data).digest('hex').slice(0, 32)
  const rel = `${storeId}/${name}.webp`
  const abs = resolveMediaPath(rel)!
  await mkdir(join(mediaDir(), storeId), { recursive: true })
  try {
    await stat(abs)
  } catch {
    await writeFile(abs, data)
  }
  return { url: `${MEDIA_URL}/${rel}`, path: rel, width: info.width, height: info.height }
}

export async function deleteMediaFile(rel: string | null | undefined) {
  if (!rel) return
  const abs = resolveMediaPath(rel)
  if (!abs) return
  try {
    await unlink(abs)
  } catch {
    // já não existe
  }
}

// ---------- Vídeos ----------
export const MAX_VIDEO_BYTES = 95 * 1024 * 1024

/** Tipo do vídeo pelos primeiros bytes (não confia na extensão nem no content-type). */
export function sniffVideo(head: Buffer): 'mp4' | 'webm' | 'mov' | null {
  if (head.length >= 12 && head.subarray(4, 8).toString('latin1') === 'ftyp') {
    const brand = head.subarray(8, 12).toString('latin1')
    return brand.startsWith('qt') ? 'mov' : 'mp4'
  }
  if (head.length >= 4 && head.readUInt32BE(0) === 0x1a45dfa3) return 'webm'
  return null
}

/** Capa do vídeo (quadro de 1 s) com ffmpeg, se existir no servidor. */
async function videoPoster(absVideo: string, storeId: string): Promise<{ url: string; path: string } | null> {
  const { spawn } = await import('node:child_process')
  const { readFile, rm } = await import('node:fs/promises')
  const tmp = `${absVideo}.poster.jpg`
  const ok = await new Promise<boolean>((resolve) => {
    const p = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-ss', '1', '-i', absVideo, '-frames:v', '1', '-vf', 'scale=1280:-2', tmp], { stdio: 'ignore' })
    const t = setTimeout(() => { p.kill('SIGKILL'); resolve(false) }, 30_000)
    p.on('error', () => { clearTimeout(t); resolve(false) })
    p.on('exit', (code) => { clearTimeout(t); resolve(code === 0) })
  })
  if (!ok) return null
  try {
    const saved = await saveImage(storeId, await readFile(tmp))
    return { url: saved.url, path: saved.path }
  } catch {
    return null
  } finally {
    await rm(tmp, { force: true })
  }
}

/** Grava um vídeo já baixado/recebido num arquivo temporário: confere o tipo, move para a mídia e gera a capa. */
export async function saveVideoFile(storeId: string, tmpFile: string): Promise<{ url: string; path: string; posterUrl: string | null; posterPath: string | null }> {
  const { open, rename, rm, copyFile } = await import('node:fs/promises')
  if (!/^[a-z0-9]+$/i.test(storeId)) throw new MediaError('Loja inválida.')
  const fh = await open(tmpFile, 'r')
  const head = Buffer.alloc(16)
  await fh.read(head, 0, 16, 0)
  const st = await fh.stat()
  await fh.close()
  const type = sniffVideo(head)
  if (!type) { await rm(tmpFile, { force: true }); throw new MediaError('Use vídeos MP4, WebM ou MOV.') }
  if (st.size > MAX_VIDEO_BYTES) { await rm(tmpFile, { force: true }); throw new MediaError('Vídeo maior que 95 MB.') }
  const name = `${createHash('sha256').update(`${tmpFile}:${st.size}:${Date.now()}`).digest('hex').slice(0, 32)}.${type === 'webm' ? 'webm' : 'mp4'}`
  const rel = `${storeId}/${name}`
  const abs = resolveMediaPath(rel)!
  await mkdir(join(mediaDir(), storeId), { recursive: true })
  try {
    await rename(tmpFile, abs)
  } catch {
    await copyFile(tmpFile, abs)
    await rm(tmpFile, { force: true })
  }
  const poster = await videoPoster(abs, storeId)
  return { url: `${MEDIA_URL}/${rel}`, path: rel, posterUrl: poster?.url ?? null, posterPath: poster?.path ?? null }
}

/** Link do YouTube/Vimeo → URL do player e miniatura. null se não for um link reconhecido. */
export function parseVideoLink(input: string): { embedUrl: string; posterUrl: string | null } | null {
  let u: URL
  try {
    u = new URL(input.trim())
  } catch {
    return null
  }
  const host = u.hostname.replace(/^www\.|^m\./, '')
  let yt: string | null = null
  if (host === 'youtu.be') yt = u.pathname.slice(1)
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') yt = u.searchParams.get('v') || u.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]+)/)?.[1] || null
  if (yt && /^[\w-]{6,20}$/.test(yt)) return { embedUrl: `https://www.youtube-nocookie.com/embed/${yt}`, posterUrl: `https://i.ytimg.com/vi/${yt}/hqdefault.jpg` }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const id = u.pathname.match(/(\d{5,12})/)?.[1]
    if (id) return { embedUrl: `https://player.vimeo.com/video/${id}`, posterUrl: null }
  }
  return null
}
