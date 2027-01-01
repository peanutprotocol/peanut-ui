/**
 * Crypto Withdraw — Confirm Flow Tests
 *
 * Regression net for the "successful withdrawal stuck PENDING / missing from
 * Activity" bug: same-chain collateral-routed withdraws must pass the charge
 * uuid into sendMoney (so the backend settles the charge server-side) and must
 * ALWAYS call recordPayment (mixed spends rely on it; collateral-only uses it
 * as the idempotent recovery net). A recordPayment failure after funds moved
 * must degrade to the success view on collateral-routed paths; on every other
 * path it goes to the shared recovery (usePendingChargeSend), never back to
 * Confirm.
 *
 * Strategy (same as withdraw-states.test.tsx): mock every hook/service at the
 * module level; assert on the context-setter mocks rather than re-rendering.
 */
import React from 'react'
import { render as rtlRender, screen, fireEvent, waitFor, act } from '@testing-library/react'
import { IntlWrapper } from '@/test-utils/intl'
import { NextIntlClientProvider } from 'next-intl'
import { loadMessages } from '@/i18n/app/messages'

// ---------- module-level mocks ----------

// the add-money drawer has its own tests; these check what the page hands it (TASK-25467)
const mockOpenAddMoney = jest.fn()
let mockAddMoneyArgs: { place: string; targetUsd: number; urlState: Record<string, string | undefined> } | undefined
jest.mock('@/features/add-money/drawer/useAddMoneyAction', () => ({
    useAddMoneyAction: (args: typeof mockAddMoneyArgs) => {
        mockAddMoneyArgs = args
        return { gapUsd: 10, openAddMoney: mockOpenAddMoney, bankSent: undefined, drawer: null }
    },
}))
// the views' shortfall actions, as plain buttons
const mockShortfallButtons = (shortfall?: { onAdd: () => void; onWithdrawBalance: () => void; balanceUsd: number }) =>
    shortfall ? (
        <>
            <button data-testid="withdraw-add-money" onClick={shortfall.onAdd} />
            {shortfall.balanceUsd > 0 && (
                <button data-testid="withdraw-balance" onClick={shortfall.onWithdrawBalance} />
            )}
        </>
    ) : null

jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn(), prefetch: jest.fn() }),
    useSearchParams: () => ({ get: () => null }),
    usePathname: () => '/withdraw/crypto',
}))

const mockCaptureMessage = jest.fn()
const mockCaptureException = jest.fn()
jest.mock('@sentry/nextjs', () => ({
    captureMessage: (...args: unknown[]) => mockCaptureMessage(...args),
    captureException: (...args: unknown[]) => mockCaptureException(...args),
}))

const mockPosthogCapture = jest.fn()
jest.mock('posthog-js', () => ({
    __esModule: true,
    default: { capture: (...args: unknown[]) => mockPosthogCapture(...args), init: jest.fn() },
}))

jest.mock('use-haptic', () => ({
    useHaptic: () => ({ triggerHaptic: jest.fn() }),
}))

// the no-history Back fallback each render asks for
const mockSafeBackFallbacks: string[] = []
jest.mock('@/hooks/useSafeBack', () => ({
    useSafeBack: (fallbackUrl: string) => {
        mockSafeBackFallbacks.push(fallbackUrl)
        return jest.fn()
    },
}))

jest.mock('@/context/tokenSelector.context', () => {
    const ReactActual = jest.requireActual('react')
    return {
        tokenSelectorContext: ReactActual.createContext({ resetTokenContextProvider: jest.fn() }),
    }
})

jest.mock('@/constants/zerodev.consts', () => ({
    PEANUT_WALLET_CHAIN: { id: 42161 },
    PEANUT_WALLET_TOKEN: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
    PEANUT_WALLET_TOKEN_DECIMALS: 6,
}))

jest.mock('@/constants/general.consts', () => ({
    ROUTE_NOT_FOUND_ERROR: 'No route found',
}))

jest.mock('@/constants/analytics.consts', () => ({
    ANALYTICS_EVENTS: {
        WITHDRAW_CONFIRMED: 'withdraw_confirmed',
        WITHDRAW_COMPLETED: 'withdraw_completed',
        WITHDRAW_FAILED: 'withdraw_failed',
    },
}))

jest.mock('@/utils/token.utils', () => ({
    ...jest.requireActual('@/constants/tokens.consts'),
    // read by the real route hook, in the bridge-quote suite: an ETH withdrawal
    getTokenSymbol: () => 'ETH',
}))

jest.mock('@/utils/api-fetch', () => ({
    apiFetch: jest.fn(),
    serverFetch: jest.fn(),
}))

let mockDemoMode = false
jest.mock('@/utils/demo', () => ({
    ...jest.requireActual('@/utils/demo'),
    isDemoMode: () => mockDemoMode,
}))

jest.mock('@/utils/cross-chain-fee.utils', () => ({
    ...jest.requireActual('@/utils/cross-chain-fee.utils'),
    isWithdrawFeeDisproportionate: (...args: unknown[]) => mockIsWithdrawFeeDisproportionate(...args),
}))
// Off by default so the existing cases keep their old behaviour; the fee suite
// restores the real rule to cover the heads-up the schedule can now trigger.
const mockIsWithdrawFeeDisproportionate = jest.fn((..._args: unknown[]) => false)

const mockIsAmountWithinBalance = jest.fn((..._args: unknown[]) => true)
jest.mock('@/utils/balance.utils', () => ({
    isAmountWithinBalance: (...args: unknown[]) => mockIsAmountWithinBalance(...args),
}))

jest.mock('@/utils/withdraw.utils', () => ({
    ...jest.requireActual('@/utils/withdraw.utils'),
    isBelowRhinoMinDeposit: (...args: unknown[]) => mockIsBelowRhinoMinDeposit(...args),
}))
const mockIsBelowRhinoMinDeposit = jest.fn((..._args: unknown[]) => false)

jest.mock('@/utils/general.utils', () => ({
    isStableCoin: (symbol: string) => ['USDC', 'USDT'].includes(symbol.toUpperCase()),
    isTxReverted: (receipt: { status?: string } | null) => receipt?.status === 'reverted',
    printableAddress: (address: string) => `${address.slice(0, 6)}...${address.slice(-4)}`,
    validateEnsName: (name: string | undefined) => name === 'alice.eth',
    areEvmAddressesEqual: (a: string, b: string) => a.toLowerCase() === b.toLowerCase(),
}))

jest.mock('@/utils/url.utils', () => ({
    appBaseUrl: () => 'https://peanut.test',
}))

jest.mock('@/utils/friendly-error.utils', () => ({
    ErrorHandler: (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong'),
}))

// one function for every render, like the real hook: the route hook's `calculate` depends on it
const mockToFriendlyError = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong')
jest.mock('@/hooks/useFriendlyError', () => ({
    useFriendlyError: () => mockToFriendlyError,
}))

jest.mock('@/interfaces/peanut-sdk-types', () => ({
    EPeanutLinkType: { native: 0, erc20: 1 },
}))

jest.mock('@/services/charges', () => ({
    chargesApi: { create: jest.fn(), get: jest.fn(), cancel: jest.fn().mockResolvedValue(undefined) },
}))

jest.mock('@/services/requests', () => ({
    requestsApi: { create: jest.fn() },
}))

// the double-send guard keys its pending marker by the user
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: { user: { userId: 'u1' } } }) }))
// where a signed user op stands on chain, as the recovery reads it
const mockReadUserOpOutcome = jest.fn()
jest.mock('@/utils/userop-outcome', () => ({
    readUserOpOutcome: (...args: unknown[]) => mockReadUserOpOutcome(...args),
}))

// ---------- view mocks ----------

jest.mock('@/features/withdraw/views/ConfirmWithdrawView', () => ({
    __esModule: true,
    default: (props: {
        onConfirm: () => void
        onBack: () => void
        networkFee?: number
        receiveAmount?: string | null
        showHighFeeWarning?: boolean
        belowMinimumMessage?: string | null
        isProcessing?: boolean
        shortfall?: { onAdd: () => void; onWithdrawBalance: () => void; balanceUsd: number }
    }) => (
        <>
            {mockShortfallButtons(props.shortfall)}
            <button data-testid="back-review" onClick={props.onBack}>
                Back
            </button>
            <button data-testid="confirm-withdraw" onClick={props.onConfirm}>
                Confirm
            </button>
            <span data-testid="network-fee">{String(props.networkFee)}</span>
            <span data-testid="receive-amount">{String(props.receiveAmount)}</span>
            <span data-testid="high-fee-warning">{String(!!props.showHighFeeWarning)}</span>
            <span data-testid="below-minimum">{String(props.belowMinimumMessage)}</span>
            <span data-testid="confirm-processing">{String(!!props.isProcessing)}</span>
        </>
    ),
}))

// exposes onContinue so the setup (request/charge creation) path is testable
jest.mock('@/features/withdraw/views/InitialWithdrawView', () => ({
    __esModule: true,
    default: (props: { onContinue: (data: unknown) => void }) => (
        <button
            data-testid="destination-cta"
            onClick={() => {
                props.onContinue({ ...withdrawData })
                mockStepper.step = 'amount'
            }}
        >
            Review
        </button>
    ),
}))

// the pay screen for a scanned destination: exposes onContinue (setup) and the amount error
jest.mock('@/features/withdraw/views/ScannedDestinationPayView', () => ({
    __esModule: true,
    default: (props: {
        onContinue: (data: unknown) => void
        onBack: () => void
        addressFamily: string
        amountError?: string
        continueDisabled: boolean
        error: { errorMessage: string }
        shortfall?: { onAdd: () => void; onWithdrawBalance: () => void; balanceUsd: number }
    }) => (
        <>
            {mockShortfallButtons(props.shortfall)}
            <span data-testid="pay-family">{props.addressFamily}</span>
            {props.amountError && <p role="alert">{props.amountError}</p>}
            {props.error.errorMessage && <p role="alert">{props.error.errorMessage}</p>}
            <button data-testid="pay-back" onClick={props.onBack}>
                Back
            </button>
            <button
                data-testid="pay-cta"
                data-continue-disabled={String(props.continueDisabled)}
                onClick={() => props.onContinue({ ...withdrawData })}
            >
                Send with Peanut
            </button>
        </>
    ),
}))

jest.mock('@/features/withdraw/views/WithdrawAmountView', () => ({
    WithdrawAmountView: (props: {
        walletBalance: string
        onContinue: () => void
        onBack: () => void
        continueDisabled: boolean
        error: { errorMessage: string }
        shortfall?: { onAdd: () => void; onWithdrawBalance: () => void; balanceUsd: number }
    }) => (
        <>
            {mockShortfallButtons(props.shortfall)}
            <span data-testid="balance-label">{props.walletBalance}</span>
            {props.error.errorMessage && <p role="alert">{props.error.errorMessage}</p>}
            <button data-testid="back-amount" onClick={props.onBack}>
                Back
            </button>
            <button
                data-testid="review-cta"
                data-continue-disabled={String(props.continueDisabled)}
                onClick={props.onContinue}
            >
                Review
            </button>
        </>
    ),
}))

function selectDestinationAndReview() {
    const destination = screen.queryByTestId('destination-cta')
    if (destination) fireEvent.click(destination)
    fireEvent.click(screen.getByTestId('review-cta'))
}

jest.mock('@/features/payments/shared/components/PaymentSuccessView', () => ({
    __esModule: true,
    default: ({ receiptStatus }: { receiptStatus: string }) => (
        <div data-testid="payment-success" data-status={receiptStatus} />
    ),
}))

jest.mock('@/components/Global/ActionModal', () => ({
    __esModule: true,
    default: ({ visible, onClose }: { visible: boolean; onClose: () => void }) =>
        visible ? (
            <button data-testid="modal-close" onClick={onClose}>
                Close
            </button>
        ) : null,
}))

jest.mock('@/components/Global/AddressLink', () => ({
    __esModule: true,
    default: (props: { address: string }) => <span>{props.address}</span>,
}))

jest.mock('@/components/Global/Loading', () => ({
    __esModule: true,
    default: (props: any) =>
        props.variant === 'mascot' ? (
            <div data-testid="loading">{props.message && <span>{props.message}</span>}</div>
        ) : (
            <div data-testid="loading-spinner" />
        ),
}))

jest.mock('@/components/0_Bruddle/SlideToConfirm', () => ({
    __esModule: true,
    default: () => <div data-testid="slider" />,
}))

// ---------- flow hooks ----------

const CHARGE_UUID = 'charge-uuid-123'
const RECIPIENT = '0x1111111111111111111111111111111111111111'
const USER_ADDRESS = '0x2222222222222222222222222222222222222222'

// URL stepper: the page renders by stepper.step and advances via goTo
const mockStepperGoTo = jest.fn()
const mockStepper = {
    step: 'review' as string,
    goTo: mockStepperGoTo,
    back: jest.fn(),
    reset: jest.fn(),
    isFirst: false,
}
const mockStepperOptions = jest.fn()
jest.mock('@/hooks/useFlowStepper', () => ({
    useFlowStepper: (options: unknown) => {
        mockStepperOptions(options)
        return mockStepper
    },
}))
// mutable so tests can hand the page a tampered ?amount= (Chip round 4)
let mockUrlAmount = '50'
const mockSetUrlAmount = jest.fn()
jest.mock('@/features/withdraw/useWithdrawAmount', () => ({
    useWithdrawAmount: () => [mockUrlAmount, mockSetUrlAmount],
}))
const mockSetPaymentDetails = jest.fn()
const mockSetTransactionHash = jest.fn()
const mockSetPaymentError = jest.fn()
const mockSetWithdrawError = jest.fn()

const chargeDetails = {
    uuid: CHARGE_UUID,
    tokenAddress: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
    tokenAmount: '50',
    tokenDecimals: 6,
    tokenType: '1',
    chainId: '42161',
    requestLink: { recipientAddress: RECIPIENT },
}

const withdrawData = {
    address: RECIPIENT,
    // the token record carries metadata only: a withdrawal never reads a price (TASK-23850)
    token: { address: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831', symbol: 'USDC', decimals: 6 },
    chain: { chainId: 42161, name: 'Arbitrum' },
    amount: '50',
}

const mockSetRecipient = jest.fn()
const mockSetIsValidRecipient = jest.fn()
const mockSetScannedRecipient = jest.fn()
const mockWithdrawFlow = {
    isMaxWithdrawal: false,
    setIsMaxWithdrawal: jest.fn(),
    withdrawData,
    recipient: { address: RECIPIENT, name: '' },
    transactionHash: null as string | null,
    setRecipient: mockSetRecipient,
    setIsValidRecipient: mockSetIsValidRecipient,
    // set by a scan; the page then opens on the pay screen instead of the destination form
    scannedRecipient: null as { addressFamily: 'evm' | 'solana' | 'tron' } | null,
    setScannedRecipient: mockSetScannedRecipient,
    setWithdrawData: jest.fn(),
    showCompatibilityModal: false,
    setShowCompatibilityModal: jest.fn(),
    isPreparingReview: false,
    setIsPreparingReview: jest.fn(),
    paymentError: null as string | null,
    setPaymentError: mockSetPaymentError,
    error: { showError: false, errorMessage: '' },
    setError: mockSetWithdrawError,
    chargeDetails,
    setChargeDetails: jest.fn(),
    setTransactionHash: mockSetTransactionHash,
    paymentDetails: null,
    setPaymentDetails: mockSetPaymentDetails,
    resetWithdrawFlow: jest.fn(),
}

jest.mock('@/features/withdraw/WithdrawFlowContext', () => ({
    useWithdrawFlow: () => mockWithdrawFlow,
}))

const mockSendMoney = jest.fn()
const mockSendTransactions = jest.fn()
// mutable so the frozen-spend tests can move the balance between setup and confirm
const mockWalletState = {
    spendableBalance: (100n * 10n ** 6n) as bigint | undefined,
    formattedSpendableBalance: '100.00',
}
jest.mock('@/hooks/wallet/useWallet', () => ({
    useWallet: () => ({
        isConnected: true,
        address: USER_ADDRESS,
        sendMoney: mockSendMoney,
        sendTransactions: mockSendTransactions,
        spendableBalance: mockWalletState.spendableBalance,
        formattedSpendableBalance: mockWalletState.formattedSpendableBalance,
    }),
}))

// Same-chain, same-token route: isXChain/isDiffToken false → sendMoney path.
const mockCrossChainTransfer = {
    transactions: [{ to: RECIPIENT, value: 0n, data: '0x' }],
    receiveAmount: '50',
    payAmount: null,
    feeUsd: 0,
    minDepositLimitUsd: 0,
    isCalculating: false,
    isXChain: false,
    isDiffToken: false,
    isFeeEstimationError: false,
    quoteExpiresAt: null as string | null,
    error: null,
    calculate: jest.fn(),
    reset: jest.fn(),
}
// the bridge-quote suite runs the page on the real route hook
let mockUsesRealRoute = false
jest.mock('@/features/payments/shared/hooks/useCrossChainTransfer', () => ({
    useCrossChainTransfer: () =>
        mockUsesRealRoute
            ? jest.requireActual('@/features/payments/shared/hooks/useCrossChainTransfer').useCrossChainTransfer()
            : mockCrossChainTransfer,
}))

const mockRecordPayment = jest.fn()
// stable across renders like the real hook's reset: the page's mount-reset effect
// depends on it, and a fresh function each render would re-run that reset
const mockResetPaymentRecorder = jest.fn()
jest.mock('@/features/payments/shared/hooks/usePaymentRecorder', () => ({
    usePaymentRecorder: () => ({
        isRecording: false,
        error: null,
        recordPayment: mockRecordPayment,
        reset: mockResetPaymentRecorder,
    }),
}))
// address book: react-query backed; these tests pin the charge-completion paths only
jest.mock('@/hooks/useSavedAddresses', () => ({
    useSavedAddresses: () => ({
        savedAddresses: [],
        isLoading: false,
        findSaved: () => undefined,
        save: { mutate: jest.fn() },
        rename: { mutateAsync: jest.fn() },
        remove: { mutateAsync: jest.fn() },
    }),
}))

import WithdrawCryptoPage from '../page'
import { chargesApi } from '@/services/charges'
import { requestsApi } from '@/services/requests'
import { SpendRecoveryAbortedError } from '@/hooks/wallet/signSpendRetry'
import { getSupportedChainsAndTokens } from '@/app/actions/supported-chains'
import { tokenSelectorContext } from '@/context/tokenSelector.context'
import { apiFetch } from '@/utils/api-fetch'
import { markSpendMayHaveBroadcast } from '@/hooks/wallet/spendBroadcast'

const render = (ui: React.ReactElement, options?: Omit<Parameters<typeof rtlRender>[1], 'wrapper'>) =>
    rtlRender(ui, { wrapper: IntlWrapper, ...options })

// ---------- helpers ----------

const PAYMENT_RESULT = { uuid: 'payment-1' }

const confirm = async () => {
    render(<WithdrawCryptoPage />)
    fireEvent.click(screen.getByTestId('confirm-withdraw'))
}

beforeEach(() => {
    mockDemoMode = false
    mockWithdrawFlow.showCompatibilityModal = false
    jest.clearAllMocks()
    window.localStorage.clear()
    mockReadUserOpOutcome.mockReset().mockResolvedValue('unknown')
    mockRecordPayment.mockResolvedValue(PAYMENT_RESULT)
    Object.assign(mockCrossChainTransfer, {
        isXChain: false,
        isDiffToken: false,
        quoteExpiresAt: null,
        feeUsd: 0,
        receiveAmount: '50',
        isCalculating: false,
        isFeeEstimationError: false,
        payAmount: null,
        minDepositLimitUsd: 0,
    })
    mockIsBelowRhinoMinDeposit.mockReturnValue(false)
    chargeDetails.chainId = '42161'
    mockIsWithdrawFeeDisproportionate.mockImplementation(() => false)
    mockWithdrawFlow.paymentError = null
    mockWithdrawFlow.scannedRecipient = null
    mockUrlAmount = '50'
    mockStepper.step = 'review'
    mockWithdrawFlow.isMaxWithdrawal = false
    mockWalletState.spendableBalance = 100n * 10n ** 6n
    mockWalletState.formattedSpendableBalance = '100.00'
    mockIsAmountWithinBalance.mockReset()
    mockIsAmountWithinBalance.mockImplementation(() => true)
})

// The fee is whatever Rhino's account-bound quote says, re-fetched on every
// attempt. Nothing in the client decides which networks charge.
describe('crypto withdraw confirm — network fee', () => {
    const realRule = jest.requireActual('@/utils/cross-chain-fee.utils').isWithdrawFeeDisproportionate

    it('shows the quoted fee verbatim and the quoted delivery beside it', () => {
        chargeDetails.chainId = '1'
        Object.assign(mockCrossChainTransfer, { isXChain: true, feeUsd: 1.53, receiveAmount: '48.47' })

        render(<WithdrawCryptoPage />)

        // pay mode: the quote already took the fee off what arrives
        expect(screen.getByTestId('network-fee').textContent).toBe('1.53')
        expect(screen.getByTestId('receive-amount').textContent).toBe('48.47')
    })

    it('shows the sponsored label when the quote prices the route at zero', () => {
        chargeDetails.chainId = '1'
        Object.assign(mockCrossChainTransfer, { isXChain: true, feeUsd: 0, receiveAmount: '50' })

        render(<WithdrawCryptoPage />)

        // a zero quote is Rhino saying this route costs nothing on our account
        expect(screen.getByTestId('network-fee').textContent).toBe('0')
        expect(screen.getByTestId('receive-amount').textContent).toBe('50')
    })

    it('stays sponsored on a same-chain withdrawal', () => {
        Object.assign(mockCrossChainTransfer, { isXChain: false, isDiffToken: false, feeUsd: 0 })

        render(<WithdrawCryptoPage />)

        expect(screen.getByTestId('network-fee').textContent).toBe('0')
    })

    it('blocks a withdrawal the quoted fee would swallow whole', () => {
        chargeDetails.chainId = 'solana'
        mockUrlAmount = '0.5'
        Object.assign(mockCrossChainTransfer, { isXChain: true, feeUsd: 0.5, receiveAmount: '0' })

        render(<WithdrawCryptoPage />)

        expect(screen.getByTestId('below-minimum').textContent).toBe(
            'The network fee is more than this withdrawal. Enter a larger amount or pick a cheaper network.'
        )
    })

    describe('the blocking messages follow the user language', () => {
        const renderIn = async (locale: 'es-419' | 'pt-BR') => {
            const messages = await loadMessages(locale)
            rtlRender(
                <NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
                    <WithdrawCryptoPage />
                </NextIntlClientProvider>
            )
        }

        it('shows the Rhino route minimum in pt-BR', async () => {
            chargeDetails.chainId = '1'
            mockIsBelowRhinoMinDeposit.mockReturnValue(true)
            Object.assign(mockCrossChainTransfer, { isXChain: true, payAmount: '3', minDepositLimitUsd: 5 })

            await renderIn('pt-BR')

            expect(screen.getByTestId('below-minimum').textContent).toBe('O mínimo desta rede é $5.')
        })

        it('shows the fee that leaves nothing to deliver in es-419', async () => {
            chargeDetails.chainId = 'solana'
            mockUrlAmount = '0.5'
            Object.assign(mockCrossChainTransfer, { isXChain: true, feeUsd: 0.5, receiveAmount: '0' })

            await renderIn('es-419')

            expect(screen.getByTestId('below-minimum').textContent).toBe(
                'La comisión de red supera este retiro. Ingresa un monto mayor o elige una red más barata.'
            )
        })
    })

    it('refuses to broadcast when the fee would take the whole withdrawal', async () => {
        mockUrlAmount = '1'
        chargeDetails.chainId = 'solana'
        Object.assign(mockCrossChainTransfer, { isXChain: true, feeUsd: 1, receiveAmount: '0' })

        await confirm()

        await waitFor(() => expect(mockSetWithdrawError).toHaveBeenCalled())
        expect(mockSendTransactions).not.toHaveBeenCalled()
        expect(mockSendMoney).not.toHaveBeenCalled()
    })

    // Page logic only: the mocked view has no disabled state, so a tap stands in
    // for Confirm and for Retry (set paymentError). Disabled buttons are pinned
    // in ConfirmWithdrawView.test.tsx. The flow context and the route quote are
    // made stateful here so the real charge reset and re-preparation run.
    it('refuses Confirm and Retry when the live fee rises past the amount, then needs a fresh $4 charge and quote to continue', async () => {
        const charge = (uuid: string, amount: string) => ({
            ...chargeDetails,
            uuid,
            tokenAmount: amount,
            chainId: 'solana',
        })
        // the fee the route quote reports, at whatever amount it is asked for
        let liveFee = 0.5
        mockCrossChainTransfer.calculate.mockImplementation((params: { source: { tokenAmount: string } }) => {
            const amount = params.source.tokenAmount
            Object.assign(mockCrossChainTransfer, {
                feeUsd: liveFee,
                payAmount: amount,
                receiveAmount: String(Number(amount) - liveFee),
            })
            return Promise.resolve()
        })
        mockWithdrawFlow.setChargeDetails.mockImplementation((next: typeof chargeDetails | null) => {
            mockWithdrawFlow.chargeDetails = next as typeof chargeDetails
        })
        jest.mocked(chargesApi.create)
            .mockResolvedValueOnce({ data: { id: 'charge-2' } } as never)
            .mockResolvedValueOnce({ data: { id: 'charge-4' } } as never)
        jest.mocked(chargesApi.get)
            .mockResolvedValueOnce(charge('charge-2', '2') as never)
            .mockResolvedValueOnce(charge('charge-4', '4') as never)
        mockSendTransactions.mockResolvedValue({
            userOpHash: '0xuserop',
            receipt: { transactionHash: '0xmined', status: 'success' },
            strategy: 'mixed',
            intentId: 'prep-intent-fee',
        })
        mockCrossChainTransfer.isXChain = true
        mockUrlAmount = '2'
        // the selected destination matches the charges returned above
        const originalChain = withdrawData.chain
        withdrawData.chain = { chainId: 'solana', networkName: 'Solana' } as never

        try {
            // prepare the $2 charge through the real setup, then enter review
            mockStepper.step = 'recipient'
            const view = render(<WithdrawCryptoPage />)
            selectDestinationAndReview()
            await waitFor(() => expect(mockWithdrawFlow.chargeDetails?.uuid).toBe('charge-2'))
            mockStepper.step = 'review'
            view.rerender(<WithdrawCryptoPage />)
            expect(mockCrossChainTransfer.calculate).toHaveBeenLastCalledWith(
                expect.objectContaining({
                    source: expect.objectContaining({ tokenAmount: '2' }),
                    contextId: 'charge-2',
                })
            )
            view.rerender(<WithdrawCryptoPage />)
            expect(screen.getByTestId('below-minimum').textContent).toBe('null')

            const expectNothingMoved = () => {
                expect(mockSendTransactions).not.toHaveBeenCalled()
                expect(mockSendMoney).not.toHaveBeenCalled()
                expect(mockStepperGoTo).not.toHaveBeenCalledWith('success')
                // a refused tap funds and creates nothing: only the $2 charge exists
                expect(chargesApi.create).toHaveBeenCalledTimes(1)
                expect(requestsApi.create).not.toHaveBeenCalled()
            }

            // the live fee rises past the $2 amount
            liveFee = 3
            Object.assign(mockCrossChainTransfer, { feeUsd: 3, receiveAmount: '0' })
            view.rerender(<WithdrawCryptoPage />)
            expect(screen.getByTestId('below-minimum').textContent).toBe(
                'The network fee is more than this withdrawal. Enter a larger amount or pick a cheaper network.'
            )
            fireEvent.click(screen.getByTestId('confirm-withdraw'))
            await waitFor(() =>
                expect(mockSetPaymentError).toHaveBeenCalledWith(
                    expect.stringMatching(/fee is more than this withdrawal/)
                )
            )
            expectNothingMoved()

            // Retry: an error is on screen and the fee is still too high
            mockWithdrawFlow.paymentError = 'Something went wrong'
            mockSetPaymentError.mockClear()
            view.rerender(<WithdrawCryptoPage />)
            fireEvent.click(screen.getByTestId('confirm-withdraw'))
            await waitFor(() =>
                expect(mockSetPaymentError).toHaveBeenCalledWith(
                    expect.stringMatching(/fee is more than this withdrawal/)
                )
            )
            expectNothingMoved()

            // the user goes back and raises the amount to $4: the page drops the
            // $2 charge, cancels its draft, and there is nothing left to confirm
            mockWithdrawFlow.paymentError = null
            mockStepper.step = 'amount'
            mockUrlAmount = '4'
            view.rerender(<WithdrawCryptoPage />)
            expect(mockWithdrawFlow.chargeDetails).toBeNull()
            expect(chargesApi.cancel).toHaveBeenCalledWith('charge-2')
            mockStepper.step = 'review'
            view.rerender(<WithdrawCryptoPage />)
            expect(screen.queryByTestId('confirm-withdraw')).not.toBeInTheDocument()
            expectNothingMoved()

            // Review at $4 prepares a fresh charge and quotes it at the same $3 fee
            mockStepper.step = 'amount'
            view.rerender(<WithdrawCryptoPage />)
            fireEvent.click(screen.getByTestId('review-cta'))
            await waitFor(() => expect(mockWithdrawFlow.chargeDetails?.uuid).toBe('charge-4'))
            expect(chargesApi.create).toHaveBeenLastCalledWith(
                expect.objectContaining({
                    local_price: { amount: '4', currency: 'USD' },
                    requestProps: expect.objectContaining({ chainId: 'solana' }),
                })
            )
            mockStepper.step = 'review'
            view.rerender(<WithdrawCryptoPage />)
            expect(mockCrossChainTransfer.calculate).toHaveBeenLastCalledWith(
                expect.objectContaining({
                    source: expect.objectContaining({ tokenAmount: '4' }),
                    destination: expect.objectContaining({ chainId: 'solana' }),
                    contextId: 'charge-4',
                })
            )
            view.rerender(<WithdrawCryptoPage />)
            expect(screen.getByTestId('network-fee').textContent).toBe('3')
            expect(screen.getByTestId('receive-amount').textContent).toBe('1')
            expect(screen.getByTestId('below-minimum').textContent).toBe('null')

            // one broadcast, sized by the fresh quote and recorded against the fresh charge
            fireEvent.click(screen.getByTestId('confirm-withdraw'))
            await waitFor(() => expect(mockStepperGoTo).toHaveBeenCalledWith('success'))
            expect(mockSendTransactions).toHaveBeenCalledTimes(1)
            expect(mockSendTransactions).toHaveBeenCalledWith(
                expect.anything(),
                expect.objectContaining({ requiredUsdcAmount: 4_000000n })
            )
            expect(mockSendMoney).not.toHaveBeenCalled()
            expect(mockRecordPayment).toHaveBeenCalledTimes(1)
            expect(mockRecordPayment).toHaveBeenCalledWith(expect.objectContaining({ chargeId: 'charge-4' }))
        } finally {
            withdrawData.chain = originalChain
            mockCrossChainTransfer.calculate.mockImplementation(() => undefined)
            mockWithdrawFlow.setChargeDetails.mockImplementation(() => undefined)
            mockWithdrawFlow.chargeDetails = chargeDetails
            mockCrossChainTransfer.payAmount = null
        }
    })

    it('raises the heads-up when the quoted fee dominates a small withdrawal', () => {
        mockIsWithdrawFeeDisproportionate.mockImplementation((...args: unknown[]) =>
            realRule(...(args as Parameters<typeof realRule>))
        )
        chargeDetails.chainId = '1'
        mockUrlAmount = '5'
        Object.assign(mockCrossChainTransfer, { isXChain: true, feeUsd: 1.5 })

        render(<WithdrawCryptoPage />)

        expect(screen.getByTestId('high-fee-warning').textContent).toBe('true')
    })
})

describe('crypto withdraw preparation', () => {
    it('shows preparation failures on the amount screen', () => {
        mockStepper.step = 'recipient'
        const view = render(<WithdrawCryptoPage />)
        fireEvent.click(screen.getByTestId('destination-cta'))
        mockWithdrawFlow.paymentError = 'Rate unavailable'
        view.rerender(<WithdrawCryptoPage />)
        expect(screen.getByRole('alert')).toHaveTextContent('Rate unavailable')
        expect(chargesApi.create).not.toHaveBeenCalled()
    })

    it('creates a standalone WITHDRAW charge without an existing request link', async () => {
        mockStepper.step = 'recipient'
        mockWithdrawFlow.recipient.name = ' Alice.eth '
        jest.mocked(chargesApi.create).mockResolvedValue({ data: { id: CHARGE_UUID } } as never)
        jest.mocked(chargesApi.get).mockResolvedValue(chargeDetails as never)
        try {
            render(<WithdrawCryptoPage />)
            selectDestinationAndReview()
            await waitFor(() => expect(mockWithdrawFlow.setShowCompatibilityModal).toHaveBeenCalledWith(true))
            expect(requestsApi.create).not.toHaveBeenCalled()
            expect(chargesApi.create).toHaveBeenCalledTimes(1)
            const [payload] = jest.mocked(chargesApi.create).mock.calls[0]
            expect(payload).not.toHaveProperty('requestId')
            expect(payload).toMatchObject({
                transactionType: 'WITHDRAW',
                local_price: { amount: '50', currency: 'USD' },
                requestProps: {
                    recipientAddress: RECIPIENT,
                    recipientEnsName: 'alice.eth',
                    chainId: '42161',
                    tokenAmount: '50',
                    tokenAddress: withdrawData.token.address,
                    tokenDecimals: 6,
                    tokenType: 1,
                    tokenSymbol: 'USDC',
                },
            })
            expect(mockWithdrawFlow.setChargeDetails).toHaveBeenLastCalledWith(chargeDetails)
        } finally {
            mockStepper.step = 'review'
        }
    })

    // TASK-22590: USDC on BNB Chain is 18-decimal on-chain. The request is
    // sized and labelled in destination units, so the catalog entry the
    // selector hands over must reach the charge as 18, not USDC's usual 6.
    it('sizes a BNB Chain USDC withdrawal request in 18-decimal destination units', async () => {
        const bsc = (await getSupportedChainsAndTokens())['56']
        const usdc = bsc.tokens.find((t) => t.symbol === 'USDC')!
        const original = { token: withdrawData.token, chain: withdrawData.chain }
        withdrawData.token = { address: usdc.address, symbol: usdc.symbol, decimals: usdc.decimals }
        withdrawData.chain = { chainId: 56, name: bsc.networkName }
        mockStepper.step = 'recipient'
        jest.mocked(chargesApi.create).mockResolvedValue({ data: { id: CHARGE_UUID } } as never)
        jest.mocked(chargesApi.get).mockResolvedValue(chargeDetails as never)
        try {
            render(<WithdrawCryptoPage />)
            selectDestinationAndReview()
            await waitFor(() => expect(chargesApi.create).toHaveBeenCalledTimes(1))
            const [payload] = jest.mocked(chargesApi.create).mock.calls[0]
            expect(payload).toMatchObject({
                local_price: { amount: '50', currency: 'USD' },
                requestProps: {
                    chainId: '56',
                    tokenAddress: usdc.address,
                    tokenSymbol: 'USDC',
                    tokenDecimals: 18,
                    tokenAmount: '50',
                },
            })
        } finally {
            Object.assign(withdrawData, original)
            mockStepper.step = 'review'
        }
    })

    // Keep the real money guard in the path so sending a zero destination
    // amount cannot look like a successful review in these tests.
    it.each([
        ['8453', 'ETH', undefined],
        ['56', 'BNB', undefined],
        ['42161', 'USDC', '50'],
        ['1', 'USDT', '50'],
        // A token that is not a dollar: '0', never the $50, and the API books what
        // Rhino delivered. Omitting it would make the API store the USD amount.
        ['8453', 'EURC', '0'],
        ['1', 'EURC', '0'],
        ['10', 'EURC', '0'],
        ['43114', 'USDe', '0'],
    ] as const)('posts the correct charge amount for %s %s', async (chainId, symbol, tokenAmount) => {
        const chain = (await getSupportedChainsAndTokens())[chainId]
        const token = chain.tokens.find((candidate) => candidate.symbol === symbol)!
        const original = { token: withdrawData.token, chain: withdrawData.chain }
        Object.assign(withdrawData, { token, chain })
        mockStepper.step = 'recipient'
        const realCharges: typeof import('@/services/charges') = jest.requireActual('@/services/charges')
        jest.mocked(chargesApi.create).mockImplementationOnce(realCharges.chargesApi.create)
        jest.mocked(chargesApi.get).mockResolvedValue(chargeDetails as never)
        jest.mocked(apiFetch).mockResolvedValueOnce({
            ok: true,
            json: async () => ({ data: { id: CHARGE_UUID } }),
        } as Response)
        try {
            render(<WithdrawCryptoPage />)
            selectDestinationAndReview()

            await waitFor(() => expect(mockWithdrawFlow.setShowCompatibilityModal).toHaveBeenCalledWith(true))
            expect(apiFetch).toHaveBeenCalledTimes(1)
            const [url, init] = jest.mocked(apiFetch).mock.calls[0]
            expect(url).toBe('/charges')
            expect(init?.method).toBe('POST')
            const payload = JSON.parse(String(init?.body))
            expect(payload).toMatchObject({
                transactionType: 'WITHDRAW',
                local_price: { amount: '50', currency: 'USD' },
                requestProps: {
                    chainId,
                    tokenAddress: token.address,
                    tokenSymbol: symbol,
                    tokenDecimals: token.decimals,
                    tokenType: tokenAmount === undefined ? 0 : 1,
                },
            })
            if (tokenAmount === undefined) {
                expect(payload.requestProps).not.toHaveProperty('tokenAmount')
            } else {
                expect(payload.requestProps.tokenAmount).toBe(tokenAmount)
            }
        } finally {
            Object.assign(withdrawData, original)
        }
    })
})

// Back with no in-app history landed on /withdraw?showAll=true, the full method
// list, and skipped the saved destinations. /withdraw shows them when there are any.
describe('crypto withdraw — Back without history', () => {
    it('falls back to the withdraw entry, not the full method list', () => {
        mockStepper.step = 'recipient'
        render(<WithdrawCryptoPage />)

        expect(mockSafeBackFallbacks.at(-1)).toBe('/withdraw')
    })
})

describe('crypto withdraw amount step — balance label', () => {
    it('shows the two-decimal display balance, never the raw USDC units', () => {
        mockStepper.step = 'recipient'
        mockWalletState.spendableBalance = 11_652_683n
        mockWalletState.formattedSpendableBalance = '11.65'
        const view = render(<WithdrawCryptoPage />)
        fireEvent.click(screen.getByTestId('destination-cta'))
        view.rerender(<WithdrawCryptoPage />)
        expect(screen.getByTestId('balance-label')).toHaveTextContent(/^11\.65$/)
    })
})

describe('crypto withdraw confirm — expired Rhino quote', () => {
    afterEach(() => jest.useRealTimers())

    it('re-quotes instead of signing when the quote aged out while the screen sat open', async () => {
        jest.useFakeTimers({ now: new Date('2026-09-01T12:00:00Z') })
        // Fresh at render: expires in 60s.
        Object.assign(mockCrossChainTransfer, {
            isXChain: true,
            quoteExpiresAt: new Date(Date.now() + 60_000).toISOString(),
        })
        render(<WithdrawCryptoPage />)

        const quotesBeforeTap = mockCrossChainTransfer.calculate.mock.calls.length

        // …then the user waits past it. No render happens in between.
        jest.setSystemTime(Date.now() + 120_000)
        fireEvent.click(screen.getByTestId('confirm-withdraw'))

        await waitFor(() => expect(mockCrossChainTransfer.calculate).toHaveBeenCalledTimes(quotesBeforeTap + 1))
        expect(mockSendTransactions).not.toHaveBeenCalled()
        expect(mockSendMoney).not.toHaveBeenCalled()
        expect(mockStepperGoTo).not.toHaveBeenCalledWith('success')
    })

    it('a tap with nothing prepared (an expiry refresh that failed) re-quotes instead of dead-ending', async () => {
        Object.assign(mockCrossChainTransfer, { isXChain: true, transactions: null, quoteExpiresAt: null })
        try {
            render(<WithdrawCryptoPage />)
            const quotesBeforeTap = mockCrossChainTransfer.calculate.mock.calls.length

            fireEvent.click(screen.getByTestId('confirm-withdraw'))

            await waitFor(() => expect(mockCrossChainTransfer.calculate).toHaveBeenCalledTimes(quotesBeforeTap + 1))
            expect(mockSendTransactions).not.toHaveBeenCalled()
            expect(mockSetWithdrawError).not.toHaveBeenCalledWith(expect.objectContaining({ showError: true }))
        } finally {
            Object.assign(mockCrossChainTransfer, { transactions: [{ to: RECIPIENT, value: 0n, data: '0x' }] })
        }
    })

    // A failed quote is copied into the page-level error. If a later tap
    // re-quotes successfully, that copy has to go — otherwise the screen keeps
    // the old failure and a Retry CTA over a route that is actually ready, and
    // the next tap broadcasts under a stale error.
    it('drops the copied route error when a retry re-quotes', async () => {
        Object.assign(mockCrossChainTransfer, {
            isXChain: true,
            transactions: null,
            quoteExpiresAt: null,
            error: 'Rhino route unavailable',
        })
        try {
            render(<WithdrawCryptoPage />)
            // The propagation effect copies the hook's error onto the page.
            await waitFor(() => expect(mockSetPaymentError).toHaveBeenCalledWith('Rhino route unavailable'))
            mockSetPaymentError.mockClear()

            fireEvent.click(screen.getByTestId('confirm-withdraw'))

            await waitFor(() => expect(mockSetPaymentError).toHaveBeenCalledWith(null))
            expect(mockSendTransactions).not.toHaveBeenCalled()
        } finally {
            Object.assign(mockCrossChainTransfer, {
                isXChain: false,
                transactions: [{ to: RECIPIENT, value: 0n, data: '0x' }],
                error: null,
            })
        }
    })

    it('signs while the quote is still fresh', async () => {
        jest.useFakeTimers({ now: new Date('2026-09-01T12:00:00Z') })
        Object.assign(mockCrossChainTransfer, {
            isXChain: true,
            quoteExpiresAt: new Date(Date.now() + 120_000).toISOString(),
        })
        mockSendTransactions.mockResolvedValue({
            userOpHash: '0xuserop',
            receipt: { transactionHash: '0xmined', status: 'success' },
            strategy: 'mixed',
            intentId: 'prep-intent-9',
        })
        render(<WithdrawCryptoPage />)
        // Entering the review step quotes once; the tap must not quote again.
        const quotesBeforeTap = mockCrossChainTransfer.calculate.mock.calls.length

        jest.setSystemTime(Date.now() + 10_000)
        fireEvent.click(screen.getByTestId('confirm-withdraw'))

        await waitFor(() => expect(mockSendTransactions).toHaveBeenCalled())
        expect(mockCrossChainTransfer.calculate).toHaveBeenCalledTimes(quotesBeforeTap)
    })
})

// ---------- tests ----------

describe('crypto withdraw confirm — charge completion', () => {
    it('passes the charge uuid to sendMoney so collateral-only spends settle the charge server-side', async () => {
        mockSendMoney.mockResolvedValue({
            txHash: '0xbetx',
            userOpHash: undefined,
            receipt: null,
            strategy: 'collateral-only',
            intentId: CHARGE_UUID,
        })

        await confirm()

        await waitFor(() => expect(mockStepperGoTo).toHaveBeenCalledWith('success'))
        expect(mockSendMoney).toHaveBeenCalledWith(
            RECIPIENT,
            '50',
            expect.objectContaining({ kind: 'CRYPTO_WITHDRAW', chargeId: CHARGE_UUID })
        )
        // recordPayment fires as the idempotent recovery net (backend already
        // settled the charge via /submit's trusted completion).
        expect(mockRecordPayment).toHaveBeenCalledWith(
            expect.objectContaining({ chargeId: CHARGE_UUID, txHash: '0xbetx', payerAddress: USER_ADDRESS })
        )
        expect(mockSetPaymentDetails).toHaveBeenCalledWith(PAYMENT_RESULT)
    })

    it('records the payment for mixed same-chain spends (used to be skipped → charge rotted PENDING)', async () => {
        mockSendMoney.mockResolvedValue({
            txHash: undefined,
            userOpHash: '0xuserop',
            receipt: { transactionHash: '0xmined', status: 'success' },
            strategy: 'mixed',
            intentId: 'prep-intent-1',
        })

        await confirm()

        await waitFor(() => expect(mockStepperGoTo).toHaveBeenCalledWith('success'))
        // The mined tx hash (not the userOp hash) must reach the validator.
        expect(mockRecordPayment).toHaveBeenCalledWith(
            expect.objectContaining({ chargeId: CHARGE_UUID, txHash: '0xmined' })
        )
        expect(mockPosthogCapture).toHaveBeenCalledWith('withdraw_completed', expect.anything())
    })

    it('still shows success when recordPayment fails after a collateral-routed spend (funds already moved)', async () => {
        mockSendMoney.mockResolvedValue({
            txHash: '0xbetx',
            userOpHash: undefined,
            receipt: null,
            strategy: 'collateral-only',
            intentId: CHARGE_UUID,
        })
        mockRecordPayment.mockRejectedValue(new Error('network blip'))

        await confirm()

        await waitFor(() => expect(mockStepperGoTo).toHaveBeenCalledWith('success'))
        // The failing call MUST have been attempted — pre-fix code never called
        // recordPayment on this path, which is the bug.
        expect(mockRecordPayment).toHaveBeenCalled()
        expect(mockSetPaymentDetails).toHaveBeenCalledWith(null)
        expect(mockCaptureMessage).toHaveBeenCalled()
        // No user-facing failure for a withdrawal that succeeded on-chain.
        expect(mockPosthogCapture).not.toHaveBeenCalledWith('withdraw_failed', expect.anything())
        expect(mockSetWithdrawError).not.toHaveBeenCalledWith(expect.objectContaining({ showError: true }))
    })

    it('still shows success when recordPayment fails after a mixed same-chain spend (tolerance covers mixed too)', async () => {
        mockSendMoney.mockResolvedValue({
            txHash: undefined,
            userOpHash: '0xuserop',
            receipt: { transactionHash: '0xmined', status: 'success' },
            strategy: 'mixed',
            intentId: 'prep-intent-1',
        })
        mockRecordPayment.mockRejectedValue(new Error('network blip'))

        const view = render(<WithdrawCryptoPage />)
        fireEvent.click(screen.getByTestId('confirm-withdraw'))

        await waitFor(() => expect(mockStepperGoTo).toHaveBeenCalledWith('success'))
        expect(mockRecordPayment).toHaveBeenCalled()
        expect(mockCaptureMessage).toHaveBeenCalled()
        expect(mockPosthogCapture).not.toHaveBeenCalledWith('withdraw_failed', expect.anything())
        mockStepper.step = 'success'
        view.rerender(<WithdrawCryptoPage />)
        expect(screen.getByTestId('payment-success')).toHaveAttribute('data-status', 'completed')
    })

    it.each([
        { demo: true, expected: 'completed' },
        { demo: false, expected: 'processing' },
    ])('shows $expected for a smart-only send without a mined receipt (demo = $demo)', async ({ demo, expected }) => {
        mockDemoMode = demo
        mockSendMoney.mockResolvedValue({ strategy: 'smart-only', userOpHash: '0x' + 'de'.repeat(32), receipt: null })
        const view = render(<WithdrawCryptoPage />)
        fireEvent.click(screen.getByTestId('confirm-withdraw'))
        await waitFor(() => expect(mockStepperGoTo).toHaveBeenCalledWith('success'))
        mockStepper.step = 'success'
        view.rerender(<WithdrawCryptoPage />)
        expect(screen.getByTestId('payment-success')).toHaveAttribute('data-status', expected)
    })

    it('skips recordPayment when a mixed spend has no mined receipt (a userOp hash would poison the validator)', async () => {
        mockSendMoney.mockResolvedValue({
            txHash: undefined,
            userOpHash: '0xuserop',
            receipt: null,
            strategy: 'mixed',
            intentId: 'prep-intent-1',
        })

        const view = render(<WithdrawCryptoPage />)
        fireEvent.click(screen.getByTestId('confirm-withdraw'))

        await waitFor(() => expect(mockStepperGoTo).toHaveBeenCalledWith('success'))
        expect(mockRecordPayment).not.toHaveBeenCalled()
        expect(mockCaptureMessage).toHaveBeenCalled()
        expect(mockSetPaymentDetails).toHaveBeenCalledWith(null)
        expect(mockPosthogCapture).not.toHaveBeenCalledWith('withdraw_failed', expect.anything())
        mockStepper.step = 'success'
        view.rerender(<WithdrawCryptoPage />)
        expect(screen.getByTestId('payment-success')).toHaveAttribute('data-status', 'processing')
    })

    it('still records cross-chain mixed spends without a mined receipt (skip guard is same-chain only)', async () => {
        Object.assign(mockCrossChainTransfer, { isXChain: true })
        mockSendTransactions.mockResolvedValue({
            userOpHash: '0xuserop',
            receipt: null,
            strategy: 'mixed',
            intentId: 'prep-intent-3',
        })

        await confirm()

        await waitFor(() => expect(mockStepperGoTo).toHaveBeenCalledWith('success'))
        // Cross-chain keeps recording whatever hash it has (pre-existing
        // behavior): the BE validator's cross-chain branch completes from the
        // source-chain submission and never runs same-chain tx matching, so
        // the mixed-without-receipt skip must not apply here.
        expect(mockRecordPayment).toHaveBeenCalledWith(expect.objectContaining({ txHash: '0xuserop' }))
    })

    it('a recordPayment failure after a cross-chain send goes to recovery, never to Retry (mixed funding included)', async () => {
        // isDiffToken-only on purpose: same-chain USDC→ETH historically got
        // silently downgraded to a plain transfer (see isCrossChainWithdrawal)
        // — pin that token-boundary-only also routes through sendTransactions.
        Object.assign(mockCrossChainTransfer, { isDiffToken: true })
        mockSendTransactions.mockResolvedValue({
            userOpHash: '0xuserop',
            receipt: { transactionHash: '0xmined', status: 'success' },
            strategy: 'mixed',
            intentId: 'prep-intent-2',
        })
        mockRecordPayment.mockRejectedValueOnce(new Error('record failed'))
        jest.mocked(chargesApi.get).mockResolvedValue({ ...chargeDetails, status: 'PENDING' } as never)

        await confirm()

        // the recovery records the same hash again: the charge is booked
        await waitFor(() => expect(mockStepperGoTo).toHaveBeenCalledWith('success'))
        expect(mockSendTransactions).toHaveBeenCalledTimes(1)
        expect(mockSendMoney).not.toHaveBeenCalled()
        expect(mockRecordPayment).toHaveBeenCalledTimes(2)
        expect(mockRecordPayment).toHaveBeenLastCalledWith(expect.objectContaining({ txHash: '0xmined' }))
        expect(mockSetPaymentDetails).toHaveBeenLastCalledWith(PAYMENT_RESULT)
        expect(mockSetWithdrawError).not.toHaveBeenCalledWith(expect.objectContaining({ showError: true }))
        expect(mockPosthogCapture).not.toHaveBeenCalledWith('withdraw_failed', expect.anything())
    })

    it('a recordPayment failure on the smart-only path goes to recovery, never to Retry', async () => {
        mockSendMoney.mockResolvedValue({
            txHash: undefined,
            userOpHash: '0xuserop',
            receipt: { transactionHash: '0xmined', status: 'success' },
            strategy: 'smart-only',
            intentId: undefined,
        })
        mockRecordPayment.mockRejectedValueOnce(new Error('record failed'))
        jest.mocked(chargesApi.get).mockResolvedValue({ ...chargeDetails, status: 'PENDING' } as never)

        await confirm()

        await waitFor(() => expect(mockStepperGoTo).toHaveBeenCalledWith('success'))
        expect(mockSendMoney).toHaveBeenCalledTimes(1)
        expect(mockRecordPayment).toHaveBeenCalledTimes(2)
        expect(mockSetWithdrawError).not.toHaveBeenCalledWith(expect.objectContaining({ showError: true }))
    })
})

/**
 * The spend engine checks the card controller before it prepares or signs
 * anything, and that check can end the attempt: the re-approval prompt was
 * dismissed, or the screen was left. Nothing was broadcast and no charge was
 * paid, so the review screen must not read as a failed withdrawal.
 */
describe('crypto withdraw — card re-approval cancelled before the broadcast', () => {
    it('leaves the review screen clean: no error, no failure report, no success step', async () => {
        mockSendMoney.mockRejectedValue(new SpendRecoveryAbortedError(new Error('grant dismissed')))

        await confirm()

        await waitFor(() => expect(mockSendMoney).toHaveBeenCalled())
        expect(mockRecordPayment).not.toHaveBeenCalled()
        expect(mockStepperGoTo).not.toHaveBeenCalledWith('success')
        expect(mockSetWithdrawError).not.toHaveBeenCalledWith(expect.objectContaining({ showError: true }))
        expect(mockPosthogCapture).not.toHaveBeenCalledWith('withdraw_failed', expect.anything())
    })

    it('a real broadcast failure still surfaces and is reported', async () => {
        mockSendMoney.mockRejectedValue(new Error('bundler 502'))

        await confirm()

        await waitFor(() =>
            expect(mockSetWithdrawError).toHaveBeenCalledWith(expect.objectContaining({ showError: true }))
        )
        expect(mockPosthogCapture).toHaveBeenCalledWith('withdraw_failed', expect.anything())
    })
})

/**
 * Replays the ChargeSendFlow.tla counterexamples on the crypto withdrawal
 * (verification/tla/ChargeSendFlow.tla, Buggy cfgs). Each
 * trace ended, before the shared guard, with Confirm offered again while the
 * first transfer could still land.
 */
describe('crypto withdraw — a lost answer is read back, never sent again (TASK-19581 double-spend)', () => {
    const OP = { userOpHash: `0x${'ab'.repeat(32)}`, nonce: '7' }
    const MARKER_KEY = `peanut:pendingChargeSend:u1:withdraw-crypto:42161:${RECIPIENT}`
    const sendLosesItsAnswer = () =>
        mockSendMoney.mockImplementation(
            async (_to: string, _amount: string, opts: { onBroadcast?: (b: unknown) => void }) => {
                opts.onBroadcast?.({ via: 'wallet', userOp: OP })
                throw markSpendMayHaveBroadcast(new Error('bundler request timed out'))
            }
        )

    it('a send that failed after its broadcast is found on chain, recorded, and never sent again', async () => {
        sendLosesItsAnswer()
        mockReadUserOpOutcome.mockResolvedValue({ executed: '0xfound' })
        jest.mocked(chargesApi.get).mockResolvedValue({ ...chargeDetails, status: 'PENDING' } as never)

        render(<WithdrawCryptoPage />)
        fireEvent.click(screen.getByTestId('confirm-withdraw'))
        await waitFor(() => expect(mockStepperGoTo).toHaveBeenCalledWith('success'))

        expect(mockReadUserOpOutcome).toHaveBeenCalledWith(OP, USER_ADDRESS)
        expect(mockRecordPayment).toHaveBeenCalledWith(expect.objectContaining({ txHash: '0xfound' }))
        expect(mockSetTransactionHash).toHaveBeenCalledWith('0xfound')
        expect(mockSetWithdrawError).not.toHaveBeenCalledWith(expect.objectContaining({ showError: true }))
        expect(mockPosthogCapture).not.toHaveBeenCalledWith('withdraw_failed', expect.anything())

        fireEvent.click(screen.getByTestId('confirm-withdraw'))
        expect(mockSendMoney).toHaveBeenCalledTimes(1)
    })

    it('while the send may still land, Confirm stays off, also after Back and a new review', async () => {
        jest.useFakeTimers()
        try {
            sendLosesItsAnswer()
            jest.mocked(chargesApi.get).mockResolvedValue({ ...chargeDetails, status: 'PENDING' } as never)
            const view = render(<WithdrawCryptoPage />)
            fireEvent.click(screen.getByTestId('confirm-withdraw'))
            await act(async () => {
                await jest.advanceTimersByTimeAsync(0)
            })
            expect(screen.getByTestId('confirm-processing')).toHaveTextContent('true')

            // the recovery window ends with the op still nowhere: the confirming screen, marker kept
            await act(async () => {
                await jest.advanceTimersByTimeAsync(65_000)
            })
            expect(mockStepperGoTo).toHaveBeenLastCalledWith('success')
            expect(window.localStorage.getItem(MARKER_KEY)).not.toBeNull()

            // Back to the amount and a new review for the same destination
            fireEvent.click(screen.getByTestId('back-review'))
            view.rerender(<WithdrawCryptoPage />)
            expect(screen.getByTestId('confirm-processing')).toHaveTextContent('true')
            fireEvent.click(screen.getByTestId('confirm-withdraw'))
            await act(async () => {
                await jest.advanceTimersByTimeAsync(0)
            })
            expect(mockSendMoney).toHaveBeenCalledTimes(1)
            expect(mockSendTransactions).not.toHaveBeenCalled()
            view.unmount()
            await act(async () => {
                await jest.advanceTimersByTimeAsync(5_000)
            })
        } finally {
            jest.clearAllTimers()
            jest.useRealTimers()
        }
    })

    it('Confirm comes back once the chain proves nothing moved', async () => {
        sendLosesItsAnswer()
        mockReadUserOpOutcome.mockResolvedValue('reverted')
        jest.mocked(chargesApi.get).mockResolvedValue({ ...chargeDetails, status: 'PENDING' } as never)

        render(<WithdrawCryptoPage />)
        fireEvent.click(screen.getByTestId('confirm-withdraw'))
        await waitFor(() =>
            expect(mockSetPaymentError).toHaveBeenCalledWith(
                'This payment did not go through, and no money left your wallet. You can try again.'
            )
        )
        // the review of this charge stays, with Confirm back on
        expect(mockStepperGoTo).not.toHaveBeenCalled()
        expect(window.localStorage.getItem(MARKER_KEY)).toBeNull()
        expect(screen.getByTestId('confirm-processing')).toHaveTextContent('false')
    })

    it('a failure BEFORE any tx identifier exists retries with a fresh broadcast (nothing was spent)', async () => {
        mockSendMoney.mockRejectedValueOnce(new Error('user rejected signature')).mockResolvedValueOnce({
            txHash: '0xbetx',
            userOpHash: undefined,
            receipt: null,
            strategy: 'collateral-only',
            intentId: CHARGE_UUID,
        })

        render(<WithdrawCryptoPage />)
        fireEvent.click(screen.getByTestId('confirm-withdraw'))
        await waitFor(() => expect(mockPosthogCapture).toHaveBeenCalledWith('withdraw_failed', expect.anything()))

        fireEvent.click(screen.getByTestId('confirm-withdraw'))
        await waitFor(() => expect(mockStepperGoTo).toHaveBeenCalledWith('success'))

        // No spend happened on attempt 1, so attempt 2 legitimately broadcasts.
        expect(mockSendMoney).toHaveBeenCalledTimes(2)
    })
})

/**
 * An ETH withdrawal goes through a Rhino bridge quote that the API commits to
 * the charge, and it refuses a second commitment with 409 until that quote
 * expires. The page runs here on the real route hook, against that rule.
 */
describe('crypto withdraw — a committed bridge quote survives a send that moved nothing (TASK-23300)', () => {
    const QUOTE_LIFE_MS = 60_000
    const prev = { chainId: chargeDetails.chainId, tokenAddress: chargeDetails.tokenAddress }
    let committedUntil = 0
    let calls: string[] = []
    const reply = (status: number, body: unknown) => ({
        ok: status < 400,
        status,
        headers: new Headers(),
        json: async () => body,
        text: async () => JSON.stringify(body),
    })

    beforeEach(() => {
        jest.useFakeTimers({ now: new Date('2026-09-01T12:00:00Z') })
        mockUsesRealRoute = true
        committedUntil = 0
        calls = []
        let expiresAt = 0
        Object.assign(chargeDetails, { chainId: '8453', tokenAddress: '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE' })
        jest.mocked(apiFetch).mockImplementation((async (path: string) => {
            calls.push(path)
            if (path === '/rhino/bridge/quote') {
                expiresAt = Date.now() + QUOTE_LIFE_MS
                return reply(200, {
                    quoteId: `quote-${calls.length}`,
                    isSwap: true,
                    payAmount: '50',
                    receiveAmount: '0.02',
                    feeUsd: 0.1,
                    expiresAt: new Date(expiresAt).toISOString(),
                })
            }
            if (committedUntil > Date.now())
                return reply(409, { error: 'This transfer already has a live commitment.' })
            committedUntil = expiresAt
            return reply(200, {
                commitmentId: 'ab',
                calldata: { to: '', data: '', value: '' },
                contractAddress: '0x4444444444444444444444444444444444444444',
                kind: 'deposit-with-id',
            })
        }) as never)
    })
    afterEach(() => {
        jest.clearAllTimers()
        jest.useRealTimers()
        mockUsesRealRoute = false
        Object.assign(chargeDetails, prev)
        jest.mocked(apiFetch).mockReset()
    })

    const pass = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)))
    const review = async () => {
        const view = render(<WithdrawCryptoPage />)
        await pass(0)
        expect(calls).toEqual(['/rhino/bridge/quote', '/rhino/bridge/commit'])
        return view
    }

    it('a dismissed passkey keeps the quote, and Confirm sends the same transactions', async () => {
        mockSendTransactions.mockRejectedValueOnce(new Error('passkey dismissed')).mockResolvedValueOnce({
            userOpHash: '0xop',
            receipt: { status: 'success', transactionHash: '0xmined' },
            strategy: 'smart-only',
        })
        await review()

        fireEvent.click(screen.getByTestId('confirm-withdraw'))
        await pass(0)
        expect(mockSetPaymentError).toHaveBeenCalledWith('passkey dismissed')
        fireEvent.click(screen.getByTestId('confirm-withdraw'))
        await pass(0)

        expect(calls).toHaveLength(2)
        expect(mockSendTransactions).toHaveBeenCalledTimes(2)
        expect(mockSendTransactions.mock.calls[1][0]).toBe(mockSendTransactions.mock.calls[0][0])
        expect(mockStepperGoTo).toHaveBeenCalledWith('success')
    })

    it('a tap near the expiry signs nothing, waits the commitment out, then shows one fresh quote', async () => {
        await review()
        await pass(QUOTE_LIFE_MS - 10_000)

        fireEvent.click(screen.getByTestId('confirm-withdraw'))
        await pass(9_000)
        fireEvent.click(screen.getByTestId('confirm-withdraw'))
        expect(calls).toHaveLength(2)

        await pass(2_000)
        expect(calls).toHaveLength(4)
        expect(screen.getByTestId('receive-amount').textContent).toBe('0.02')
        expect(mockSetPaymentError).not.toHaveBeenCalledWith(expect.any(String))
        expect(mockSendTransactions).not.toHaveBeenCalled()
    })

    it('leaving the review during that wait quotes nothing more', async () => {
        const view = await review()
        await pass(QUOTE_LIFE_MS - 10_000)
        fireEvent.click(screen.getByTestId('confirm-withdraw'))
        await pass(0)

        mockStepper.step = 'recipient'
        view.rerender(<WithdrawCryptoPage />)
        await pass(QUOTE_LIFE_MS)

        expect(calls).toHaveLength(2)
    })

    it('a send with an unknown outcome is never quoted again, also past the expiry', async () => {
        mockSendTransactions.mockImplementation(async (_txs: unknown, opts: { onBroadcast?: (b: unknown) => void }) => {
            opts.onBroadcast?.({ via: 'wallet', userOp: { userOpHash: `0x${'ab'.repeat(32)}`, nonce: '7' } })
            throw markSpendMayHaveBroadcast(new Error('bundler request timed out'))
        })
        jest.mocked(chargesApi.get).mockResolvedValue({ ...chargeDetails, status: 'PENDING' } as never)
        const view = await review()

        fireEvent.click(screen.getByTestId('confirm-withdraw'))
        await pass(QUOTE_LIFE_MS * 2)
        fireEvent.click(screen.getByTestId('confirm-withdraw'))
        await pass(0)

        expect(calls).toHaveLength(2)
        expect(mockSendTransactions).toHaveBeenCalledTimes(1)
        view.unmount()
    })
})

/*
 * Release 171 review (ui-money#3): a withdrawal to an address ended in flight
 * (marker kept). On a later visit the flow had no withdrawData on the amount
 * step, so Continue created a new charge; the review then resumed the old
 * withdrawal's recovery, which swapped the old charge in under the new amount.
 */
describe('crypto withdraw — a revisit while an earlier withdrawal to the address is pending', () => {
    const OP = { userOpHash: `0x${'cd'.repeat(32)}`, nonce: '3' }
    const MARKER_KEY = `peanut:pendingChargeSend:u1:withdraw-crypto:42161:${RECIPIENT}`
    const OLD_CHARGE = { ...chargeDetails, uuid: 'charge-old', tokenAmount: '100', currencyAmount: '100' }
    const { chargesApi: charges } = jest.requireMock('@/services/charges') as {
        chargesApi: { create: jest.Mock; get: jest.Mock }
    }

    // a new visit: the flow holds no charge and no prepared withdrawal; the
    // user picks the same address and lands on the amount step
    const revisit = () => {
        window.localStorage.setItem(
            MARKER_KEY,
            JSON.stringify({ chargeId: 'charge-old', startedAt: Date.now(), userOps: [OP], backendBroadcast: false })
        )
        Object.assign(mockWithdrawFlow, { withdrawData: null, chargeDetails: null })
        mockStepper.step = 'recipient'
        mockUrlAmount = '20'
        charges.create.mockResolvedValue({ data: { id: 'charge-new' } })
        const view = render(<WithdrawCryptoPage />)
        fireEvent.click(screen.getByTestId('destination-cta'))
        view.rerender(<WithdrawCryptoPage />)
        return view
    }
    afterEach(() => {
        Object.assign(mockWithdrawFlow, { withdrawData, chargeDetails })
    })
    // the scanned pay screen, with its network picker on a chain
    const payScreenOn = (selectedChainID: string) => (
        <tokenSelectorContext.Provider
            value={{ resetTokenContextProvider: jest.fn(), selectedChainID, selectedTokenAddress: '' } as never}
        >
            <WithdrawCryptoPage />
        </tokenSelectorContext.Provider>
    )

    // Chip on ui#4346: a refused tap for one network left Pay off for every other network of the address
    it('a hold on one network of a scanned address leaves Pay on for another network', async () => {
        window.localStorage.setItem(
            MARKER_KEY,
            JSON.stringify({
                chargeId: '',
                owner: 'other-tab',
                startedAt: Date.now(),
                userOps: [],
                backendBroadcast: false,
            })
        )
        charges.create.mockResolvedValue({ data: { id: 'charge-base' } })
        charges.get.mockResolvedValue({ ...chargeDetails, uuid: 'charge-base', chainId: '8453' })
        Object.assign(mockWithdrawFlow, { withdrawData: null, chargeDetails: null })
        mockWithdrawFlow.scannedRecipient = { addressFamily: 'evm' }
        mockStepper.step = 'recipient'
        mockUrlAmount = '20'
        const view = render(payScreenOn('42161'))

        // Arbitrum is held by the other tab's claim: the tap creates nothing, and Pay goes off there
        fireEvent.click(screen.getByTestId('pay-cta'))
        await act(async () => {})
        expect(charges.create).not.toHaveBeenCalled()
        expect(screen.getByTestId('pay-cta')).toHaveAttribute('data-continue-disabled', 'true')

        // the picker moves to Base, which has no hold: Pay is on and the tap creates the charge
        view.rerender(payScreenOn('8453'))
        expect(screen.getByTestId('pay-cta')).toHaveAttribute('data-continue-disabled', 'false')
        const arbitrum = withdrawData.chain
        Object.assign(withdrawData, { chain: { chainId: 8453, name: 'Base' } })
        try {
            fireEvent.click(screen.getByTestId('pay-cta'))
            await waitFor(() => expect(charges.create).toHaveBeenCalledTimes(1))
            expect(charges.create).toHaveBeenCalledWith(
                expect.objectContaining({ requestProps: expect.objectContaining({ chainId: '8453' }) })
            )
        } finally {
            Object.assign(withdrawData, { chain: arbitrum })
        }
    })

    it('holds Continue and creates no charge while the earlier withdrawal may still land', async () => {
        jest.useFakeTimers()
        try {
            charges.get.mockResolvedValue({ ...OLD_CHARGE, status: 'PENDING' })
            const view = revisit()
            await act(async () => {
                await jest.advanceTimersByTimeAsync(0)
            })

            expect(charges.get).toHaveBeenCalledWith('charge-old')
            expect(screen.getByTestId('review-cta')).toHaveAttribute('data-continue-disabled', 'true')
            fireEvent.click(screen.getByTestId('review-cta'))
            await act(async () => {
                await jest.advanceTimersByTimeAsync(0)
            })
            expect(charges.create).not.toHaveBeenCalled()
            view.unmount()
            await act(async () => {
                await jest.advanceTimersByTimeAsync(5_000)
            })
        } finally {
            jest.clearAllTimers()
            jest.useRealTimers()
        }
    })

    it('an earlier withdrawal found booked shows its own success, not the amount typed since', async () => {
        charges.get.mockResolvedValue({ ...OLD_CHARGE, status: 'COMPLETED' })
        revisit()

        await waitFor(() => expect(mockStepperGoTo).toHaveBeenCalledWith('success'))
        expect(mockWithdrawFlow.setChargeDetails).toHaveBeenCalledWith(expect.objectContaining({ uuid: 'charge-old' }))
        expect(mockWithdrawFlow.setWithdrawData).toHaveBeenCalledWith(
            expect.objectContaining({ address: RECIPIENT, chain: withdrawData.chain, amount: '100' })
        )
        expect(charges.create).not.toHaveBeenCalled()
        expect(mockSendMoney).not.toHaveBeenCalled()
    })

    it('an earlier withdrawal proven not sent frees the address: Continue creates the new charge', async () => {
        mockReadUserOpOutcome.mockResolvedValue('reverted')
        charges.get.mockImplementation(async (id: string) =>
            id === 'charge-old' ? { ...OLD_CHARGE, status: 'PENDING' } : { ...chargeDetails, uuid: id }
        )
        const view = revisit()

        await waitFor(() => expect(window.localStorage.getItem(MARKER_KEY)).toBeNull())
        // the amount step stays, with the not-sent message, and never opens the old charge's review
        expect(mockStepperGoTo).toHaveBeenLastCalledWith('amount')
        expect(mockSetPaymentError).toHaveBeenCalledWith(
            'This payment did not go through, and no money left your wallet. You can try again.'
        )
        view.rerender(<WithdrawCryptoPage />)
        expect(screen.getByTestId('review-cta')).toHaveAttribute('data-continue-disabled', 'false')
        fireEvent.click(screen.getByTestId('review-cta'))
        await waitFor(() => expect(charges.create).toHaveBeenCalledTimes(1))
        expect(charges.create).toHaveBeenCalledWith(
            expect.objectContaining({ local_price: { amount: '20', currency: 'USD' } })
        )
    })

    it('the pay screen of a scanned address creates no charge while a withdrawal to it is pending', async () => {
        jest.useFakeTimers()
        try {
            window.localStorage.setItem(
                MARKER_KEY,
                JSON.stringify({
                    chargeId: 'charge-old',
                    startedAt: Date.now(),
                    userOps: [OP],
                    backendBroadcast: false,
                })
            )
            charges.get.mockResolvedValue({ ...OLD_CHARGE, status: 'PENDING' })
            Object.assign(mockWithdrawFlow, { withdrawData: null, chargeDetails: null })
            mockWithdrawFlow.scannedRecipient = { addressFamily: 'evm' }
            mockStepper.step = 'recipient'
            mockUrlAmount = '20'
            const view = render(payScreenOn('42161'))

            fireEvent.click(screen.getByTestId('pay-cta'))
            await act(async () => {
                await jest.advanceTimersByTimeAsync(0)
            })
            expect(charges.create).not.toHaveBeenCalled()
            // the tap picked the destination: its pending withdrawal is read back here
            expect(charges.get).toHaveBeenCalledWith('charge-old')
            expect(screen.getByTestId('pay-cta')).toHaveAttribute('data-continue-disabled', 'true')
            view.unmount()
            await act(async () => {
                await jest.advanceTimersByTimeAsync(5_000)
            })
        } finally {
            jest.clearAllTimers()
            jest.useRealTimers()
        }
    })
})

describe('crypto withdraw — success step demands execution proof (Chip review PR #2917)', () => {
    afterEach(() => {
        mockWithdrawFlow.transactionHash = null
    })

    const lastGuards = () => mockStepperOptions.mock.calls.at(-1)?.[0]?.guards as Record<string, { ok: boolean }>

    test('with prepared charge data but no broadcast tx, the success guard refuses (?step=success tampering)', () => {
        render(<WithdrawCryptoPage />)
        expect(lastGuards().review.ok).toBe(true)
        expect(lastGuards().success.ok).toBe(false)
    })

    test('after execution the success guard admits the step', () => {
        mockWithdrawFlow.transactionHash = '0xabc'
        render(<WithdrawCryptoPage />)
        expect(lastGuards().success.ok).toBe(true)
    })
})

// Release 171 review (ui-money#23): a recovery that read the charge as booked,
// with no hash in the marker or on the charge, failed the success guard and
// sent the user back to the recipient step
describe('crypto withdraw — a recovered booked charge is execution proof', () => {
    const lastGuards = () => mockStepperOptions.mock.calls.at(-1)?.[0]?.guards as Record<string, { ok: boolean }>

    test('the success guard admits a charge the recovery found COMPLETED without a hash', async () => {
        mockSendMoney.mockImplementation(
            async (_to: string, _amount: string, opts: { onBroadcast?: (b: unknown) => void }) => {
                opts.onBroadcast?.({ via: 'backend' })
                throw markSpendMayHaveBroadcast(new Error('submit timed out'))
            }
        )
        jest.mocked(chargesApi.get).mockResolvedValue({
            ...chargeDetails,
            status: 'COMPLETED',
            fulfillmentPayment: null,
        } as never)

        render(<WithdrawCryptoPage />)
        fireEvent.click(screen.getByTestId('confirm-withdraw'))
        await waitFor(() => expect(mockStepperGoTo).toHaveBeenCalledWith('success'))

        expect(mockSetTransactionHash).not.toHaveBeenCalledWith(expect.stringMatching(/^0x/))
        expect(lastGuards().success.ok).toBe(true)
    })
})

describe('crypto withdraw — unmount keeps the flow selection (Chip review PR #2917)', () => {
    test('unmount clears transient state only — never resetWithdrawFlow', () => {
        // Back from the recipient screen is an intra-/withdraw transition:
        // the root amount guard needs selectedMethod to survive, or back
        // bounces to method selection instead of the amount step. The page
        // must clear its transient state (charge, route, recipient) without
        // the blanket reset.
        const { unmount } = render(<WithdrawCryptoPage />)
        unmount()

        expect(mockWithdrawFlow.resetWithdrawFlow).not.toHaveBeenCalled()
        expect(mockWithdrawFlow.setChargeDetails).toHaveBeenCalledWith(null)
        expect(mockWithdrawFlow.setWithdrawData).toHaveBeenCalledWith(null)
        expect(mockSetTransactionHash).toHaveBeenCalledWith(null)
        expect(mockSetPaymentDetails).toHaveBeenCalledWith(null)
        expect(mockSetRecipient).toHaveBeenCalledWith({ address: '', name: '' })
        expect(mockSetIsValidRecipient).toHaveBeenCalledWith(false)
    })

    test('late wallet readiness keeps the typed recipient; unmount still resets with the latest callback', () => {
        // resetTokenContextProvider changes identity when the wallet becomes
        // ready (isConnected false → true) while the page stays mounted.
        const resetBeforeReady = jest.fn()
        const resetAfterReady = jest.fn()
        const page = (reset: jest.Mock) => (
            <tokenSelectorContext.Provider value={{ resetTokenContextProvider: reset } as never}>
                <WithdrawCryptoPage />
            </tokenSelectorContext.Provider>
        )
        const view = render(page(resetBeforeReady))
        view.rerender(page(resetAfterReady))

        expect(mockSetRecipient).not.toHaveBeenCalled()
        expect(mockSetIsValidRecipient).not.toHaveBeenCalledWith(false)
        // a scanned destination keeps its pay screen too
        expect(mockSetScannedRecipient).not.toHaveBeenCalled()
        expect(resetBeforeReady).not.toHaveBeenCalled()

        view.unmount()
        expect(resetAfterReady).toHaveBeenCalledTimes(1)
        expect(resetBeforeReady).not.toHaveBeenCalled()
        expect(mockSetRecipient).toHaveBeenCalledWith({ address: '', name: '' })
        expect(mockSetIsValidRecipient).toHaveBeenCalledWith(false)
        expect(mockSetScannedRecipient).toHaveBeenCalledWith(null)
    })
})

describe('crypto withdraw — URL amount validation (Chip review round 4)', () => {
    // the setup path: recipient screen → Review click → request/charge creation
    const clickReview = () => {
        mockStepper.step = 'recipient'
        const view = render(<WithdrawCryptoPage />)
        selectDestinationAndReview()
        return view
    }

    const { requestsApi } = jest.requireMock('@/services/requests') as {
        requestsApi: { create: jest.Mock }
    }
    const { chargesApi } = jest.requireMock('@/services/charges') as {
        chargesApi: { create: jest.Mock; get: jest.Mock; cancel: jest.Mock }
    }

    const armHappyPersistence = () => {
        requestsApi.create.mockResolvedValue({ uuid: 'req-1' })
        chargesApi.create.mockResolvedValue({ data: { id: CHARGE_UUID } })
        chargesApi.get.mockResolvedValue(chargeDetails)
    }

    describe.each([
        ['42161', 'USDC'],
        ['8453', 'ETH'],
    ])('destination %s %s', (chainId, symbol) => {
        test.each(['0', 'abc', '-5', 'NaN', 'Infinity'])(
            '?amount=%s persists no request and no charge',
            async (tampered) => {
                const chain = (await getSupportedChainsAndTokens())[chainId]
                const token = chain.tokens.find((candidate) => candidate.symbol === symbol)!
                const original = { token: withdrawData.token, chain: withdrawData.chain }
                Object.assign(withdrawData, { token, chain })
                mockUrlAmount = tampered
                try {
                    clickReview()

                    await waitFor(() =>
                        expect(mockSetPaymentError).toHaveBeenCalledWith('Please enter a valid amount.')
                    )
                    expect(requestsApi.create).not.toHaveBeenCalled()
                    expect(chargesApi.create).not.toHaveBeenCalled()
                    expect(apiFetch).not.toHaveBeenCalled()
                } finally {
                    Object.assign(withdrawData, original)
                }
            }
        )
    })

    test('an over-balance ?amount= persists no request and no charge', async () => {
        mockUrlAmount = '150'
        mockIsAmountWithinBalance.mockImplementation(() => false)
        clickReview()

        await waitFor(() => expect(mockSetPaymentError).toHaveBeenCalled())
        expect(requestsApi.create).not.toHaveBeenCalled()
        expect(chargesApi.create).not.toHaveBeenCalled()
    })

    test('a valid amount persists the request/charge with the normalized value', async () => {
        armHappyPersistence()
        clickReview()

        await waitFor(() => expect(chargesApi.get).toHaveBeenCalledWith(CHARGE_UUID))
        // a new review invalidates the previous attempt's execution proof —
        // otherwise ?step=success re-renders the old success screen (Chip round 7)
        expect(mockSetTransactionHash).toHaveBeenCalledWith(null)
        expect(requestsApi.create).not.toHaveBeenCalled()
        expect(chargesApi.create).toHaveBeenCalledWith(
            expect.objectContaining({ local_price: { amount: '50', currency: 'USD' } })
        )
    })

    test('a post-review amount edit cancels the old draft and cannot broadcast it', async () => {
        armHappyPersistence()
        mockSendMoney.mockResolvedValue({
            txHash: '0xbetx',
            userOpHash: undefined,
            receipt: null,
            strategy: 'collateral-only',
        })

        const view = clickReview()
        await waitFor(() => expect(chargesApi.get).toHaveBeenCalled())

        // tamper the URL after the records exist, then confirm
        mockUrlAmount = '999999'
        mockStepper.step = 'review'
        view.rerender(<WithdrawCryptoPage />)
        fireEvent.click(screen.getByTestId('confirm-withdraw'))

        await waitFor(() => expect(chargesApi.cancel).toHaveBeenCalledWith(CHARGE_UUID))
        expect(mockSendMoney).not.toHaveBeenCalled()
    })

    test('a tampered over-balance amount at confirm never reaches sendMoney', async () => {
        // no setup ran in this mount (no pin) — the URL amount is all there is
        mockUrlAmount = '150'
        mockIsAmountWithinBalance.mockImplementation(() => false)
        await confirm()

        await waitFor(() => expect(mockSetPaymentError).toHaveBeenCalled())
        expect(mockSendMoney).not.toHaveBeenCalled()
        expect(mockSendTransactions).not.toHaveBeenCalled()
    })

    test('a malformed amount at confirm never reaches sendMoney', async () => {
        mockUrlAmount = 'abc'
        await confirm()

        await waitFor(() => expect(mockSetPaymentError).toHaveBeenCalled())
        expect(mockSendMoney).not.toHaveBeenCalled()
    })
})

// ============================================================
// The spend is frozen with the charge (max withdrawal / TASK-21899)
// ============================================================
describe('crypto withdraw — the spend is frozen with the charge', () => {
    const { requestsApi } = jest.requireMock('@/services/requests') as {
        requestsApi: { create: jest.Mock }
    }
    const { chargesApi } = jest.requireMock('@/services/charges') as {
        chargesApi: { create: jest.Mock; get: jest.Mock; cancel: jest.Mock }
    }
    const { parseUnits } = jest.requireActual('viem') as { parseUnits: (v: string, d: number) => bigint }

    const armHappyPersistence = () => {
        requestsApi.create.mockResolvedValue({ uuid: 'req-1' })
        chargesApi.create.mockResolvedValue({ data: { id: CHARGE_UUID } })
        chargesApi.get.mockResolvedValue(chargeDetails)
    }

    const SENT = {
        txHash: '0xsent',
        userOpHash: undefined,
        receipt: { transactionHash: '0xsent', status: 'success' },
        strategy: 'smart-only',
        intentId: undefined,
    }

    // drive the real setup path so the charge pins the RESOLVED amount
    const setupThenShowConfirm = async () => {
        mockStepper.step = 'recipient'
        const view = render(<WithdrawCryptoPage />)
        selectDestinationAndReview()
        await waitFor(() => expect(chargesApi.get).toHaveBeenCalled())
        mockStepper.step = 'review'
        view.rerender(<WithdrawCryptoPage />)
        return view
    }

    // The feature exists to drain the dust. Nothing asserted the amount that
    // actually leaves the wallet, so wiring sendMoney back to the displayed
    // 2-decimal amount would keep the suite green while the remainder stayed
    // stranded — displaying as $0.00 and never withdrawable.
    it('a max withdrawal sends the sub-cent remainder, not the displayed cents', async () => {
        mockWithdrawFlow.isMaxWithdrawal = true
        mockUrlAmount = '50'
        mockWalletState.spendableBalance = 50_006123n
        armHappyPersistence()
        mockSendMoney.mockResolvedValue(SENT)

        const view = await setupThenShowConfirm()
        // the request/charge rows are created from the full-precision balance
        expect(chargesApi.create).toHaveBeenCalledWith(
            expect.objectContaining({ local_price: { amount: '50.006123', currency: 'USD' } })
        )

        fireEvent.click(screen.getByTestId('confirm-withdraw'))
        await waitFor(() => expect(mockSendMoney).toHaveBeenCalled())
        expect(mockSendMoney).toHaveBeenCalledWith(RECIPIENT, '50.006123', expect.anything())
        view.unmount()
    })

    // The charge records one number and the API validator settles against it.
    // Deriving the spend live would let the balance move underneath while both
    // values still floored to the same displayed cents — the wallet would
    // underpay its own charge.
    it('a balance drop after the charge is prepared does not change what is sent', async () => {
        mockWithdrawFlow.isMaxWithdrawal = true
        mockUrlAmount = '10.12'
        mockWalletState.spendableBalance = 10_126123n
        armHappyPersistence()
        // real balance math so the pre-broadcast gate sees the drop
        mockIsAmountWithinBalance.mockImplementation(
            (amt: unknown, bal: unknown) => parseUnits(String(amt), 6) <= (bal as bigint)
        )
        mockSendMoney.mockResolvedValue(SENT)

        const view = await setupThenShowConfirm()
        expect(chargesApi.create).toHaveBeenCalledWith(
            expect.objectContaining({ local_price: { amount: '10.126123', currency: 'USD' } })
        )

        // the drifted 10.121111 still floors to the on-screen 10.12, but the
        // frozen 10.126123 no longer fits — the gate must refuse, and above all
        // the drifted value must never be what gets signed
        mockWalletState.spendableBalance = 10_121111n
        view.rerender(<WithdrawCryptoPage />)
        fireEvent.click(screen.getByTestId('confirm-withdraw'))
        await waitFor(() => expect(mockSetPaymentError).toHaveBeenCalled())
        expect(mockSendMoney).not.toHaveBeenCalled()
        expect(mockSendTransactions).not.toHaveBeenCalled()
    })

    it('does not re-quote a prepared max withdrawal when the balance changes during broadcast', async () => {
        mockWithdrawFlow.isMaxWithdrawal = true
        mockUrlAmount = '10.12'
        mockWalletState.spendableBalance = 10_126123n
        armHappyPersistence()
        let finishSpend!: (value: typeof SENT) => void
        mockSendMoney.mockImplementation(
            () =>
                new Promise((resolve) => {
                    finishSpend = resolve
                })
        )
        const view = await setupThenShowConfirm()
        const quotes = mockCrossChainTransfer.calculate.mock.calls.length
        fireEvent.click(screen.getByTestId('confirm-withdraw'))
        await waitFor(() => expect(mockSendMoney).toHaveBeenCalled())
        mockWalletState.spendableBalance = 0n
        view.rerender(<WithdrawCryptoPage />)
        expect(mockCrossChainTransfer.calculate).toHaveBeenCalledTimes(quotes)
        await act(async () => finishSpend(SENT))
        expect(mockCrossChainTransfer.calculate).toHaveBeenCalledTimes(quotes)
    })

    it('a balance rise after the charge is prepared does not enlarge what is sent', async () => {
        mockWithdrawFlow.isMaxWithdrawal = true
        mockUrlAmount = '10.12'
        mockWalletState.spendableBalance = 10_126123n
        armHappyPersistence()
        mockIsAmountWithinBalance.mockImplementation(
            (amt: unknown, bal: unknown) => parseUnits(String(amt), 6) <= (bal as bigint)
        )
        mockSendMoney.mockResolvedValue(SENT)

        const view = await setupThenShowConfirm()

        mockWalletState.spendableBalance = 10_129999n
        view.rerender(<WithdrawCryptoPage />)
        fireEvent.click(screen.getByTestId('confirm-withdraw'))
        await waitFor(() => expect(mockSendMoney).toHaveBeenCalled())
        expect(mockSendMoney).toHaveBeenCalledWith(RECIPIENT, '10.126123', expect.anything())
    })
})

describe('crypto withdraw retry — after a route error (a 429 on the quote, TASK-22154)', () => {
    const prepareMaxWithdrawal = async () => {
        const { chargesApi } = jest.requireMock('@/services/charges')
        chargesApi.create.mockResolvedValue({ data: { id: CHARGE_UUID } })
        chargesApi.get.mockResolvedValue(chargeDetails)
        mockUrlAmount = '10.12'
        mockWithdrawFlow.isMaxWithdrawal = true
        mockWalletState.spendableBalance = 10_126123n
        mockStepper.step = 'recipient'
        const view = render(<WithdrawCryptoPage />)
        selectDestinationAndReview()
        await waitFor(() => expect(chargesApi.get).toHaveBeenCalled())
        mockStepper.step = 'review'
        view.rerender(<WithdrawCryptoPage />)
        return view
    }
    // The API answers the SDA provision with 429 while the route is being
    // prepared, so the confirm view renders the error with no transactions
    // built. Retry must recompute the route, not fail on "not prepared".
    it('Retry recomputes the route instead of failing on the transactions the failed route never built', async () => {
        const m = mockCrossChainTransfer as unknown as { transactions: unknown; error: unknown; calculate: jest.Mock }
        const prev = { transactions: m.transactions, error: m.error }
        m.transactions = null
        m.error = 'You reached the limit for withdrawals to other networks. Try again in about 50 minutes.'
        try {
            await prepareMaxWithdrawal()
            await waitFor(() => expect(m.calculate).toHaveBeenCalled())
            const calculateCalls = m.calculate.mock.calls.length
            const errorCalls = mockSetPaymentError.mock.calls.length

            fireEvent.click(screen.getByTestId('confirm-withdraw'))

            await waitFor(() => expect(m.calculate.mock.calls.length).toBe(calculateCalls + 1))
            expect(m.calculate.mock.calls.at(-1)?.[0]).toEqual(
                expect.objectContaining({ source: expect.objectContaining({ tokenAmount: '10.126123' }) })
            )
            expect(mockSendMoney).not.toHaveBeenCalled()
            expect(mockSendTransactions).not.toHaveBeenCalled()
            // Retry only clears errors (null); it never sets "transaction not prepared"
            const afterClick = mockSetPaymentError.mock.calls.slice(errorCalls).map((c) => c[0])
            expect(afterClick.every((v) => v === null)).toBe(true)
        } finally {
            m.transactions = prev.transactions
            m.error = prev.error
        }
    })

    it('quotes the frozen max-withdrawal amount when entering confirm', async () => {
        await prepareMaxWithdrawal()
        await waitFor(() => expect(mockCrossChainTransfer.calculate).toHaveBeenCalled())
        expect(mockCrossChainTransfer.calculate.mock.calls[0][0]).toEqual(
            expect.objectContaining({ source: expect.objectContaining({ tokenAmount: '10.126123' }) })
        )
    })

    it('Retry does nothing while a recalculation is already in flight (a double tap must not provision twice)', async () => {
        const m = mockCrossChainTransfer as unknown as {
            transactions: unknown
            error: unknown
            isCalculating: boolean
            calculate: jest.Mock
        }
        const prev = { transactions: m.transactions, error: m.error, isCalculating: m.isCalculating }
        m.transactions = null
        m.error = 'You reached the limit for withdrawals to other networks. Try again in about 50 minutes.'
        m.isCalculating = true
        try {
            render(<WithdrawCryptoPage />)
            await waitFor(() => expect(m.calculate).toHaveBeenCalled())
            const calculateCalls = m.calculate.mock.calls.length
            const errorCalls = mockSetPaymentError.mock.calls.length

            fireEvent.click(screen.getByTestId('confirm-withdraw'))
            fireEvent.click(screen.getByTestId('confirm-withdraw'))
            await new Promise((r) => setTimeout(r, 50))

            expect(m.calculate.mock.calls.length).toBe(calculateCalls)
            expect(mockSendMoney).not.toHaveBeenCalled()
            const afterClick = mockSetPaymentError.mock.calls.slice(errorCalls).map((c) => c[0])
            expect(afterClick.every((v) => v === null)).toBe(true)
        } finally {
            m.transactions = prev.transactions
            m.error = prev.error
            m.isCalculating = prev.isCalculating
        }
    })
})

describe('unpaid withdrawal draft cleanup', () => {
    beforeEach(() => {
        mockStepper.step = 'recipient'
        jest.mocked(chargesApi.create).mockResolvedValue({ data: { id: CHARGE_UUID } } as never)
        jest.mocked(chargesApi.get).mockResolvedValue(chargeDetails as never)
        jest.mocked(chargesApi.cancel).mockResolvedValue(undefined)
    })

    it('cancels a created charge when its detail fetch fails', async () => {
        jest.mocked(chargesApi.get).mockRejectedValueOnce(new Error('detail fetch failed'))
        render(<WithdrawCryptoPage />)
        selectDestinationAndReview()
        await waitFor(() => expect(chargesApi.cancel).toHaveBeenCalledWith(CHARGE_UUID))
        expect(mockSendMoney).not.toHaveBeenCalled()
    })

    it('reports a failed setup once to the withdrawal funnel, without the address or the amount', async () => {
        jest.mocked(chargesApi.create).mockRejectedValueOnce(new Error(`create failed for ${RECIPIENT}`))
        render(<WithdrawCryptoPage />)
        selectDestinationAndReview()
        await waitFor(() => expect(mockPosthogCapture).toHaveBeenCalled())
        expect(mockPosthogCapture.mock.calls).toEqual([
            ['withdraw_failed', { method_type: 'crypto', stage: 'setup', error_name: 'Error' }],
        ])
    })

    it('reports nothing for a setup the user already left', async () => {
        let rejectCreate!: (error: Error) => void
        jest.mocked(chargesApi.create).mockImplementationOnce(
            () =>
                new Promise((_resolve, reject) => {
                    rejectCreate = reject
                })
        )
        const view = render(<WithdrawCryptoPage />)
        selectDestinationAndReview()
        view.unmount()
        await act(async () => rejectCreate(new Error('create failed')))
        expect(mockPosthogCapture).not.toHaveBeenCalled()
        expect(mockCaptureException).not.toHaveBeenCalled()
    })

    it('cancels the unpaid charge on unmount', async () => {
        const view = render(<WithdrawCryptoPage />)
        selectDestinationAndReview()
        await waitFor(() => expect(chargesApi.get).toHaveBeenCalled())
        view.unmount()
        await waitFor(() => expect(chargesApi.cancel).toHaveBeenCalledWith(CHARGE_UUID))
    })

    it('cancels a charge whose create response arrives after unmount', async () => {
        let resolveCreate!: (value: never) => void
        jest.mocked(chargesApi.create).mockImplementationOnce(
            () =>
                new Promise((resolve) => {
                    resolveCreate = resolve
                })
        )
        const view = render(<WithdrawCryptoPage />)
        selectDestinationAndReview()
        view.unmount()
        resolveCreate({ data: { id: CHARGE_UUID } } as never)
        await waitFor(() => expect(chargesApi.cancel).toHaveBeenCalledWith(CHARGE_UUID))
        expect(chargesApi.get).not.toHaveBeenCalled()
    })

    it('cancels a late charge when Back returns from amount to destination', async () => {
        let resolveCreate!: (value: never) => void
        jest.mocked(chargesApi.create).mockImplementationOnce(
            () =>
                new Promise((resolve) => {
                    resolveCreate = resolve
                })
        )
        render(<WithdrawCryptoPage />)
        selectDestinationAndReview()
        fireEvent.click(screen.getByTestId('back-amount'))
        resolveCreate({ data: { id: CHARGE_UUID } } as never)
        await waitFor(() => expect(chargesApi.cancel).toHaveBeenCalledWith(CHARGE_UUID))
        expect(chargesApi.get).not.toHaveBeenCalled()
        expect(mockSendMoney).not.toHaveBeenCalled()
    })

    it('creates only one charge for two Review clicks', async () => {
        render(<WithdrawCryptoPage />)
        selectDestinationAndReview()
        selectDestinationAndReview()
        await waitFor(() => expect(chargesApi.get).toHaveBeenCalled())
        expect(chargesApi.create).toHaveBeenCalledTimes(1)
    })

    it('cancels on Back and refuses a stale Confirm handler', async () => {
        const view = render(<WithdrawCryptoPage />)
        selectDestinationAndReview()
        await waitFor(() => expect(chargesApi.get).toHaveBeenCalled())
        mockStepper.step = 'review'
        view.rerender(<WithdrawCryptoPage />)
        fireEvent.click(screen.getByTestId('back-review'))
        fireEvent.click(screen.getByTestId('confirm-withdraw'))
        expect(chargesApi.cancel).toHaveBeenCalledTimes(1)
        expect(mockSendMoney).not.toHaveBeenCalled()
    })

    it('allows a new Review after a signing error without cancelling the old charge', async () => {
        mockSendMoney.mockRejectedValueOnce(new Error('signing rejected'))
        const view = render(<WithdrawCryptoPage />)
        selectDestinationAndReview()
        await waitFor(() => expect(chargesApi.get).toHaveBeenCalled())
        mockStepper.step = 'review'
        view.rerender(<WithdrawCryptoPage />)
        fireEvent.click(screen.getByTestId('confirm-withdraw'))
        await waitFor(() => expect(mockSetPaymentError).toHaveBeenCalledWith('signing rejected'))
        fireEvent.click(screen.getByTestId('back-review'))
        mockStepper.step = 'recipient'
        view.rerender(<WithdrawCryptoPage />)
        selectDestinationAndReview()
        await waitFor(() => expect(chargesApi.create).toHaveBeenCalledTimes(2))
        expect(chargesApi.cancel).not.toHaveBeenCalled()
    })

    it('cancels and clears the charge when the compatibility modal closes', async () => {
        mockWithdrawFlow.showCompatibilityModal = true
        const view = render(<WithdrawCryptoPage />)
        selectDestinationAndReview()
        await waitFor(() => expect(chargesApi.get).toHaveBeenCalled())
        fireEvent.click(screen.getByTestId('modal-close'))
        expect(chargesApi.cancel).toHaveBeenCalledWith(CHARGE_UUID)
        expect(mockWithdrawFlow.setChargeDetails).toHaveBeenCalledWith(null)
        view.unmount()
        mockWithdrawFlow.showCompatibilityModal = false
    })

    it('broadcasts once for two Confirm clicks in one tick', async () => {
        let failSend!: (error: Error) => void
        mockSendMoney.mockImplementationOnce(
            () =>
                new Promise((_resolve, reject) => {
                    failSend = reject
                })
        )
        const view = render(<WithdrawCryptoPage />)
        selectDestinationAndReview()
        await waitFor(() => expect(chargesApi.get).toHaveBeenCalled())
        mockStepper.step = 'review'
        view.rerender(<WithdrawCryptoPage />)
        act(() => {
            fireEvent.click(screen.getByTestId('confirm-withdraw'))
            fireEvent.click(screen.getByTestId('confirm-withdraw'))
        })
        await waitFor(() => expect(mockSendMoney).toHaveBeenCalledTimes(1))
        view.unmount()
        expect(chargesApi.cancel).not.toHaveBeenCalled()
        // ends the send this page started, so the next case starts clean
        await act(async () => failSend(new Error('user rejected signature')))
    })

    it('never cancels after signing starts, including an ambiguous timeout', async () => {
        mockSendMoney.mockRejectedValueOnce(new Error('network timeout'))
        const view = render(<WithdrawCryptoPage />)
        selectDestinationAndReview()
        await waitFor(() => expect(chargesApi.get).toHaveBeenCalled())
        mockStepper.step = 'review'
        view.rerender(<WithdrawCryptoPage />)
        fireEvent.click(screen.getByTestId('confirm-withdraw'))
        await waitFor(() => expect(mockSendMoney).toHaveBeenCalledTimes(1))
        view.unmount()
        expect(chargesApi.cancel).not.toHaveBeenCalled()
    })
})

// A scanned destination opens on the pay screen (TASK-23974): the address,
// the amount and the pickers on one screen, straight to the review.
describe('crypto withdraw — a scanned destination opens the pay screen', () => {
    beforeEach(() => {
        mockWithdrawFlow.scannedRecipient = { addressFamily: 'evm' }
        mockStepper.step = 'recipient'
        ;(chargesApi.create as jest.Mock).mockResolvedValue({ data: { id: CHARGE_UUID } })
        ;(chargesApi.get as jest.Mock).mockResolvedValue(chargeDetails)
    })

    it('renders the pay screen for the scanned family instead of the destination form', () => {
        render(<WithdrawCryptoPage />)
        expect(screen.getByTestId('pay-family')).toHaveTextContent('evm')
        expect(screen.queryByTestId('destination-cta')).toBeNull()
    })

    it('a typed destination still gets the form', () => {
        mockWithdrawFlow.scannedRecipient = null
        render(<WithdrawCryptoPage />)
        expect(screen.getByTestId('destination-cta')).toBeInTheDocument()
        expect(screen.queryByTestId('pay-family')).toBeNull()
    })

    it('the flag alone is not enough: with no recipient left in the flow the form comes back', () => {
        const recipient = mockWithdrawFlow.recipient
        mockWithdrawFlow.recipient = { address: '', name: '' }
        try {
            render(<WithdrawCryptoPage />)
            expect(screen.getByTestId('destination-cta')).toBeInTheDocument()
        } finally {
            mockWithdrawFlow.recipient = recipient
        }
    })

    // A scanned ENS name that misses on a newly picked network keeps its name
    // and loses its address: the pay screen stays, with the flow error on it.
    it('keeps the pay screen for a scanned name whose address is gone, and shows the flow error', () => {
        const recipient = mockWithdrawFlow.recipient
        const error = mockWithdrawFlow.error
        mockWithdrawFlow.recipient = { address: '', name: 'alice.eth' }
        mockWithdrawFlow.error = {
            showError: true,
            errorMessage: 'Could not resolve the ENS name for the selected network',
        }
        try {
            render(<WithdrawCryptoPage />)
            expect(screen.getByTestId('pay-family')).toBeInTheDocument()
            expect(screen.getByRole('alert')).toHaveTextContent(
                'Could not resolve the ENS name for the selected network'
            )
        } finally {
            mockWithdrawFlow.recipient = recipient
            mockWithdrawFlow.error = error
        }
    })

    it('Send with Peanut prepares the review straight from the pay screen: no amount step', async () => {
        render(<WithdrawCryptoPage />)
        fireEvent.click(screen.getByTestId('pay-cta'))
        await waitFor(() => expect(chargesApi.create).toHaveBeenCalled())
        expect(mockStepperGoTo).not.toHaveBeenCalledWith('amount')
        await waitFor(() => expect(mockWithdrawFlow.setShowCompatibilityModal).toHaveBeenCalledWith(true))
    })

    it('Back from the review returns to the pay screen, not an amount step', () => {
        mockStepper.step = 'review'
        render(<WithdrawCryptoPage />)
        fireEvent.click(screen.getByTestId('back-review'))
        expect(mockStepperGoTo).toHaveBeenCalledWith('recipient')
        expect(mockStepperGoTo).not.toHaveBeenCalledWith('amount')
    })

    it('the scan is forgotten when the page unmounts, with the rest of the transient state', () => {
        render(<WithdrawCryptoPage />).unmount()
        expect(mockSetScannedRecipient).toHaveBeenCalledWith(null)
    })
})

// TASK-23878: the route minimum is checked as the amount changes, so Continue
// is disabled and the message shows under the input before any tap.
describe('crypto withdraw — the network minimum is checked live', () => {
    const TRON_USDT = { address: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t', symbol: 'USDT', decimals: 6 }
    const TRON = { chainId: 'tron', networkName: 'Tron' }
    const original = { token: withdrawData.token, chain: withdrawData.chain }

    afterEach(() => {
        Object.assign(withdrawData, original)
    })

    const openAmountStep = () => {
        mockStepper.step = 'recipient'
        render(<WithdrawCryptoPage />)
        fireEvent.click(screen.getByTestId('destination-cta'))
    }

    it('disables Continue and shows the minimum while the amount is below it', () => {
        Object.assign(withdrawData, { token: TRON_USDT, chain: TRON })
        mockUrlAmount = '5'
        openAmountStep()

        expect(screen.getByRole('alert')).toHaveTextContent("This network's minimum is $10.10.")
        expect(screen.getByTestId('review-cta')).toHaveAttribute('data-continue-disabled', 'true')
    })

    it('still blocks a tap below the minimum before any request or charge exists', async () => {
        Object.assign(withdrawData, { token: TRON_USDT, chain: TRON })
        mockUrlAmount = '5'
        openAmountStep()
        fireEvent.click(screen.getByTestId('review-cta'))

        await waitFor(() => expect(mockSetPaymentError).toHaveBeenCalledWith("This network's minimum is $10.10."))
        expect(chargesApi.create).not.toHaveBeenCalled()
    })

    it('enables Continue at the minimum', () => {
        Object.assign(withdrawData, { token: TRON_USDT, chain: TRON })
        mockUrlAmount = '10.1'
        openAmountStep()

        expect(screen.queryByRole('alert')).toBeNull()
        expect(screen.getByTestId('review-cta')).toHaveAttribute('data-continue-disabled', 'false')
    })

    it('keeps same-chain USDC exempt: no minimum', () => {
        mockUrlAmount = '0.1'
        openAmountStep()

        expect(screen.queryByRole('alert')).toBeNull()
        expect(screen.getByTestId('review-cta')).toHaveAttribute('data-continue-disabled', 'false')
    })

    describe('on the scanned pay screen, the minimum follows the network picker', () => {
        beforeEach(() => {
            mockWithdrawFlow.scannedRecipient = { addressFamily: 'evm' }
            mockStepper.step = 'recipient'
        })

        const renderPayScreen = (selectedChainID: string, selectedTokenAddress: string) =>
            render(
                <tokenSelectorContext.Provider
                    value={{ resetTokenContextProvider: jest.fn(), selectedChainID, selectedTokenAddress } as never}
                >
                    <WithdrawCryptoPage />
                </tokenSelectorContext.Provider>
            )

        it('disables Continue below the picked network minimum', () => {
            mockUrlAmount = '3'
            renderPayScreen('1', '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48')

            expect(screen.getByRole('alert')).toHaveTextContent("This network's minimum is $5.05.")
            expect(screen.getByTestId('pay-cta')).toHaveAttribute('data-continue-disabled', 'true')
        })

        it('has no minimum for USDC on the wallet chain', () => {
            mockUrlAmount = '0.1'
            renderPayScreen('42161', withdrawData.token.address)

            expect(screen.queryByRole('alert')).toBeNull()
            expect(screen.getByTestId('pay-cta')).toHaveAttribute('data-continue-disabled', 'false')
        })
    })
})

jest.mock('@/features/payments/shared/components/PaymentConfirmingView', () => ({
    __esModule: true,
    default: () => <div data-testid="payment-confirming">Confirming payment</div>,
    PaymentConfirmingView: () => <div data-testid="payment-confirming">Confirming payment</div>,
}))

import { MutationResponseTimeoutError } from '@/utils/connection-timeout-error'

describe('crypto withdraw — unknown payment-recording outcome', () => {
    const recordingTimeout = () =>
        Object.assign(Object.create(MutationResponseTimeoutError.prototype), {
            name: 'MutationResponseTimeoutError',
            message: 'Response body timed out',
            responseReceived: true,
            outcomeUnknown: true,
            status: 201,
        }) as Error
    const expectSingleSpendAndRecord = () => {
        expect(mockSendMoney).toHaveBeenCalledTimes(1)
        expect(mockSendTransactions).not.toHaveBeenCalled()
        expect(mockRecordPayment).toHaveBeenCalledTimes(1)
        expect(mockRecordPayment).toHaveBeenCalledWith(expect.objectContaining({ chargeId: CHARGE_UUID }))
        expect(mockSetWithdrawError).not.toHaveBeenCalledWith(expect.objectContaining({ showError: true }))
        expect(mockPosthogCapture).not.toHaveBeenCalledWith('withdraw_failed', expect.anything())
    }
    beforeEach(() => {
        jest.useFakeTimers()
        mockSetTransactionHash.mockImplementation((hash: string | null) => {
            mockWithdrawFlow.transactionHash = hash
        })
    })
    afterEach(() => {
        jest.clearAllTimers()
        jest.useRealTimers()
        mockSetTransactionHash.mockReset()
        mockWithdrawFlow.transactionHash = null
    })

    it('re-reads a collateral-routed recording timeout before showing authoritative success', async () => {
        mockSendMoney.mockResolvedValue({
            txHash: '0xbetx',
            receipt: null,
            strategy: 'collateral-only',
            intentId: CHARGE_UUID,
        })
        mockRecordPayment.mockRejectedValueOnce(recordingTimeout())
        let resolveRead!: (value: typeof chargeDetails & { status: string }) => void
        jest.mocked(chargesApi.get).mockImplementationOnce(
            () =>
                new Promise((resolve) => {
                    resolveRead = resolve as typeof resolveRead
                })
        )
        await confirm()
        await act(async () => {
            await jest.advanceTimersByTimeAsync(0)
        })

        expectSingleSpendAndRecord()
        expect(chargesApi.get).toHaveBeenCalledWith(CHARGE_UUID)
        expect(screen.getByTestId('confirm-processing')).toHaveTextContent('true')
        expect(mockStepperGoTo).not.toHaveBeenCalledWith('success')
        expect(mockSetTransactionHash).toHaveBeenCalledWith('0xbetx')

        const completed = { ...chargeDetails, status: 'COMPLETED' }
        await act(async () => {
            resolveRead(completed)
            await jest.advanceTimersByTimeAsync(0)
        })
        expect(mockStepperGoTo).toHaveBeenCalledWith('success')
        expect(mockWithdrawFlow.setChargeDetails).toHaveBeenCalledWith(completed)
        expectSingleSpendAndRecord()
    })

    it('shows confirming after smart-only read-back exhausts while retaining execution proof', async () => {
        mockSendMoney.mockResolvedValue({
            userOpHash: '0xuserop',
            receipt: { transactionHash: '0xmined', status: 'success' },
            strategy: 'smart-only',
        })
        mockRecordPayment.mockRejectedValueOnce(recordingTimeout())
        jest.mocked(chargesApi.get).mockResolvedValue({ ...chargeDetails, status: 'PROCESSING' } as never)
        const view = render(<WithdrawCryptoPage />)
        fireEvent.click(screen.getByTestId('confirm-withdraw'))
        await act(async () => {
            await jest.advanceTimersByTimeAsync(65_000)
        })

        expectSingleSpendAndRecord()
        expect(chargesApi.get).toHaveBeenCalledWith(CHARGE_UUID)
        expect(jest.mocked(chargesApi.get).mock.calls.length).toBeLessThanOrEqual(61)
        expect(jest.mocked(chargesApi.get).mock.calls.every(([chargeId]) => chargeId === CHARGE_UUID)).toBe(true)
        expect(mockStepperGoTo).toHaveBeenCalledWith('success')
        expect(mockSetTransactionHash).toHaveBeenCalledWith('0xmined')
        expect(mockWithdrawFlow.transactionHash).toBe('0xmined')
        view.rerender(<WithdrawCryptoPage />)
        const guards = mockStepperOptions.mock.calls.at(-1)?.[0]?.guards as Record<string, { ok: boolean }>
        expect(guards.success.ok).toBe(true)

        mockStepper.step = 'success'
        view.rerender(<WithdrawCryptoPage />)
        expect(screen.getByTestId('payment-confirming')).toBeInTheDocument()
        expect(screen.queryByTestId('payment-success')).toBeNull()
        expectSingleSpendAndRecord()
    })
})

// TASK-25467: a short balance adds the gap in place; nothing submits by itself
describe('crypto withdraw — add money in place', () => {
    beforeEach(() => {
        sessionStorage.clear()
        mockAddMoneyArgs = undefined
        mockIsAmountWithinBalance.mockImplementation(() => false)
    })

    test('the amount step: "Add $X" asks for the gap to the amount and keeps the destination out of the URL', () => {
        mockUrlAmount = '150'
        mockStepper.step = 'recipient'
        render(<WithdrawCryptoPage />)
        fireEvent.click(screen.getByTestId('destination-cta'))

        expect(mockAddMoneyArgs).toMatchObject({
            place: 'withdraw_crypto',
            targetUsd: 150,
            urlState: { step: 'amount', amount: '150', addMoneyReturn: '1' },
        })
        fireEvent.click(screen.getByTestId('withdraw-add-money'))
        expect(mockOpenAddMoney).toHaveBeenCalledTimes(1)
        // a bank page or /verify leaves /withdraw: the destination waits in session storage
        const kept = JSON.parse(sessionStorage.getItem('withdraw-add-money-return')!)
        expect(kept.destination.address).toBe(withdrawData.address)
        expect(JSON.stringify(mockAddMoneyArgs!.urlState)).not.toContain(withdrawData.address)
        expect(chargesApi.create).not.toHaveBeenCalled()
    })

    test('the scanned pay screen comes back to itself, with the scan kept', () => {
        mockUrlAmount = '150'
        mockStepper.step = 'recipient'
        mockWithdrawFlow.scannedRecipient = { addressFamily: 'evm' }
        render(<WithdrawCryptoPage />)

        expect(mockAddMoneyArgs!.urlState.step).toBeUndefined()
        fireEvent.click(screen.getByTestId('withdraw-add-money'))
        const kept = JSON.parse(sessionStorage.getItem('withdraw-add-money-return')!)
        expect(kept).toMatchObject({ destination: null, scannedRecipient: { addressFamily: 'evm' } })
    })

    test('the review across chains asks for what the quote spends plus 1% (Kush, 2026-11-27)', () => {
        Object.assign(mockCrossChainTransfer, { isXChain: true, payAmount: '50.5', feeUsd: 0.5 })
        render(<WithdrawCryptoPage />)

        expect(screen.getByTestId('withdraw-add-money')).toBeInTheDocument()
        expect(mockAddMoneyArgs!.targetUsd).toBeCloseTo(50.5 * 1.01, 6)
        // the review's charge does not survive leaving: the way back is the amount step
        expect(mockAddMoneyArgs!.urlState.step).toBe('amount')
    })

    test('"Withdraw $<balance>" on the review re-quotes the balance and lands on the new review, without sending', async () => {
        jest.mocked(chargesApi.create).mockResolvedValue({ data: { id: 'charge-2' } } as never)
        jest.mocked(chargesApi.get).mockResolvedValue({ ...chargeDetails, uuid: 'charge-2' } as never)
        const view = render(<WithdrawCryptoPage />)
        fireEvent.click(screen.getByTestId('withdraw-balance'))

        expect(mockSetUrlAmount).toHaveBeenCalledWith('100')
        expect(mockWithdrawFlow.setIsMaxWithdrawal).toHaveBeenCalledWith(true)
        expect(mockStepperGoTo).toHaveBeenLastCalledWith('amount')

        // the URL commits the amount and the step: the amount step's own setup runs for the balance
        mockUrlAmount = '100'
        mockStepper.step = 'amount'
        mockIsAmountWithinBalance.mockImplementation(() => true)
        // the context state the setup sets, read back on the next render as React would
        mockWithdrawFlow.setIsPreparingReview.mockImplementation((value: boolean) => {
            mockWithdrawFlow.isPreparingReview = value
        })
        try {
            view.rerender(<WithdrawCryptoPage />)
            await waitFor(() => expect(mockWithdrawFlow.setShowCompatibilityModal).toHaveBeenCalledWith(true))
            expect(chargesApi.create).toHaveBeenCalledTimes(1)
            expect(jest.mocked(chargesApi.create).mock.calls[0][0]).toMatchObject({
                local_price: { amount: '100', currency: 'USD' },
                requestProps: { recipientAddress: RECIPIENT },
            })

            // the charge is ready: straight back to the review, where Confirm waits for the user
            mockWithdrawFlow.showCompatibilityModal = true
            view.rerender(<WithdrawCryptoPage />)
            expect(mockWithdrawFlow.setShowCompatibilityModal).toHaveBeenLastCalledWith(false)
            expect(mockStepperGoTo).toHaveBeenLastCalledWith('review')
            expect(mockSendMoney).not.toHaveBeenCalled()
            expect(mockSendTransactions).not.toHaveBeenCalled()
        } finally {
            mockWithdrawFlow.showCompatibilityModal = false
            mockWithdrawFlow.setIsPreparingReview.mockImplementation(() => {})
            mockWithdrawFlow.isPreparingReview = false
        }
    })

    test('a re-quote whose amount fails its check stays on the amount step and creates nothing', () => {
        const view = render(<WithdrawCryptoPage />)
        fireEvent.click(screen.getByTestId('withdraw-balance'))
        mockUrlAmount = '100'
        mockStepper.step = 'amount'
        view.rerender(<WithdrawCryptoPage />)

        expect(chargesApi.create).not.toHaveBeenCalled()
        expect(mockStepperGoTo).toHaveBeenLastCalledWith('amount')
        expect(mockSendMoney).not.toHaveBeenCalled()
    })

    test('back from a bank page or /verify, the kept destination reopens the amount step', () => {
        mockStepper.step = 'amount'
        Object.assign(mockWithdrawFlow, { addMoneyReturn: { destination: { ...withdrawData } } })
        try {
            render(<WithdrawCryptoPage />)
            expect(screen.getByTestId('review-cta')).toBeInTheDocument()
            expect(mockStepperOptions).toHaveBeenLastCalledWith(
                expect.objectContaining({ guards: expect.objectContaining({ amount: { ok: true } }) })
            )
        } finally {
            Object.assign(mockWithdrawFlow, { addMoneyReturn: null })
        }
    })

    // Chip on ui#4340: the quote spends $50.50 for a $50 withdrawal from a $50 wallet; the full balance
    // would come back short again
    test('across chains "Withdraw $<balance>" offers the balance less the quote extra, not the whole balance', () => {
        mockWalletState.spendableBalance = 50n * 10n ** 6n
        Object.assign(mockCrossChainTransfer, { isXChain: true, payAmount: '50.5', feeUsd: 0.5 })
        render(<WithdrawCryptoPage />)
        fireEvent.click(screen.getByTestId('withdraw-balance'))

        expect(mockSetUrlAmount).toHaveBeenCalledWith('49.5')
        expect(mockWithdrawFlow.setIsMaxWithdrawal).toHaveBeenCalledWith(false)
        expect(mockStepperGoTo).toHaveBeenCalledWith('amount')
    })

    test('no "Withdraw $<balance>" when the quote extra takes the whole balance', () => {
        mockWalletState.spendableBalance = 3n * 10n ** 5n
        Object.assign(mockCrossChainTransfer, { isXChain: true, payAmount: '50.5', feeUsd: 0.5 })
        render(<WithdrawCryptoPage />)
        expect(screen.getByTestId('withdraw-add-money')).toBeInTheDocument()
        expect(screen.queryByTestId('withdraw-balance')).not.toBeInTheDocument()
    })

    test('back to the scanned pay screen, the kept network and token are picked again', () => {
        mockStepper.step = 'recipient'
        mockWithdrawFlow.scannedRecipient = { addressFamily: 'evm' }
        const pick = { chainId: '8453', tokenAddress: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' }
        Object.assign(mockWithdrawFlow, { addMoneyReturn: { destination: null, pick } })
        const setSelectedChainID = jest.fn()
        const setSelectedTokenAddress = jest.fn()
        try {
            render(
                <tokenSelectorContext.Provider
                    value={
                        {
                            resetTokenContextProvider: jest.fn(),
                            setSelectedChainID,
                            setSelectedTokenAddress,
                        } as never
                    }
                >
                    <WithdrawCryptoPage />
                </tokenSelectorContext.Provider>
            )
            expect(screen.getByTestId('pay-cta')).toBeInTheDocument()
            expect(setSelectedChainID).toHaveBeenCalledWith('8453')
            expect(setSelectedTokenAddress).toHaveBeenCalledWith(pick.tokenAddress)
        } finally {
            Object.assign(mockWithdrawFlow, { addMoneyReturn: null })
        }
    })

    test('a fresh entry picks no network or token from a draft', () => {
        mockStepper.step = 'recipient'
        const setSelectedChainID = jest.fn()
        render(
            <tokenSelectorContext.Provider
                value={{ resetTokenContextProvider: jest.fn(), setSelectedChainID } as never}
            >
                <WithdrawCryptoPage />
            </tokenSelectorContext.Provider>
        )
        expect(setSelectedChainID).not.toHaveBeenCalled()
    })

    test('a balance that covers the amount offers no add money', () => {
        mockIsAmountWithinBalance.mockImplementation(() => true)
        render(<WithdrawCryptoPage />)
        expect(screen.queryByTestId('withdraw-add-money')).not.toBeInTheDocument()
    })
})
