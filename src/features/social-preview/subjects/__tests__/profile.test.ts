/** @jest-environment node */
import { serverFetch } from '@/utils/api-fetch'
import { loadProfileSubject } from '../profile'

jest.mock('@/utils/api-fetch', () => ({ serverFetch: jest.fn() }))

const mockFetch = serverFetch as jest.MockedFunction<typeof serverFetch>

const PROFILE = { userId: 'u1', username: 'kkonrad', accounts: [{ identifier: '0xabc', type: 'peanut-wallet' }] }
const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })

describe('loadProfileSubject', () => {
    beforeEach(() => mockFetch.mockReset())

    it('reads the profile without auth, with a time limit, and keeps the owner’s language', async () => {
        mockFetch.mockResolvedValue(answer(200, { ...PROFILE, initiatorLocale: 'es-AR' }))

        expect(await loadProfileSubject('KKonrad')).toEqual({
            kind: 'profile',
            person: { name: 'kkonrad' },
            initiatorLocale: 'es-AR',
        })
        expect(mockFetch).toHaveBeenCalledWith(
            '/users/username/kkonrad',
            expect.objectContaining({ method: 'GET', includeAuth: false, timeoutMs: 3000 })
        )
    })

    it('reads an API without initiatorLocale (before peanut-api-ts#2550) as no language', async () => {
        mockFetch.mockResolvedValue(answer(200, PROFILE))

        expect(await loadProfileSubject('kkonrad')).toEqual({
            kind: 'profile',
            person: { name: 'kkonrad' },
            initiatorLocale: null,
        })
    })

    it.each([
        ['an unknown handle', () => mockFetch.mockResolvedValue(answer(404, { error: 'not found' }))],
        ['a server error', () => mockFetch.mockResolvedValue(answer(500, {}))],
        ['a profile of the wrong shape', () => mockFetch.mockResolvedValue(answer(200, { username: 'kkonrad' }))],
        ['a timeout', () => mockFetch.mockRejectedValue(Object.assign(new Error('timeout'), { name: 'AbortError' }))],
    ])('gives %s an unreadable subject', async (_case, arrange) => {
        arrange()
        expect(await loadProfileSubject('kkonrad')).toEqual({ kind: 'unreadable' })
    })

    it.each(['0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed', 'vitalik.eth', '..', 'tools-page', ''])(
        'does not ask the API about %p, which is no Peanut handle',
        async (segment) => {
            expect(await loadProfileSubject(segment)).toEqual({ kind: 'unreadable' })
            expect(mockFetch).not.toHaveBeenCalled()
        }
    )
})
