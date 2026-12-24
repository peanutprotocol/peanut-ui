import { renderHook } from '@testing-library/react'
import type { HistoryEntry } from '@/utils/history.utils'
import { MAX_WRAPPED_PAGES, useWrappedFacts } from '../useWrappedFacts'

const fetchNextPage = jest.fn()
const refetch = jest.fn()
const mockFetchUser = jest.fn()
let mockAuth: { user: unknown; isFetchingUser: boolean }
let mockHistory: Record<string, unknown>

jest.mock('@/context/authContext', () => ({ useAuth: () => ({ ...mockAuth, fetchUser: mockFetchUser }) }))
jest.mock('@/hooks/useTransactionHistory', () => ({ useTransactionHistory: () => mockHistory }))

const profile = {
    invitedBy: null,
    invitesSent: [],
    user: { userId: 'me', createdAt: '2024-01-01T00:00:00Z', badges: [] },
}

function qr(timestamp: string): HistoryEntry {
    return {
        uuid: timestamp,
        type: 'TRANSACTION_INTENT',
        timestamp: new Date(timestamp),
        amount: '5',
        chainId: '42161',
        tokenSymbol: 'USDC',
        tokenAddress: '0x0',
        status: 'COMPLETED',
        userRole: 'SENDER',
        recipientAccount: { identifier: 'shop', type: 'merchant', isUser: false },
        extraData: { kind: 'QR_PAY' },
    }
}

const page = (entries: HistoryEntry[], hasMore = true) => ({ entries, hasMore, cursor: 'c' })

function setHistory(pages: ReturnType<typeof page>[] | undefined, extra: Record<string, unknown> = {}) {
    history = {
        data: pages && { pages, pageParams: [] },
        hasNextPage: !!pages?.[pages.length - 1]?.hasMore,
        isFetching: false,
        isError: false,
        fetchNextPage,
        refetch,
        ...extra,
    }
}

beforeEach(() => {
    jest.clearAllMocks()
    auth = { user: profile, isFetchingUser: false }
})

it('follows the cursor until the year is covered, without showing a partial total', () => {
    setHistory([page([qr('2026-12-01T00:00:00Z')])])
    const { result, rerender } = renderHook(() => useWrappedFacts())
    expect(result.current).toMatchObject({ facts: null, loading: true, error: false })
    expect(fetchNextPage).toHaveBeenCalledTimes(1)

    setHistory([page([qr('2026-12-01T00:00:00Z')]), page([qr('2026-02-01T00:00:00Z'), qr('2025-12-01T00:00:00Z')])])
    rerender()
    expect(fetchNextPage).toHaveBeenCalledTimes(1)
    expect(result.current.loading).toBe(false)
    expect(result.current.facts).toMatchObject({ total: 2, qr: 2 })
})

it('does not request another page while one is in flight', () => {
    setHistory([page([qr('2026-12-01T00:00:00Z')])], { isFetching: true })
    renderHook(() => useWrappedFacts())
    expect(fetchNextPage).not.toHaveBeenCalled()
})

it('treats an ended feed as the whole year', () => {
    setHistory([page([qr('2026-06-01T00:00:00Z')], false)])
    const { result } = renderHook(() => useWrappedFacts())
    expect(result.current.facts?.total).toBe(1)
    expect(fetchNextPage).not.toHaveBeenCalled()
})

it('reports an error instead of a short total when the page ceiling stops the read', () => {
    setHistory(Array.from({ length: MAX_WRAPPED_PAGES }, () => page([qr('2026-12-01T00:00:00Z')])))
    const { result } = renderHook(() => useWrappedFacts())
    expect(result.current).toMatchObject({ facts: null, loading: false, error: true })
    expect(fetchNextPage).not.toHaveBeenCalled()
})

it('retries a failed next page from where it stopped', () => {
    setHistory([page([qr('2026-12-01T00:00:00Z')])], { isError: true })
    const { result } = renderHook(() => useWrappedFacts())
    expect(result.current.error).toBe(true)
    expect(fetchNextPage).not.toHaveBeenCalled()
    result.current.retry()
    expect(fetchNextPage).toHaveBeenCalledTimes(1)
})

it('refetches when the first page failed', () => {
    setHistory(undefined, { isError: true })
    const { result } = renderHook(() => useWrappedFacts())
    result.current.retry()
    expect(refetch).toHaveBeenCalledTimes(1)
})

it('waits for the profile, then fails and refetches it when there is no user', () => {
    auth = { user: null, isFetchingUser: true }
    setHistory(undefined)
    const { result, rerender } = renderHook(() => useWrappedFacts())
    expect(result.current).toMatchObject({ loading: true, error: false })

    auth = { user: null, isFetchingUser: false }
    rerender()
    expect(result.current.error).toBe(true)
    result.current.retry()
    expect(fetchUser).toHaveBeenCalledTimes(1)
})
