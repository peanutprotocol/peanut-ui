/** @jest-environment node */
import { randomBytes } from 'node:crypto'
import { FIXTURES } from '../fixtures'
import { cardFor } from '../card-for'
import { resolveCardLocale } from '../language'
import { openCard, resolveSealKey, sealCard } from '../seal'
import type { CardSpec } from '../types'

const spec: CardSpec = {
    v: 1,
    audience: 'page',
    locale: 'es-AR',
    alt: 'Peanut',
    t: 'default',
    lines: [
        { label: 'Cobrá del', word: 'EXTERIOR' },
        { label: 'Pagá donde', word: 'VIVÍS' },
    ],
}

// flips one base64url character in the middle of the token
const tamper = (token: string, at = Math.floor(token.length / 2)) =>
    token.slice(0, at) + (token[at] === 'A' ? 'B' : 'A') + token.slice(at + 1)

describe('sealCard / openCard', () => {
    it('opens what it sealed', () => {
        expect(openCard(sealCard(spec), 'page')).toEqual(spec)
    })

    it('gives the same card the same token, so caches work', () => {
        expect(sealCard(spec)).toBe(sealCard({ ...spec }))
        expect(sealCard(spec)).not.toBe(sealCard({ ...spec, alt: 'Peanut!' }))
    })

    it('is URL-safe', () => {
        expect(sealCard(spec)).toMatch(/^[A-Za-z0-9_-]+$/)
    })

    it('does not show the text it carries', () => {
        const decoded = Buffer.from(sealCard(spec), 'base64url').toString('latin1')
        expect(decoded).not.toContain('EXTERIOR')
    })

    it.each([0, 5, 20, -3])('refuses a token with one character changed (at %i)', (at) => {
        const token = sealCard(spec)
        expect(openCard(tamper(token, at < 0 ? token.length + at : at), 'page')).toBeNull()
    })

    it('refuses a page token as a card token', () => {
        expect(openCard(sealCard(spec), 'card')).toBeNull()
        expect(openCard(sealCard({ ...spec, audience: 'card' }), 'card')).toEqual({ ...spec, audience: 'card' })
    })

    it.each(['', 'x', 'not base64 at all!', 'AQ', Buffer.alloc(40).toString('base64url')])(
        'refuses garbage: %j',
        (token) => {
            expect(openCard(token, 'page')).toBeNull()
        }
    )

    it('refuses an unknown token version', () => {
        const bytes = Buffer.from(sealCard(spec), 'base64url')
        bytes[0] = 2
        expect(openCard(bytes.toString('base64url'), 'page')).toBeNull()
    })

    it('refuses a sealed spec that fails the shape check', () => {
        const unknownTemplate = { ...spec, t: 'banner' } as unknown as CardSpec
        const longText = { ...spec, alt: 'x'.repeat(161) }
        const wrongVersion = { ...spec, v: 2 } as unknown as CardSpec
        const unknownLocale = { ...spec, locale: 'fr' } as unknown as CardSpec
        for (const bad of [unknownTemplate, longText, wrongVersion, unknownLocale]) {
            expect(openCard(sealCard(bad), 'page')).toBeNull()
        }
    })

    it('keeps the longest fixture token under 1,000 characters', () => {
        const tokens = FIXTURES.map(({ subject }) => sealCard(cardFor(subject, resolveCardLocale(subject)).spec))
        expect(Math.max(...tokens.map((token) => token.length))).toBeLessThanOrEqual(1000)
    })
})

describe('keys', () => {
    const configured = randomBytes(32).toString('base64')

    it('uses SOCIAL_PREVIEW_KEY when it is set', () => {
        expect(resolveSealKey({ SOCIAL_PREVIEW_KEY: configured, VERCEL_ENV: 'production' })).toEqual(
            new Uint8Array(Buffer.from(configured, 'base64'))
        )
    })

    it('uses the development key elsewhere', () => {
        expect(resolveSealKey({})).toHaveLength(32)
        expect(resolveSealKey({ VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'feat/x' })).toEqual(resolveSealKey({}))
    })

    it.each([
        ['production', { VERCEL_ENV: 'production', VERCEL_GIT_COMMIT_REF: 'main' }],
        ['staging', { VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'dev' }],
    ])('throws on %s without a key, so the build fails', (_name, env) => {
        expect(() => resolveSealKey(env)).toThrow('SOCIAL_PREVIEW_KEY')
    })

    it('refuses a key that is not 32 bytes', () => {
        expect(() => resolveSealKey({ SOCIAL_PREVIEW_KEY: randomBytes(16).toString('base64') })).toThrow('32 bytes')
    })

    it('fails the import on production without a key', () => {
        const saved = { ...process.env }
        Object.assign(process.env, { VERCEL_ENV: 'production' })
        delete process.env.SOCIAL_PREVIEW_KEY
        try {
            jest.isolateModules(() => {
                expect(() => require('../seal')).toThrow('SOCIAL_PREVIEW_KEY')
            })
        } finally {
            process.env = saved
        }
    })

    it('does not open a development-key token with the configured key', () => {
        const devToken = sealCard(spec)
        const saved = process.env.SOCIAL_PREVIEW_KEY
        process.env.SOCIAL_PREVIEW_KEY = configured
        try {
            jest.isolateModules(() => {
                const withKey = require('../seal') as typeof import('../seal')
                expect(withKey.openCard(devToken, 'page')).toBeNull()
                expect(withKey.openCard(withKey.sealCard(spec), 'page')).toEqual(spec)
                expect(withKey.sealCard(spec)).not.toBe(devToken)
            })
        } finally {
            if (saved === undefined) delete process.env.SOCIAL_PREVIEW_KEY
            else process.env.SOCIAL_PREVIEW_KEY = saved
        }
    })
})
