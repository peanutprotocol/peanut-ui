import { WRAPPED_FACTS } from '@/constants/query.consts'
import { fetchHistoryPage } from '@/hooks/useTransactionHistory'
import type { IUserProfile } from '@/interfaces/interfaces'
import type { HistoryEntry } from '@/utils/history.utils'
import { retryAsync } from '@/utils/retry.utils'
import { computeWrappedFacts, type WrappedFacts } from './facts'

// the most the API serves
const PAGE_SIZE = 100
// 30 pages hold 3,000 rows, and four more allow for windows that share rows and end on a part-filled page.
// Never show partial counts. Even with two retries for every page this is 102 requests; the API allows 120 a minute.
export const MAX_WRAPPED_PAGES = 34
// The API filters on creation, the facts count by settlement: half a year keeps whatever settled late.
const HISTORY_FROM = '2025-07-01T00:00:00.000Z'
// Where the rest of a long history is cut, as shares of its span from the oldest end.
// The windows grow with age (1:2:3:4), because recent months usually hold more rows.
const CUTS = [0.9, 0.7, 0.4]

/** An answer and not an error: reading again cannot shorten the history. */
export const TOO_LONG = 'tooLong'

type HistoryWindow = { from: string; to?: string }

/**
 * Four windows that together hold every row the first page left. The newest one goes on from the first page's
 * cursor. The API includes both bounds, so neighbours share the row on a cut and none falls between them.
 * The place of a cut only balances the work: it cannot lose a row.
 */
function splitRest(reached: Date | string | undefined, joined: Date | string): HistoryWindow[] {
    const start = Math.max(Date.parse(HISTORY_FROM), new Date(joined).getTime() || 0)
    const end = Math.max(start, reached ? new Date(reached).getTime() : Date.now())
    const cuts = CUTS.map((share) => new Date(start + (end - start) * share).toISOString())
    return [...cuts, HISTORY_FROM].map((from, i) => ({ from, to: cuts[i - 1] }))
}

/**
 * A payment from a friend can also exist as a deposit with the same transaction hash. The API hides that deposit
 * only when it reads both for one page, and a cut or a page end can separate them.
 */
function withoutTwinDeposits(entries: HistoryEntry[]): HistoryEntry[] {
    const isDeposit = (entry: HistoryEntry) => entry.extraData?.kind === 'CRYPTO_DEPOSIT'
    const paid = new Set(
        entries
            .filter((entry) => !isDeposit(entry))
            .flatMap((entry) => [
                entry.txHash,
                // a request's rollup names the payments inside it
                ...(entry.charges ?? []).flatMap((charge) => charge.payments?.map((p) => p.payerTransactionHash) ?? []),
            ])
    )
    return entries.filter((entry) => !isDeposit(entry) || !entry.txHash || !paid.has(entry.txHash))
}

async function readWrappedFacts(user: IUserProfile): Promise<WrappedFacts | typeof TOO_LONG> {
    // shared by all windows
    let pagesLeft = MAX_WRAPPED_PAGES

    async function readPage(range: HistoryWindow, cursor?: string) {
        pagesLeft--
        const page = await retryAsync(() => fetchHistoryPage({ ...range, cursor, limit: PAGE_SIZE }))
        if (page.hasMore && (!page.cursor || page.cursor === cursor))
            throw new Error('The Wrapped history stopped before its end.')
        return page
    }

    async function readWindow(range: HistoryWindow, cursor?: string): Promise<HistoryEntry[] | typeof TOO_LONG> {
        const entries: HistoryEntry[] = []
        while (pagesLeft > 0) {
            const page = await readPage(range, cursor)
            entries.push(...page.entries)
            // The cursor dates creation, not settlement, so only the end of the window covers it.
            if (!page.hasMore) return entries
            cursor = page.cursor
        }
        return TOO_LONG
    }

    const first = await readPage({ from: HISTORY_FROM })
    if (!first.hasMore) return computeWrappedFacts(first.entries, user)

    try {
        const windows = await Promise.all(
            splitRest(first.entries.at(-1)?.timestamp, user.user.createdAt).map((range, i) =>
                readWindow(range, i === 0 ? first.cursor : undefined)
            )
        )
        // Newest first, as one long read: the first copy of a repeated row counts.
        const entries = [...first.entries]
        for (const rows of windows) {
            if (rows === TOO_LONG) return TOO_LONG
            entries.push(...rows)
        }
        return computeWrappedFacts(withoutTwinDeposits(entries), user)
    } catch (error) {
        // the other windows stop after the page they are on
        pagesLeft = 0
        throw error
    }
}

/**
 * The member's recap. Home reads it ahead, Wrapped plays it, and queryPersistence saves it on the device.
 * It takes no abort signal: a member who leaves Wrapped early finds it ready the next time.
 */
export const wrappedFactsQuery = (user: IUserProfile | null | undefined) => ({
    queryKey: [WRAPPED_FACTS, user?.user.userId],
    queryFn: () => readWrappedFacts(user!),
    // each page retries on its own: a retry here would start a long history over
    retry: false,
})
