// Logo, logo clara, ícone da aba e imagem de compartilhamento: confere, converte (SVG vira PNG) e grava em WebP.
import sharp from 'sharp'
import { MediaError, saveImage } from '../media'
import { logoSizeWarning, logoUploadProblem, svgProblem, type LogoSlot } from './appearance'

export async function processLogo(storeId: string, buf: Buffer, contentType: string, slot: LogoSlot): Promise<{ url: string; path: string; warning: string | null }> {
  const problem = logoUploadProblem(contentType, buf.length)
  if (problem) throw new MediaError(problem)
  let input = buf
  if (contentType.toLowerCase().startsWith('image/svg+xml')) {
    const bad = svgProblem(buf.toString('utf8'))
    if (bad) throw new MediaError(bad)
    // Nunca guardamos o SVG: vira PNG (sem script possível) com boa resolução.
    try {
      input = await sharp(buf, { density: 300, limitInputPixels: 50_000_000 }).resize(1200, 1200, { fit: 'inside', withoutEnlargement: false }).png().toBuffer()
    } catch {
      throw new MediaError('Não consegui ler este SVG. Exporte de novo ou use PNG.')
    }
  }
  let meta
  try {
    meta = await sharp(input, { limitInputPixels: 50_000_000 }).metadata()
  } catch {
    throw new MediaError('Arquivo não é uma imagem válida.')
  }
  if (slot === 'favicon') {
    // ícone quadrado 512x512 com a imagem inteira dentro (fundo transparente)
    input = await sharp(input).resize(512, 512, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer()
  }
  const saved = await saveImage(storeId, input)
  return { ...saved, warning: logoSizeWarning(slot, meta.width || 0, meta.height || 0) }
}
