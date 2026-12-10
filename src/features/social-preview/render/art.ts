import { readFileSync } from 'node:fs'
import path from 'node:path'
import { badgeArtFile } from '../badge-art'
import type { BadgeArtKey } from '../types'

/*
 * Every image a card draws, as committed repo files. Art is never drawn in
 * code (plan section 8): cards lay out type, layout boxes and these files.
 * Satori reads PNG, JPEG and SVG but not WebP, so WebP art is exported once to
 * PNG by scripts/export-social-preview-art.mjs into ../assets/.
 *
 * Each path must also be in next.config.js outputFileTracingIncludes for
 * /api/og/[audience]; a unit test checks it.
 */
export const ART_FILES = {
    'logo-lockup': 'src/assets/brand/logo-lockup.svg',
    'coin-usd-face': 'src/assets/onboarding/coin-usd-face.svg',
    star: 'src/assets/illustrations/star.svg',
    sparkle: 'src/assets/illustrations/sparkle.svg',
    'peanut-waving-hello': 'src/features/social-preview/assets/peanut-waving-hello.png',
} as const

/** A fixed art file, or a badge's art (public/badges, through the badge manifest) */
export type ArtKey = keyof typeof ART_FILES | BadgeArtKey
/** A data URI and the file's natural size, for contain-fitting inside a box */
export type Art = { src: string; width: number; height: number }

const MIME = { '.svg': 'image/svg+xml', '.png': 'image/png' } as const

const loaded = new Map<ArtKey, Art>()

/** Reads the file once per server instance. No network access at render time. */
export function art(key: ArtKey): Art {
    const cached = loaded.get(key)
    if (cached) return cached
    const file = artFile(key)
    const bytes = readFileSync(path.join(process.cwd(), file))
    const ext = path.extname(file) as keyof typeof MIME
    const [width, height] = ext === '.svg' ? svgSize(bytes.toString('utf8')) : rasterSize(bytes)
    const entry = { src: `data:${MIME[ext]};base64,${bytes.toString('base64')}`, width, height }
    loaded.set(key, entry)
    return entry
}

function artFile(key: ArtKey): string {
    if (!key.startsWith('badge:')) return ART_FILES[key as keyof typeof ART_FILES]
    const file = badgeArtFile(key.slice('badge:'.length))
    if (!file) throw new Error(`social preview art: no drawable art for ${key}`)
    return file
}

function svgSize(svg: string): [number, number] {
    const [, , width, height] = (svg.match(/viewBox="([^"]+)"/)?.[1] ?? '')
        .trim()
        .split(/[\s,]+/)
        .map(Number)
    if (!(width > 0 && height > 0)) throw new Error('social preview art: an SVG without a viewBox')
    return [width, height]
}

// PNG keeps its size in the IHDR chunk; JPEG art arrives with the photo cards (sp3, sp8)
function rasterSize(bytes: Buffer): [number, number] {
    const isPng = bytes.readUInt32BE(0) === 0x89504e47
    if (!isPng) throw new Error('social preview art: only PNG raster art is registered')
    return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)]
}
