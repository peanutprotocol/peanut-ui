import { act, renderHook, waitFor } from '@testing-library/react'
import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useExchangeRate } from '@/hooks/useExchangeRate'
import { fetchDisplayRate, FxApiError } from '@/utils/fx.utils'

jest.mock('@/utils/fx.utils', () => {
    class MockFxApiError extends Error {
        constructor(readonly status: number) {
            super(`FX API returned ${status}`)
        }
    }
    return { fetchDisplayRate: jest.fn(), FxApiError: MockFxApiError }
})

const mockFetchDisplayRate = fetchDisplayRate as jest.Mock

describe('useExchangeRate retries', () => {
    beforeEach(() => mockFetchDisplayRate.mockReset())

    it('does not amplify a public FX rate-limit response', async () => {
        mockFetchDisplayRate.mockRejectedValue(new FxApiError(429, 'PLN', 'EUR'))
        const client = new QueryClient({
            defaultOptions: { queries: { gcTime: 0, retryDelay: 0 } },
        })
        const wrapper = ({ children }: { children: React.ReactNode }) =>
            React.createElement(QueryClientProvider, { client }, children)

        const { result } = renderHook(() => useExchangeRate({ sourceCurrency: 'PLN', destinationCurrency: 'EUR' }), {
            wrapper,
        })

        await waitFor(() => expect(result.current.isError).toBe(true))
        expect(mockFetchDisplayRate).toHaveBeenCalledTimes(1)
        client.clear()
    })

    it('clears a retained conversion when a background refresh reaches a terminal error', async () => {
        mockFetchDisplayRate.mockResolvedValueOnce(0.25).mockRejectedValueOnce(new FxApiError(429, 'PLN', 'EUR'))
        const client = new QueryClient({
            defaultOptions: { queries: { gcTime: 0, retryDelay: 0 } },
        })
        const wrapper = ({ children }: { children: React.ReactNode }) =>
            React.createElement(QueryClientProvider, { client }, children)

        const { result } = renderHook(
            () => useExchangeRate({ sourceCurrency: 'PLN', destinationCurrency: 'EUR', initialSourceAmount: 10 }),
            { wrapper }
        )

        await waitFor(() => expect(result.current.destinationAmount).toBe(2.5))

        await act(async () => {
            await client.invalidateQueries({ queryKey: ['exchangeRate', 'PLN', 'EUR'] })
        })

        await waitFor(() => {
            expect(result.current.isError).toBe(true)
            expect(result.current.exchangeRate).toBe(0)
            expect(result.current.destinationAmount).toBe('')
            expect(result.current.destinationInputValue).toBe('')
        })
        expect(mockFetchDisplayRate).toHaveBeenCalledTimes(2)
        client.clear()
    })
})

describe('useExchangeRate side', () => {
    beforeEach(() => mockFetchDisplayRate.mockReset())

    // A deposit screen and a withdrawal screen on one pair must never share a
    // cached rate: the sell side carries Peanut's withdrawal margin (TASK-25700).
    it('reads the buy side for a deposit and the sell side by default, each cached apart', async () => {
        mockFetchDisplayRate.mockImplementation(async (_from: string, _to: string, side: string) =>
            side === 'buy' ? 0.87 : 0.85
        )
        const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0, retryDelay: 0 } } })
        const wrapper = ({ children }: { children: React.ReactNode }) =>
            React.createElement(QueryClientProvider, { client }, children)

        const { result } = renderHook(
            () => ({
                deposit: useExchangeRate({ sourceCurrency: 'USD', destinationCurrency: 'EUR', side: 'buy' }),
                withdrawal: useExchangeRate({ sourceCurrency: 'USD', destinationCurrency: 'EUR' }),
            }),
            { wrapper }
        )

        await waitFor(() => {
            expect(result.current.deposit.exchangeRate).toBe(0.87)
            expect(result.current.withdrawal.exchangeRate).toBe(0.85)
        })
        expect(mockFetchDisplayRate).toHaveBeenCalledWith('USD', 'EUR', 'buy')
        expect(mockFetchDisplayRate).toHaveBeenCalledWith('USD', 'EUR', 'sell')
        client.clear()
    })

    it('a failed buy-side read is an error, never the sell-side rate', async () => {
        mockFetchDisplayRate.mockImplementation(async (_from: string, _to: string, side: string) => {
            if (side === 'buy') throw new FxApiError(400, 'USD', 'EUR')
            return 0.85
        })
        const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0, retryDelay: 0 } } })
        const wrapper = ({ children }: { children: React.ReactNode }) =>
            React.createElement(QueryClientProvider, { client }, children)

        const { result } = renderHook(
            () => useExchangeRate({ sourceCurrency: 'USD', destinationCurrency: 'EUR', side: 'buy' }),
            { wrapper }
        )

        await waitFor(() => expect(result.current.isError).toBe(true))
        expect(result.current.exchangeRate).toBe(0)
        client.clear()
    })
})
