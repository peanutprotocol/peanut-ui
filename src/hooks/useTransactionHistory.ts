import { TRANSACTIONS } from '@/constants/query.consts'
import { serverFetch } from '@/utils/api-fetch'
import type { InfiniteData, InfiniteQueryObserverResult, QueryObserverResult } from '@tanstack/react-query'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { completeHistoryEntry } from '@/utils/history.utils'
import type { HistoryEntry } from '@/utils/history.utils'
import { getTokenDetails } from '@/utils/token.utils'
import type { ChargeEntry } from '@/services/services.types'
import { formatUnits, type Address } from 'viem'
import { isDemoMode } from '@/utils/demo'
import { DEMO_HISTORY_ENTRIES } from '@/constants/demo-data'
import { getDemoTransactions } from '@/utils/demo-transactions'
import { parseHistoryPage } from '@/services/history-response'
import { customDecoder, decodeApiResponse } from '@/utils/api-decode'
import * as Sentry from '@/utils/sentry-lazy'

const historyPageDecoder = customDecoder('HistoryPage', parseHistoryPage)

//TODO: remove and import all from utils everywhere
export { EHistoryUserRole } from '@/utils/history.utils'
export type { HistoryEntry, HistoryEntryType, HistoryUserRole } from '@/utils/history.utils'

type LatestHistoryResult = QueryObserverResult<HistoryResponse>
type InfiniteHistoryResult = InfiniteQueryObserverResult<InfiniteData<HistoryResponse>>

export type HistoryResponse = {
    entries: HistoryEntry[]
    cursor?: string
    hasMore: boolean
}

// Hook options
type UseTransactionHistoryOptions = {
    cacheScope?: string
    /** ISO date-time: only entries created since then. Give the query its own `cacheScope`. */
    from?: string
    mode?: 'infinite' | 'latest'
    limit?: number
    enabled?: boolean
    username?: string
    filterMutualTxs?: boolean
}

/** Absolute ceiling on requests per latest-mode load — the sole bounded-work
 *  safety net. A page that yields no NEW unique row is not a reason to stop:
 *  a pot with dozens of contributions collapses many consecutive pages into
 *  its own rollup uuid while each one still advances the cursor toward the
 *  older activity behind it. */
const MAX_LATEST_PAGES = 10

/** The API applies its limit to raw intents BEFORE the pot rollup, so asking
 *  for several intents per wanted row makes a page collapse to more unique
 *  rows. Capped at the API's own default page size. */
const LATEST_PAGE_SIZE_MULTIPLIER = 5
const MAX_LATEST_PAGE_SIZE = 50

/** Page size for the infinite history list. */
const DEFAULT_INFINITE_PAGE_SIZE = 50

/** Unique ROWS latest mode collects when the caller names no limit. Its own
 *  constant, deliberately not the infinite page size: latest mode spends this
 *  number as a row target the cursor loop fills toward, not as a page size. */
const DEFAULT_LATEST_UNIQUE_ROWS = 10

/** A caller-supplied limit, or the mode's default when it is absent or not a
 *  usable positive number. */
function resolveLimit(limit: number | undefined, fallback: number): number {
    return typeof limit === 'number' && Number.isFinite(limit) && limit > 0 ? Math.ceil(limit) : fallback
}

export function latestPageSize(limit: number): number {
    const rows = resolveLimit(limit, DEFAULT_LATEST_UNIQUE_ROWS)
    // Never ask for fewer raw rows than unique rows wanted: the API limit counts
    // intents BEFORE pot rollup, so a page can only collapse to fewer rows than
    // it fetched. The cap bounds ordinary requests, but a caller wanting more
    // rows than the cap raises it rather than guaranteeing extra round trips.
    return Math.max(Math.min(rows * LATEST_PAGE_SIZE_MULTIPLIER, MAX_LATEST_PAGE_SIZE), rows)
}

/**
 * A pot's collected total, summed from its deduplicated charge union.
 *
 * Mirrors the BE's authoritative rule (peanut-api-ts src/charge/collected.ts):
 * only SUCCESSFUL payments count; a paid charge contributes the sum of its
 * settled `paidAmountInRequestedToken` (base units of the REQUESTED token),
 * falling back to the requested `tokenAmount` when a paid charge has no
 * settled figure yet. Charges with no successful payment contribute nothing.
 *
 * Returns undefined when the sum can't be trusted: no charges shipped, or the
 * link's token isn't in the token list (the rollup's charge projection omits
 * tokenDecimals, so base units can't be scaled without it).
 */
function sumCollectedFromCharges(entry: HistoryEntry, charges: ChargeEntry[]): number | undefined {
    if (!charges.length || !entry.tokenAddress || !entry.chainId) return undefined
    const decimals = getTokenDetails({ tokenAddress: entry.tokenAddress as Address, chainId: entry.chainId })?.decimals
    if (decimals === undefined) return undefined

    let total = 0
    for (const charge of charges) {
        const successful = (charge.payments ?? []).filter((payment) => payment.status === 'SUCCESSFUL')
        if (!successful.length) continue
        // Absent is not zero: a paid charge awaiting its settled figure falls
        // back to the requested amount, but an explicit 0 settles as 0 — else a
        // zero-amount settlement would read as the full goal and mark an unpaid
        // request completed. `every`, not `some`: with one payment settled and
        // another still missing its figure, summing would silently count the
        // missing leg as 0 and undercount the pot, so fall back for the whole
        // charge instead.
        const allSettled = successful.every(
            (p) => p.paidAmountInRequestedToken !== undefined && p.paidAmountInRequestedToken !== null
        )
        if (!allSettled) {
            total += Number(charge.tokenAmount || 0)
            continue
        }
        let settled = 0n
        try {
            settled = successful.reduce((sum, p) => sum + BigInt(p.paidAmountInRequestedToken ?? 0), 0n)
        } catch {
            return undefined
        }
        total += Number(formatUnits(settled, decimals))
    }
    return total
}

/**
 * Merges two copies of the same request-pot rollup row.
 *
 * Every page holding any of a pot's charges re-emits the rollup under the link
 * uuid, and each copy aggregates ONLY its own page window (BE:
 * mapRequestLinkRollup over that page's potCharges) — so no single page's
 * precomputed `totalAmountCollected` is authoritative, and the windows can be
 * disjoint (page 1 sums $10, page 2 sums a different $2 of the same $12 goal).
 * Picking one page's figure loses the rest; adding them double-counts the
 * charges that repeat at a page boundary.
 *
 * Rule: union the `charges` by uuid and re-derive the total from that union
 * plus the larger bank part (`extraData.receivedAmount`, once), take the later
 * `timestamp` and the status with its settlement stamps from that copy, and
 * keep the earlier (page-0) copy for everything else — the other link-level
 * fields (amount/goal, recipient) are identical across copies, and page 0 is
 * the freshest for a websocket-prepended row. When no page shipped a charges array (or the token
 * is unknown) the re-derivation isn't possible, so the greater precomputed
 * page total is used instead; it also floors the re-derived value so a page
 * reporting more than its own charges account for can never lose ground.
 */
function mergeRepeatedEntry(existing: HistoryEntry, incoming: HistoryEntry): HistoryEntry {
    const chargesByUuid = new Map((existing.charges ?? []).map((c) => [c.uuid, c]))
    for (const charge of incoming.charges ?? []) {
        if (!chargesByUuid.has(charge.uuid)) chargesByUuid.set(charge.uuid, charge)
    }
    const charges = [...chargesByUuid.values()]

    const greatestPageTotal = Math.max(existing.totalAmountCollected ?? 0, incoming.totalAmountCollected ?? 0)
    // Bank deposits are no charge: each copy's total includes them, the charge
    // union does not, so add them once. The bank amount only grows, and a
    // deposit can land between two page fetches: take the larger copy's.
    const bankReceived = Math.max(bankReceivedOf(existing), bankReceivedOf(incoming))
    const carriesBankAmount =
        existing.extraData?.receivedAmount !== undefined || incoming.extraData?.receivedAmount !== undefined
    const chargesTotal = sumCollectedFromCharges(existing, charges)
    const derivedTotal = chargesTotal === undefined ? undefined : chargesTotal + bankReceived
    // `>=`, not `>`: a rollup repeats under the same uuid on every page holding
    // its charges and its timestamp does NOT move when the link status flips, so
    // a strict comparison would keep page 0's stale status through a
    // mid-pagination OPEN → CLOSED change.
    const newer = new Date(incoming.timestamp).getTime() >= new Date(existing.timestamp).getTime()

    const fresher = newer ? incoming : existing

    return {
        ...existing,
        timestamp: fresher.timestamp,
        // Link-level state can change mid-pagination (a request closed between
        // pages), and the status drives the pill — take it from the fresher
        // copy, with the settlement stamps that go with it so the three always
        // agree. Identity fields stay with page 0, which is the freshest for a
        // websocket-prepended row.
        status: fresher.status,
        completedAt: fresher.completedAt,
        cancelledAt: fresher.cancelledAt,
        totalAmountCollected:
            derivedTotal !== undefined ? Math.max(derivedTotal, greatestPageTotal) : greatestPageTotal,
        charges: charges.length ? charges : existing.charges,
        // Written back so a third page merging into this result still sees it.
        ...(carriesBankAmount ? { extraData: { ...existing.extraData, receivedAmount: String(bankReceived) } } : {}),
    }
}

/** A rollup copy's bank part, in USD; 0 when absent or malformed. */
function bankReceivedOf(entry: HistoryEntry): number {
    const amount = Number(entry.extraData?.receivedAmount ?? 0)
    return Number.isFinite(amount) ? amount : 0
}

/**
 * Follows the history cursor until `limit` UNIQUE rows are collected, the
 * feed is exhausted, or the cursor stops advancing — with `maxPages` as the
 * bounded-work ceiling.
 *
 * Needed because the API applies its limit to raw transaction intents BEFORE
 * collapsing a request pot's contributions into one rollup row — a page whose
 * newest intents are all contributions to the same pot comes back as a single
 * row with hasMore:true, so one fetch (any fixed limit) can't guarantee the
 * requested number of distinct rows. A page that adds no new uuid is still
 * progress as long as its cursor advanced; only an unmoved cursor means the
 * window is stuck. `hasMore` is reported from the last page fetched, so a
 * caller can tell the ceiling stopped it short of an exhausted feed.
 */
export async function collectLatestEntries(
    fetchPage: (cursor?: string) => Promise<HistoryResponse>,
    limit: number,
    maxPages: number = MAX_LATEST_PAGES
): Promise<HistoryResponse> {
    const byUuid = new Map<string, HistoryEntry>()
    let cursor: string | undefined
    let hasMore = false

    for (let page = 0; page < maxPages; page++) {
        const res = await fetchPage(cursor)
        for (const entry of res.entries) {
            const existing = byUuid.get(entry.uuid)
            byUuid.set(entry.uuid, existing ? mergeRepeatedEntry(existing, entry) : entry)
        }
        hasMore = res.hasMore

        if (!hasMore || byUuid.size >= limit) break
        // an unchanged or missing cursor cannot advance the window — stop
        // instead of refetching the same page (mirrors getNextPageParam below)
        if (!res.cursor || res.cursor === cursor) break
        cursor = res.cursor
    }

    return { entries: [...byUuid.values()].slice(0, limit), cursor, hasMore: hasMore || byUuid.size > limit }
}

export function useTransactionHistory(options: {
    mode: 'latest'
    limit?: number
    enabled?: boolean
    username?: string
    filterMutualTxs?: boolean
}): LatestHistoryResult

export function useTransactionHistory(options: {
    mode?: 'infinite'
    cacheScope?: string
    from?: string
    limit?: number
    enabled?: boolean
}): InfiniteHistoryResult

/**
 * A flexible hook for fetching transaction history with two modes:
 * - 'infinite': For the main history page with infinite scrolling
 * - 'latest': For showing the most recent transactions on the home page
 */
export function useTransactionHistory({
    mode = 'infinite',
    cacheScope,
    from,
    limit,
    enabled = true,
    username,
    filterMutualTxs,
}: UseTransactionHistoryOptions): LatestHistoryResult | InfiniteHistoryResult {
    // Defaulted per mode rather than once at destructuring: the same number
    // means a page size to the infinite list and a unique-row target to the
    // latest cursor loop, so one shared default would have latest mode chase
    // a page's worth of distinct rows and bottom out on the page ceiling.
    const infiniteLimit = resolveLimit(limit, DEFAULT_INFINITE_PAGE_SIZE)
    const latestLimit = resolveLimit(limit, DEFAULT_LATEST_UNIQUE_ROWS)
    // `signal` is React Query's: it aborts the request when the query is
    // cancelled or superseded, so a restarted fetch does not keep the old
    // connection open. The API still runs the aborted query to the end.
    const fetchHistory = async ({
        cursor,
        limit,
        signal,
    }: {
        cursor?: string
        limit: number
        signal?: AbortSignal
    }): Promise<HistoryResponse> => {
        // demo mode: transactions made this session (utils/demo-transactions.ts)
        // prepended to the static seed. Run through completeHistoryEntry (same as
        // real entries below) so amounts/links format correctly.
        if (isDemoMode()) {
            const all = [...getDemoTransactions(), ...DEMO_HISTORY_ENTRIES]
            const entries = await Promise.all(all.slice(0, limit).map(completeHistoryEntry))
            return { entries, hasMore: false }
        }

        const queryParams = new URLSearchParams()
        if (cursor) queryParams.append('cursor', cursor)
        if (limit) queryParams.append('limit', limit.toString())
        if (from) queryParams.append('from', from)
        // append targetUsername to the query params if filterMutualTxs is true and username is provided
        if (filterMutualTxs && username) queryParams.append('targetUsername', username)

        // no-store: home Activity must never render a cached copy of history
        // (server also sends Cache-Control: no-store; this covers the WebView path)
        const response = await serverFetch(`/users/history?${queryParams.toString()}`, {
            method: 'GET',
            cache: 'no-store',
            signal,
        })

        if (!response.ok) {
            throw new Error(`Failed to fetch history: ${response.statusText}`)
        }

        const decoded = await decodeApiResponse(response, historyPageDecoder, {
            route: '/users/history',
            method: 'GET',
            fallbackMessage: 'The history has the wrong shape.',
        })
        if (!decoded.ok) {
            // the screens show their history error state for a thrown read
            Sentry.captureMessage('History page has the wrong shape', {
                level: 'warning',
                extra: { route: '/users/history', method: 'GET' },
            })
            throw new Error('The history has the wrong shape.')
        }

        return {
            ...decoded.data,
            entries: await Promise.all(decoded.data.entries.map(completeHistoryEntry)),
        }
    }

    // Both hooks run unconditionally on every render (Rules of Hooks). The disabled one
    // sits idle thanks to its `enabled` flag — no network, no work — so this has no
    // runtime cost over the conditional version, while removing the hook-order corruption
    // that bites if a caller ever flips `mode` mid-life.

    // Latest transactions (home page). Follows the cursor inside the queryFn
    // until `limit` unique rows are available (see collectLatestEntries) —
    // one page suffices for typical feeds, so this rarely refetches.
    // Cached in TQ memory (30s stale) and saved on the device by queryPersistence;
    // the HTTP response is no-store end to end.
    const latestQuery = useQuery({
        queryKey: [
            TRANSACTIONS,
            'latest',
            { limit: latestLimit, targetUsername: filterMutualTxs ? username : undefined },
        ],
        queryFn: ({ signal }) =>
            collectLatestEntries(
                (cursor) => fetchHistory({ cursor, limit: latestPageSize(latestLimit), signal }),
                latestLimit
            ),
        enabled: mode === 'latest' && enabled,
        staleTime: 30 * 1000,
        gcTime: 5 * 60 * 1000,
        refetchOnMount: true,
        refetchOnWindowFocus: true,
    })

    // Infinite scrolling (main history page).
    const infiniteQuery = useInfiniteQuery({
        // A year recap can read many pages. Keep them out of the scrolling feed and scope them to its viewer.
        queryKey: [TRANSACTIONS, 'infinite', { limit: infiniteLimit, cacheScope }],
        queryFn: ({ pageParam, signal }) => fetchHistory({ cursor: pageParam, limit: infiniteLimit, signal }),
        initialPageParam: undefined as string | undefined,
        getNextPageParam: (lastPage, _allPages, lastPageParam) => {
            if (!lastPage.hasMore) return undefined
            // A cursor that did not advance means the API is re-serving the
            // same window — `openRequestLinks` re-queries with no exclusion,
            // so a user with `limit`-many open request links gets an identical
            // page forever. Duplicate rows used to grow the list and push the
            // loader out of the viewport, which paced infinite scroll; now
            // that they are deduped the list stops growing, the loader stays
            // intersecting, and useInfiniteScroll rebuilds its observer on
            // every isFetchingNextPage flip — an unbounded auto-fetch loop.
            // Stopping is correct: an unchanged cursor yields no new rows.
            if (lastPage.cursor === lastPageParam) return undefined
            return lastPage.cursor
        },
        enabled: mode === 'infinite' && enabled,
        // A scoped recap freezes a single run. Start fresh on re-entry and release the extra pages on exit.
        staleTime: cacheScope ? 0 : 30 * 1000,
        gcTime: cacheScope ? 0 : 5 * 60 * 1000,
    })

    return mode === 'latest' ? latestQuery : infiniteQuery
}
