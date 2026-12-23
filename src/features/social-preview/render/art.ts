import { readFileSync } from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { badgeArtUrl } from '../badge-art'
import { merchantArtFile } from '../merchant-art'
import type { BadgeArtKey, MerchantArtKey } from '../types'

/*
 * Every image a card draws: committed repo files, and badge art from the API. Art is never drawn in
 * code (plan section 8): cards lay out type, layout boxes and these files.
 * Satori reads PNG, JPEG and SVG but not WebP, so WebP art is exported once to
 * PNG by scripts/export-social-preview-art.mjs into ../assets/.
 *
 * Each path must also be in next.config.js outputFileTracingIncludes for
 * /api/og/[audience]; a unit test checks it.
 */
export const ART_FILES = {
    'logo-lockup': 'src/assets/brand/logo-lockup.svg',
    'coin-usd-face': 'src/features/social-preview/assets/coin-usd-face.png',
    star: 'src/assets/illustrations/star.svg',
    sparkle: 'src/assets/illustrations/sparkle.svg',
    'peanut-card-hand': 'src/assets/cards/peanut-card-hand.svg',
    'hand-thumbs-up': 'src/assets/illustrations/hand-thumbs-up.svg',
    'peanut-waving-hello': 'src/features/social-preview/assets/peanut-waving-hello.png',
    // headline family (H1-H10)
    'flag-ar': 'src/assets/illustrations/flag-ar.svg',
    'flag-br': 'src/assets/illustrations/flag-br.svg',
    'mercado-pago': 'src/assets/payment-apps/mercado-pago.svg',
    pix: 'src/assets/payment-apps/pix.svg',
    'peanut-walking': 'src/features/social-preview/assets/peanut-walking.png',
    'phone-buddy': 'src/features/social-preview/assets/phone-buddy.png',
    'ar-mate': 'src/features/social-preview/assets/ar-mate.png',
    'br-tucano': 'src/features/social-preview/assets/br-tucano.png',
    'co-arepa': 'src/features/social-preview/assets/co-arepa.png',
    'mx-taco': 'src/features/social-preview/assets/mx-taco.png',
    'us-eu-details-usd': 'src/features/social-preview/assets/us-eu-details-usd.png',
    'request-links-pay': 'src/features/social-preview/assets/request-links-pay.png',
    'self-custody-home': 'src/features/social-preview/assets/self-custody-home.png',
    'qr-brazil-pay': 'src/features/social-preview/assets/qr-brazil-pay.png',
    'story-lynn': 'src/features/social-preview/assets/story-lynn.png',
    'story-mei': 'src/features/social-preview/assets/story-mei.png',
    wordmark: 'src/assets/brand/wordmark.svg',
    'peanut-icon': 'public/icons/peanut-icon.svg',
    scribble: 'public/scribble.svg',
    // creator card (I2): Nita's page art (ruling 11), exported here because her page's
    // public folder is web-only (scripts/release-web-only-paths.json)
    'e1-paper': 'src/features/social-preview/assets/e1-paper.png',
    'e1-nita-wordmark': 'src/features/social-preview/assets/e1-nita-wordmark.png',
    'e1-nita-cutout': 'src/features/social-preview/assets/e1-nita-cutout.png',
} as const

/**
 * A fixed art file, a badge's art (fetched by loadBadgeArt before the card is drawn), or a
 * merchant's photo or logo (public/merchants, through src/data/merchants.ts)
 */
export type ArtKey = keyof typeof ART_FILES | BadgeArtKey | MerchantArtKey
/** A data URI and the file's natural size, for contain-fitting inside a box */
export type Art = { src: string; width: number; height: number }

const MIME = { '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' } as const

const loaded = new Map<ArtKey, Art>()

/** Reads the file once per server instance. Badge art must be loaded before. */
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

const BADGE_ART_TIMEOUT_MS = 2000
// the largest badge file is about 0.5 MB
const BADGE_ART_MAX_BYTES = 1024 * 1024

/**
 * Fetches a badge's art from the API's badge art route, once per server
 * instance: file names carry a content hash. The only network read of the
 * renderer. Throws on a slow, missing, oversized or broken file; the caller
 * then draws the plain invite card.
 */
export async function loadBadgeArt(key: BadgeArtKey): Promise<void> {
    if (loaded.has(key)) return
    const url = badgeArtUrl(key)
    if (!url) throw new Error(`social preview art: no drawable art for ${key}`)
    const response = await fetch(url, { signal: AbortSignal.timeout(BADGE_ART_TIMEOUT_MS) })
    if (!response.ok || !response.body) throw new Error(`social preview art: ${response.status} for ${key}`)
    const chunks: Uint8Array[] = []
    let size = 0
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
        size += chunk.length
        if (size > BADGE_ART_MAX_BYTES) throw new Error(`social preview art: ${key} is too large`)
        chunks.push(chunk)
    }
    const bytes = Buffer.concat(chunks)
    const image = sharp(bytes)
    const { format, width, height } = await image.metadata()
    if ((format !== 'svg' && format !== 'png') || !width || !height)
        throw new Error(`social preview art: ${key} is not SVG or PNG`)
    // decodes every pixel: satori draws a truncated file as a blank or partial picture without failing
    await image.stats()
    loaded.set(key, { src: `data:${MIME[`.${format}`]};base64,${bytes.toString('base64')}`, width, height })
}

function artFile(key: ArtKey): string {
    const merchant = key.match(/^merchant:(.+):(photo|logo)$/)
    const file = merchant
        ? merchantArtFile(merchant[1], merchant[2] as 'photo' | 'logo')
        : ART_FILES[key as keyof typeof ART_FILES]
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

// PNG keeps its size in the IHDR chunk; JPEG in its start-of-frame segment
function rasterSize(bytes: Buffer): [number, number] {
    if (bytes.readUInt32BE(0) === 0x89504e47) return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)]
    if (bytes.readUInt16BE(0) === 0xffd8) return jpegSize(bytes)
    throw new Error('social preview art: only PNG and JPEG raster art is registered')
}

// walks the segments after SOI; SOF0-SOF15 (not DHT C4, JPG C8, DAC CC) hold height, then width
function jpegSize(bytes: Buffer): [number, number] {
    let at = 2
    while (at + 9 < bytes.length && bytes[at] === 0xff) {
        const marker = bytes[at + 1]
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc)
            return [bytes.readUInt16BE(at + 7), bytes.readUInt16BE(at + 5)]
        at += 2 + bytes.readUInt16BE(at + 2)
    }
    throw new Error('social preview art: a JPEG without a frame header')
}
