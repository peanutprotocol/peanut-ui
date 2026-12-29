/**
 * The load-bearing invariant of the support snapshot: it reports on queries it
 * must never subscribe to.
 *
 * SupportDrawer mounts this hook app-wide — on every screen, for guests too. A
 * `useWallet()` / `useLimits()` / `useRainCardOverview()` call inside it would
 * switch on a 30s RPC poll and two API requests for every user, which is the
 * exact shape of the regression that made /rain/cards the most-called endpoint
 * in the app. So the hook reads the react-query cache and nothing else.
 */

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import { useLayoutEffect } from 'react'
import type { ReactNode } from 'react'
import { useAuth } from '@/context/authContext'
import { useSupportClientContext } from '@/hooks/useSupportClientContext'
import { useCrispUserData } from '@/hooks/useCrispUserData'
import { RAIN_CARD_OVERVIEW_QUERY_KEY } from '@/hooks/useRainCardOverview'
import { AccountType } from '@/interfaces/interfaces'
import { supportSessionFields } from '@/utils/crisp'

jest.mock('@/context/authContext', () => ({ useAuth: jest.fn() }))
jest.mock('@/hooks/useSupportClientContext', () => ({ useSupportClientContext: jest.fn() }))
const modalsState = { isSupportModalOpen: true }
jest.mock('@/context/ModalsContext', () => ({ useModalsContext: () => modalsState }))

const mockUseAuth = useAuth as jest.MockedFunction<typeof useAuth>
const mockClientContext = useSupportClientContext as jest.MockedFunction<typeof useSupportClientContext>

const WALLET = '0xb8ed0b7578e658cb6718ae92facb98f718d445e3'

const wrapper = (client: QueryClient) =>
    function Wrapper({ children }: { children: ReactNode }) {
        return <QueryClientProvider client={client}>{children}</QueryClientProvider>
    }

describe('useCrispUserData', () => {
    let client: QueryClient

    beforeEach(() => {
        jest.clearAllMocks()
        modalsState.isSupportModalOpen = true
        client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
        mockClientContext.mockReturnValue({
            platform: 'ios-native',
            appBuild: 'web:9f3ac1 · native:1.0.8 (42)',
            locale: 'es-419',
            routeOnOpen: '/withdraw/manteca',
            isOffline: false,
            isApiUnreachable: false,
            notificationPermission: 'granted',
        })
        mockUseAuth.mockReturnValue({
            username: 'glorfindel',
            userId: 'user-1',
            user: {
                user: { userId: 'user-1', email: 'a@b.co', fullName: 'Glor Findel' },
                accounts: [{ type: AccountType.PEANUT_WALLET, identifier: WALLET }],
                totalPoints: 1240,
            },
        } as unknown as ReturnType<typeof useAuth>)
    })

    it('starts no queries of its own', () => {
        renderHook(() => useCrispUserData(), { wrapper: wrapper(client) })

        expect(client.getQueryCache().findAll()).toHaveLength(0)
    })

    it('reports unavailable rather than zero when nothing is cached', () => {
        const { result } = renderHook(() => useCrispUserData(), { wrapper: wrapper(client) })

        expect(result.current.balance).toContain('unavailable')
        expect(result.current.balance).not.toContain('$0')
        expect(result.current.segments).toContain('balance-unavailable')
    })

    it('passes the accounts in an email collision to the sidebar, relation only, without account identifiers', () => {
        mockUseAuth.mockReturnValue({
            username: 'hmontenegro',
            userId: 'user-b',
            user: {
                user: { userId: 'user-b' },
                accounts: [],
                supportLinkedAccounts: [{ relation: 'holds_email' }],
            },
        } as unknown as ReturnType<typeof useAuth>)

        const { result } = renderHook(() => useCrispUserData(), { wrapper: wrapper(client) })

        expect(result.current.sameEmailAccounts).toBe('holds_email')
    })

    it('reports the linked accounts only from the live profile: the saved copy holds the wallet row alone', () => {
        const authWith = (isUserLive: boolean, accounts: unknown[]) =>
            mockUseAuth.mockReturnValue({
                username: 'glorfindel',
                userId: 'user-1',
                isUserLive,
                user: { user: { userId: 'user-1' }, accounts },
            } as unknown as ReturnType<typeof useAuth>)
        const wallet = { type: AccountType.PEANUT_WALLET, identifier: WALLET }

        authWith(false, [wallet])
        const { result, rerender } = renderHook(() => useCrispUserData(), { wrapper: wrapper(client) })
        expect(result.current.linkedAccounts).toBeUndefined()

        authWith(true, [wallet, { type: AccountType.IBAN, identifier: 'DE89', details: { countryCode: 'DE' } }])
        rerender()
        expect(result.current.linkedAccounts).toBe('peanut-wallet · iban:DE')
    })

    it('picks up a warm cache without touching the network', () => {
        client.setQueryData(['balance', WALLET], 100_000_000n)
        client.setQueryData([RAIN_CARD_OVERVIEW_QUERY_KEY, 'user-1'], {
            status: { hasApplication: false },
            balance: null,
            cards: [],
        })
        const { result } = renderHook(() => useCrispUserData(), { wrapper: wrapper(client) })

        expect(result.current.balance).toBe('$100 spendable (wallet $100 · card $0)')
        expect(result.current.accountStats).toContain('1240 pts')
        expect(result.current.appContext).toContain('route:/withdraw/manteca')
    })

    it('exposes the raw Rain user id from the cached overview (no pre-built portal link)', () => {
        client.setQueryData([RAIN_CARD_OVERVIEW_QUERY_KEY, 'user-1'], {
            status: { hasApplication: true, applicationStatus: 'denied', rainUserId: 'rain-xyz' },
            balance: null,
            cards: [],
        })
        const { result } = renderHook(() => useCrispUserData(), { wrapper: wrapper(client) })

        expect(result.current.rainUserId).toBe('rain-xyz')
        // The unauthenticated portal URL is deliberately NOT surfaced — agents
        // construct it from the id on demand (PR #2900 review).
        expect((result.current as unknown as Record<string, unknown>).cardPortalLink).toBeUndefined()
        expect(
            client
                .getQueryCache()
                .findAll()
                .every((query) => query.state.fetchStatus === 'idle')
        ).toBe(true)
    })

    it.each([
        ['shows the id on the profile', { mantecaUserId: 'manteca-user-1' }, 'manteca-user-1'],
        ['is empty when the profile holds null', { mantecaUserId: null }, ''],
        ['is empty when the API sends no id', {}, ''],
    ])('the Manteca user id row %s', (_name, profile, row) => {
        mockUseAuth.mockReturnValue({
            username: 'glorfindel',
            userId: 'user-1',
            user: { user: { userId: 'user-1', ...profile }, accounts: [] },
        } as unknown as ReturnType<typeof useAuth>)

        const { result } = renderHook(() => useCrispUserData(), { wrapper: wrapper(client) })

        expect(result.current.mantecaUserId).toBe(row || undefined)
        expect(supportSessionFields(result.current)).toContainEqual(['manteca_user_id', row])
    })

    it('has no Manteca user id for a signed-out visitor', () => {
        mockUseAuth.mockReturnValue({
            username: undefined,
            userId: undefined,
            user: null,
        } as unknown as ReturnType<typeof useAuth>)

        const { result } = renderHook(() => useCrispUserData(), { wrapper: wrapper(client) })

        expect(result.current.mantecaUserId).toBeUndefined()
    })

    // The segment means "has a card application", held card or not, as before the served card state.
    it.each([
        ['an application with no card', true, { cardState: 'add-card', cards: [] }, true],
        ['a card on its way', true, { cardState: 'creating-card', cards: [] }, true],
        ['a held card', true, { cardState: 'active', cards: [{ status: 'LOCKED' }] }, true],
        ['no application', false, { cardState: 'add-card', cards: [] }, false],
    ])('tags card-holder for any card application: %s', (_name, hasApplication, overview, holder) => {
        client.setQueryData([RAIN_CARD_OVERVIEW_QUERY_KEY, 'user-1'], {
            status: { hasApplication, railStatus: hasApplication ? 'ENABLED' : null },
            balance: null,
            ...overview,
        })
        const { result } = renderHook(() => useCrispUserData(), { wrapper: wrapper(client) })

        expect(result.current.segments.includes('card-holder')).toBe(holder)
    })

    /*
     * The consumer pushes to Crisp on every identity change, and the cache reads
     * build a fresh object each render — so identity has to track the VALUE, or
     * every unrelated re-render of the drawer would postMessage the iframe again.
     */
    it('keeps a stable identity while the underlying values are unchanged', () => {
        const { result, rerender } = renderHook(() => useCrispUserData(), { wrapper: wrapper(client) })
        const first = result.current

        rerender()
        expect(result.current).toBe(first)

        client.setQueryData(['balance', WALLET], 100_000_000n)
        rerender()
        expect(result.current).not.toBe(first)
    })

    /*
     * The cache reads are not subscriptions, so a query resolving after support
     * opened would otherwise never reach the sidebar: the agent reads
     * `unavailable` for the whole conversation and routes on a
     * `balance-unavailable` segment, accurate at the instant it was read and
     * wrong a second later.
     */
    it('picks up a query that resolves after support is already open', async () => {
        const { result } = renderHook(() => useCrispUserData(), { wrapper: wrapper(client) })
        expect(result.current.balance).toContain('unavailable')

        await act(async () => {
            client.setQueryData(['balance', WALLET], 100_000_000n)
            client.setQueryData([RAIN_CARD_OVERVIEW_QUERY_KEY, 'user-1'], {
                status: { hasApplication: false },
                balance: null,
                cards: [],
            })
        })

        expect(result.current.balance).toBe('$100 spendable (wallet $100 · card $0)')
        expect(result.current.segments).not.toContain('balance-unavailable')
    })

    it('does not watch the cache while support is closed', async () => {
        modalsState.isSupportModalOpen = false
        const { result } = renderHook(() => useCrispUserData(), { wrapper: wrapper(client) })
        const before = result.current

        await act(async () => {
            client.setQueryData(['balance', WALLET], 100_000_000n)
        })

        expect(result.current).toBe(before)
    })

    /*
     * An explicit logout clears the query cache, but an EXPIRED session does
     * not: /users/me 401s and auth goes null while the cache stays warm.
     * SupportDrawer is mounted on the guest and setup layouts, so without this
     * gate the next person to open support on that device would publish the
     * previous user's balance and card state under an empty `user_id`.
     */
    it('publishes nothing from the cache once the session has expired', async () => {
        client.setQueryData(['balance', WALLET], 100_000_000n)
        client.setQueryData([RAIN_CARD_OVERVIEW_QUERY_KEY, 'user-1'], {
            status: { hasApplication: true, applicationStatus: 'approved' },
            balance: null,
            cards: [],
        })

        // the session expires: auth goes null, the cache is untouched
        mockUseAuth.mockReturnValue({
            username: undefined,
            userId: undefined,
            user: undefined,
        } as unknown as ReturnType<typeof useAuth>)

        const { result } = renderHook(() => useCrispUserData(), { wrapper: wrapper(client) })

        expect(result.current.balance).toBeUndefined()
        expect(result.current.card).toBeUndefined()
        expect(result.current.segments).toContain('guest')
        expect(JSON.stringify(result.current)).not.toContain('approved')
    })

    /*
     * The cache reads happen during render; the subscription attaches in a
     * passive effect. A query resolving in that window emits its only `updated`
     * event with nobody listening, so the conversation would keep the initial
     * `unavailable` snapshot — and the routing flag derived from it — until
     * some unrelated render recomputed it. A layout effect models the window
     * exactly: React runs it after render, before passive effects.
     */
    it('picks up a query that resolves between render and the subscription', async () => {
        const Resolver = () => {
            useLayoutEffect(() => {
                client.setQueryData(['balance', WALLET], 100_000_000n)
                client.setQueryData([RAIN_CARD_OVERVIEW_QUERY_KEY, 'user-1'], {
                    status: { hasApplication: false },
                    balance: null,
                    cards: [],
                })
            }, [])
            return null
        }

        const { result } = renderHook(() => useCrispUserData(), {
            wrapper: ({ children }: { children: ReactNode }) => (
                <QueryClientProvider client={client}>
                    <Resolver />
                    {children}
                </QueryClientProvider>
            ),
        })

        expect(result.current.balance).toBe('$100 spendable (wallet $100 · card $0)')
        expect(result.current.segments).not.toContain('balance-unavailable')
    })

    /*
     * The snapshot reports only what it can attribute. `[limits]` and
     * `[transactions]` carry no user id in their keys, so a warm entry cannot be
     * proved to belong to the person support is open for — after a passive
     * expiry a different account would read them as its own. They stay out of
     * the payload until those keys are user-scoped.
     */
    it('reports no field that would need an account-agnostic cache key', () => {
        const { result } = renderHook(() => useCrispUserData(), { wrapper: wrapper(client) })

        expect(Object.keys(result.current)).not.toContain('limitsRemaining')
        expect(Object.keys(result.current)).not.toContain('latestActivity')
    })
})
