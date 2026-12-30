/**
 * Withdraw Page — State Matrix Tests
 *
 * Tests the root withdraw flow (WithdrawRoot on the URL stepper) across
 * method selection, amount input, validation, limits, navigation, and the
 * native (?country=…) sub-views.
 *
 * Strategy: mock hooks/services at the module level; run the REAL stepper and
 * flow hook against the nuqs testing adapter, so the URL contract
 * (?step=amount, ?amount=, send marker forwarding) is what's asserted.
 */
import React from 'react'
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react'
import { NuqsTestingAdapter } from 'nuqs/adapters/testing'
import { IntlWrapper } from '@/test-utils/intl'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { parseUnits } from 'viem'

// ---------- module-level mocks (must be before imports that depend on them) ----------

// next/navigation
const mockRouterPush = jest.fn()
const mockRouterBack = jest.fn()
const mockRouterReplace = jest.fn()
const mockSearchParams = new Map<string, string>()

// the add-money drawer has its own tests; these check what the step hands it and shows (TASK-25467)
const mockAddMoney = {
    gapUsd: undefined as number | undefined,
    openAddMoney: jest.fn(),
    bankSent: undefined as { usd: number | null } | undefined,
    drawer: null,
}
let mockAddMoneyArgs: { place: string; targetUsd: number; urlState: Record<string, string | undefined> } | undefined
jest.mock('@/features/add-money/drawer/useAddMoneyAction', () => ({
    useAddMoneyAction: (args: typeof mockAddMoneyArgs) => {
        mockAddMoneyArgs = args
        return mockAddMoney
    },
}))

jest.mock('next/navigation', () => ({
    useSearchParams: () => ({
        get: (key: string) => mockSearchParams.get(key) ?? null,
    }),
    useRouter: () => ({
        push: mockRouterPush,
        back: mockRouterBack,
        replace: mockRouterReplace,
        prefetch: jest.fn(),
    }),
    usePathname: () => '/withdraw',
}))

// next/image
jest.mock('next/image', () => ({
    __esModule: true,
    default: (props: any) => {
        const { priority, layout, objectFit, fill, ...rest } = props
        return <img {...rest} />
    },
}))

// Sentry
jest.mock('@sentry/nextjs', () => ({
    captureException: jest.fn(),
}))

// PostHog
jest.mock('posthog-js', () => ({
    __esModule: true,
    default: { capture: jest.fn(), init: jest.fn() },
}))

// ---------- hooks & services ----------

const mockSetError = jest.fn()
const mockSetSelectedBankAccount = jest.fn()
const mockSetSelectedMethod = jest.fn()
const mockSetIsMaxWithdrawal = jest.fn()
const mockSetRecipient = jest.fn()
const mockSetIsValidRecipient = jest.fn()
const mockSetScannedRecipient = jest.fn()

const mockWithdrawFlow = {
    error: { showError: false, errorMessage: '' },
    setError: mockSetError,
    isMaxWithdrawal: false,
    setIsMaxWithdrawal: mockSetIsMaxWithdrawal,
    selectedMethod: null as any,
    selectedBankAccount: null as any,
    setSelectedBankAccount: mockSetSelectedBankAccount,
    setSelectedMethod: mockSetSelectedMethod,
    setRecipient: mockSetRecipient,
    setIsValidRecipient: mockSetIsValidRecipient,
    setScannedRecipient: mockSetScannedRecipient,
}

jest.mock('@/features/withdraw/WithdrawFlowContext', () => ({
    useWithdrawFlow: () => mockWithdrawFlow,
}))

const mockUseWallet = jest.fn()
jest.mock('@/hooks/wallet/useWallet', () => ({
    useWallet: () => mockUseWallet(),
}))

jest.mock('@/utils/general.utils', () => ({
    formatAmount: jest.fn((v: any) => v ?? '0'),
    formatNumberForDisplay: jest.fn((v: any) => v ?? '0'),
    // real implementation, for the real AmountInput
    formatTokenAmount: (...args: unknown[]) => jest.requireActual('@/utils/general.utils').formatTokenAmount(...args),
    isAmbiguousAmountText: (text: string) => jest.requireActual('@/utils/general.utils').isAmbiguousAmountText(text),
    otherCurrencyInAmountText: (...args: unknown[]) =>
        jest.requireActual('@/utils/general.utils').otherCurrencyInAmountText(...args),
    // real implementation: same-origin paths pass, everything else is rejected
    sanitizeRedirectURL: jest.fn((url: string) =>
        url.startsWith('/') && !url.startsWith('//') && !url.includes('://') ? url : null
    ),
}))

const mockGetCountryFromAccount = jest.fn(
    () => ({ iso2: 'US', path: 'us' }) as { iso2: string; path: string } | undefined
)
const mockGetOfframpConfigFromAccount = jest.fn(() => ({ currency: 'usd', paymentRail: 'ach' }))
jest.mock('@/utils/bridge.utils', () => ({
    getCountryFromAccount: mockGetCountryFromAccount,
    getOfframpConfigFromAccount: () => mockGetOfframpConfigFromAccount(),
    getCountryFromPath: jest.fn(() => ({ iso2: 'US', id: 'US' })),
    getMinimumAmount: jest.fn(() => 1),
    railJurisdictionForBank: jest.fn(() => 'US'),
}))

// a dollar account (TASK-26382): what the typed dollars cost by standard ACH, as the API prices them
let mockAchFeeUsd: number | null = 0
const mockPricedSums: unknown[] = []
jest.mock('@/features/withdraw/useUsdPayoutSpeeds', () => ({
    useUsdPayoutSpeeds: ({
        enabled,
        sum,
    }: {
        enabled: boolean
        sum: { bankReceives?: string; amountUsd?: string } | null
    }) => {
        if (enabled) mockPricedSums.push(sum)
        if (!enabled || !sum || mockAchFeeUsd === null) return { options: [] }
        const bank = sum.bankReceives ? Number(sum.bankReceives) : Number(sum.amountUsd) - mockAchFeeUsd
        return {
            options: [
                {
                    speed: 'ach',
                    minimumUsd: '1.00',
                    quote: {
                        feeUsd: mockAchFeeUsd.toFixed(2),
                        bankReceivesUsd: bank.toFixed(2),
                        totalUsd: (bank + mockAchFeeUsd).toFixed(2),
                    },
                },
            ],
        }
    },
}))
jest.mock('@/hooks/useDebounce', () => ({ useDebounce: (value: unknown) => value }))

// bank amount typed in its currency (TASK-23054): the quote rate the amount step converts with
let mockBankRate: string | null = '0.9'
// the last refresh failed; the hook keeps the last rate
let mockBankRateError = false
// 'pending' and 'failed': a quote for an amount that has not landed; the rate alone is there
let mockAmountQuote: 'ready' | 'pending' | 'failed' = 'ready'
// the flat fee of a small payout (TASK-26382): on top of a bank sum, out of a dollar total
let mockConvertedFeeUsd = 0
const mockQuoteFor = (rate: number, sum: { sourceAmount?: string; destinationAmount?: string }) => {
    const cents = (value: number) => (Math.floor(value * 100 + 1e-6) / 100).toFixed(2)
    const feeUsd = mockConvertedFeeUsd.toFixed(2)
    if (sum.sourceAmount) {
        const destinationAmount = cents((Number(sum.sourceAmount) - mockConvertedFeeUsd) * rate)
        return { feeUsd, sourceAmount: sum.sourceAmount, destinationAmount }
    }
    if (!sum.destinationAmount) return {}
    const sourceAmount = cents(Number(sum.destinationAmount) / rate + mockConvertedFeeUsd)
    return { feeUsd, sourceAmount, destinationAmount: sum.destinationAmount }
}
jest.mock('@/hooks/useBridgeOfframpQuote', () => ({
    useBridgeOfframpQuote: ({
        currency,
        ...sum
    }: {
        currency: string | null
        sourceAmount?: string
        destinationAmount?: string
    }) => ({
        quote:
            currency && mockBankRate && (mockAmountQuote === 'ready' || !(sum.sourceAmount || sum.destinationAmount))
                ? { rate: mockBankRate, ...mockQuoteFor(Number(mockBankRate), sum) }
                : null,
        isFetching: false,
        isError: !!currency && (mockBankRateError || (mockAmountQuote === 'failed' && !!sum.sourceAmount)),
        refetch: jest.fn(),
    }),
}))

const mockUseGetExchangeRate = jest.fn()
jest.mock('@/hooks/useGetExchangeRate', () => ({
    __esModule: true,
    default: () => mockUseGetExchangeRate(),
}))

const mockUseLimitsValidation = jest.fn()
jest.mock('@/features/limits/hooks/useLimitsValidation', () => ({
    useLimitsValidation: (...args: any[]) => mockUseLimitsValidation(...args),
}))

jest.mock('@/features/limits/components/LimitsWarningCard', () => ({
    __esModule: true,
    default: (_props: any) => <div data-testid="limits-warning-card" />,
}))

jest.mock('@/features/limits/utils', () => ({
    overLimitAction: jest.requireActual('@/features/limits/utils').overLimitAction,
    getLimitsWarningCardProps: jest.fn(() => null),
}))

jest.mock('@/constants/zerodev.consts', () => ({
    PEANUT_WALLET_TOKEN_DECIMALS: 6,
    PEANUT_WALLET_CHAIN: { id: 42161 },
}))

// The token selector's context is app-level; the flow writes the scanned
// destination into it, so the test reads the writes off these mocks.
const mockSetSelectedChainID = jest.fn()
const mockSetSelectedTokenAddress = jest.fn()
const SOLANA_USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
const TRON_USDT = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t'
const mockSupportedChainsAndTokens: Record<string, { chainId: string; tokens: unknown[] }> = {}
let mockIsLoadingChains = false
jest.mock('@/context/tokenSelector.context', () => ({
    tokenSelectorContext: jest.requireActual('react').createContext({
        supportedChainsAndTokens: mockSupportedChainsAndTokens,
        get isLoadingChains() {
            return mockIsLoadingChains
        },
        setSelectedChainID: (...args: unknown[]) => mockSetSelectedChainID(...args),
        setSelectedTokenAddress: (...args: unknown[]) => mockSetSelectedTokenAddress(...args),
    }),
}))

jest.mock('@/constants/analytics.consts', () => ({
    ANALYTICS_EVENTS: {
        WITHDRAW_AMOUNT_ENTERED: 'withdraw_amount_entered',
    },
}))

// Mock complex UI components. A test that needs the real field's effects (its
// per-render reporting to the flow) sets mockUseRealAmountInput.
let mockUseRealAmountInput = false
jest.mock('@/components/Global/AmountInput', () => ({
    __esModule: true,
    default: (props: any) => {
        if (mockUseRealAmountInput) {
            const RealAmountInput = jest.requireActual('@/components/Global/AmountInput').default
            return <RealAmountInput {...props} />
        }
        return (
            <div data-testid="amount-input">
                <input
                    data-testid="amount-field"
                    data-symbol={props.primaryDenomination?.symbol}
                    value={props.initialAmount ?? ''}
                    onChange={(e) => {
                        props.setPrimaryAmount?.(e.target.value)
                        // the real component reports the converted value too
                        props.setSecondaryAmount?.(String(Number(e.target.value) / props.primaryDenomination.price))
                        props.onAmountEntered?.(e.target.value, props.primaryDenomination.symbol)
                    }}
                    disabled={props.disabled}
                />
                {props.walletBalance && <span data-testid="wallet-balance">{props.walletBalance}</span>}
                {!!props.balanceFillAmount && (
                    <button
                        data-testid="use-full-balance"
                        data-fill={String(props.balanceFillAmount)}
                        onClick={() => {
                            // real component floors to cents, then reports both ways
                            const filled = (Math.floor(props.balanceFillAmount * 100) / 100).toString()
                            props.onBalanceFilled?.(filled)
                            props.setPrimaryAmount?.(filled)
                        }}
                    >
                        Use full balance
                    </button>
                )}
            </div>
        )
    },
}))

jest.mock('@/components/Global/NavHeader', () => ({
    __esModule: true,
    default: (props: any) => (
        <div data-testid="nav-header">
            <span>{props.title}</span>
            {props.onPrev && (
                <button data-testid="nav-back" onClick={props.onPrev}>
                    Back
                </button>
            )}
        </div>
    ),
}))

jest.mock('@/components/0_Bruddle/Button', () => ({
    Button: (props: any) => (
        <button
            data-testid={props['data-testid'] ?? 'button'}
            onClick={props.onClick}
            disabled={props.disabled || props.loading}
            className={props.className}
        >
            {props.children}
        </button>
    ),
}))

// Native (?country=…) views are React.lazy'd. These stubs count mounts so the
// remount regression below can see a torn-down + rebuilt subtree.
const mockBankViewMounts = jest.fn()
jest.mock('../_withdraw-bank', () => {
    const NativeBankView = () => {
        React.useEffect(() => mockBankViewMounts(), [])
        return <div data-testid="native-bank-view" />
    }
    return { __esModule: true, default: NativeBankView }
})

jest.mock('@/components/AddWithdraw/AddWithdrawCountriesList', () => ({
    __esModule: true,
    default: () => <div data-testid="native-countries-list" />,
}))

// The method step's composition (saved accounts / country list) has its own
// suite — here it stands in as a probe for titles + flow wiring.
jest.mock('@/features/withdraw/views/WithdrawMethodView', () => ({
    WithdrawMethodView: (props: any) => {
        const [showAll] = jest.requireActual('nuqs').useQueryState('showAll')
        return (
            <div data-testid="withdraw-method-view" data-show-all={showAll}>
                <span data-testid="page-title">{props.pageTitle}</span>
                <button data-testid="method-view-back" onClick={props.onExit}>
                    Back
                </button>
                <button data-testid="method-view-choose" onClick={props.onMethodChosen}>
                    Choose
                </button>
            </div>
        )
    },
}))

// ---------- import component under test AFTER all mocks ----------
import WithdrawPage from '../page'
import {
    clearScannedDestination,
    stashScannedDestination,
    takeScannedDestination,
    withdrawScanEntryUrl,
} from '@/features/withdraw/destination'
import { PEANUT_WALLET_TOKEN } from '@/constants/wallet-token.consts'
import { getKillSwitches } from '@/features/kill-switches/kill-switches-store'
import { __testing as safeBackTesting } from '@/hooks/useSafeBack'

// ---------- helpers ----------

function setSearchParams(params: Record<string, string>) {
    mockSearchParams.clear()
    Object.entries(params).forEach(([k, v]) => mockSearchParams.set(k, v))
}

function createQueryClient() {
    return new QueryClient({
        defaultOptions: {
            queries: { retry: false, gcTime: 0 },
        },
    })
}

const mockOnUrlUpdate = jest.fn()

function renderWithdraw(params: Record<string, string> = {}) {
    setSearchParams(params)
    const queryClient = createQueryClient()
    return render(withdrawTree(params, queryClient))
}

// hasMemory: a URL write re-renders the page, as it does under Next.js. The
// adapter then renders again, and its queue reset (it runs on every render)
// would drop the writes under test.
function withdrawTree(params: Record<string, string>, queryClient: QueryClient, { hasMemory = false } = {}) {
    return (
        <NuqsTestingAdapter
            searchParams={params}
            onUrlUpdate={mockOnUrlUpdate}
            hasMemory={hasMemory}
            resetUrlUpdateQueueOnMount={!hasMemory}
        >
            <IntlWrapper>
                <QueryClientProvider client={queryClient}>
                    <WithdrawPage />
                </QueryClientProvider>
            </IntlWrapper>
        </NuqsTestingAdapter>
    )
}

// ---------- default mock values ----------

function applyDefaults() {
    mockSupportedChainsAndTokens.solana = {
        chainId: 'solana',
        tokens: [{ symbol: 'USDC', address: SOLANA_USDC }],
    }
    // Tron delivers USDT and no USDC — the token rule's fallback branch.
    mockSupportedChainsAndTokens.tron = { chainId: 'tron', tokens: [{ symbol: 'USDT', address: TRON_USDT }] }
    mockWithdrawFlow.error = { showError: false, errorMessage: '' }
    mockWithdrawFlow.selectedMethod = null
    mockWithdrawFlow.selectedBankAccount = null

    mockUseWallet.mockReturnValue({
        // component gates on the displayed `spendableBalance` (= maxDecimalAmount).
        spendableBalance: parseUnits('100', 6),
        formattedSpendableBalance: '100.00',
        // amount-aware: over-$100 entries are a true shortfall
        hasSufficientSpendableBalance: (amt: string | number) => Number(amt) <= 100,
    })

    mockUseGetExchangeRate.mockReturnValue({
        exchangeRate: '1',
    })

    mockUseLimitsValidation.mockReturnValue({
        isBlocking: false,
        isWarning: false,
        isLoading: false,
        currency: 'USD',
    })
}

// ---------- test suites ----------

beforeEach(() => {
    jest.clearAllMocks()
    mockSearchParams.clear()
    safeBackTesting.reset()
    applyDefaults()
    // clearAllMocks() resets call history but not implementations, so restore
    // the default country resolution here — tests that override it (GROUP 6)
    // then don't leak into later tests regardless of order or early failure.
    mockGetCountryFromAccount.mockReturnValue({ iso2: 'US', path: 'us' })
    mockGetOfframpConfigFromAccount.mockReturnValue({ currency: 'usd', paymentRail: 'ach' })
    mockBankRate = '0.9'
    mockBankRateError = false
    mockUseRealAmountInput = false
    mockIsLoadingChains = false
})

// ============================================================
// GROUP 1: Method Selection (?step absent → method step)
// ============================================================
describe('GROUP 1: Method Selection', () => {
    test('No step in the URL shows the method view', () => {
        renderWithdraw()

        expect(screen.getByTestId('withdraw-method-view')).toBeInTheDocument()
        expect(screen.getByTestId('page-title')).toHaveTextContent('Withdraw')
    })

    test('Method=bank from send flow shows the "Send" title', () => {
        renderWithdraw({ method: 'bank' })

        expect(screen.getByTestId('withdraw-method-view')).toBeInTheDocument()
        expect(screen.getByTestId('page-title')).toHaveTextContent('Send')
    })

    test('?step=amount with no method in flow memory falls back to the method view (guard)', () => {
        // refresh/deep-link into the amount step after the flow memory died —
        // the stepper guard resolves to method selection, never a dead screen
        renderWithdraw({ step: 'amount' })

        expect(screen.getByTestId('withdraw-method-view')).toBeInTheDocument()
        expect(screen.queryByTestId('amount-input')).not.toBeInTheDocument()
    })

    test('Choosing a method advances to the amount step in place', async () => {
        mockWithdrawFlow.selectedMethod = { type: 'bridge', countryPath: 'us' }
        renderWithdraw()

        fireEvent.click(screen.getByTestId('method-view-choose'))
        expect(await screen.findByTestId('amount-input')).toBeInTheDocument()
    })

    test('Back from method selection navigates to /home', () => {
        renderWithdraw()

        fireEvent.click(screen.getByTestId('method-view-back'))
        expect(mockRouterReplace).toHaveBeenCalledWith('/home')
    })

    // The exchange-rate widget's "Try it!" CTA lands here for users with a
    // balance; back used to reset to /home instead of the widget they came from.
    test('Back honours ?returnTo when the flow was entered from another screen', () => {
        renderWithdraw({ returnTo: '/profile/exchange-rate?from=USD&to=EUR' })

        fireEvent.click(screen.getByTestId('method-view-back'))
        expect(mockRouterReplace).toHaveBeenCalledWith('/profile/exchange-rate?from=USD&to=EUR')
        expect(mockRouterReplace).not.toHaveBeenCalledWith('/home')
    })

    test('Back ignores an off-origin ?returnTo and still resets to /home', () => {
        renderWithdraw({ returnTo: 'https://evil.example/phish' })

        fireEvent.click(screen.getByTestId('method-view-back'))
        expect(mockRouterReplace).toHaveBeenCalledWith('/home')
    })

    test('Back from the send flow still goes to /send, ignoring ?returnTo', () => {
        renderWithdraw({ method: 'bank', returnTo: '/profile/exchange-rate' })

        fireEvent.click(screen.getByTestId('method-view-back'))
        expect(mockRouterReplace).toHaveBeenCalledWith('/send')
        expect(mockRouterPush).not.toHaveBeenCalled()
    })

    // Regression: this branch used to router.push('/send') over the retained
    // /withdraw?method=bank entry, so send's safe-back popped right back into
    // the withdraw step — Back looped instead of unwinding (TASK-22424).
    test('Back from bank send method selection pops in-app history, not push', () => {
        window.history.pushState({}, '', '/withdraw?method=bank')
        renderWithdraw({ method: 'bank' })

        fireEvent.click(screen.getByTestId('method-view-back'))
        expect(mockRouterBack).toHaveBeenCalledTimes(1)
        expect(mockRouterPush).not.toHaveBeenCalled()
    })

    test('Back from bank send method selection replaces to /send on a cold deep link', () => {
        renderWithdraw({ method: 'bank' })

        fireEvent.click(screen.getByTestId('method-view-back'))
        expect(mockRouterReplace).toHaveBeenCalledWith('/send')
        expect(mockRouterPush).not.toHaveBeenCalled()
    })
})

// ============================================================
// GROUP 2: Amount Input (?step=amount)
// ============================================================
describe('GROUP 2: Amount Input', () => {
    test('With method selected shows amount input and continue button', () => {
        mockWithdrawFlow.selectedMethod = { type: 'bridge', countryPath: 'us' }
        renderWithdraw({ step: 'amount' })

        expect(screen.getByTestId('amount-input')).toBeInTheDocument()
        expect(screen.getByText('Continue')).toBeInTheDocument()
        expect(screen.getByText('Amount to withdraw')).toBeInTheDocument()
    })

    test('The URL amount pre-fills the input (refresh-safe)', () => {
        mockWithdrawFlow.selectedMethod = { type: 'bridge', countryPath: 'us' }
        renderWithdraw({ step: 'amount', amount: '42' })

        expect(screen.getByTestId('amount-field')).toHaveValue('42')
    })
})

// ============================================================
// GROUP 2b: bank amount typed in EUR, GBP, MXN or COP (TASK-23054)
// ============================================================
describe('GROUP 2b: bank amount typed in its currency', () => {
    beforeEach(() => {
        mockWithdrawFlow.selectedMethod = { type: 'bridge', countryPath: 'germany' }
        mockWithdrawFlow.selectedBankAccount = { id: 'acc-de', type: 'iban', details: { countryName: 'germany' } }
        mockGetOfframpConfigFromAccount.mockReturnValue({ currency: 'eur', paymentRail: 'sepa' })
        mockGetCountryFromAccount.mockReturnValue({ iso2: 'DE', path: 'germany' })
    })

    test('the field takes the bank amount in EUR', () => {
        renderWithdraw({ step: 'amount' })

        expect(screen.getByTestId('amount-field')).toHaveAttribute('data-symbol', 'EUR')
    })

    test('Continue hands the bank amount to the review, never as ?amount=', async () => {
        renderWithdraw({ step: 'amount' })

        fireEvent.change(screen.getByTestId('amount-field'), { target: { value: '90' } })
        fireEvent.click(screen.getByText('Continue'))

        await waitFor(() => expect(mockRouterPush).toHaveBeenCalled())
        const pushed = mockRouterPush.mock.calls.at(-1)?.[0] as string
        expect(pushed).toContain('destinationAmount=90')
        expect(pushed).not.toMatch(/[?&]amount=/)
    })

    // Staging, 2026-09-24: EUR 5 showed ≈ USD 5.71 and Continue did nothing. The
    // real field re-reported the amount on every render of the page, each report
    // wrote the URL, and in Next.js a URL write restores the router and discards
    // the navigation still in flight: Continue re-renders the page (setError), so
    // its push to the review never landed.
    test('Continue from a typed EUR amount reaches the review: a re-render writes no URL', async () => {
        mockUseRealAmountInput = true
        mockBankRate = '0.875'
        const params = { step: 'amount' }
        // drop URL updates earlier tests left queued: this adapter does not reset
        // its queue on render, so they would land in this test
        render(<NuqsTestingAdapter>{null}</NuqsTestingAdapter>).unmount()
        setSearchParams(params)
        const queryClient = createQueryClient()
        const view = render(withdrawTree(params, queryClient, { hasMemory: true }))
        const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 300)))

        fireEvent.change(screen.getByRole('textbox'), { target: { value: '5' } })
        await settle()
        expect(mockOnUrlUpdate.mock.calls.at(-1)?.[0].queryString).toContain('destinationAmount=5')
        const writesAfterTyping = mockOnUrlUpdate.mock.calls.length

        view.rerender(withdrawTree(params, queryClient, { hasMemory: true }))
        await settle()
        expect(mockOnUrlUpdate.mock.calls.length).toBe(writesAfterTyping)

        fireEvent.click(screen.getByText('Continue'))

        expect(mockRouterPush).toHaveBeenCalledWith('/withdraw/germany/bank?account=acc-de&destinationAmount=5')
    })

    // Screen capture, 2026-11-03: Continue tapped while the typed amount was still
    // on its way to the URL. The write landed after the push and discarded it.
    test('Continue tapped before the typed EUR amount reaches the URL navigates once it has', async () => {
        mockUseRealAmountInput = true
        mockBankRate = '0.875'
        const params = { step: 'amount' }
        render(<NuqsTestingAdapter>{null}</NuqsTestingAdapter>).unmount()
        setSearchParams(params)
        render(withdrawTree(params, createQueryClient(), { hasMemory: true }))

        fireEvent.change(screen.getByRole('textbox'), { target: { value: '5' } })
        fireEvent.click(screen.getByText('Continue'))

        expect(mockRouterPush).not.toHaveBeenCalled()
        await waitFor(() =>
            expect(mockRouterPush).toHaveBeenCalledWith('/withdraw/germany/bank?account=acc-de&destinationAmount=5')
        )
        const writes = mockOnUrlUpdate.mock.invocationCallOrder.filter((_, call) =>
            mockOnUrlUpdate.mock.calls[call][0].queryString.includes('destinationAmount=5')
        )
        expect(writes.length).toBeGreaterThan(0)
        expect(Math.max(...writes)).toBeLessThan(mockRouterPush.mock.invocationCallOrder[0])
    })

    test('Back tapped while that Continue still waits keeps the user off the review', async () => {
        mockUseRealAmountInput = true
        mockBankRate = '0.875'
        const params = { step: 'amount' }
        render(<NuqsTestingAdapter>{null}</NuqsTestingAdapter>).unmount()
        setSearchParams(params)
        render(withdrawTree(params, createQueryClient(), { hasMemory: true }))

        fireEvent.change(screen.getByRole('textbox'), { target: { value: '5' } })
        fireEvent.click(screen.getByText('Continue'))
        fireEvent.click(screen.getByTestId('nav-back'))
        await act(() => new Promise((resolve) => setTimeout(resolve, 300)))

        expect(mockOnUrlUpdate).toHaveBeenCalled()
        expect(mockRouterPush).not.toHaveBeenCalled()
    })

    // Hugo, 2026-09-25: an amount typed in USD leads with USD on the review. It
    // is handed on as the USD typed, exact, not re-quoted from its EUR equivalent.
    test('a USD amount typed after the currency toggle is handed on as ?amount=', async () => {
        mockUseRealAmountInput = true
        mockBankRate = '0.9'
        const params = { step: 'amount' }
        render(<NuqsTestingAdapter>{null}</NuqsTestingAdapter>).unmount()
        setSearchParams(params)
        render(withdrawTree(params, createQueryClient(), { hasMemory: true }))
        const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 300)))

        fireEvent.click(screen.getByRole('button', { name: /switch currency/i }))
        fireEvent.change(screen.getByRole('textbox'), { target: { value: '50' } })
        await settle()
        fireEvent.click(screen.getByText('Continue'))

        const pushed = mockRouterPush.mock.calls.at(-1)?.[0] as string
        expect(pushed).toContain('amount=50')
        expect(pushed).not.toContain('destinationAmount')
        // the amount step's own URL keeps the toggle and the USD, for back and refresh
        const written = mockOnUrlUpdate.mock.calls.at(-1)?.[0].queryString as string
        expect(written).toContain('amountCurrency=usd')
        expect(written).toContain('amount=50')
    })

    test('back from the review restores a bank-currency entry in that currency', async () => {
        mockUseRealAmountInput = true
        mockBankRate = '0.9'
        const params = { step: 'amount', destinationAmount: '90' }
        render(<NuqsTestingAdapter>{null}</NuqsTestingAdapter>).unmount()
        setSearchParams(params)
        render(withdrawTree(params, createQueryClient(), { hasMemory: true }))

        expect(screen.getByRole('textbox')).toHaveValue('90')
        fireEvent.click(screen.getByText('Continue'))
        expect(mockRouterPush.mock.calls.at(-1)?.[0]).toBe('/withdraw/germany/bank?account=acc-de&destinationAmount=90')
    })

    test('back from the review restores the field in USD with the USD typed', async () => {
        mockUseRealAmountInput = true
        mockBankRate = '0.9'
        const params = { step: 'amount', amount: '50', amountCurrency: 'usd', destinationAmount: '45' }
        render(<NuqsTestingAdapter>{null}</NuqsTestingAdapter>).unmount()
        setSearchParams(params)
        render(withdrawTree(params, createQueryClient(), { hasMemory: true }))

        expect(screen.getByRole('textbox')).toHaveValue('50')
        fireEvent.click(screen.getByText('Continue'))
        expect(mockRouterPush.mock.calls.at(-1)?.[0]).toBe('/withdraw/germany/bank?account=acc-de&amount=50')
    })

    test('the checks run on the USD it converts to: 90 EUR at 0.9 is 100 USD, the whole balance', () => {
        renderWithdraw({ step: 'amount' })

        fireEvent.change(screen.getByTestId('amount-field'), { target: { value: '91' } })

        // short: "Add $X" takes Continue's place (TASK-25467)
        expect(screen.queryByText('Continue')).not.toBeInTheDocument()
        expect(screen.getByTestId('withdraw-add-money')).toBeInTheDocument()
    })

    test('a failed rate refresh keeps the field open with the last rate', () => {
        mockBankRateError = true
        renderWithdraw({ step: 'amount' })

        expect(screen.getByTestId('amount-field')).toHaveAttribute('data-symbol', 'EUR')
    })

    // One rate for the amount and the minimum: the old second rate call answered
    // '1' on failure and made the COP minimum $4,000.
    test('the minimum converts with the same quote rate: £2 at 0.79 is under the £3 minimum', () => {
        const bridgeUtils = jest.requireMock('@/utils/bridge.utils')
        bridgeUtils.getMinimumAmount.mockImplementation((iso2: string) => (iso2 === 'GB' ? 3 : 1))
        try {
            mockGetOfframpConfigFromAccount.mockReturnValue({ currency: 'gbp', paymentRail: 'faster_payments' })
            mockGetCountryFromAccount.mockReturnValue({ iso2: 'GB', path: 'united-kingdom' })
            mockBankRate = '0.79'
            renderWithdraw({ step: 'amount' })

            fireEvent.change(screen.getByTestId('amount-field'), { target: { value: '2' } })
            expect(screen.getByText('Continue')).toBeDisabled()

            fireEvent.change(screen.getByTestId('amount-field'), { target: { value: '4' } })
            expect(screen.getByText('Continue')).not.toBeDisabled()
            expect(mockUseGetExchangeRate).not.toHaveBeenCalled()
        } finally {
            bridgeUtils.getMinimumAmount.mockImplementation(() => 1)
        }
    })

    // The minimum is compared in the currency the user types: exactly 50 MXN
    // passes. The old check converted it to USD at the quote rate and rounded
    // up, so 50 MXN at 18.2 needed $3 — 54.60 MXN.
    test.each([
        ['mxn', 'spei', 'MX', 'mexico', '18.2', '49.99', '50', 'MX$50'],
        ['gbp', 'faster_payments', 'GB', 'united-kingdom', '0.79', '2.99', '3', '£3'],
        ['cop', 'bre_b', 'CO', 'colombia', '3900', '3999.99', '4000', 'Col$4,000'],
    ])(
        '%s: the payout minimum at the boundary, in the typed currency',
        async (currency, paymentRail, iso2, path, rate, below, minimum, shown) => {
            const minimums: Record<string, number> = { MX: 50, GB: 3, CO: 4000 }
            const bridgeUtils = jest.requireMock('@/utils/bridge.utils')
            bridgeUtils.getMinimumAmount.mockImplementation((code: string) => minimums[code] ?? 1)
            try {
                mockGetOfframpConfigFromAccount.mockReturnValue({ currency, paymentRail })
                mockGetCountryFromAccount.mockReturnValue({ iso2, path })
                mockBankRate = rate
                renderWithdraw({ step: 'amount' })

                fireEvent.change(screen.getByTestId('amount-field'), { target: { value: below } })
                expect(screen.getByText('Continue')).toBeDisabled()
                await waitFor(() =>
                    expect(mockSetError).toHaveBeenCalledWith({
                        showError: true,
                        errorMessage: `Minimum withdrawal is ${shown}.`,
                    })
                )

                fireEvent.change(screen.getByTestId('amount-field'), { target: { value: minimum } })
                expect(screen.getByText('Continue')).not.toBeDisabled()
            } finally {
                bridgeUtils.getMinimumAmount.mockImplementation(() => 1)
            }
        }
    )

    test('a mid-typing "90." is handed on as 90', async () => {
        renderWithdraw({ step: 'amount' })

        fireEvent.change(screen.getByTestId('amount-field'), { target: { value: '90.' } })
        fireEvent.click(screen.getByText('Continue'))

        await waitFor(() =>
            expect(mockRouterPush).toHaveBeenCalledWith('/withdraw/germany/bank?account=acc-de&destinationAmount=90')
        )
    })

    test('waits for the rate before opening the field', () => {
        mockBankRate = null
        renderWithdraw({ step: 'amount' })

        expect(screen.queryByTestId('amount-input')).not.toBeInTheDocument()
    })

    test('a US account keeps the USD amount', () => {
        mockGetOfframpConfigFromAccount.mockReturnValue({ currency: 'usd', paymentRail: 'ach' })
        renderWithdraw({ step: 'amount' })

        expect(screen.getByTestId('amount-field')).toHaveAttribute('data-symbol', '$')
    })
})

// ============================================================
// GROUP 3: Amount Validation
// ============================================================
describe('GROUP 3: Amount Validation', () => {
    test('Empty amount disables continue button', () => {
        mockWithdrawFlow.selectedMethod = { type: 'bridge', countryPath: 'us' }
        renderWithdraw({ step: 'amount' })

        const continueBtn = screen.getByText('Continue')
        expect(continueBtn).toBeDisabled()
    })

    test('Error state shows the error banner', () => {
        mockWithdrawFlow.selectedMethod = { type: 'bridge', countryPath: 'us' }
        mockWithdrawFlow.error = { showError: true, errorMessage: 'Not enough balance. Add money to continue.' }
        renderWithdraw({ step: 'amount' })

        expect(screen.getByTestId('error-alert')).toHaveTextContent('Not enough balance. Add money to continue.')
    })

    test('Error hidden when limits blocking card is displayed (fiat)', () => {
        mockWithdrawFlow.selectedMethod = { type: 'bridge', countryPath: 'us' }
        mockWithdrawFlow.error = { showError: true, errorMessage: 'Some error' }
        mockUseLimitsValidation.mockReturnValue({
            isBlocking: true,
            isWarning: false,
            isLoading: false,
            currency: 'USD',
        })
        const { getLimitsWarningCardProps } = require('@/features/limits/utils')
        getLimitsWarningCardProps.mockReturnValue({
            variant: 'error',
            message: 'Monthly limit exceeded',
        })

        renderWithdraw({ step: 'amount' })

        // the banner yields to the limits card — the card is the one reason shown
        expect(screen.queryByTestId('error-alert')).not.toBeInTheDocument()
        expect(screen.getByTestId('limits-warning-card')).toBeInTheDocument()
    })

    // The crypto amount step lives on /withdraw/crypto, after the destination.
    // Every URL that still names it here forwards there, and renders nothing on
    // the way: the Withdraw method list or an amount step flashed for a few
    // frames before the forward landed (TASK-23054).
    describe('crypto entries forward to /withdraw/crypto', () => {
        test.each([
            ['Send → Crypto', { method: 'crypto' }, null, '/withdraw/crypto?method=crypto'],
            [
                'an old send amount-step link',
                { method: 'crypto', step: 'amount', amount: '25' },
                null,
                '/withdraw/crypto?method=crypto&amount=25',
            ],
            [
                'an old withdraw amount-step link',
                { step: 'amount', amount: '0.4' },
                { type: 'crypto' },
                '/withdraw/crypto?amount=0.4',
            ],
        ])('%s renders nothing and replaces to the crypto flow', (_case, params, method, target) => {
            mockWithdrawFlow.selectedMethod = method
            const { container } = renderWithdraw(params)

            expect(container).toBeEmptyDOMElement()
            expect(mockRouterReplace).toHaveBeenCalledWith(target)
            expect(mockRouterPush).not.toHaveBeenCalled()
        })

        // /withdraw keeps its layout mounted, so a crypto entry can arrive with a
        // bank method left in flow memory. The entry names the rail, so the bank
        // method and its saved account go.
        test('replaces a bank method left selected, and its saved account', () => {
            mockWithdrawFlow.selectedMethod = { type: 'bridge', countryPath: 'us' }

            const { container } = renderWithdraw({ method: 'crypto', step: 'amount', amount: '0.5' })

            expect(container).toBeEmptyDOMElement()
            expect(mockSetSelectedMethod).toHaveBeenCalledWith({
                type: 'crypto',
                title: 'Crypto',
                countryPath: undefined,
            })
            expect(mockSetSelectedBankAccount).toHaveBeenCalledWith(null)
        })
    })

    describe('a destination scanned into the flow (TASK-22251)', () => {
        // Real, publicly known addresses. The uppercase L is the character a
        // lowercasing pass would destroy — it must reach the recipient step intact.
        const SOLANA_ADDRESS = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM'
        const SECOND_SOLANA_ADDRESS = 'DRpbCBMxVnDK7maPM5tGv6MvB3v1sRMC86PZ8okm21hy'
        const TRON_ADDRESS = 'TJRyWwFs9wTFGZg3JbrVriFbNfCug5tDeC'
        const scanEntry = (scan: string) => ({ method: 'crypto', step: 'amount', amount: '25', scan })

        const scanInto = (address: string) => {
            const id = stashScannedDestination(address, 'solana')
            if (!id) throw new Error('expected a payable destination')
            return id
        }

        beforeEach(() => {
            clearScannedDestination()
            mockWithdrawFlow.selectedMethod = { type: 'crypto' }
        })

        test('seeds the pay screen with the scanned address, its chain and token', () => {
            renderWithdraw(scanEntry(scanInto(SOLANA_ADDRESS)))

            expect(mockSetSelectedChainID).toHaveBeenCalledWith('solana')
            expect(mockSetSelectedTokenAddress).toHaveBeenCalledWith(SOLANA_USDC)
            expect(mockSetRecipient).toHaveBeenCalledWith({ name: undefined, address: SOLANA_ADDRESS })
            expect(mockSetIsValidRecipient).toHaveBeenCalledWith(true)
            // the pay screen's pickers keep to Solana for a Solana address, the chain it names
            expect(mockSetScannedRecipient).toHaveBeenCalledWith({ addressFamily: 'solana', chainId: 'solana' })
            expect(mockRouterReplace).toHaveBeenCalledWith('/withdraw/crypto?method=crypto&amount=25')
        })

        // Tron has no USDC, so the token rule falls back to the chain's only
        // token. Scanning one must not land the recipient step on a token Rhino
        // cannot deliver there.
        test('a scanned Tron address seeds Tron and its USDT', () => {
            const id = stashScannedDestination(TRON_ADDRESS, 'tron')
            if (!id) throw new Error('expected a payable destination')

            renderWithdraw(scanEntry(id))

            expect(mockSetSelectedChainID).toHaveBeenCalledWith('tron')
            expect(mockSetSelectedTokenAddress).toHaveBeenCalledWith(TRON_USDT)
            expect(mockSetRecipient).toHaveBeenCalledWith({ name: undefined, address: TRON_ADDRESS })
        })

        test('carries the address onward in process, never in the next URL', () => {
            renderWithdraw(scanEntry(scanInto(SOLANA_ADDRESS)))

            expect(mockRouterReplace).toHaveBeenCalledTimes(1)
            expect(mockRouterReplace.mock.calls[0][0]).not.toContain(SOLANA_ADDRESS)
        })

        // /withdraw keeps its layout mounted, so scanning from a bank withdrawal's
        // amount step arrives with that bank method still in flow memory. The scan
        // names the rail: without this, Continue follows the old bank route and the
        // scanned address is dropped.
        test('replaces a bank method the user left selected, and its saved account', () => {
            mockWithdrawFlow.selectedMethod = { type: 'bridge', countryPath: 'spain' }

            renderWithdraw(scanEntry(scanInto(SOLANA_ADDRESS)))

            expect(mockSetSelectedMethod).toHaveBeenCalledWith({
                type: 'crypto',
                title: 'Crypto',
                countryPath: undefined,
            })
            expect(mockSetSelectedBankAccount).toHaveBeenCalledWith(null)
        })

        // Same mounted layout: a second scan navigates without remounting, so the
        // flow must follow the new scan id rather than keep the first destination.
        test('a second scan wins over the first', () => {
            scanInto(SOLANA_ADDRESS)
            const second = scanInto(SECOND_SOLANA_ADDRESS)

            renderWithdraw(scanEntry(second))

            expect(mockSetRecipient).toHaveBeenCalledWith({ name: undefined, address: SECOND_SOLANA_ADDRESS })
            expect(mockSetRecipient).not.toHaveBeenCalledWith({ name: undefined, address: SOLANA_ADDRESS })
        })

        // Only the scan that stashed it gets it back. A withdrawal the user
        // started themselves, or a URL left over from an earlier scan, does not.
        test.each([
            ['the entry names no scan', undefined],
            ['the entry names a scan that is over', 'scan-does-not-exist'],
        ])('seeds nothing when %s', (_case, scan) => {
            scanInto(SOLANA_ADDRESS)

            renderWithdraw({ method: 'crypto', step: 'amount', amount: '25', ...(scan ? { scan } : {}) })

            expect(mockSetRecipient).not.toHaveBeenCalled()
            expect(mockSetIsValidRecipient).not.toHaveBeenCalled()
            expect(mockRouterReplace).toHaveBeenCalledWith('/withdraw/crypto?method=crypto&amount=25')
        })

        test('hands the destination over once, so arriving again cannot re-apply it', () => {
            const id = scanInto(SOLANA_ADDRESS)

            renderWithdraw(scanEntry(id)).unmount()
            mockSetRecipient.mockClear()
            renderWithdraw(scanEntry(id))

            expect(mockSetRecipient).not.toHaveBeenCalled()
        })

        test('leaves the step to its defaults when the chain list has no token yet', () => {
            // A recipient marked valid with no token to send is a broken review
            // step, so an unresolved chain seeds nothing at all.
            mockSupportedChainsAndTokens.solana = { chainId: 'solana', tokens: [] }

            renderWithdraw(scanEntry(scanInto(SOLANA_ADDRESS)))

            expect(mockSetSelectedChainID).not.toHaveBeenCalled()
            expect(mockSetSelectedTokenAddress).not.toHaveBeenCalled()
            expect(mockSetRecipient).not.toHaveBeenCalled()
            expect(mockSetIsValidRecipient).not.toHaveBeenCalled()
        })

        // The token comes from the chain list, so the scan waits for it rather
        // than being consumed with nothing to seed.
        test('holds the scan while the chain list loads', () => {
            mockIsLoadingChains = true
            const id = scanInto(SOLANA_ADDRESS)

            renderWithdraw(scanEntry(id))

            expect(mockSetRecipient).not.toHaveBeenCalled()
            expect(mockRouterReplace).not.toHaveBeenCalled()
            expect(takeScannedDestination(id)).toEqual(expect.objectContaining({ address: SOLANA_ADDRESS }))
        })
    })

    // A signed-in scan of an EVM address, an ENS name or an EIP-681 request
    // enters here too (TASK-23974). A bare address names no network.
    describe('a scanned EVM destination (TASK-23974)', () => {
        const EVM_ADDRESS = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed'
        const BASE_USDC = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913'
        const BASE_ETH = '0x0000000000000000000000000000000000000000'
        const entryParams = (url: string) => Object.fromEntries(new URLSearchParams(url.split('?')[1]))

        beforeEach(() => {
            clearScannedDestination()
            mockWithdrawFlow.selectedMethod = { type: 'crypto' }
            mockSupportedChainsAndTokens['8453'] = {
                chainId: '8453',
                tokens: [
                    { symbol: 'ETH', address: BASE_ETH },
                    { symbol: 'USDC', address: BASE_USDC },
                ],
            }
        })

        // Set here because the pay screen keeps the selection it finds: a
        // Solana chain left in the app-wide selector would be offered to the
        // EVM address. The pay screen opens for it, with EVM networks only.
        test('a bare address starts on USDC on Arbitrum and opens the pay screen for an EVM recipient', () => {
            const id = stashScannedDestination(EVM_ADDRESS)!

            renderWithdraw(entryParams(withdrawScanEntryUrl(id)))

            expect(mockSetSelectedChainID).toHaveBeenCalledWith('42161')
            expect(mockSetSelectedTokenAddress).toHaveBeenCalledWith(PEANUT_WALLET_TOKEN)
            expect(mockSetRecipient).toHaveBeenCalledWith({ name: undefined, address: EVM_ADDRESS })
            expect(mockSetIsValidRecipient).toHaveBeenCalledWith(true)
            expect(mockSetScannedRecipient).toHaveBeenCalledWith({ addressFamily: 'evm' })
            expect(mockRouterReplace).toHaveBeenCalledWith('/withdraw/crypto?method=crypto')
            expect(mockRouterReplace.mock.calls[0][0]).not.toContain(EVM_ADDRESS)
        })

        test('an ENS name arrives with the name beside its address', () => {
            const id = stashScannedDestination(EVM_ADDRESS, undefined, { name: 'alice.eth' })!

            renderWithdraw(entryParams(withdrawScanEntryUrl(id)))

            expect(mockSetRecipient).toHaveBeenCalledWith({ name: 'alice.eth', address: EVM_ADDRESS })
        })

        // The kill-switch locks the pickers to USDC on Arbitrum; the scan still opens the pay screen.
        test('under the kill-switch the scan still opens the pay screen on Arbitrum', () => {
            const lock = jest.replaceProperty(getKillSwitches(), 'disableXchainWithdraw', true)
            try {
                const id = stashScannedDestination(EVM_ADDRESS)!

                renderWithdraw(entryParams(withdrawScanEntryUrl(id)))

                expect(mockSetSelectedChainID).toHaveBeenCalledWith('42161')
                expect(mockSetScannedRecipient).toHaveBeenCalledWith({ addressFamily: 'evm' })
            } finally {
                lock.restore()
            }
        })

        test('an EIP-681 request on Base seeds Base, its USDC and the amount', () => {
            const id = stashScannedDestination(EVM_ADDRESS, '8453', { tokenSymbol: 'USDC', tokenAddress: BASE_USDC })!

            renderWithdraw(entryParams(withdrawScanEntryUrl(id, { tokenSymbol: 'USDC', amount: '10' })))

            expect(mockSetSelectedChainID).toHaveBeenCalledWith('8453')
            expect(mockSetSelectedTokenAddress).toHaveBeenCalledWith(BASE_USDC)
            // the requested pair travels with the scan, so the pay screen can hold to it
            expect(mockSetScannedRecipient).toHaveBeenCalledWith({
                addressFamily: 'evm',
                chainId: '8453',
                tokenAddress: BASE_USDC,
            })
            expect(mockRouterReplace).toHaveBeenCalledWith('/withdraw/crypto?method=crypto&amount=10')
            expect(mockRouterReplace.mock.calls[0][0]).not.toContain(EVM_ADDRESS)
        })

        // The amount step takes USD, so an ETH amount would be read as dollars.
        test('an EIP-681 request for ETH seeds ETH and leaves the amount to the user', () => {
            const id = stashScannedDestination(EVM_ADDRESS, '8453', { tokenSymbol: 'ETH' })!

            renderWithdraw(entryParams(withdrawScanEntryUrl(id, { tokenSymbol: 'ETH', amount: '0.1' })))

            expect(mockSetSelectedTokenAddress).toHaveBeenCalledWith(BASE_ETH)
            expect(mockSetScannedRecipient).toHaveBeenCalledWith({
                addressFamily: 'evm',
                chainId: '8453',
                tokenAddress: BASE_ETH,
            })
            expect(mockRouterReplace).toHaveBeenCalledWith('/withdraw/crypto?method=crypto')
        })

        // `ethereum:<address>@8453` with no value or transfer asks for no asset:
        // the chain is the request, and the token stays the user's pick.
        test('a request that names only its network keeps the network and asks for no token', () => {
            const id = stashScannedDestination(EVM_ADDRESS, '8453')!

            renderWithdraw(entryParams(withdrawScanEntryUrl(id)))

            expect(mockSetSelectedChainID).toHaveBeenCalledWith('8453')
            expect(mockSetSelectedTokenAddress).toHaveBeenCalledWith(BASE_USDC)
            expect(mockSetScannedRecipient).toHaveBeenCalledWith({ addressFamily: 'evm', chainId: '8453' })
        })

        // Several contracts can share a symbol: the request's exact contract is
        // seeded, not the first one with its symbol (Chip, #3796).
        test('an EIP-681 request seeds the exact contract it names', () => {
            const BASE_BRIDGED_USDC = '0x7f5c764cbc14f9669b88837ca1490cca17c31607'
            mockSupportedChainsAndTokens['8453'].tokens.push({ symbol: 'USDC', address: BASE_BRIDGED_USDC })
            const id = stashScannedDestination(EVM_ADDRESS, '8453', {
                tokenSymbol: 'USDC',
                tokenAddress: BASE_BRIDGED_USDC,
            })!

            renderWithdraw(entryParams(withdrawScanEntryUrl(id, { tokenSymbol: 'USDC', amount: '10' })))

            expect(mockSetSelectedTokenAddress).toHaveBeenCalledWith(BASE_BRIDGED_USDC)
            expect(mockSetScannedRecipient).toHaveBeenCalledWith(
                expect.objectContaining({ chainId: '8453', tokenAddress: BASE_BRIDGED_USDC })
            )
        })

        // A request is paid in the token it asks for or not at all: a token the
        // chain's list lacks seeds nothing, instead of USDC in its place.
        test('an EIP-681 request for a token the chain list lacks seeds no destination', () => {
            const id = stashScannedDestination(EVM_ADDRESS, '8453', { tokenSymbol: 'USDT' })!

            renderWithdraw(entryParams(withdrawScanEntryUrl(id, { tokenSymbol: 'USDT', amount: '10' })))

            expect(mockSetSelectedTokenAddress).not.toHaveBeenCalled()
            expect(mockSetRecipient).not.toHaveBeenCalled()
            expect(mockSetIsValidRecipient).not.toHaveBeenCalledWith(true)
            expect(mockRouterReplace).toHaveBeenCalledWith('/withdraw/crypto?method=crypto&amount=10')
        })
    })

    test('Manteca method carries the amount into the manteca flow (TASK-21664)', () => {
        mockWithdrawFlow.selectedMethod = { type: 'manteca', countryPath: 'argentina', title: 'Bank Transfer' }

        renderWithdraw({ step: 'amount', amount: '50' })

        fireEvent.click(screen.getByText('Continue'))
        expect(mockRouterPush).toHaveBeenCalledWith(expect.stringContaining('/withdraw/manteca'))
        expect(mockRouterPush).toHaveBeenCalledWith(expect.stringContaining('country=argentina'))
        expect(mockRouterPush).toHaveBeenCalledWith(expect.stringContaining('amount=50'))
    })

    test('Bank withdrawal keeps the $1 minimum for sub-$1 amounts', async () => {
        mockWithdrawFlow.selectedMethod = { type: 'bridge', countryPath: 'us' }

        renderWithdraw({ step: 'amount', amount: '0.5' })

        expect(screen.getByText('Continue')).toBeDisabled()
        // validation is debounced 300ms behind typing
        await waitFor(() =>
            expect(mockSetError).toHaveBeenCalledWith({
                showError: true,
                errorMessage: 'Minimum withdrawal is $1.',
            })
        )
    })

    test('Marks the amount as a max withdrawal, and unmarks it on any edit', () => {
        // The flag is what lets the crypto path settle the sub-cent remainder
        // the displayed 2 decimals leave behind (TASK-21899).
        mockWithdrawFlow.selectedMethod = { type: 'bridge', countryPath: 'us' }
        mockUseWallet.mockReturnValue({
            spendableBalance: parseUnits('12.345678', 6),
            formattedSpendableBalance: '12.34',
            hasSufficientSpendableBalance: (amt: string | number) => Number(amt) <= 12.345678,
        })

        renderWithdraw({ step: 'amount' })

        fireEvent.click(screen.getByTestId('use-full-balance'))
        expect(mockSetIsMaxWithdrawal).toHaveBeenLastCalledWith(true)

        fireEvent.change(screen.getByTestId('amount-field'), { target: { value: '5' } })
        expect(mockSetIsMaxWithdrawal).toHaveBeenLastCalledWith(false)
    })

    test('Hands down the full-precision balance while the field shows cents', () => {
        // The flow passes the number its own validation compares against, not
        // the rounded label; the input is what floors it for display, and the
        // crypto path recovers the remainder from the flag (TASK-21899).
        mockWithdrawFlow.selectedMethod = { type: 'bridge', countryPath: 'us' }
        mockUseWallet.mockReturnValue({
            spendableBalance: parseUnits('12.345678', 6),
            formattedSpendableBalance: '12.34',
            hasSufficientSpendableBalance: (amt: string | number) => Number(amt) <= 12.345678,
        })

        renderWithdraw({ step: 'amount' })
        expect(screen.getByTestId('use-full-balance')).toHaveAttribute('data-fill', '12.345678')

        fireEvent.click(screen.getByTestId('use-full-balance'))

        expect(screen.getByTestId('amount-field')).toHaveValue('12.34')
        expect(screen.getByText('Continue')).not.toBeDisabled()
    })

    test('Full balance passes validation and continues with that amount', async () => {
        mockWithdrawFlow.selectedMethod = { type: 'bridge', countryPath: 'us' }

        renderWithdraw({ step: 'amount' })
        fireEvent.click(screen.getByTestId('use-full-balance'))

        const continueBtn = screen.getByText('Continue')
        expect(continueBtn).not.toBeDisabled()

        fireEvent.click(continueBtn)
        await waitFor(() => expect(mockRouterPush).toHaveBeenCalledWith('/withdraw/us?step=form&amount=100'))
    })

    test('Full balance below the method minimum keeps Continue disabled', async () => {
        mockWithdrawFlow.selectedMethod = { type: 'bridge', countryPath: 'us' }
        mockUseWallet.mockReturnValue({
            spendableBalance: parseUnits('0.5', 6),
            formattedSpendableBalance: '0.50',
            hasSufficientSpendableBalance: (amt: string | number) => Number(amt) <= 0.5,
        })

        renderWithdraw({ step: 'amount' })
        fireEvent.click(screen.getByTestId('use-full-balance'))

        expect(screen.getByText('Continue')).toBeDisabled()
        // validation is debounced 300ms behind typing
        await waitFor(() =>
            expect(mockSetError).toHaveBeenCalledWith({
                showError: true,
                errorMessage: 'Minimum withdrawal is $1.',
            })
        )
    })

    test('No fill action while the balance is still loading', () => {
        mockWithdrawFlow.selectedMethod = { type: 'bridge', countryPath: 'us' }
        mockUseWallet.mockReturnValue({
            spendableBalance: undefined,
            formattedSpendableBalance: '0.00',
            hasSufficientSpendableBalance: () => false,
        })

        renderWithdraw({ step: 'amount' })

        expect(screen.queryByTestId('use-full-balance')).not.toBeInTheDocument()
        expect(screen.getByText('Continue')).toBeDisabled()
    })
})

// ============================================================
// GROUP 4: Limits Validation
// ============================================================
describe('GROUP 4: Limits Validation', () => {
    test('Limits blocking for bank withdrawal shows LimitsWarningCard and disables continue', () => {
        mockWithdrawFlow.selectedMethod = { type: 'bridge', countryPath: 'us' }
        mockUseLimitsValidation.mockReturnValue({
            isBlocking: true,
            isWarning: false,
            isLoading: false,
            currency: 'USD',
        })
        const { getLimitsWarningCardProps } = require('@/features/limits/utils')
        getLimitsWarningCardProps.mockReturnValue({
            variant: 'error',
            message: 'Monthly limit exceeded',
        })

        renderWithdraw({ step: 'amount' })

        expect(screen.getByTestId('limits-warning-card')).toBeInTheDocument()
        expect(screen.getByText('Continue')).toBeDisabled()
    })

    test('Limits warning for bank withdrawal shows LimitsWarningCard but keeps continue enabled', () => {
        mockWithdrawFlow.selectedMethod = { type: 'bridge', countryPath: 'us' }
        mockUseLimitsValidation.mockReturnValue({
            isBlocking: false,
            isWarning: true,
            isLoading: false,
            currency: 'USD',
        })
        const { getLimitsWarningCardProps } = require('@/features/limits/utils')
        getLimitsWarningCardProps.mockReturnValue({
            variant: 'warning',
            message: 'Approaching limit',
        })

        renderWithdraw({ step: 'amount', amount: '50' })

        expect(screen.getByTestId('limits-warning-card')).toBeInTheDocument()
    })
})

// ============================================================
// GROUP 5: Navigation
// ============================================================
describe('GROUP 5: Navigation', () => {
    test('Back from a selected bank country returns to the country list', async () => {
        mockWithdrawFlow.selectedMethod = { type: 'bridge', countryPath: 'us' }
        renderWithdraw({ step: 'amount' })

        fireEvent.click(screen.getByTestId('nav-back'))
        expect(mockSetSelectedMethod).toHaveBeenCalledWith(null)
        expect(mockSetSelectedBankAccount).toHaveBeenCalledWith(null)
        await waitFor(() => expect(mockOnUrlUpdate).toHaveBeenCalled())
        expect(mockOnUrlUpdate.mock.calls.at(-1)?.[0].searchParams.get('showAll')).toBe('true')
    })

    test('a bank-send return does not reset an explicit country-list choice', () => {
        renderWithdraw({ method: 'bank', showAll: 'true' })
        expect(screen.getByTestId('withdraw-method-view')).toHaveAttribute('data-show-all', 'true')
    })
})

// ============================================================
// GROUP 6: Continue must never silently die (regression)
// ============================================================
describe('GROUP 6: Continue never dead-buttons', () => {
    test('Unresolved bank-account country shows an error instead of throwing (dead button)', () => {
        // Regression for the "press Continue, nothing happens" report: when
        // getCountryFromAccount can't resolve a country, the handler used to
        // `throw` inside onClick — aborting the router transition with no UI
        // feedback (Sentry: incomplete-app-router-transaction, 6 users/14d).
        mockGetCountryFromAccount.mockReturnValue(undefined)

        mockWithdrawFlow.selectedMethod = { type: 'bridge', countryPath: 'us' }
        mockWithdrawFlow.selectedBankAccount = { type: 'iban', details: { countryName: '', countryCode: '' } }

        renderWithdraw({ step: 'amount', amount: '50' })

        // Pressing Continue must NOT throw and must NOT navigate...
        expect(() => fireEvent.click(screen.getByText('Continue'))).not.toThrow()
        expect(mockRouterPush).not.toHaveBeenCalled()
        // ...it surfaces a recoverable error instead.
        expect(mockSetError).toHaveBeenCalledWith({
            showError: true,
            errorMessage: "We couldn't determine this account's country. Please contact support.",
        })
    })

    // Release 171 review: a reload of the bank page lost the account, and with it the double-send guard
    test('Continue to a saved bank account names it by id, so a reload of the bank page keeps it', () => {
        mockWithdrawFlow.selectedMethod = { type: 'bridge', countryPath: 'us' }
        mockWithdrawFlow.selectedBankAccount = { id: 'acc-1', type: 'us', details: { countryName: 'us' } }

        renderWithdraw({ step: 'amount', amount: '50' })

        fireEvent.click(screen.getByText('Continue'))
        expect(mockRouterPush).toHaveBeenCalledWith('/withdraw/us/bank?account=acc-1&destinationAmount=50.00')
    })

    test('Manteca account routes to the Manteca flow, not the bank branch', () => {
        // Manteca (AR/BR) accounts set selectedBankAccount too; the manteca
        // method check must win over the generic bank branch so they reach
        // /withdraw/manteca rather than the Bridge bank page (or the throw).
        mockWithdrawFlow.selectedMethod = { type: 'manteca', countryPath: 'argentina', title: 'Bank Transfer' }
        mockWithdrawFlow.selectedBankAccount = { type: 'manteca', details: { countryName: 'argentina' } }

        renderWithdraw({ step: 'amount', amount: '50' })

        fireEvent.click(screen.getByText('Continue'))
        expect(mockRouterPush).toHaveBeenCalledWith(expect.stringContaining('/withdraw/manteca'))
        expect(mockRouterPush).toHaveBeenCalledWith(expect.stringContaining('country=argentina'))
    })
})

// ============================================================
// GROUP 6b: links written before the amount moved last (TASK-22589)
// ============================================================
describe('GROUP 6b: old deep links never dead-end', () => {
    test('?step=amount with nothing chosen falls back to the pick screen', () => {
        mockWithdrawFlow.selectedMethod = null
        renderWithdraw({ step: 'amount', amount: '50' })

        expect(screen.getByTestId('withdraw-method-view')).toBeInTheDocument()
    })

    test('?step=amount for a bank country with no account yet goes to that country form', () => {
        // the amount was typed first under the old order — keep it in the URL
        // and send the user to the destination the flow still needs
        mockWithdrawFlow.selectedMethod = { type: 'bridge', countryPath: 'germany' }
        mockWithdrawFlow.selectedBankAccount = null

        renderWithdraw({ step: 'amount', amount: '50' })
        fireEvent.click(screen.getByText('Continue'))

        const pushed = mockRouterPush.mock.calls.at(-1)?.[0] as string
        expect(pushed).toContain('/withdraw/germany')
        expect(pushed).toContain('step=form')
        expect(pushed).toContain('amount=50')
    })
})

// ============================================================
// GROUP 7: Native sub-views (?country=…) must stay on screen
// ============================================================
describe('GROUP 7: Native sub-view mounting', () => {
    // React.lazy() called inside the render body hands back a fresh, unresolved
    // lazy every time, so each re-render re-suspended: React hid the rendered
    // view and showed the Suspense fallback (null) until the import re-resolved.
    // The user saw the withdraw screen blank and load a second time.
    const isHidden = (el: HTMLElement) => {
        let node: HTMLElement | null = el
        while (node) {
            if (node.style?.display === 'none') return true
            node = node.parentElement
        }
        return false
    }

    test('the lazy bank view survives a re-render without blanking', async () => {
        const { rerender } = renderWithdraw({ country: 'us', view: 'bank' })
        expect(await screen.findByTestId('native-bank-view')).toBeInTheDocument()
        expect(mockBankViewMounts).toHaveBeenCalledTimes(1)

        const queryClient = createQueryClient()
        rerender(
            <NuqsTestingAdapter searchParams={{ country: 'us', view: 'bank' }}>
                <IntlWrapper>
                    <QueryClientProvider client={queryClient}>
                        <WithdrawPage />
                    </QueryClientProvider>
                </IntlWrapper>
            </NuqsTestingAdapter>
        )

        // synchronously after the re-render — no awaiting a second import
        expect(isHidden(screen.getByTestId('native-bank-view'))).toBe(false)
        expect(mockBankViewMounts).toHaveBeenCalledTimes(1)
    })
})

// ============================================================
// GROUP 8: a short balance adds money in place (TASK-25467)
// ============================================================
// ============================================================
// GROUP 7b: a dollar account gets the dollars typed, the fee is on top (TASK-26382)
// ============================================================
describe('GROUP 7b: the fee of a dollar bank withdrawal', () => {
    beforeEach(() => {
        mockWithdrawFlow.selectedMethod = { type: 'bridge', countryPath: 'us', title: 'Bank' }
        mockWithdrawFlow.selectedBankAccount = { id: 'acc-1', type: 'us', details: { countryName: 'us' } }
        mockAchFeeUsd = 0.3
        mockPricedSums.length = 0
    })
    afterEach(() => {
        mockAchFeeUsd = 0
        mockWithdrawFlow.isMaxWithdrawal = false
        mockSetIsMaxWithdrawal.mockReset()
    })
    const type = (value: string) => fireEvent.change(screen.getByTestId('amount-field'), { target: { value } })
    const shortButtons = () =>
        screen.getAllByTestId(/^withdraw-(balance|add-money)$/).map((button) => button.dataset.testid)

    test('shows what the bank gets, the fee and the total, and hands on the sum for the bank', async () => {
        renderWithdraw({ step: 'amount' })
        type('50')
        expect(mockPricedSums.at(-1)).toEqual({ bankReceives: '50.00' })
        expect(screen.getByTestId('withdraw-amount-cost')).toHaveTextContent('Bank gets$50Fee$0.30Total$50.30')
        fireEvent.click(screen.getByText('Continue'))
        await waitFor(() =>
            expect(mockRouterPush).toHaveBeenCalledWith('/withdraw/us/bank?account=acc-1&destinationAmount=50.00')
        )
    })

    test('Back from the review of the whole balance keeps it a total', async () => {
        mockUseRealAmountInput = true
        try {
            // from the URL alone, as "Change amount" on a refused review and a reload open it
            renderWithdraw({ step: 'amount', amount: '100', isTotal: 'true' })
            expect(screen.getByTestId('withdraw-amount-cost')).toHaveTextContent('Bank gets$99.70Fee$0.30Total$100')
            fireEvent.click(screen.getByText('Continue'))
            await waitFor(() =>
                expect(mockRouterPush).toHaveBeenCalledWith('/withdraw/us/bank?account=acc-1&amount=100')
            )
            // an edit is what the bank gets again
            fireEvent.change(screen.getByRole('textbox'), { target: { value: '60' } })
            await waitFor(() =>
                expect(screen.getByTestId('withdraw-amount-cost')).toHaveTextContent('Bank gets$60Fee$0.30Total$60.30')
            )
        } finally {
            mockUseRealAmountInput = false
        }
    })

    test('shows no rows while there is no fee', () => {
        mockAchFeeUsd = 0
        renderWithdraw({ step: 'amount' })
        type('50')
        expect(screen.queryByTestId('withdraw-amount-cost')).toBeNull()
    })

    test('a balance short by the fee alone says so, and offers the gap or the balance', async () => {
        renderWithdraw({ step: 'amount' })
        type('100')
        expect(screen.queryByText('Continue')).toBeNull()
        expect(screen.getByTestId('withdraw-add-money')).toBeInTheDocument()
        // what the bank gets of the $100, as the review then says
        expect(screen.getByTestId('withdraw-balance')).toHaveTextContent('Withdraw $99.70')
        // only the fee is missing: the balance button leads
        expect(shortButtons()).toEqual(['withdraw-balance', 'withdraw-add-money'])
        expect(mockAddMoneyArgs).toMatchObject({ targetUsd: 100.3 })
        await waitFor(() =>
            expect(mockSetError).toHaveBeenLastCalledWith({
                showError: true,
                errorMessage: 'With the fee this costs $100.30, more than your balance.',
            })
        )
    })

    test('"Withdraw $99.70" with 100 in the field already clears the error that would block Continue', async () => {
        mockUseRealAmountInput = true
        mockSetIsMaxWithdrawal.mockImplementation((isMax: boolean) => {
            mockWithdrawFlow.isMaxWithdrawal = isMax
        })
        mockSetError.mockImplementation((next: typeof mockWithdrawFlow.error) => {
            mockWithdrawFlow.error = next
        })
        try {
            const view = renderWithdraw({ step: 'amount', amount: '100' })
            await waitFor(() => expect(mockWithdrawFlow.error.showError).toBe(true))
            fireEvent.click(screen.getByTestId('withdraw-balance'))
            // the mocked flow context does not render by itself
            view.rerender(withdrawTree({ step: 'amount', amount: '100' }, createQueryClient()))
            await waitFor(() => expect(mockRouterPush).toHaveBeenCalledTimes(1))
            expect(mockRouterPush.mock.calls[0][0]).toContain('&amount=100')
        } finally {
            mockUseRealAmountInput = false
            mockSetError.mockReset()
            mockWithdrawFlow.error = { showError: false, errorMessage: '' }
        }
    })

    test('the offer prices the cents that the field fills: $8.20, never $8.19', () => {
        mockUseWallet.mockReturnValue({
            spendableBalance: parseUnits('8.2', 6),
            formattedSpendableBalance: '8.20',
            hasSufficientSpendableBalance: () => false,
        })
        renderWithdraw({ step: 'amount' })
        type('10')
        expect(mockPricedSums).toContainEqual({ amountUsd: '8.20' })
        expect(screen.getByTestId('withdraw-balance')).toHaveTextContent('Withdraw $7.90')
    })

    test('a typed amount above the balance: "Add $X" still leads', () => {
        renderWithdraw({ step: 'amount' })
        type('120')
        expect(shortButtons()).toEqual(['withdraw-add-money', 'withdraw-balance'])
    })

    test('a balance that is not priced is not offered', () => {
        mockAchFeeUsd = null
        renderWithdraw({ step: 'amount' })
        type('120')
        expect(screen.getByTestId('withdraw-add-money')).toBeInTheDocument()
        expect(screen.queryByTestId('withdraw-balance')).toBeNull()
    })

    test('the limit is checked against the total, the fee included', () => {
        renderWithdraw({ step: 'amount' })
        type('50')
        expect(mockUseLimitsValidation).toHaveBeenLastCalledWith(expect.objectContaining({ amount: 50.3 }))
    })

    test('a fee that cannot be read does not hold Continue: the review does', () => {
        mockAchFeeUsd = null
        renderWithdraw({ step: 'amount' })
        type('100')
        expect(screen.getByText('Continue')).not.toBeDisabled()
    })
})

describe('GROUP 7c: the fee of a small payout in another currency', () => {
    const bridgeUtils = jest.requireMock('@/utils/bridge.utils')
    beforeEach(() => {
        mockWithdrawFlow.selectedMethod = { type: 'bridge', countryPath: 'germany' }
        mockWithdrawFlow.selectedBankAccount = { id: 'acc-de', type: 'iban', details: { countryName: 'germany' } }
        mockGetOfframpConfigFromAccount.mockReturnValue({ currency: 'eur', paymentRail: 'sepa' })
        mockGetCountryFromAccount.mockReturnValue({ iso2: 'DE', path: 'germany' })
        mockUseWallet.mockReturnValue({
            spendableBalance: parseUnits('50', 6),
            formattedSpendableBalance: '50.00',
            hasSufficientSpendableBalance: () => true,
        })
        mockSetIsMaxWithdrawal.mockImplementation((isMax: boolean) => {
            mockWithdrawFlow.isMaxWithdrawal = isMax
        })
        mockConvertedFeeUsd = 1
        mockUseRealAmountInput = true
    })
    afterEach(() => {
        mockConvertedFeeUsd = 0
        mockUseRealAmountInput = false
        mockWithdrawFlow.isMaxWithdrawal = false
        mockSetIsMaxWithdrawal.mockReset()
        bridgeUtils.getMinimumAmount.mockImplementation(() => 1)
    })
    const cost = () => screen.getByTestId('withdraw-amount-cost')
    // the URL writes reach the page, as in the app
    const renderLive = (params: Record<string, string>) => {
        render(<NuqsTestingAdapter>{null}</NuqsTestingAdapter>).unmount()
        setSearchParams(params)
        const queryClient = createQueryClient()
        const tree = () => withdrawTree(params, queryClient, { hasMemory: true })
        const view = render(tree())
        return { ...view, refresh: () => view.rerender(tree()) }
    }
    const switchCurrency = () => fireEvent.click(screen.getByRole('button', { name: /switch currency/i }))
    const continueTo = async (query: string) => {
        fireEvent.click(screen.getByText('Continue'))
        await waitFor(() =>
            expect(mockRouterPush).toHaveBeenLastCalledWith(`/withdraw/germany/bank?account=acc-de&${query}`)
        )
    }

    test('Back from the review of the whole balance keeps it a total', async () => {
        const { unmount } = renderLive({ step: 'amount' })
        fireEvent.click(screen.getByRole('button', { name: /50\.00/ }))
        // the field says what the bank gets of the balance, as the rows and the review do
        await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue('44.10'))
        await waitFor(() => expect(mockOnUrlUpdate).toHaveBeenCalled())
        const left = Object.fromEntries(new URLSearchParams(mockOnUrlUpdate.mock.calls.at(-1)?.[0].queryString))
        await continueTo('amount=50')

        // Back mounts the amount step again from its URL alone
        unmount()
        renderLive({ step: 'amount', ...left })
        expect(screen.getByRole('textbox')).toHaveValue('44.10')
        expect(cost()).toHaveTextContent('Bank gets€44.10Fee$1Total$50')
        await continueTo('amount=50')
        // an edit is a sum for the bank again
        fireEvent.change(screen.getByRole('textbox'), { target: { value: '44.1' } })
        await waitFor(() => expect(cost()).toHaveTextContent('Bank gets€44.10Fee$1Total$50'))
        await continueTo('destinationAmount=44.1')
    })

    test('switching the currency changes neither a total in dollars nor a sum for the bank', async () => {
        const { unmount } = renderLive({ step: 'amount' })
        switchCurrency()
        fireEvent.change(screen.getByRole('textbox'), { target: { value: '40' } })
        await waitFor(() => expect(cost()).toHaveTextContent('Bank gets€35.10Fee$1Total$40'))
        switchCurrency()
        expect(screen.getByRole('textbox')).toHaveValue('35.10')
        expect(screen.getByText(/≈ USD 40/)).toBeInTheDocument()
        expect(cost()).toHaveTextContent('Bank gets€35.10Fee$1Total$40')
        await continueTo('amount=40')
        unmount()

        renderLive({ step: 'amount' })
        fireEvent.change(screen.getByRole('textbox'), { target: { value: '18' } })
        await waitFor(() => expect(cost()).toHaveTextContent('Bank gets€18Fee$1Total$21'))
        switchCurrency()
        expect(screen.getByRole('textbox')).toHaveValue('21.00')
        expect(screen.getByText(/≈ EUR 18/)).toBeInTheDocument()
        expect(cost()).toHaveTextContent('Bank gets€18Fee$1Total$21')
        await continueTo('destinationAmount=18')
    })

    test('a total waits for its quote before Continue; a failed quote leaves it to the review', async () => {
        mockAmountQuote = 'pending'
        try {
            const { refresh } = renderLive({ step: 'amount', amount: '40', amountCurrency: 'usd' })
            expect(screen.getByText('Continue')).toBeDisabled()
            mockAmountQuote = 'failed'
            refresh()
            expect(screen.getByText('Continue')).not.toBeDisabled()
        } finally {
            mockAmountQuote = 'ready'
        }
    })

    test('the one tap on the balance waits for the quote and then continues', async () => {
        const { refresh } = renderLive({ step: 'amount', destinationAmount: '60' })
        const button = await screen.findByTestId('withdraw-balance')
        mockAmountQuote = 'pending'
        try {
            fireEvent.click(button)
            await waitFor(() => expect(screen.getByText('Continue')).toBeDisabled())
            expect(mockRouterPush).not.toHaveBeenCalled()
        } finally {
            mockAmountQuote = 'ready'
        }
        refresh()
        await waitFor(() =>
            expect(mockRouterPush).toHaveBeenCalledWith('/withdraw/germany/bank?account=acc-de&amount=50')
        )
    })

    test('an amount typed while the one tap waits for the quote cancels it', async () => {
        renderLive({ step: 'amount', destinationAmount: '60' })
        const button = await screen.findByTestId('withdraw-balance')
        mockAmountQuote = 'pending'
        try {
            fireEvent.click(button)
            await waitFor(() => expect(screen.getByText('Continue')).toBeDisabled())
            fireEvent.change(screen.getByRole('textbox'), { target: { value: '4' } })
            await waitFor(() => expect(screen.getByText('Continue')).not.toBeDisabled())
            await act(() => new Promise((resolve) => setTimeout(resolve, 300)))
            expect(mockRouterPush).not.toHaveBeenCalled()
        } finally {
            mockAmountQuote = 'ready'
        }
        // the user's own tap still goes, with the amount typed
        await continueTo('destinationAmount=4')
    })

    test('the balance row is a total: the fee comes out of it, never on top', async () => {
        renderWithdraw({ step: 'amount' })
        fireEvent.click(screen.getByRole('button', { name: /50\.00/ }))
        await waitFor(() => expect(cost()).toHaveTextContent('Bank gets€44.10Fee$1Total$50'))
        fireEvent.click(screen.getByText('Continue'))
        await waitFor(() =>
            expect(mockRouterPush).toHaveBeenCalledWith('/withdraw/germany/bank?account=acc-de&amount=50')
        )
    })

    test('an amount typed after the balance row is a sum for the bank again', async () => {
        renderWithdraw({ step: 'amount' })
        fireEvent.click(screen.getByRole('button', { name: /50\.00/ }))
        fireEvent.change(screen.getByRole('textbox'), { target: { value: '18' } })
        await waitFor(() => expect(cost()).toHaveTextContent('Bank gets€18Fee$1Total$21'))
        // the line under the field says what leaves the balance, as the rows do
        expect(screen.getByText(/≈ USD 21/)).toBeInTheDocument()
        fireEvent.click(screen.getByText('Continue'))
        await waitFor(() =>
            expect(mockRouterPush).toHaveBeenCalledWith('/withdraw/germany/bank?account=acc-de&destinationAmount=18')
        )
    })

    test('short: the button names what the bank gets, and sends the balance as the total', async () => {
        // the filled amount stays in the URL, as in the app
        render(<NuqsTestingAdapter>{null}</NuqsTestingAdapter>).unmount()
        setSearchParams({ step: 'amount' })
        render(withdrawTree({ step: 'amount' }, createQueryClient(), { hasMemory: true }))
        fireEvent.change(screen.getByRole('textbox'), { target: { value: '60' } })
        const button = await screen.findByTestId('withdraw-balance')
        expect(button).toHaveTextContent('Withdraw €44.10')
        fireEvent.click(button)
        await waitFor(() =>
            expect(mockRouterPush).toHaveBeenCalledWith('/withdraw/germany/bank?account=acc-de&amount=50')
        )
    })

    test('dollars typed: the bank minimum is checked after the fee, and the line says what the bank gets', async () => {
        bridgeUtils.getMinimumAmount.mockImplementation((iso2: string) => (iso2 === 'GB' ? 3 : 1))
        mockGetOfframpConfigFromAccount.mockReturnValue({ currency: 'gbp', paymentRail: 'faster_payments' })
        mockGetCountryFromAccount.mockReturnValue({ iso2: 'GB', path: 'united-kingdom' })
        mockBankRate = '0.8'
        renderWithdraw({ step: 'amount', amount: '4', amountCurrency: 'usd' })
        await waitFor(() => expect(cost()).toHaveTextContent('Bank gets£2.40Fee$1Total$4'))
        expect(screen.getByText(/≈ GBP 2\.40/)).toBeInTheDocument()
        expect(screen.getByText('Continue')).toBeDisabled()
        await waitFor(() =>
            expect(mockSetError).toHaveBeenLastCalledWith({
                showError: true,
                errorMessage: expect.stringContaining('£3'),
            })
        )
    })
})

describe('GROUP 8: add money on the amount step', () => {
    beforeEach(() => {
        mockWithdrawFlow.selectedMethod = { type: 'bridge', countryPath: 'us', title: 'Bank' }
        mockWithdrawFlow.selectedBankAccount = { id: 'acc-1', type: 'us', details: { countryName: 'us' } }
        Object.assign(mockAddMoney, { gapUsd: 20, bankSent: undefined })
        mockAddMoneyArgs = undefined
        sessionStorage.clear()
    })

    test('short: "Add $X" is the primary and "Withdraw $<balance>" the secondary, in place of Continue', () => {
        renderWithdraw({ step: 'amount' })
        fireEvent.change(screen.getByTestId('amount-field'), { target: { value: '120' } })

        expect(screen.queryByText('Continue')).not.toBeInTheDocument()
        expect(screen.getByTestId('withdraw-add-money')).toHaveTextContent('Add $20')
        expect(screen.getByTestId('withdraw-balance')).toHaveTextContent('Withdraw $100')
        // the drawer asks for the gap to this amount and comes back to this step, amount in the URL
        expect(mockAddMoneyArgs).toMatchObject({
            place: 'withdraw',
            targetUsd: 120,
            urlState: { step: 'amount', amount: '120', addMoneyReturn: '1' },
        })
    })

    test('"Add $X" keeps the method and account for the way back, never in the URL, and opens the drawer', () => {
        renderWithdraw({ step: 'amount' })
        fireEvent.change(screen.getByTestId('amount-field'), { target: { value: '120' } })
        fireEvent.click(screen.getByTestId('withdraw-add-money'))

        expect(mockAddMoney.openAddMoney).toHaveBeenCalledTimes(1)
        expect(JSON.parse(sessionStorage.getItem('withdraw-add-money-return')!)).toEqual({
            method: mockWithdrawFlow.selectedMethod,
            account: mockWithdrawFlow.selectedBankAccount,
        })
        expect(JSON.stringify(mockAddMoneyArgs!.urlState)).not.toContain('acc-1')
    })

    test('"Withdraw $<balance>" fills the balance and continues to the review in one tap, with that amount', async () => {
        mockUseRealAmountInput = true
        mockAchFeeUsd = 0.3
        mockSetIsMaxWithdrawal.mockImplementation((isMax: boolean) => {
            mockWithdrawFlow.isMaxWithdrawal = isMax
        })
        try {
            renderWithdraw({ step: 'amount', amount: '120' })
            fireEvent.click(await screen.findByTestId('withdraw-balance'))

            // Continue's own route, with the balance and never the $120 asked
            await waitFor(() => expect(mockRouterPush).toHaveBeenCalledTimes(1))
            // as the total: the fee comes out of it
            expect(mockRouterPush.mock.calls[0][0]).toContain('&amount=100')
            expect(mockRouterPush.mock.calls[0][0]).not.toContain('120')
            expect(mockSetIsMaxWithdrawal).toHaveBeenLastCalledWith(true)
        } finally {
            mockUseRealAmountInput = false
            mockAchFeeUsd = 0
            mockWithdrawFlow.isMaxWithdrawal = false
            mockSetIsMaxWithdrawal.mockReset()
        }
    })

    test('a bank transfer on its way: the note, Continue off, and another way to add', () => {
        mockAddMoney.bankSent = { usd: 20 }
        renderWithdraw({ step: 'amount' })
        fireEvent.change(screen.getByTestId('amount-field'), { target: { value: '120' } })

        expect(screen.getByTestId('withdraw-add-money-bank-sent')).toHaveTextContent('$20 transfer')
        expect(screen.getByText('Continue')).toBeDisabled()
        fireEvent.click(screen.getByTestId('withdraw-add-money-another-way'))
        expect(mockAddMoney.openAddMoney).toHaveBeenCalledTimes(1)
    })

    test('funded: once the balance covers the amount, Continue is back and on', () => {
        const view = renderWithdraw({ step: 'amount' })
        fireEvent.change(screen.getByTestId('amount-field'), { target: { value: '120' } })
        expect(screen.getByTestId('withdraw-add-money')).toBeInTheDocument()

        mockUseWallet.mockReturnValue({
            spendableBalance: parseUnits('150', 6),
            formattedSpendableBalance: '150.00',
            hasSufficientSpendableBalance: () => true,
        })
        view.rerender(withdrawTree({ step: 'amount' }, createQueryClient()))
        expect(screen.queryByTestId('withdraw-add-money')).not.toBeInTheDocument()
        expect(screen.getByText('Continue')).not.toBeDisabled()
    })

    // Chip on ui#4340: a balance under a payout minimum cannot be withdrawn, so it is not offered
    test('no "Withdraw $<balance>" under the $1 bank minimum', () => {
        mockUseWallet.mockReturnValue({
            spendableBalance: parseUnits('0.5', 6),
            formattedSpendableBalance: '0.50',
            hasSufficientSpendableBalance: () => false,
        })
        renderWithdraw({ step: 'amount' })
        fireEvent.change(screen.getByTestId('amount-field'), { target: { value: '20' } })

        expect(screen.getByTestId('withdraw-add-money')).toBeInTheDocument()
        expect(screen.queryByTestId('withdraw-balance')).not.toBeInTheDocument()
    })

    test('no "Withdraw $<balance>" under the payout minimum in the bank currency: $3.50 is £2.77, under £3', () => {
        const bridgeUtils = jest.requireMock('@/utils/bridge.utils')
        bridgeUtils.getMinimumAmount.mockImplementation((iso2: string) => (iso2 === 'GB' ? 3 : 1))
        try {
            mockGetOfframpConfigFromAccount.mockReturnValue({ currency: 'gbp', paymentRail: 'faster_payments' })
            mockGetCountryFromAccount.mockReturnValue({ iso2: 'GB', path: 'united-kingdom' })
            mockBankRate = '0.79'
            mockUseWallet.mockReturnValue({
                spendableBalance: parseUnits('3.5', 6),
                formattedSpendableBalance: '3.50',
                hasSufficientSpendableBalance: () => false,
            })
            renderWithdraw({ step: 'amount' })
            fireEvent.change(screen.getByTestId('amount-field'), { target: { value: '20' } })

            expect(screen.getByTestId('withdraw-add-money')).toBeInTheDocument()
            expect(screen.queryByTestId('withdraw-balance')).not.toBeInTheDocument()
        } finally {
            bridgeUtils.getMinimumAmount.mockImplementation(() => 1)
            mockBankRate = '0.9'
        }
    })

    // Release 171 review: $100 balance, $5,000 typed, a limit that blocks it: no "Add $4,900"
    test('an amount over the limit offers no money to add: the limit message shows instead', () => {
        mockUseLimitsValidation.mockReturnValue({
            isBlocking: true,
            isWarning: false,
            isLoading: false,
            currency: 'USD',
        })
        const { getLimitsWarningCardProps } = require('@/features/limits/utils')
        getLimitsWarningCardProps.mockReturnValue({ variant: 'error', message: 'Monthly limit exceeded' })
        renderWithdraw({ step: 'amount' })
        fireEvent.change(screen.getByTestId('amount-field'), { target: { value: '5000' } })

        expect(screen.queryByTestId('withdraw-add-money')).not.toBeInTheDocument()
        expect(screen.getByTestId('limits-warning-card')).toBeInTheDocument()
        expect(screen.getByText('Continue')).toBeDisabled()
    })

    test('a bank amount in EUR asks 1% more than the USD it converts to (Kush, 2026-11-27)', () => {
        mockGetOfframpConfigFromAccount.mockReturnValue({ currency: 'eur', paymentRail: 'sepa' })
        mockGetCountryFromAccount.mockReturnValue({ iso2: 'DE', path: 'germany' })
        renderWithdraw({ step: 'amount' })
        // 108 EUR at 0.9 is $120
        fireEvent.change(screen.getByTestId('amount-field'), { target: { value: '108' } })

        expect(screen.getByTestId('withdraw-add-money')).toBeInTheDocument()
        expect(mockAddMoneyArgs!.targetUsd).toBeCloseTo(121.2, 6)
        expect(mockAddMoneyArgs!.urlState.destinationAmount).toBe('108')
    })
})
