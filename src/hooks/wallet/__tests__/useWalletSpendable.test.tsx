/**
 * Regression tests for the displayed spendable balance (PEANUT-UI-QD5).
 *
 * `/rain/cards` supplies the Rain term of `smart + spendingPower`. When it
 * hasn't answered, that term folds to 0n — indistinguishable from "this user
 * has no collateral" — so a card user whose funds sit in collateral was shown
 * a confident, wrong $0.
 *
 * The contract these lock down:
 *  1. Rain unavailable + no cache      → undefined (UI shows a loader, never $0)
 *  2. Rain unavailable + cached value  → cached value, flagged stale
 *  3. Rain answers                     → live sum, not stale, cache written
 *  4. The affordability gate NEVER reads the cache
 */

import { renderHook, waitFor } from '@testing-library/react'

jest.mock('@/constants/zerodev.consts', () => ({
    PEANUT_WALLET_TOKEN: '0x1234567890123456789012345678901234567890',
    PEANUT_WALLET_TOKEN_DECIMALS: 6,
    PEANUT_WALLET_CHAIN: { id: 42161 },
}))

const WALLET_ADDRESS = '0x1111111111111111111111111111111111111111'
const USER_ID = 'user-under-test'

let mockSmartBalance: bigint | undefined
let mockRainOverview:
    | {
          balance: {
              spendingPower: number
              inTransitToCollateralCents?: number
              inTransitWalletCents?: number
          } | null
          balanceUnavailable?: boolean
      }
    | undefined
let mockAnyFetching: boolean
let mockSmartLoading: boolean
let mockSmartFetching: boolean
let mockSmartError: boolean
let mockSmartErrorUpdatedAt: number
let mockSmartDataUpdatedAt: number
let mockRainError: Error | null
let mockRainErrorUpdatedAt: number
let mockRainDataUpdatedAt: number
let mockRainFetching: boolean
let mockKernelAddress: string | undefined
const mockRefetchBalance = jest.fn().mockResolvedValue({})
const mockRefetchRain = jest.fn().mockResolvedValue({})

jest.mock('../useBalance', () => ({
    useBalance: (address: string | undefined) => ({
        data: address ? mockSmartBalance : undefined,
        isLoading: !!address && mockSmartLoading,
        isFetching: !!address && mockSmartFetching,
        isError: !!address && mockSmartError,
        errorUpdatedAt: address ? mockSmartErrorUpdatedAt : 0,
        dataUpdatedAt: address ? mockSmartDataUpdatedAt : 0,
        refetch: mockRefetchBalance,
    }),
}))

jest.mock('../../useRainCardOverview', () => ({
    useRainCardOverview: () => ({
        overview: mockRainOverview,
        isLoading: false,
        isFetching: mockRainFetching,
        error: mockRainError,
        errorUpdatedAt: mockRainErrorUpdatedAt,
        dataUpdatedAt: mockRainDataUpdatedAt,
        refetch: mockRefetchRain,
    }),
    RAIN_CARD_OVERVIEW_QUERY_KEY: 'rain-card-overview',
}))

jest.mock('@tanstack/react-query', () => ({
    useIsFetching: () => (mockAnyFetching ? 1 : 0),
}))

jest.mock('../../useZeroDev', () => ({
    useZeroDev: () => ({ address: mockKernelAddress, isKernelClientReady: true, handleSendUserOpEncoded: jest.fn() }),
}))

let mockUserId: string = USER_ID
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({
        user: {
            user: { userId: mockUserId },
            accounts: [{ type: 'peanut-wallet', identifier: WALLET_ADDRESS }],
        },
    }),
}))

jest.mock('../useSendMoney', () => ({ useSendMoney: () => ({ mutateAsync: jest.fn() }) }))
jest.mock('../useSpendBundle', () => ({ useSpendBundle: () => ({ spend: jest.fn() }) }))
let mockDemoMode = false
let mockDemoBalanceUnits: bigint | undefined
jest.mock('@/utils/demo', () => ({ isDemoMode: () => mockDemoMode }))
jest.mock('@/utils/demo-balance', () => ({ useDemoBalanceUnits: () => mockDemoBalanceUnits }))

// imports must come after the jest.mock calls above
import { useWallet } from '../useWallet'
import { LAST_KNOWN_MAX_AGE_MS, readLastKnownSpendable, writeLastKnownSpendable } from '../lastKnownSpendable'

const usd = (amount: number) => BigInt(Math.round(amount * 1e6))

beforeEach(() => {
    localStorage.clear()
    mockUserId = USER_ID
    mockSmartBalance = undefined
    mockRainOverview = undefined
    mockAnyFetching = false
    mockSmartLoading = false
    mockSmartFetching = false
    mockSmartError = false
    mockSmartErrorUpdatedAt = 0
    mockSmartDataUpdatedAt = 0
    mockRainError = null
    mockRainErrorUpdatedAt = 0
    mockRainDataUpdatedAt = 0
    mockRainFetching = false
    mockKernelAddress = WALLET_ADDRESS
    mockDemoMode = false
    mockDemoBalanceUnits = undefined
    mockRefetchBalance.mockClear()
    mockRefetchRain.mockClear()
})

describe('useWallet spendable balance', () => {
    it('does not report $0 when /rain/cards is unavailable and nothing is cached', async () => {
        // The exact production shape: funds swept into collateral, so the smart
        // account really is 0 — the total is only wrong because Rain is missing.
        mockSmartBalance = 0n
        mockRainOverview = undefined

        const { result } = renderHook(() => useWallet())

        await waitFor(() => expect(result.current.isFetchingSpendableBalance).toBe(true))
        expect(result.current.spendableBalance).toBeUndefined()
    })

    it('paints the cached last-known total when /rain/cards is unavailable', async () => {
        writeLastKnownSpendable(USER_ID, usd(120.5))
        mockSmartBalance = 0n
        mockRainOverview = undefined

        const { result } = renderHook(() => useWallet())

        await waitFor(() => expect(result.current.spendableBalance).toBe(usd(120.5)))
        expect(result.current.isSpendableBalanceStale).toBe(true)
        expect(result.current.isFetchingSpendableBalance).toBe(false)
        expect(result.current.formattedSpendableBalance).toBe('120.50')
        expect(result.current.spendableBalanceDecimal).toBeUndefined()
    })

    it('replaces the cached value with the live sum once Rain answers, and re-caches it', async () => {
        writeLastKnownSpendable(USER_ID, usd(120.5))
        mockSmartBalance = usd(10)
        mockRainOverview = { balance: { spendingPower: 9000 } } // $90

        const { result } = renderHook(() => useWallet())

        await waitFor(() => expect(result.current.spendableBalance).toBe(usd(100)))
        expect(result.current.isSpendableBalanceStale).toBe(false)
        await waitFor(() => expect(readLastKnownSpendable(USER_ID)).toBe(usd(100)))
    })

    it('never caches a total computed without Rain', async () => {
        mockSmartBalance = usd(7)
        mockRainOverview = undefined

        renderHook(() => useWallet())

        await waitFor(() => expect(readLastKnownSpendable(USER_ID)).toBeUndefined())
    })

    // The backend answered, but couldn't reach Rain. Summing its absent
    // spendingPower as 0 is the same $0 bug via a response that "succeeded".
    it('treats balanceUnavailable with no balance as not-ready and holds the cache', async () => {
        writeLastKnownSpendable(USER_ID, usd(80))
        mockSmartBalance = 0n
        mockRainOverview = { balance: null, balanceUnavailable: true }

        const { result } = renderHook(() => useWallet())

        await waitFor(() => expect(result.current.spendableBalance).toBe(usd(80)))
        expect(result.current.isSpendableBalanceStale).toBe(true)
        expect(readLastKnownSpendable(USER_ID)).toBe(usd(80)) // not overwritten with 0
    })

    // A stale-but-present balance is still better than the FE's own older cache,
    // and stays flagged stale so the UI shows it is refreshing instead of live.
    it('uses a stale served balance when the backend flags it unavailable', async () => {
        writeLastKnownSpendable(USER_ID, usd(80))
        mockSmartBalance = usd(5)
        mockRainOverview = { balance: { spendingPower: 3_000 }, balanceUnavailable: true }

        const { result } = renderHook(() => useWallet())

        await waitFor(() => expect(result.current.spendableBalance).toBe(usd(35)))
        expect(result.current.isSpendableBalanceStale).toBe(true)
        expect(result.current.spendableBalanceState).toEqual({
            status: 'stale',
            amount: usd(35),
            failed: true,
            isRetrying: false,
        })
        expect(result.current.isSpendableBalanceSettled).toBe(false)
        expect(result.current.hasSufficientSpendableBalance('10')).toBe(false)
        // ...but a served-stale value must never refresh the last-known-good
        // cache — that is reserved for authoritative live reads.
        expect(readLastKnownSpendable(USER_ID)).toBe(usd(80))
    })

    it.each(['wallet', 'card'])(
        'rejects an old %s query result on a newly opened payment screen after a failed refresh',
        async (failed) => {
            writeLastKnownSpendable(USER_ID, usd(100))
            mockSmartBalance = usd(100)
            mockRainOverview = { balance: { spendingPower: 2_000 } }
            if (failed === 'wallet') mockSmartError = true
            else mockRainError = new Error('Card read failed')

            const { result, rerender } = renderHook(() => useWallet())
            await waitFor(() => expect(result.current.totalBalance).toBe(usd(100)))
            expect(result.current.isSpendableBalanceSettled).toBe(false)
            expect(result.current.spendableBalanceDecimal).toBeUndefined()
            expect(result.current.hasSufficientSpendableBalance('110')).toBe(false)
            expect(readLastKnownSpendable(USER_ID)).toBe(usd(100))

            mockSmartError = false
            mockRainError = null
            if (failed === 'wallet') mockSmartBalance = usd(80)
            else mockRainOverview = { balance: { spendingPower: 0 } }
            rerender()
            expect(result.current.isSpendableBalanceSettled).toBe(true)
            expect(result.current.totalBalance).toBe(usd(100))
            expect(result.current.spendableBalanceDecimal).toBe(100)
        }
    )

    it('does not paint the previous user’s settled total after an account switch', async () => {
        mockSmartBalance = usd(100)
        mockRainOverview = { balance: { spendingPower: 0 } }

        const { result, rerender } = renderHook(() => useWallet())
        await waitFor(() => expect(result.current.spendableBalance).toBe(usd(100)))

        // Switch account: Rain hasn't answered for user B and B has no cache —
        // the UI must show a loader, not user A's number.
        mockUserId = 'user-b'
        mockRainOverview = undefined
        rerender()

        await waitFor(() => expect(result.current.spendableBalance).toBeUndefined())
    })

    it('writes the new user’s cache after a switch even when the totals are equal', async () => {
        mockSmartBalance = usd(100)
        mockRainOverview = { balance: { spendingPower: 0 } }

        const { rerender } = renderHook(() => useWallet())
        await waitFor(() => expect(readLastKnownSpendable(USER_ID)).toBe(usd(100)))

        mockUserId = 'user-b'
        rerender()

        await waitFor(() => expect(readLastKnownSpendable('user-b')).toBe(usd(100)))
    })

    // A user with no card legitimately has no Rain balance — that must stay a
    // real answer, or they'd never see their plain smart-account total.
    it('treats a null balance without the flag as a real zero', async () => {
        mockSmartBalance = usd(12)
        mockRainOverview = { balance: null, balanceUnavailable: false }

        const { result } = renderHook(() => useWallet())

        await waitFor(() => expect(result.current.spendableBalance).toBe(usd(12)))
        expect(result.current.isSpendableBalanceStale).toBe(false)
    })

    // Demo makes no /rain/cards call, so gating the display on a Rain response
    // would strand the demo home screen on a loader forever.
    it('shows the synthesized demo balance without waiting on Rain', async () => {
        mockDemoMode = true
        mockDemoBalanceUnits = usd(42)
        mockRainOverview = undefined

        const { result } = renderHook(() => useWallet())

        await waitFor(() => expect(result.current.spendableBalance).toBe(usd(42)))
        expect(result.current.isFetchingSpendableBalance).toBe(false)
        expect(result.current.isSpendableBalanceStale).toBe(false)
        // demo must never pollute the real user's cached total
        expect(readLastKnownSpendable(USER_ID)).toBeUndefined()
    })

    it('keeps the affordability gate on live data, never the cache', async () => {
        writeLastKnownSpendable(USER_ID, usd(500))
        mockSmartBalance = 0n
        mockRainOverview = undefined

        const { result } = renderHook(() => useWallet())

        // The cached $500 is on screen, but nothing is actually spendable yet.
        await waitFor(() => expect(result.current.spendableBalance).toBe(usd(500)))
        expect(result.current.hasSufficientSpendableBalance('100')).toBe(false)
    })

    // TASK-25467: a refetch can read one term new and one old, counting a move twice for a moment
    it('is ready but not settled while either read refetches, settled once both are idle', () => {
        mockSmartBalance = usd(5)
        mockRainOverview = { balance: { spendingPower: 500 } }
        mockAnyFetching = true
        const { result, rerender } = renderHook(() => useWallet())
        expect(result.current.isSpendableBalanceReady).toBe(true)
        expect(result.current.isSpendableBalanceSettled).toBe(false)
        mockAnyFetching = false
        rerender()
        expect(result.current.isSpendableBalanceSettled).toBe(true)
    })

    // TASK-25750: for a few seconds a card top-up is in neither the wallet nor Rain's spending power
    describe('totalBalance — a card top-up in transit', () => {
        const beforeTopUp = () => {
            mockSmartBalance = usd(50)
            mockRainOverview = { balance: { spendingPower: 0, inTransitToCollateralCents: 0 } }
        }
        /** The whole $50 left the wallet; Rain has not counted it. */
        const uncounted = () => {
            mockRainOverview = {
                balance: { spendingPower: 0, inTransitToCollateralCents: 5000, inTransitWalletCents: 0 },
            }
        }

        it('keeps the total while the top-up lands and once Rain counts it, and never lets it be spent', async () => {
            beforeTopUp()
            const { result, rerender } = renderHook(() => useWallet())
            await waitFor(() => expect(result.current.totalBalance).toBe(usd(50)))

            mockSmartBalance = 0n
            uncounted()
            rerender()
            expect(result.current.totalBalance).toBe(usd(50))
            // every gate and fill amount leaves it out
            expect(result.current.spendableBalance).toBe(0n)
            expect(result.current.availableSpendableBalance).toBe(0n)
            expect(result.current.spendableBalanceDecimal).toBe(0)
            expect(result.current.hasSufficientSpendableBalance('1')).toBe(false)

            mockRainOverview = { balance: { spendingPower: 5000, inTransitToCollateralCents: 0 } }
            rerender()
            expect(result.current.totalBalance).toBe(usd(50))
            expect(result.current.spendableBalance).toBe(usd(50))
        })

        it('does not count the money twice when a node that is behind answers after the top-up landed', async () => {
            beforeTopUp()
            const { result, rerender } = renderHook(() => useWallet())
            await waitFor(() => expect(result.current.totalBalance).toBe(usd(50)))

            // both reads are new, and both have settled; the wallet one is still the old $50
            mockSmartDataUpdatedAt = 21_000
            mockRainDataUpdatedAt = 21_000
            uncounted()
            rerender()
            expect(result.current.totalBalance).toBe(usd(50))

            mockSmartBalance = 0n
            rerender()
            expect(result.current.totalBalance).toBe(usd(50))
        })

        // Withdraw and crypto screens show, fill and gate on `spendableBalance`, which falls back to the cache.
        it('never reaches a payment screen through the cached balance after a relaunch', async () => {
            mockSmartBalance = 0n
            uncounted()
            const first = renderHook(() => useWallet())
            await waitFor(() => expect(first.result.current.totalBalance).toBe(usd(50)))
            await waitFor(() => expect(readLastKnownSpendable(USER_ID)).toBe(0n))
            first.unmount()

            mockRainOverview = undefined // /rain/cards has not answered yet
            const second = renderHook(() => useWallet())
            await waitFor(() => expect(second.result.current.spendableBalance).toBe(0n))
            expect(second.result.current.formattedSpendableBalance).toBe('0')
        })

        it('pays a card debt first, as Rain will', () => {
            mockSmartBalance = 0n
            uncounted()
            mockRainOverview!.balance!.spendingPower = -500
            const { result } = renderHook(() => useWallet())
            expect(result.current.totalBalance).toBe(usd(45))
        })

        it('equals the spendable balance on an API that does not send the figure', () => {
            mockSmartBalance = usd(10)
            mockRainOverview = { balance: { spendingPower: 9000 } }
            const { result } = renderHook(() => useWallet())
            expect(result.current.totalBalance).toBe(usd(100))
            expect(result.current.totalBalance).toBe(result.current.spendableBalance)
        })
    })

    describe('isSpendableBalanceReady — the live terms, never the display cache', () => {
        it.each([
            ['$3.90', 3.9],
            ['$0', 0],
        ])('is not ready while Rain is pending behind a cached %s', async (_, cached) => {
            writeLastKnownSpendable(USER_ID, usd(cached))
            mockSmartBalance = 0n
            mockRainOverview = undefined

            const { result } = renderHook(() => useWallet())

            // the display has settled on the cached number...
            await waitFor(() => expect(result.current.spendableBalance).toBe(usd(cached)))
            expect(result.current.isFetchingSpendableBalance).toBe(false)
            // ...but nothing live has answered
            expect(result.current.isSpendableBalanceReady).toBe(false)
        })

        it.each([
            ['$3.90', 3.9],
            ['$0', 0],
        ])('is not ready while the wallet balance is pending behind a cached %s', async (_, cached) => {
            writeLastKnownSpendable(USER_ID, usd(cached))
            mockSmartBalance = undefined
            mockSmartLoading = true
            mockRainOverview = { balance: { spendingPower: 390 } }

            const { result } = renderHook(() => useWallet())

            await waitFor(() => expect(result.current.spendableBalance).toBe(usd(cached)))
            expect(result.current.isSpendableBalanceStale).toBe(true)
            expect(result.current.isFetchingSpendableBalance).toBe(false)
            expect(result.current.isSpendableBalanceReady).toBe(false)
        })

        it('is not ready before the wallet address is validated, even with Rain answered', () => {
            mockKernelAddress = undefined
            mockSmartBalance = usd(5)
            mockRainOverview = { balance: { spendingPower: 390 } }

            const { result } = renderHook(() => useWallet())

            expect(result.current.isSpendableBalanceReady).toBe(false)
        })

        // A query that gave up with no data has stopped loading; the balance is
        // still unknown, so it must not read as ready.
        it('is not ready when the wallet balance query stopped without data', () => {
            mockSmartBalance = undefined
            mockSmartLoading = false
            mockRainOverview = { balance: { spendingPower: 390 } }

            const { result } = renderHook(() => useWallet())

            expect(result.current.isFetchingBalance).toBe(false)
            expect(result.current.isSpendableBalanceReady).toBe(false)
        })

        it('is ready with an empty wallet and enough collateral, and the gate agrees', () => {
            mockSmartBalance = 0n
            mockRainOverview = { balance: { spendingPower: 390 } }

            const { result } = renderHook(() => useWallet())

            expect(result.current.isSpendableBalanceReady).toBe(true)
            expect(result.current.hasSufficientSpendableBalance('0.50')).toBe(true)
            expect(result.current.hasSufficientSpendableBalance('5')).toBe(false)
        })

        it('is ready in demo mode, which makes no Rain call', async () => {
            mockDemoMode = true
            mockDemoBalanceUnits = usd(42)

            const { result } = renderHook(() => useWallet())

            await waitFor(() => expect(result.current.isSpendableBalanceReady).toBe(true))
        })
    })

    it('drops a last-known total once it is older than the max age', () => {
        const base = Date.now()
        writeLastKnownSpendable(USER_ID, usd(75))
        expect(readLastKnownSpendable(USER_ID)).toBe(usd(75))

        const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(base + LAST_KNOWN_MAX_AGE_MS + 1000)
        try {
            expect(readLastKnownSpendable(USER_ID)).toBeUndefined()
        } finally {
            nowSpy.mockRestore()
        }
    })

    describe('failed balance reads — never show 0 when unknown', () => {
        it('returns ready on success and writes the live total to the display cache', async () => {
            mockSmartBalance = usd(415.25)
            mockRainOverview = { balance: { spendingPower: 0 }, balanceUnavailable: false }

            const { result } = renderHook(() => useWallet())

            await waitFor(() =>
                expect(result.current.spendableBalanceState).toEqual({ status: 'ready', amount: usd(415.25) })
            )
            expect(result.current.isSpendableBalanceStale).toBe(false)
            expect(result.current.isSpendableBalanceUnavailable).toBe(false)
            expect(result.current.formattedSpendableBalance).toBe('415.25')
            expect(result.current.spendableBalanceDecimal).toBe(415.25)
            await waitFor(() => expect(readLastKnownSpendable(USER_ID)).toBe(usd(415.25)))
        })

        it('shows the last known balance as stale when wallet RPC fails after Rain answered', async () => {
            // Exact 7 Dec 03:10Z shape: wallet RPC failed (unavailable), Rain answered card $0.
            writeLastKnownSpendable(USER_ID, usd(420))
            mockSmartBalance = undefined
            mockSmartError = true
            mockRainOverview = { balance: { spendingPower: 0 }, balanceUnavailable: false }

            const { result } = renderHook(() => useWallet())

            await waitFor(() => expect(result.current.spendableBalance).toBe(usd(420)))
            expect(result.current.spendableBalanceState).toEqual({
                status: 'stale',
                amount: usd(420),
                failed: true,
                isRetrying: false,
            })
            expect(result.current.isSpendableBalanceStale).toBe(true)
            expect(result.current.isSpendableBalanceUnavailable).toBe(false)
            expect(result.current.isSpendableBalanceReady).toBe(false)
            // Home still dims `spendableBalance`, while payment inputs hide the
            // stale figure and disable balance-fill until a live read succeeds.
            expect(result.current.formattedSpendableBalance).toBe('')
            expect(result.current.spendableBalanceDecimal).toBeUndefined()
        })

        it('enters unavailable (never 0) when wallet RPC fails with no previous balance', async () => {
            mockSmartBalance = undefined
            mockSmartError = true
            mockRainOverview = { balance: { spendingPower: 0 }, balanceUnavailable: false }

            const { result } = renderHook(() => useWallet())

            await waitFor(() =>
                expect(result.current.spendableBalanceState).toEqual({ status: 'unavailable', isRetrying: false })
            )
            expect(result.current.spendableBalance).toBeUndefined()
            expect(result.current.formattedSpendableBalance).toBe('')
            expect(result.current.formattedBalance).toBe('')
            expect(result.current.isFetchingSpendableBalance).toBe(false)
            expect(result.current.isSpendableBalanceUnavailable).toBe(true)
            expect(result.current.isSpendableBalanceReady).toBe(false)
        })

        it('enters unavailable (never 0) when Rain fails with no previous balance', async () => {
            mockSmartBalance = 0n
            mockRainOverview = undefined
            mockRainError = new Error('Rain timeout')

            const { result } = renderHook(() => useWallet())

            await waitFor(() =>
                expect(result.current.spendableBalanceState).toEqual({ status: 'unavailable', isRetrying: false })
            )
            expect(result.current.spendableBalance).toBeUndefined()
            expect(result.current.formattedSpendableBalance).toBe('')
            expect(result.current.isSpendableBalanceUnavailable).toBe(true)
        })

        it('keeps the previous session balance as stale when a later refetch fails', async () => {
            mockSmartBalance = usd(420)
            mockRainOverview = { balance: { spendingPower: 0 }, balanceUnavailable: false }

            const { result, rerender } = renderHook(() => useWallet())
            await waitFor(() =>
                expect(result.current.spendableBalanceState).toEqual({ status: 'ready', amount: usd(420) })
            )

            // Later RPC refetch fails — keep the previous value and mark it stale/failed.
            mockSmartError = true
            rerender()

            await waitFor(() =>
                expect(result.current.spendableBalanceState).toEqual({
                    status: 'stale',
                    amount: usd(420),
                    failed: true,
                    isRetrying: false,
                })
            )
            expect(result.current.spendableBalance).toBe(usd(420))
            expect(result.current.isSpendableBalanceStale).toBe(true)
        })

        it('reads the balance from the profile address while kernel init is pending, keeping signing gated', async () => {
            mockKernelAddress = undefined
            mockSmartBalance = usd(420)
            mockRainOverview = { balance: { spendingPower: 0 }, balanceUnavailable: false }

            const { result } = renderHook(() => useWallet())

            await waitFor(() => expect(result.current.spendableBalance).toBe(usd(420)))
            expect(result.current.address).toBeUndefined()
            expect(result.current.isSpendableBalanceReady).toBe(false)
        })

        it('refetches both balance legs on retryBalance', async () => {
            mockSmartBalance = undefined
            mockSmartError = true
            mockRainOverview = undefined
            mockRainError = new Error('timeout')

            const { result } = renderHook(() => useWallet())
            await result.current.retryBalance()

            expect(mockRefetchBalance).toHaveBeenCalledTimes(1)
            expect(mockRefetchRain).toHaveBeenCalledTimes(1)
        })

        it('stays unavailable (retrying) instead of flashing back to loading when TanStack resets isError on refetch', async () => {
            mockSmartBalance = undefined
            mockSmartError = false
            mockSmartFetching = true
            mockSmartErrorUpdatedAt = 1000
            mockSmartDataUpdatedAt = 0
            mockRainOverview = { balance: { spendingPower: 0 }, balanceUnavailable: false }

            const { result, rerender } = renderHook(() => useWallet())

            await waitFor(() =>
                expect(result.current.spendableBalanceState).toEqual({ status: 'unavailable', isRetrying: true })
            )
            expect(result.current.isFetchingSpendableBalance).toBe(false)
            expect(result.current.isSpendableBalanceUnavailable).toBe(true)

            // Once the retry succeeds, dataUpdatedAt catches up and state resolves to ready.
            mockSmartBalance = usd(125)
            mockSmartFetching = false
            mockSmartDataUpdatedAt = 2000
            rerender()

            await waitFor(() =>
                expect(result.current.spendableBalanceState).toEqual({ status: 'ready', amount: usd(125) })
            )
        })
    })
})
