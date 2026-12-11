/** @jest-environment node */
import { existsSync } from 'node:fs'
import path from 'node:path'
import badgeAssets from '@/types/badge-assets.json'
import { MERCHANT_SLUGS } from '@/data/merchants'
import { badgeArtFile, badgeArtKey } from '../../badge-art'
import { merchantArt, merchantArtFile } from '../../merchant-art'
import { art, ART_FILES, type ArtKey } from '../art'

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

    it('uses the frame-0 PNG export of the waving mascot, never WebP (satori cannot read it)', () => {
        expect(art('peanut-waving-hello')).toMatchObject({ width: 320, height: 320 })
        expect(Object.values(ART_FILES).some((file) => file.endsWith('.webp'))).toBe(false)
    })

    const badgeCodes = Object.keys(badgeAssets.assets)

    it.each(badgeCodes)('badge %s has committed art traced into the image route, and reads', (code) => {
        const file = badgeArtFile(code)
        expect(file).not.toBeNull()
        expect(existsSync(path.join(process.cwd(), file!))).toBe(true)
        expect(routeGlobs.some((glob) => matches(glob, file!))).toBe(true)
        expect(art(badgeArtKey(code)).width).toBeGreaterThan(0)
    })

    it('finds badge art only for a known code, never a prototype key', () => {
        expect(badgeArtFile('BETA_TESTER')).toBe('public/badges/beta_tester.svg')
        expect(badgeArtFile('OFFRAMP_USER')).toBe('public/badges/offramp_user.png')
        for (const code of ['NOT_A_BADGE', 'constructor', '__proto__', 'toString'])
            expect(badgeArtFile(code)).toBeNull()
        expect(() => art(badgeArtKey('NOT_A_BADGE'))).toThrow(/no drawable art/)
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
