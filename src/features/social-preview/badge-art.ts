import badgeAssets from '@/types/badge-assets.json'
import type { BadgeArtKey } from './types'

/*
 * Badge art for the badge card (I4): the committed files in public/badges that
 * the generated badge manifest names. Satori draws only SVG and PNG, and the
 * card never fetches art over the network, so a badge without such a file
 * keeps the plain invite card.
 */

const ASSETS: Readonly<Record<string, string>> = badgeAssets.assets
const DRAWABLE = /^\/badges\/[A-Za-z0-9][A-Za-z0-9._-]*\.(svg|png)$/

/** The repo path of a badge's art, or null when the card cannot draw it. hasOwn keeps prototype keys out. */
export function badgeArtFile(code: string): string | null {
    const file = Object.hasOwn(ASSETS, code) ? ASSETS[code] : null
    return file && DRAWABLE.test(file) ? `public${file}` : null
}

export const badgeArtKey = (code: string): BadgeArtKey => `badge:${code}`
