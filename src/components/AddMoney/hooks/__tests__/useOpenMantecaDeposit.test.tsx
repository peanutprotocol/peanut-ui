/**
 * useOpenMantecaDeposit — reads the user's open (unpaid) deposit order so the
 * amount step can offer it back instead of creating a new one.
 */
import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'

const mockGetOpenDeposit = jest.fn()
jest.mock('@/services/manteca', () => ({
    mantecaApi: { getOpenDeposit: mockGetOpenDeposit },
}))

// must come after the jest.mock calls above
import { useOpenMantecaDeposit } from '../useOpenMantecaDeposit'

describe('useOpenMantecaDeposit', () => {
    let queryClient: QueryClient

    beforeEach(() => {
        queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
        mockGetOpenDeposit.mockReset()
    })

    const wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    )

    it('returns the open order for the currency', async () => {
        const order = { id: 'syn-1', stages: { '1': { asset: 'ARS', thresholdAmount: '5000.00' } } }
        mockGetOpenDeposit.mockResolvedValue({ data: order })
        const { result } = renderHook(() => useOpenMantecaDeposit('ARS', true), { wrapper })

        await waitFor(() => expect(result.current).toMatchObject({ order, unsettled: false, hasError: false }))
        expect(mockGetOpenDeposit).toHaveBeenCalledWith('ARS')
    })

    it('returns no order when there is none, and exposes error + retry when the lookup fails', async () => {
        mockGetOpenDeposit.mockResolvedValueOnce({ data: null })
        const { result } = renderHook(() => useOpenMantecaDeposit('ARS', true), { wrapper })
        await waitFor(() => expect(result.current.unsettled).toBe(false))
        expect(result.current.order).toBeNull()
        expect(result.current.hasError).toBe(false)

        queryClient.clear()
        mockGetOpenDeposit.mockResolvedValueOnce({ error: 'Failed' })
        const failed = renderHook(() => useOpenMantecaDeposit('ARS', true), { wrapper })
        await waitFor(() => expect(failed.result.current.hasError).toBe(true))
        expect(failed.result.current.unsettled).toBe(true)
        expect(failed.result.current.order).toBeNull()

        const recoveredOrder = { id: 'syn-recovered', stages: { '1': { asset: 'ARS', thresholdAmount: '5000.00' } } }
        mockGetOpenDeposit.mockResolvedValueOnce({ data: recoveredOrder })
        failed.result.current.retry()
        await waitFor(() => expect(failed.result.current.order).toEqual(recoveredOrder))
        expect(failed.result.current.hasError).toBe(false)
        expect(failed.result.current.unsettled).toBe(false)
    })

    it('never shows a cached order again while the lookup refreshes after leaving the amount step', async () => {
        const orderA = { id: 'syn-a', stages: { '1': { asset: 'ARS', thresholdAmount: '5000.00' } } }
        mockGetOpenDeposit.mockResolvedValueOnce({ data: orderA })
        const { result, rerender } = renderHook(({ enabled }) => useOpenMantecaDeposit('ARS', enabled), {
            wrapper,
            initialProps: { enabled: true },
        })
        await waitFor(() => expect(result.current.order).toEqual(orderA))

        // details step: the lookup is off and offers nothing
        rerender({ enabled: false })
        expect(result.current.order).toBeNull()

        // back on the amount step after A expired: hold the refresh open and check A never shows
        let settle: (value: { data: null }) => void = () => {}
        mockGetOpenDeposit.mockReturnValueOnce(new Promise((resolve) => (settle = resolve)))
        rerender({ enabled: true })
        expect(result.current.order).toBeNull()
        await waitFor(() => expect(mockGetOpenDeposit).toHaveBeenCalledTimes(2))
        expect(result.current.order).toBeNull()

        settle({ data: null })
        await waitFor(() => expect(mockGetOpenDeposit).toHaveBeenCalledTimes(2))
        expect(result.current.order).toBeNull()
    })

    // a pending lookup is not "no open order": the amount step must not create one on it
    it('reads a pending lookup as unsettled, apart from an explicit none', async () => {
        let settle: (value: { data: null }) => void = () => {}
        mockGetOpenDeposit.mockReturnValueOnce(new Promise((resolve) => (settle = resolve)))
        const { result } = renderHook(() => useOpenMantecaDeposit('ARS', true), { wrapper })
        expect(result.current).toMatchObject({ order: null, unsettled: true, hasError: false })

        settle({ data: null })
        await waitFor(() => expect(result.current).toMatchObject({ order: null, unsettled: false, hasError: false }))
    })

    it('does not serve a stale 30s null after creation when re-enabled within QueryClient staleTime', async () => {
        const appClient = new QueryClient({
            defaultOptions: { queries: { retry: false, staleTime: 30_000 } },
        })
        const appWrapper = ({ children }: { children: ReactNode }) => (
            <QueryClientProvider client={appClient}>{children}</QueryClientProvider>
        )
        const createdOrder = { id: 'syn-created', stages: { '1': { asset: 'ARS', thresholdAmount: '1777.34' } } }

        mockGetOpenDeposit.mockResolvedValueOnce({ data: null })
        const { result, rerender } = renderHook(({ enabled }) => useOpenMantecaDeposit('ARS', enabled), {
            wrapper: appWrapper,
            initialProps: { enabled: true },
        })
        await waitFor(() => expect(result.current).toMatchObject({ order: null, unsettled: false }))

        // User creates an order on depositDetails (lookup disabled) and flow seeds the query cache
        rerender({ enabled: false })
        appClient.setQueryData(['manteca-open-deposit', 'ARS'], { data: createdOrder })

        // User taps Change amount within 30 s: staleTime: 0 forces a live check and never treats it as null
        mockGetOpenDeposit.mockResolvedValueOnce({ data: createdOrder })
        rerender({ enabled: true })
        await waitFor(() => expect(result.current).toMatchObject({ order: createdOrder, unsettled: false }))
        expect(mockGetOpenDeposit).toHaveBeenCalledTimes(2)
    })

    it('does not ask while disabled', () => {
        const { result } = renderHook(() => useOpenMantecaDeposit('ARS', false), { wrapper })
        expect(mockGetOpenDeposit).not.toHaveBeenCalled()
        expect(result.current).toMatchObject({ order: null, unsettled: false, hasError: false })
    })
})
