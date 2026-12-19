// Gerador de mockup no servidor: a foto base real da peça (public/mockup) na cor escolhida, com as estampas do lojista.
// A composição é a mesma da prévia do navegador (lib/mockup-render.ts); aqui o sharp só lê e grava as imagens.
import path from 'node:path'
import sharp from 'sharp'
import { composeMockup, type PlacedStamp } from './mockup-render'
import { baseUrl, fitInBox, MOCKUP_SIZE, printBox, sideOf, type GarmentKind, type Side } from './mockup-shapes'

export interface StampInput { png: Buffer; placementName: string }

async function readRgba(input: Buffer | string, resize?: { width: number; height: number }) {
  let img = sharp(input, { limitInputPixels: 120_000_000 }).ensureAlpha()
  if (resize) img = img.resize(resize.width, resize.height, { fit: 'fill' })
  const { data, info } = await img.raw().toBuffer({ resolveWithObject: true })
  return { width: info.width, height: info.height, data }
}

/** Foto do mockup (WebP 1200×1200). Estampas de outro lado ou de local sem foto (manga…) ficam de fora. */
export async function renderMockup(kind: GarmentKind, side: Side, hex: string, stamps: StampInput[] = []): Promise<Buffer> {
  const base = await readRgba(path.join(process.cwd(), 'public', baseUrl(kind, side)))
  const placed: PlacedStamp[] = []
  for (const s of stamps) {
    if (sideOf(s.placementName) !== side) continue
    const box = printBox(kind, s.placementName)
    if (!box) continue
    const meta = await sharp(s.png, { limitInputPixels: 120_000_000 }).metadata()
    if (!meta.width || !meta.height) continue
    const at = fitInBox(box, meta.width, meta.height)
    placed.push({ img: await readRgba(s.png, at), left: at.left, top: at.top })
  }
  const out = composeMockup(base, hex, placed)
  return sharp(Buffer.from(out.buffer, out.byteOffset, out.byteLength), { raw: { width: base.width, height: base.height, channels: 4 } })
    .resize(MOCKUP_SIZE, MOCKUP_SIZE, { kernel: 'lanczos3' })
    .webp({ quality: 90 })
    .toBuffer()
}
