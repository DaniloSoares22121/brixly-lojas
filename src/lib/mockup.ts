// Gerador de mockup no servidor: monta a foto final (WebP) da peça na cor escolhida com as estampas do lojista.
// Mesmas camadas da prévia do navegador (lib/mockup-shapes.ts), compostas com o sharp:
//   fundo de estúdio → peça → estampas → sombras (multiply) → brilhos (screen)
import sharp from 'sharp'
import { backdropLayer, garmentLayer, lightLayer, MOCKUP_SIZE, printBox, shadeLayer, sideOf, svgDoc, type GarmentKind, type Side } from './mockup-shapes'

export interface StampInput { png: Buffer; placementName: string }

/** Encaixa a estampa na área de impressão: proporção mantida, centralizada e alinhada pelo topo (como na gráfica). */
async function placeStamp(kind: GarmentKind, s: StampInput) {
  const box = printBox(kind, s.placementName)
  if (!box) return null
  const { data, info } = await sharp(s.png, { limitInputPixels: 120_000_000 })
    .resize(box.width, box.height, { fit: 'inside', withoutEnlargement: false })
    .png()
    .toBuffer({ resolveWithObject: true })
  return { input: data, left: box.left + Math.round((box.width - info.width) / 2), top: box.top }
}

/** Foto do mockup (WebP 1200×1200). Estampas de outro lado ou de local sem molde (manga…) ficam de fora. */
export async function renderMockup(kind: GarmentKind, side: Side, hex: string, stamps: StampInput[] = []): Promise<Buffer> {
  const prints = (await Promise.all(stamps.filter((s) => sideOf(s.placementName) === side).map((s) => placeStamp(kind, s)))).filter((x): x is NonNullable<typeof x> => !!x)
  const svg = (inner: string) => Buffer.from(svgDoc(inner))
  return sharp(svg(backdropLayer('s')))
    .composite([
      { input: svg(garmentLayer(kind, side, hex)) },
      ...prints,
      { input: svg(shadeLayer(kind, side, 's')), blend: 'multiply' },
      { input: svg(lightLayer(kind, side, hex, 's')), blend: 'screen' },
    ])
    .resize(MOCKUP_SIZE, MOCKUP_SIZE)
    .webp({ quality: 88 })
    .toBuffer()
}
