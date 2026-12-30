import { act, render, renderHook, waitFor } from '@testing-library/react'
import {
    focusManager,
    onlineManager,
    QueryClient,
    QueryClientProvider,
    useInfiniteQuery,
    useQuery,
} from '@tanstack/react-query'
import type { InvalidateQueryFilters } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { SocketQueryRefresh } from '@/components/Global/SocketQueryRefresh'
import { useWebSocket } from '@/hooks/useWebSocket'
import { useTransactionHistory } from '@/hooks/useTransactionHistory'
import type { HistoryEntry } from '@/hooks/useTransactionHistory'
import { useUserQuery } from '@/hooks/query/user'
import { DEPOSIT_ACCOUNTS_QUERY_KEY } from '@/features/deposit-accounts/useDepositAccounts'
import { apiFetch, serverFetch } from '@/utils/api-fetch'
import { PIX_PAY, TRANSACTIONS } from '@/constants/query.consts'

// Fake socket capturing event handlers so tests can push server messages.
const handlers: Record<string, Array<(data: unknown) => void>> = {}
const fakeWs = {
    on: (event: string, cb: (data: unknown) => void) => {
        ;(handlers[event] ??= []).push(cb)
    },
    off: (event: string, cb: (data: unknown) => void) => {
        handlers[event] = (handlers[event] ?? []).filter((h) => h !== cb)
    },
    connect: jest.fn(),
    resume: jest.fn(),
    disconnect: jest.fn(),
}
jest.mock('@/services/websocket', () => ({
    getWebSocketInstance: () => fakeWs,
}))
const ALICE: {
    user: { userId: string; username: string }
    accounts: unknown[]
    rails: unknown[]
    capabilities?: unknown
} = { user: { userId: 'user-1', username: 'alice' }, accounts: [], rails: [] }
let mockAuthUser: typeof ALICE | null = ALICE
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: mockAuthUser }),
}))
jest.mock('@/hooks/useRainCardOverview', () => ({ RAIN_CARD_OVERVIEW_QUERY_KEY: 'rain-card-overview' }))
jest.mock('@/utils/api-fetch', () => ({ serverFetch: jest.fn(), apiFetch: jest.fn() }))
// The real useUserQuery runs below; these are its collaborators, mocked as in
// hooks/query/__tests__/user.test.tsx.
jest.mock('@/utils/auth-token', () => ({
    setAuthToken: jest.fn(),
    clearAuthToken: jest.fn(),
    getAuthToken: jest.fn(() => null),
    getClearEpoch: jest.fn(() => 0),
}))
jest.mock('@/hooks/useGetDeviceType', () => ({ useDeviceType: () => ({ deviceType: 'desktop' }) }))
jest.mock('posthog-js', () => ({ default: { capture: jest.fn() }, capture: jest.fn() }))
const serverFetchMock = serverFetch as jest.MockedFunction<typeof serverFetch>
const apiFetchMock = apiFetch as jest.MockedFunction<typeof apiFetch>

function emit(event: string, data: unknown) {
    act(() => {
        handlers[event]?.forEach((cb) => cb(data))
    })
}
const ping = (uuid: string) => ({ uuid, type: 'TRANSACTION_INTENT', status: 'COMPLETED' }) as HistoryEntry

/** A screen's socket listener, as each useWebSocket consumer mounts one. */
function Listener() {
    useWebSocket({ username: 'alice' })
    return null
}

/** The app shell: the one SocketQueryRefresh plus twenty other listeners, as on home. */
function makeApp() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
    const App = ({ children }: { children?: ReactNode }) => (
        <QueryClientProvider client={client}>
            <SocketQueryRefresh />
            {Array.from({ length: 20 }, (_, i) => (
                <Listener key={i} />
            ))}
            {children}
        </QueryClientProvider>
    )
    App.displayName = 'TestApp'
    return { App, client }
}

const settle = () =>
    act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 50))
    })

beforeEach(() => {
    for (const key of Object.keys(handlers)) delete handlers[key]
    serverFetchMock.mockReset()
    mockAuthUser = ALICE
})

describe('SocketQueryRefresh', () => {
    it('answers a ping once however many listeners are mounted', () => {
        const { App, client } = makeApp()
        const invalidateSpy = jest.spyOn(client, 'invalidateQueries')
        render(<App />)

        emit('history_entry', ping('charge-1'))

        expect(invalidateSpy).toHaveBeenCalledTimes(4)
        expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['request-fulfillment'] })
        expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: [TRANSACTIONS] })
        expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: [PIX_PAY], predicate: expect.any(Function) })
        expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['balance'] }, { cancelRefetch: false })
    })

    it('marks cached lists and balance stale for a typed deposit on Settings without starting a read', () => {
        const { App, client } = makeApp()
        render(<App />)
        const home = [TRANSACTIONS, 'latest', { limit: 10 }]
        const activity = [TRANSACTIONS, 'infinite', { limit: 20 }]
        const balance = ['balance', 'wallet']
        client.setQueryData(home, { entries: [] })
        client.setQueryData(activity, { pages: [] })
        client.setQueryData(balance, 100n)

        emit('history_entry', { ...ping('bank'), extraData: { kind: 'ONRAMP' } })

        for (const key of [home, activity, balance]) {
            expect(client.getQueryState(key)).toMatchObject({ isInvalidated: true, fetchStatus: 'idle' })
        }
        expect(client.getQueryData(balance)).toBe(100n)
        expect(serverFetchMock).not.toHaveBeenCalled()
    })

    it('refreshes the active wallet off Home while the full feed handles the typed entry', async () => {
        const { App, client } = makeApp()
        const activity = [TRANSACTIONS, 'infinite', { limit: 20 }]
        const balance = ['balance', 'wallet']
        const home = [TRANSACTIONS, 'latest', { limit: 10 }]
        const read = jest.fn(async () => 'new')
        const active = { queryFn: read, initialData: 'current', staleTime: 30000 }
        const walletRead = jest.fn(async () => 'latest balance')
        renderHook(
            () => {
                useQuery({ queryKey: activity, ...active })
                useQuery({ queryKey: balance, ...active, queryFn: walletRead })
            },
            { wrapper: App }
        )
        client.setQueryData(home, 'old')
        emit('history_entry', { ...ping('settled'), extraData: { kind: 'DIRECT_TRANSFER' } })
        expect(client.getQueryState(home)?.isInvalidated).toBe(true)
        expect(client.getQueryState(activity)?.isInvalidated).toBe(false)
        await waitFor(() => expect(client.getQueryData(balance)).toBe('latest balance'))
        expect(read).not.toHaveBeenCalled()
        expect(await client.fetchQuery({ queryKey: home, queryFn: read, staleTime: 30000 })).toBe('new')
    })

    it('invalidates limits, limit-increase status, and user capabilities on Manteca LIMIT_INCREASE_UPDATED', async () => {
        jest.useFakeTimers()
        try {
            const { App, client } = makeApp()
            const invalidateSpy = jest.spyOn(client, 'invalidateQueries')
            render(<App />)

            emit('manteca_kyc_status_update', { status: 'LIMIT_INCREASE_UPDATED' })

            expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['limits'] })
            expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['manteca-limit-increase'] })
            await act(async () => {
                await jest.advanceTimersByTimeAsync(600)
            })
            expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['user'] })
        } finally {
            jest.useRealTimers()
        }
    })

    /**
     * The staging burst of 2026-09-24 13:36Z: ~100 identical first-page
     * requests in half a second from one phone, after one ping.
     */
    it('one ping sends one history request, and a newer ping aborts the one it supersedes', async () => {
        const { App } = makeApp()
        serverFetchMock.mockResolvedValueOnce({
            ok: true,
            json: () => Promise.resolve({ entries: [], hasMore: false }),
        } as Response)

        const { result } = renderHook(() => useTransactionHistory({ mode: 'latest', limit: 10 }), { wrapper: App })
        await waitFor(() => expect(result.current.isSuccess).toBe(true))
        expect(serverFetchMock).toHaveBeenCalledTimes(1)

        // refetches stay in flight, as they did on the slow database
        serverFetchMock.mockReturnValue(new Promise<Response>(() => {}))
        emit('history_entry', ping('charge-1'))
        await settle()
        expect(serverFetchMock).toHaveBeenCalledTimes(2)
        const first = serverFetchMock.mock.calls[1][1]?.signal
        expect(first?.aborted).toBe(false)

        emit('history_entry', ping('charge-2'))
        await settle()
        expect(serverFetchMock).toHaveBeenCalledTimes(3)
        // the superseded request is cancelled, not left open
        expect(first?.aborted).toBe(true)
        expect(serverFetchMock.mock.calls[2][1]?.signal?.aborted).toBe(false)
    })

    describe('rail and ToS pushes', () => {
        /** The user query as AuthProvider mounts it; `enabled={false}` is the app lock. */
        function UserQuery({ enabled = true }: { enabled?: boolean }) {
            useUserQuery(enabled)
            return null
        }

        const railPush = (railId: string) => ({ railId, status: 'ENABLED', provider: 'BRIDGE' })
        const usersMeRequests = () => apiFetchMock.mock.calls.filter(([path]) => path === '/users/me').length
        const isRainOverviewKey = (filters?: InvalidateQueryFilters) => filters?.queryKey?.[0] === 'rain-card-overview'
        const isDepositAccountsKey = (filters?: InvalidateQueryFilters) =>
            filters?.queryKey?.[0] === DEPOSIT_ACCOUNTS_QUERY_KEY[0]
        const advance = (ms: number) =>
            act(async () => {
                await jest.advanceTimersByTimeAsync(ms)
            })

        /** Mounts the app with the user loaded, as it is once the socket connects. */
        async function mountWithUser() {
            const { App, client } = makeApp()
            const view = render(
                <App>
                    <UserQuery />
                </App>
            )
            await advance(0)
            expect(usersMeRequests()).toBe(1)
            const invalidateSpy = jest.spyOn(client, 'invalidateQueries')
            const rainOverviewInvalidations = () =>
                invalidateSpy.mock.calls.filter(([filters]) => isRainOverviewKey(filters)).length
            const depositAccountsInvalidations = () =>
                invalidateSpy.mock.calls.filter(([filters]) => isDepositAccountsKey(filters)).length
            return { App, client, view, rainOverviewInvalidations, depositAccountsInvalidations }
        }

        beforeEach(() => {
            jest.useFakeTimers()
            apiFetchMock.mockReset()
            apiFetchMock.mockImplementation(async () => {
                const status = mockAuthUser ? 200 : 401
                return { ok: status === 200, status, json: async () => mockAuthUser } as Response
            })
        })
        afterEach(() => {
            jest.useRealTimers()
        })

        it('one rail push reads the user once, 500 ms later, with the card overview and deposit accounts', async () => {
            const { rainOverviewInvalidations, depositAccountsInvalidations } = await mountWithUser()

            emit('user_rail_status_changed', railPush('r1'))
            await advance(499)
            expect(usersMeRequests()).toBe(1)
            expect(rainOverviewInvalidations()).toBe(0)
            expect(depositAccountsInvalidations()).toBe(0)

            await advance(1)
            expect(usersMeRequests()).toBe(2)
            expect(rainOverviewInvalidations()).toBe(1)
            expect(depositAccountsInvalidations()).toBe(1)

            await advance(5000)
            expect(usersMeRequests()).toBe(2)
            expect(rainOverviewInvalidations()).toBe(1)
            expect(depositAccountsInvalidations()).toBe(1)
        })

        it('three rail pushes inside the window read the user once', async () => {
            const { rainOverviewInvalidations } = await mountWithUser()

            emit('user_rail_status_changed', railPush('r1'))
            await advance(200)
            emit('user_rail_status_changed', railPush('r2'))
            await advance(200)
            emit('user_rail_status_changed', railPush('r3'))
            await advance(100)
            expect(usersMeRequests()).toBe(2)
            expect(rainOverviewInvalidations()).toBe(1)

            await advance(5000)
            expect(usersMeRequests()).toBe(2)
            expect(rainOverviewInvalidations()).toBe(1)
        })

        it('a ToS push reads the user once', async () => {
            // The other listeners log that they have no ToS callback.
            const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {})
            const { rainOverviewInvalidations } = await mountWithUser()

            emit('persona_tos_status_update', { status: 'approved' })
            await advance(500)
            expect(usersMeRequests()).toBe(2)
            expect(rainOverviewInvalidations()).toBe(1)

            await advance(5000)
            expect(usersMeRequests()).toBe(2)
            logSpy.mockRestore()
        })

        it('a read still in flight when the window closes is restarted, not joined', async () => {
            await mountWithUser()
            apiFetchMock.mockImplementationOnce(() => new Promise<Response>(() => {}))

            emit('user_rail_status_changed', railPush('r1'))
            await advance(500)
            expect(usersMeRequests()).toBe(2)
            const first = apiFetchMock.mock.calls[1][1]?.signal
            expect(first?.aborted).toBe(false)

            emit('user_rail_status_changed', railPush('r2'))
            await advance(500)
            expect(usersMeRequests()).toBe(3)
            // it may have read the user before the second push
            expect(first?.aborted).toBe(true)
        })

        it('while the app lock disables the user query, a push reads nothing until unlock', async () => {
            const { App, view } = await mountWithUser()

            // control: locking and unlocking alone does not read the fresh user
            view.rerender(
                <App>
                    <UserQuery enabled={false} />
                </App>
            )
            view.rerender(
                <App>
                    <UserQuery />
                </App>
            )
            await advance(0)
            expect(usersMeRequests()).toBe(1)

            view.rerender(
                <App>
                    <UserQuery enabled={false} />
                </App>
            )
            emit('user_rail_status_changed', railPush('r1'))
            await advance(500)
            expect(usersMeRequests()).toBe(1)

            view.rerender(
                <App>
                    <UserQuery />
                </App>
            )
            await advance(0)
            expect(usersMeRequests()).toBe(2)
        })

        it('a push just before logout reads nothing after the session is cleared', async () => {
            // The logged-out read answers 401, and useUserQuery warns about it.
            const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {})
            const { App, client, view } = await mountWithUser()

            emit('user_rail_status_changed', railPush('r1'))
            await advance(100)

            mockAuthUser = null
            act(() => {
                client.clear()
            })
            view.rerender(
                <App>
                    <UserQuery />
                </App>
            )
            await advance(0)
            // the user query reads once by itself after the clear, as in the app
            expect(usersMeRequests()).toBe(2)

            await advance(1000)
            expect(usersMeRequests()).toBe(2)
            warnSpy.mockRestore()
        })

        it('refreshes user and deposit accounts on socket reconnect, and on initial connect while preparing', async () => {
            const { depositAccountsInvalidations } = await mountWithUser()

            // Initial connect while settled: no redundant /users/me fetch.
            emit('connect', undefined)
            await advance(500)
            expect(usersMeRequests()).toBe(1)
            expect(depositAccountsInvalidations()).toBe(0)

            // Reconnect catches up any rail status push missed while disconnected.
            emit('connect', undefined)
            await advance(500)
            expect(usersMeRequests()).toBe(2)
            expect(depositAccountsInvalidations()).toBe(1)
        })

        it('refreshes user on initial connect when a rail or feature is still preparing', async () => {
            mockAuthUser = {
                ...ALICE,
                capabilities: {
                    rails: [],
                    nextActions: [],
                    restrictions: [],
                    features: {
                        qr: { state: 'on' },
                        card: { state: 'ready' },
                        bank: { state: 'ready', accounts: {} },
                        local: { state: 'setting_up', accounts: { ARS: { state: 'setting_up' } } },
                    },
                },
            }
            const { depositAccountsInvalidations } = await mountWithUser()

            emit('connect', undefined)
            await advance(500)
            expect(usersMeRequests()).toBe(2)
            expect(depositAccountsInvalidations()).toBe(1)
        })
    })
})

it('refreshes request fulfillment once for a typed payment push or reconnect', () => {
    const { App, client } = makeApp()
    const invalidate = jest.spyOn(client, 'invalidateQueries')
    render(<App />)
    emit('history_entry', { ...ping('paid'), extraData: { kind: 'P2P_REQUEST_FULFILL' }, status: 'COMPLETED' })
    expect(invalidate).toHaveBeenCalledTimes(3)
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['request-fulfillment'] })
    invalidate.mockClear()
    emit('connect', undefined)
    expect(invalidate).toHaveBeenCalledTimes(1)
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['request-fulfillment'] })
    invalidate.mockClear()
    // Reconnect also refreshes manteca-limit-increase and limits (R2-F27)
    emit('connect', undefined)
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['request-fulfillment'] })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['manteca-limit-increase'] })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['limits'] })
})

describe('live Home totals', () => {
    const walletKey = ['balance', 'wallet']
    const cardKey = ['rain-card-overview', 'user-1']
    const homeKey = [TRANSACTIONS, 'latest', { limit: 10 }]
    const credit = { ...ping('bank'), extraData: { kind: 'ONRAMP' }, status: 'PAYMENT_PROCESSED' }
    const advance = (ms: number) =>
        act(async () => {
            await jest.advanceTimersByTimeAsync(ms)
        })
    function watch() {
        const { App, client } = makeApp()
        const wallet = jest.fn(async () => 100n)
        const card = jest.fn(async () => ({ status: { hasApplication: true }, balance: { spendingPower: 300 } }))
        const history = jest.fn(async () => ['latest'])
        const view = renderHook(
            () => {
                const warm = { staleTime: 30000 }
                const amount = useQuery({ queryKey: walletKey, queryFn: wallet, initialData: 100n, ...warm })
                const overview = useQuery({
                    queryKey: cardKey,
                    queryFn: card,
                    initialData: { status: { hasApplication: true }, balance: { spendingPower: 300 } },
                    ...warm,
                })
                const entries = useQuery({ queryKey: homeKey, queryFn: history, initialData: ['old'], ...warm })
                return [amount.data, overview.data?.balance.spendingPower, entries.data]
            },
            { wrapper: App }
        )
        return { ...view, client, wallet, card, history }
    }
    beforeEach(() => {
        jest.useFakeTimers()
        focusManager.setFocused(true)
        onlineManager.setOnline(true)
    })
    afterEach(() => {
        focusManager.setFocused(undefined)
        onlineManager.setOnline(true)
        jest.useRealTimers()
    })
    it('recovers a deposit when its signal precedes the updated wallet and repeated signals arrive together', async () => {
        const { client, wallet, card, history } = watch()
        emit('history_entry', { ...credit, status: 'PAYMENT_SUBMITTED' })
        await advance(5)
        expect(wallet).not.toHaveBeenCalled()
        emit('history_entry', credit)
        emit('history_entry', credit)
        await advance(5)
        expect(wallet).toHaveBeenCalledTimes(1)
        expect(client.getQueryData(walletKey)).toBe(100n)
        wallet.mockResolvedValue(125n)
        await advance(2500)
        expect(client.getQueryData(walletKey)).toBe(125n)
        await advance(10000)
        expect(wallet).toHaveBeenCalledTimes(2)
        expect(card.mock.calls.length).toBeLessThanOrEqual(2)
        expect(history.mock.calls.length).toBeLessThanOrEqual(3)
    })
    it('checks a slow in-flight read once it has finished without continuously polling', async () => {
        const { client, wallet } = watch()
        let finish!: (value: bigint) => void
        wallet
            .mockImplementationOnce(
                () =>
                    new Promise<bigint>((resolve) => {
                        finish = resolve
                    })
            )
            .mockResolvedValue(115n)
        emit('history_entry', ping('new-deposit'))
        await advance(3000)
        expect(wallet).toHaveBeenCalledTimes(1)
        finish(100n)
        await advance(2500)
        expect(client.getQueryData(walletKey)).toBe(115n)
        expect(wallet).toHaveBeenCalledTimes(2)
    })
    it('updates both sources and recent Activity on a card notice alone, then checks for a late card posting', async () => {
        const { client, wallet, card, history } = watch()
        wallet.mockResolvedValue(94n)
        emit('rain_card_balance_changed', { reason: 'transaction_completed' })
        await advance(10)
        expect(client.getQueryData(walletKey)).toBe(94n)
        expect(client.getQueryData(homeKey)).toEqual(['latest'])
        expect(card).toHaveBeenCalledTimes(1)
        card.mockResolvedValue({ status: { hasApplication: true }, balance: { spendingPower: 150 } })
        history.mockResolvedValue(['card charge'])
        await advance(2600)
        expect(client.getQueryData(cardKey)).toMatchObject({ balance: { spendingPower: 150 } })
        expect(client.getQueryData(homeKey)).toEqual(['card charge'])
        expect(wallet).toHaveBeenCalledTimes(2)
    })
    it.each(['foreground', 'online', 'socket'])(
        'catches up a still-fresh screen on %s without refetching at first connect',
        async (trigger) => {
            const { wallet, client, card } = watch()
            emit('connect', undefined)
            await advance(25)
            expect(wallet).not.toHaveBeenCalled()
            wallet.mockResolvedValue(140n)
            if (trigger === 'foreground') {
                act(() => focusManager.setFocused(false))
                await advance(500)
                act(() => focusManager.setFocused(true))
            } else if (trigger === 'online') {
                act(() => onlineManager.setOnline(false))
                await advance(500)
                act(() => onlineManager.setOnline(true))
            } else {
                emit('connect', undefined)
            }
            await advance(650)
            expect(client.getQueryData(walletKey)).toBe(140n)
            expect(client.getQueryData(homeKey)).toEqual(['latest'])
            expect(card).toHaveBeenCalledTimes(1)
            expect(wallet).toHaveBeenCalledTimes(1)
        }
    )
    it.each(['foreground', 'socket'])('checks again when old reads cross a %s return', async (trigger) => {
        const { client, wallet, history } = watch()
        emit('connect', undefined)
        let finishWallet!: (value: bigint) => void
        let finishHistory!: (value: string[]) => void
        wallet
            .mockImplementationOnce(
                () =>
                    new Promise((resolve) => {
                        finishWallet = resolve
                    })
            )
            .mockResolvedValue(115n)
        history.mockImplementationOnce(
            () =>
                new Promise((resolve) => {
                    finishHistory = resolve
                })
        )
        void client.refetchQueries({ queryKey: walletKey })
        void client.refetchQueries({ queryKey: homeKey })
        if (trigger === 'foreground') {
            act(() => focusManager.setFocused(false))
            act(() => focusManager.setFocused(true))
        } else {
            emit('connect', undefined)
        }
        await advance(2100)
        finishWallet(100n)
        finishHistory(['old'])
        await advance(500)
        expect(client.getQueryData(walletKey)).toBe(115n)
        expect(client.getQueryData(homeKey)).toEqual(['latest'])
    })
    it.each(['card', 'foreground', 'socket'])(
        'recovers an open Activity read that predates a %s notice',
        async (trigger) => {
            const { App, client } = makeApp()
            const key = [TRANSACTIONS, 'infinite', { limit: 20 }]
            let finish!: (value: string[]) => void
            const read = jest
                .fn(async () => ['card charge'])
                .mockImplementationOnce(
                    () =>
                        new Promise<string[]>((resolve) => {
                            finish = resolve
                        })
                )
            const { result } = renderHook(
                () =>
                    useInfiniteQuery({
                        queryKey: key,
                        queryFn: read,
                        initialPageParam: '',
                        getNextPageParam: () => undefined,
                        initialData: { pages: [['old']], pageParams: [''] },
                        staleTime: 30000,
                    }),
                { wrapper: App }
            )
            emit('connect', undefined)
            void client.refetchQueries({ queryKey: key })
            if (trigger === 'card') {
                emit('rain_card_balance_changed', { reason: 'transaction_completed' })
            } else if (trigger === 'foreground') {
                act(() => focusManager.setFocused(false))
                act(() => focusManager.setFocused(true))
            } else {
                emit('connect', undefined)
            }
            await advance(2100)
            finish(['old'])
            await advance(120)
            expect(result.current.data?.pages).toEqual([['card charge']])
            expect(read).toHaveBeenCalledTimes(2)
        }
    )

    it.each(['latest', 'infinite'])('leaves an inactive %s read stale if it predates a card notice', async (kind) => {
        const { client } = watch()
        const key = [TRANSACTIONS, kind, { limit: 17 }]
        let finish!: (value: string[]) => void
        const read = jest.fn(
            () =>
                new Promise<string[]>((resolve) => {
                    finish = resolve
                })
        )
        const old = client.fetchQuery({ queryKey: key, queryFn: read, staleTime: 30_000, gcTime: 30_000 })
        emit('rain_card_balance_changed', { reason: 'transaction_completed' })
        await advance(2200)
        finish(['old'])
        await old
        await advance(30)
        expect(read).toHaveBeenCalledTimes(1)
        expect(client.getQueryState(key)?.isInvalidated).toBe(true)
        const fresh = await client.fetchQuery({ queryKey: key, queryFn: async () => ['new'], staleTime: 30_000 })
        expect(fresh).toEqual(['new'])
    })
    it('catches up a slow Activity read without delaying the wallet correction', async () => {
        const { client, wallet, history } = watch()
        let finish!: (entries: string[]) => void
        history.mockImplementationOnce(
            () =>
                new Promise((resolve) => {
                    finish = resolve
                })
        )
        void client.refetchQueries({ queryKey: homeKey })
        emit('rain_card_balance_changed', { reason: 'transaction_completed' })
        wallet.mockResolvedValue(87n)
        await advance(2500)
        expect(client.getQueryData(walletKey)).toBe(87n)
        finish(['old'])
        await advance(100)
        expect(client.getQueryData(homeKey)).toEqual(['latest'])
    })
    it('does not restart a slow card read on reconnect, but a later rail push still updates the card', async () => {
        const { client, card } = watch()
        let finish!: (result: Awaited<ReturnType<typeof card>>) => void
        card.mockImplementationOnce(
            () =>
                new Promise((resolve) => {
                    finish = resolve
                })
        )
        emit('connect', undefined)
        emit('connect', undefined)
        await advance(600)
        expect(card).toHaveBeenCalledTimes(1)
        emit('user_rail_status_changed', { railId: 'r1', status: 'ENABLED', provider: 'BRIDGE' })
        finish({ status: { hasApplication: true }, balance: { spendingPower: 180 } })
        await advance(600)
        expect(card).toHaveBeenCalledTimes(2)
        expect(client.getQueryData(cardKey)).toMatchObject({ balance: { spendingPower: 300 } })
    })

    it('ignores an older session when its settlement check falls due after a switch', async () => {
        const { wallet, rerender } = watch()
        emit('history_entry', credit)
        await advance(10)
        expect(wallet).toHaveBeenCalledTimes(1)
        mockAuthUser = { ...ALICE, user: { userId: 'user-2', username: 'bob' } }
        rerender()
        mockAuthUser = ALICE
        rerender()
        await advance(4000)
        expect(wallet).toHaveBeenCalledTimes(1)
    })
    it('does not restart the same read for a burst of typed, card and minimal notifications', async () => {
        const { wallet, card, client } = watch()
        wallet.mockResolvedValueOnce(76n).mockResolvedValue(80n)
        emit('history_entry', credit)
        emit('rain_card_balance_changed', { reason: 'transaction_updated' })
        emit('history_entry', ping('same-change'))
        await advance(1)
        expect(client.getQueryData(walletKey)).toBe(76n)
        expect(card).toHaveBeenCalledTimes(1)
        expect(wallet).toHaveBeenCalledTimes(1)
        await advance(10000)
        expect(client.getQueryData(walletKey)).toBe(80n)
        expect(wallet).toHaveBeenCalledTimes(2)
        expect(card).toHaveBeenCalledTimes(2)
    })
    it('asks the shared connection to resume only once on a foreground return', async () => {
        watch()
        fakeWs.resume.mockClear()
        act(() => focusManager.setFocused(false))
        act(() => onlineManager.setOnline(false))
        act(() => focusManager.setFocused(true))
        await advance(100)
        expect(fakeWs.resume).not.toHaveBeenCalled()
        act(() => onlineManager.setOnline(true))
        await advance(100)
        expect(fakeWs.resume).toHaveBeenCalledTimes(1)
    })
    it('skips card reads for non-cardholders and ignores background connectivity until a return', async () => {
        const { client, card, wallet } = watch()
        client.setQueryData(cardKey, { status: { hasApplication: false }, balance: { spendingPower: 0 } })
        act(() => focusManager.setFocused(false))
        act(() => onlineManager.setOnline(false))
        act(() => onlineManager.setOnline(true))
        await advance(10)
        expect(wallet).not.toHaveBeenCalled()
        wallet.mockResolvedValue(123n)
        act(() => focusManager.setFocused(true))
        await advance(5)
        expect(client.getQueryData(walletKey)).toBe(123n)
        emit('history_entry', credit)
        await advance(3000)
        expect(card).not.toHaveBeenCalled()
    })
    it('does not let a slow settlement start another read after leaving the session', async () => {
        const { wallet, unmount } = watch()
        let finish!: (v: bigint) => void
        wallet.mockImplementationOnce(
            () =>
                new Promise<bigint>((resolve) => {
                    finish = resolve
                })
        )
        emit('history_entry', credit)
        await advance(2000)
        unmount()
        finish(90n)
        await advance(4000)
        expect(wallet).toHaveBeenCalledTimes(1)
    })
    it('includes a second update even if a different debit was already visible', async () => {
        const { wallet, client } = watch()
        wallet.mockResolvedValueOnce(74n).mockResolvedValue(89n)
        emit('history_entry', { ...ping('coffee'), extraData: { kind: 'QR_PAY' } })
        await advance(15)
        expect(client.getQueryData(walletKey)).toBe(74n)
        emit('history_entry', credit)
        await advance(2600)
        expect(client.getQueryData(walletKey)).toBe(89n)
        expect(wallet.mock.calls.length).toBeLessThanOrEqual(3)
    })
})
