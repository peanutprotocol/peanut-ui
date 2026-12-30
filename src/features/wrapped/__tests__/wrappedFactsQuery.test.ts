import { fetchHistoryPage, type HistoryResponse } from '@/hooks/useTransactionHistory'
import type { IUserProfile } from '@/interfaces/interfaces'
import { profile, row } from '../testFixtures'
import { MAX_WRAPPED_PAGES, TOO_LONG, wrappedFactsQuery } from '../wrappedFactsQuery'

jest.mock('@/hooks/useTransactionHistory', () => ({ fetchHistoryPage: jest.fn() }))
const read = jest.mocked(fetchHistoryPage)

const qr = (date: string) => row('QR_PAY', { uuid: date, timestamp: new Date(date) })
const page = (entries: HistoryResponse['entries'], cursor?: string): HistoryResponse => ({
    entries,
    cursor,
    hasMore: cursor !== undefined,
})
const run = () => wrappedFactsQuery(profile() as IUserProfile).queryFn()

beforeEach(() => read.mockReset())

it('reads to the end of the feed, past the last 2026 creation date', async () => {
    read.mockResolvedValueOnce(page([qr('2026-12-01'), qr('2025-12-01')], 'a'))
        .mockResolvedValueOnce(page([], 'b'))
        .mockResolvedValueOnce(page([{ ...qr('2026-01-02'), createdAt: new Date('2025-12-30') }]))
    await expect(run()).resolves.toMatchObject({ total: 2, qr: 2 })
    expect(read.mock.calls.map(([request]) => request)).toEqual(
        [undefined, 'a', 'b'].map((cursor) => ({ cursor, limit: 50, from: '2025-07-01T00:00:00.000Z' }))
    )
})

it('answers "too long" at the page limit instead of a partial year', async () => {
    let next = 0
    read.mockImplementation(async () => page([qr('2026-12-01')], String(next++)))
    await expect(run()).resolves.toBe(TOO_LONG)
    expect(read).toHaveBeenCalledTimes(MAX_WRAPPED_PAGES)
})

it.each(['same', ''])('fails when the cursor stops moving (%p)', async (cursor) => {
    read.mockResolvedValue(page([qr('2026-02-01')], cursor))
    await expect(run()).rejects.toThrow('stopped before its end')
    expect(read.mock.calls.length).toBeLessThanOrEqual(2)
})

it('retries a failed page and goes on from there', async () => {
    jest.useFakeTimers()
    read.mockResolvedValueOnce(page([qr('2026-02-01')], 'a'))
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValueOnce(page([qr('2026-02-02')]))
    const facts = run()
    await jest.runAllTimersAsync()
    await expect(facts).resolves.toMatchObject({ total: 2 })
    expect(read.mock.calls.map(([request]) => request.cursor)).toEqual([undefined, 'a', 'a'])
    jest.useRealTimers()
})

it('fails when a page keeps failing', async () => {
    jest.useFakeTimers()
    read.mockResolvedValueOnce(page([qr('2026-02-01')], 'a')).mockRejectedValue(new Error('offline'))
    const failed = expect(run()).rejects.toThrow('offline')
    await jest.runAllTimersAsync()
    await failed
    expect(read).toHaveBeenCalledTimes(4)
    jest.useRealTimers()
})
