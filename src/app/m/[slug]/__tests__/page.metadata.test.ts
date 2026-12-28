/** @jest-environment node */
import { openCard } from '@/features/social-preview/seal'
import { generateMetadata } from '../page'

jest.mock('../MerchantLandingPage', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/LandingPage/LandingPageShell', () => ({ LandingPageShell: () => null }))
jest.mock('@/components/LandingPage/Footer', () => ({ __esModule: true, default: () => null }))

const metadataFor = (slug: string) => generateMetadata({ params: Promise.resolve({ slug }) })

describe('merchant page link preview', () => {
    it('titles the page "{merchant} × Peanut" (bug 17) and draws I3, keeping canonical and og:url', async () => {
        const metadata = await metadataFor('stain')
        const [image] = metadata.openGraph?.images as Array<{ url: string }>
        const [twitterImage] = metadata.twitter?.images as Array<{ url: string }>
        const url = new URL(image.url, 'https://peanut.me')

        expect(metadata.title).toBe('Stain Coffee × Peanut')
        expect(metadata.openGraph).toMatchObject({
            title: 'Stain Coffee × Peanut',
            url: expect.stringMatching(/\/m\/stain$/),
        })
        expect(metadata.alternates).toEqual({ canonical: '/m/stain' })
        expect(url.pathname).toBe('/api/og/page')
        expect(twitterImage.url).toBe(image.url)
        expect(openCard(url.searchParams.get('t') ?? '', 'page')).toMatchObject({
            t: 'merchant',
            name: 'Stain Coffee',
            photo: 'merchant:stain:photo',
            logo: 'merchant:stain:logo',
        })
    })

    it('gives no metadata for an unknown slug', async () => {
        expect(await metadataFor('nowhere')).toEqual({})
        expect(await metadataFor('constructor')).toEqual({})
    })
})
