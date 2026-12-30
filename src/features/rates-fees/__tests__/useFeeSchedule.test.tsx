/** @jest-environment jsdom */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import { fetchFeeSchedule } from '@/utils/fx.utils'
import { FALLBACK_FEE_SCHEDULE } from '../rates-fees.utils'
import { useFeeSchedule } from '../useRatesAndFees'

jest.mock('@/utils/fx.utils', () => ({ ...jest.requireActual('@/utils/fx.utils'), fetchFeeSchedule: jest.fn() }))
const fetchMock = fetchFeeSchedule as jest.MockedFunction<typeof fetchFeeSchedule>

it('stops calling the last answer current when a refresh fails', async () => {
    // the hook retries once; without a delay the test does not wait for it
    const client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } })
    const wrapper = ({ children }: { children: React.ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
    )
    fetchMock.mockResolvedValueOnce(FALLBACK_FEE_SCHEDULE)
    const { result } = renderHook(() => useFeeSchedule(), { wrapper })
    expect(result.current.source).toBe('loading')
    await waitFor(() => expect(result.current.source).toBe('api'))

    fetchMock.mockRejectedValue(new Error('503'))
    await act(async () => {
        await client.refetchQueries({ queryKey: ['fx', 'fees'] })
    })
    await waitFor(() => expect(result.current.source).toBe('unavailable'))
})
