import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { useCardMarkupRate } from '@/hooks/useCardMarkupRate'
import { fetchCardMarkup, FxApiError } from '@/utils/fx.utils'

jest.mock('@/utils/fx.utils', () => {
    const actual = jest.requireActual('@/utils/fx.utils')
    return { fetchCardMarkup: jest.fn(), FxApiError: actual.FxApiError }
})

const mockFetchCardMarkup = fetchCardMarkup as jest.Mock

function wrapper({ children }: { children: ReactNode }) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

describe('useCardMarkupRate', () => {
    beforeEach(() => mockFetchCardMarkup.mockReset())

    it('serves the live backend markup when the call succeeds', async () => {
        mockFetchCardMarkup.mockResolvedValue({ rate: 0.1165, source: 'live' })

        const { result } = renderHook(() => useCardMarkupRate('ars', 1725.12), { wrapper })

        await waitFor(() => expect(result.current.data).toEqual({ rate: 0.1165, source: 'live' }))
        expect(mockFetchCardMarkup).toHaveBeenCalledWith('ARS', 1725.12)
    })

    it('hides the comparison on a non-live response rather than displaying a static figure', async () => {
        mockFetchCardMarkup.mockResolvedValue({ rate: 0.0913, source: 'static' })

        const { result } = renderHook(() => useCardMarkupRate('ARS'), { wrapper })

        await waitFor(() => expect(result.current.isSuccess).toBe(true))
        expect(result.current.data).toBeNull()
    })

    it('hides the comparison on an upstream failure instead of falling back to a static claim', async () => {
        mockFetchCardMarkup.mockRejectedValue(new Error('FX API returned 503'))

        const { result } = renderHook(() => useCardMarkupRate('ARS'), { wrapper })

        await waitFor(() => expect(result.current.isSuccess).toBe(true))
        expect(result.current.data).toBeNull()
        expect(result.current.isError).toBe(false)
    })

    it('renders no comparison on a 404', async () => {
        mockFetchCardMarkup.mockRejectedValue(new FxApiError(404, 'ARS', 'card-markup'))

        const { result } = renderHook(() => useCardMarkupRate('ARS'), { wrapper })

        await waitFor(() => expect(result.current.isSuccess).toBe(true))
        expect(result.current.data).toBeNull()
    })

    it('returns null for an unmodeled currency when the call fails', async () => {
        mockFetchCardMarkup.mockRejectedValue(new Error('network down'))

        const { result } = renderHook(() => useCardMarkupRate('JPY'), { wrapper })

        await waitFor(() => expect(result.current.isSuccess).toBe(true))
        expect(result.current.data).toBeNull()
    })

    it('does not fetch without a currency', () => {
        const { result } = renderHook(() => useCardMarkupRate(undefined), { wrapper })

        expect(mockFetchCardMarkup).not.toHaveBeenCalled()
        expect(result.current.fetchStatus).toBe('idle')
    })
})
