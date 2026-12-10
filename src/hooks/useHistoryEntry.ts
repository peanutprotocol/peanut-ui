import { useQuery } from '@tanstack/react-query'
import { TRANSACTIONS } from '@/constants/query.consts'
import { type IntentKind } from '@/components/TransactionDetails/strategies/registry'
import { customDecoder, decodeApiResponse } from '@/utils/api-decode'
import { apiFetch } from '@/utils/api-fetch'
import { completeHistoryEntry, isSettling, SETTLE_WINDOW_MS, type HistoryEntry } from '@/utils/history.utils'
import { parseHistoryEntry } from '@/services/history-response'

const SETTLING_POLL_MS = 15_000
// a card entry carries no completedAt to bound a payback wait by, so the receipt bounds it by its own reads
const PAYBACK_POLL_LIMIT = SETTLE_WINDOW_MS / SETTLING_POLL_MS
// A caller that waits on the result reads again after a failed first read, at most this many times:
// about a minute at 3 s, with the client's own retries between.
const FAILED_FIRST_READ_LIMIT = 10
// A payment's success screen waits this long for the Rewards payback, which lands shortly after it
const PAYBACK_AWAIT_POLL_MS = 2_500
const PAYBACK_AWAIT_MS = 15_000

const historyEntryDecoder = customDecoder<HistoryEntry>('GET /history/:id', parseHistoryEntry)

// Reads of a cached query before its payback first read PENDING, keyed by the TanStack Query
// instance so leaving and reopening a receipt keeps the per-query budget without leaking memory.
const paybackStartReads = new WeakMap<object, number>()
// When a query first waited for a payback its entry did not carry yet, so reopening it does not wait again.
const paybackAwaitStart = new WeakMap<object, number>()

/**
 * One history entry, read by id and kind from GET /history/:id. The API
 * resolves an entry by both, so the wrong kind 404s even with the right id.
 *
 * Polls every 15 s while the receipt can still change (`isSettling`): a
 * pending transaction can settle, and a withdrawal's network fee can land
 * after the row completes. A completed card or QR payment also polls while
 * its Rewards payback is PENDING, for at most the same ten minutes from the
 * first PENDING read.
 *
 * `pollMs` is for a screen that waits on the result (a Pix payout's outcome):
 * the interval it returns replaces the 15 s while the entry settles, and keeps
 * a failed first read trying again, a bounded number of times. Undefined keeps
 * the default. It gets no entry until a read succeeds.
 *
 * `awaitPayback` is for a payment's success screen: while the entry carries no
 * Rewards payback it reads every 2.5 s, for at most 15 s from the first such read.
 */
export function useHistoryEntry(
    entryId: string | null | undefined,
    kind: IntentKind | undefined,
    {
        enabled = true,
        retry,
        pollMs,
        awaitPayback = false,
    }: {
        enabled?: boolean
        retry?: boolean
        pollMs?: (entry: HistoryEntry | undefined) => number | undefined
        awaitPayback?: boolean
    } = {}
) {
    return useQuery({
        queryKey: [TRANSACTIONS, 'entry', entryId, kind],
        enabled: enabled && Boolean(entryId && kind),
        ...(retry !== undefined && { retry }),
        queryFn: async (): Promise<HistoryEntry> => {
            const response = await apiFetch(`/history/${encodeURIComponent(entryId!)}?kind=${kind}`)
            if (!response.ok) throw new Error(`Failed to fetch history entry: ${response.status}`)
            const decoded = await decodeApiResponse(response, historyEntryDecoder, {
                route: 'GET /history/:id',
                fallbackMessage: 'Failed to decode history entry',
            })
            if (!decoded.ok) throw new Error(decoded.error)
            return completeHistoryEntry(decoded.data)
        },
        refetchInterval: (query) => {
            const { state } = query
            const waitingMs = pollMs?.(state.data)
            if (!state.data) {
                // a waiting screen with no entry would otherwise show its loader until its own timeout
                return waitingMs !== undefined && state.errorUpdateCount < FAILED_FIRST_READ_LIMIT ? waitingMs : false
            }
            if (awaitPayback && !state.data.extraData?.rewardsPaidBack) {
                const since = paybackAwaitStart.get(query) ?? Date.now()
                paybackAwaitStart.set(query, since)
                if (Date.now() - since < PAYBACK_AWAIT_MS) return PAYBACK_AWAIT_POLL_MS
            }
            if (isSettling(state.data, Date.now())) return waitingMs ?? SETTLING_POLL_MS
            if (state.data.extraData?.rewardsPaidBack?.state !== 'PENDING') {
                paybackStartReads.delete(query)
                return false
            }
            let readsBefore = paybackStartReads.get(query)
            if (readsBefore === undefined || state.dataUpdateCount < readsBefore) {
                readsBefore = state.dataUpdateCount - 1
                paybackStartReads.set(query, readsBefore)
            }
            return state.dataUpdateCount - readsBefore < PAYBACK_POLL_LIMIT ? SETTLING_POLL_MS : false
        },
    })
}
