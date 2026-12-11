/** @jest-environment node */
/**
 * A payment link is previewed in WhatsApp, X and Telegram before anyone taps
 * it. Both routes that serve it (/<recipient> and /pay/<recipient>) build one
 * card from the request behind the link, and never index a person's link.
 */
import type { Metadata } from 'next'
import { openCard } from '@/features/social-preview/seal'
import { loadRequestSubject } from '@/features/social-preview/subjects/request'
import { requestLinkMetadata } from '../request-link-metadata'

jest.mock('@/features/social-preview/subjects/request', () => ({ loadRequestSubject: jest.fn() }))

const mockLoad = loadRequestSubject as jest.MockedFunction<typeof loadRequestSubject>
const NOINDEX = { robots: { index: false, follow: false }, alternates: { canonical: null } }
const REQUEST_ID = '3f2b8c1e-5d4a-4e6b-9c7d-1a2b3c4d5e6f'

const card = (metadata: Metadata) => {
    const url = new URL((metadata.openGraph?.images as { url: string }[])[0].url, 'https://peanut.me')
    return { url, spec: openCard(url.searchParams.get('t')!, url.pathname === '/api/og/card' ? 'card' : 'page') }
}

describe('requestLinkMetadata', () => {
    beforeEach(() => mockLoad.mockReset())

    it('gives a request link its card and title, noindexed, with the same image for X', async () => {
        mockLoad.mockResolvedValue({
            kind: 'request',
            status: 'open',
            requester: { name: 'konrad' },
            asked: { amount: '120', currency: 'USD' },
            received: { amount: '84', currency: 'USD' },
            payers: 7,
            initiatorLocale: 'es-AR',
        })
        const metadata = await requestLinkMetadata(['konrad'], { id: REQUEST_ID })
        const { url, spec } = card(metadata)

        expect(mockLoad).toHaveBeenCalledWith({ segments: ['konrad'], id: REQUEST_ID })
        expect(metadata).toMatchObject({ title: 'El pozo de konrad: USD 84 de USD 120', ...NOINDEX })
        expect(spec).toMatchObject({ t: 'pot', locale: 'es-AR' })
        expect(metadata.twitter).toMatchObject({ images: [{ url: url.pathname + url.search }] })
    })

    it('passes the charge id and the URL segments to the loader', async () => {
        mockLoad.mockResolvedValue({ kind: 'unreadable' })
        await requestLinkMetadata(['konrad', '5usdc'], { chargeId: 'abc' })
        expect(mockLoad).toHaveBeenCalledWith({ segments: ['konrad', '5usdc'], chargeId: 'abc' })
    })

    it('gives a link it cannot read the English site default, noindexed', async () => {
        mockLoad.mockResolvedValue({ kind: 'unreadable' })
        const metadata = await requestLinkMetadata(['konrad', '10eth'], {})

        expect(metadata).toMatchObject({ title: 'Peanut', ...NOINDEX })
        expect(card(metadata).spec).toMatchObject({ t: 'default', locale: 'en' })
    })

    it.each([
        ['no recipient', undefined],
        ['a reserved route', ['send']],
        ['a segment that cannot be a recipient', ['es-ar']],
    ])('leaves %s to the not-found page: no card, no lookup', async (_case, segments) => {
        expect(await requestLinkMetadata(segments, {})).toEqual(NOINDEX)
        expect(mockLoad).not.toHaveBeenCalled()
    })
})
