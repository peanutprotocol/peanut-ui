import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import { WRAPPED_FACTS } from '@/constants/query.consts'
import { fetchHistoryPage, type HistoryResponse } from '@/hooks/useTransactionHistory'
import type { WrappedFacts } from '../facts'
import { ME, profile, quiet, row } from '../testFixtures'
import { useWrappedFacts } from '../useWrappedFacts'
import { TOO_LONG } from '../wrappedFactsQuery'

const mockFetchUser = jest.fn()
let mockAuth: { user: unknown; isFetchingUser: boolean; isUserConfirmed: boolean }
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ ...mockAuth, fetchUser: mockFetchUser }) }))
jest.mock('@/hooks/useTransactionHistory', () => ({ fetchHistoryPage: jest.fn() }))
// the page retry has its own test in wrappedFactsQuery.test.ts
jest.mock('@/utils/retry.utils', () => ({ retryAsync: (read: () => unknown) => read() }))
const read = jest.mocked(fetchHistoryPage)

const KEY = [WRAPPED_FACTS, ME]
const payments = (count: number): HistoryResponse => ({
    entries: Array.from({ length: count }, () => row('QR_PAY')),
    hasMore: false,
})

let client: QueryClient
const open = () =>
    renderHook(useWrappedFacts, {
        wrapper: ({ children }: { children: ReactNode }) => (
            <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
    })
/** What an earlier visit left on the device: restored as stale. */
const save = (facts: WrappedFacts | typeof TOO_LONG) => client.setQueryData(KEY, facts, { updatedAt: 1 })

/** A read that ends when the test says so. */
function pending() {
    let settle!: { resolve: (page: HistoryResponse) => void; reject: (error: Error) => void }
    read.mockReturnValueOnce(new Promise((resolve, reject) => (settle = { resolve, reject })))
    return settle
}

beforeEach(() => {
    read.mockReset()
    mockFetchUser.mockReset()
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    mockAuth = { user: profile(), isFetchingUser: false, isUserConfirmed: true }
})

it('loads the recap when the device holds none', async () => {
    read.mockResolvedValue(payments(3))
    const { result } = open()
    expect(result.current).toMatchObject({ facts: null, loading: true, error: false })
    await waitFor(() => expect(result.current.facts?.total).toBe(3))
    expect(result.current).toMatchObject({ loading: false, error: false, tooLong: false })
})

it('shows the saved recap at once and takes the fresh one until the member unwraps', async () => {
    save({ ...quiet, total: 1 })
    const fresh = pending()
    const { result } = open()
    expect(result.current).toMatchObject({ facts: { total: 1 }, loading: false })
    await act(async () => fresh.resolve(payments(2)))
    await waitFor(() => expect(result.current.facts?.total).toBe(2))
})

it('waits for the live profile: one saved on the device can miss a badge or a friend', async () => {
    mockAuth = { user: profile(), isFetchingUser: false, isUserConfirmed: false }
    read.mockResolvedValue(payments(1))
    const { result, rerender } = open()
    expect(result.current).toMatchObject({ facts: null, loading: true, error: false })
    expect(read).not.toHaveBeenCalled()

    const badge = { code: 'OG', earnedAt: '2026-03-01' }
    mockAuth = {
        user: profile({ user: { userId: ME, createdAt: '2025-05-01', badges: [badge] } } as never),
        isFetchingUser: false,
        isUserConfirmed: true,
    }
    rerender()
    await waitFor(() => expect(result.current.facts?.badges).toBe(1))
})

it('keeps the story as it was unwrapped, and saves the late answer for the next visit', async () => {
    save({ ...quiet, total: 1 })
    const fresh = pending()
    const { result, unmount } = open()
    act(() => result.current.unwrap())
    await act(async () => fresh.resolve(payments(2)))
    expect(client.getQueryData(KEY)).toMatchObject({ total: 2 })
    expect(result.current.facts?.total).toBe(1)

    unmount()
    read.mockResolvedValue(payments(2))
    expect(open().result.current.facts?.total).toBe(2)
})

it('finishes the read for a member who left before it ended', async () => {
    const slow = pending()
    open().unmount()
    await act(async () => slow.resolve(payments(4)))
    await waitFor(() => expect(client.getQueryData(KEY)).toMatchObject({ total: 4 }))
})

it('still plays the saved recap when the refresh fails', async () => {
    save({ ...quiet, total: 1 })
    read.mockRejectedValue(new Error('offline'))
    const { result } = open()
    await waitFor(() => expect(client.getQueryState(KEY)?.status).toBe('error'))
    expect(result.current).toMatchObject({ facts: { total: 1 }, error: false })
})

it('offers a retry when there is nothing to show', async () => {
    read.mockRejectedValueOnce(new Error('offline'))
    const { result } = open()
    await waitFor(() => expect(result.current).toMatchObject({ error: true, tooLong: false, loading: false }))
    read.mockResolvedValue(payments(1))
    act(() => result.current.retry())
    await waitFor(() => expect(result.current).toMatchObject({ facts: { total: 1 }, error: false }))
})

it('says a history past the limit is too long, also from the device', () => {
    save(TOO_LONG)
    pending()
    const { result } = open()
    expect(result.current).toMatchObject({ facts: null, loading: false, error: true, tooLong: true })
})

it("never plays another account's recap", async () => {
    save({ ...quiet, total: 1 })
    pending()
    pending()
    const { result, rerender } = open()
    act(() => result.current.unwrap())
    mockAuth = {
        user: profile({ user: { userId: 'other', createdAt: '2025-05-01', badges: [] } }),
        isFetchingUser: false,
        isUserConfirmed: true,
    }
    rerender()
    expect(result.current).toMatchObject({ facts: null, loading: true })
})

it('waits for the profile, then offers to load it again', () => {
    mockAuth = { user: null, isFetchingUser: true, isUserConfirmed: false }
    const { result, rerender } = open()
    expect(result.current).toMatchObject({ facts: null, loading: true, error: false })

    mockAuth = { user: null, isFetchingUser: false, isUserConfirmed: true }
    rerender()
    expect(result.current.error).toBe(true)
    result.current.retry()
    expect(mockFetchUser).toHaveBeenCalledTimes(1)
    expect(read).not.toHaveBeenCalled()
})

it('reads nothing for a member who joined after 2026', () => {
    mockAuth = { user: profile({}, '2027-01-01T04:00:00Z'), isFetchingUser: false, isUserConfirmed: true }
    const { result } = open()
    expect(result.current).toMatchObject({ ineligible: true, facts: null, loading: false, error: false })
    result.current.retry()
    expect(read).not.toHaveBeenCalled()
    expect(mockFetchUser).not.toHaveBeenCalled()
})

it('builds the story for a member who joins on the last evening of 2026 in Argentina', async () => {
    mockAuth = { user: profile({}, '2027-01-01T00:30:00Z'), isFetchingUser: false, isUserConfirmed: true }
    read.mockResolvedValue({
        entries: [row('QR_PAY', { timestamp: new Date('2027-01-01T01:00:00Z') })],
        hasMore: false,
    })
    const { result } = open()
    await waitFor(() => expect(result.current.facts).toMatchObject({ total: 1, joinedThisYear: true }))
})
