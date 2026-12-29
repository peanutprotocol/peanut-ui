/** @jest-environment node */
import { serverFetch } from '@/utils/api-fetch'
import { openCardOrder, readCardOrderProgress } from '../kyc-card-step'

jest.mock('@/utils/api-fetch', () => ({ serverFetch: jest.fn(), apiFetch: jest.fn() }))
const mockFetch = serverFetch as jest.Mock
const answer = (status: number, body: unknown) =>
    mockFetch.mockResolvedValue(new Response(JSON.stringify(body), { status }))

const { signal } = new AbortController()
beforeEach(() => mockFetch.mockReset())

test('opens the order without sending an amount or a wallet, and keeps the pay link out of telemetry', async () => {
    const order = { provider: 'Crossmint', progress: 'waiting', checkoutUrl: 'https://www.crossmint.com/x' }
    answer(200, order)
    await expect(openCardOrder(signal)).resolves.toEqual(order)
    const [, options] = mockFetch.mock.calls[0]
    expect(options).toMatchObject({ method: 'POST', redactTelemetry: true, signal })
    // the fetch layer would send a second POST by itself
    expect(options.idempotent).toBeUndefined()
    expect(options.body).toBeUndefined()
})

test('409 is "not available", for the order and for its progress', async () => {
    answer(409, { code: 'card_step_unavailable' })
    await expect(openCardOrder(signal)).resolves.toBeNull()
    answer(409, { code: 'card_step_unavailable' })
    await expect(readCardOrderProgress(signal)).resolves.toBeNull()
})

test('a server error and an unknown progress throw, so the screen never shows a made-up state', async () => {
    answer(503, { userMessage: 'Try again' })
    await expect(openCardOrder(signal)).rejects.toThrow()
    answer(200, { progress: 'paid' })
    await expect(readCardOrderProgress(signal)).rejects.toThrow()
})
