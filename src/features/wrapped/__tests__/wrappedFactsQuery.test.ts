import { fetchHistoryPage, type HistoryResponse } from '@/hooks/useTransactionHistory'
import type { IUserProfile } from '@/interfaces/interfaces'
import type { HistoryEntry } from '@/utils/history.utils'
import { computeWrappedFacts } from '../facts'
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

const FROM = '2025-07-01T00:00:00.000Z'
const HOUR = 3_600_000
const LAST = Date.parse('2026-12-20T00:00:00.000Z')

/** A card spend, a QR payment or a payment to a friend, created `at` and settled up to two hours later. */
const spend = (id: number, at: number, settledAfter = (id % 3) * HOUR) => {
    const uuid = `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`
    const kind = ['CARD_SPEND_CLEAR', 'QR_PAY', 'DIRECT_TRANSFER'][id % 3]
    return row(kind, {
        uuid,
        createdAt: new Date(at),
        timestamp: new Date(at + settledAfter),
        // two legs of one card spend share a Rain id
        extraData: { kind, parentRainTxId: `rain-${id - (id % 6)}`, merchantName: `shop ${id % 7}` },
        recipientAccount: {
            identifier: `peer-${id % 11}`,
            userId: `peer-${id % 11}`,
            type: 'peanut-wallet',
            isUser: true,
        },
    })
}
const spends = (count: number, everyHours = 5) =>
    Array.from({ length: count }, (_, i) => spend(i, LAST - i * everyHours * HOUR))

/**
 * GET /users/history as the API pages it. Both bounds include their instant and work on creation. It takes twice the
 * limit by creation, serves the latest settled of those, and the cursor is the later of the last served row's
 * settlement and the last taken row's creation. Only rows created before the cursor follow.
 */
const feed = (rows: HistoryEntry[]): typeof fetchHistoryPage => {
    const created = (entry: HistoryEntry) => `${new Date(entry.createdAt!).toISOString()}::${entry.uuid}`
    const settled = (entry: HistoryEntry) => `${entry.timestamp.toISOString()}::${entry.uuid}`
    const newestFirst = (key: typeof created) => (a: HistoryEntry, b: HistoryEntry) => (key(a) < key(b) ? 1 : -1)
    const sorted = [...rows].sort(newestFirst(created))
    return async ({ cursor, limit, from, to }) => {
        const rest = sorted.filter((entry) => {
            const at = created(entry).slice(0, 24)
            return (!from || at >= from) && (!to || at <= to) && (!cursor || created(entry) < cursor)
        })
        const taken = rest.slice(0, limit * 2)
        const entries = [...taken].sort(newestFirst(settled)).slice(0, limit)
        const keys = entries.length ? [settled(entries.at(-1)!)] : []
        if (rest.length > taken.length) keys.push(created(taken.at(-1)!))
        return { entries, cursor: keys.sort().at(-1), hasMore: rest.length > limit }
    }
}

const readInSequence = async (fetchPage: typeof fetchHistoryPage) => {
    const entries: HistoryEntry[] = []
    let cursor: string | undefined
    for (;;) {
        const next = await fetchPage({ cursor, limit: 50, from: FROM })
        entries.push(...next.entries)
        if (!next.hasMore) return entries
        cursor = next.cursor
    }
}
const requests = () => read.mock.calls.map(([request]) => request)
const served = async () => (await Promise.all(read.mock.results.map((r) => r.value))).flatMap((p) => p.entries)

beforeEach(() => read.mockReset())

it('reads a short history with one request', async () => {
    const rows = spends(100)
    read.mockImplementation(feed(rows))
    await expect(run()).resolves.toEqual(computeWrappedFacts(rows, profile()))
    expect(requests()).toEqual([{ cursor: undefined, limit: 100, from: FROM }])
})

it('reads the rest of a long history in four windows that meet, at the same time', async () => {
    const answers: (() => void)[] = []
    const fetchPage = feed(spends(900))
    read.mockImplementationOnce(fetchPage).mockImplementation(async (request) => {
        await new Promise<void>((resolve) => answers.push(resolve))
        return fetchPage(request)
    })
    void run()
    await new Promise((resolve) => setTimeout(resolve))
    expect(answers).toHaveLength(4)
    const [first, newest, ...older] = requests()
    expect(first).toEqual({ cursor: undefined, limit: 100, from: FROM })
    expect(newest).toMatchObject({ cursor: expect.stringContaining('::'), to: undefined })
    expect(older.map(({ to }) => to)).toEqual([newest, ...older].slice(0, 3).map(({ from }) => from))
    expect(older.at(-1)!.from).toBe(FROM)
})

it('finds the same facts as a read in sequence, with ties and repeated rows at the window borders', async () => {
    const base = spends(1500)
    read.mockImplementation(feed(base))
    await run()
    const borders = requests().flatMap(({ to }) => to ?? [])
    expect(new Set(borders).size).toBe(3)

    // three rows on each border and one a millisecond to each side
    const extra = [...new Set(borders)].flatMap((border, i) =>
        [0, 0, 0, -1, 1].map((ms, j) => spend(5000 + i * 10 + j, Date.parse(border) + ms))
    )
    const rows = [...base, ...extra]
    read.mockReset()
    read.mockImplementation(feed(rows))
    const facts = await run()
    expect(requests().flatMap(({ to }) => to ?? [])).toEqual(expect.arrayContaining(borders))
    expect(facts).toEqual(computeWrappedFacts(await readInSequence(feed(rows)), profile()))
    expect(facts).toEqual(computeWrappedFacts(rows, profile()))

    const uuids = (await served()).map(({ uuid }) => uuid)
    expect(new Set(uuids).size).toBe(rows.length)
    expect(uuids.length).toBeGreaterThan(rows.length)
})

it.each([
    ['all rows in one week', spends(700, 0.2), undefined],
    [
        'all but the first page before 2026',
        spends(300).map((r, i) => (i < 100 ? r : spend(i, Date.parse(FROM) + i, 0))),
        undefined,
    ],
    ['a member who joined after the oldest row', spends(400), '2026-11-20T00:00:00Z'],
])('loses no row with %s', async (_, rows, joined) => {
    read.mockImplementation(feed(rows))
    await wrappedFactsQuery(profile({}, joined) as IUserProfile).queryFn()
    expect(new Set((await served()).map(({ uuid }) => uuid)).size).toBe(rows.length)
    for (const { from, to } of requests()) if (to) expect(from! <= to).toBe(true)
})

it.each(['transfer', 'request'])('counts a %s and its deposit once when a cut separates them', async (paidBy) => {
    const base = spends(900)
    read.mockImplementation(feed(base))
    await run()
    const cut = Date.parse(requests().find(({ to }) => to)!.to!)
    const friend = { identifier: 'friend', userId: 'friend', type: 'peanut-wallet', isUser: true }
    const received = {
        uuid: spend(9001, 0).uuid,
        userRole: 'RECIPIENT' as const,
        createdAt: new Date(cut - 1),
        timestamp: new Date(cut - 1),
        senderAccount: friend,
    }
    const payment = { status: 'SUCCESSFUL', createdAt: received.createdAt, payerTransactionHash: '0xabc' }
    const paid =
        paidBy === 'transfer'
            ? row('DIRECT_TRANSFER', { ...received, txHash: '0xabc' })
            : row('P2P_REQUEST_FULFILL', {
                  ...received,
                  isRequestLink: true,
                  charges: [
                      { uuid: 'charge', status: 'COMPLETED', payments: [{ ...payment, payerAccount: friend }] },
                  ] as unknown as HistoryEntry['charges'],
              })
    const deposit = row('CRYPTO_DEPOSIT', {
        ...received,
        uuid: '0xabc-0',
        txHash: '0xabc',
        createdAt: new Date(cut + 1),
        timestamp: new Date(cut + 1),
    })
    read.mockImplementation(feed([...base, paid, deposit]))
    await expect(run()).resolves.toMatchObject({ received: 1, cryptoIn: 0 })
})

it('still answers at 3,000 rows when the windows fill their pages badly', async () => {
    const newest = spends(100, 1)
    // with the first page's end and the join date known, so are the cuts
    const end = newest.at(-1)!.timestamp.getTime()
    const start = Date.parse(FROM)
    const cuts = [0.9, 0.7, 0.4].map((share) => Math.trunc(start + (end - start) * share))
    const group = (firstId: number, count: number, below: number) =>
        Array.from({ length: count }, (_, i) => spend(firstId + i, below - 1 - i, 0))
    const rows = [
        ...newest,
        ...group(1000, 99, end),
        ...[cuts[0], cuts[0], cuts[1], cuts[2]].map((cut, i) => spend(2000 + i, cut, 0)),
        ...group(3000, 98, cuts[0]),
        ...group(4000, 99, cuts[1]),
        ...group(5000, 2600, cuts[2]),
    ]
    expect(rows).toHaveLength(3000)
    read.mockImplementation(feed(rows))
    await expect(run()).resolves.toEqual(computeWrappedFacts(rows, profile()))
    expect(read).toHaveBeenCalledTimes(MAX_WRAPPED_PAGES)
})

it('answers "too long" at the page limit of all windows together instead of a partial year', async () => {
    let next = 0
    read.mockImplementation(async () => page([qr('2026-12-01')], String(next++)))
    await expect(run()).resolves.toBe(TOO_LONG)
    expect(read).toHaveBeenCalledTimes(MAX_WRAPPED_PAGES)
})

it.each(['same', ''])('fails when the cursor stops moving (%p)', async (cursor) => {
    read.mockResolvedValue(page([qr('2026-02-01')], cursor))
    await expect(run()).rejects.toThrow('stopped before its end')
    expect(read.mock.calls.length).toBeLessThanOrEqual(9)
})

it('fails when the cursor of one older window stops moving', async () => {
    const fetchPage = feed(spends(900))
    read.mockImplementation(async (request) =>
        request.from === FROM && request.to ? page([qr('2026-02-01')], 'same') : fetchPage(request)
    )
    await expect(run()).rejects.toThrow('stopped before its end')
})

it('retries a failed page and goes on from there', async () => {
    jest.useFakeTimers()
    const rows = spends(900)
    const fetchPage = feed(rows)
    let failed: Parameters<typeof fetchHistoryPage>[0] | undefined
    read.mockImplementation(async (request) => {
        if (!failed && request.to && request.cursor) {
            failed = request
            throw new Error('offline')
        }
        return fetchPage(request)
    })
    const facts = run()
    await jest.runAllTimersAsync()
    await expect(facts).resolves.toEqual(computeWrappedFacts(rows, profile()))
    expect(requests().filter((request) => JSON.stringify(request) === JSON.stringify(failed))).toHaveLength(2)
    jest.useRealTimers()
})

it('fails as a whole when one window keeps failing, and the other windows stop', async () => {
    jest.useFakeTimers()
    let next = 0
    read.mockImplementation(async (request) => {
        if (request.from === FROM && request.to) throw new Error('offline')
        // slow enough that the other windows are still reading when this one gives up
        if (next) await new Promise((resolve) => setTimeout(resolve, 2000))
        return page([qr('2026-02-01')], String(next++))
    })
    const failed = expect(run()).rejects.toThrow('offline')
    await jest.runAllTimersAsync()
    await failed
    expect(requests().filter(({ from, to }) => from === FROM && to)).toHaveLength(3)
    expect(read.mock.calls.length).toBeLessThan(MAX_WRAPPED_PAGES / 2)
    jest.useRealTimers()
})
