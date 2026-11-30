/**
 * @jest-environment node
 */
// node, not jsdom: the server has no window, and these answers come from the Next server.
import { fixtureServerRespond } from '@/dev/fixtures/server-respond'

const FIXTURE_SESSION = { headers: { Authorization: 'Bearer fixture' } }

async function answer(path: string, options?: RequestInit) {
    const response = fixtureServerRespond(path, options)
    if (!response) return null
    return { status: response.status, body: await response.json() }
}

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

    it('merges a partial fixture entry onto the demo entry, as the tab does', async () => {
        const result = await answer('/history/fixture-pix-send?kind=OFFRAMP')
        expect(result?.status).toBe(200)
        expect(result?.body).toMatchObject({ uuid: 'fixture-pix-send' })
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

    it('leaves real calls to the API', () => {
        expect(
            fixtureServerRespond('/history/not-a-fixture?kind=SEND', { headers: { Authorization: 'Bearer real' } })
        ).toBeNull()
        expect(fixtureServerRespond('/users/me')).toBeNull()
        expect(fixtureServerRespond('/history/fixture-pix-send', { method: 'POST' })).toBeNull()
    })
})
