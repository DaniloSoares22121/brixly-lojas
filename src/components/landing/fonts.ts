// Fontes da página de vendas (servidas pelo próprio site via next/font, sem pedir nada ao Google no navegador).
import { Archivo, Big_Shoulders, Martian_Mono } from 'next/font/google'

/** Títulos: grotesca condensada pesada, de etiqueta de caixa e letreiro de galpão. */
export const display = Big_Shoulders({ subsets: ['latin'], weight: ['800', '900'], variable: '--bv-display', display: 'swap', adjustFontFallback: false })
/** Texto corrido. */
export const body = Archivo({ subsets: ['latin'], variable: '--bv-body', display: 'swap' })
/** O cupom: mono estreita, como a impressora térmica. */
export const mono = Martian_Mono({ subsets: ['latin'], variable: '--bv-mono', display: 'swap', axes: ['wdth'] })
