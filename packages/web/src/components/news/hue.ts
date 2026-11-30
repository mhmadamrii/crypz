import type { CSSProperties } from 'react'

// News is colourful by name: each publisher and each coin keeps one hue everywhere it appears, so a source or a coin
// is recognised at a glance. The hues skip the profit green and loss red, since these colours say "which", not "good".
const HUES = [255, 295, 215, 75, 335, 190, 45] as const

export const hueOf = (name: string) => {
  let h = 7
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) | 0
  return HUES[(h >>> 0) % HUES.length]
}

/** Sets --h for the hue-tint, hue-solid and hue-text utilities. */
export const hueStyle = (name: string) => ({ '--h': hueOf(name) }) as CSSProperties
