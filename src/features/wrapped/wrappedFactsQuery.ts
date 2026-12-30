import { WRAPPED_FACTS } from '@/constants/query.consts'
import { fetchHistoryPage } from '@/hooks/useTransactionHistory'
import type { IUserProfile } from '@/interfaces/interfaces'
import type { HistoryEntry } from '@/utils/history.utils'
import { retryAsync } from '@/utils/retry.utils'
import { computeWrappedFacts, type WrappedFacts } from './facts'

const PAGE_SIZE = 50
// Stop at 3,000 rows. Never show partial counts.
export const MAX_WRAPPED_PAGES = 60
// The API filters on creation, the facts count by settlement: half a year keeps whatever settled late.
const HISTORY_FROM = '2025-07-01T00:00:00.000Z'

/** An answer and not an error: reading again cannot shorten the history. */
export const TOO_LONG = 'tooLong'

async function readWrappedFacts(user: IUserProfile): Promise<WrappedFacts | typeof TOO_LONG> {
    const entries: HistoryEntry[] = []
    let cursor: string | undefined
    for (let read = 0; read < MAX_WRAPPED_PAGES; read++) {
        const request = { cursor, limit: PAGE_SIZE, from: HISTORY_FROM }
        const page = await retryAsync(() => fetchHistoryPage(request))
        entries.push(...page.entries)
        // The cursor dates creation, not settlement, so only the end of the feed covers the year.
        if (!page.hasMore) return computeWrappedFacts(entries, user)
        if (!page.cursor || page.cursor === cursor) throw new Error('The Wrapped history stopped before its end.')
        cursor = page.cursor
    }
    return TOO_LONG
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
