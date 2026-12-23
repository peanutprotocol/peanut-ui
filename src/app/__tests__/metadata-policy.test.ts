import type { Metadata } from 'next'

jest.mock('next/font/google', () => ({
    Roboto_Flex: () => ({ variable: '--font-roboto' }),
}))
jest.mock('next/font/local', () => ({
    __esModule: true,
    default: () => ({ variable: '--font-local' }),
}))
jest.mock('next/script', () => ({ __esModule: true, default: jest.fn() }))
jest.mock('../ClientProviders', () => ({ ClientProviders: jest.fn() }))
jest.mock('../../styles/globals.css', () => ({}))
jest.mock('@/components/Marketing/mdx/Hero', () => ({ Hero: jest.fn() }))
jest.mock('../[locale]/(marketing)/status/StatusBoard', () => ({ StatusBanner: jest.fn(), StatusBoard: jest.fn() }))
jest.mock('@/constants/general.consts', () => ({
    BASE_URL: 'https://peanut.me',
    PEANUT_API_URL: 'https://api.peanut.me',
}))

import { metadata as lpMetadata } from '../lp/layout'
import { DEFAULT_LOCALE, FULL_SITE_LOCALES } from '@/i18n/types'
import { generateMetadata as statusMetadata } from '../[locale]/(marketing)/status/page'
import { landingMetadata } from '@/lib/seo/landing'
import { starLpMetadata } from '@/components/Marketing/StarLp/starLpMetadata'
import { metadata as homeMetadata } from '../(mobile-ui)/home/layout'
import { metadata as kycSuccessMetadata } from '../kyc/success/layout'
import { metadata as appMetadata } from '../app/layout'
import { metadata as qrCodeMetadata } from '../(mobile-ui)/qr/[code]/layout'
import { openCard } from '@/features/social-preview/seal'

const ORIGINAL_BASE_URL = process.env.NEXT_PUBLIC_BASE_URL

async function rootMetadataFor(baseUrl?: string) {
    jest.resetModules()
    if (baseUrl === undefined) delete process.env.NEXT_PUBLIC_BASE_URL
    else process.env.NEXT_PUBLIC_BASE_URL = baseUrl

    return (await import('../layout')).metadata
}

describe('route metadata ownership', () => {
    afterEach(() => {
        if (ORIGINAL_BASE_URL === undefined) delete process.env.NEXT_PUBLIC_BASE_URL
        else process.env.NEXT_PUBLIC_BASE_URL = ORIGINAL_BASE_URL
    })

    it.each(['https://peanut.me', 'https://peanut.me/'])(
        'keeps the explicitly configured production root layout route-neutral (%s)',
        async (baseUrl) => {
            const rootMetadata = await rootMetadataFor(baseUrl)

            expect(rootMetadata.alternates).toBeUndefined()
            expect(rootMetadata.robots).toBeUndefined()
        }
    )

    it.each([
        undefined,
        '',
        'https://staging.peanut.me',
        'https://preview.example.vercel.app',
        'https://peanut.example.org',
        'https://peanut.me.evil.example',
    ])('fails closed when the production origin is not explicit (%s)', async (baseUrl) => {
        const rootMetadata = await rootMetadataFor(baseUrl)

        expect(rootMetadata.robots).toEqual({ index: false, follow: false })
    })

    it.each(FULL_SITE_LOCALES)('lets the public %s status page inherit the root indexing policy', async (locale) => {
        const metadata = await statusMetadata({ params: Promise.resolve({ locale }) })

        expect(metadata.robots).toBeUndefined()
        expect(metadata.alternates?.languages).not.toHaveProperty('zh-Hans')
        expect(metadata.alternates?.canonical).toBe(`/${locale}/status`)
        expect(metadata.alternates?.languages).toMatchObject({ en: 'https://peanut.me/en/status' })
    })

    it('keeps the Chinese status fallback out of search', async () => {
        const metadata = await statusMetadata({ params: Promise.resolve({ locale: 'zh-hans' as const }) })
        expect(metadata.robots).toMatchObject({ index: false })
        expect(metadata.alternates?.canonical).toBe('/en/status')
    })

    it('lets public landing leaves own their canonical URLs', () => {
        expect(landingMetadata('zh-hans')).toMatchObject({
            openGraph: { locale: 'zh_CN' },
            alternates: {
                canonical: '/zh-hans',
                languages: { 'zh-Hans': 'https://peanut.me/zh-hans', 'x-default': 'https://peanut.me/' },
            },
        })
        expect(landingMetadata(DEFAULT_LOCALE).alternates).toMatchObject({ canonical: '/' })
        expect(lpMetadata.alternates).toEqual({ canonical: '/' })
    })
})

/** The template id of the card a page's og:image draws */
function cardTemplate(metadata: Metadata): string | undefined {
    const [image] = metadata.openGraph?.images as { url: string }[]
    const token = new URL(image.url, 'https://peanut.me').searchParams.get('t')!
    return openCard(token, 'page')?.t
}

describe('entry page previews', () => {
    it('gives /lp the English landing title, description and card', () => {
        const landing = landingMetadata(DEFAULT_LOCALE)

        expect(lpMetadata.title).toBe(landing.title)
        expect(lpMetadata.description).toBe(landing.description)
        expect(lpMetadata.openGraph?.images).toEqual(landing.openGraph?.images)
        expect(lpMetadata.twitter?.images).toEqual(landing.twitter?.images)
    })

    it('gives /app its own title and the app card (I5), and keeps it out of search', () => {
        expect(appMetadata.title).toBe('Get the Peanut app')
        expect(cardTemplate(appMetadata)).toBe('app')
        expect(appMetadata.twitter).toMatchObject({ card: 'summary_large_image' })
        expect(appMetadata.robots).toEqual({ index: false, follow: false })
    })

    it('gives /qr/<code> the site default card and keeps it out of search', () => {
        expect(cardTemplate(qrCodeMetadata)).toBe('default')
        expect(qrCodeMetadata.twitter).toMatchObject({ card: 'summary_large_image' })
        expect(qrCodeMetadata.robots).toEqual({ index: false, follow: false })
    })
})

// Safari shows the Smart App Banner on public pages only; app-argument is the canonical URL.
describe('Smart App Banner', () => {
    const banner = (appArgument: string) => ({ appId: '6786373552', appArgument })

    it.each([
        ['en', 'https://peanut.me/'],
        ['es-419', 'https://peanut.me/es-419'],
        ['es-ar', 'https://peanut.me/es-ar'],
        ['pt-br', 'https://peanut.me/pt-br'],
        ['zh-hans', 'https://peanut.me/zh-hans'],
    ] as const)('is on the %s landing', (locale, url) => {
        expect(landingMetadata(locale).itunes).toEqual(banner(url))
    })

    it('is on the /lp alias, pointing at the canonical landing', () => {
        expect(lpMetadata.itunes).toEqual(banner('https://peanut.me/'))
    })

    it('is on star LPs, including the one that shares the /request prefix', () => {
        const meta = starLpMetadata({ title: 'Request links | Peanut', description: 'd', path: '/request-links' })
        expect(meta.itunes).toEqual(banner('https://peanut.me/request-links'))
    })

    it('is on localized marketing pages', async () => {
        const meta = await statusMetadata({ params: Promise.resolve({ locale: 'es-419' }) })
        expect(meta.itunes).toEqual(banner('https://peanut.me/es-419/status'))
    })

    it('is not on app routes or the root layout', async () => {
        expect(homeMetadata.itunes).toBeUndefined()
        expect(kycSuccessMetadata.itunes).toBeUndefined()
        expect((await rootMetadataFor('https://peanut.me')).itunes).toBeUndefined()
    })
})
