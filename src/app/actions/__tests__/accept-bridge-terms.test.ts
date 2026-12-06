/** TASK-25694: the record of Bridge's terms accepted on our screen, and when the account opens without it. */
import { acceptBridgeTerms } from '../users'

const serverFetch = jest.fn()
jest.mock('@/utils/api-fetch', () => ({ serverFetch: (...args: unknown[]) => serverFetch(...args) }))
jest.mock('@/utils/sentry-lazy', () => ({ captureException: jest.fn() }))

const jsonResponse = (status: number, body: unknown) => ({
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => body,
    text: async () => JSON.stringify(body),
    clone() {
        return this
    },
})

beforeEach(() => serverFetch.mockReset())

it('records the acceptance', async () => {
    serverFetch.mockResolvedValue(jsonResponse(200, { accepted: true }))
    await expect(acceptBridgeTerms()).resolves.toEqual({ accepted: true })
    expect(serverFetch).toHaveBeenCalledWith('/users/kyc/bridge-terms', expect.objectContaining({ method: 'POST' }))
})

it.each([
    [409, { error: 'x', code: 'customer_exists' }],
    [409, { error: 'x', code: 'residence_unknown' }],
    // an API from before the route
    [404, { error: 'Not Found' }],
])('%s %p: nothing to record, the account opens as before', async (status, body) => {
    serverFetch.mockResolvedValue(jsonResponse(status, body))
    await expect(acceptBridgeTerms()).resolves.toEqual({ accepted: false, nothingToAccept: true })
})

it('a failed record says so, and the tap stops there', async () => {
    serverFetch.mockResolvedValue(jsonResponse(500, { error: 'The acceptance could not be saved. Try again.' }))
    await expect(acceptBridgeTerms()).resolves.toEqual({ accepted: false })
    serverFetch.mockRejectedValue(new Error('offline'))
    await expect(acceptBridgeTerms()).resolves.toEqual({ accepted: false })
})
