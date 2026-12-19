// Tema claro/escuro (cookie lido antes da pintura: sem "piscar").
export type Theme = 'light' | 'dark' | 'system'
export const THEME_COOKIE = 'bl_tema'

/** Roda no <head> antes da pintura: aplica o tema do cookie ("system" segue o aparelho). */
export const THEME_SCRIPT = `(function(){try{var m=document.cookie.match(/(?:^|; )${THEME_COOKIE}=(light|dark|system)/);var t=m?m[1]:'system';var d=t==='dark'||(t==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);var e=document.documentElement;e.classList.toggle('dark',d);e.style.colorScheme=d?'dark':'light'}catch(_){}})()`
