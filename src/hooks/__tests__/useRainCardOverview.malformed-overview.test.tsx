import { renderHook, waitFor } from '@testing-library/react'
import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useRainCardOverview } from '@/hooks/useRainCardOverview'
import { captureMessage } from '@/utils/sentry-lazy'

// Release 171 chaos test: GET /rain/cards answering 200 with `{}` or without
// `cards` crashed every card screen. The real rainApi runs here over those
// bodies: the hook reports a failed read and no overview, so the card page
// shows its load error with Retry.

const mockFetchWithSentry = jest.fn()
jest.mock('@/utils/sentry.utils', () => ({
    fetchWithSentry: (...args: unknown[]) => mockFetchWithSentry(...args),
}))
jest.mock('@/utils/sentry-lazy', () => ({ captureMessage: jest.fn(), captureException: jest.fn() }))
jest.mock('js-cookie', () => ({ __esModule: true, default: { get: () => 'jwt-abc' } }))
jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: { user: { userId: 'user-1' } } }) }))

const jsonResponse = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as unknown as Response

function renderOverview() {
    const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0, retryDelay: 0 } } })
    const wrapper = ({ children }: { children: React.ReactNode }) =>
        React.createElement(QueryClientProvider, { client }, children)
    return { ...renderHook(() => useRainCardOverview(), { wrapper }), client }
}

beforeEach(() => jest.clearAllMocks())

describe('useRainCardOverview over a malformed GET /rain/cards', () => {
    it.each([
        ['an empty object', {}],
        ['no cards', { status: { hasApplication: true }, balance: null }],
        ['cards that are not an array', { status: { hasApplication: true }, balance: null, cards: {} }],
    ])('reports a failed read for %s', async (_, body) => {
        mockFetchWithSentry.mockResolvedValue(jsonResponse(body))
        const { result, client } = renderOverview()
        await waitFor(() => expect(result.current.error).toBeTruthy())
        expect(result.current.overview).toBeUndefined()
        expect(captureMessage).toHaveBeenCalledWith(
            'API contract error',
            expect.objectContaining({
                level: 'warning',
                extra: expect.objectContaining({ route: '/rain/cards', method: 'GET' }),
            })
        )
        client.clear()
    })

    it('still reads a valid overview', async () => {
        const body = { status: { hasApplication: false }, balance: null, cards: [] }
        mockFetchWithSentry.mockResolvedValue(jsonResponse(body))
        const { result, client } = renderOverview()
        await waitFor(() => expect(result.current.overview).toEqual(body))
        expect(result.current.error).toBeNull()
        client.clear()
    })
})
