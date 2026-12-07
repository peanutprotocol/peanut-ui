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

const historyEntryDecoder = customDecoder<HistoryEntry>('GET /history/:id', parseHistoryEntry)

// Reads of a cached query before its payback first read PENDING, keyed by the TanStack Query
// instance so leaving and reopening a receipt keeps the per-query budget without leaking memory.
const paybackStartReads = new WeakMap<object, number>()

/**
 * One history entry, read by id and kind from GET /history/:id. The API
 * resolves an entry by both, so the wrong kind 404s even with the right id.
 *
 * Polls every 15 s while the receipt can still change (`isSettling`): a
 * pending transaction can settle, and a withdrawal's network fee can land
 * after the row completes. A completed card or QR payment also polls while
 * its Rewards payback is PENDING, for at most the same ten minutes from the
 * first PENDING read.
 */
export function useHistoryEntry(
    entryId: string | null | undefined,
    kind: IntentKind | undefined,
    { enabled = true, retry }: { enabled?: boolean; retry?: boolean } = {}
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
            if (!state.data) return false
            if (isSettling(state.data, Date.now())) return SETTLING_POLL_MS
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
