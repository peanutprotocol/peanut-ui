import { useRef } from 'react'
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
    // reads of this query before its payback first read PENDING; settling reads must not spend the payback budget
    const paybackStart = useRef<{ queryHash: string; readsBefore: number } | null>(null)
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
        refetchInterval: ({ state, queryHash }) => {
            if (!state.data) return false
            if (isSettling(state.data, Date.now())) return SETTLING_POLL_MS
            if (state.data.extraData?.rewardsPaidBack?.state !== 'PENDING') return false
            if (paybackStart.current?.queryHash !== queryHash)
                paybackStart.current = { queryHash, readsBefore: state.dataUpdateCount - 1 }
            return state.dataUpdateCount - paybackStart.current.readsBefore < PAYBACK_POLL_LIMIT
                ? SETTLING_POLL_MS
                : false
        },
    })
}
