import { hashKey, hydrate, type Query, type QueryClient } from '@tanstack/react-query'
import { persistQueryClientSubscribe, type PersistedClient } from '@tanstack/query-persist-client-core'
import { createSyncStoragePersister } from '@tanstack/query-sync-storage-persister'
import Cookies from 'js-cookie'
import { SAVED_FRIEND_OFFER, TRANSACTIONS, USER, WRAPPED_FACTS } from '@/constants/query.consts'
import { getBankAccountCountryCode } from '@/constants/countryCurrencyMapping'
import type { HistoryResponse } from '@/hooks/useTransactionHistory'
import { AccountType, type Account, type IUserProfile } from '@/interfaces/interfaces'
import { isCapacitor } from '@/utils/capacitor'
import { parseUserProfile } from '@/services/user-profile'
import { isDemoMode } from '@/utils/demo'
import { isRecord } from '@/utils/is-record'
import { resilientWebStorage } from '@/utils/safe-storage'
import { tokenUserId } from '@/utils/token-user-id'

/**
 * Saves the profile, the Home history page and the friend offer card Home last
 * showed to the device so a cold start paints Home before /users/me answers.
 * Saves the Wrapped recap too (counts, weeks and country codes), so it opens
 * without reading the whole year again.
 * The balance is never saved: Home shows it only from a live read. Bank details
 * are never saved either (`profileForDevice`, `historyForDevice`): screens that
 * read saved accounts wait for this session's live /users/me and treat a failed
 * read as an error, never as "no accounts" (`profileAccountsStatus`).
 */

const STORAGE_KEY = 'peanut-query-cache'
// The saved history holds names, so it expires.
export const PERSISTED_QUERY_MAX_AGE_MS = 24 * 60 * 60 * 1000
// Restored data skips the response parsers, so a new build drops what an older build saved.
const BUSTER = process.env.NEXT_PUBLIC_GIT_COMMIT_HASH ?? ''

const isProfileKey = (key: readonly unknown[]) => key.length === 1 && key[0] === USER

const isHomeHistoryKey = (key: readonly unknown[]) =>
    key[0] === TRANSACTIONS && key[1] === 'latest' && isRecord(key[2]) && key[2].targetUsername === undefined

const ACCOUNT_KEYS: readonly unknown[] = [SAVED_FRIEND_OFFER, WRAPPED_FACTS]
// the second key part is the account id, which restore checks against the profile
const isAccountKey = (key: readonly unknown[]) =>
    key.length === 2 && ACCOUNT_KEYS.includes(key[0]) && typeof key[1] === 'string'

/** The allowlist. A key not matched here never reaches the device. */
export function isPersistedQueryKey(key: readonly unknown[]): boolean {
    return isProfileKey(key) || isHomeHistoryKey(key) || isAccountKey(key)
}

const shouldPersistQuery = (query: Query) =>
    query.state.status === 'success' && query.state.data != null && isPersistedQueryKey(query.queryKey) && !isDemoMode()

// native keeps its token in memory in auth-token.ts, which registers this reader:
// importing auth-token here would close an import cycle
let readNativeToken: () => string | null = () => null
export function registerNativeTokenReader(read: () => string | null): void {
    readNativeToken = read
}

// web tabs share the session cookie (set in auth-token.ts) and this storage key
const sessionUserId = () => tokenUserId(isCapacitor() ? readNativeToken() : (Cookies.get('jwt-token') ?? null))

// the saved history has no owner of its own: it is saved and restored only together with the profile.
// a profile that fails the /users/me check would crash the screens that read it, so it has no owner.
const savedOwner = (client: PersistedClient): string | null => {
    const data = client.clientState.queries.find((query) => isProfileKey(query.queryKey))?.state.data
    const profile = parseUserProfile(data)
    return profile.ok ? profile.value.user.userId : null
}

// a write needs a live session of the same account: a stale web tab, a cleared token,
// or a write queued before either must not save a profile again
const mayWrite = (client: PersistedClient): boolean => {
    const owner = savedOwner(client)
    return owner !== null && owner === sessionUserId()
}

// native restores before auth-token has read its token, so it trusts the snapshot: every
// path that ends a session deletes it (clearAuthToken) and later writes need the live token
const mayRestore = (client: PersistedClient): boolean => {
    const owner = savedOwner(client)
    return owner !== null && (isCapacitor() || owner === sessionUserId())
}

// a time after now means the device clock moved back: a live read would then look older than
// the restored profile and isLiveProfileRead would never turn true
const isFresh = (savedAt: number) => {
    const age = Date.now() - savedAt
    return age >= 0 && age <= PERSISTED_QUERY_MAX_AGE_MS
}

// the fetch time of the restored profile: a newer one is a read from this app session
let restoredProfileUpdatedAt = 0
/** True once /users/me has answered successfully since the app opened, not just from the saved profile. */
export function isLiveProfileRead(dataUpdatedAt: number): boolean {
    return dataUpdatedAt > restoredProfileUpdatedAt
}

type StoredHistory = Omit<HistoryResponse, 'entries'> & {
    entries: Array<Omit<HistoryResponse['entries'][number], 'timestamp'> & { timestamp: string | Date }>
}

// Home's first frame reads only the wallet row (its address) of the accounts, and nothing of the
// contacts. The bank accounts hold full account and routing numbers, so they stay in memory only.
const walletRowOnly = (accounts: Account[]) => accounts.filter((account) => account.type === AccountType.PEANUT_WALLET)
// No screen reads the raw ID check records or the sign-up location, and only support chat reads the
// other accounts on the same email, after the live read.
const profileForDevice = (profile: IUserProfile) => ({
    ...profile,
    accounts: walletRowOnly(profile.accounts),
    contacts: undefined,
    supportLinkedAccounts: undefined,
    geo: undefined,
    user: {
        ...profile.user,
        accounts: profile.user.accounts && walletRowOnly(profile.user.accounts),
        // the API sends the list here too, beside the one above
        contacts: undefined,
        kycVerifications: undefined,
    },
})

type HistoryEntry = HistoryResponse['entries'][number]

// The Activity row names a bank withdrawal or deposit by its method ("Bank Account", "Pix"), so the
// account numbers are kept out. A Pix send that the API marks as another person's (`pixPayout`)
// shows that person's key: it stays.
// A withdrawal's flag reads the country off the account (an IBAN's first two letters, or its type),
// so the saved account keeps that country in its own field, which only the Activity row reads. The
// identifier stays empty: the receipt and "Withdraw again" read an empty account as no account.
const withoutAccountNumber = (entry: HistoryEntry): HistoryEntry['recipientAccount'] => {
    const { identifier, type } = entry.recipientAccount ?? {}
    const countryCode =
        identifier && type ? getBankAccountCountryCode(entry.recipientAccount, entry.currency?.code) : null
    return { ...entry.recipientAccount, identifier: '', ...(countryCode ? { countryCode } : {}) }
}

// A Pix key the payer looked up is the only QR payment party with an owner's name: the payee of the
// payment, the payer of its refund. Nothing on the row says whether the key is the user's own, so it
// is kept out for every looked-up key. The owner's name stays and names the row.
const withoutLookedUpKey = <T extends { identifier: string; fullName?: string }>(party: T): T =>
    party.fullName ? { ...party, identifier: '' } : party

const withoutAccountNumbers = (entry: HistoryEntry): HistoryEntry => {
    const extraData = entry.extraData && {
        ...entry.extraData,
        // a sent link's rebuilt claim URL carries its password
        link: undefined,
        depositInstructions: undefined,
        receipt: entry.extraData.receipt && { ...entry.extraData.receipt, depositDetails: undefined },
        pixPayout:
            entry.extraData.pixPayout && entry.extraData.pixPayout.ownAccount !== false
                ? { ...entry.extraData.pixPayout, pixKey: null }
                : entry.extraData.pixPayout,
    }
    const saved = { ...entry, extraData }
    switch (entry.extraData?.kind) {
        case 'OFFRAMP':
            return { ...saved, recipientAccount: withoutAccountNumber(entry) }
        case 'ONRAMP':
            return { ...saved, senderAccount: entry.senderAccount && { ...entry.senderAccount, identifier: '' } }
        case 'QR_PAY':
            return { ...saved, recipientAccount: entry.recipientAccount && withoutLookedUpKey(entry.recipientAccount) }
        case 'REFUND':
            return { ...saved, senderAccount: entry.senderAccount && withoutLookedUpKey(entry.senderAccount) }
        default:
            return saved
    }
}

const historyForDevice = (data: HistoryResponse): HistoryResponse => ({
    ...data,
    entries: data.entries.map(withoutAccountNumbers),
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

// builds new objects: the persisted client holds the query cache's own data, which must stay complete
const mapQueries = (
    client: PersistedClient,
    matches: (key: readonly unknown[]) => boolean,
    map: (data: never) => unknown
): PersistedClient => ({
    ...client,
    clientState: {
        ...client.clientState,
        queries: client.clientState.queries.map((query) =>
            matches(query.queryKey)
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
    // runs at write time, after the throttle, so a write queued before a session change is checked too.
    // throwing skips the write: the persister has no retry configured.
    serialize: (client) => {
        if (!mayWrite(client)) throw new Error('saved queries belong to another session')
        return JSON.stringify(
            mapQueries(mapQueries(client, isHomeHistoryKey, historyForDevice), isProfileKey, profileForDevice)
        )
    },
    deserialize: (raw) => mapQueries(JSON.parse(raw) as PersistedClient, isHomeHistoryKey, withDates),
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
    // off their own screen nothing observes the offer card or the recap; the default 5 min would drop them from
    // memory and so from the device. Set before hydrate, which applies the default to the restored query
    for (const key of ACCOUNT_KEYS) queryClient.setQueryDefaults([key], { gcTime: Infinity })
    try {
        const saved = persister.restoreClient() as PersistedClient | undefined
        if (saved) {
            const expired = !saved.timestamp || !isFresh(saved.timestamp)
            if (expired || saved.buster !== BUSTER || isDemoMode() || !mayRestore(saved)) {
                clearPersistedQueries()
            } else {
                // every save resets saved.timestamp, so the age also counts per query from its fetch
                const owner = savedOwner(saved)
                const queries = saved.clientState.queries
                    .filter((query) => isPersistedQueryKey(query.queryKey))
                    .filter((query) => !isAccountKey(query.queryKey) || query.queryKey[1] === owner)
                    .filter((query) => isFresh(query.state.dataUpdatedAt))
                    // the cache files a query under its stored hash, so the hash comes from the checked key
                    .map((query) => ({
                        ...query,
                        queryHash: hashKey(query.queryKey),
                        state: { ...query.state, isInvalidated: true },
                    }))
                // without its profile the rest has no owner, so they stay out too
                const profile = queries.find((query) => isProfileKey(query.queryKey))
                if (profile) {
                    restoredProfileUpdatedAt = profile.state.dataUpdatedAt
                    hydrate(queryClient, { mutations: [], queries })
                }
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
