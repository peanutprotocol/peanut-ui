/** @jest-environment node */
import { isValidElement } from 'react'

let mockCookie: { name: string; value: string } | null = null
let mockHeaders = new Headers({ 'user-agent': '' })
jest.mock('next/headers', () => ({
    headers: async () => mockHeaders,
    cookies: async () => ({ get: (name: string) => (mockCookie?.name === name ? mockCookie : undefined) }),
}))

const ORIGINAL_BASE_URL = process.env.NEXT_PUBLIC_BASE_URL
const params = (username: string) => ({ params: Promise.resolve({ username }) })

/** Next's redirect() and notFound() throw; their digest carries the answer the route sends. */
async function answerOf(run: () => Promise<unknown>): Promise<string> {
    try {
        const element = await run()
        return isValidElement(element) ? 'page' : 'nothing'
    } catch (error) {
        return (error as { digest?: string }).digest ?? String(error)
    }
}

beforeEach(() => {
    mockCookie = null
    mockHeaders = new Headers({ 'user-agent': '' })
})
afterAll(() => {
    process.env.NEXT_PUBLIC_BASE_URL = ORIGINAL_BASE_URL
})

describe('/c/<username>', () => {
    it('serves the OG Owls campaign without treating the slug as a creator or letting query values choose the inviter', async () => {
        const { default: CreatorPageRoute, generateMetadata } = await import('@/app/c/[username]/page')
        const { OgOwlsPage } = await import('../pages/og-owls/OgOwlsPage')
        const request = {
            ...params('og-owls'),
            searchParams: Promise.resolve({ code: 'other', utm_content: 'thread-2' }),
        }
        const element = await CreatorPageRoute(request)
        expect(element.type).toBe(OgOwlsPage)
        expect(element.props.invite).toBe(
            '/invite?code=squirrel&badge_campaign=og-owls&utm_source=twitter&utm_medium=social&utm_campaign=og-owls&utm_content=thread-2'
        )
        expect(await generateMetadata(request)).toMatchObject({
            title: 'Dear OG Owl · Peanut',
            robots: { index: false, follow: false },
        })
    })

    it('renders the page of a creator with an experiment, the variant the cookie names', async () => {
        const { default: CreatorPageRoute } = await import('@/app/c/[username]/page')
        const { CREATOR_PAGE_COMPONENTS } = await import('../page-components')
        mockCookie = { name: 'cpv_juanacervio', value: 'nita-2026-11-a.e1' }
        const element = await CreatorPageRoute(params('JuanAcervio'))
        expect(element.type).toBe(CREATOR_PAGE_COMPONENTS.juanacervio.e1)
        expect(element.props).toMatchObject({ username: 'juanacervio', variant: 'e1' })
    })

    it.each(['nobody', 'someoneelse', 'constructor'])(
        'answers a 307 to the invite of %s, who has no page',
        async (username) => {
            const { default: CreatorPageRoute } = await import('@/app/c/[username]/page')
            expect(await answerOf(() => CreatorPageRoute(params(username)))).toBe(
                `NEXT_REDIRECT;replace;/invite?code=${username};307;`
            )
        }
    )

    // The segment arrives percent-encoded, as the router hands it over.
    it.each([
        ['encoded control characters', 'a%0d%0ab'],
        ['an encoded right-to-left override', '%E2%80%AEevil'],
        ['a query in the segment', 'a%26b%3Dc'],
        ['broken percent-encoding', 'abc%'],
        ['another hyphenated slug', 'og-owls-2'],
        ['a name too short for a username', 'ab'],
    ])('is a 404 for %s, never a redirect', async (_case, segment) => {
        const { default: CreatorPageRoute } = await import('@/app/c/[username]/page')
        expect(await answerOf(() => CreatorPageRoute(params(segment)))).toBe('NEXT_HTTP_ERROR_FALLBACK;404')
    })

    it('decodes the segment once before the redirect', async () => {
        const { default: CreatorPageRoute } = await import('@/app/c/[username]/page')
        expect(await answerOf(() => CreatorPageRoute(params('N%6Fbody')))).toBe(
            'NEXT_REDIRECT;replace;/invite?code=nobody;307;'
        )
    })

    it('is noindex, nofollow with the creator title, and noindex without a page', async () => {
        const { generateMetadata } = await import('@/app/c/[username]/page')
        mockHeaders = new Headers({
            'user-agent': 'Mozilla/5.0',
            'accept-language': 'es-419',
            'x-vercel-ip-country': 'AR',
        })
        expect(await generateMetadata(params('juanacervio'))).toMatchObject({
            title: 'Invitación de Nita',
            robots: { index: false, follow: false },
        })
        expect(await generateMetadata(params('someoneelse'))).toEqual({ robots: { index: false, follow: false } })
    })

    // bug 5: the creator page had the generic card and title
    it('shows the creator card (I2) in the page language, and the site default for the company account', async () => {
        const { generateMetadata } = await import('@/app/c/[username]/page')
        const { openCard } = await import('@/features/social-preview/seal')
        const cardOf = async (username: string) => {
            const metadata = await generateMetadata(params(username))
            const [image] = metadata.openGraph?.images as Array<{ url: string }>
            const [twitterImage] = metadata.twitter?.images as Array<{ url: string }>
            expect(twitterImage.url).toBe(image.url)
            const url = new URL(image.url, 'https://peanut.me')
            return {
                metadata,
                spec: openCard(url.searchParams.get('t') ?? '', url.pathname === '/api/og/card' ? 'card' : 'page'),
            }
        }
        mockHeaders = new Headers({ 'user-agent': 'Mozilla/5.0', 'accept-language': 'es-AR' })

        const nita = await cardOf('juanacervio')
        expect(nita.spec).toMatchObject({ t: 'creator', locale: 'es-AR', cta: 'Sumate con Nita' })
        expect(nita.metadata).toMatchObject({
            description: 'Yo cobro del exterior con Peanut.',
            openGraph: { title: 'Invitación de Nita' },
        })

        // the tab keeps the page title; the preview names no inviter, as nobody invited the reader
        const squirrel = await cardOf('squirrel')
        expect(squirrel.spec).toMatchObject({ t: 'default', locale: 'es-AR' })
        expect(JSON.stringify([squirrel.spec, squirrel.metadata])).not.toMatch(/squirrel/i)
        expect(squirrel.metadata.title).toBe('Peanut no es un banco')

        // a crawler gets English (landing-page rule, ruling 5)
        mockHeaders = new Headers({ 'user-agent': 'WhatsApp/2.23', 'accept-language': 'es-AR' })
        expect((await cardOf('juanacervio')).spec).toMatchObject({ t: 'creator', locale: 'en', cta: 'Join with Nita' })
    })

    it('titles the tab in the page language, English for crawlers and unsupported languages', async () => {
        const { generateMetadata } = await import('@/app/c/[username]/page')
        const title = async (headers: Record<string, string>) => {
            mockHeaders = new Headers(headers)
            return (await generateMetadata(params('juanacervio'))).title
        }
        expect(await title({ 'user-agent': 'Mozilla/5.0', 'accept-language': 'pt-BR' })).toBe('Convite da Nita')
        expect(await title({ 'user-agent': 'Mozilla/5.0', 'accept-language': 'en-US' })).toBe('Nita’s invite')
        expect(await title({ 'user-agent': 'Mozilla/5.0', 'accept-language': 'de-DE' })).toBe('Nita’s invite')
        expect(await title({ 'user-agent': 'WhatsApp/2.23', 'accept-language': 'es-AR' })).toBe('Nita’s invite')
    })

    it('hands the page the language of the landing-page rule', async () => {
        const { default: CreatorPageRoute } = await import('@/app/c/[username]/page')
        mockCookie = { name: 'cpv_juanacervio', value: 'nita-2026-11-a.g2' }
        mockHeaders = new Headers({ 'user-agent': 'Mozilla/5.0', 'accept-language': 'es-MX,es;q=0.9' })
        expect((await CreatorPageRoute(params('juanacervio'))).props.locale).toBe('es-419')
    })
})

describe('/c/<username>/preview/<variant>', () => {
    async function previewAnswer(baseUrl: string, username: string, variant: string) {
        process.env.NEXT_PUBLIC_BASE_URL = baseUrl
        jest.resetModules()
        const { default: PreviewRoute } = await import('@/app/c/[username]/preview/[variant]/page')
        return answerOf(() => PreviewRoute({ params: Promise.resolve({ username, variant }) }))
    }

    it('is a 404 on peanut.me', async () => {
        expect(await previewAnswer('https://peanut.me', 'juanacervio', 'g2')).toBe('NEXT_HTTP_ERROR_FALLBACK;404')
    })

    it('renders any variant elsewhere, and a 404 for one that does not exist', async () => {
        expect(await previewAnswer('https://staging.peanut.me', 'juanacervio', 'g2')).toBe('page')
        expect(await previewAnswer('https://staging.peanut.me', 'juanacervio', 'zz')).toBe(
            'NEXT_HTTP_ERROR_FALLBACK;404'
        )
    })
})
