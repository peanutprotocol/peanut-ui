import { QueryClient } from '@tanstack/react-query'
import {
    clearPersistedQueries,
    isPersistedQueryKey,
    PERSISTED_QUERY_MAX_AGE_MS,
    setupQueryPersistence,
} from '@/config/queryPersistence'
import { TRANSACTIONS, USER } from '@/constants/query.consts'
import { clearAccountQueries } from '@/utils/account-query-cache'

const STORAGE_KEY = 'peanut-query-cache'
const HOME_HISTORY_KEY = [TRANSACTIONS, 'latest', { limit: 5, targetUsername: undefined }]
const BALANCE_KEY = ['balance', '0xabc']
const RAIN_KEY = ['rain-card-overview']
const profile = { user: { userId: 'u1', username: 'alice' } }
const history = {
    hasMore: false,
    entries: [
        {
            uuid: 'e1',
            timestamp: new Date('2026-12-01T10:00:00Z'),
            extraData: { kind: 'SEND_LINK', link: 'https://peanut.me/claim?c=1#p=secret' },
        },
    ],
}

const stored = () => JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? 'null')
const storedKeys = () => (stored()?.clientState.queries ?? []).map((q: { queryKey: unknown[] }) => q.queryKey[0])

/** Fills a client, lets the throttled save run, and returns what the device holds. */
const saveFrom = (fill: (client: QueryClient) => unknown) => {
    const client = new QueryClient()
    setupQueryPersistence(client)
    fill(client)
    jest.advanceTimersByTime(1500)
    return client
}

const setSessionCookie = () => (document.cookie = 'jwt-token=t; path=/')
const removeSessionCookie = () => (document.cookie = 'jwt-token=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT')

beforeEach(() => {
    jest.useFakeTimers()
    window.localStorage.clear()
    setSessionCookie()
})
afterEach(() => {
    jest.useRealTimers()
    removeSessionCookie()
})

describe('isPersistedQueryKey', () => {
    it('allows only the profile and the Home history page', () => {
        expect(isPersistedQueryKey([USER])).toBe(true)
        expect(isPersistedQueryKey(HOME_HISTORY_KEY)).toBe(true)
    })

    it.each([
        ['balance', BALANCE_KEY],
        ['rain overview (card balance)', RAIN_KEY],
        ['another user history', [TRANSACTIONS, 'latest', { limit: 5, targetUsername: 'bob' }]],
        ['full history', [TRANSACTIONS, 'infinite', { limit: 20 }]],
        ['a sub-key of user', [USER, 'extra']],
        ['kyc', ['sumsub-token']],
    ])('rejects %s', (_, key) => {
        expect(isPersistedQueryKey(key)).toBe(false)
    })
})

describe('saving', () => {
    it('writes the allowlisted queries only, and never the balance', () => {
        saveFrom((client) => {
            client.setQueryData([USER], profile)
            client.setQueryData(HOME_HISTORY_KEY, history)
            client.setQueryData(BALANCE_KEY, 100n.toString())
            client.setQueryData(RAIN_KEY, { balance: { spendingPower: 500 } })
        })
        expect(storedKeys().sort()).toEqual([TRANSACTIONS, USER].sort())
        expect(window.localStorage.getItem(STORAGE_KEY)).not.toContain('balance')
    })

    it('keeps the claim link password out of storage', () => {
        saveFrom((client) => client.setQueryData(HOME_HISTORY_KEY, history))
        expect(window.localStorage.getItem(STORAGE_KEY)).not.toContain('secret')
    })

    it('stops saving once another tab logged out (session cookie gone)', () => {
        const client = saveFrom((c) => c.setQueryData([USER], profile))
        removeSessionCookie()
        client.setQueryData([USER], { ...profile, streak: 1 })
        jest.advanceTimersByTime(1500)
        expect(storedKeys()).toEqual([])
    })

    it('does not save a logged-out (null) profile', () => {
        saveFrom((client) => client.setQueryData([USER], null))
        expect(storedKeys()).toEqual([])
    })
})

describe('restoring', () => {
    const restore = () => {
        const client = new QueryClient()
        setupQueryPersistence(client)
        return client
    }

    it('paints the profile and history, marked stale so they refetch', () => {
        saveFrom((client) => {
            client.setQueryData([USER], profile)
            client.setQueryData(HOME_HISTORY_KEY, history)
        })
        const client = restore()
        expect(client.getQueryData([USER])).toEqual(profile)
        expect(client.getQueryState([USER])?.isInvalidated).toBe(true)
        const entry = client.getQueryData<typeof history>(HOME_HISTORY_KEY)?.entries[0]
        expect(entry?.timestamp).toEqual(new Date('2026-12-01T10:00:00Z'))
        expect(entry?.extraData.link).toBeUndefined()
    })

    it('never restores a balance, even when storage holds one', () => {
        saveFrom((client) => client.setQueryData([USER], profile))
        const tampered = stored()
        tampered.clientState.queries.push({ ...tampered.clientState.queries[0], queryKey: BALANCE_KEY, queryHash: 'b' })
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(tampered))

        const client = restore()
        expect(client.getQueryData(BALANCE_KEY)).toBeUndefined()
        expect(client.getQueryData([USER])).toEqual(profile)
    })

    it('drops saved data older than the max age', () => {
        saveFrom((client) => client.setQueryData([USER], profile))
        jest.setSystemTime(Date.now() + PERSISTED_QUERY_MAX_AGE_MS + 1)
        expect(restore().getQueryData([USER])).toBeUndefined()
        expect(stored()).toBeNull()
    })

    it('drops a query fetched longer ago than the max age, even if it was saved again since', () => {
        saveFrom((client) => client.setQueryData([USER], profile))
        jest.setSystemTime(Date.now() + PERSISTED_QUERY_MAX_AGE_MS - 1000)
        // a save of the restored, never refreshed profile resets the client timestamp
        saveFrom((client) => client.setQueryData(['unrelated'], 1))
        jest.setSystemTime(Date.now() + 2000)
        expect(stored()).not.toBeNull()
        expect(restore().getQueryData([USER])).toBeUndefined()
    })

    it('does not restore without a session cookie (logged out in another tab)', () => {
        saveFrom((client) => client.setQueryData([USER], profile))
        removeSessionCookie()
        expect(restore().getQueryData([USER])).toBeUndefined()
        expect(stored()).toBeNull()
    })

    it('drops data a different build saved', () => {
        saveFrom((client) => client.setQueryData([USER], profile))
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...stored(), buster: 'older-build' }))
        expect(restore().getQueryData([USER])).toBeUndefined()
        expect(stored()).toBeNull()
    })
})

describe('clearing', () => {
    it('removes the saved data when account queries are cleared (account switch, expired session)', () => {
        const client = saveFrom((c) => c.setQueryData([USER], profile))
        expect(stored()).not.toBeNull()
        clearAccountQueries(client)
        expect(stored()).toBeNull()
    })

    it('a save still pending at logout does not bring the profile back', () => {
        const client = saveFrom((c) => c.setQueryData([USER], profile))
        client.setQueryData([USER], { ...profile, streak: 1 }) // schedules a throttled save
        // what clearLocalAuthState does
        client.clear()
        clearPersistedQueries()
        jest.advanceTimersByTime(1500)
        expect(storedKeys()).toEqual([])
        const next = new QueryClient()
        setupQueryPersistence(next)
        expect(next.getQueryData([USER])).toBeUndefined()
    })
})
