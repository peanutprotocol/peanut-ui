/**
 * @jest-environment jsdom
 */
/**
 * Where a country leads, from the one screen that offers every way in.
 *
 * The rail catalogue decides, not this hook: a corridor the user is offered
 * opens the account screens in place, a corridor nobody can hold follows its
 * own top-up route, and a country with neither keeps the bank flow that works
 * today. The cases below are the four answers a user can get.
 */
import { act, renderHook, waitFor } from '@testing-library/react'
import { withNuqsTestingAdapter, type UrlUpdateEvent } from 'nuqs/adapters/testing'

const mockRouterPush = jest.fn()
jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: mockRouterPush, replace: jest.fn(), back: jest.fn(), prefetch: jest.fn() }),
}))

const mockCapture = jest.fn()
jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: (...args: any[]) => mockCapture(...args) } }))

jest.mock('@/features/destinations/country-rails', () => ({
    soleLiveRailForCountry: (id: string) =>
        ({
            AR: { id: 'bank-transfer-add', path: '/add-money/argentina/manteca' },
            DE: { id: 'bank-transfer-add', path: '/add-money/germany/bank' },
        })[id] ?? null,
    liveRailsForCountry: (id: string) =>
        id === 'DEU' ? [{ id: 'bank-transfer-add', path: '/add-money/germany/bank' }] : [],
}))

jest.mock('@/utils/native-routes', () => ({
    addMoneyCountryUrl: (path: string) => `/add-money/${path}`,
    rewriteMethodPath: (path: string) => path,
}))

jest.mock('@/constants/analytics.consts', () => ({
    ANALYTICS_EVENTS: { DEPOSIT_METHOD_SELECTED: 'deposit_method_selected' },
}))

// the corridor resolver and the rail catalogue are the code under test — only
// the two answers that come from the user are mocked
const mockDepositAccountsEnabled = jest.fn(() => true)
jest.mock('../useDepositAccountsEnabled', () => ({
    useDepositAccountsEnabled: () => mockDepositAccountsEnabled(),
}))

const mockOfferedCorridors = jest.fn(() => [] as string[])
jest.mock('../useOfferedCorridors', () => ({
    useOfferedCorridors: () => mockOfferedCorridors(),
}))

import { useDepositCountryRouting } from '../useDepositCountryRouting'

const PORTUGAL = { id: 'PRT', type: 'country', title: 'Portugal', path: 'portugal', iso2: 'PT', currency: 'EUR' }
const ARGENTINA = { id: 'AR', type: 'country', title: 'Argentina', path: 'argentina', iso2: 'AR', currency: 'ARS' }
const BRAZIL = { id: 'BRA', type: 'country', title: 'Brazil', path: 'brazil', iso2: 'BR', currency: 'BRL' }
// a euro member whose own bank flow is live — the mock answers for DEU alone
const GERMANY = { id: 'DEU', type: 'country', title: 'Germany', path: 'germany', iso2: 'DE', currency: 'EUR' }
const COLOMBIA = { id: 'COL', type: 'country', title: 'Colombia', path: 'colombia', iso2: 'CO', currency: 'COP' }
const NIGERIA = { id: 'NG', type: 'country', title: 'Nigeria', path: 'nigeria', iso2: 'NG', currency: 'NGN' }

type RoutingArgs = Parameters<typeof useDepositCountryRouting>[0]

const renderRouting = (onUrlUpdate?: (e: UrlUpdateEvent) => void, args?: RoutingArgs) =>
    renderHook(() => useDepositCountryRouting(args), {
        wrapper: withNuqsTestingAdapter({ searchParams: '', onUrlUpdate }),
    })

/** the corridor terms the backend returns, with the block it carries */
const blocked = (blockedBy?: string) =>
    ({ SEPA_EU: { railId: 'bridge.sepa_eu', blockedBy } }) as unknown as NonNullable<RoutingArgs>['claimable']

beforeEach(() => {
    jest.clearAllMocks()
    mockDepositAccountsEnabled.mockReturnValue(true)
    mockOfferedCorridors.mockReturnValue([])
})

describe('useDepositCountryRouting', () => {
    it('opens the country when the analytics client throws', () => {
        mockCapture.mockImplementationOnce(() => {
            throw new Error('PostHog unavailable')
        })
        const { result } = renderRouting()

        act(() => result.current.openCountry(ARGENTINA as any))

        expect(mockRouterPush).toHaveBeenCalledWith('/add-money/argentina/manteca')
    })

    it('sends a euro-zone country to the one euro account, in place', async () => {
        mockOfferedCorridors.mockReturnValue(['SEPA_EU'])
        const updates: UrlUpdateEvent[] = []
        const { result } = renderRouting((e) => updates.push(e))

        act(() => result.current.openCountry(PORTUGAL as any))

        // nuqs queues its url writes, so the recorded state arrives a tick later
        await waitFor(() => expect(updates.at(-1)?.searchParams.get('corridor')).toBe('SEPA_EU'))
        expect(updates.at(-1)?.searchParams.get('step')).toBe('details')
        expect(mockRouterPush).not.toHaveBeenCalled()
        expect(mockCapture).toHaveBeenCalledWith('deposit_method_selected', {
            method_type: 'bank',
            country: 'portugal',
        })
    })

    // Argentina has no account to open: the provider mints a CVU per deposit,
    // so both entry points land on the top-up flow, residence or not.
    it('sends Argentina to the route its own rail names', () => {
        const { result } = renderRouting()

        act(() => result.current.openCountry(ARGENTINA as any))

        // from DEPOSIT_RAILS.BANK_TRANSFER_AR.topUpHref, not a second copy of it
        expect(mockRouterPush).toHaveBeenCalledWith('/add-money/argentina/manteca')
    })

    // Brazil has one bank way in, the Pix top-up, so the country pick goes
    // straight to it like Argentina.
    it('sends Brazil to the Pix top-up', () => {
        const { result } = renderRouting()

        act(() => result.current.openCountry(BRAZIL as any))

        expect(mockRouterPush).toHaveBeenCalledWith('/add-money/pix')
    })

    it('keeps the bank flow for a corridor the user has no rail for, and while the flag is off', () => {
        const { result } = renderRouting()
        act(() => result.current.openCountry({ id: 'DE', type: 'country', path: 'germany' } as any))
        expect(mockRouterPush).toHaveBeenCalledWith('/add-money/germany/bank')

        mockRouterPush.mockClear()
        mockDepositAccountsEnabled.mockReturnValue(false)
        mockOfferedCorridors.mockReturnValue(['SEPA_EU'])
        const { result: dark } = renderRouting()
        act(() => dark.current.openCountry({ id: 'DE', type: 'country', path: 'germany' } as any))
        expect(mockRouterPush).toHaveBeenCalledWith('/add-money/germany/bank')
    })

    /**
     * The regression this branch exists for. The user IS offered the euro
     * corridor, so "one country, one destination" answered with the standing
     * account and dropped the country's own bank flow from the routes — and at
     * the account cap there is no standing account to open, so the tap led
     * nowhere. The transfer they send themselves needs no account and was
     * working the whole time.
     */
    it('sends a capped user to the transfer that needs no account', () => {
        mockOfferedCorridors.mockReturnValue(['SEPA_EU'])
        const updates: UrlUpdateEvent[] = []
        const { result } = renderRouting((e) => updates.push(e), { claimable: blocked('account-limit') })

        act(() => result.current.openCountry(GERMANY as any))

        expect(mockRouterPush).toHaveBeenCalledWith('/add-money/germany/bank')
        expect(updates.at(-1)?.searchParams.get('corridor')).not.toBe('SEPA_EU')
    })

    it.each([['endorsement-required'], ['endorsement-pending']])(
        'sends a user blocked by %s to the same transfer',
        (blockedBy) => {
            mockOfferedCorridors.mockReturnValue(['SEPA_EU'])
            const { result } = renderRouting(undefined, { claimable: blocked(blockedBy) })

            act(() => result.current.openCountry(GERMANY as any))

            expect(mockRouterPush).toHaveBeenCalledWith('/add-money/germany/bank')
        }
    )

    // The preference still holds where it can be acted on: an account they can
    // open on this tap is the better answer, because it is reusable.
    it('keeps the standing account where the user can open one', async () => {
        mockOfferedCorridors.mockReturnValue(['SEPA_EU'])
        const updates: UrlUpdateEvent[] = []
        const { result } = renderRouting((e) => updates.push(e), { claimable: blocked(undefined) })

        act(() => result.current.openCountry(PORTUGAL as any))

        await waitFor(() => expect(updates.at(-1)?.searchParams.get('corridor')).toBe('SEPA_EU'))
        expect(mockRouterPush).not.toHaveBeenCalled()
    })

    it('offers setup for not_started even before there is a provider rail', async () => {
        const updates: UrlUpdateEvent[] = []
        const { result } = renderRouting((event) => updates.push(event), {
            unavailable: {
                SEPA_EU: {
                    railId: 'bridge.sepa_eu',
                    method: 'SEPA_EU',
                    country: 'EU',
                    currency: 'EUR',
                    reason: 'not-offered',
                    cause: 'not_started',
                },
            } as NonNullable<RoutingArgs>['unavailable'],
        })
        act(() => result.current.openCountry(PORTUGAL as any))
        await waitFor(() => expect(updates.at(-1)?.searchParams.get('corridor')).toBe('SEPA_EU'))
        expect(mockRouterPush).not.toHaveBeenCalled()
    })

    it('keeps the standing account where the user already holds a working one', async () => {
        mockOfferedCorridors.mockReturnValue(['SEPA_EU'])
        const updates: UrlUpdateEvent[] = []
        const { result } = renderRouting((e) => updates.push(e), {
            accounts: { SEPA_EU: { status: 'active' } } as any,
            claimable: blocked('account-limit'),
        })

        act(() => result.current.openCountry(PORTUGAL as any))

        await waitFor(() => expect(updates.at(-1)?.searchParams.get('corridor')).toBe('SEPA_EU'))
        expect(mockRouterPush).not.toHaveBeenCalled()
    })

    // Nothing is known yet, so nothing contradicts the account: the account
    // screens have their own loading state and resolve to the right one.
    it('keeps the standing account while the accounts are still being read', async () => {
        mockOfferedCorridors.mockReturnValue(['SEPA_EU'])
        const updates: UrlUpdateEvent[] = []
        const { result } = renderRouting((e) => updates.push(e), { isLoading: true })

        act(() => result.current.openCountry(PORTUGAL as any))

        await waitFor(() => expect(updates.at(-1)?.searchParams.get('corridor')).toBe('SEPA_EU'))
        expect(mockRouterPush).not.toHaveBeenCalled()
    })

    it('offers the waitlist only where a country has no corridor and no live rail', () => {
        const { result } = renderRouting()

        // Brazil's top-up needs no rail of the user's own
        expect(result.current.isCountrySupported(BRAZIL as any)).toBe(true)
        expect(result.current.isCountrySupported({ ...PORTUGAL, id: 'DEU' } as any)).toBe(true)
        expect(result.current.isCountrySupported(NIGERIA as any)).toBe(false)
    })

    // Round 12: a Colombian on the general level holds no Colombian rail, and
    // Colombia has no top-up, so the pick used to fall through to the waitlist.
    // The backend now offers the corridor ahead of the rail; the claim behind
    // it answers with the verification that opens it.
    it('sends Colombia to the peso account the backend offers ahead of a rail', async () => {
        const updates: UrlUpdateEvent[] = []
        const claimable = {
            BANK_TRANSFER_CO: { railId: 'bridge.bank_transfer_co', method: 'BANK_TRANSFER_CO' },
        } as unknown as NonNullable<RoutingArgs>['claimable']
        const { result } = renderRouting((e) => updates.push(e), { claimable })

        expect(result.current.isCountrySupported(COLOMBIA as any)).toBe(true)
        act(() => result.current.openCountry(COLOMBIA as any))

        await waitFor(() => expect(updates.at(-1)?.searchParams.get('corridor')).toBe('BANK_TRANSFER_CO'))
        expect(mockRouterPush).not.toHaveBeenCalled()
    })

    it('sends Colombia to the peso account for a user who has not verified yet — its screen starts that', async () => {
        const updates: UrlUpdateEvent[] = []
        const unavailable = {
            BANK_TRANSFER_CO: {
                railId: 'bridge.bank_transfer_co',
                method: 'BANK_TRANSFER_CO',
                reason: 'identity-required',
            },
        } as unknown as NonNullable<RoutingArgs>['unavailable']
        const { result } = renderRouting((e) => updates.push(e), { unavailable })

        act(() => result.current.openCountry(COLOMBIA as any))

        await waitFor(() => expect(updates.at(-1)?.searchParams.get('corridor')).toBe('BANK_TRANSFER_CO'))
    })

    describe("a corridor closed to the user's residence", () => {
        // what the paperwork engine leaves for a resident of Mali, whose residence Bridge serves no euro account
        const closedEuro = {
            SEPA_EU: {
                railId: 'bridge.sepa_eu',
                method: 'SEPA_EU',
                reason: 'not-offered',
                cause: 'residence-restricted',
            },
        } as unknown as NonNullable<RoutingArgs>['unavailable']

        it('opens the screen that says so, never the transfer on the same closed rail', async () => {
            const updates: UrlUpdateEvent[] = []
            const { result } = renderRouting((e) => updates.push(e), { unavailable: closedEuro })

            let navigated: boolean | undefined
            act(() => {
                navigated = result.current.openCountry(GERMANY as any)
            })

            await waitFor(() => expect(updates.at(-1)?.searchParams.get('corridor')).toBe('SEPA_EU'))
            expect(mockRouterPush).not.toHaveBeenCalled()
            // the drawer opens over the list, so the country row must not keep spinning
            expect(navigated).toBe(false)
        })

        it('keeps the country in the list rather than sending it to the waitlist', () => {
            const { result } = renderRouting(undefined, { unavailable: closedEuro })

            expect(result.current.isCountrySupported(PORTUGAL as any)).toBe(true)
        })
    })

    // TASK-25643: our payment partner returns this user's deposits until they answer its request. The
    // top-up rides the same rail, so the country opens the paused account's drawer, not a transfer to refuse
    describe('a paused corridor', () => {
        const pausedEuro = {
            SEPA_EU: {
                railId: 'bridge.sepa_eu',
                method: 'SEPA_EU',
                reason: 'not-offered',
                cause: 'paused',
                pauseReason: 'information-request',
            },
        } as unknown as NonNullable<RoutingArgs>['unavailable']

        it('opens the pause for Germany, never the bank transfer on the same rail', () => {
            mockOfferedCorridors.mockReturnValue(['SEPA_EU'])
            const onPaused = jest.fn()
            const updates: UrlUpdateEvent[] = []
            const { result } = renderRouting((e) => updates.push(e), { unavailable: pausedEuro, onPaused })

            let navigated: boolean | undefined
            act(() => {
                navigated = result.current.openCountry(GERMANY as any)
            })

            expect(onPaused).toHaveBeenCalledWith({
                kind: 'paused',
                corridor: 'SEPA_EU',
                pauseReason: 'information-request',
            })
            expect(mockRouterPush).not.toHaveBeenCalled()
            expect(updates).toEqual([])
            expect(navigated).toBe(false)
        })

        // Chip, ui#4459: the API pauses every Bridge corridor of a restricted user, also one they hold no rail
        // on, so Germany has only its bank transfer, which rides the paused euro rail
        it.each([
            ['no euro rail', ['ACH_US'], true],
            ['account claims off', ['SEPA_EU'], false],
        ])('opens the pause, not the bank transfer, with %s', (_case, rails, claimsEnabled) => {
            mockOfferedCorridors.mockReturnValue(rails)
            mockDepositAccountsEnabled.mockReturnValue(claimsEnabled)
            const onPaused = jest.fn()
            const { result } = renderRouting(undefined, { unavailable: pausedEuro, onPaused })

            act(() => {
                result.current.openCountry(GERMANY as any)
            })

            expect(onPaused).toHaveBeenCalledWith(expect.objectContaining({ kind: 'paused', corridor: 'SEPA_EU' }))
            expect(mockRouterPush).not.toHaveBeenCalled()
        })
    })

    it('still offers the waitlist for Colombia when the backend offers no peso account', () => {
        const { result } = renderRouting()

        expect(result.current.isCountrySupported(COLOMBIA as any)).toBe(false)
    })

    // The owner, 25 Nov (Release 170.2): the Add picker has one "Bank transfer" row, and this hook is the
    // choice behind it. The same country gives the reusable account where one can be opened, and the
    // one-time transfer where it cannot, with nothing for the user to choose.
    describe("behind the picker's one bank row", () => {
        it('a user who can open an account gets the reusable account, in place', async () => {
            mockOfferedCorridors.mockReturnValue(['SEPA_EU'])
            const updates: UrlUpdateEvent[] = []
            const { result } = renderRouting((e) => updates.push(e), { claimable: blocked(undefined) })

            let navigated = true
            act(() => {
                navigated = result.current.openCountry(GERMANY as any)
            })

            await waitFor(() => expect(updates.at(-1)?.searchParams.get('corridor')).toBe('SEPA_EU'))
            expect(updates.at(-1)?.searchParams.get('step')).toBe('details')
            expect(navigated).toBe(false)
            expect(mockRouterPush).not.toHaveBeenCalled()
        })

        it.each([
            ['at the account limit', { claimable: blocked('account-limit') }, true],
            ['waiting on a provider review', { claimable: blocked('endorsement-pending') }, true],
            ['with bank accounts switched off', {}, false],
        ] as const)('a user %s gets the one-time transfer details', (_, args, accountsEnabled) => {
            mockOfferedCorridors.mockReturnValue(['SEPA_EU'])
            mockDepositAccountsEnabled.mockReturnValue(accountsEnabled)
            const updates: UrlUpdateEvent[] = []
            const { result } = renderRouting((e) => updates.push(e), args as RoutingArgs)

            let navigated = false
            act(() => {
                navigated = result.current.openCountry(GERMANY as any)
            })

            expect(mockRouterPush).toHaveBeenCalledWith('/add-money/germany/bank')
            expect(navigated).toBe(true)
            expect(updates.at(-1)?.searchParams.get('corridor')).not.toBe('SEPA_EU')
        })
    })
})
