import { cache } from 'react'
import { completeHistoryEntry } from '@/utils/history.utils'
import type { HistoryEntry } from '@/utils/history.utils'
import { parseHistoryEntry } from '@/services/history-response'
import { customDecoder, decodeApiResponse } from '@/utils/api-decode'
import { serverFetch } from '@/utils/api-fetch'
import { isRecord } from '@/utils/is-record'

const historyEntryDecoder = customDecoder<HistoryEntry>('HistoryEntry', parseHistoryEntry)

/**
 * Fetches a single history entry from the API. Used for receipt pages.
 *
 * Final-state entries are cacheable; intermediate states are fetched
 * fresh so the shared receipt URL always reflects the latest status.
 *
 * Wrapped in React `cache()`: generateMetadata and the page body both fetch
 * the same entry within one request — this dedupes the second BE roundtrip
 * and guarantees metadata and page render the same snapshot (two live
 * fetches could disagree if the entry settles between them).
 *
 * @param entryId The intent id (or sendlink pubkey, or perk_usage id)
 * @param kind The canonical TransactionIntentKind (or synthetic
 *             'PERK_REWARD' / 'REQUEST_POT'); routes the BE single-entry
 *             dispatcher to the right table.
 * @param timeoutMs Gives up and aborts the read after this long (the link
 *             preview's budget); the page itself waits.
 */
export const getHistoryEntry = cache(
    async (entryId: string, kind: string, authorization?: string, timeoutMs?: number): Promise<HistoryEntry | null> => {
        let response: Response
        try {
            const safeEntryId = encodeURIComponent(entryId)
            const query = new URLSearchParams({ kind }).toString()
            response = await serverFetch(`/history/${safeEntryId}?${query}`, {
                headers: authorization ? { Authorization: authorization } : undefined,
                ...(timeoutMs ? { timeoutMs, signal: AbortSignal.timeout(timeoutMs) } : {}),
            })
        } catch (error) {
            throw new Error(`Unexpected error fetching history entry: ${error}`)
        }

        if (!response.ok && response.status === 404) {
            return null
        }

        const decoded = await decodeApiResponse(response, historyEntryDecoder, {
            route: '/history/:entryId',
            method: 'GET',
            fallbackMessage: `Failed to fetch history entry: ${response.statusText}`,
        })

        if (!decoded.ok) {
            if (decoded.kind === 'http' && decoded.status === 400) {
                const body = isRecord(decoded.body) ? decoded.body : null
                throw new Error(`Sent invalid params when fetching history entry: ${body?.message ?? body?.error}`)
            }
            if (decoded.kind === 'http') {
                throw new Error(`Failed to fetch history entry: ${response.statusText}`)
            }
            throw new Error(decoded.error)
        }

        const entry = await completeHistoryEntry(decoded.data)
        return entry
    }
)
