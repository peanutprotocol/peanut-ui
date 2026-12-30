import { QueryClient } from '@tanstack/react-query'
import {
    clearPersistedQueries,
    isLiveProfileRead,
    isPersistedQueryKey,
    PERSISTED_QUERY_MAX_AGE_MS,
    registerNativeTokenReader,
    setupQueryPersistence,
} from '@/config/queryPersistence'
import { SAVED_FRIEND_OFFER, TRANSACTIONS, USER, WRAPPED_FACTS } from '@/constants/query.consts'
import { clearAccountQueries } from '@/utils/account-query-cache'
import type { HistoryEntry } from '@/utils/history.utils'

const STORAGE_KEY = 'peanut-query-cache'
const HOME_HISTORY_KEY = [TRANSACTIONS, 'latest', { limit: 5, targetUsername: undefined }]
const BALANCE_KEY = ['balance', '0xabc']
const RAIN_KEY = ['rain-card-overview']
let mockNative = false
jest.mock('@/utils/capacitor', () => ({ isCapacitor: () => mockNative }))

// the smallest profile that passes the /users/me shape check
const profileOf = (userId: string, username: string) => ({ user: { userId, username }, accounts: [], rails: [] })
const profile = profileOf('u1', 'alice')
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

// a session token whose userId claim names the account
const tokenFor = (userId: string) => `h.${btoa(JSON.stringify({ userId }))}.s`
const setSessionCookie = (userId = 'u1') => (document.cookie = `jwt-token=${tokenFor(userId)}; path=/`)
const removeSessionCookie = () => (document.cookie = 'jwt-token=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT')

beforeEach(() => {
    jest.useFakeTimers()
    window.localStorage.clear()
    setSessionCookie()
})
afterEach(() => {
    jest.useRealTimers()
    removeSessionCookie()
    mockNative = false
})

describe('isPersistedQueryKey', () => {
    it('allows only the profile, the Home history page, the friend offer card and the Wrapped recap', () => {
        expect(isPersistedQueryKey([USER])).toBe(true)
        expect(isPersistedQueryKey(HOME_HISTORY_KEY)).toBe(true)
        expect(isPersistedQueryKey([SAVED_FRIEND_OFFER, 'u1'])).toBe(true)
        expect(isPersistedQueryKey([WRAPPED_FACTS, 'u1'])).toBe(true)
    })

    it.each([
        ['balance', BALANCE_KEY],
        ['rain overview (card balance)', RAIN_KEY],
        ['another user history', [TRANSACTIONS, 'latest', { limit: 5, targetUsername: 'bob' }]],
        ['full history', [TRANSACTIONS, 'infinite', { limit: 20 }]],
        ['a sub-key of user', [USER, 'extra']],
        ['kyc', ['sumsub-token']],
        ['the full rewards answer (friend names)', ['rewards', 'u1']],
        ['a saved offer without an account', [SAVED_FRIEND_OFFER, null]],
        ['a recap without an account', [WRAPPED_FACTS, undefined]],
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
        saveFrom((client) => {
            client.setQueryData([USER], profile)
            client.setQueryData(HOME_HISTORY_KEY, history)
        })
        expect(storedKeys()).toContain(TRANSACTIONS)
        expect(window.localStorage.getItem(STORAGE_KEY)).not.toContain('secret')
    })

    it('stops saving once another tab logged out (session cookie gone)', () => {
        const client = saveFrom((c) => c.setQueryData([USER], profile))
        // what the other tab's logout does
        removeSessionCookie()
        clearPersistedQueries()
        client.setQueryData([USER], { ...profile, streak: 1 })
        jest.advanceTimersByTime(1500)
        expect(stored()).toBeNull()
    })

    it('a tab still holding another account does not overwrite the new account (shared storage)', () => {
        const tabA = saveFrom((c) => c.setQueryData([USER], profile))
        // tab B signs out of A and in as B
        setSessionCookie('u2')
        saveFrom((c) => c.setQueryData([USER], profileOf('u2', 'bob')))
        tabA.setQueryData([USER], { ...profile, streak: 1 })
        jest.advanceTimersByTime(1500)
        expect(stored().clientState.queries[0].state.data.user.userId).toBe('u2')
    })

    it('a write queued before the account switch is skipped when it runs', () => {
        const tabA = new QueryClient()
        setupQueryPersistence(tabA)
        tabA.setQueryData([USER], profile) // u1 owns the session: the write is queued
        setSessionCookie('u2') // the switch lands inside the throttle window
        jest.advanceTimersByTime(1500)
        expect(stored()).toBeNull()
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
        jest.setSystemTime(Date.now() + PERSISTED_QUERY_MAX_AGE_MS - 5000)
        // a save of the restored, never refreshed profile resets the client timestamp
        saveFrom((client) => client.setQueryData(['unrelated'], 1))
        jest.setSystemTime(Date.now() + 10_000)
        // the snapshot itself is recent, only the profile inside it is too old
        expect(Date.now() - stored().timestamp).toBeLessThan(PERSISTED_QUERY_MAX_AGE_MS)
        expect(restore().getQueryData([USER])).toBeUndefined()
    })

    it('drops a profile saved in the future (device clock moved back)', () => {
        saveFrom((client) => client.setQueryData([USER], profile))
        jest.setSystemTime(Date.now() - 10 * 60 * 1000)
        expect(restore().getQueryData([USER])).toBeUndefined()
        expect(stored()).toBeNull()
    })

    it('does not restore without a session cookie (logged out in another tab)', () => {
        saveFrom((client) => client.setQueryData([USER], profile))
        removeSessionCookie()
        expect(restore().getQueryData([USER])).toBeUndefined()
        expect(stored()).toBeNull()
    })

    it('does not restore another account into this session', () => {
        saveFrom((client) => {
            client.setQueryData([USER], profile)
            client.setQueryData(HOME_HISTORY_KEY, history)
        })
        setSessionCookie('u2')
        const client = restore()
        expect(client.getQueryData([USER])).toBeUndefined()
        expect(client.getQueryData(HOME_HISTORY_KEY)).toBeUndefined()
        expect(stored()).toBeNull()
    })

    it('files a restored query under the hash of its checked key, not the stored hash', () => {
        saveFrom((client) => client.setQueryData([USER], profile))
        const tampered = stored()
        tampered.clientState.queries[0].queryHash = JSON.stringify(BALANCE_KEY)
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(tampered))

        const client = restore()
        expect(client.getQueryData(BALANCE_KEY)).toBeUndefined()
        expect(client.getQueryData([USER])).toEqual(profile)
    })

    it('drops a saved profile without a user id, without throwing', () => {
        saveFrom((client) => client.setQueryData([USER], profile))
        const tampered = stored()
        tampered.clientState.queries[0].state.data = { user: null }
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(tampered))

        expect(restore().getQueryData([USER])).toBeUndefined()
        expect(stored()).toBeNull()
    })

    it('drops a saved profile without the lists every screen reads', () => {
        saveFrom((client) => client.setQueryData([USER], profile))
        const tampered = stored()
        delete tampered.clientState.queries[0].state.data.accounts
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(tampered))

        expect(restore().getQueryData([USER])).toBeUndefined()
        expect(stored()).toBeNull()
    })

    it('tells the restored profile apart from a later live read', () => {
        saveFrom((client) => client.setQueryData([USER], profile))
        const restoredAt = restore().getQueryState([USER])!.dataUpdatedAt
        expect(isLiveProfileRead(restoredAt)).toBe(false)
        expect(isLiveProfileRead(restoredAt + 1)).toBe(true)
    })

    it('drops data a different build saved', () => {
        saveFrom((client) => client.setQueryData([USER], profile))
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...stored(), buster: 'older-build' }))
        expect(restore().getQueryData([USER])).toBeUndefined()
        expect(stored()).toBeNull()
    })
})

describe('bank details stay off the device', () => {
    const WALLET = { id: 'w1', type: 'peanut-wallet', identifier: '0xa11ce00000000000000000000000000000000001' }
    const IBAN = { id: 'a1', type: 'iban', identifier: 'DE89370400440532013000', bic: 'COBADEFFXXX' }
    const US = { id: 'a2', type: 'us', identifier: '000123456789', routingNumber: '021000021' }
    const bankProfile = {
        ...profileOf('u1', 'alice'),
        user: {
            userId: 'u1',
            username: 'alice',
            accounts: [WALLET, IBAN, US],
            kycVerifications: [{ providerUserId: 'applicant-77' }],
            contacts: [{ contact: { username: 'nestedcontact' } }],
        },
        geo: { signup: { vercelIp: { country: 'signup-country' } } },
        supportLinkedAccounts: [{ relation: 'holds_email', username: 'linkedother' }],
        accounts: [WALLET, IBAN, US],
        contacts: [{ userId: 'u9', username: 'carolcontact' }],
        depositAccounts: { enabled: true },
    }
    const bankHistory = {
        hasMore: false,
        entries: [
            {
                uuid: 'withdrawal',
                type: 'WITHDRAW',
                timestamp: new Date('2026-12-01T10:00:00Z'),
                amount: '10',
                status: 'COMPLETED',
                userRole: 'SENDER',
                recipientAccount: { identifier: 'DE89370400440532013000', type: 'iban', isUser: false },
                currency: { amount: '9.20', code: 'EUR' },
                extraData: {
                    kind: 'OFFRAMP',
                    provider: 'MANTECA',
                    receipt: {
                        depositDetails: { depositAddress: '0000003100010000000001', depositAlias: 'mi.alias.mp' },
                        final_amount: '10',
                    },
                },
            },
            {
                uuid: 'us-withdrawal',
                type: 'WITHDRAW',
                timestamp: new Date('2026-12-01T09:30:00Z'),
                amount: '20',
                status: 'COMPLETED',
                userRole: 'SENDER',
                recipientAccount: { identifier: '000123456789', type: 'us', isUser: false },
                extraData: { kind: 'OFFRAMP', provider: 'BRIDGE' },
            },
            {
                uuid: 'deposit',
                type: 'DEPOSIT',
                timestamp: new Date('2026-12-01T09:00:00Z'),
                amount: '25',
                status: 'COMPLETED',
                userRole: 'RECIPIENT',
                senderAccount: { identifier: '9876543210', type: 'us', isUser: false },
                recipientAccount: { identifier: WALLET.identifier, type: 'peanut-wallet', isUser: true },
                extraData: {
                    kind: 'ONRAMP',
                    provider: 'BRIDGE',
                    depositInstructions: { bank_account_number: '1111222233', bank_routing_number: '101019644' },
                },
            },
            {
                uuid: 'pix-own',
                type: 'WITHDRAW',
                timestamp: new Date('2026-12-01T08:00:00Z'),
                amount: '5',
                status: 'COMPLETED',
                userRole: 'SENDER',
                recipientAccount: { identifier: '12345678909', type: 'pix', isUser: false },
                currency: { amount: '27.50', code: 'BRL' },
                extraData: { kind: 'OFFRAMP', pixPayout: { ownAccount: true, pixKey: '12345678909' } },
            },
            {
                uuid: 'pix-friend',
                type: 'WITHDRAW',
                timestamp: new Date('2026-12-01T07:00:00Z'),
                amount: '5',
                status: 'COMPLETED',
                userRole: 'SENDER',
                recipientAccount: { identifier: 'friend@pix.example', type: 'pix', isUser: false },
                currency: { amount: '27.50', code: 'BRL' },
                extraData: { kind: 'OFFRAMP', pixPayout: { ownAccount: false, pixKey: 'friend@pix.example' } },
            },
            {
                // Manteca: a bare key paid as a QR code. The row does not say whose key it is.
                uuid: 'pix-looked-up',
                type: 'TRANSACTION_INTENT',
                timestamp: new Date('2026-12-01T06:00:00Z'),
                amount: '5',
                status: 'COMPLETED',
                userRole: 'SENDER',
                senderAccount: { identifier: WALLET.identifier, type: 'peanut-wallet', isUser: true },
                recipientAccount: {
                    identifier: '+5511987654321',
                    fullName: 'MARIA DA SILVA',
                    type: 'BANK_CBU',
                    isUser: false,
                },
                currency: { amount: '27.50', code: 'BRL' },
                extraData: { kind: 'QR_PAY', provider: 'MANTECA', paymentMethod: 'PIX' },
            },
            {
                uuid: 'pix-looked-up-refund',
                type: 'TRANSACTION_INTENT',
                timestamp: new Date('2026-12-01T05:00:00Z'),
                amount: '5',
                status: 'COMPLETED',
                userRole: 'RECIPIENT',
                senderAccount: {
                    identifier: '+5511987654321',
                    fullName: 'MARIA DA SILVA',
                    type: 'BANK_CBU',
                    isUser: false,
                },
                recipientAccount: { identifier: WALLET.identifier, type: 'peanut-wallet', isUser: true },
                currency: { amount: '27.50', code: 'BRL' },
                extraData: { kind: 'REFUND', provider: 'MANTECA', isRefund: true },
            },
            {
                uuid: 'merchant-qr',
                type: 'TRANSACTION_INTENT',
                timestamp: new Date('2026-12-01T04:00:00Z'),
                amount: '5',
                status: 'COMPLETED',
                userRole: 'SENDER',
                senderAccount: { identifier: WALLET.identifier, type: 'peanut-wallet', isUser: true },
                recipientAccount: { identifier: 'PADARIA REAL', type: 'BANK_CBU', isUser: false },
                currency: { amount: '27.50', code: 'BRL' },
                extraData: { kind: 'QR_PAY', provider: 'MANTECA', paymentMethod: 'PIX' },
            },
        ],
    }
    const REMOVED = [
        'DE89370400440532013000',
        'COBADEFFXXX',
        '000123456789',
        '021000021',
        'carolcontact',
        '0000003100010000000001',
        'mi.alias.mp',
        '9876543210',
        '1111222233',
        '101019644',
        '12345678909',
        '5511987654321',
    ]
    const fill = (client: QueryClient) => {
        client.setQueryData([USER], bankProfile)
        client.setQueryData(HOME_HISTORY_KEY, bankHistory)
    }

    it('the saved JSON holds no account, routing or other removed number', () => {
        saveFrom(fill)
        const raw = window.localStorage.getItem(STORAGE_KEY)!
        for (const removed of REMOVED) expect(raw).not.toContain(removed)
        // what Home draws stays: the wallet address, and the key of a Pix send to another person
        expect(raw).toContain(WALLET.identifier)
        expect(raw).toContain('friend@pix.example')
    })

    it('the saved JSON holds no ID check record, sign-up location, contact or other account on the email', () => {
        saveFrom(fill)
        const raw = window.localStorage.getItem(STORAGE_KEY)!
        for (const removed of ['applicant-77', 'signup-country', 'linkedother', 'carolcontact', 'nestedcontact'])
            expect(raw).not.toContain(removed)
    })

    it('leaves the profile and history in memory complete', () => {
        const profileBefore = JSON.stringify(bankProfile)
        const historyBefore = JSON.stringify(bankHistory)
        const client = saveFrom(fill)
        expect(stored()).not.toBeNull()
        expect(JSON.stringify(client.getQueryData([USER]))).toBe(profileBefore)
        expect(JSON.stringify(client.getQueryData(HOME_HISTORY_KEY))).toBe(historyBefore)
    })

    it('Home still paints from the saved copy: the wallet row, the flags and the same activity rows', () => {
        saveFrom(fill)
        const client = new QueryClient()
        setupQueryPersistence(client)
        const restored = client.getQueryData<typeof bankProfile>([USER])!
        expect(restored.accounts).toEqual([WALLET])
        expect(restored.user.accounts).toEqual([WALLET])
        expect(restored.depositAccounts).toEqual({ enabled: true })
        expect(restored.contacts).toBeUndefined()
        // required here: the transformer's imports read isCapacitor, mocked above
        const { mapTransactionDataForDrawer } = jest.requireActual<
            typeof import('@/components/TransactionDetails/transactionTransformer')
        >('@/components/TransactionDetails/transactionTransformer')
        const { getBankAccountCountryCode } = jest.requireActual<typeof import('@/constants/countryCurrencyMapping')>(
            '@/constants/countryCurrencyMapping'
        )
        const rows = (data: typeof bankHistory) =>
            data.entries.map((entry) => {
                const { transactionDetails: row, transactionCardType } = mapTransactionDataForDrawer(
                    entry as unknown as HistoryEntry
                )
                return [
                    row.userName,
                    row.nameKey,
                    row.amount,
                    transactionCardType,
                    row.extraDataForDrawer?.isPix,
                    // the row's flag, as TransactionCard reads it
                    row.savedBankCountryCode ?? getBankAccountCountryCode(row.bankAccountDetails, row.currency?.code),
                ]
            })
        const before = rows(bankHistory)
        // the rows Home draws: the bank withdrawal and deposit by their method, the Pix send by the key
        expect(before.map(([name]) => name)).toEqual([
            'Bank Account',
            'Bank Account',
            'Bank Account',
            'Pix',
            'friend@pix.example',
            'Maria Da Silva',
            'Refund',
            'Padaria Real',
        ])
        expect(before.map((row) => row[5])).toEqual(['de', 'us', null, 'br', 'br', 'br', 'br', 'br'])
        expect(rows(client.getQueryData<typeof bankHistory>(HOME_HISTORY_KEY)!)).toEqual(before)
        // no account number, so no account row on the receipt and no "Withdraw again" from the saved copy
        for (const entry of client.getQueryData<typeof bankHistory>(HOME_HISTORY_KEY)!.entries) {
            expect(
                mapTransactionDataForDrawer(entry as unknown as HistoryEntry).transactionDetails.bankAccountDetails
            ).toBeUndefined()
        }
    })
})

describe('the saved friend offer card', () => {
    const OFFER_KEY = [SAVED_FRIEND_OFFER, 'u1']
    const offer = {
        spentUsd: 64,
        targetUsd: 100,
        rewardUsd: 10,
        spendEndDate: '2027-02-06',
        state: 'IN_PROGRESS',
        unlocksAt: null,
    }
    const restore = () => {
        const client = new QueryClient()
        setupQueryPersistence(client)
        return client
    }

    it('comes back for the same account, marked stale', () => {
        saveFrom((client) => {
            client.setQueryData([USER], profile)
            client.setQueryData(OFFER_KEY, offer)
        })
        const client = restore()
        expect(client.getQueryData(OFFER_KEY)).toEqual(offer)
        expect(client.getQueryState(OFFER_KEY)?.isInvalidated).toBe(true)
    })

    it('is not saved once the zone cleared it (null)', () => {
        saveFrom((client) => {
            client.setQueryData([USER], profile)
            client.setQueryData(OFFER_KEY, null)
        })
        expect(storedKeys()).toEqual([USER])
    })

    it("another account's card never comes back with this profile", () => {
        saveFrom((client) => {
            client.setQueryData([USER], profile)
            client.setQueryData([SAVED_FRIEND_OFFER, 'u2'], offer)
        })
        const client = restore()
        expect(client.getQueryData([USER])).toEqual(profile)
        expect(client.getQueryData([SAVED_FRIEND_OFFER, 'u2'])).toBeUndefined()
    })

    it('expires 24 h after the live answer it came from, even when the profile is newer', () => {
        saveFrom((client) => {
            client.setQueryData([USER], profile)
            // the zone saves with the fetch time of GET /rewards (savedFriendOffer.ts)
            client.setQueryData(OFFER_KEY, offer, { updatedAt: Date.now() - PERSISTED_QUERY_MAX_AGE_MS - 1 })
        })

        const client = restore()
        expect(client.getQueryData([USER])).toEqual(profile)
        expect(client.getQueryData(OFFER_KEY)).toBeUndefined()
    })

    it('stays in memory off Home, so a later save still holds it', () => {
        saveFrom((client) => {
            client.setQueryData([USER], profile)
            client.setQueryData(OFFER_KEY, offer)
        })
        const client = restore()
        expect(client.getQueryCache().find({ queryKey: OFFER_KEY })?.gcTime).toBe(Infinity)
    })

    it('is dropped with the profile on logout and by a new build', () => {
        const client = saveFrom((c) => {
            c.setQueryData([USER], profile)
            c.setQueryData(OFFER_KEY, offer)
        })
        clearAccountQueries(client)
        expect(stored()).toBeNull()

        saveFrom((c) => {
            c.setQueryData([USER], profile)
            c.setQueryData(OFFER_KEY, offer)
        })
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...stored(), buster: 'older-build' }))
        expect(restore().getQueryData(OFFER_KEY)).toBeUndefined()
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

describe('native', () => {
    let nativeToken: string | null
    beforeEach(() => {
        mockNative = true
        removeSessionCookie()
        nativeToken = tokenFor('u1')
        registerNativeTokenReader(() => nativeToken)
    })

    it('restores on a cold start, before the token is read', () => {
        saveFrom((client) => client.setQueryData([USER], profile))
        nativeToken = null
        const client = new QueryClient()
        setupQueryPersistence(client)
        expect(client.getQueryData([USER])).toEqual(profile)
    })

    it('does not save the profile again once the token is cleared', () => {
        const client = saveFrom((c) => c.setQueryData([USER], profile))
        client.setQueryData([USER], { ...profile, streak: 1 }) // a write queued before the clear
        // what clearAuthToken does, without client.clear() (the add-account 401 path)
        nativeToken = null
        clearPersistedQueries()
        jest.advanceTimersByTime(1500)
        client.setQueryData(['unrelated'], 1)
        jest.advanceTimersByTime(1500)
        expect(stored()).toBeNull()

        const next = new QueryClient()
        setupQueryPersistence(next)
        expect(next.getQueryData([USER])).toBeUndefined()
    })
})

describe('the saved Wrapped recap', () => {
    const facts = { total: 3, countries: ['AR'] }

    it('comes back stale for its own account only, and stays in memory off its screen', () => {
        saveFrom((client) => {
            client.setQueryData([USER], profile)
            client.setQueryData([WRAPPED_FACTS, 'u1'], facts)
            client.setQueryData([WRAPPED_FACTS, 'u2'], facts)
        })
        const client = new QueryClient()
        setupQueryPersistence(client)
        expect(client.getQueryData([WRAPPED_FACTS, 'u1'])).toEqual(facts)
        expect(client.getQueryState([WRAPPED_FACTS, 'u1'])?.isInvalidated).toBe(true)
        expect(client.getQueryCache().find({ queryKey: [WRAPPED_FACTS, 'u1'] })?.gcTime).toBe(Infinity)
        expect(client.getQueryData([WRAPPED_FACTS, 'u2'])).toBeUndefined()
    })

    it('is dropped with the rest of the account', () => {
        const client = saveFrom((c) => {
            c.setQueryData([USER], profile)
            c.setQueryData([WRAPPED_FACTS, 'u1'], facts)
        })
        clearAccountQueries(client)
        expect(client.getQueryData([WRAPPED_FACTS, 'u1'])).toBeUndefined()
        expect(stored()).toBeNull()
    })
})
