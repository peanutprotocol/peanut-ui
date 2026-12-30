import { renderHook } from '@testing-library/react'
import { profile, row } from '../testFixtures'
import type { HistoryEntry } from '@/utils/history.utils'
import { MAX_WRAPPED_PAGES, useWrappedFacts } from '../useWrappedFacts'

const fetchNextPage = jest.fn()
const refetch = jest.fn()
const mockFetchUser = jest.fn()
let mockAuth: { user: unknown; isFetchingUser: boolean }
let mockHistory: Record<string, unknown>

jest.mock('@/context/authContext', () => ({ useAuth: () => ({ ...mockAuth, fetchUser: mockFetchUser }) }))
jest.mock('@/hooks/useTransactionHistory', () => ({ useTransactionHistory: () => mockHistory }))

const qr = (date: string) => row('QR_PAY', { uuid: date, timestamp: new Date(date) })
const december = qr('2026-12-01')
const page = (entries: HistoryEntry[], hasMore = true, boundary = '2026-01-01T00:00:00.000Z') => ({
    entries,
    hasMore,
    cursor: `${boundary}::11111111-1111-4111-8111-111111111111`,
})

function setHistory(pages: ReturnType<typeof page>[] | undefined, extra: Record<string, unknown> = {}) {
    mockHistory = {
        data: pages && { pages, pageParams: [] },
        hasNextPage: !!pages?.[pages.length - 1]?.hasMore,
        isFetchedAfterMount: true,
        isFetching: false,
        isError: false,
        fetchNextPage,
        refetch,
        ...extra,
    }
}

beforeEach(() => {
    jest.clearAllMocks()
    mockAuth = { user: profile(), isFetchingUser: false }
})

it('includes late settlements beyond December', () => {
    const first = page([december, qr('2025-12-01')])
    setHistory([first])
    const { result, rerender } = renderHook(useWrappedFacts)
    expect(result.current).toMatchObject({ facts: null, loading: true, error: false })
    expect(fetchNextPage).toHaveBeenCalledTimes(1)

    const earlier = page([], true, '2025-12-31T23:59:59.999Z')
    setHistory([first, earlier])
    rerender()
    expect(result.current.facts).toBeNull()
    expect(fetchNextPage).toHaveBeenCalledTimes(2)
    const late = { ...qr('2026-01-02T00:00:00Z'), createdAt: new Date('2025-12-30') }
    setHistory([first, earlier, page([late], false)])
    rerender()
    expect(fetchNextPage).toHaveBeenCalledTimes(2)
    expect(result.current.loading).toBe(false)
    expect(result.current.facts).toMatchObject({ total: 2, qr: 2 })
})

it.each(['opaque', '2025-12-01T00:00:00.000Z::bad', '2025-01-01', ''])(
    'restarts on a stalled cursor (%s)',
    (cursor) => {
        const repeated = page([qr('2026-02-01'), qr('2025-12-01')])
        repeated.cursor = cursor
        setHistory([repeated, repeated], { hasNextPage: false })
        const { result } = renderHook(useWrappedFacts)
        expect(result.current).toMatchObject({ facts: null, loading: false, error: true, tooLong: false })
        expect(fetchNextPage).not.toHaveBeenCalled()
        result.current.retry()
        expect(refetch).toHaveBeenCalledTimes(1)
    }
)

it('waits for in-flight pages', () => {
    setHistory([page([december])], { isFetching: true })
    renderHook(useWrappedFacts)
    expect(fetchNextPage).not.toHaveBeenCalled()
})

it('treats an ended feed as the whole year', () => {
    setHistory([page([qr('2026-06-01')], false)])
    const { result } = renderHook(useWrappedFacts)
    expect(result.current.facts?.total).toBe(1)
    expect(fetchNextPage).not.toHaveBeenCalled()
})

it('rejects a partial year at the page limit as too long to retry', () => {
    setHistory(Array.from({ length: MAX_WRAPPED_PAGES }, () => page([december])))
    const { result } = renderHook(useWrappedFacts)
    expect(result.current).toMatchObject({ facts: null, loading: false, error: true, tooLong: true })
    expect(fetchNextPage).not.toHaveBeenCalled()
})

it('resumes pagination after failure', () => {
    setHistory([page([december])], { isError: true })
    const { result } = renderHook(useWrappedFacts)
    expect(result.current.error).toBe(true)
    expect(fetchNextPage).not.toHaveBeenCalled()
    result.current.retry()
    expect(fetchNextPage).toHaveBeenCalledTimes(1)
})

it('refetches when the first page failed', () => {
    setHistory(undefined, { isError: true })
    const { result } = renderHook(useWrappedFacts)
    result.current.retry()
    expect(refetch).toHaveBeenCalledTimes(1)
})

it('ignores cached history while authentication is pending', () => {
    mockAuth = { user: null, isFetchingUser: true }
    setHistory([page([qr('2026-03-01')], false)])
    const { result } = renderHook(useWrappedFacts)
    expect(result.current).toMatchObject({ facts: null, loading: true, error: false })
    expect(fetchNextPage).not.toHaveBeenCalled()
})

it('settles without paging or retrying for a member who joined after 2026', () => {
    mockAuth = { user: profile({}, '2027-01-01T04:00:00Z'), isFetchingUser: false }
    setHistory([page([december])])
    const { result } = renderHook(useWrappedFacts)
    expect(result.current).toMatchObject({ ineligible: true, facts: null, loading: false, error: false })
    result.current.retry()
    expect(fetchNextPage).not.toHaveBeenCalled()
    expect(refetch).not.toHaveBeenCalled()
    expect(mockFetchUser).not.toHaveBeenCalled()
})

it('builds the story for a member who joins on the last evening of 2026 in Argentina', () => {
    mockAuth = { user: profile({}, '2027-01-01T00:30:00Z'), isFetchingUser: false }
    setHistory([page([qr('2027-01-01T01:00:00Z')], false)])
    const { result } = renderHook(useWrappedFacts)
    expect(result.current).toMatchObject({ ineligible: false, facts: { total: 1, joinedThisYear: true } })
})

it('retries a missing profile after loading', () => {
    mockAuth = { user: null, isFetchingUser: true }
    setHistory(undefined)
    const { result, rerender } = renderHook(useWrappedFacts)
    expect(result.current).toMatchObject({ loading: true, error: false })

    mockAuth = { user: null, isFetchingUser: false }
    rerender()
    expect(result.current.error).toBe(true)
    result.current.retry()
    expect(mockFetchUser).toHaveBeenCalledTimes(1)
})

it('freezes the first fresh snapshot', () => {
    const old = qr('2026-05-01')
    setHistory([page([old], false)], { isFetching: true, isFetchedAfterMount: false })
    const { result, rerender } = renderHook(useWrappedFacts)
    expect(result.current.facts).toBeNull()
    setHistory([page([qr('2026-12-24'), old], false)])
    rerender()
    expect(result.current.facts?.total).toBe(2)
    setHistory([page([old], false)], { isFetching: true })
    rerender()
    expect(result.current.facts?.total).toBe(2)
})
