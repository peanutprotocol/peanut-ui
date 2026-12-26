/** @jest-environment node */
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { PEANUT_API_URL } from '@/constants/general.consts'
import { MERCHANT_SLUGS } from '@/data/merchants'
import { badgeArtKey } from '../../badge-art'
import type { BadgeArtKey } from '../../types'
import { merchantArt, merchantArtFile } from '../../merchant-art'
import { art, ART_FILES, loadBadgeArt, type ArtKey } from '../art'

type TracingConfig = { outputFileTracingIncludes: Record<string, string[]> }

// Vercel copies only traced files into the function; art read from disk must be listed
let routeGlobs: string[] = []

beforeAll(() => {
    const previousNodeEnv = process.env.NODE_ENV
    Object.defineProperty(process.env, 'NODE_ENV', { configurable: true, value: 'development', writable: true })
    const log = jest.spyOn(console, 'log').mockImplementation(() => undefined)
    try {
        jest.isolateModules(() => {
            const config = require('../../../../../next.config.js') as TracingConfig
            routeGlobs = config.outputFileTracingIncludes['/api/og/[audience]']
        })
    } finally {
        log.mockRestore()
        Object.defineProperty(process.env, 'NODE_ENV', { configurable: true, value: previousNodeEnv, writable: true })
    }
})

// the tracing globs here use only a trailing `*` file wildcard
const matches = (glob: string, file: string) => {
    const pattern = glob
        .replace(/^\.\//, '')
        .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
        .replace(/\*/g, '[^/]*')
    return new RegExp(`^${pattern}$`).test(file)
}

const FONTS = ['knerd-filled', 'knerd-outline', 'montserrat-semibold', 'montserrat-bold', 'montserrat-extrabold'].map(
    (name) => `src/assets/fonts/${name}.ttf`
)

describe('social preview art and fonts', () => {
    it.each(Object.entries(ART_FILES))('%s exists and is traced into the image route', (_key, file) => {
        expect(existsSync(path.join(process.cwd(), file))).toBe(true)
        expect(routeGlobs.some((glob) => matches(glob, file))).toBe(true)
    })

    it.each(FONTS)('%s is traced into the image route', (file) => {
        expect(routeGlobs.some((glob) => matches(glob, file))).toBe(true)
    })

    it.each(Object.keys(ART_FILES) as ArtKey[])('%s reads with its natural size', (key) => {
        const { src, width, height } = art(key)

        expect(src).toMatch(/^data:image\/(svg\+xml|png|jpeg);base64,/)
        expect(width).toBeGreaterThan(0)
        expect(height).toBeGreaterThan(0)
    })

    it('reads a JPEG photo’s size from its frame header', () => {
        expect(art('merchant:stain:photo')).toMatchObject({ width: 750, height: 562 })
        expect(art('merchant:stain:photo').src).toMatch(/^data:image\/jpeg;base64,/)
    })

    it('uses the PNG exports of the creator art at the size the card draws them', () => {
        expect(art('e1-paper')).toMatchObject({ width: 240, height: 240 })
        expect(art('e1-nita-wordmark')).toMatchObject({ width: 230, height: 97 })
        expect(art('e1-nita-cutout')).toMatchObject({ width: 306, height: 600 })
    })

    it('draws no SVG with an alpha mask: next/og 16.5 leaves the masked part out (the coin lost its eyes)', () => {
        const masked = Object.values(ART_FILES).filter(
            (file) => file.endsWith('.svg') && readFileSync(file, 'utf8').includes('mask-type="alpha"')
        )
        expect(masked).toEqual([])
    })

    it('uses the frame-0 PNG export of the waving mascot, never WebP (satori cannot read it)', () => {
        expect(art('peanut-waving-hello')).toMatchObject({ width: 320, height: 320 })
        expect(Object.values(ART_FILES).some((file) => file.endsWith('.webp'))).toBe(false)
    })

    it.each(MERCHANT_SLUGS)('merchant %s has its page photo traced into the image route, and it reads', (slug) => {
        for (const key of Object.values(merchantArt(slug))) {
            const file = merchantArtFile(slug, key.endsWith(':logo') ? 'logo' : 'photo')!
            expect(existsSync(path.join(process.cwd(), file))).toBe(true)
            expect(routeGlobs.some((glob) => matches(glob, file))).toBe(true)
            expect(art(key).width).toBeGreaterThan(0)
        }
        expect(merchantArt(slug)).toHaveProperty('photo')
    })

    it('takes the merchant art from the merchant page data, skipping what satori cannot draw', () => {
        expect(merchantArtFile('stain', 'photo')).toBe('public/merchants/stain/timeout-hero.jpg')
        expect(merchantArtFile('stain', 'logo')).toBe('public/merchants/stain/profile.jpg')
        // the first polaroid is AVIF, so the JPEG after it is the photo; no logo file
        expect(merchantArtFile('badigitalnomads', 'photo')).toBe('public/merchants/badigitalnomads/coworking.jpg')
        expect(merchantArtFile('badigitalnomads', 'logo')).toBeNull()
        for (const slug of ['nowhere', 'constructor', '__proto__']) expect(merchantArt(slug)).toEqual({})
    })
})

describe('badge art from the API', () => {
    const ART_ROUTE = `${PEANUT_API_URL}/badges/art/`
    const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20"><path d="M0 0h40v20H0z"/></svg>'
    const realFetch = global.fetch
    const mockFetch = jest.fn()
    beforeEach(() => {
        mockFetch.mockReset()
        global.fetch = mockFetch
    })
    afterAll(() => {
        global.fetch = realFetch
    })

    it.each([
        ['a missing icon', null],
        ['a retired local path', '/badges/beta_tester.svg'],
        ['a format satori cannot draw', `${ART_ROUTE}beta_tester.webp`],
        ['another host', 'https://evil.example/badges/art/beta_tester.svg'],
        ['a path that climbs', `${ART_ROUTE}../../secret.svg`],
    ])('has no key for %s', (_case, iconUrl) => {
        expect(badgeArtKey(iconUrl)).toBeNull()
    })

    it('fetches the file from the API once and draws it at its own proportions', async () => {
        mockFetch.mockResolvedValue(new Response(SVG))
        const key = badgeArtKey(`${ART_ROUTE}once.svg`)!
        await loadBadgeArt(key)
        await loadBadgeArt(key)

        expect(mockFetch).toHaveBeenCalledTimes(1)
        expect(mockFetch).toHaveBeenCalledWith(`${ART_ROUTE}once.svg`, { signal: expect.any(AbortSignal) })
        expect(art(key)).toMatchObject({ width: 40, height: 20 })
        expect(art(key).src).toMatch(/^data:image\/svg\+xml;base64,/)
    })

    it('refuses a key that points outside the badge art route, without a request', async () => {
        await expect(loadBadgeArt('badge:../../users/me.svg' as BadgeArtKey)).rejects.toThrow(/no drawable art/)
        expect(mockFetch).not.toHaveBeenCalled()
    })

    it.each<[string, () => Promise<Response>]>([
        ['a missing file', async () => new Response(SVG, { status: 404 })],
        ['a failed request', async () => Promise.reject(new Error('timeout'))],
        ['an oversized file', async () => new Response(new Uint8Array(1024 * 1024 + 1))],
        ['a page instead of a picture', async () => new Response('<html>login</html>')],
        ['a format satori cannot draw', async () => new Response(new Uint8Array(await blank().webp().toBuffer()))],
        ['a truncated picture', async () => new Response(cut(await noise().png().toBuffer()))],
    ])('rejects %s', async (_case, answer) => {
        mockFetch.mockImplementation(answer)
        await expect(loadBadgeArt('badge:broken.png')).rejects.toThrow()
        expect(() => art('badge:broken.png')).toThrow()
    })

    const blank = () => sharp({ create: { width: 8, height: 8, channels: 3, background: '#fff' } })
    const cut = (bytes: Buffer) => new Uint8Array(bytes.subarray(0, bytes.length / 2))
    const noise = () =>
        sharp(Buffer.from(Array.from({ length: 64 * 64 * 3 }, (_, i) => (i * 7919) % 251)), {
            raw: { width: 64, height: 64, channels: 3 },
        })
})
