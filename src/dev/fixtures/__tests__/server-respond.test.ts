/**
 * @jest-environment node
 */
// node, not jsdom: the server has no window, and these answers come from the Next server.
import { fixtureHistoryEntry, fixtureServerRespond } from '@/dev/fixtures/server-respond'

const mockFixtureCookie = jest.fn<string | undefined, []>()
jest.mock('next/headers', () => ({
    cookies: async () => ({ get: () => (mockFixtureCookie() ? { value: mockFixtureCookie() } : undefined) }),
}))

const FIXTURE_SESSION = { headers: { Authorization: 'Bearer fixture' } }

async function answer(path: string, options?: RequestInit) {
    const response = await fixtureServerRespond(path, options)
    if (!response) return null
    return { status: response.status, body: await response.json() }
}

beforeEach(() => mockFixtureCookie.mockReturnValue(undefined))

describe('fixtureServerRespond', () => {
    it('answers a fixture history id from the registry, as the receipt pdf route asks for it', async () => {
        const result = await answer('/history/fixture-returned-deposit-name-mismatch?kind=ONRAMP', FIXTURE_SESSION)
        expect(result?.status).toBe(200)
        expect(result?.body).toMatchObject({
            uuid: 'fixture-returned-deposit-name-mismatch',
            status: 'REFUNDED',
            extraData: { returnReason: { code: 'name_mismatch' } },
        })
    })

    it("answers the requesting tab's fixture when several fixtures share the id", async () => {
        mockFixtureCookie.mockReturnValue('pix-receipt-send-returned')
        expect((await answer('/history/fixture-pix-send?kind=OFFRAMP'))?.body).toMatchObject({
            uuid: 'fixture-pix-send',
            status: 'REFUNDED',
        })
        mockFixtureCookie.mockReturnValue('pix-receipt-send')
        expect((await answer('/history/fixture-pix-send?kind=OFFRAMP'))?.body).toMatchObject({ status: 'COMPLETED' })
    })

    it('answers an id that a fixture only lists in its history', async () => {
        const result = await answer('/history/fixture-receipt-attachment?kind=REQUEST')
        expect(result?.status).toBe(200)
        expect(result?.body).toMatchObject({ uuid: 'fixture-receipt-attachment' })
    })

    it('keeps the fixture session token off every API', async () => {
        expect(await answer('/users/me', FIXTURE_SESSION)).toEqual({ status: 401, body: { error: 'fixture session' } })
        expect(await answer('/history/not-a-fixture?kind=SEND', FIXTURE_SESSION)).toMatchObject({ status: 401 })
    })

    it('leaves real calls to the API', async () => {
        expect(
            await fixtureServerRespond('/history/not-a-fixture?kind=SEND', {
                headers: { Authorization: 'Bearer real' },
            })
        ).toBeNull()
        expect(await fixtureServerRespond('/users/me')).toBeNull()
        expect(await fixtureServerRespond('/history/fixture-pix-send', { method: 'POST' })).toBeNull()
    })
})

describe('fixtureHistoryEntry', () => {
    it('falls back to the first fixture that has the id when the named one does not', () => {
        expect(fixtureHistoryEntry('fixture-expired-ars-deposit', 'pix-receipt-send')).toMatchObject({
            uuid: 'fixture-expired-ars-deposit',
        })
    })
})
