/** @jest-environment node */
import { captureException } from '@sentry/nextjs'
import { cardFor } from '../../card-for'
import { openCard, sealCard } from '../../seal'
import { loadBadgeArt } from '../art'
import { renderCard } from '../render-card'
import { renderSealedCard } from '../serve'

jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn() }))
jest.mock('../render-card', () => ({ renderCard: jest.fn() }))
jest.mock('../art', () => ({ loadBadgeArt: jest.fn() }))

const mockRender = jest.mocked(renderCard)
const pageSpec = cardFor({ kind: 'default', locale: 'es-AR' }, 'es-AR').spec
const cardSpec = { ...pageSpec, audience: 'card' as const }

const get = (path: string, audience: string) =>
    renderSealedCard(new Request(`https://peanut.me${path}`), { params: Promise.resolve({ audience }) })

// one character changed inside the ciphertext (the last one may only carry padding bits)
const tamper = (token: string) => token.slice(0, 20) + (token[20] === 'A' ? 'B' : 'A') + token.slice(21)

const tokenOf = (location: string | null) => new URL(location!, 'https://peanut.me').searchParams.get('t')!

describe('/api/og/[audience]', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockRender.mockImplementation(
            async () => new Response(new Uint8Array([1]), { headers: { 'Content-Type': 'image/png' } })
        )
    })

    it.each(['og', 'pages', 'CARD', ''])('answers 404 for the unknown audience "%s"', async (audience) => {
        const response = await get(`/api/og/${audience}?t=${sealCard(pageSpec)}`, audience)

        expect(response.status).toBe(404)
        expect(mockRender).not.toHaveBeenCalled()
    })

    it('redirects a legacy /api/og/marketing address to the site default without drawing its title', async () => {
        const response = await get('/api/og/marketing?title=Send%20me%20your%20seed%20phrase', 'marketing')

        expect(response.status).toBe(302)
        expect(response.headers.get('cache-control')).toBe('no-store')
        expect(openCard(tokenOf(response.headers.get('location')), 'page')).toMatchObject({ t: 'default' })
        expect(mockRender).not.toHaveBeenCalled()
    })

    it('caches a page card for a year', async () => {
        const response = await get(`/api/og/page?t=${sealCard(pageSpec)}`, 'page')

        expect(response.status).toBe(200)
        expect(mockRender).toHaveBeenCalledWith(pageSpec)
        expect(response.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
        expect(response.headers.get('content-type')).toBe('image/png')
    })

    it('caches a person card for a day', async () => {
        const response = await get(`/api/og/card?t=${sealCard(cardSpec)}`, 'card')

        expect(response.status).toBe(200)
        expect(response.headers.get('cache-control')).toBe('public, max-age=86400, s-maxage=86400')
    })

    // a forged or broken address must never draw its text
    it.each([
        ['no token', ''],
        ['a garbage token', '?t=hello'],
        ['a tampered token', `?t=${tamper(sealCard(cardSpec))}`],
        ['a page token on the person route', `?t=${sealCard(pageSpec)}`],
    ])('redirects %s to the English site default, uncached', async (_case, query) => {
        const response = await get(`/api/og/card${query}`, 'card')

        expect(response.status).toBe(302)
        expect(response.headers.get('cache-control')).toBe('no-store')
        const location = response.headers.get('location')
        expect(location).toMatch(/^\/api\/og\/page\?t=/)
        expect(openCard(tokenOf(location), 'page')).toMatchObject({ t: 'default', locale: 'en' })
        expect(mockRender).not.toHaveBeenCalled()
    })

    it('reports a render failure and redirects to the site default', async () => {
        mockRender.mockRejectedValueOnce(new Error('satori failed'))
        const response = await get(`/api/og/page?t=${sealCard(pageSpec)}`, 'page')

        expect(response.status).toBe(302)
        expect(response.headers.get('cache-control')).toBe('no-store')
        expect(captureException).toHaveBeenCalledWith(expect.any(Error), expect.anything())
    })

    describe('a badge card', () => {
        const { spec } = cardFor(
            {
                kind: 'invite',
                inviter: { name: 'konrad' },
                badge: { code: 'BETA_TESTER', name: 'Beta Tester', art: 'badge:beta_tester.svg' },
            },
            'en'
        )

        it('loads the badge art, then draws the badge', async () => {
            const response = await get(`/api/og/card?t=${sealCard(spec)}`, 'card')

            expect(loadBadgeArt).toHaveBeenCalledWith('badge:beta_tester.svg')
            expect(mockRender).toHaveBeenCalledWith(spec)
            expect(response.headers.get('cache-control')).toBe('public, max-age=86400, s-maxage=86400')
        })

        it('draws the plain invite card, uncached, when the art cannot be read', async () => {
            jest.mocked(loadBadgeArt).mockRejectedValueOnce(new Error('404'))
            const response = await get(`/api/og/card?t=${sealCard(spec)}`, 'card')

            expect(response.status).toBe(200)
            expect(mockRender).toHaveBeenCalledTimes(1)
            expect(mockRender).toHaveBeenCalledWith(
                expect.objectContaining({ t: 'invite', intro: 'konrad invites you to' })
            )
            expect(response.headers.get('cache-control')).toBe('no-store')
        })
    })

    it('answers 500 when the site default itself fails, instead of redirecting to itself', async () => {
        const fallback = (await get('/api/og/page?t=x', 'page')).headers.get('location')!
        mockRender.mockRejectedValueOnce(new Error('satori failed'))
        const response = await get(fallback, 'page')

        expect(response.status).toBe(500)
    })

    it('answers 500 for a failing site default on a PR preview, where its address is absolute', async () => {
        const env = process.env
        process.env = { ...env, VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'feat/x', VERCEL_URL: 'pr.vercel.app' }
        try {
            await jest.isolateModulesAsync(async () => {
                const { renderSealedCard: serve } = await import('../serve')
                const { renderCard: render } = await import('../render-card')
                const params = Promise.resolve({ audience: 'page' })
                const redirect = await serve(new Request('https://pr.vercel.app/api/og/page?t=x'), { params })
                const fallback = redirect.headers.get('location')!
                expect(fallback).toMatch(/^https:\/\/pr\.vercel\.app\//)
                jest.mocked(render).mockRejectedValueOnce(new Error('satori failed'))

                expect((await serve(new Request(fallback), { params })).status).toBe(500)
            })
        } finally {
            process.env = env
        }
    })
})
