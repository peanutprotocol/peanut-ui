/**
 * Bank offramp submit path — the money leg of the withdraw rebuild
 * (createOfframp → sendMoney → confirmOfframp), exercised through the REAL
 * useBridgeOfframpFlow hook under the nuqs testing adapter (Chip review
 * round 4).
 *
 * The headline regression: the submit handler must be a fresh closure every
 * render. A useCallback with lifetime-stable deps froze the FIRST render's
 * gate/balance, so a click after capabilities resolved ran the stale
 * `gate.kind === 'loading'` no-op forever (dead button until remount).
 */
import React from 'react'
import { fireEvent, render, renderHook, act, screen, waitFor } from '@testing-library/react'
import { NuqsTestingAdapter } from 'nuqs/adapters/testing'

// ---------- module-level mocks ----------

const mockRouterPush = jest.fn()
const mockRouterReplace = jest.fn()
jest.mock('next/navigation', () => ({
    useParams: () => ({ country: 'us' }),
    useRouter: () => ({ push: mockRouterPush, replace: mockRouterReplace, back: jest.fn(), prefetch: jest.fn() }),
}))

jest.mock('@tanstack/react-query', () => ({
    useQueryClient: () => ({ invalidateQueries: jest.fn() }),
}))

// namespaced key-echo so error copy is assertable per namespace
const mockFeeChangedWith: unknown[] = []
jest.mock('next-intl', () => ({
    useTranslations: (ns: string) => (key: string, values?: unknown) => {
        if (key === 'bank.feeChanged') mockFeeChangedWith.push(values)
        return `${ns}.${key}`
    },
}))

jest.mock('posthog-js', () => ({
    __esModule: true,
    default: { capture: jest.fn(), init: jest.fn() },
}))

jest.mock('@/constants/analytics.consts', () => ({
    ANALYTICS_EVENTS: {
        WITHDRAW_CONFIRMED: 'withdraw_confirmed',
        WITHDRAW_COMPLETED: 'withdraw_completed',
        WITHDRAW_FAILED: 'withdraw_failed',
    },
}))

jest.mock('@/constants/zerodev.consts', () => ({
    PEANUT_WALLET_CHAIN: { id: 42161 },
    PEANUT_WALLET_TOKEN_SYMBOL: 'USDC',
}))

jest.mock('@/hooks/useFriendlyError', () => ({
    useFriendlyError: () => (err: unknown) => (err instanceof Error ? err.message : String(err)),
}))

jest.mock('@/utils/general.utils', () => ({
    isTxReverted: () => false,
}))

jest.mock('@/utils/bridge-accounts.utils', () => ({
    getBridgeChainName: () => 'arbitrum',
    isUsableSavedAccount: () => true,
}))

// mutable country so the GB/MX rail-minimum cases can flip the destination.
// Records mirror the REAL country table shapes — the UK is { id: 'GBR',
// iso2: 'GB' }, which is exactly what round 6 caught an id-keyed ternary on.
let mockCountryId = 'US'
// mutable rail: the reference rides a different request field on each rail
let mockOfframpConfig = { currency: 'usd', paymentRail: 'ach' }
jest.mock('@/utils/bridge.utils', () => ({
    getOfframpConfigFromAccount: () => mockOfframpConfig,
    getBankPayout: () => ({ ...mockOfframpConfig, bankConvertsTo: null }),
    getCountryFromPath: () =>
        mockCountryId === 'GB'
            ? { id: 'GBR', iso2: 'GB', title: 'United Kingdom' }
            : { id: 'US', iso2: 'US', title: 'United States' },
    railJurisdictionForBank: () => 'US',
    // mirrors the real per-country local-currency minimums ($1 / £3 / 50 MXN / 4,000 COP)
    getMinimumAmount: (id: string) => ({ MX: 50, GB: 3, GBR: 3, CO: 4000 })[id] ?? 1,
}))

// bank amount typed in its currency (TASK-23054): the quote the review shows and
// funds. Its rate (local currency per 1 USD) also converts the rail minimum. For
// USD typed, its destinationAmount is the payout the review shows (TASK-25700).
let mockQuote: { rate: string; sourceAmount?: string; destinationAmount?: string; feeUsd?: string } | null = null
// the last refresh failed: the quote stays, but is no longer current
let mockQuoteError = false
const mockQuoteRefetch = jest.fn()
type QuoteArgs = { currency: string | null; destinationAmount?: string; sourceAmount?: string; enabled?: boolean }
const mockQuoteCalls: QuoteArgs[] = []
// The API's payout for typed USDC when a test names none: the quote rate times
// the USDC, rounded down to the cent, as the quote route does.
const mockPayoutFor = (quote: typeof mockQuote, sourceAmount?: string) =>
    quote && sourceAmount && quote.destinationAmount === undefined
        ? {
              ...quote,
              sourceAmount,
              destinationAmount: (
                  Math.floor(Math.round(Number(sourceAmount) * Number(quote.rate) * 1e6) / 1e4) / 100
              ).toFixed(2),
          }
        : quote
jest.mock('@/hooks/useBridgeOfframpQuote', () => ({
    useBridgeOfframpQuote: (args: QuoteArgs) => {
        mockQuoteCalls.push(args)
        return {
            quote: args.currency ? mockPayoutFor(mockQuote, args.sourceAmount) : null,
            isFetching: false,
            isError: !!args.currency && mockQuoteError,
            refetch: mockQuoteRefetch,
        }
    },
}))

// USD speeds (TASK-23054): the fee table and the account's rails, as the
// backend answers them. Same-day ACH free and a $20 wire by default. The mock prices
// the sum the review asks for with `feeUsd`, on top of a bank sum or out of a total;
// null is a speed the backend did not price.
type SpeedRow = { speed: string; feeUsd: string | null; minimumUsd: string; block: string | null }
const DEFAULT_SPEEDS: SpeedRow[] = [
    { speed: 'ach', feeUsd: '0.00', minimumUsd: '1.00', block: null },
    { speed: 'ach_same_day', feeUsd: '0.00', minimumUsd: '1.00', block: null },
    { speed: 'wire', feeUsd: '20.00', minimumUsd: '21.00', block: null },
]
const UNREAD_SPEEDS: SpeedRow[] = [{ speed: 'ach', feeUsd: null, minimumUsd: '1.00', block: null }]
let mockSpeedOptions = DEFAULT_SPEEDS
let mockSpeedsReady = true
let mockSpeedSum: { bankReceives?: string; amountUsd?: string } | null = null
const mockApplyFreshFee = jest.fn()
const mockRefreshFees = jest.fn()
const mockQuoteFor = (feeUsd: string, sum: { bankReceives?: string; amountUsd?: string }) => {
    const bank = sum.bankReceives ? Number(sum.bankReceives) : Number(sum.amountUsd) - Number(feeUsd)
    return { feeUsd, bankReceivesUsd: bank.toFixed(2), totalUsd: (bank + Number(feeUsd)).toFixed(2) }
}
jest.mock('../useUsdPayoutSpeeds', () => ({
    useUsdPayoutSpeeds: ({ enabled, sum }: { enabled: boolean; sum: typeof mockSpeedSum }) => {
        mockSpeedSum = sum
        return {
            options: !enabled
                ? []
                : mockSpeedOptions.map(({ feeUsd, ...row }) => ({
                      ...row,
                      railFeeUsd: '0.00',
                      hasPayoutFee: false,
                      ...(feeUsd !== null && sum && { quote: mockQuoteFor(feeUsd, sum) }),
                  })),
            isReady: !enabled || mockSpeedsReady,
            applyFreshFee: mockApplyFreshFee,
            refreshFees: mockRefreshFees,
            monthlyAllowance: null,
        }
    },
}))

// the user's per-transaction limit, in USD
let mockLimitUsd = Infinity
jest.mock('@/features/limits/hooks/useLimitsValidation', () => ({
    useLimitsValidation: ({ amount }: { amount: string }) => ({ isBlocking: Number(amount) > mockLimitUsd }),
}))

jest.mock('@/utils/regions.utils', () => ({
    isBridgeSupportedCountry: () => true,
}))

jest.mock('@/utils/capability-gate', () => ({
    gateRemedy: (...args: [never]) => jest.requireActual('@/utils/capability-gate').gateRemedy(...args),
}))

jest.mock('@/utils/eea-uplift.utils', () => ({
    upliftTriggerFromGate: () => null,
    upliftTriggerFromAdvisory: () => null,
}))

jest.mock('@/utils/native-routes', () => ({
    withdrawCountryUrl: (country: string, marker: string) => `/withdraw/${country}${marker}`,
}))

jest.mock('@/utils/settled-tx-hash.utils', () => ({
    resolveSettledTxHash: ({ txHash }: { txHash?: string }) => ({ hash: txHash ?? null }),
}))

// mutable: the recovery cases assert the send marker rides along
let mockIsBankFromSend = false
jest.mock('@/hooks/useSendFlowOrigin', () => ({
    useSendFlowOrigin: () => ({ isBankFromSend: mockIsBankFromSend }),
}))

const mockPointsCalls: unknown[][] = []
jest.mock('@/hooks/usePointsCalculation', () => ({
    usePointsCalculation: (...args: unknown[]) => {
        mockPointsCalls.push(args)
        return { pointsData: null }
    },
}))

jest.mock('@/hooks/wallet/usePendingTransactions', () => ({
    usePendingTransactions: () => ({ hasPendingTransactions: false }),
}))

// what the real terms step reads; useTosGuard is real too
jest.mock('@/app/actions/users', () => ({
    getBridgeTosLink: async () => ({ data: { tosLink: 'https://compliance.test/tos' } }),
}))
jest.mock('@/components/Global/IframeWrapper', () => ({
    __esModule: true,
    default: ({ visible, onClose }: { visible: boolean; onClose: (source: string) => void }) =>
        visible ? <button data-testid="accept-terms" onClick={() => onClose('tos_accepted')} /> : null,
}))
jest.mock('@/components/Kyc/BridgeTermsCard', () => ({ BridgeTermsCard: () => null }))
jest.mock('@/hooks/useBridgeProviderId', () => ({ useBridgeProviderId: () => 'bridge' }))
jest.mock('@/hooks/useOptionalQueryClient', () => ({ useOptionalQueryClient: () => undefined }))
jest.mock('@/features/deposit-accounts/useDepositAccounts', () => ({ DEPOSIT_ACCOUNTS_QUERY_KEY: ['accounts'] }))
jest.mock('@/features/paperwork-verification/analytics', () => ({ useKycControl: () => ({ track: jest.fn() }) }))

let mockShowWrapper = false
jest.mock('@/hooks/useMultiPhaseKycFlow', () => ({
    useMultiPhaseKycFlow: () => ({
        isLoading: false,
        showWrapper: mockShowWrapper,
        handleSelfHealResubmit: jest.fn(),
    }),
    resolveBridgeTosClose: async (fetchUser: () => Promise<unknown>) => {
        await fetchUser()
        return 'accepted'
    },
}))

jest.mock('@/hooks/useWaitingOnProviderModal', () => ({
    useWaitingOnProviderModal: () => ({ open: jest.fn(), isOpen: false }),
}))

// IMPORTANT: render-stable singletons, like the real hooks (their returns are
// useCallback-stable) — unstable mocks would recompute the old memoized submit
// handler and hide the frozen-closure regression.
const stableUpliftFunnel = { trackStarted: jest.fn(), trackCompleted: jest.fn(), reset: jest.fn() }
jest.mock('@/hooks/useEeaUpliftFunnel', () => ({
    useEeaUpliftFunnel: () => stableUpliftFunnel,
}))

const mockFetchUser = jest.fn()
// the saved accounts a `?account=` id is looked up in; null is a user still loading
let mockAccounts: Array<{ id: string; type: string }> | null = []
// 'restored': only the profile saved on the device (no bank accounts); 'failed': /users/me failed
let mockProfileRead: 'live' | 'restored' | 'failed' = 'live'
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({
        isUserConfirmed: mockAccounts !== null && mockProfileRead !== 'restored',
        isUserLive: mockAccounts !== null && mockProfileRead === 'live',
        user: mockAccounts && { user: { bridgeCustomerId: 'cust-1', userId: 'u1' }, accounts: mockAccounts },
        fetchUser: mockFetchUser,
    }),
}))

// where a signed user op stands on chain, as the double-send recovery reads it
const mockReadUserOpOutcome = jest.fn()
jest.mock('@/utils/userop-outcome', () => ({
    readUserOpOutcome: (...args: unknown[]) => mockReadUserOpOutcome(...args),
}))
// the OFFRAMP intent the recovery reads
const mockApiFetch = jest.fn()
jest.mock('@/utils/api-fetch', () => ({ apiFetch: (...args: unknown[]) => mockApiFetch(...args) }))

const mockCreateOfframp = jest.fn()
const mockConfirmOfframp = jest.fn()
jest.mock('@/app/actions/offramp', () => ({
    createOfframp: (...args: unknown[]) => mockCreateOfframp(...args),
    confirmOfframp: (...args: unknown[]) => mockConfirmOfframp(...args),
}))

// mutable gate + balance: the stale-closure regression flips these mid-test.
// gateFor is a fresh function each render, so the hook's gate memo recomputes.
let mockGateKind: string = 'ready'
// another bank account of the user, which the unscoped deposit gate reads
let mockDepositGateKind: string = 'ready'
// react-query tells its readers of a new profile in a later task, and they render at once
let mockProfileVersion = 0
const mockProfileReaders = new Set<() => void>()
const refreshProfile = (gate: string) => async () => {
    mockGateKind = gate
    mockProfileVersion += 1
    setTimeout(() => mockProfileReaders.forEach((tell) => tell()), 0)
}
let mockAdvisory: { effectiveDate: string; actionKey: string; requirementKey?: string } | undefined
let mockInformationRequestId: string | undefined
let mockCapabilitiesBankRequest:
    | {
          id: string
          provider: 'bridge'
          state: 'open'
          deadline: string | null
          onExpiry: 'pause_account'
          itemCount: number
      }
    | undefined
jest.mock('@/hooks/useCapabilities', () => ({
    useCapabilities: () => {
        jest.requireActual('react').useSyncExternalStore(
            (tell: () => void) => {
                mockProfileReaders.add(tell)
                return () => mockProfileReaders.delete(tell)
            },
            () => mockProfileVersion
        )
        // the render's own gate: a callback of an older render keeps the older one
        const kind = mockGateKind
        return {
            capabilities: mockCapabilitiesBankRequest
                ? { features: { bank: { state: 'on', accounts: {}, informationRequest: mockCapabilitiesBankRequest } } }
                : undefined,
            gateFor: (feature: string) => ({
                kind: feature === 'deposit' ? mockDepositGateKind : kind,
                advisory: mockAdvisory,
                ...(mockInformationRequestId ? { informationRequestId: mockInformationRequestId } : {}),
            }),
        }
    },
}))

const mockSendMoney = jest.fn()
let mockBalance: bigint | undefined = 100n * 10n ** 6n // 100 USDC
jest.mock('@/hooks/wallet/useWallet', () => ({
    useWallet: () => ({ address: '0xuser', sendMoney: mockSendMoney, spendableBalance: mockBalance }),
}))

const mockSetError = jest.fn()
const mockSetSelectedBankAccount = jest.fn()
const mockSetRefusedBankAccount = jest.fn()
const mockSetSelectedMethod = jest.fn()
let mockSelectedMethod: { type: string } | null = { type: 'bridge' }
const bankAccount = { id: 'acct-1', bridgeAccountId: 'ext-1' }
// mutable: the context-loss recovery cases simulate a refresh that remounted
// the withdraw-scoped provider without a selected account
let mockBankAccount: typeof bankAccount | null = bankAccount
// mutable: the refused-amount case reads back the error the flow set
let mockFlowError = { showError: false, errorMessage: '' }
jest.mock('@/features/withdraw/WithdrawFlowContext', () => ({
    useWithdrawFlow: () => ({
        selectedBankAccount: mockBankAccount,
        error: mockFlowError,
        setError: mockSetError,
        setSelectedBankAccount: mockSetSelectedBankAccount,
        setRefusedBankAccount: mockSetRefusedBankAccount,
        selectedMethod: mockSelectedMethod,
        setSelectedMethod: mockSetSelectedMethod,
    }),
}))

import posthog from 'posthog-js'
import { BridgeTosStep } from '@/components/Kyc/BridgeTosStep'
import { useBridgeOfframpFlow } from '../useBridgeOfframpFlow'
import { useWithdrawAmount } from '../useWithdrawAmount'
import { SpendRecoveryAbortedError } from '@/hooks/wallet/signSpendRetry'
import { markSpendMayHaveBroadcast } from '@/hooks/wallet/spendBroadcast'

// ---------- helpers ----------

const renderFlow = (searchParams: Record<string, string>) =>
    renderHook(() => useBridgeOfframpFlow(), {
        wrapper: ({ children }: { children: React.ReactNode }) => (
            <NuqsTestingAdapter searchParams={searchParams}>{children}</NuqsTestingAdapter>
        ),
    })

const armHappyOfframp = () => {
    mockCreateOfframp.mockResolvedValue({
        data: { depositInstructions: { toAddress: '0xdead' }, transferId: 'tr-1', intentId: 'offramp-intent-1' },
    })
    mockSendMoney.mockResolvedValue({ receipt: null, userOpHash: undefined, txHash: '0xtx' })
    mockConfirmOfframp.mockResolvedValue({})
}

beforeEach(() => {
    jest.clearAllMocks()
    mockSelectedMethod = { type: 'bridge' }
    mockSetError.mockReset()
    mockFlowError = { showError: false, errorMessage: '' }
    window.localStorage.clear()
    window.sessionStorage.clear()
    mockReadUserOpOutcome.mockReset().mockResolvedValue('unknown')
    mockApiFetch.mockReset().mockResolvedValue({
        ok: true,
        json: async () => ({ extraData: { intentStatus: 'PENDING' } }),
    })
    mockGateKind = 'ready'
    mockDepositGateKind = 'ready'
    mockFetchUser.mockReset()
    mockAdvisory = undefined
    mockBalance = 100n * 10n ** 6n
    mockCountryId = 'US'
    mockOfframpConfig = { currency: 'usd', paymentRail: 'ach' }
    mockLimitUsd = Infinity
    mockSpeedOptions = DEFAULT_SPEEDS
    mockSpeedsReady = true
    mockPointsCalls.length = 0
    mockBankAccount = bankAccount
    mockAccounts = []
    mockProfileRead = 'live'
    mockIsBankFromSend = false
    mockQuote = null
    mockQuoteError = false
    mockQuoteCalls.length = 0
    mockShowWrapper = false
})

// ---------- tests ----------

describe('useBridgeOfframpFlow — KYC modal', () => {
    it('closes when the SDK opens', async () => {
        mockGateKind = 'needs-identity'
        const view = renderFlow({ amount: '50', step: 'review' })
        await act(async () => {
            view.result.current.handleCreateAndInitiateOfframp()
        })
        expect(view.result.current.showKycModal).toBe(true)

        mockShowWrapper = true
        view.rerender()
        expect(view.result.current.showKycModal).toBe(false)
    })

    // the KYC modal could only offer support for a missing email
    it('a missing email opens the email sheet, not the KYC modal', async () => {
        mockGateKind = 'provide-email'
        const view = renderFlow({ amount: '50', step: 'review' })
        await act(async () => {
            view.result.current.handleCreateAndInitiateOfframp()
        })
        expect(view.result.current.showProvideEmail).toBe(true)
        expect(view.result.current.showKycModal).toBe(false)
    })
})

describe('useBridgeOfframpFlow — submit path (Chip review round 4)', () => {
    it('runs create → send → confirm with the normalized URL amount', async () => {
        armHappyOfframp()
        const view = renderFlow({ amount: '50', step: 'review' })

        await act(async () => {
            view.result.current.handleCreateAndInitiateOfframp()
        })

        expect(mockCreateOfframp).toHaveBeenCalledWith(expect.objectContaining({ amount: '50' }))
        // the offramp intent goes along, so a card-balance funding shows as one withdrawal
        expect(mockSendMoney).toHaveBeenCalledWith('0xdead', '50', {
            kind: 'FIAT_OFFRAMP',
            fundsIntentId: 'offramp-intent-1',
            onBroadcast: expect.any(Function),
        })
        expect(mockConfirmOfframp).toHaveBeenCalledWith('tr-1', '0xtx')
        await waitFor(() => expect(view.result.current.step).toBe('success'))
        expect(view.result.current.payoutCompleted).toBe(false)
        expect(view.result.current.bankIntentId).toBe('offramp-intent-1')
        expect(mockApiFetch).not.toHaveBeenCalled()
    })

    it('a future-dated verification request never holds the withdrawal: the deadline is exposed for the notice and the offramp runs', async () => {
        armHappyOfframp()
        const dueSoon = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
        mockAdvisory = { effectiveDate: dueSoon, actionKey: 'sumsub:eea_uplift', requirementKey: 'nationalities' }
        const view = renderFlow({ amount: '50', step: 'review' })

        expect(view.result.current.advisoryDeadline).toBe(dueSoon)
        await act(async () => {
            view.result.current.handleCreateAndInitiateOfframp()
        })

        expect(mockCreateOfframp).toHaveBeenCalledWith(expect.objectContaining({ amount: '50' }))
        expect(mockConfirmOfframp).toHaveBeenCalledWith('tr-1', '0xtx')
        expect(stableUpliftFunnel.trackStarted).not.toHaveBeenCalled()
    })

    it('a request due outside the heads-up window shows no notice', () => {
        mockAdvisory = {
            effectiveDate: '2099-10-01',
            actionKey: 'sumsub:government_id',
            requirementKey: 'government_id_expired',
        }
        const view = renderFlow({ amount: '50', step: 'review' })
        expect(view.result.current.advisoryDeadline).toBeUndefined()
    })

    it('a click after the gate and balance resolve runs the offramp (regression: memoized handler froze the loading gate)', async () => {
        armHappyOfframp()
        mockGateKind = 'loading'
        mockBalance = undefined
        const view = renderFlow({ amount: '50', step: 'review' })

        // first render: capabilities + balance still loading — the click no-ops
        expect(view.result.current.isSubmitReady).toBe(false)
        await act(async () => {
            view.result.current.handleCreateAndInitiateOfframp()
        })
        expect(mockCreateOfframp).not.toHaveBeenCalled()

        // capabilities + balance land; the SAME mounted hook must now proceed
        mockGateKind = 'ready'
        mockBalance = 100n * 10n ** 6n
        view.rerender()
        expect(view.result.current.isSubmitReady).toBe(true)

        await act(async () => {
            view.result.current.handleCreateAndInitiateOfframp()
        })
        expect(mockCreateOfframp).toHaveBeenCalledWith(expect.objectContaining({ amount: '50' }))
        expect(mockConfirmOfframp).toHaveBeenCalledWith('tr-1', '0xtx')
    })

    it('a tampered over-balance ?amount= never reaches createOfframp or sendMoney', async () => {
        const view = renderFlow({ amount: '150', step: 'review' })

        await act(async () => {
            view.result.current.handleCreateAndInitiateOfframp()
        })

        expect(mockCreateOfframp).not.toHaveBeenCalled()
        expect(mockSendMoney).not.toHaveBeenCalled()
        expect(mockSetError).toHaveBeenCalledWith({
            showError: true,
            errorMessage: 'errors.notEnoughBalanceAddFunds',
        })
    })

    it('a below-minimum ?amount= never reaches createOfframp', async () => {
        const view = renderFlow({ amount: '0.5', step: 'review' })

        await act(async () => {
            view.result.current.handleCreateAndInitiateOfframp()
        })

        expect(mockCreateOfframp).not.toHaveBeenCalled()
        expect(mockSendMoney).not.toHaveBeenCalled()
        expect(mockSetError).toHaveBeenCalledWith({
            showError: true,
            errorMessage: 'withdraw.errors.minimumWithdrawal',
        })
    })

    it('a post-completion ?amount= edit cannot forge the success amount — executedAmountUsd stays pinned (Chip round 8)', async () => {
        armHappyOfframp()
        // probe hook alongside: the amount setter drives the SAME nuqs adapter
        const view = renderHook(() => ({ flow: useBridgeOfframpFlow(), amountState: useWithdrawAmount() }), {
            wrapper: ({ children }: { children: React.ReactNode }) => (
                <NuqsTestingAdapter searchParams={{ amount: '50', step: 'review' }}>{children}</NuqsTestingAdapter>
            ),
        })

        await act(async () => {
            view.result.current.flow.handleCreateAndInitiateOfframp()
        })
        expect(view.result.current.flow.executedAmountUsd).toBe('50')

        // tamper the URL after completion
        await act(async () => {
            await view.result.current.amountState[1]('5000')
        })
        expect(view.result.current.flow.amountToWithdraw).toBe('5000')
        // the success screen renders executedAmountUsd — still the moved amount
        expect(view.result.current.flow.executedAmountUsd).toBe('50')
        // the points estimate keys off the executed amount too — never the
        // edited URL (Chip round 9)
        expect(mockPointsCalls.at(-1)?.[1]).toBe('50')
    })

    // a GBP account; the minimum converts with the quote rate (0.79 GBP ≈ 1 USD → £3 ≈ $4)
    const useGbAccount = () => {
        mockCountryId = 'GB' // real record: { id: 'GBR', iso2: 'GB' }
        mockOfframpConfig = { currency: 'gbp', paymentRail: 'faster_payments' }
        mockQuote = { rate: '0.79' }
    }

    it('GB: an amount below the converted £3 rail minimum never reaches createOfframp (Chip round 5)', async () => {
        useGbAccount()
        const view = renderFlow({ amount: '2', step: 'review' })

        await act(async () => {
            view.result.current.handleCreateAndInitiateOfframp()
        })

        expect(mockCreateOfframp).not.toHaveBeenCalled()
        expect(mockSetError).toHaveBeenCalledWith({
            showError: true,
            errorMessage: 'withdraw.errors.minimumWithdrawal',
        })
        // the £3 minimum converts through the GBP quote rate, the one rate of the
        // flow — not a second rate source, and not EUR on the 'GBR' id (Chip round 6)
        expect(mockQuoteCalls.at(-1)).toMatchObject({ currency: 'gbp', destinationAmount: undefined })
    })

    it('GB: an amount above the converted minimum proceeds', async () => {
        armHappyOfframp()
        useGbAccount()
        const view = renderFlow({ amount: '5', step: 'review' })

        await act(async () => {
            view.result.current.handleCreateAndInitiateOfframp()
        })

        // $5 to a GBP account goes out in cents, the figure its quote priced
        expect(mockCreateOfframp).toHaveBeenCalledWith(expect.objectContaining({ amount: '5.00' }))
    })

    it('GB: while the FX rate behind the minimum loads, submit is not ready and the click no-ops', async () => {
        armHappyOfframp()
        useGbAccount()
        mockQuote = null
        const view = renderFlow({ amount: '50', step: 'review' })

        expect(view.result.current.isSubmitReady).toBe(false)
        await act(async () => {
            view.result.current.handleCreateAndInitiateOfframp()
        })
        expect(mockCreateOfframp).not.toHaveBeenCalled()
    })

    it('a malformed ?amount= never reaches createOfframp', async () => {
        const view = renderFlow({ amount: 'abc', step: 'review' })

        await act(async () => {
            view.result.current.handleCreateAndInitiateOfframp()
        })

        expect(mockCreateOfframp).not.toHaveBeenCalled()
        expect(mockSendMoney).not.toHaveBeenCalled()
        expect(mockSetError).toHaveBeenCalledWith({
            showError: true,
            errorMessage: 'withdraw.errors.invalidAmount',
        })
    })
})

// A refresh on the review page remounts the withdraw-scoped provider without
// the selected account. The URL is the sole durable amount store — the
// recovery redirect must carry ?amount= forward, or the user re-enters the
// amount they already typed (Chip round 10).
/**
 * The spend engine checks the card controller before it prepares or signs
 * anything, and that check can end the attempt: the user dismissed the
 * re-approval prompt, or left the screen. No funds moved and no deposit was
 * made, so the screen must not read as a failed withdrawal.
 */
describe('useBridgeOfframpFlow — card re-approval cancelled before the money leg', () => {
    it('confirms nothing, shows no error and reports no failure', async () => {
        mockCreateOfframp.mockResolvedValue({
            data: { depositInstructions: { toAddress: '0xdead' }, transferId: 'tr-1' },
        })
        mockSendMoney.mockRejectedValue(new SpendRecoveryAbortedError(new Error('grant dismissed')))
        const view = renderFlow({ amount: '50', step: 'review' })

        await act(async () => {
            view.result.current.handleCreateAndInitiateOfframp()
        })

        expect(mockConfirmOfframp).not.toHaveBeenCalled()
        expect(mockSetError).not.toHaveBeenCalledWith(expect.objectContaining({ showError: true }))
        expect(posthog.capture).not.toHaveBeenCalledWith('withdraw_failed', expect.anything())
    })

    it('a real send failure still surfaces and is reported', async () => {
        mockCreateOfframp.mockResolvedValue({
            data: { depositInstructions: { toAddress: '0xdead' }, transferId: 'tr-1' },
        })
        mockSendMoney.mockRejectedValue(new Error('bundler 502'))
        const view = renderFlow({ amount: '50', step: 'review' })

        await act(async () => {
            view.result.current.handleCreateAndInitiateOfframp()
        })

        expect(mockSetError).toHaveBeenCalledWith(expect.objectContaining({ showError: true }))
        expect(posthog.capture).toHaveBeenCalledWith('withdraw_failed', expect.anything())
    })
})

describe('useBridgeOfframpFlow — one idempotency key per withdrawal (TASK-25983)', () => {
    const OP = { userOpHash: `0x${'cd'.repeat(32)}`, nonce: '1' }
    const keys = () => mockCreateOfframp.mock.calls.map(([body]) => body.idempotencyKey)
    const confirm = (view: ReturnType<typeof renderFlow>) =>
        act(async () => {
            view.result.current.handleCreateAndInitiateOfframp()
        })

    it.each([
        ['a dismissed passkey', new Error('NotAllowedError')],
        ['a dismissed card re-approval', new SpendRecoveryAbortedError(new Error('grant dismissed'))],
    ])('%s: the next confirm sends the same key', async (_name, failure) => {
        armHappyOfframp()
        mockSendMoney.mockRejectedValueOnce(failure)
        const view = renderFlow({ amount: '50', step: 'review' })
        await confirm(view)
        await confirm(view)

        expect(keys()).toEqual([expect.any(String), keys()[0]])
        expect(mockConfirmOfframp).toHaveBeenCalledTimes(1)
    })

    it.each([
        ['was lost', { error: 'Load failed' }],
        ['is a gateway error', { error: 'Gateway Timeout', status: 504 }],
    ])('a create whose answer %s is confirmed again with the same key', async (_name, answer) => {
        armHappyOfframp()
        mockCreateOfframp.mockResolvedValueOnce(answer)
        const view = renderFlow({ amount: '50', step: 'review' })
        await confirm(view)
        await confirm(view)

        expect(keys()).toEqual([expect.any(String), keys()[0]])
        expect(mockSendMoney).toHaveBeenCalledTimes(1)
    })

    // a reconnect or a focus reads the fee again by itself, and the first attempt's part makes it higher
    it.each([
        ['higher', [{ speed: 'ach', feeUsd: '0.25', minimumUsd: '1.00', block: null }]],
        ['unknown', UNREAD_SPEEDS],
    ])(
        'a lost answer, then a fee read that is %s: the review and the resend stay the same',
        async (_name, readAgain) => {
            armHappyOfframp()
            mockCreateOfframp.mockResolvedValueOnce({ error: 'Load failed' })
            const view = renderFlow({ destinationAmount: '50', step: 'review' })
            await confirm(view)
            const shown = view.result.current.usdSpeed!.quote
            mockSpeedOptions = readAgain
            view.rerender()
            // what the transfer will charge stays on screen
            expect(view.result.current.usdSpeed!.quote).toEqual(shown)
            expect(view.result.current.isSubmitReady).toBe(true)
            await confirm(view)

            expect(mockCreateOfframp).toHaveBeenCalledTimes(2)
            expect(mockCreateOfframp.mock.calls[1][0]).toEqual(mockCreateOfframp.mock.calls[0][0])
            expect(mockConfirmOfframp).toHaveBeenCalledTimes(1)
        }
    )

    it.each([
        ['the typed sum fits and only the fee is missing', 100n * 10n ** 6n, true],
        ['the typed sum itself is above the balance', 40n * 10n ** 6n, false],
    ])('%s', async (_name, balance, onlyFee) => {
        mockBalance = balance
        mockSpeedOptions = [{ speed: 'ach', feeUsd: '0.25', minimumUsd: '1.00', block: null }]
        const view = renderFlow({ destinationAmount: balance === 40n * 10n ** 6n ? '50' : '100', step: 'review' })
        await waitFor(() => expect(view.result.current.balanceErrorMessage).toBe('errors.notEnoughBalanceAddFunds'))
        expect(view.result.current.isOnlyFeeShort).toBe(onlyFee)
    })

    // TASK-26348: each of these used to make a second transfer, at whatever fee or rate was read since
    describe('the same confirm is the same request, total, speed and fee', () => {
        const wire = { destinationAmount: '50', step: 'review', speed: 'wire' }
        const expectSameRequest = (keptAmount: string) => {
            expect(mockCreateOfframp).toHaveBeenCalledTimes(2)
            expect(mockCreateOfframp.mock.calls[1][0]).toEqual(mockCreateOfframp.mock.calls[0][0])
            expect(mockSendMoney).toHaveBeenLastCalledWith('0xdead', keptAmount, expect.anything())
        }

        it.each([
            ['502 from the gateway', { error: 'Bad Gateway', status: 502 }],
            ['504 from the gateway', { error: 'Gateway Timeout', status: 504 }],
            ['5xx with a code of ours', { error: 'Try later', code: 'PROVIDER_UNAVAILABLE', status: 502 }],
        ])('after a %s, with a new fee read meanwhile', async (_name, answer) => {
            armHappyOfframp()
            mockCreateOfframp.mockResolvedValueOnce(answer)
            const view = renderFlow(wire)
            await confirm(view)
            mockSpeedOptions = [{ speed: 'wire', feeUsd: '25.00', minimumUsd: '26.00', block: null }]
            view.rerender()
            await confirm(view)
            expectSameRequest('70')
        })

        it('after a reload, with the reference and the speed that were sent', async () => {
            armHappyOfframp()
            mockCreateOfframp.mockResolvedValueOnce({ error: 'Load failed' })
            const before = renderFlow(wire)
            act(() => before.result.current.setReference('Invoice 7'))
            await confirm(before)
            before.unmount()

            mockSpeedOptions = [{ speed: 'ach', feeUsd: '0.25', minimumUsd: '1.00', block: null }]
            const view = renderFlow({ destinationAmount: '50', step: 'review' })
            expect(view.result.current).toMatchObject({ reference: 'Invoice 7', amountToWithdraw: '70' })
            expect(view.result.current.usdSpeed!.selected).toBe('wire')
            await confirm(view)
            expectSameRequest('70')
        })

        it('and after a reload, a refusal for a new fee keeps the reference in the form', async () => {
            armHappyOfframp()
            mockCreateOfframp.mockResolvedValueOnce({ error: 'Load failed' })
            const before = renderFlow(wire)
            act(() => before.result.current.setReference('Rent 7'))
            await confirm(before)
            before.unmount()

            const staleFee = { feeUsd: '25.00', bankReceivesUsd: '50.00', totalUsd: '75.00' }
            mockCreateOfframp.mockResolvedValueOnce({ error: 'x', code: 'FEE_QUOTE_STALE', status: 409, staleFee })
            const view = renderFlow(wire)
            await confirm(view)
            expect(view.result.current.reference).toBe('Rent 7')
            mockSpeedOptions = [{ speed: 'wire', feeUsd: '25.00', minimumUsd: '26.00', block: null }]
            view.rerender()
            await confirm(view)
            expect(mockCreateOfframp.mock.calls[2][0]).toMatchObject({
                quotedFeeUsd: '25.00',
                destination: { wireMessage: 'Rent 7' },
            })
            expect(keys()[2]).not.toBe(keys()[1])
        })

        it('after a dismissed passkey and a fee that can no longer be read', async () => {
            armHappyOfframp()
            mockSendMoney.mockRejectedValueOnce(new Error('NotAllowedError'))
            const view = renderFlow(wire)
            await confirm(view)
            mockSpeedOptions = UNREAD_SPEEDS
            view.rerender()
            expect(view.result.current.retryQuote).toBeUndefined()
            await confirm(view)
            expectSameRequest('70')
        })

        it('in euros too: the rate moved, the confirmed price stands', async () => {
            armHappyOfframp()
            mockOfframpConfig = { currency: 'eur', paymentRail: 'sepa' }
            mockQuote = { rate: '0.91', sourceAmount: '54.95', destinationAmount: '50' }
            mockCreateOfframp.mockResolvedValueOnce({ error: 'Load failed' })
            const view = renderFlow({ destinationAmount: '50', step: 'review' })
            await confirm(view)
            mockQuote = { rate: '0.90', sourceAmount: '55.56', destinationAmount: '50' }
            view.rerender()
            expect(view.result.current.amountToWithdraw).toBe('54.95')
            await confirm(view)
            expectSameRequest('54.95')
        })

        it('until it is five minutes old: then the review shows the price of now', async () => {
            jest.useFakeTimers()
            try {
                armHappyOfframp()
                mockCreateOfframp.mockResolvedValueOnce({ error: 'Load failed' })
                const view = renderFlow(wire)
                await confirm(view)
                mockSpeedOptions = [{ speed: 'wire', feeUsd: '25.00', minimumUsd: '26.00', block: null }]
                act(() => void jest.advanceTimersByTime(5 * 60_000 + 1))
                expect(view.result.current.amountToWithdraw).toBe('75.00')
                await confirm(view)
                expect(keys()[1]).not.toBe(keys()[0])
                expect(mockCreateOfframp.mock.calls[1][0]).toMatchObject({ amount: '75', quotedFeeUsd: '25.00' })
            } finally {
                jest.useRealTimers()
            }
        })

        it('not for another amount, another account, or a finished withdrawal', async () => {
            armHappyOfframp()
            mockCreateOfframp.mockResolvedValueOnce({ error: 'Load failed' })
            const first = renderFlow(wire)
            await confirm(first)
            first.unmount()

            // the same number as a total is another amount
            const total = renderFlow({ amount: '50', step: 'review', speed: 'wire' })
            expect(total.result.current.amountToWithdraw).toBe('50')
            total.unmount()
            mockBankAccount = { id: 'acct-2', bridgeAccountId: 'ext-2' }
            const other = renderFlow(wire)
            await confirm(other)
            other.unmount()
            mockBankAccount = bankAccount
            const again = renderFlow(wire)
            await confirm(again)

            expect(new Set(keys()).size).toBe(3)
            expect(window.sessionStorage.length).toBe(0)
        })
    })

    // a failed fee read leaves only standard ACH, whatever speed the link asks for
    it.each([
        ['ACH went out while the wire could not be read', ['ach'], ['ach', 'wire'], 'ach'],
        ['the wire went out and the next read failed', ['ach', 'wire'], ['ach'], 'wire'],
    ])('a lost answer, when %s: the resend keeps the speed', async (_name, before, readAgain, sent) => {
        const all = [
            { speed: 'ach', feeUsd: '0.00', minimumUsd: '1.00', block: null },
            { speed: 'wire', feeUsd: '20.00', minimumUsd: '21.00', block: null },
        ]
        armHappyOfframp()
        mockCreateOfframp.mockResolvedValueOnce({ error: 'Load failed' })
        mockSpeedOptions = all.filter((option) => before.includes(option.speed))
        const view = renderFlow({ amount: '50', step: 'review', speed: 'wire' })
        await confirm(view)
        mockSpeedOptions = all.filter((option) => readAgain.includes(option.speed))
        view.rerender()
        expect(view.result.current.usdSpeed!.selected).toBe(sent)
        await confirm(view)

        expect(mockCreateOfframp).toHaveBeenCalledTimes(2)
        expect(mockCreateOfframp.mock.calls[1][0]).toEqual(mockCreateOfframp.mock.calls[0][0])
    })

    it('a changed fee keeps the speed that was sent, when the next read brings the wire back', async () => {
        const ach = { speed: 'ach', feeUsd: '0.25', minimumUsd: '1.00', block: null }
        armHappyOfframp()
        mockCreateOfframp.mockResolvedValueOnce({
            error: 'stale',
            code: 'FEE_QUOTE_STALE',
            status: 409,
            staleFee: { feeUsd: '0.25', bankReceivesUsd: '49.75', totalUsd: '50.00' },
        })
        mockSpeedOptions = [{ speed: 'ach', feeUsd: '0.00', minimumUsd: '1.00', block: null }]
        const view = renderFlow({ amount: '50', step: 'review', speed: 'wire' })
        await confirm(view)
        mockSpeedOptions = [ach, { speed: 'wire', feeUsd: '20.25', minimumUsd: '21.00', block: null }]
        view.rerender()

        expect(view.result.current.usdSpeed).toMatchObject({
            selected: 'ach',
            quote: expect.objectContaining({ feeUsd: '0.25' }),
        })
    })

    describe('the terms step resumes the tap', () => {
        const sameDay = (feeUsd: string) => [{ speed: 'ach_same_day', feeUsd, minimumUsd: '1.00', block: null }]
        const resume = (view: ReturnType<typeof renderFlow>) => act(async () => view.result.current.resumeAfterTos())
        const tapAt = async (feeUsd: string) => {
            armHappyOfframp()
            mockGateKind = 'accept-tos'
            mockSpeedOptions = sameDay(feeUsd)
            const view = renderFlow({ amount: '50', step: 'review', speed: 'ach_same_day' })
            await confirm(view)
            return view
        }
        const read = (view: ReturnType<typeof renderFlow>, gate: string, feeUsd: string) => {
            mockGateKind = gate
            mockSpeedOptions = sameDay(feeUsd)
            view.rerender()
        }

        it.each([
            ['0.00', '5.00'],
            ['5.00', '0.00'],
        ])('a fee that went from $%s to $%s behind it needs a new tap', async (shown, now) => {
            const view = await tapAt(shown)
            read(view, 'ready', now)
            await resume(view)
            expect(mockCreateOfframp).not.toHaveBeenCalled()
            expect(mockSetError).toHaveBeenLastCalledWith({
                showError: true,
                errorMessage: 'withdraw.reviewUpdatedQuote',
            })
            expect(view.result.current.isFeeChange).toBe(true)

            await confirm(view)
            expect(mockCreateOfframp).toHaveBeenCalledTimes(1)
            expect(mockCreateOfframp.mock.calls[0][0]).toMatchObject({ quotedFeeUsd: now })
        })

        it('the notice stays when same day no longer covers its new fee and standard ACH takes over', async () => {
            const view = await tapAt('0.00')
            mockGateKind = 'ready'
            mockSpeedOptions = [
                { speed: 'ach', feeUsd: '0.15', minimumUsd: '1.00', block: null },
                { ...sameDay('5.15')[0], block: 'belowMinimum' },
            ]
            view.rerender()
            await resume(view)
            expect(view.result.current.usdSpeed).toMatchObject({ selected: 'ach' })
            expect(view.result.current.isFeeChange).toBe(true)
            expect(mockSetError).toHaveBeenLastCalledWith({
                showError: true,
                errorMessage: 'withdraw.reviewUpdatedQuote',
            })
        })

        it.each(['5.00', '0.00'])(
            'a fee of $%s that is unknown now needs a new tap, and is not called $0',
            async (shown) => {
                const view = await tapAt(shown)
                mockGateKind = 'ready'
                mockSpeedOptions = [{ ...sameDay(shown)[0], feeUsd: null }]
                view.rerender()
                await resume(view)
                expect(mockCreateOfframp).not.toHaveBeenCalled()
                expect(mockSetError).toHaveBeenLastCalledWith({
                    showError: true,
                    errorMessage: 'withdraw.reviewUpdatedQuote',
                })
            }
        )

        it.each([
            ['2234.39', false],
            ['2233.39', true],
        ])('€2,000 confirmed at $2,233.39 and at $%s after it: goes out without a new tap is %s', async (now, goes) => {
            armHappyOfframp()
            mockOfframpConfig = { currency: 'eur', paymentRail: 'sepa' }
            mockBalance = 3000n * 10n ** 6n
            mockQuote = { rate: '0.8955', sourceAmount: '2233.39' }
            mockGateKind = 'accept-tos'
            const view = renderFlow({ destinationAmount: '2000', step: 'review' })
            await confirm(view)
            mockGateKind = 'ready'
            mockQuote = { rate: '0.8951', sourceAmount: now }
            view.rerender()
            await resume(view)
            expect(mockSendMoney).toHaveBeenCalledTimes(goes ? 1 : 0)
            if (goes) return

            expect(mockCreateOfframp).not.toHaveBeenCalled()
            expect(view.result.current.isFeeChange).toBe(true)
            expect(mockSetError).toHaveBeenLastCalledWith({
                showError: true,
                errorMessage: 'withdraw.reviewUpdatedQuote',
            })
            await confirm(view)
            expect(mockCreateOfframp.mock.calls[0][0]).toMatchObject({ amount: now })
        })

        it.each([
            ['89.00', false],
            ['90.00', true],
        ])(
            '$100 that paid €90 at the tap and pays €%s after it: goes out without a new tap is %s',
            async (now, goes) => {
                armHappyOfframp()
                mockOfframpConfig = { currency: 'eur', paymentRail: 'sepa' }
                mockBalance = 3000n * 10n ** 6n
                mockQuote = { rate: '0.90', sourceAmount: '100.00', destinationAmount: '90.00' }
                mockGateKind = 'accept-tos'
                const view = renderFlow({ amount: '100', step: 'review' })
                await confirm(view)
                mockGateKind = 'ready'
                mockQuote = { rate: '0.90', sourceAmount: '100.00', destinationAmount: now }
                view.rerender()
                await resume(view)
                expect(mockCreateOfframp).toHaveBeenCalledTimes(goes ? 1 : 0)
                expect(view.result.current.isFeeChange).toBe(!goes)
            }
        )

        it('compares with the last tap, not with one whose terms step was dismissed', async () => {
            const view = await tapAt('5.00')
            read(view, 'accept-tos', '0.00')
            await confirm(view)
            read(view, 'ready', '5.00')
            await resume(view)
            expect(mockCreateOfframp).not.toHaveBeenCalled()
        })

        it('and creates the transfer when the fee is the one that was shown', async () => {
            const view = await tapAt('5.00')
            read(view, 'ready', '5.00')
            await resume(view)
            expect(mockCreateOfframp).toHaveBeenCalledTimes(1)
        })
    })

    describe('the bank terms of the account', () => {
        const Review = () => {
            const flow = useBridgeOfframpFlow()
            return (
                <>
                    <button data-testid="confirm" onClick={flow.handleCreateAndInitiateOfframp} />
                    {/* as BridgeBankWithdrawView wires it */}
                    <BridgeTosStep
                        visible={flow.showBridgeTos}
                        onComplete={() => {
                            flow.hideTos()
                            flow.resumeAfterTos()
                        }}
                        onSkip={flow.hideTos}
                    />
                </>
            )
        }
        const acceptTerms = async (gateAfter: string) => {
            armHappyOfframp()
            mockGateKind = 'accept-tos'
            render(
                <NuqsTestingAdapter searchParams={{ amount: '50', step: 'review' }}>
                    <Review />
                </NuqsTestingAdapter>
            )
            fireEvent.click(screen.getByTestId('confirm'))
            fireEvent.click(screen.getByRole('button', { name: 'common.continue' }))
            const accept = await screen.findByTestId('accept-terms')
            mockFetchUser.mockImplementation(refreshProfile(gateAfter))
            fireEvent.click(accept)
        }
        const termsStep = () => screen.queryByText('kyc.bridgeTos.title')

        it('open on Confirm, also while another bank account of the user works', async () => {
            mockGateKind = 'accept-tos'
            const view = renderFlow({ amount: '50', step: 'review' })
            await confirm(view)
            expect(view.result.current.showBridgeTos).toBe(true)
        })

        // 'accept-tos' for the deposit gate: the old profile must not open the step a second time
        it.each(['ready', 'accept-tos'])(
            'accepted once, continue the withdrawal by themselves (deposit gate: %s)',
            async (depositGate) => {
                mockDepositGateKind = depositGate
                await acceptTerms('ready')
                await waitFor(() => expect(mockConfirmOfframp).toHaveBeenCalledWith('tr-1', '0xtx'))
                expect(mockCreateOfframp).toHaveBeenCalledTimes(1)
                await waitFor(() => expect(termsStep()).toBeNull())
            }
        )

        it('go back to the review when the account still asks for them, and open again only on a tap', async () => {
            mockDepositGateKind = 'accept-tos'
            await acceptTerms('accept-tos')
            await waitFor(() => expect(termsStep()).toBeNull())
            await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))))
            expect(termsStep()).toBeNull()
            expect(mockCreateOfframp).not.toHaveBeenCalled()

            fireEvent.click(screen.getByTestId('confirm'))
            expect(termsStep()).toBeInTheDocument()
        })
    })

    it('the speed on the review stays the one being signed, when the fees come back meanwhile', async () => {
        const ach = { speed: 'ach', feeUsd: '0.00', minimumUsd: '1.00', block: null }
        const wire = { speed: 'wire', feeUsd: '20.00', minimumUsd: '21.00', block: null }
        armHappyOfframp()
        let dismiss: (error: Error) => void = () => {}
        mockSendMoney.mockImplementationOnce(() => new Promise((_resolve, reject) => (dismiss = reject)))
        mockSpeedOptions = [ach]
        const view = renderFlow({ amount: '50', step: 'review', speed: 'wire' })
        await confirm(view)
        mockSpeedOptions = [ach, wire]
        view.rerender()

        expect(mockSendMoney).toHaveBeenCalledTimes(1)
        expect(view.result.current.usdSpeed!.selected).toBe('ach')

        // a dismissed passkey, then the same transfer again
        await act(async () => dismiss(new Error('NotAllowedError')))
        await confirm(view)
        expect(keys()).toEqual([expect.any(String), keys()[0]])
    })

    it('a refused wire lets the ACH go out when the wire is no longer offered for the amount', async () => {
        const ach = { speed: 'ach', feeUsd: '0.00', minimumUsd: '1.00', block: null }
        const wire = { speed: 'wire', feeUsd: '20.00', minimumUsd: '21.00', block: null }
        armHappyOfframp()
        mockCreateOfframp.mockResolvedValueOnce({ error: 'Low.', code: 'BANK_PAYOUT_AMOUNT_REFUSED', status: 422 })
        mockSpeedOptions = [ach, wire]
        const view = renderFlow({ amount: '21', step: 'review', speed: 'wire' })
        await confirm(view)
        mockSpeedOptions = [ach, { ...wire, block: 'belowMinimum' }]
        view.rerender()

        expect(view.result.current.usdSpeed!.selected).toBe('ach')
        expect(view.result.current.onChangeAmount).toBeUndefined()
        expect(mockSetError).toHaveBeenLastCalledWith({ showError: false, errorMessage: '' })
    })

    it('after a lost answer, tapping the speed that the link asks for is a new choice', async () => {
        armHappyOfframp()
        mockCreateOfframp.mockResolvedValueOnce({ error: 'Load failed' })
        mockSpeedOptions = [{ speed: 'ach', feeUsd: '0.00', minimumUsd: '1.00', block: null }]
        const view = renderFlow({ amount: '50', step: 'review', speed: 'wire' })
        await confirm(view)
        mockSpeedOptions = [...mockSpeedOptions, { speed: 'wire', feeUsd: '20.00', minimumUsd: '21.00', block: null }]
        view.rerender()
        act(() => view.result.current.usdSpeed!.onSelect('wire'))

        expect(view.result.current.usdSpeed!.selected).toBe('wire')
    })

    it('after a lost answer, another speed shows and sends its own fee', async () => {
        armHappyOfframp()
        mockCreateOfframp.mockResolvedValueOnce({ error: 'Load failed' })
        const view = renderFlow({ amount: '50', step: 'review' })
        await confirm(view)
        mockSpeedOptions = [
            { speed: 'ach', feeUsd: '0.25', minimumUsd: '1.00', block: null },
            { speed: 'wire', feeUsd: '20.25', minimumUsd: '21.00', block: null },
        ]
        view.rerender()
        act(() => view.result.current.usdSpeed!.onSelect('wire'))
        await confirm(view)

        expect(mockCreateOfframp.mock.calls[1][0]).toMatchObject({ quotedFeeUsd: '20.25' })
        expect(keys()[1]).not.toBe(keys()[0])
    })

    // the first attempt holds its part of the free month: a fee read now is too high, and changes the key
    it.each([
        ['lost its answer', { error: 'Load failed' }, 0],
        ['is still running', { error: 'wait', code: 'IDEMPOTENCY_KEY_IN_PROGRESS', status: 409 }, 0],
        ['got a gateway error', { error: 'Gateway Timeout', status: 504 }, 0],
        ['was refused', { error: 'Invalid amount.', status: 400 }, 1],
    ])('a create that %s reads the USD fee again only when it is over', async (_name, answer, reads) => {
        armHappyOfframp()
        mockCreateOfframp.mockResolvedValueOnce(answer)
        const view = renderFlow({ amount: '50', step: 'review' })
        await confirm(view)

        expect(mockRefreshFees).toHaveBeenCalledTimes(reads)
    })

    it('once a deposit may have left, the next confirm of the same amount is a new withdrawal', async () => {
        armHappyOfframp()
        mockReadUserOpOutcome.mockResolvedValue('not-executed')
        mockSendMoney.mockImplementationOnce(
            async (_to: string, _amount: string, opts: { onBroadcast: (b: unknown) => void }) => {
                opts.onBroadcast({ via: 'wallet', userOp: OP })
                throw new Error('rejected by the bundler')
            }
        )
        const view = renderFlow({ amount: '50', step: 'review' })
        await confirm(view)
        await confirm(view)

        expect(keys()).toHaveLength(2)
        expect(keys()[1]).not.toBe(keys()[0])
    })

    it('a request the API still works on is confirmed again with the same key', async () => {
        armHappyOfframp()
        mockCreateOfframp.mockResolvedValueOnce({ error: 'wait', code: 'IDEMPOTENCY_KEY_IN_PROGRESS', status: 409 })
        const view = renderFlow({ amount: '50', step: 'review' })
        await confirm(view)
        await confirm(view)

        expect(keys()).toEqual([expect.any(String), keys()[0]])
    })

    it.each(['IDEMPOTENCY_KEY_IN_PROGRESS', 'IDEMPOTENCY_KEY_REUSED'])(
        '%s shows our own words, never the text about a key',
        async (code) => {
            armHappyOfframp()
            mockCreateOfframp.mockResolvedValueOnce({ error: 'This idempotency key was used.', code, status: 409 })
            const view = renderFlow({ amount: '50', step: 'review' })
            await confirm(view)

            expect(mockSetError).toHaveBeenLastCalledWith({
                showError: true,
                errorMessage: 'pix.withdraw.unconfirmed',
            })
        }
    )

    it('an amount one speed cannot take can go out on another speed', async () => {
        armHappyOfframp()
        mockCreateOfframp.mockResolvedValueOnce({
            error: 'Too low.',
            code: 'BANK_PAYOUT_AMOUNT_REFUSED',
            status: 422,
        })
        const view = renderFlow({ amount: '21', step: 'review', speed: 'wire' })
        await confirm(view)
        act(() => view.result.current.usdSpeed!.onSelect('ach'))

        expect(mockSetError).toHaveBeenLastCalledWith({ showError: false, errorMessage: '' })
        expect(view.result.current.onChangeAmount).toBeUndefined()
    })

    it.each([
        ['a refusal', { error: 'Invalid amount.', status: 400 }],
        ['a used-up key', { error: 'used', code: 'IDEMPOTENCY_KEY_REUSED', status: 409 }],
    ])('%s from the API ends the key', async (_name, answer) => {
        armHappyOfframp()
        mockCreateOfframp.mockResolvedValueOnce(answer)
        const view = renderFlow({ amount: '50', step: 'review' })
        await confirm(view)
        await confirm(view)

        expect(keys()).toHaveLength(2)
        expect(keys()[1]).not.toBe(keys()[0])
        expect(mockConfirmOfframp).toHaveBeenCalledTimes(1)
    })

    it('a changed reference or speed is a new request with a new key', async () => {
        armHappyOfframp()
        mockSendMoney.mockRejectedValue(new Error('NotAllowedError'))
        const view = renderFlow({ destinationAmount: '50', step: 'review' })
        await confirm(view)
        act(() => view.result.current.setReference('Invoice 7'))
        await confirm(view)
        act(() => view.result.current.usdSpeed!.onSelect('wire'))
        await confirm(view)

        expect(new Set(keys()).size).toBe(3)
        expect(mockCreateOfframp.mock.calls[2][0]).toMatchObject({ amount: '70', bankReceives: '50.00' })
    })
})

describe('useBridgeOfframpFlow — saved account the provider refused (TASK-23054)', () => {
    it('shows the mapped copy, refetches the saved accounts and offers to add the account again instead of Retry', async () => {
        mockCreateOfframp.mockResolvedValue({
            error: 'This bank account can no longer be used. Add it again.',
            code: 'BANK_ACCOUNT_NOT_USABLE',
            status: 409,
        })
        const view = renderFlow({ amount: '50', step: 'review' })
        expect(view.result.current.onAddBankAccountAgain).toBeUndefined()

        await act(async () => {
            view.result.current.handleCreateAndInitiateOfframp()
        })

        expect(mockSendMoney).not.toHaveBeenCalled()
        expect(mockFetchUser).toHaveBeenCalled()
        expect(mockSetError).toHaveBeenCalledWith({
            showError: true,
            errorMessage: 'This bank account can no longer be used. Add it again.',
        })

        act(() => view.result.current.onAddBankAccountAgain!())
        // clearing the account is what sends the review back to the bank form
        expect(mockSetSelectedBankAccount).toHaveBeenCalledWith(null)
        expect(view.result.current.onAddBankAccountAgain).toBeUndefined()
    })

    it('refused bank details offer to add the account again, and keep the saved account', async () => {
        mockCreateOfframp.mockResolvedValue({
            error: 'The bank details of this account were refused.',
            code: 'BANK_PAYOUT_ACCOUNT_REFUSED',
            status: 422,
        })
        const view = renderFlow({ amount: '50', step: 'review' })
        mockFetchUser.mockClear()

        await act(async () => {
            view.result.current.handleCreateAndInitiateOfframp()
        })

        expect(mockSendMoney).not.toHaveBeenCalled()
        expect(view.result.current.onAddBankAccountAgain).toBeDefined()
        expect(mockFetchUser).not.toHaveBeenCalled()
        // the bank form submits this account again instead of selecting it
        expect(mockSetRefusedBankAccount).toHaveBeenCalledWith(expect.objectContaining({ id: 'acct-1' }))
    })

    // the same amount is refused again, so Retry goes until the user changes the amount
    it('a refused amount drops Retry, not the account action, until the amount changes', async () => {
        mockCreateOfframp.mockResolvedValue({
            error: 'This amount cannot be sent to a bank.',
            code: 'BANK_PAYOUT_AMOUNT_REFUSED',
            status: 422,
        })
        mockSetError.mockImplementation((next: typeof mockFlowError) => {
            mockFlowError = next
        })
        const view = renderFlow({ amount: '50', step: 'review' })
        expect(view.result.current.onChangeAmount).toBeUndefined()

        await act(async () => {
            view.result.current.handleCreateAndInitiateOfframp()
        })
        view.rerender()

        expect(mockSendMoney).not.toHaveBeenCalled()
        expect(view.result.current.onAddBankAccountAgain).toBeUndefined()
        expect(view.result.current.onChangeAmount).toBeDefined()

        await act(async () => {
            view.result.current.setAmountUsd('40')
        })
        expect(view.result.current.onChangeAmount).toBeUndefined()
    })

    it.each<[string, Record<string, string>, string]>([
        ['USD', { amount: '50' }, '/withdraw?step=amount&amount=50&isTotal=true'],
        ['an amount typed in EUR', { destinationAmount: '45' }, '/withdraw?step=amount&destinationAmount=45'],
        [
            'USD typed for a EUR account',
            { amount: '50', currency: 'eur' },
            '/withdraw?step=amount&amount=50&amountCurrency=usd',
        ],
    ])('changing a refused amount opens the amount step, account kept: %s', async (_, params, url) => {
        const { currency, ...search } = params
        if (currency || search.destinationAmount) {
            mockOfframpConfig = { currency: 'eur', paymentRail: 'sepa' }
            mockQuote = { rate: '0.9', sourceAmount: '50.00' }
        }
        mockCreateOfframp.mockResolvedValue({
            error: 'This amount cannot be sent to a bank.',
            code: 'BANK_PAYOUT_AMOUNT_REFUSED',
            status: 422,
        })
        mockSetError.mockImplementation((next: typeof mockFlowError) => {
            mockFlowError = next
        })
        const view = renderFlow({ ...search, step: 'review' })
        await act(async () => {
            view.result.current.handleCreateAndInitiateOfframp()
        })
        view.rerender()

        act(() => view.result.current.onChangeAmount!())
        expect(mockRouterReplace).toHaveBeenCalledWith(url)
        expect(mockSetSelectedBankAccount).not.toHaveBeenCalled()
        expect(mockSetSelectedMethod).not.toHaveBeenCalled()

        // after a reload the amount step would fall back to the method list without a method
        mockSelectedMethod = null
        view.rerender()
        act(() => view.result.current.onChangeAmount!())
        expect(mockSetSelectedMethod).toHaveBeenCalledWith({ type: 'bridge', countryPath: 'us', title: 'To Bank' })
    })

    // "Withdraw $<balance>" changes the amount on the review alone: the amount step behind it still holds the old one
    it.each<[string, string, Record<string, string>, string]>([
        [
            'USD account',
            '/withdraw?step=amount&method=bank&amount=100',
            { amount: '100' },
            '/withdraw?step=amount&method=bank&amount=64.10&isTotal=true',
        ],
        [
            'EUR account, typed in EUR before',
            '/withdraw?step=amount&method=bank&destinationAmount=90',
            { destinationAmount: '90' },
            '/withdraw?step=amount&method=bank&amount=64.10&amountCurrency=usd',
        ],
    ])(
        'changing the refused balance offer opens that amount, not the earlier one: %s',
        async (_, earlier, typed, url) => {
            const here = () => `${window.location.pathname}${window.location.search}`
            const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 50))))
            mockIsBankFromSend = true
            if (typed.destinationAmount) {
                mockOfframpConfig = { currency: 'eur', paymentRail: 'sepa' }
                mockQuote = { rate: '0.9', sourceAmount: '64.10' }
            }
            // the browser's own history, as the router writes it
            mockRouterReplace.mockImplementation((to: string) => window.history.replaceState(null, '', to))
            window.history.pushState(null, '', '/send')
            window.history.pushState(null, '', earlier)
            window.history.pushState(null, '', '/withdraw/us/bank?step=review')
            mockCreateOfframp.mockResolvedValue({ error: 'No.', code: 'BANK_PAYOUT_AMOUNT_REFUSED', status: 422 })
            mockSetError.mockImplementation((next: typeof mockFlowError) => {
                mockFlowError = next
            })
            const searchParams = { ...typed, step: 'review' }
            let offeredAmount: string | null = null
            const view = renderHook(() => useBridgeOfframpFlow(), {
                // the review's URL keeps the offered amount across renders
                wrapper: ({ children }: { children: React.ReactNode }) => (
                    <NuqsTestingAdapter
                        searchParams={searchParams}
                        hasMemory
                        onUrlUpdate={({ searchParams }) => {
                            offeredAmount = searchParams.get('amount')
                        }}
                    >
                        {children}
                    </NuqsTestingAdapter>
                ),
            })
            await act(async () => view.result.current.setAmountUsd('64.10'))
            // The refusal belongs to the amount committed to the URL.
            await waitFor(() => expect(offeredAmount).toBe('64.10'))
            await act(async () => view.result.current.handleCreateAndInitiateOfframp())
            view.rerender()

            act(() => view.result.current.onChangeAmount!())
            await settle()
            expect(here()).toBe(url)

            // Back leaves through the pages before the review, never into the refused review
            window.history.back()
            await settle()
            expect(here()).toBe(earlier)
            window.history.back()
            await settle()
            expect(here()).toBe('/send')
            mockRouterReplace.mockReset()
        }
    )

    // Bridge refuses a third decimal; the review shows the cents that leave (TASK-22271).
    it('a USD account is sent, and shown, the amount rounded down to the cent', async () => {
        mockCreateOfframp.mockResolvedValue({
            data: { depositInstructions: { toAddress: '0xdead' }, transferId: 'tr-1' },
        })
        const view = renderFlow({ amount: '3.998', step: 'review' })
        expect(view.result.current.amountToWithdraw).toBe('3.99')
        expect(view.result.current.isSubmitReady).toBe(true)

        await act(async () => {
            view.result.current.handleCreateAndInitiateOfframp()
        })

        expect(mockCreateOfframp).toHaveBeenCalledWith(expect.objectContaining({ amount: '3.99' }))
        expect(mockSendMoney).toHaveBeenCalledWith('0xdead', '3.99', expect.anything())
    })

    it('any other create error keeps Retry', async () => {
        mockCreateOfframp.mockResolvedValue({ error: 'Bridge is down', status: 502 })
        const view = renderFlow({ amount: '50', step: 'review' })

        await act(async () => {
            view.result.current.handleCreateAndInitiateOfframp()
        })

        expect(view.result.current.onChangeAmount).toBeUndefined()
        expect(mockSetError).toHaveBeenCalledWith({ showError: true, errorMessage: 'Bridge is down' })
        expect(view.result.current.onAddBankAccountAgain).toBeUndefined()
    })
})

describe('useBridgeOfframpFlow — context-loss recovery preserves the URL amount (Chip round 10)', () => {
    it('review without a selected account: recovery to country selection carries ?amount=', () => {
        mockBankAccount = null
        renderFlow({ amount: '50', step: 'review' })

        expect(mockRouterReplace).toHaveBeenCalledWith('/withdraw/us?amount=50&step=form')
    })

    it('from the send flow, the method marker rides along with the amount', () => {
        mockBankAccount = null
        mockIsBankFromSend = true
        renderFlow({ amount: '50', step: 'review' })

        expect(mockRouterReplace).toHaveBeenCalledWith('/withdraw/us?method=bank&amount=50&step=form')
    })

    // TASK-25467: the way back from adding money on another page names the account by id
    it('an account named by id in the URL is picked again, with no recovery redirect', () => {
        mockBankAccount = null
        mockAccounts = [{ id: 'acct-1', type: 'us' }]
        renderFlow({ amount: '50', step: 'review', account: 'acct-1' })

        expect(mockSetSelectedBankAccount).toHaveBeenCalledWith(mockAccounts[0])
        expect(mockRouterReplace).not.toHaveBeenCalled()
    })

    it('waits for the user before giving up on the account the URL names', () => {
        mockBankAccount = null
        mockAccounts = null
        renderFlow({ amount: '50', step: 'review', account: 'acct-1' })
        expect(mockRouterReplace).not.toHaveBeenCalled()
    })

    it('waits for /users/me too when the profile saved on the device is up (it holds no bank accounts)', () => {
        mockBankAccount = null
        mockAccounts = [{ id: 'wallet-1', type: 'peanut-wallet' }]
        mockProfileRead = 'restored'
        renderFlow({ amount: '50', step: 'review', account: 'acct-1' })
        expect(mockRouterReplace).not.toHaveBeenCalled()
        expect(mockSetSelectedBankAccount).not.toHaveBeenCalled()
    })

    it('a failed /users/me is the profile error, not an account that is gone: no redirect to the form', () => {
        mockBankAccount = null
        mockAccounts = [{ id: 'wallet-1', type: 'peanut-wallet' }]
        mockProfileRead = 'failed'
        const { result } = renderFlow({ amount: '50', step: 'review', account: 'acct-1' })
        expect(mockRouterReplace).not.toHaveBeenCalled()
        expect(result.current.savedAccountReadFailed).toBe(true)
    })

    // Kush on ui#4341: "Add bank account again" must also drop the id, or the recovery waits on it forever
    it('"Add bank account again" drops the URL account too, so the recovery sends the user to the form', async () => {
        mockAccounts = [{ id: 'acct-1', type: 'us' }]
        const urls: string[] = []
        mockCreateOfframp.mockResolvedValue({
            error: 'Account not usable',
            code: 'BANK_ACCOUNT_NOT_USABLE',
            status: 409,
        })
        const view = renderHook(() => useBridgeOfframpFlow(), {
            wrapper: ({ children }: { children: React.ReactNode }) => (
                <NuqsTestingAdapter
                    searchParams={{ amount: '50', step: 'review', account: 'acct-1' }}
                    onUrlUpdate={(e) => urls.push(e.queryString)}
                >
                    {children}
                </NuqsTestingAdapter>
            ),
        })
        await act(async () => {
            view.result.current.handleCreateAndInitiateOfframp()
        })
        expect(view.result.current.onAddBankAccountAgain).toBeDefined()
        act(() => view.result.current.onAddBankAccountAgain!())
        expect(mockSetSelectedBankAccount).toHaveBeenCalledWith(null)
        await waitFor(() => expect(urls.at(-1)).not.toContain('account='))
    })

    it('an id that names no saved account recovers as before', () => {
        mockBankAccount = null
        renderFlow({ amount: '50', step: 'review', account: 'gone' })
        expect(mockSetSelectedBankAccount).not.toHaveBeenCalled()
        expect(mockRouterReplace).toHaveBeenCalledWith('/withdraw/us?amount=50&step=form')
    })

    it('"Withdraw $<balance>": the amount becomes the balance in USD and a typed bank amount goes', async () => {
        const view = renderFlow({ destinationAmount: '50', step: 'review' })
        act(() => view.result.current.setAmountUsd('64.10'))
        expect(view.result.current.amountToWithdraw).toBe('64.10')
        expect(view.result.current.bankAmount).toBeNull()
    })

    it('no amount at all: recovery to the flow entry keeps only the send marker', () => {
        mockIsBankFromSend = true
        renderFlow({ step: 'review' })

        expect(mockRouterReplace).toHaveBeenCalledWith('/withdraw?method=bank')
    })
})

describe('useBridgeOfframpFlow — the optional reference (TD-9)', () => {
    const submitWithReference = async (reference: string) => {
        armHappyOfframp()
        // $50 converts far above any rail's payout minimum at this rate
        mockQuote = { rate: '4000' }
        const view = renderFlow({ amount: '50', step: 'review' })
        act(() => view.result.current.setReference(reference))
        await act(async () => {
            view.result.current.handleCreateAndInitiateOfframp()
        })
        return view
    }

    const sentDestination = () => mockCreateOfframp.mock.calls[0][0].destination as Record<string, unknown>

    it('SEPA: the reference goes out as sepaReference, trimmed', async () => {
        mockOfframpConfig = { currency: 'eur', paymentRail: 'sepa' }
        await submitWithReference('  Invoice 2026-09 / rent  ')

        expect(sentDestination()).toEqual({
            currency: 'eur',
            paymentRail: 'sepa',
            externalAccountId: 'ext-1',
            sepaReference: 'Invoice 2026-09 / rent',
        })
    })

    it('ACH: the reference goes out as achReference, and never as a SEPA or wire field', async () => {
        await submitWithReference('RENT SEP')

        expect(sentDestination()).toEqual({
            currency: 'usd',
            paymentRail: 'ach',
            externalAccountId: 'ext-1',
            achReference: 'RENT SEP',
        })
    })

    it('no reference: the request carries no reference field', async () => {
        mockOfframpConfig = { currency: 'eur', paymentRail: 'sepa' }
        await submitWithReference('   ')

        expect(sentDestination()).toEqual({ currency: 'eur', paymentRail: 'sepa', externalAccountId: 'ext-1' })
    })

    it.each([
        ['faster_payments', 'gbp', 'fasterPaymentsReference'],
        ['spei', 'mxn', 'speiReference'],
        ['co_bank_transfer', 'cop', 'coBankTransferReference'],
    ])('%s sends the reference in its own field, and in no other', async (paymentRail, currency, field) => {
        mockOfframpConfig = { currency, paymentRail }
        const view = await submitWithReference('Invoice 42')

        expect(view.result.current.referenceSpec?.field).toBe(field)
        expect(sentDestination()).toEqual({
            currency,
            paymentRail,
            externalAccountId: 'ext-1',
            [field]: 'Invoice 42',
        })
    })

    it('a rail that takes no reference offers no field and sends none', async () => {
        mockOfframpConfig = { currency: 'eur', paymentRail: 'swift' }
        const view = await submitWithReference('Invoice 42')

        expect(view.result.current.referenceSpec).toBeNull()
        expect(sentDestination()).toEqual({ currency: 'eur', paymentRail: 'swift', externalAccountId: 'ext-1' })
    })

    it('a reference that breaks the rail limits blocks the submit: nothing is created, nothing moves', async () => {
        // ACH takes 10 characters
        const view = await submitWithReference('Invoice 2026-09')

        expect(view.result.current.referenceProblem).toBe('invalidChars')
        expect(mockCreateOfframp).not.toHaveBeenCalled()
        expect(mockSendMoney).not.toHaveBeenCalled()
    })

    it('SEPA: a reference under 6 characters blocks the submit', async () => {
        mockOfframpConfig = { currency: 'eur', paymentRail: 'sepa' }
        const view = await submitWithReference('rent')

        expect(view.result.current.referenceProblem).toBe('tooShort')
        expect(mockCreateOfframp).not.toHaveBeenCalled()
    })
})

describe('useBridgeOfframpFlow — bank amount typed in its currency (TASK-23054)', () => {
    beforeEach(() => {
        mockOfframpConfig = { currency: 'eur', paymentRail: 'sepa' }
        mockBalance = 3000n * 10n ** 6n
        mockQuote = { rate: '0.8955', sourceAmount: '2233.39' }
    })

    it('sends exactly the quoted USDC', async () => {
        armHappyOfframp()
        const view = renderFlow({ destinationAmount: '2000', step: 'review' })

        expect(view.result.current.amountToWithdraw).toBe('2233.39')
        expect(mockQuoteCalls.at(-1)).toMatchObject({ currency: 'eur', destinationAmount: '2000' })

        await act(async () => {
            view.result.current.handleCreateAndInitiateOfframp()
        })

        const payload = mockCreateOfframp.mock.calls[0][0]
        expect(payload.amount).toBe('2233.39')
        expect(mockSendMoney).toHaveBeenCalledWith('0xdead', '2233.39', {
            kind: 'FIAT_OFFRAMP',
            fundsIntentId: 'offramp-intent-1',
            onBroadcast: expect.any(Function),
        })
    })

    it('is not ready to submit until the quote arrives', async () => {
        mockQuote = null
        const view = renderFlow({ destinationAmount: '2000', step: 'review' })

        expect(view.result.current.isSubmitReady).toBe(false)
        await act(async () => {
            view.result.current.handleCreateAndInitiateOfframp()
        })
        expect(mockCreateOfframp).not.toHaveBeenCalled()
    })

    it('a quote above the balance never reaches createOfframp', async () => {
        mockBalance = 2000n * 10n ** 6n
        const view = renderFlow({ destinationAmount: '2000', step: 'review' })

        await act(async () => {
            view.result.current.handleCreateAndInitiateOfframp()
        })

        expect(mockCreateOfframp).not.toHaveBeenCalled()
        expect(mockSetError).toHaveBeenCalledWith({
            showError: true,
            errorMessage: 'errors.notEnoughBalanceAddFunds',
        })
    })

    // The minimum is compared in the bank's currency, as typed: exactly 50 MXN
    // passes. The old check converted it to USD and rounded up ($3 = 54.60 MXN).
    // The quote's USDC stays above the $1 floor in every case, so only the
    // bank-currency minimum decides.
    describe.each([
        ['mxn', 'spei', '49.99', '50', '2.75'],
        ['gbp', 'faster_payments', '2.99', '3', '3.81'],
        ['cop', 'bre_b', '3999.99', '4000', '1.02'],
    ])('%s: the payout minimum at the boundary', (currency, paymentRail, below, minimum, sourceAmount) => {
        beforeEach(() => {
            mockOfframpConfig = { currency, paymentRail }
            mockQuote = { rate: '18.2', sourceAmount }
        })

        it(`${below} is refused before anything is created`, async () => {
            const view = renderFlow({ destinationAmount: below, step: 'review' })

            await act(async () => {
                view.result.current.handleCreateAndInitiateOfframp()
            })

            expect(mockCreateOfframp).not.toHaveBeenCalled()
            expect(mockSendMoney).not.toHaveBeenCalled()
            expect(mockSetError).toHaveBeenCalledWith({
                showError: true,
                errorMessage: 'withdraw.errors.minimumWithdrawal',
            })
        })

        it(`exactly ${minimum} goes through`, async () => {
            armHappyOfframp()
            const view = renderFlow({ destinationAmount: minimum, step: 'review' })

            await act(async () => {
                view.result.current.handleCreateAndInitiateOfframp()
            })

            expect(mockCreateOfframp).toHaveBeenCalledWith(expect.objectContaining({ amount: sourceAmount }))
        })
    })

    it('typed in EUR: the review payout leads with the typed bank amount, and success keeps it', async () => {
        armHappyOfframp()
        const view = renderFlow({ destinationAmount: '2000', step: 'review' })

        expect(view.result.current.payout).toEqual({
            currency: 'eur',
            bankConvertsTo: null,
            rate: '0.8955',
            amount: '2000',
        })
        await act(async () => {
            view.result.current.handleCreateAndInitiateOfframp()
        })
        // the payout the screen showed is the currency the transfer sent
        expect(mockCreateOfframp.mock.calls[0][0].destination.currency).toBe(view.result.current.payout?.currency)
        expect(view.result.current.executedPayout).toMatchObject({ amount: '2000' })
    })

    it('typed in USD to a EUR account: USDC exact, the bank amount the API payout for it', async () => {
        armHappyOfframp()
        // 50 × 0.91234 = 45.617: the API floors to 45.61, where a client toFixed showed 45.62
        mockQuote = { rate: '0.91234', sourceAmount: '50.00', destinationAmount: '45.61' }
        const view = renderFlow({ amount: '50', step: 'review' })

        // the payout is quoted for exactly the USDC sent, never multiplied here
        expect(mockQuoteCalls.at(-1)).toMatchObject({
            currency: 'eur',
            destinationAmount: undefined,
            sourceAmount: '50.00',
        })
        expect(view.result.current.amountToWithdraw).toBe('50.00')
        expect(view.result.current.payout).toMatchObject({
            currency: 'eur',
            rate: '0.91234',
            amount: '45.61',
        })
        expect(view.result.current.isSubmitReady).toBe(true)
        await act(async () => {
            view.result.current.handleCreateAndInitiateOfframp()
        })
        expect(mockCreateOfframp).toHaveBeenCalledWith(
            expect.objectContaining({ amount: '50.00', destination: expect.objectContaining({ currency: 'eur' }) })
        )
    })

    it('typed in USD: a failed payout quote is never confirmed, and the review offers a retry', async () => {
        armHappyOfframp()
        mockQuote = { rate: '0.8955', sourceAmount: '50', destinationAmount: '44.77' }
        mockQuoteError = true
        const view = renderFlow({ amount: '50', step: 'review' })

        expect(view.result.current.isSubmitReady).toBe(false)
        // the terms step calls the handler directly, past the disabled button
        await act(async () => {
            view.result.current.handleCreateAndInitiateOfframp()
        })
        expect(mockCreateOfframp).not.toHaveBeenCalled()
        act(() => view.result.current.retryQuote?.())
        expect(mockQuoteRefetch).toHaveBeenCalled()
    })

    it('typed in USD: no payout shows until the quote for that amount arrives', () => {
        mockQuote = null
        const view = renderFlow({ amount: '50', step: 'review' })

        expect(view.result.current.payout?.amount).toBeUndefined()
        expect(view.result.current.isSubmitReady).toBe(false)
    })

    // The quote and the margin take cents, and the API refuses a longer amount
    // when the margin applies. An amount past the cent goes out rounded down,
    // the dust stays in the balance, and the quote and create send one string.
    it.each([
        ['25.123', '25.12', '22.49'],
        ['50.100', '50.10', '44.86'],
    ])('typed in USD as %s: quoted and created as %s, with the API payout', async (typed, cents, payout) => {
        armHappyOfframp()
        mockQuote = { rate: '0.8955' }
        const view = renderFlow({ amount: typed, step: 'review' })

        expect(mockQuoteCalls.at(-1)).toMatchObject({ currency: 'eur', sourceAmount: cents })
        expect(view.result.current.amountToWithdraw).toBe(cents)
        expect(view.result.current.payout).toMatchObject({ rate: '0.8955', amount: payout })
        await act(async () => {
            view.result.current.handleCreateAndInitiateOfframp()
        })
        expect(mockCreateOfframp).toHaveBeenCalledWith(expect.objectContaining({ amount: cents }))
        expect(mockSendMoney).toHaveBeenCalledWith('0xdead', cents, expect.anything())
    })

    // GBP, MXN and COP check their minimum on the quote, so a failed read must
    // offer a retry, never leave a confirm that does nothing.
    it.each(['gbp', 'mxn', 'cop'])('%s typed in USD: a failed quote offers a retry', (currency) => {
        mockOfframpConfig = { currency, paymentRail: 'local' }
        mockQuote = null
        mockQuoteError = true
        const view = renderFlow({ amount: '50', step: 'review' })

        expect(view.result.current.isSubmitReady).toBe(false)
        expect(view.result.current.retryQuote).toBeDefined()
    })

    it('the bank gets what the review shows: create is told the sum, whichever side was typed', async () => {
        armHappyOfframp()
        mockQuote = { rate: '0.8955', sourceAmount: '2233.39', destinationAmount: '2000' }
        const typed = renderFlow({ destinationAmount: '2000', step: 'review' })
        await act(async () => typed.result.current.handleCreateAndInitiateOfframp())
        typed.unmount()
        mockQuote = { rate: '0.8955', sourceAmount: '50.00', destinationAmount: '44.77' }
        const total = renderFlow({ amount: '50', step: 'review' })
        await act(async () => total.result.current.handleCreateAndInitiateOfframp())

        expect(mockCreateOfframp.mock.calls.map(([{ amount, bankReceives }]) => [amount, bankReceives])).toEqual([
            ['2233.39', '2000'],
            ['50.00', '44.77'],
        ])
    })

    it('a fee that is new behind the terms step needs a new tap, with the same total and bank sum', async () => {
        armHappyOfframp()
        mockGateKind = 'accept-tos'
        mockQuote = { rate: '0.90', sourceAmount: '100.00', destinationAmount: '90', feeUsd: '0.00' }
        const view = renderFlow({ destinationAmount: '90', step: 'review' })
        await act(async () => view.result.current.handleCreateAndInitiateOfframp())
        mockGateKind = 'ready'
        mockQuote = { rate: '0.9091', sourceAmount: '100.00', destinationAmount: '90', feeUsd: '1.00' }
        view.rerender()
        await act(async () => view.result.current.resumeAfterTos())
        expect(mockCreateOfframp).not.toHaveBeenCalled()
        expect(view.result.current.isFeeChange).toBe(true)

        await act(async () => view.result.current.handleCreateAndInitiateOfframp())
        expect(mockCreateOfframp.mock.calls[0][0]).toMatchObject({ quotedFeeUsd: '1.00' })
    })

    it('a small payout sends the fee on screen, and one worth more says it is free', async () => {
        armHappyOfframp()
        mockQuote = { rate: '0.9101', sourceAmount: '55.94', destinationAmount: '50', feeUsd: '1.00' }
        const small = renderFlow({ destinationAmount: '50', step: 'review' })
        expect(small.result.current).toMatchObject({ convertedFeeUsd: '1.00', amountToWithdraw: '55.94' })
        await act(async () => small.result.current.handleCreateAndInitiateOfframp())
        expect(mockCreateOfframp.mock.calls[0][0]).toMatchObject({ bankReceives: '50', quotedFeeUsd: '1.00' })
        small.unmount()

        mockQuote = { rate: '0.9101', sourceAmount: '219.76', destinationAmount: '200', feeUsd: '0.00' }
        expect(renderFlow({ destinationAmount: '200', step: 'review' }).result.current.convertedFeeUsd).toBeNull()
    })

    it('a rate that moved too far: the new price is read, and the user confirms again', async () => {
        armHappyOfframp()
        mockCreateOfframp.mockResolvedValueOnce({ error: 'raw', code: 'RATE_QUOTE_STALE', status: 409 })
        mockQuoteRefetch.mockImplementationOnce(async () => {
            mockQuote = { rate: '0.89', sourceAmount: '2247.20', destinationAmount: '2000' }
        })
        const view = renderFlow({ destinationAmount: '2000', step: 'review' })
        await act(async () => view.result.current.handleCreateAndInitiateOfframp())

        expect(mockSendMoney).not.toHaveBeenCalled()
        expect(view.result.current).toMatchObject({ isFeeChange: true, amountToWithdraw: '2247.20' })
        expect(mockSetError).toHaveBeenLastCalledWith({ showError: true, errorMessage: 'withdraw.reviewUpdatedQuote' })
        await act(async () => view.result.current.handleCreateAndInitiateOfframp())
        const [first, second] = mockCreateOfframp.mock.calls.map(([body]) => body)
        expect(second).toMatchObject({ amount: '2247.2', bankReceives: '2000' })
        expect(second.idempotencyKey).not.toBe(first.idempotencyKey)
    })

    // A 503 on the 30-second refresh used to swap the page for the Retry screen,
    // unmounting an open KYC, terms or confirm step.
    it('a failed refresh keeps the quote on screen, but it is never confirmed', async () => {
        armHappyOfframp()
        mockQuoteError = true
        const view = renderFlow({ destinationAmount: '2000', step: 'review' })

        expect(view.result.current.bankAmount?.quote).toEqual(mockQuote)
        expect(view.result.current.bankAmount?.quoteFailed).toBe(true)
        expect(view.result.current.retryQuote).toBeDefined()
        expect(view.result.current.isSubmitReady).toBe(false)
        // the terms step calls the handler directly, past the disabled button
        await act(async () => {
            view.result.current.handleCreateAndInitiateOfframp()
        })
        expect(mockCreateOfframp).not.toHaveBeenCalled()
        expect(mockSendMoney).not.toHaveBeenCalled()
    })

    it.each([
        ['90.', '90'],
        ['.5', '0.5'],
    ])('a mid-typing %s in the URL is quoted as %s, the form the API accepts', (typed, quoted) => {
        renderFlow({ destinationAmount: typed, step: 'review' })

        expect(mockQuoteCalls.at(-1)).toMatchObject({ currency: 'eur', destinationAmount: quoted })
    })

    it('a bank amount the API refuses counts as no amount: back to the flow entry', () => {
        renderFlow({ destinationAmount: '12.345', step: 'review' })

        expect(mockRouterReplace).toHaveBeenCalledWith('/withdraw')
    })

    it('context loss keeps the bank amount in the recovery URL', () => {
        mockBankAccount = null
        mockCountryId = 'GB'
        renderFlow({ destinationAmount: '2000', step: 'review' })
        expect(mockRouterReplace).toHaveBeenCalledWith(expect.stringContaining('destinationAmount=2000'))

        // the amount step of a dollar account has one dollar field
        mockCountryId = 'US'
        renderFlow({ destinationAmount: '2000', step: 'review' })
        expect(mockRouterReplace).toHaveBeenLastCalledWith(expect.stringContaining('?amount=2000'))
    })
})

describe('useBridgeOfframpFlow — USD speed: standard ACH, same-day ACH or wire (TASK-23054)', () => {
    const submit = async (searchParams: Record<string, string>, reference = '') => {
        armHappyOfframp()
        const view = renderFlow(searchParams)
        if (reference) act(() => view.result.current.setReference(reference))
        await act(async () => {
            view.result.current.handleCreateAndInitiateOfframp()
        })
        return view
    }
    const sent = () => mockCreateOfframp.mock.calls[0][0] as Record<string, unknown>

    it('goes out standard ACH by default, free, and the bank receives the whole amount', async () => {
        const view = await submit({ amount: '50', step: 'review' })

        expect(view.result.current.usdSpeed).toMatchObject({
            selected: 'ach',
            quote: expect.objectContaining({ feeUsd: '0.00', bankReceivesUsd: '50.00' }),
        })
        expect(sent().destination).toMatchObject({ paymentRail: 'ach' })
        // the fee is the backend's to set: the request carries none
        expect(sent()).not.toHaveProperty('developer_fee')
        expect(sent()).not.toHaveProperty('developerFee')
    })

    it('same day (the toggle on, ?speed=ach_same_day) sends ach_same_day, free, with the ACH reference field', async () => {
        const view = await submit({ amount: '50', step: 'review', speed: 'ach_same_day' }, 'RENT SEP')

        expect(view.result.current.usdSpeed).toMatchObject({
            quote: expect.objectContaining({ feeUsd: '0.00', bankReceivesUsd: '50.00' }),
        })
        expect(sent().destination).toEqual({
            currency: 'usd',
            paymentRail: 'ach_same_day',
            externalAccountId: 'ext-1',
            achReference: 'RENT SEP',
        })
    })

    it('picking a speed moves the review to it', async () => {
        const view = renderFlow({ amount: '50', step: 'review' })
        await act(async () => {
            view.result.current.usdSpeed!.onSelect('ach_same_day')
        })
        expect(view.result.current.usdSpeed?.selected).toBe('ach_same_day')
        await act(async () => {
            view.result.current.usdSpeed!.onSelect('wire')
        })
        expect(view.result.current.usdSpeed).toMatchObject({
            selected: 'wire',
            quote: expect.objectContaining({ feeUsd: '20.00' }),
        })
    })

    it.each([
        ['ach_same_day' as const, 'the same-day toggle'],
        ['wire' as const, 'the wire tab'],
    ])('the speed picked on the review (%s, %s) is the rail the transfer is created on', async (speed, _control) => {
        armHappyOfframp()
        const view = renderFlow({ amount: '50', step: 'review' })
        await act(async () => {
            view.result.current.usdSpeed!.onSelect(speed)
        })
        await act(async () => {
            view.result.current.handleCreateAndInitiateOfframp()
        })
        expect(sent().destination).toMatchObject({ paymentRail: speed })
    })

    it('a wire goes out on the wire rail with its memo, and the review shows the fee and the net', async () => {
        const view = await submit({ amount: '50', step: 'review', speed: 'wire' }, 'Invoice 42 / rent')

        expect(view.result.current.usdSpeed).toMatchObject({
            selected: 'wire',
            quote: expect.objectContaining({ feeUsd: '20.00', bankReceivesUsd: '30.00' }),
        })
        expect(view.result.current.referenceSpec?.field).toBe('wireMessage')
        expect(sent().destination).toEqual({
            currency: 'usd',
            paymentRail: 'wire',
            externalAccountId: 'ext-1',
            wireMessage: 'Invoice 42 / rent',
        })
    })

    it('a wire that cannot be picked goes out standard ACH, whatever the URL asks', async () => {
        mockSpeedOptions = [
            { speed: 'ach', feeUsd: '0.00', minimumUsd: '1.00', block: null },
            { speed: 'wire', feeUsd: '20.00', minimumUsd: '21.00', block: 'belowMinimum' },
        ]
        const view = await submit({ amount: '10', step: 'review', speed: 'wire' })

        expect(view.result.current.usdSpeed?.selected).toBe('ach')
        expect(sent().destination).toMatchObject({ paymentRail: 'ach' })
    })

    it('while the fees and the account rails load, nothing is sent', async () => {
        mockSpeedsReady = false
        const view = await submit({ amount: '50', step: 'review', speed: 'wire' })

        expect(view.result.current.isSubmitReady).toBe(false)
        expect(mockCreateOfframp).not.toHaveBeenCalled()
        expect(mockSendMoney).not.toHaveBeenCalled()
    })

    it('sends the fee on screen, and shows what the backend says the bank receives', async () => {
        mockSpeedOptions = [{ speed: 'ach', feeUsd: '1.25', minimumUsd: '2.25', block: null }]
        const view = await submit({ amount: '50', step: 'review' })

        expect(mockCreateOfframp.mock.calls[0][0]).toMatchObject({ amount: '50', quotedFeeUsd: '1.25' })
        expect(view.result.current.usdSpeed).toMatchObject({
            quote: expect.objectContaining({ feeUsd: '1.25', bankReceivesUsd: '48.75' }),
        })
    })

    describe('the bank gets exactly the dollars typed (TASK-26382)', () => {
        const FEES: SpeedRow[] = [
            { speed: 'ach', feeUsd: '0.30', minimumUsd: '1.00', block: null },
            { speed: 'ach_same_day', feeUsd: '5.30', minimumUsd: '6.00', block: null },
            { speed: 'wire', feeUsd: '20.30', minimumUsd: '21.00', block: null },
        ]
        beforeEach(() => {
            mockBalance = 500n * 10n ** 6n
            mockSpeedOptions = FEES
        })

        it.each([
            ['ach', '100.3', '0.30'],
            ['ach_same_day', '105.3', '5.30'],
            ['wire', '120.3', '20.30'],
        ])('$100 by %s sends $%s, with the $%s fee on top', async (speed, total, fee) => {
            const view = await submit({ destinationAmount: '100', step: 'review', speed })

            expect(mockSpeedSum).toEqual({ bankReceives: '100.00' })
            expect(sent()).toMatchObject({ amount: total, bankReceives: '100.00', quotedFeeUsd: fee })
            expect(mockSendMoney).toHaveBeenCalledWith('0xdead', total, expect.anything())
            // the success screen keeps both figures
            expect(view.result.current.executedAmountUsd).toBe(total)
            expect(view.result.current.executedPayout).toMatchObject({ amount: '100.00' })
        })

        it('"Withdraw $<balance>" is a total: the fee comes out of it, and no sum is promised', async () => {
            const view = await submit({ amount: '100', step: 'review' })

            expect(mockSpeedSum).toEqual({ amountUsd: '100.00' })
            expect(sent()).toMatchObject({ amount: '100', quotedFeeUsd: '0.30' })
            expect(sent()).not.toHaveProperty('bankReceives')
            expect(view.result.current.executedPayout).toMatchObject({ amount: '99.70' })
        })

        it('a balance that covers the sum but not the fee is short', async () => {
            mockBalance = 100n * 10n ** 6n
            const view = await submit({ destinationAmount: '100', step: 'review' })

            expect(view.result.current.balanceErrorMessage).toBe('errors.notEnoughBalanceAddFunds')
            expect(mockCreateOfframp).not.toHaveBeenCalled()
        })

        it('a wire whose fee brings the total over the limit is not sent; ACH still can be', async () => {
            mockLimitUsd = 110
            const view = await submit({ destinationAmount: '100', step: 'review', speed: 'wire' })
            expect(view.result.current.isSubmitReady).toBe(false)
            expect(mockCreateOfframp).not.toHaveBeenCalled()
            act(() => view.result.current.usdSpeed!.onSelect('ach'))
            expect(view.result.current.isSubmitReady).toBe(true)
        })

        it('changing a refused amount opens the amount step with the dollars typed', async () => {
            mockSetError.mockImplementation((next: typeof mockFlowError) => {
                mockFlowError = next
            })
            armHappyOfframp()
            mockCreateOfframp.mockResolvedValue({ error: 'No.', code: 'BANK_PAYOUT_AMOUNT_REFUSED', status: 422 })
            const view = renderFlow({ destinationAmount: '100', step: 'review' })
            await act(async () => view.result.current.handleCreateAndInitiateOfframp())
            view.rerender()
            act(() => view.result.current.onChangeAmount!())
            expect(mockRouterReplace).toHaveBeenCalledWith('/withdraw?step=amount&amount=100')
        })
    })

    it.each([{ amount: '50' }, { destinationAmount: '50' }] as Record<string, string>[])(
        'nothing is sent while the fee is unknown (%j), and the review offers to read it again',
        async (typed) => {
            mockSpeedOptions = UNREAD_SPEEDS
            const view = await submit({ ...typed, step: 'review' })

            expect(mockCreateOfframp).not.toHaveBeenCalled()
            expect(view.result.current.isSubmitReady).toBe(false)
            act(() => view.result.current.retryQuote!())
            expect(mockRefreshFees).toHaveBeenCalled()
        }
    )

    it('the notice of a changed fee names the fee on screen, also after a later read', async () => {
        mockSetError.mockImplementation((next: typeof mockFlowError) => {
            mockFlowError = next
        })
        const staleFee = { feeUsd: '1.25', bankReceivesUsd: '50.00', totalUsd: '51.25' }
        mockCreateOfframp.mockResolvedValue({ error: 'raw', code: 'FEE_QUOTE_STALE', status: 409, staleFee })
        const view = renderFlow({ destinationAmount: '50', step: 'review' })
        await act(async () => view.result.current.handleCreateAndInitiateOfframp())
        for (const feeUsd of ['1.25', '1.50']) {
            mockSpeedOptions = [{ speed: 'ach', feeUsd, minimumUsd: '2.25', block: null }]
            view.rerender()
            expect(view.result.current.error.errorMessage).toBe('withdraw.bank.feeChanged')
            expect(mockFeeChangedWith.at(-1)).toEqual({ fee: `$${feeUsd}` })
        }
    })

    it('a fee that changed since the review: the new fee shows, nothing is sent, and the user confirms again', async () => {
        const staleFee = { feeUsd: '1.25', bankReceivesUsd: '48.75', totalUsd: '50.00' }
        mockCreateOfframp.mockResolvedValue({ error: 'raw', code: 'FEE_QUOTE_STALE', status: 409, staleFee })
        const view = renderFlow({ amount: '50', step: 'review' })
        await act(async () => view.result.current.handleCreateAndInitiateOfframp())

        await waitFor(() =>
            expect(mockSetError).toHaveBeenCalledWith({ showError: true, errorMessage: 'withdraw.reviewUpdatedQuote' })
        )
        expect(mockApplyFreshFee).toHaveBeenCalledWith('ach', staleFee)
        expect(view.result.current.isFeeChange).toBe(true)
        expect(mockSendMoney).not.toHaveBeenCalled()
    })

    it('the notice of a changed fee goes when the user picks another speed', async () => {
        const staleFee = { feeUsd: '20.50', bankReceivesUsd: '29.50', totalUsd: '50.00' }
        mockCreateOfframp.mockResolvedValue({ error: 'raw', code: 'FEE_QUOTE_STALE', status: 409, staleFee })
        const view = renderFlow({ amount: '50', step: 'review', speed: 'wire' })
        await act(async () => view.result.current.handleCreateAndInitiateOfframp())
        expect(view.result.current.isFeeChange).toBe(true)

        act(() => view.result.current.usdSpeed!.onSelect('ach'))
        expect(view.result.current.isFeeChange).toBe(false)
        expect(mockSetError).toHaveBeenLastCalledWith({ showError: false, errorMessage: '' })
    })

    it('an amount that does not cover the fee is refused before anything is created', async () => {
        mockSpeedOptions = [{ speed: 'ach', feeUsd: '1.01', minimumUsd: '2.01', block: 'belowMinimum' }]
        const view = renderFlow({ amount: '1.5', step: 'review' })
        await act(async () => view.result.current.handleCreateAndInitiateOfframp())

        expect(mockSetError).toHaveBeenCalledWith({
            showError: true,
            errorMessage: 'withdraw.errors.minimumWithdrawal',
        })
        expect(mockCreateOfframp).not.toHaveBeenCalled()
    })

    it('offers no speed on a non-USD account', () => {
        mockOfframpConfig = { currency: 'eur', paymentRail: 'sepa' }
        const view = renderFlow({ amount: '50', step: 'review', speed: 'wire' })

        expect(view.result.current.usdSpeed).toBeNull()
    })
})

/**
 * Replays the ChargeSendFlow.tla counterexamples on the Bridge withdrawal
 * (verification/tla/ChargeSendFlow.tla). The transfer is
 * created before the deposit is sent; each trace ended, before the shared
 * guard, with a second transfer and a second deposit for one withdrawal.
 */
describe('useBridgeOfframpFlow — a lost answer is read back, never sent again', () => {
    const OP = { userOpHash: `0x${'ab'.repeat(32)}`, nonce: '7' }
    const MARKER_KEY = 'peanut:pendingChargeSend:u1:withdraw-bridge:ext-1'
    const armTransfer = () =>
        mockCreateOfframp.mockResolvedValue({
            data: { depositInstructions: { toAddress: '0xdead' }, transferId: 'tr-1', intentId: 'offramp-intent-1' },
        })

    it('a send that failed after its broadcast is found on chain and confirmed: one transfer, one deposit', async () => {
        armTransfer()
        mockSendMoney.mockImplementation(
            async (_to: string, _amount: string, opts: { onBroadcast?: (b: unknown) => void }) => {
                opts.onBroadcast?.({ via: 'wallet', userOp: OP })
                throw markSpendMayHaveBroadcast(new Error('bundler request timed out'))
            }
        )
        mockReadUserOpOutcome.mockResolvedValue({ executed: '0xfound' })
        mockConfirmOfframp.mockResolvedValue({})
        const view = renderFlow({ amount: '50', step: 'review' })

        await act(async () => {
            view.result.current.handleCreateAndInitiateOfframp()
        })

        expect(mockApiFetch).toHaveBeenCalledWith('/history/offramp-intent-1?kind=OFFRAMP')
        expect(mockConfirmOfframp).toHaveBeenCalledWith('tr-1', '0xfound')
        await waitFor(() => expect(view.result.current.step).toBe('success'))
        expect(view.result.current.payoutCompleted).toBe(false)
        expect(view.result.current.executedAmountUsd).toBe('50')
        expect(mockSetError).not.toHaveBeenCalledWith(expect.objectContaining({ showError: true }))
        expect(posthog.capture).not.toHaveBeenCalledWith('withdraw_failed', expect.anything())
        expect(mockCreateOfframp).toHaveBeenCalledTimes(1)
        expect(mockSendMoney).toHaveBeenCalledTimes(1)
    })

    it('a confirm that fails after the deposit is retried by the recovery; a second confirm of it counts', async () => {
        armTransfer()
        mockSendMoney.mockResolvedValue({ receipt: null, userOpHash: undefined, txHash: '0xtx' })
        mockConfirmOfframp
            .mockResolvedValueOnce({ error: 'Request timed out' })
            .mockResolvedValue({ error: 'Transfer has already been confirmed', code: 'TRANSFER_ALREADY_CONFIRMED' })
        const view = renderFlow({ amount: '50', step: 'review' })

        await act(async () => {
            view.result.current.handleCreateAndInitiateOfframp()
        })

        expect(mockConfirmOfframp).toHaveBeenCalledTimes(2)
        expect(mockConfirmOfframp).toHaveBeenLastCalledWith('tr-1', '0xtx')
        await waitFor(() => expect(view.result.current.step).toBe('success'))
        expect(view.result.current.payoutCompleted).toBe(false)
        expect(window.localStorage.getItem(MARKER_KEY)).toBeNull()
        expect(mockSendMoney).toHaveBeenCalledTimes(1)
    })

    it('recovers a completed OFFRAMP after reload without another deposit or a URL-derived amount', async () => {
        window.localStorage.setItem(
            MARKER_KEY,
            JSON.stringify({
                chargeId: 'tr-1',
                intentId: 'offramp-intent-1',
                startedAt: Date.now(),
                userOps: [],
                backendBroadcast: false,
                txHash: '0xtx',
            })
        )
        mockApiFetch.mockResolvedValue({
            ok: true,
            json: async () => ({ extraData: { intentStatus: 'COMPLETED' } }),
        })
        const view = renderHook(() => useBridgeOfframpFlow(), {
            wrapper: ({ children }: { children: React.ReactNode }) => (
                <NuqsTestingAdapter searchParams="?amount=50&step=review" hasMemory>
                    {children}
                </NuqsTestingAdapter>
            ),
        })

        await waitFor(() => expect(mockApiFetch).toHaveBeenCalledWith('/history/offramp-intent-1?kind=OFFRAMP'))
        await waitFor(() => expect(view.result.current.payoutCompleted).toBe(true))
        await waitFor(() => expect(view.result.current.step).toBe('success'))
        expect(view.result.current.isPaymentStatusUnknown).toBe(false)
        expect(view.result.current.executedAmountUsd).toBeNull()
        expect(mockSendMoney).not.toHaveBeenCalled()
        expect(mockConfirmOfframp).not.toHaveBeenCalled()
    })

    // dev showed "Transfer processing … within 30 minutes, please contact support" here; the view keys it on sentTxHash
    it('a confirm that keeps failing after the deposit keeps the deposit hash for the transfer-processing copy', async () => {
        jest.useFakeTimers()
        try {
            armTransfer()
            mockSendMoney.mockResolvedValue({ receipt: null, userOpHash: undefined, txHash: '0xtx' })
            mockConfirmOfframp.mockResolvedValue({ error: 'Internal Server Error' })
            const view = renderFlow({ amount: '50', step: 'review' })
            await act(async () => {
                view.result.current.handleCreateAndInitiateOfframp()
                await jest.advanceTimersByTimeAsync(65_000)
            })

            expect(view.result.current.isPaymentStatusUnknown).toBe(true)
            expect(view.result.current.sentTxHash).toBe('0xtx')
            expect(window.localStorage.getItem(MARKER_KEY)).not.toBeNull()
            view.unmount()
        } finally {
            jest.clearAllTimers()
            jest.useRealTimers()
        }
    })

    it('while the deposit may still land, the withdrawal stays off and the confirming screen shows', async () => {
        jest.useFakeTimers()
        try {
            armTransfer()
            mockSendMoney.mockImplementation(
                async (_to: string, _amount: string, opts: { onBroadcast?: (b: unknown) => void }) => {
                    opts.onBroadcast?.({ via: 'wallet', userOp: OP })
                    throw markSpendMayHaveBroadcast(new Error('fetch failed'))
                }
            )
            const view = renderFlow({ amount: '50', step: 'review' })
            await act(async () => {
                view.result.current.handleCreateAndInitiateOfframp()
                await jest.advanceTimersByTimeAsync(65_000)
            })

            expect(view.result.current.isPaymentStatusUnknown).toBe(true)
            expect(view.result.current.isSubmitReady).toBe(false)
            expect(window.localStorage.getItem(MARKER_KEY)).not.toBeNull()
            await act(async () => {
                view.result.current.handleCreateAndInitiateOfframp()
                await jest.advanceTimersByTimeAsync(0)
            })
            expect(mockCreateOfframp).toHaveBeenCalledTimes(1)
            expect(mockSendMoney).toHaveBeenCalledTimes(1)
            view.unmount()
        } finally {
            jest.clearAllTimers()
            jest.useRealTimers()
        }
    })

    it('two taps in one tick create one transfer and send one deposit', async () => {
        armHappyOfframp()
        const view = renderFlow({ amount: '50', step: 'review' })

        await act(async () => {
            view.result.current.handleCreateAndInitiateOfframp()
            view.result.current.handleCreateAndInitiateOfframp()
        })

        expect(mockCreateOfframp).toHaveBeenCalledTimes(1)
        expect(mockSendMoney).toHaveBeenCalledTimes(1)
    })

    it('falls back to open bank informationRequest deadline for advisoryDeadline when gate has no advisory', () => {
        const dueSoon = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
        mockGateKind = 'ready'
        mockAdvisory = undefined
        mockInformationRequestId = undefined
        mockCapabilitiesBankRequest = {
            id: 'creq_withdraw_1',
            provider: 'bridge',
            state: 'open',
            deadline: dueSoon,
            onExpiry: 'pause_account',
            itemCount: 1,
        }
        const view = renderFlow({ amount: '50', step: 'review' })
        expect(view.result.current.advisoryDeadline).toBe(dueSoon)
        mockCapabilitiesBankRequest = undefined
    })

    it('routes an information-request gate directly to the request flow on withdraw confirm', async () => {
        armHappyOfframp()
        mockGateKind = 'fixable-rejection'
        mockInformationRequestId = 'creq_withdraw_2'
        mockCapabilitiesBankRequest = undefined
        const view = renderFlow({ amount: '50', step: 'review' })

        await act(async () => {
            view.result.current.handleCreateAndInitiateOfframp()
        })

        expect(mockRouterPush).toHaveBeenCalledWith('/settings/verification/request?request=creq_withdraw_2')
        expect(mockCreateOfframp).not.toHaveBeenCalled()
        mockGateKind = 'ready'
        mockInformationRequestId = undefined
    })
})
