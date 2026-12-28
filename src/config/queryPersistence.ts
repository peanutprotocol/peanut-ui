import { hydrate, type Query, type QueryClient } from '@tanstack/react-query'
import { persistQueryClientSubscribe, type PersistedClient } from '@tanstack/query-persist-client-core'
import { createSyncStoragePersister } from '@tanstack/query-sync-storage-persister'
import Cookies from 'js-cookie'
import { TRANSACTIONS, USER } from '@/constants/query.consts'
import type { HistoryResponse } from '@/hooks/useTransactionHistory'
import { isCapacitor } from '@/utils/capacitor'
import { isDemoMode } from '@/utils/demo'
import { isRecord } from '@/utils/is-record'
import { resilientWebStorage } from '@/utils/safe-storage'

/**
 * Saves the profile and the Home history page to the device so a cold start
 * paints Home before /users/me answers. The balance is never saved: Home shows
 * it only from a live read.
 */

const STORAGE_KEY = 'peanut-query-cache'
// The saved history holds names, so it expires.
export const PERSISTED_QUERY_MAX_AGE_MS = 24 * 60 * 60 * 1000
// Restored data skips the response parsers, so a new build drops what an older build saved.
const BUSTER = process.env.NEXT_PUBLIC_GIT_COMMIT_HASH ?? ''

const isHomeHistoryKey = (key: readonly unknown[]) =>
    key[0] === TRANSACTIONS && key[1] === 'latest' && isRecord(key[2]) && key[2].targetUsername === undefined

/** The allowlist. A key not matched here never reaches the device. */
export function isPersistedQueryKey(key: readonly unknown[]): boolean {
    return (key.length === 1 && key[0] === USER) || isHomeHistoryKey(key)
}

// on web every tab shares the session cookie (set in auth-token.ts), so a tab
// that missed a logout in another tab stops saving once the cookie is gone.
// auth-token.ts is not imported: its imports lead back to this file.
const hasSession = () => isCapacitor() || Cookies.get('jwt-token') !== undefined

const shouldPersistQuery = (query: Query) =>
    hasSession() &&
    !isDemoMode() &&
    query.state.status === 'success' &&
    query.state.data != null &&
    isPersistedQueryKey(query.queryKey)

type StoredHistory = Omit<HistoryResponse, 'entries'> & {
    entries: Array<Omit<HistoryResponse['entries'][number], 'timestamp'> & { timestamp: string | Date }>
}

// A sent link's rebuilt claim URL carries its password: it stays out of storage.
const withoutClaimLinks = (data: HistoryResponse): HistoryResponse => ({
    ...data,
    entries: data.entries.map((entry) =>
        entry.extraData?.link ? { ...entry, extraData: { ...entry.extraData, link: undefined } } : entry
    ),
})

// JSON turns the entry dates into strings; the history rows read them as Dates.
const withDates = (data: StoredHistory): HistoryResponse => ({
    ...data,
    entries: data.entries.map((entry) => ({
        ...entry,
        timestamp: new Date(entry.timestamp),
        cancelledAt: entry.cancelledAt ? new Date(entry.cancelledAt) : undefined,
    })),
})

const mapHistory = (client: PersistedClient, map: (data: never) => HistoryResponse): PersistedClient => ({
    ...client,
    clientState: {
        ...client.clientState,
        queries: client.clientState.queries.map((query) =>
            isHomeHistoryKey(query.queryKey)
                ? { ...query, state: { ...query.state, data: map(query.state.data as never) } }
                : query
        ),
    },
})

const isBrowser = typeof window !== 'undefined'

const persister = createSyncStoragePersister({
    // guarded: restricted browsers throw on any localStorage access
    storage: isBrowser ? resilientWebStorage : undefined,
    key: STORAGE_KEY,
    serialize: (client) => JSON.stringify(mapHistory(client, withoutClaimLinks)),
    deserialize: (raw) => mapHistory(JSON.parse(raw) as PersistedClient, withDates),
})

/** Removes the saved data. Runs wherever the account's cached reads are dropped. */
export function clearPersistedQueries(): void {
    persister.removeClient()
}

/**
 * Restores synchronously, before the first render, then saves on every cache
 * change. Restored queries are marked invalid so they refetch on mount: the
 * saved profile is a placeholder until /users/me confirms the session.
 */
export function setupQueryPersistence(queryClient: QueryClient): void {
    if (!isBrowser) return
    try {
        const saved = persister.restoreClient() as PersistedClient | undefined
        if (saved) {
            const expired = !saved.timestamp || Date.now() - saved.timestamp > PERSISTED_QUERY_MAX_AGE_MS
            if (expired || saved.buster !== BUSTER || isDemoMode() || !hasSession()) {
                clearPersistedQueries()
            } else {
                // every save resets saved.timestamp, so the age also counts per query from its fetch
                const queries = saved.clientState.queries
                    .filter((query) => isPersistedQueryKey(query.queryKey))
                    .filter((query) => Date.now() - query.state.dataUpdatedAt <= PERSISTED_QUERY_MAX_AGE_MS)
                    .map((query) => ({ ...query, state: { ...query.state, isInvalidated: true } }))
                hydrate(queryClient, { mutations: [], queries })
            }
        }
    } catch {
        clearPersistedQueries()
    }
    persistQueryClientSubscribe({
        queryClient,
        persister,
        buster: BUSTER,
        dehydrateOptions: { shouldDehydrateQuery: shouldPersistQuery, shouldDehydrateMutation: () => false },
    })
}
