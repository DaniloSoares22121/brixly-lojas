// Fontes da vitrine (next/font: arquivos servidos pelo próprio app). preload: false → o navegador só baixa a fonte
// que a loja escolheu (a classe dela é a única aplicada na página). Inter já vem do layout raiz.
import { Montserrat, Nunito, Poppins } from 'next/font/google'
import type { FontKey } from './appearance'

const poppins = Poppins({ subsets: ['latin'], weight: ['400', '500', '600', '700', '800'], display: 'swap', preload: false, variable: '--font-loja' })
const montserrat = Montserrat({ subsets: ['latin'], display: 'swap', preload: false, variable: '--font-loja' })
const nunito = Nunito({ subsets: ['latin'], display: 'swap', preload: false, variable: '--font-loja' })

/** Classe que define --font-loja para a fonte escolhida (Inter = a padrão do app). */
export function fontClass(key: string): string {
  switch (key as FontKey) {
    case 'poppins': return poppins.variable
    case 'montserrat': return montserrat.variable
    case 'nunito': return nunito.variable
    default: return ''
  }
}
