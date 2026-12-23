/** @jest-environment node */
import { serverFetch } from '@/utils/api-fetch'
import { resolveAddressToUsername } from '@/utils/ens.utils'
import { loadClaimSubject } from '../claim'

jest.mock('@/utils/api-fetch', () => ({ serverFetch: jest.fn() }))
jest.mock('@/utils/ens.utils', () => ({ resolveAddressToUsername: jest.fn() }))

const mockFetch = serverFetch as jest.MockedFunction<typeof serverFetch>
const mockEns = resolveAddressToUsername as jest.MockedFunction<typeof resolveAddressToUsername>

const ARB_USDC = '0xaf88d065e77c8cc2239327c5edb3a432268e5831'
const SENDER = '0xaBC5211D86a01c2dD50797ba7B5b32e3C1167F9f'
// GET /send-links?c&v&i as staging answers it: the amount in token units, as the API's BigInt envelope
const PREVIEW = {
    chainId: '42161',
    depositIdx: 159,
    contractVersion: 'v4.4',
    status: 'completed',
    amount: { '@type': 'BigInt', value: '50000000' },
    tokenAddress: ARB_USDC,
    senderAddress: SENDER,
    sender: { username: 'oscar' },
}
const QUERY = { c: '42161', v: 'v4.4', i: '159' }
const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })

describe('loadClaimSubject', () => {
    beforeEach(() => {
        mockFetch.mockReset()
        mockEns.mockReset()
    })

    it('reads the link without auth, with a time limit, and keeps the sender’s language and the day it was sent', async () => {
        mockFetch.mockResolvedValue(
            answer(200, { ...PREVIEW, initiatorLocale: 'es-AR', createdAt: '2026-12-08T14:05:00.000Z' })
        )

        expect(await loadClaimSubject(QUERY)).toEqual({
            kind: 'claim',
            status: 'open',
            sender: { name: 'oscar', address: SENDER },
            amount: { amount: '50', currency: 'USD' },
            sentOn: '2026-12-08T14:05:00.000Z',
            initiatorLocale: 'es-AR',
        })
        expect(mockFetch).toHaveBeenCalledWith(
            '/send-links?c=42161&v=v4.4&i=159',
            expect.objectContaining({ method: 'GET', includeAuth: false, timeoutMs: 3000 })
        )
        expect(mockEns).not.toHaveBeenCalled()
    })

    it('reads an API without initiatorLocale and createdAt (before peanut-api-ts#2550) as no language and no date', async () => {
        mockFetch.mockResolvedValue(answer(200, PREVIEW))

        expect(await loadClaimSubject(QUERY)).toMatchObject({ initiatorLocale: null, sentOn: undefined })
    })

    it.each([
        ['completed', 'open'],
        ['CLAIMING', 'open'],
        ['CLAIMED', 'claimed'],
        ['CANCELLED', 'cancelled'],
    ])('maps the status %s to %s', async (status, cardStatus) => {
        mockFetch.mockResolvedValue(answer(200, { ...PREVIEW, status }))
        expect(await loadClaimSubject(QUERY)).toMatchObject({ kind: 'claim', status: cardStatus })
    })

    it('takes the first value of a repeated param, as the page does', async () => {
        mockFetch.mockResolvedValue(answer(200, PREVIEW))
        await loadClaimSubject({ c: ['42161', '1'], v: ['v4.4', 'v4.3'], i: ['159', '2'] })
        expect(mockFetch).toHaveBeenCalledWith('/send-links?c=42161&v=v4.4&i=159', expect.anything())
    })

    it.each([
        [{ c: '42161', i: '7' }, 'c=42161&v=v4.4&i=7'],
        [{ c: '42161', i: ['7', '8'] }, 'c=42161&v=v4.4&i=7'],
        [{ c: '42161', v: 'undefined', i: '7' }, 'c=42161&v=v4.4&i=7'],
        [{ c: '421614', i: '7' }, 'c=421614&v=v4.3&i=7'],
    ])('reads %p, a link without a version, at the version the page opens', async (query, lookup) => {
        mockFetch.mockResolvedValue(answer(200, PREVIEW))
        await loadClaimSubject(query)
        expect(mockFetch).toHaveBeenCalledWith(`/send-links?${lookup}`, expect.anything())
    })

    it('gives no amount for a token that is no USD stablecoin, or for dust under a cent', async () => {
        mockFetch.mockResolvedValue(
            answer(200, { ...PREVIEW, tokenAddress: '0x0000000000000000000000000000000000000000' })
        )
        expect(await loadClaimSubject(QUERY)).toMatchObject({ kind: 'claim', amount: undefined })

        mockFetch.mockResolvedValue(answer(200, { ...PREVIEW, amount: { '@type': 'BigInt', value: '4000' } }))
        expect(await loadClaimSubject(QUERY)).toMatchObject({ kind: 'claim', amount: undefined })
    })

    it('names a sender without a handle by their Peanut ENS name, else by address', async () => {
        // a fresh body per call: a Response is read once
        mockFetch.mockImplementation(async () => answer(200, { ...PREVIEW, sender: null }))
        mockEns.mockResolvedValue('maria')
        expect(await loadClaimSubject(QUERY)).toMatchObject({ sender: { name: 'maria', address: SENDER } })

        mockEns.mockResolvedValue(null)
        expect(await loadClaimSubject(QUERY)).toMatchObject({ sender: { name: undefined, address: SENDER } })
    })

    it('stops waiting for ENS after 3 s', async () => {
        jest.useFakeTimers()
        try {
            mockFetch.mockResolvedValue(answer(200, { ...PREVIEW, sender: null }))
            mockEns.mockReturnValue(new Promise(() => {}))
            const subject = loadClaimSubject(QUERY)
            await jest.advanceTimersByTimeAsync(3000)
            expect(await subject).toMatchObject({ sender: { name: undefined, address: SENDER } })
        } finally {
            jest.useRealTimers()
        }
    })

    it.each([
        ['an unknown link', () => mockFetch.mockResolvedValue(answer(404, { error: 'Send link not found' }))],
        ['a spent lookup budget', () => mockFetch.mockResolvedValue(answer(429, {}))],
        ['a link still being made', () => mockFetch.mockResolvedValue(answer(200, { ...PREVIEW, status: 'creating' }))],
        ['a failed link', () => mockFetch.mockResolvedValue(answer(200, { ...PREVIEW, status: 'FAILED' }))],
        [
            'a status the card does not know',
            () => mockFetch.mockResolvedValue(answer(200, { ...PREVIEW, status: 'NEW' })),
        ],
        ['an amount of the wrong shape', () => mockFetch.mockResolvedValue(answer(200, { ...PREVIEW, amount: 50 }))],
        ['a timeout', () => mockFetch.mockRejectedValue(Object.assign(new Error('timeout'), { name: 'AbortError' }))],
    ])('gives %s an unreadable subject', async (_case, arrange) => {
        arrange()
        expect(await loadClaimSubject(QUERY)).toEqual({ kind: 'unreadable' })
    })

    it.each([
        [{}],
        [{ c: '42161' }],
        [{ i: '159' }],
        [{ c: '42161', i: '1;drop' }],
        [{ c: 'abc', i: '1' }],
        [{ c: '42161', i: '1', v: 'v4&x=1' }],
        [{ c: ['', '42161'], i: '1' }],
        // no vault on this chain, so no version to assume
        [{ c: '999999', i: '1' }],
    ])('does not ask the API about %p', async (query) => {
        expect(await loadClaimSubject(query)).toEqual({ kind: 'unreadable' })
        expect(mockFetch).not.toHaveBeenCalled()
    })
})
