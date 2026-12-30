import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import { WRAPPED_FACTS } from '@/constants/query.consts'
import { fetchHistoryPage } from '@/hooks/useTransactionHistory'
import { ME, profile, quiet, row } from '../testFixtures'
import { useWrappedPreload } from '../useWrappedPreload'

let mockUser: unknown
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: mockUser }) }))
jest.mock('@/hooks/useTransactionHistory', () => ({ fetchHistoryPage: jest.fn() }))
jest.mock('@/utils/retry.utils', () => ({ retryAsync: (read: () => unknown) => read() }))
const read = jest.mocked(fetchHistoryPage)

const KEY = [WRAPPED_FACTS, ME]
let client: QueryClient
const home = (ready = true) =>
    renderHook(({ ready }) => useWrappedPreload(ready), {
        initialProps: { ready },
        wrapper: ({ children }: { children: ReactNode }) => (
            <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
    })

beforeEach(() => {
    read.mockReset()
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    mockUser = profile()
})

it('reads the recap once, when Home is ready', async () => {
    read.mockResolvedValue({ entries: [row('QR_PAY')], hasMore: false })
    const { rerender, unmount } = home(false)
    expect(read).not.toHaveBeenCalled()
    rerender({ ready: true })
    await waitFor(() => expect(client.getQueryData(KEY)).toMatchObject({ total: 1 }))
    // a refreshed profile is a new object
    mockUser = profile()
    rerender({ ready: true })
    unmount()
    home()
    expect(read).toHaveBeenCalledTimes(1)
})

it('leaves a saved recap alone, however old', () => {
    client.setQueryData(KEY, quiet, { updatedAt: 1 })
    home()
    expect(read).not.toHaveBeenCalled()
})

it('does not try again on every visit to Home after a failure', async () => {
    read.mockRejectedValue(new Error('offline'))
    home().unmount()
    await waitFor(() => expect(client.getQueryState(KEY)?.status).toBe('error'))
    home()
    expect(read).toHaveBeenCalledTimes(1)
})
