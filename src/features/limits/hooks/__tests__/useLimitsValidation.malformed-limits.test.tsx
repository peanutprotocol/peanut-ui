import React, { type ReactNode } from 'react'
import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import * as Sentry from '@/utils/sentry-lazy'

// PEANUT-UI-V2W: an `unavailable` that was not a list crashed the Manteca
// add-money screen on `unavailable.includes`. The real useLimits runs here
// over that body; the amount step checks no limit, as for a failed read.

const mockServerFetch = jest.fn()
jest.mock('@/utils/api-fetch', () => ({ serverFetch: (...args: unknown[]) => mockServerFetch(...args) }))
jest.mock('@/utils/sentry-lazy', () => ({ captureMessage: jest.fn() }))
jest.mock('@/utils/auth-token', () => ({ authReady: async () => undefined, getAuthToken: () => 'token' }))
jest.mock('@/hooks/useCapabilities', () => ({
    useCapabilities: () => ({ capabilities: { rails: [], nextActions: [], restrictions: [], routes: [] } }),
}))

import { useLimitsValidation } from '../useLimitsValidation'

const wrapper = ({ children }: { children: ReactNode }) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

test.each([
    ['an empty body', {}],
    ['an unavailable that is not a list', { manteca: null, bridge: null, unavailable: 'manteca' }],
    ['manteca limits that are an object', { manteca: { asset: 'ARS' }, bridge: null, unavailable: [] }],
])('a limits read with %s checks no limit on the ARS deposit, with no crash', async (_, body) => {
    mockServerFetch.mockResolvedValue({ ok: true, status: 200, statusText: 'OK', json: async () => body })

    const { result } = renderHook(
        () => useLimitsValidation({ flowType: 'onramp', amount: '5000000', currency: 'ARS' }),
        { wrapper }
    )

    await waitFor(() => expect(Sentry.captureMessage).toHaveBeenCalled())
    expect(Sentry.captureMessage).toHaveBeenCalledWith('User limits have the wrong shape', {
        level: 'warning',
        extra: { route: '/users/limits', method: 'GET' },
    })
    expect(result.current.isBlocking).toBe(false)
    expect(result.current.isWarning).toBe(false)
})
