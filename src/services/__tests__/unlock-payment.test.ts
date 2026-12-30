import { UnlockBindRefusedError } from '@/utils/unlock-bind-refused'
import { bindUnlockOperation, holdUnlockPayment, releaseUnlockPayment } from '../unlock-payment'

const mockFetch = jest.fn()
jest.mock('@/utils/api-fetch', () => ({ apiFetch: (...args: unknown[]) => mockFetch(...args) }))

const answer = (status: number, body: unknown) => ({
    ok: status < 400,
    status,
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => body,
    text: async () => JSON.stringify(body),
})

beforeEach(() => mockFetch.mockReset())

test('the hold answers what is left to pay', async () => {
    mockFetch.mockResolvedValue(answer(200, { amountUsd: '6' }))
    expect(await holdUnlockPayment('charge', 'hold')).toEqual({ amountUsd: '6' })
    const [path, options] = mockFetch.mock.calls[0]
    expect(path).toBe('/users/kyc-gate/unlock-payment/hold')
    expect(JSON.parse(options.body)).toEqual({ chargeId: 'charge', holdId: 'hold', version: 2 })
})

test('409 means that another payment is on its way; any other failure or answer throws, so nothing is signed', async () => {
    mockFetch.mockResolvedValue(answer(409, { error: 'on its way', code: 'unlock_payment_held' }))
    expect(await holdUnlockPayment('charge', 'hold')).toBeNull()
    for (const failed of [answer(503, { error: 'x' }), answer(200, {}), answer(200, { amountUsd: '0' })]) {
        mockFetch.mockResolvedValue(failed)
        await expect(holdUnlockPayment('charge', 'hold')).rejects.toThrow()
    }
})

test('giving the hold back fails loudly, so the app keeps its id', async () => {
    mockFetch.mockResolvedValue(answer(204, null))
    await releaseUnlockPayment('hold')
    expect(mockFetch).toHaveBeenCalledWith('/users/kyc-gate/unlock-payment/hold/hold', { method: 'DELETE' })
    mockFetch.mockResolvedValue(answer(503, {}))
    await expect(releaseUnlockPayment('hold')).rejects.toThrow()
})

test('an unsupported hold route never blocks the next checkout on cleanup', async () => {
    mockFetch.mockResolvedValue(answer(404, {}))
    expect(await holdUnlockPayment('charge', 'hold')).toBe('unsupported')
    await expect(releaseUnlockPayment('hold')).resolves.toBeUndefined()
})

test('a refused operation binding stops the broadcast', async () => {
    mockFetch.mockResolvedValue(answer(409, {}))
    await expect(bindUnlockOperation('charge', 'hold', 'op')).rejects.toBeInstanceOf(UnlockBindRefusedError)
    expect(mockFetch).toHaveBeenCalledWith(
        '/users/kyc-gate/unlock-payment/hold/hold/operation',
        expect.objectContaining({ method: 'POST', body: JSON.stringify({ chargeId: 'charge', userOpHash: 'op' }) })
    )
})
