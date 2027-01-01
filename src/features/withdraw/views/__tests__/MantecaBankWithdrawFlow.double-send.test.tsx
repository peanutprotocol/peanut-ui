/**
 * Replays the ChargeSendFlow.tla counterexamples on the Manteca bank
 * withdrawal (verification/tla/ChargeSendFlow.tla). The
 * backend submits the signed spend before it creates the Manteca order, so a
 * lost answer to the final submit may hide money that moved. Before the shared
 * guard that answer showed "could not complete" with Try again, which took a
 * new quote and started a second withdrawal.
 */
import React from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'

// ---------- module-level mocks ----------

jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), prefetch: jest.fn() }),
}))
jest.mock('next-intl', () => ({
    useLocale: () => 'en',
    useTranslations: (ns: string) => (key: string, params?: Record<string, unknown>) =>
        params ? `${ns}.${key} ${JSON.stringify(params)}` : `${ns}.${key}`,
}))
jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))
jest.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: jest.fn() }) }))
// the signed-in user; a test signs in as another account on the same device
let mockUserId = 'u1'
// false: only the profile saved on the device is up, which holds the wallet row and no bank account
let mockLive = true
const SAVED_ACCOUNT = { id: 'acct-1', type: 'manteca', identifier: 'mi.alias.peanut' }
const WALLET_ROW = { id: 'w1', type: 'peanut-wallet', identifier: '0x2222222222222222222222222222222222222222' }
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({
        isUserConfirmed: mockLive,
        isUserLive: mockLive,
        user: {
            user: { userId: mockUserId },
            accounts: mockLive ? [WALLET_ROW, SAVED_ACCOUNT] : [WALLET_ROW],
        },
    }),
}))

const mockStepper = { step: 'amount' as string, goTo: jest.fn(), back: jest.fn(), reset: jest.fn(), isFirst: false }
jest.mock('@/hooks/useFlowStepper', () => ({ useFlowStepper: () => mockStepper }))
jest.mock('@/features/withdraw/useWithdrawAmount', () => ({ useWithdrawAmount: () => ['50', jest.fn()] }))
jest.mock('@/features/verification/verificationDrawerParams', () => ({
    useVerificationDrawer: () => ({ openLimitIncrease: jest.fn() }),
}))
jest.mock('@/hooks/useSendFlowOrigin', () => ({ useSendFlowOrigin: () => ({ isFromSendFlow: false }) }))
jest.mock('@/hooks/useSafeBack', () => ({ useSafeBack: () => jest.fn(), useReturnTo: () => jest.fn() }))
jest.mock('@/hooks/useFriendlyError', () => ({
    useFriendlyError: () => (err: unknown) => (err instanceof Error ? err.message : String(err)),
}))

const WALLET = '0x2222222222222222222222222222222222222222'
// the spendable balance, displayed and live alike; the add-money cases (TASK-25467) lower it
let mockBalanceUsd = 100
let mockLiveUsd: number | undefined
// the wallet's own USDC, without the card balance; unknown unless a test sets it
let mockSmartUsd: number | undefined
jest.mock('@/hooks/wallet/useWallet', () => ({
    useWallet: () => {
        const units = BigInt(Math.round(mockBalanceUsd * 1e6))
        return {
            address: WALLET,
            balance: mockSmartUsd === undefined ? undefined : BigInt(Math.round(mockSmartUsd * 1e6)),
            spendableBalance: units,
            formattedSpendableBalance: mockBalanceUsd.toFixed(2),
            spendableBalanceDecimal: mockBalanceUsd,
            // the live total; a test splits it from the displayed one to model a refetch
            availableSpendableBalance: mockLiveUsd === undefined ? units : BigInt(Math.round(mockLiveUsd * 1e6)),
            isSpendableBalanceReady: true,
            isSpendableBalanceSettled: true,
        }
    },
}))
jest.mock('@/features/add-money/useAddMoneyReadiness', () => ({
    useAddMoneyReadiness: () => ({ isLoading: true, residenceIso2s: [], ready: {}, topUpGates: {} }),
}))
// the drawer's own views have their own tests; the add-money cases check what the step hands it
type DrawerProps = {
    open: boolean
    targetUsd: number
    gapUsd?: number
    place: string
    returnTo: () => string
    onBankSent: (inDollars: boolean) => void
}
let drawerProps: DrawerProps | undefined
jest.mock('@/features/add-money/drawer/AddMoneyDrawer', () => ({
    AddMoneyDrawer: (props: DrawerProps) => {
        drawerProps = props
        return props.open ? <div data-testid="drawer" /> : null
    },
}))
const mockSignSpend = jest.fn()
jest.mock('@/hooks/wallet/useSignSpendBundle', () => ({ useSignSpendBundle: () => ({ signSpend: mockSignSpend }) }))
// useSmartSpendPreparation is real; it reaches the wallet only through these two
const mockEnsureClientForChain = jest.fn(async () => undefined)
const mockPrepareCallsUserOp = jest.fn()
jest.mock('@/context/kernelClient.context', () => ({
    useKernelClient: () => ({ ensureClientForChain: mockEnsureClientForChain }),
}))
jest.mock('@/hooks/wallet/useSignUserOp', () => ({
    useSignUserOp: () => ({ prepareCallsUserOp: mockPrepareCallsUserOp }),
}))
jest.mock('@/hooks/wallet/useRainControllerRepair', () => ({ useRainControllerRepair: () => jest.fn() }))
// no recovery unless a test gives one; a recovery that re-signs calls the flow's re-sign
const mockRecoverSignedSpend = jest.fn()
jest.mock('@/hooks/wallet/useSignedSpendRecovery', () => ({ useSignedSpendRecovery: () => mockRecoverSignedSpend }))
jest.mock('@/hooks/wallet/useStaleSessionGuard', () => ({ useStaleSessionGuard: () => () => false }))
jest.mock('@/hooks/wallet/usePendingTransactions', () => ({
    usePendingTransactions: () => ({ hasPendingTransactions: false }),
}))
jest.mock('@/hooks/useRainCardOverview', () => ({ useRainCardOverview: () => ({ overview: null }) }))
jest.mock('@/context/loadingStates.context', () => {
    const ReactActual = jest.requireActual('react')
    return {
        loadingStateContext: ReactActual.createContext({
            isLoading: false,
            loadingState: 'Idle',
            setLoadingState: () => {},
        }),
    }
})
jest.mock('@/context/ModalsContext', () => ({
    useModalsContext: () => ({ setIsSupportModalOpen: jest.fn(), openSupportWithMessage: jest.fn() }),
}))
jest.mock('@/hooks/useCapabilities', () => ({ useCapabilities: () => ({ rails: [], nextActions: [] }) }))
jest.mock('@/hooks/useIdentityVerification', () => ({ useIdentityVerification: () => ({}) }))
jest.mock('@/hooks/useVerification', () => ({
    useVerification: () => ({ identityVerified: true, canUse: () => true }),
}))
jest.mock('@/utils/provider-rejection.utils', () => ({ deriveProviderRejection: () => ({ state: 'none' }) }))
jest.mock('@/hooks/useMultiPhaseKycFlow', () => ({
    useMultiPhaseKycFlow: () => ({ isModalOpen: false, errorCooldown: null, error: null }),
}))
jest.mock('@/hooks/usePointsCalculation', () => ({
    usePointsCalculation: () => ({ pointsData: { estimatedPoints: 12 }, pointsDivRef: { current: null } }),
}))
const mockPointsConfetti = jest.fn()
jest.mock('@/hooks/usePointsConfetti', () => ({ usePointsConfetti: (points?: number) => mockPointsConfetti(points) }))
jest.mock('@/hooks/useCurrency', () => ({
    useCurrency: () => ({ code: 'ARS', price: { sell: 1000, buy: 1000 }, isLoading: false, refetch: jest.fn() }),
}))
// over the limit, for the add-money case that must not offer "Add $X"
let mockLimitsBlocking = false
const mockUseLimitsValidation = jest.fn()
jest.mock('@/features/limits/hooks/useLimitsValidation', () => ({
    useLimitsValidation: (params: unknown) => {
        mockUseLimitsValidation(params)
        return {
            isLoading: false,
            isBlocking: mockLimitsBlocking,
            currency: 'ARS',
            servedByAvenia: false,
            validateAmount: () => ({ isBlocking: false }),
        }
    },
}))
jest.mock('@/features/limits/utils', () => ({
    overLimitAction: jest.requireActual('@/features/limits/utils').overLimitAction,
    getLimitsWarningCardProps: () => null,
    isBrUserEligibleForLimitIncrease: () => false,
}))
jest.mock('@/hooks/useSumsubActionFlow', () => ({
    useSumsubActionFlow: () => ({ showWrapper: false, isLoading: false, handleInitiate: jest.fn() }),
}))
jest.mock('@/app/actions/increase-limits', () => ({ initiateIncreaseLimits: jest.fn() }))
jest.mock('@/hooks/useLimits', () => ({ useLimits: () => ({ mantecaLimits: null, refetch: jest.fn() }) }))
// regions.utils reads AddMoney/consts at load, which this test mocks
jest.mock('@/utils/regions.utils', () => ({}))
jest.mock('@/components/AddMoney/consts', () => ({
    countryData: [{ type: 'country', path: 'argentina', id: 'AR', iso2: 'AR', currency: 'ARS', title: 'Argentina' }],
    // read at load by the add-money drawer's plan
    BRIDGE_ALPHA3_TO_ALPHA2: {},
}))
jest.mock('@/utils/withdraw.utils', () => ({ validateCbuCvuAlias: () => ({ valid: true }) }))
jest.mock('@/utils/network-triage', () => ({
    captureNetworkTriagedFailure: jest.fn(),
    isNetworkLayerFailure: (error: unknown) => error instanceof TypeError,
}))
const mockReadUserOpOutcome = jest.fn()
jest.mock('@/utils/userop-outcome', () => ({
    readUserOpOutcome: (...args: unknown[]) => mockReadUserOpOutcome(...args),
}))
const mockInitiateWithdraw = jest.fn()
const mockWithdrawWithSignedTx = jest.fn()
jest.mock('@/services/manteca', () => ({
    mantecaApi: {
        initiateWithdraw: (...args: unknown[]) => mockInitiateWithdraw(...args),
        withdrawWithSignedTx: (...args: unknown[]) => mockWithdrawWithSignedTx(...args),
    },
}))
jest.mock('@/services/rain', () => ({ rainApi: { getWithdrawalStatus: jest.fn() } }))
// the user's activity: the Manteca withdrawals booked since the send began
const mockHistory = jest.fn()
jest.mock('@/utils/api-fetch', () => ({
    serverFetch: async (path: string) => ({
        ok: true,
        json: async () => ({ entries: mockHistory(path), hasMore: false }),
    }),
}))

// views: stubs that expose what the flow decides
const Passthrough = ({ children }: { children?: React.ReactNode }) => <>{children}</>
const Nothing = () => null
jest.mock('@/components/Global/AmountInput', () => ({ __esModule: true, default: Nothing }))
jest.mock('@/components/Global/NavHeader', () => ({ __esModule: true, default: Nothing }))
jest.mock('@/components/Global/SoundPlayer', () => ({ SoundPlayer: () => <div data-testid="success-sound" /> }))
jest.mock('@/components/Global/SuccessHaptic', () => ({ SuccessHaptic: () => <div data-testid="success-haptic" /> }))
jest.mock('@/components/Common/PointsCard', () => ({ __esModule: true, default: () => <div data-testid="points" /> }))
jest.mock('@/components/Global/ValidatedInput', () => ({
    __esModule: true,
    default: ({
        value,
        onUpdate,
    }: {
        value: string
        onUpdate: (u: { value: string; isValid: boolean; isChanging: boolean }) => void
    }) => (
        <input
            data-testid="destination-input"
            value={value}
            onChange={(e) => onUpdate({ value: e.target.value, isValid: true, isChanging: false })}
        />
    ),
}))
jest.mock('@/components/0_Bruddle/BaseSelect', () => ({ __esModule: true, default: Nothing }))
jest.mock('@/components/Profile/AvatarWithBadge', () => ({ __esModule: true, default: Nothing }))
jest.mock('@/components/Kyc/InitiateKycModal', () => ({ InitiateKycModal: Nothing }))
jest.mock('@/components/Kyc/SumsubKycModals', () => ({ SumsubKycModals: Nothing }))
jest.mock('@/components/Kyc/SumsubKycWrapper', () => ({ SumsubKycWrapper: Nothing }))
jest.mock('@/features/limits/components/LimitsWarningCard', () => ({ __esModule: true, default: Nothing }))
jest.mock('@/components/Payment/PaymentInfoRow', () => ({ PaymentInfoRow: Nothing }))
jest.mock('@/components/0_Bruddle/Field', () => ({ Field: Passthrough }))
jest.mock('@/components/0_Bruddle/Callout', () => ({ Callout: Passthrough }))
jest.mock('@/features/paperwork-verification/analytics', () => ({ KycControlFlowProvider: Passthrough }))
jest.mock('@/components/Global/RainCooldown/CooldownErrorText', () => ({
    __esModule: true,
    default: ({ message }: { message: string }) => <p role="alert">{message}</p>,
}))
jest.mock('@/components/Global/EmptyStates/CenteredStatusCard', () => ({
    __esModule: true,
    default: ({
        title,
        description,
        children,
    }: {
        title: string
        description?: React.ReactNode
        children?: React.ReactNode
    }) => (
        <div>
            <h1>{title}</h1>
            <p>{description}</p>
            {children}
        </div>
    ),
}))
jest.mock('@/features/payments/shared/components/PaymentConfirmingView', () => ({
    PaymentConfirmingView: () => <div data-testid="payment-confirming" />,
}))
jest.mock('@/components/0_Bruddle/Button', () => ({
    Button: ({
        children,
        onClick,
        disabled,
    }: {
        children?: React.ReactNode
        onClick?: () => void
        disabled?: boolean
    }) => (
        <button onClick={onClick} disabled={disabled}>
            {children}
        </button>
    ),
}))

import MantecaBankWithdrawFlow from '../MantecaBankWithdrawFlow'
import { rainApi } from '@/services/rain'
import { formatBankAmount } from '@/utils/currency'
import { formatCurrency } from '@/utils/general.utils'
import { keccak256, stringToBytes } from 'viem'
import { buildUsdcTransferCall } from '@/hooks/wallet/smartSpendPreparation'
import { PEANUT_WALLET_CHAIN } from '@/constants/zerodev.consts'
import { captureNetworkTriagedFailure } from '@/utils/network-triage'
import { CeremonyTimeoutError } from '@/utils/passkeyCeremony.utils'
import {
    forgetLegacyMantecaWithdrawMarkers,
    mantecaWithdrawIntent,
    pendingChargeSendKey,
} from '@/features/payments/shared/utils/pending-charge-send'

// ---------- helpers ----------

const DESTINATION = 'mi.alias.peanut'
const MARKER_KEY = pendingChargeSendKey('u1', mantecaWithdrawIntent('acct-1'))
const NEW_DESTINATION_KEY = pendingChargeSendKey('u1', mantecaWithdrawIntent(null))
/** Everything local storage holds, keys and values, as one string per entry. */
const rawStorage = () =>
    Object.keys(window.localStorage).map((key) => `${key}=${window.localStorage.getItem(key) ?? ''}`.toLowerCase())
/** True when storage names `destination`, or holds a hash of it (alone or with a user id). */
const storageNames = (destination: string) =>
    [destination, keccak256(stringToBytes(destination)), keccak256(stringToBytes(`u1:${destination}`))].some((needle) =>
        rawStorage().some((entry) => entry.includes(needle.toLowerCase()))
    )
const searchParams = new URLSearchParams({ country: 'argentina', account: 'acct-1' })
const LOCK = {
    priceLockCode: 'lock-1',
    price: '1000',
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
    expiresInMs: 600_000,
    usdAmount: '50',
    fiatAmount: '50000',
    currency: 'ARS',
}
const SIGNED = {
    strategy: 'smart-only',
    signedUserOp: {
        signedUserOp: {
            sender: WALLET,
            nonce: 7n,
            callData: '0x',
            callGasLimit: 1n,
            verificationGasLimit: 1n,
            preVerificationGas: 1n,
            maxFeePerGas: 1n,
            maxPriorityFeePerGas: 1n,
            signature: '0x',
        },
        chainId: '42161',
        entryPointAddress: '0x0000000071727De22E5E9d8BAf0edAc6f37da032',
    },
}
/** The smart-only op prepared ahead of the tap: unsigned, its sponsorship only previewed. */
const PREPARED = {
    client: {},
    chainId: '42161',
    entryPointAddress: '0x0000000071727De22E5E9d8BAf0edAc6f37da032',
    accountAddress: WALLET,
    calls: [],
    userOperation: { sender: WALLET, nonce: 7n, callData: '0x' },
}

const flush = async () => {
    await act(async () => {
        await jest.advanceTimersByTimeAsync(0)
    })
}

/** Locks the quote from the amount step (typing an unsaved destination first when given), then shows the review. */
async function openReview(params: URLSearchParams = searchParams, typedDestination?: string) {
    if (typedDestination) mockStepper.step = 'bank-details'
    const view = render(<MantecaBankWithdrawFlow searchParams={params} />)
    await flush()
    if (typedDestination) {
        fireEvent.change(screen.getByTestId('destination-input'), { target: { value: typedDestination } })
        fireEvent.click(screen.getByText('common.continue'))
        await flush()
        view.rerender(<MantecaBankWithdrawFlow searchParams={params} />)
    }
    fireEvent.click(screen.getByText('common.continue'))
    await flush()
    expect(mockInitiateWithdraw).toHaveBeenCalledTimes(1)
    mockStepper.step = 'review'
    view.rerender(<MantecaBankWithdrawFlow searchParams={params} />)
    return view
}
const withdrawButton = () => screen.getByText('navigation.withdraw')
/** A Manteca withdrawal in the owner's activity: the API names its destination as sent. */
const withdrawalTo = (destination: string, status: string, amounts: object = {}) => ({
    uuid: `withdrawal-${destination}-${status}`,
    status,
    ...amounts,
    recipientAccount: { identifier: destination },
    extraData: { provider: 'MANTECA', kind: 'OFFRAMP' },
})

beforeEach(() => {
    jest.useFakeTimers()
    jest.clearAllMocks()
    window.localStorage.clear()
    window.sessionStorage.clear()
    mockUserId = 'u1'
    mockLive = true
    mockBalanceUsd = 100
    mockLiveUsd = undefined
    mockSmartUsd = undefined
    mockPrepareCallsUserOp.mockReset().mockResolvedValue(PREPARED)
    mockRecoverSignedSpend.mockReset().mockResolvedValue(null)
    mockLimitsBlocking = false
    drawerProps = undefined
    window.sessionStorage.clear()
    mockStepper.step = 'amount'
    mockStepper.goTo.mockImplementation((step: string) => {
        mockStepper.step = step
        return Promise.resolve()
    })
    mockInitiateWithdraw.mockResolvedValue({ data: LOCK })
    mockSignSpend.mockResolvedValue(SIGNED)
    mockReadUserOpOutcome.mockResolvedValue('unknown')
    mockHistory.mockReturnValue([])
})
afterEach(async () => {
    // A recovery still reading the order sleeps on a fake timer: leave the screen and let it
    // wake, so it ends and releases the module-wide guard before the next test taps Pay.
    cleanup()
    await act(async () => {
        await jest.runOnlyPendingTimersAsync()
    })
    jest.clearAllTimers()
    jest.useRealTimers()
})

// ---------- tests ----------

it.each([
    ['PENDING', 'processing'],
    ['UNKNOWN_STATUS', 'processing'],
    ['FAILED', 'failed'],
    ['CANCELLED', 'cancelled'],
    ['REFUNDED', 'refunded'],
])('shows the receipt without success feedback for %s', async (status, label) => {
    mockWithdrawWithSignedTx.mockResolvedValue({ data: { id: 'order-1', status } })
    const view = await openReview()
    fireEvent.click(withdrawButton())
    await flush()
    view.rerender(<MantecaBankWithdrawFlow searchParams={searchParams} />)

    expect(screen.getByText(`common.status.${label}`)).toBeInTheDocument()
    expect(screen.getByText(`ARS ${formatCurrency(LOCK.fiatAmount)}`)).toBeInTheDocument()
    expect(screen.getByText(formatBankAmount(LOCK.usdAmount, 'USD'))).toBeInTheDocument()
    expect(screen.getByText(/^withdraw\.manteca\.toDestination/)).toHaveTextContent(DESTINATION)
    expect(screen.getByText('withdraw.backToHome')).toBeInTheDocument()
    expect(screen.queryByText('withdraw.manteca.youJustWithdrew')).toBeNull()
    expect(view.container.querySelector('.app-success')).toBeNull()
    expect(screen.queryByTestId('success-sound')).toBeNull()
    expect(screen.queryByTestId('success-haptic')).toBeNull()
    expect(screen.queryByTestId('points')).toBeNull()
    expect(mockPointsConfetti).not.toHaveBeenCalledWith(expect.any(Number))
})

it('celebrates an explicitly completed withdrawal', async () => {
    mockWithdrawWithSignedTx.mockResolvedValue({ data: { id: 'order-1', status: 'COMPLETED' } })
    const view = await openReview()
    fireEvent.click(withdrawButton())
    await flush()
    view.rerender(<MantecaBankWithdrawFlow searchParams={searchParams} />)

    expect(screen.getByText('withdraw.manteca.youJustWithdrew')).toBeInTheDocument()
    expect(view.container.querySelector('.app-success')).toBeInTheDocument()
    expect(screen.getByTestId('success-sound')).toBeInTheDocument()
    expect(screen.getByTestId('success-haptic')).toBeInTheDocument()
    expect(screen.getByTestId('points')).toBeInTheDocument()
    expect(mockPointsConfetti).toHaveBeenLastCalledWith(12)
})

it('a lost answer to the final submit reads the withdrawal back: no failure screen, no Try again, no new quote', async () => {
    mockWithdrawWithSignedTx.mockRejectedValue(new TypeError('Failed to fetch'))
    mockReadUserOpOutcome.mockResolvedValue({ executed: '0xfound' })
    const view = await openReview()

    fireEvent.click(withdrawButton())
    await flush()
    view.rerender(<MantecaBankWithdrawFlow searchParams={searchParams} />)

    expect(mockReadUserOpOutcome).toHaveBeenCalledWith(expect.objectContaining({ nonce: '7' }), WALLET)
    expect(screen.getByTestId('payment-confirming')).toBeInTheDocument()
    expect(screen.queryByText('common.withdrawalCouldNotComplete')).toBeNull()
    expect(screen.queryByText('common.tryAgain')).toBeNull()
    expect(mockStepper.step).not.toBe('failure')
    expect(mockInitiateWithdraw).toHaveBeenCalledTimes(1)
    expect(mockWithdrawWithSignedTx).toHaveBeenCalledTimes(1)
})

it('a backend that fails without a reason after it may have submitted is read back too', async () => {
    mockWithdrawWithSignedTx.mockResolvedValue({ error: 'Unexpected error' })
    mockReadUserOpOutcome.mockResolvedValue({ executed: '0xfound' })
    const view = await openReview()

    fireEvent.click(withdrawButton())
    await flush()
    view.rerender(<MantecaBankWithdrawFlow searchParams={searchParams} />)

    expect(screen.getByTestId('payment-confirming')).toBeInTheDocument()
    expect(screen.queryByText('common.tryAgain')).toBeNull()
    expect(mockStepper.step).not.toBe('failure')
})

it('a submit that answered 500 reaches success once the withdrawal completes', async () => {
    mockWithdrawWithSignedTx.mockResolvedValue({ error: 'Unexpected error' })
    mockReadUserOpOutcome.mockResolvedValue({ executed: '0xfound' })
    const view = await openReview()

    fireEvent.click(withdrawButton())
    await flush()
    view.rerender(<MantecaBankWithdrawFlow searchParams={searchParams} />)
    expect(screen.getByTestId('payment-confirming')).toBeInTheDocument()
    expect(screen.queryByTestId('success-sound')).toBeNull()
    expect(screen.queryByTestId('success-haptic')).toBeNull()
    expect(mockPointsConfetti).not.toHaveBeenCalledWith(expect.any(Number))

    // Manteca pays it out: the next read finds the booked withdrawal completed
    mockHistory.mockReturnValue([withdrawalTo(DESTINATION, 'COMPLETED')])
    await act(async () => {
        await jest.advanceTimersByTimeAsync(3_000)
    })
    view.rerender(<MantecaBankWithdrawFlow searchParams={searchParams} />)

    expect(mockHistory).toHaveBeenCalledWith(expect.stringContaining('/users/history?from='))
    expect(mockStepper.step).toBe('success')
    expect(screen.getByTestId('success-sound')).toBeInTheDocument()
    expect(screen.getByTestId('success-haptic')).toBeInTheDocument()
    expect(screen.queryByTestId('payment-confirming')).toBeNull()
    expect(window.localStorage.getItem(MARKER_KEY)).toBeNull()
})

it('two Manteca withdrawals since the send began prove nothing: the read keeps waiting', async () => {
    mockWithdrawWithSignedTx.mockResolvedValue({ error: 'Unexpected error' })
    mockReadUserOpOutcome.mockResolvedValue({ executed: '0xfound' })
    const completed = withdrawalTo(DESTINATION, 'COMPLETED')
    mockHistory.mockReturnValue([completed, completed])
    const view = await openReview()

    fireEvent.click(withdrawButton())
    await flush()
    view.rerender(<MantecaBankWithdrawFlow searchParams={searchParams} />)

    expect(mockStepper.step).not.toBe('success')
    expect(screen.getByTestId('payment-confirming')).toBeInTheDocument()
    expect(window.localStorage.getItem(MARKER_KEY)).not.toBeNull()
    view.unmount()
    await act(async () => {
        await jest.advanceTimersByTimeAsync(5_000)
    })
})

it('while the outcome is unknown, a revisit resumes the read and offers no new quote', async () => {
    mockWithdrawWithSignedTx.mockRejectedValue(new TypeError('Failed to fetch'))
    const view = await openReview()
    fireEvent.click(withdrawButton())
    await act(async () => {
        await jest.advanceTimersByTimeAsync(65_000)
    })
    expect(window.localStorage.getItem(MARKER_KEY)).not.toBeNull()
    view.unmount()

    // a new visit opens on the amount step: the recovery resumes and says the outcome is unknown
    mockStepper.step = 'amount'
    const revisit = render(<MantecaBankWithdrawFlow searchParams={searchParams} />)
    await flush()
    expect(mockReadUserOpOutcome.mock.calls.length).toBeGreaterThan(1)
    expect(screen.getByTestId('payment-confirming')).toBeInTheDocument()
    expect(screen.queryByText('common.continue')).toBeNull()
    expect(mockInitiateWithdraw).toHaveBeenCalledTimes(1)
    expect(mockSignSpend).toHaveBeenCalledTimes(1)
    // leaving ends the resumed recovery at its next step
    revisit.unmount()
    await act(async () => {
        await jest.advanceTimersByTimeAsync(5_000)
    })
})

it('the review comes back once the chain proves nothing moved', async () => {
    mockWithdrawWithSignedTx.mockRejectedValue(new TypeError('Failed to fetch'))
    mockReadUserOpOutcome.mockResolvedValue('reverted')
    const view = await openReview()

    fireEvent.click(withdrawButton())
    await flush()
    view.rerender(<MantecaBankWithdrawFlow searchParams={searchParams} />)

    expect(mockStepper.step).toBe('review')
    expect(screen.getByRole('alert')).toHaveTextContent('payment.errors.paymentNotSent')
    expect(window.localStorage.getItem(MARKER_KEY)).toBeNull()
    expect(withdrawButton()).not.toBeDisabled()
})

it('a passkey timeout is reported and leaves Withdraw enabled: the next tap signs and submits once', async () => {
    const timeout = new CeremonyTimeoutError(180_000)
    mockSignSpend.mockRejectedValueOnce(timeout)
    mockWithdrawWithSignedTx.mockResolvedValue({ data: {} })
    await openReview()

    fireEvent.click(withdrawButton())
    await flush()

    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(withdrawButton()).not.toBeDisabled()
    expect(mockWithdrawWithSignedTx).not.toHaveBeenCalled()
    expect(captureNetworkTriagedFailure).toHaveBeenCalledWith(timeout, {
        tags: expect.objectContaining({ withdraw_step: 'sign' }),
    })

    fireEvent.click(withdrawButton())
    await flush()

    expect(mockSignSpend).toHaveBeenCalledTimes(2)
    expect(mockWithdrawWithSignedTx).toHaveBeenCalledTimes(1)
})

it.each(['PasskeyCleanupPendingError', 'PasskeyRequestSettlingError'])(
    '%s says to try again, so Withdraw stays enabled',
    async (name) => {
        mockSignSpend.mockRejectedValueOnce(Object.assign(new Error('passkey'), { name }))
        await openReview()

        fireEvent.click(withdrawButton())
        await flush()

        expect(screen.getByRole('alert')).toBeInTheDocument()
        expect(withdrawButton()).not.toBeDisabled()
    }
)

it('a sign failure that a retry cannot fix still blocks Withdraw', async () => {
    mockSignSpend.mockRejectedValueOnce(new Error('insufficient funds'))
    await openReview()

    fireEvent.click(withdrawButton())
    await flush()

    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(withdrawButton()).toBeDisabled()
})

it('two taps in one tick sign and submit one withdrawal', async () => {
    mockWithdrawWithSignedTx.mockResolvedValue({ data: {} })
    await openReview()

    act(() => {
        fireEvent.click(withdrawButton())
        fireEvent.click(withdrawButton())
    })
    await flush()

    expect(mockSignSpend).toHaveBeenCalledTimes(1)
    expect(mockWithdrawWithSignedTx).toHaveBeenCalledTimes(1)
})

it('a refusal the provider names keeps its message and the review (no regression)', async () => {
    mockWithdrawWithSignedTx.mockResolvedValue({ error: 'refused', code: 'PROVIDER_REJECTED' })
    const view = await openReview()

    fireEvent.click(withdrawButton())
    await flush()
    view.rerender(<MantecaBankWithdrawFlow searchParams={searchParams} />)

    expect(screen.getByRole('alert')).toHaveTextContent('errors.providerRejected')
    expect(screen.queryByTestId('payment-confirming')).toBeNull()
    expect(window.localStorage.getItem(MARKER_KEY)).toBeNull()
})

it('a refused card withdrawal signature shows our copy and Withdraw signs again', async () => {
    mockWithdrawWithSignedTx
        .mockResolvedValueOnce({ error: 'refused', code: 'WITHDRAWAL_SIGNATURE_REJECTED', status: 400 })
        .mockResolvedValue({ data: {} })
    await openReview()

    fireEvent.click(withdrawButton())
    await flush()

    expect(screen.getByRole('alert')).toHaveTextContent('errors.cardAuthorizationFailed')
    expect(window.localStorage.getItem(MARKER_KEY)).toBeNull()
    expect(withdrawButton()).not.toBeDisabled()

    fireEvent.click(withdrawButton())
    await flush()
    expect(mockSignSpend).toHaveBeenCalledTimes(2)
    expect(mockWithdrawWithSignedTx).toHaveBeenCalledTimes(2)
})

// complete-with-signed-tx answers these 5xx after it broadcast the funding leg;
// the Manteca order POST may still have landed, so a retry could pay twice.
it.each(['Manteca withdraw failed', 'Withdraw cancelled'])(
    'a 5xx "%s" after broadcast is read back, not offered as a retry',
    async (error) => {
        mockWithdrawWithSignedTx.mockResolvedValue({ error, status: 500 })
        mockReadUserOpOutcome.mockResolvedValue({ executed: '0xfound' })
        const view = await openReview()

        fireEvent.click(withdrawButton())
        await flush()
        view.rerender(<MantecaBankWithdrawFlow searchParams={searchParams} />)

        expect(screen.getByTestId('payment-confirming')).toBeInTheDocument()
        expect(screen.queryByText('common.tryAgain')).toBeNull()
        expect(mockStepper.step).not.toBe('failure')
        expect(window.localStorage.getItem(MARKER_KEY)).not.toBeNull()
    }
)

it('a 4xx refusal with the same label stays final and releases the hold', async () => {
    mockWithdrawWithSignedTx.mockResolvedValue({ error: 'Manteca withdraw failed', status: 400 })
    const view = await openReview()

    fireEvent.click(withdrawButton())
    await flush()
    view.rerender(<MantecaBankWithdrawFlow searchParams={searchParams} />)

    expect(screen.queryByTestId('payment-confirming')).toBeNull()
    expect(mockReadUserOpOutcome).not.toHaveBeenCalled()
    expect(window.localStorage.getItem(MARKER_KEY)).toBeNull()
})

it("another account's completed withdrawal is not this send's: the read keeps waiting", async () => {
    mockWithdrawWithSignedTx.mockResolvedValue({ error: 'Unexpected error' })
    mockReadUserOpOutcome.mockResolvedValue({ executed: '0xfound' })
    // the only booked row since this send began pays another account
    mockHistory.mockReturnValue([withdrawalTo('otra.cuenta.peanut', 'COMPLETED')])
    const view = await openReview()

    fireEvent.click(withdrawButton())
    await flush()
    view.rerender(<MantecaBankWithdrawFlow searchParams={searchParams} />)

    expect(mockStepper.step).not.toBe('success')
    expect(screen.getByTestId('payment-confirming')).toBeInTheDocument()
    expect(window.localStorage.getItem(MARKER_KEY)).not.toBeNull()

    // this account's own row, among the other one, completes this send
    mockHistory.mockReturnValue([
        withdrawalTo('otra.cuenta.peanut', 'COMPLETED'),
        withdrawalTo(DESTINATION, 'COMPLETED'),
    ])
    await act(async () => {
        await jest.advanceTimersByTimeAsync(3_000)
    })
    view.rerender(<MantecaBankWithdrawFlow searchParams={searchParams} />)

    expect(mockStepper.step).toBe('success')
    expect(window.localStorage.getItem(MARKER_KEY)).toBeNull()
})

it("another account's cancelled withdrawal does not prove this card-balance send moved nothing", async () => {
    // the backend submits a card-balance withdrawal itself: only its own closed order proves nothing moved
    mockSignSpend.mockResolvedValue({ strategy: 'collateral-only', rainWithdrawal: { preparationId: 'prep-1' } })
    ;(rainApi.getWithdrawalStatus as jest.Mock).mockResolvedValue({ state: 'pending' })
    mockWithdrawWithSignedTx.mockRejectedValue(new TypeError('Failed to fetch'))
    mockHistory.mockReturnValue([withdrawalTo('otra.cuenta.peanut', 'CANCELLED')])
    const view = await openReview()

    fireEvent.click(withdrawButton())
    await flush()
    view.rerender(<MantecaBankWithdrawFlow searchParams={searchParams} />)

    expect(screen.queryByText('payment.errors.paymentNotSent')).toBeNull()
    expect(screen.getByTestId('payment-confirming')).toBeInTheDocument()
    expect(window.localStorage.getItem(MARKER_KEY)).not.toBeNull()
    view.unmount()
    await act(async () => {
        await jest.advanceTimersByTimeAsync(5_000)
    })
})

/** A lost answer whose recovery ran out of time: the confirming screen, the marker kept. Then the screen goes. */
async function loseTheAnswerAndLeave(
    params: URLSearchParams = searchParams,
    markerKey = MARKER_KEY,
    typedDestination?: string
) {
    mockWithdrawWithSignedTx.mockRejectedValue(new TypeError('Failed to fetch'))
    const view = await openReview(params, typedDestination)
    fireEvent.click(withdrawButton())
    await act(async () => {
        await jest.advanceTimersByTimeAsync(65_000)
    })
    expect(window.localStorage.getItem(markerKey)).not.toBeNull()
    view.unmount()
    mockStepper.step = 'amount'
}

// TASK-25248 (ui#4198 review): sign-out used to delete this marker, because its key named the account.
// Sign-out runs forgetLegacyMantecaWithdrawMarkers (authContext logout); the marker must outlive it.
it('the marker names the saved account by its id, so it outlives sign-out: the same user is still held', async () => {
    await loseTheAnswerAndLeave()

    // the raw storage holds no CBU, alias or Pix key, and no hash of one
    expect(storageNames(DESTINATION)).toBe(false)
    expect(window.localStorage.getItem(MARKER_KEY)).not.toBeNull()

    // sign-out, then the same user signs in again: the read resumes, and no new quote is offered
    forgetLegacyMantecaWithdrawMarkers('u1')
    expect(window.localStorage.getItem(MARKER_KEY)).not.toBeNull()
    const again = render(<MantecaBankWithdrawFlow searchParams={searchParams} />)
    await flush()
    expect(screen.getByTestId('payment-confirming')).toBeInTheDocument()
    expect(screen.queryByText('common.continue')).toBeNull()
    expect(mockInitiateWithdraw).toHaveBeenCalledTimes(1)
    again.unmount()
    await act(async () => {
        await jest.advanceTimersByTimeAsync(5_000)
    })
})

it('a quote that lands over the remaining limit says so in words, never as a raw code', async () => {
    const code = 'MANTECA_SOURCE_OVER_MONTHLY_CAP'
    mockInitiateWithdraw.mockResolvedValue({ error: code, code })
    render(<MantecaBankWithdrawFlow searchParams={searchParams} />)
    await flush()
    fireEvent.click(screen.getByText('common.continue'))
    await flush()
    expect(screen.getByText(/overRemainingLimit/)).toBeInTheDocument()
    expect(screen.queryByText(code)).toBeNull()
    expect(mockStepper.step).not.toBe('review')
})

it('another account on the same device is not held by that marker', async () => {
    await loseTheAnswerAndLeave()

    mockUserId = 'u2'
    render(<MantecaBankWithdrawFlow searchParams={searchParams} />)
    await flush()
    expect(screen.queryByTestId('payment-confirming')).toBeNull()
    fireEvent.click(screen.getByText('common.continue'))
    await flush()
    expect(mockInitiateWithdraw).toHaveBeenCalledTimes(2)
    expect(window.localStorage.getItem(MARKER_KEY)).not.toBeNull()
})

it('after a reload, a withdrawal the read finds completed shows success with its booked amounts', async () => {
    await loseTheAnswerAndLeave()

    // the reloaded screen has no quote; the booked row says what was paid
    mockHistory.mockReturnValue([
        withdrawalTo(DESTINATION, 'COMPLETED', { amount: '50', currency: { amount: '50000', code: 'ARS' } }),
    ])
    const reloaded = render(<MantecaBankWithdrawFlow searchParams={searchParams} />)
    await flush()
    reloaded.rerender(<MantecaBankWithdrawFlow searchParams={searchParams} />)

    expect(mockStepper.step).toBe('success')
    expect(screen.getByText('withdraw.manteca.youJustWithdrew')).toBeInTheDocument()
    expect(screen.getByText(`ARS ${formatCurrency('50000')}`)).toBeInTheDocument()
    expect(screen.getByText(formatBankAmount('50', 'USD'))).toBeInTheDocument()
    expect(screen.queryByTestId('payment-confirming')).toBeNull()
    expect(window.localStorage.getItem(MARKER_KEY)).toBeNull()
    expect(mockInitiateWithdraw).toHaveBeenCalledTimes(1)
})

it('a recovered success shows no amount the booked row does not carry', async () => {
    await loseTheAnswerAndLeave()

    // the ledger has no leg yet: the row's amount is '0' and it has no local currency
    mockHistory.mockReturnValue([withdrawalTo(DESTINATION, 'COMPLETED', { amount: '0' })])
    const reloaded = render(<MantecaBankWithdrawFlow searchParams={searchParams} />)
    await flush()
    reloaded.rerender(<MantecaBankWithdrawFlow searchParams={searchParams} />)

    expect(mockStepper.step).toBe('success')
    expect(screen.getByText('withdraw.manteca.youJustWithdrew')).toBeInTheDocument()
    // neither the URL's amount nor a zero is shown as what was withdrawn
    expect(screen.queryByText(/\$|USD|ARS/)).toBeNull()
})

it('an unsaved destination is held under no name, and a later visit through a saved account is held too', async () => {
    // typed once, not saved: the flow has no saved-account id for it
    const typed = new URLSearchParams({ country: 'argentina' })
    await loseTheAnswerAndLeave(typed, NEW_DESTINATION_KEY, 'otra.cuenta.peanut')
    expect(window.localStorage.getItem(MARKER_KEY)).toBeNull()
    expect(storageNames('otra.cuenta.peanut')).toBe(false)

    // the backend saves the typed account with the withdrawal: a visit through a saved account is held too
    forgetLegacyMantecaWithdrawMarkers('u1')
    const again = render(<MantecaBankWithdrawFlow searchParams={searchParams} />)
    await flush()
    expect(screen.getByTestId('payment-confirming')).toBeInTheDocument()
    expect(screen.queryByText('common.continue')).toBeNull()
    expect(mockInitiateWithdraw).toHaveBeenCalledTimes(1)
    again.unmount()
    await act(async () => {
        await jest.advanceTimersByTimeAsync(5_000)
    })
})

it('an unsaved destination hold is released in the tab that sent it, once its booked row completes', async () => {
    const typed = new URLSearchParams({ country: 'argentina' })
    await loseTheAnswerAndLeave(typed, NEW_DESTINATION_KEY, 'otra.cuenta.peanut')
    // local storage never names the typed account; only this tab's session storage does
    expect(storageNames('otra.cuenta.peanut')).toBe(false)

    // another account's completed row is not this send's: the read keeps waiting
    mockHistory.mockReturnValue([withdrawalTo(DESTINATION, 'COMPLETED')])
    const reloaded = render(<MantecaBankWithdrawFlow searchParams={searchParams} />)
    await flush()
    reloaded.rerender(<MantecaBankWithdrawFlow searchParams={searchParams} />)
    expect(mockStepper.step).not.toBe('success')
    expect(screen.getByTestId('payment-confirming')).toBeInTheDocument()

    // Manteca pays the typed account: the next read finds its row, and the hold is released
    mockHistory.mockReturnValue([
        withdrawalTo('otra.cuenta.peanut', 'COMPLETED', { amount: '50', currency: { amount: '50000', code: 'ARS' } }),
    ])
    await act(async () => {
        await jest.advanceTimersByTimeAsync(3_000)
    })
    reloaded.rerender(<MantecaBankWithdrawFlow searchParams={searchParams} />)
    expect(mockStepper.step).toBe('success')
    expect(window.localStorage.getItem(NEW_DESTINATION_KEY)).toBeNull()
    // nothing is held any more: the typed account leaves session storage too
    expect(Object.values({ ...window.sessionStorage }).join()).not.toContain('otra.cuenta.peanut')
})

it('an unsaved destination hold stays unsettled in another tab, which never saw the destination', async () => {
    const typed = new URLSearchParams({ country: 'argentina' })
    await loseTheAnswerAndLeave(typed, NEW_DESTINATION_KEY, 'otra.cuenta.peanut')
    // a new tab: its session storage is empty
    window.sessionStorage.clear()

    // Another device's completed Manteca withdrawal cannot be correlated without a saved destination
    // or server-issued opaque id: keep recovery unsettled and retain the guard.
    mockHistory.mockReturnValue([
        withdrawalTo('otra.cuenta.peanut', 'COMPLETED', { amount: '50', currency: { amount: '50000', code: 'ARS' } }),
    ])
    const reloaded = render(<MantecaBankWithdrawFlow searchParams={searchParams} />)
    await flush()
    reloaded.rerender(<MantecaBankWithdrawFlow searchParams={searchParams} />)

    expect(mockStepper.step).not.toBe('success')
    expect(screen.getByTestId('payment-confirming')).toBeInTheDocument()
    expect(window.localStorage.getItem(NEW_DESTINATION_KEY)).not.toBeNull()
    reloaded.unmount()
    await act(async () => {
        await jest.advanceTimersByTimeAsync(5_000)
    })
})

// Reviewer's case: with one hold per destination, a typed account started while a saved account's
// answer was lost, and the saved account's late booking then released the typed one's hold.
it("a saved account's hold also holds a withdrawal to a destination typed afterwards", async () => {
    await loseTheAnswerAndLeave()

    const typed = new URLSearchParams({ country: 'argentina' })
    mockStepper.step = 'bank-details'
    const view = render(<MantecaBankWithdrawFlow searchParams={typed} />)
    await flush()
    fireEvent.change(screen.getByTestId('destination-input'), { target: { value: 'otra.cuenta.peanut' } })
    fireEvent.click(screen.getByText('common.continue'))
    await flush()
    view.rerender(<MantecaBankWithdrawFlow searchParams={typed} />)
    expect(screen.getByTestId('payment-confirming')).toBeInTheDocument()
    expect(screen.queryByText('common.continue')).toBeNull()
    expect(mockInitiateWithdraw).toHaveBeenCalledTimes(1)
    expect(window.localStorage.getItem(NEW_DESTINATION_KEY)).toBeNull()

    // the typed account's booked row is not the held account's send: the read keeps waiting
    mockHistory.mockReturnValue([withdrawalTo('otra.cuenta.peanut', 'COMPLETED')])
    await act(async () => {
        await jest.advanceTimersByTimeAsync(3_000)
    })
    view.rerender(<MantecaBankWithdrawFlow searchParams={typed} />)
    expect(mockStepper.step).not.toBe('success')
    expect(window.localStorage.getItem(MARKER_KEY)).not.toBeNull()
    view.unmount()
    await act(async () => {
        await jest.advanceTimersByTimeAsync(5_000)
    })
})

// item 48: the profile saved on the device holds no bank accounts, so a saved account can read as unsaved
describe('before the live profile', () => {
    const typed = new URLSearchParams({ country: 'argentina' })

    it('a saved account typed before the live profile is held as unsaved; once live, the hold still blocks and only its booked row releases it', async () => {
        mockLive = false
        await loseTheAnswerAndLeave(typed, NEW_DESTINATION_KEY, DESTINATION)
        expect(window.localStorage.getItem(MARKER_KEY)).toBeNull()

        // the live profile arrives with the saved account: the visit through it resumes the same hold
        mockLive = true
        const view = render(<MantecaBankWithdrawFlow searchParams={searchParams} />)
        await flush()
        view.rerender(<MantecaBankWithdrawFlow searchParams={searchParams} />)
        expect(screen.getByTestId('payment-confirming')).toBeInTheDocument()
        expect(screen.queryByText('common.continue')).toBeNull()
        expect(mockInitiateWithdraw).toHaveBeenCalledTimes(1)

        // another destination's booked row is not this send's
        mockHistory.mockReturnValue([withdrawalTo('otra.cuenta.peanut', 'COMPLETED')])
        await act(async () => {
            await jest.advanceTimersByTimeAsync(3_000)
        })
        view.rerender(<MantecaBankWithdrawFlow searchParams={searchParams} />)
        expect(mockStepper.step).not.toBe('success')
        expect(window.localStorage.getItem(NEW_DESTINATION_KEY)).not.toBeNull()

        // its own booked row releases it
        mockHistory.mockReturnValue([withdrawalTo(DESTINATION, 'COMPLETED')])
        await act(async () => {
            await jest.advanceTimersByTimeAsync(3_000)
        })
        view.rerender(<MantecaBankWithdrawFlow searchParams={searchParams} />)
        expect(mockStepper.step).toBe('success')
        expect(window.localStorage.getItem(NEW_DESTINATION_KEY)).toBeNull()
        expect(mockWithdrawWithSignedTx).toHaveBeenCalledTimes(1)
    })

    it("a held saved account's send waits for the live profile, sends nothing, then resolves against that account's row", async () => {
        await loseTheAnswerAndLeave()
        mockLive = false
        // its booked row is already there, but without the live profile the held account cannot be matched
        mockHistory.mockReturnValue([withdrawalTo(DESTINATION, 'COMPLETED')])

        mockStepper.step = 'bank-details'
        const view = render(<MantecaBankWithdrawFlow searchParams={typed} />)
        await flush()
        fireEvent.change(screen.getByTestId('destination-input'), { target: { value: DESTINATION } })
        fireEvent.click(screen.getByText('common.continue'))
        await flush()
        view.rerender(<MantecaBankWithdrawFlow searchParams={typed} />)
        await act(async () => {
            await jest.advanceTimersByTimeAsync(3_000)
        })
        view.rerender(<MantecaBankWithdrawFlow searchParams={typed} />)
        expect(screen.getByTestId('payment-confirming')).toBeInTheDocument()
        expect(mockStepper.step).not.toBe('success')
        expect(window.localStorage.getItem(MARKER_KEY)).not.toBeNull()
        expect(mockInitiateWithdraw).toHaveBeenCalledTimes(1)
        expect(mockWithdrawWithSignedTx).toHaveBeenCalledTimes(1)

        mockLive = true
        view.rerender(<MantecaBankWithdrawFlow searchParams={typed} />)
        await act(async () => {
            await jest.advanceTimersByTimeAsync(3_000)
        })
        view.rerender(<MantecaBankWithdrawFlow searchParams={typed} />)
        expect(mockStepper.step).toBe('success')
        expect(window.localStorage.getItem(MARKER_KEY)).toBeNull()
        expect(mockWithdrawWithSignedTx).toHaveBeenCalledTimes(1)
    })
})

it('routes USER_OP_RECEIPT_TIMEOUT and MutationResponseTimeoutError to recovery instead of clearing the hold', async () => {
    mockWithdrawWithSignedTx.mockResolvedValue({ error: 'Receipt timeout', code: 'USER_OP_RECEIPT_TIMEOUT' })
    mockReadUserOpOutcome.mockResolvedValue({ executed: '0xfound' })
    const view = await openReview()

    fireEvent.click(withdrawButton())
    await flush()
    view.rerender(<MantecaBankWithdrawFlow searchParams={searchParams} />)

    expect(screen.getByTestId('payment-confirming')).toBeInTheDocument()
    expect(window.localStorage.getItem(MARKER_KEY)).not.toBeNull()
    view.unmount()
    await act(async () => {
        await jest.advanceTimersByTimeAsync(5_000)
    })
})

// TASK-24853: Manteca can refuse the order after its USDC arrived. The money comes back by an automatic refund.
describe('a withdrawal refused after the money arrived', () => {
    const REFUSED_500 = { error: 'Manteca withdraw failed', status: 500 }
    /** A refund row; the API names the transfer whose money it gives back. */
    const refund = (status: string, refundedTxHash?: string) => ({
        uuid: 'refund-1',
        status,
        extraData: { provider: 'MANTECA', kind: 'REFUND', isRefund: true, refundedTxHash },
    })
    const closedRow = withdrawalTo(DESTINATION, 'CANCELLED')

    /** The submit answers a 500 without a code, its recovery ends, and the user leaves the screen. */
    async function submitAndLeave(params: URLSearchParams = searchParams, typedDestination?: string) {
        mockWithdrawWithSignedTx.mockResolvedValue(REFUSED_500)
        const view = await openReview(params, typedDestination)
        fireEvent.click(withdrawButton())
        await act(async () => {
            await jest.advanceTimersByTimeAsync(65_000)
        })
        view.rerender(<MantecaBankWithdrawFlow searchParams={params} />)
        expect(screen.getByTestId('payment-confirming')).toBeInTheDocument()
        expect(screen.queryByText('payment.errors.paymentNotSent')).toBeNull()
        view.unmount()
        mockStepper.step = 'amount'
    }
    async function revisit() {
        const view = render(<MantecaBankWithdrawFlow searchParams={searchParams} />)
        await flush()
        // a new visit has no quote, so the review's guard falls back to the amount step
        if (mockStepper.step === 'review') mockStepper.step = 'amount'
        view.rerender(<MantecaBankWithdrawFlow searchParams={searchParams} />)
    }
    const expectReleased = (markerKey: string) => {
        expect(window.localStorage.getItem(markerKey)).toBeNull()
        expect(screen.queryByTestId('payment-confirming')).toBeNull()
        expect(screen.getByRole('alert')).toHaveTextContent('payment.errors.paymentReturned')
        expect(screen.getByText('common.continue')).toBeInTheDocument()
    }

    it.each([
        ['MANTECA_WITHDRAW_REFUSED_CURRENCY', 'withdraw.errors.refusedCurrency'],
        ['MANTECA_WITHDRAW_REFUSED_TAX_ID', 'withdraw.errors.refusedTaxId'],
        ['MANTECA_WITHDRAW_REFUSED', 'withdraw.errors.refused'],
    ])('%s ends the hold and says why, and that the money is coming back', async (code, message) => {
        mockWithdrawWithSignedTx.mockResolvedValue({ ...REFUSED_500, code, message: 'provider prose' })
        const view = await openReview()

        fireEvent.click(withdrawButton())
        await flush()
        view.rerender(<MantecaBankWithdrawFlow searchParams={searchParams} />)

        expect(mockStepper.step).toBe('failure')
        expect(screen.getByText(message)).toBeInTheDocument()
        expect(screen.queryByText('provider prose')).toBeNull()
        expect(screen.queryByTestId('payment-confirming')).toBeNull()
        expect(window.localStorage.getItem(MARKER_KEY)).toBeNull()
        expect(mockWithdrawWithSignedTx).toHaveBeenCalledTimes(1)
    })

    it.each([
        ['no refund yet', []],
        ['a refund still on its way', [refund('PENDING', '0xfound')]],
        ['the refund of another transfer', [refund('COMPLETED', '0xother')]],
        ['a refund an older API does not link', [refund('COMPLETED')]],
    ])('a failed withdrawal keeps the hold: %s', async (_name, refunds) => {
        mockReadUserOpOutcome.mockResolvedValue({ executed: '0xfound' })
        mockHistory.mockReturnValue([closedRow])
        await submitAndLeave()

        mockHistory.mockReturnValue([...refunds, closedRow])
        await revisit()

        expect(screen.getByTestId('payment-confirming')).toBeInTheDocument()
        expect(screen.queryByText('common.continue')).toBeNull()
        expect(window.localStorage.getItem(MARKER_KEY)).not.toBeNull()
    })

    it.each(['CANCELLED', 'REFUNDED'])(
        'the completed refund of its transfer ends the hold of a %s withdrawal, and the user can withdraw again',
        async (status) => {
            mockReadUserOpOutcome.mockResolvedValue({ executed: '0xFOUND' })
            mockHistory.mockReturnValue([closedRow])
            await submitAndLeave()

            mockHistory.mockReturnValue([refund('COMPLETED', '0xfound'), withdrawalTo(DESTINATION, status)])
            await revisit()

            expectReleased(MARKER_KEY)
        }
    )

    // the app was closed before it learned the transfer: the visit that finds it reads the refund too
    it('that refund ends the hold on the visit that first finds its transfer', async () => {
        mockReadUserOpOutcome.mockResolvedValue('not-found')
        await submitAndLeave()

        mockReadUserOpOutcome.mockResolvedValue({ executed: '0xfound' })
        mockHistory.mockReturnValue([refund('COMPLETED', '0xfound'), closedRow])
        await revisit()

        expectReleased(MARKER_KEY)
    })

    it('that refund also ends the hold of an unsaved destination, in a tab that never saw it', async () => {
        mockReadUserOpOutcome.mockResolvedValue({ executed: '0xfound' })
        await submitAndLeave(new URLSearchParams({ country: 'argentina' }), 'otra.cuenta.peanut')
        window.sessionStorage.clear()

        mockHistory.mockReturnValue([refund('COMPLETED', '0xfound')])
        await revisit()

        expectReleased(NEW_DESTINATION_KEY)
    })

    describe('paid from the card balance', () => {
        beforeEach(() => {
            mockSignSpend.mockResolvedValue({
                strategy: 'collateral-only',
                rainWithdrawal: { preparationId: 'prep-1' },
            })
            mockHistory.mockReturnValue([closedRow])
        })

        it('never says that no money left the wallet; the refund ends the hold', async () => {
            ;(rainApi.getWithdrawalStatus as jest.Mock).mockResolvedValue({ state: 'completed', txHash: '0xcard' })
            await submitAndLeave()
            expect(window.localStorage.getItem(MARKER_KEY)).not.toBeNull()

            mockHistory.mockReturnValue([refund('COMPLETED', '0xcard'), closedRow])
            await revisit()

            expectReleased(MARKER_KEY)
        })

        it('the refund ends the hold on the visit that first finds the card transfer', async () => {
            ;(rainApi.getWithdrawalStatus as jest.Mock).mockResolvedValue({ state: 'pending', txHash: null })
            await submitAndLeave()
            ;(rainApi.getWithdrawalStatus as jest.Mock).mockResolvedValue({ state: 'completed', txHash: '0xcard' })
            mockHistory.mockReturnValue([refund('COMPLETED', '0xcard'), closedRow])
            await revisit()

            expectReleased(MARKER_KEY)
        })

        it('still says so when the card payment itself failed', async () => {
            ;(rainApi.getWithdrawalStatus as jest.Mock).mockResolvedValue({ state: 'failed' })
            mockWithdrawWithSignedTx.mockResolvedValue(REFUSED_500)
            const view = await openReview()

            fireEvent.click(withdrawButton())
            await flush()
            view.rerender(<MantecaBankWithdrawFlow searchParams={searchParams} />)

            expect(screen.getByRole('alert')).toHaveTextContent('payment.errors.paymentNotSent')
            expect(window.localStorage.getItem(MARKER_KEY)).toBeNull()
        })
    })
})

it('opening the flow drops a marker stored under an older key format, which named the account', async () => {
    const SEND = JSON.stringify({ chargeId: 'lock-0', startedAt: Date.now(), userOps: [], backendBroadcast: true })
    const raw = pendingChargeSendKey('u1', `withdraw-manteca:${DESTINATION}`)
    const hashed = pendingChargeSendKey('u1', `withdraw-manteca:${keccak256(stringToBytes(`u1:${DESTINATION}`))}`)
    window.localStorage.setItem(raw, SEND)
    window.localStorage.setItem(hashed, SEND)

    render(<MantecaBankWithdrawFlow searchParams={searchParams} />)
    await flush()

    expect(window.localStorage.getItem(raw)).toBeNull()
    expect(window.localStorage.getItem(hashed)).toBeNull()
    expect(storageNames(DESTINATION)).toBe(false)
})

// TASK-25467: a short balance on the amount step adds the gap in place; nothing locks or withdraws by itself
describe('a short balance adds money in place', () => {
    const addButton = (amount: string) => screen.getByText(`addMoney.addAmount {"amount":"${amount}"}`)
    const spendButton = (amount: string) =>
        screen.getByText(`addMoney.spendBalance {"action":"withdraw","amount":"${amount}"}`)

    beforeEach(() => {
        mockBalanceUsd = 14.1
        window.history.replaceState({}, '', '/withdraw/manteca?country=argentina&account=acct-1')
    })

    it('"Add $X" for the gap leads and "Withdraw $<balance>" follows, in place of Continue', async () => {
        render(<MantecaBankWithdrawFlow searchParams={searchParams} />)
        await flush()
        expect(addButton('$35.90')).toBeInTheDocument()
        expect(spendButton('$14.10')).toBeInTheDocument()
        expect(screen.queryByText('common.continue')).toBeNull()

        fireEvent.click(addButton('$35.90'))
        expect(screen.getByTestId('drawer')).toBeInTheDocument()
        // a USD amount from the hand-off is the one the lock prices: no margin
        expect(drawerProps).toMatchObject({ place: 'withdraw_bank', targetUsd: 50, gapUsd: 35.9 })
        expect(drawerProps!.returnTo()).toBe('/withdraw/manteca?country=argentina&account=acct-1&amount=50.00')
        expect(mockInitiateWithdraw).not.toHaveBeenCalled()
    })

    // Chip on ui#4341: the offer is the displayed balance the amount gate reads, never the live one
    it('"Withdraw $<balance>" offers the displayed balance while the live one differs mid-refetch', async () => {
        mockBalanceUsd = 3
        mockLiveUsd = 12
        render(<MantecaBankWithdrawFlow searchParams={searchParams} />)
        await flush()
        expect(spendButton('$3')).toBeInTheDocument()
        expect(screen.queryByText(/spendBalance .*\$12/)).toBeNull()
    })

    // Kush on ui#4342: adding money cannot lift a limit, so Continue stays (off) with the limits card
    it('over the limit: no "Add $X", Continue stays', async () => {
        mockLimitsBlocking = true
        render(<MantecaBankWithdrawFlow searchParams={searchParams} />)
        await flush()
        expect(screen.queryByText('addMoney.addAmount {"amount":"$35.90"}')).toBeNull()
        expect(screen.getByText('common.continue')).toBeDisabled()
    })

    // Kush on TASK-25467: one tap, through Continue's own path: it locks a price for the review and withdraws nothing
    it('"Withdraw $<balance>" makes the balance the amount and runs Continue in the same tap, withdrawing nothing', async () => {
        mockInitiateWithdraw.mockClear()
        render(<MantecaBankWithdrawFlow searchParams={searchParams} />)
        await flush()
        fireEvent.click(spendButton('$14.10'))
        await flush()
        expect(mockInitiateWithdraw).toHaveBeenCalledTimes(1)
        expect(Number(mockInitiateWithdraw.mock.calls[0][0].amount)).toBe(14.1)
        expect(mockSignSpend).not.toHaveBeenCalled()
        expect(mockWithdrawWithSignedTx).not.toHaveBeenCalled()
    })

    it('"I\'ve sent the transfer": the note and a waiting Continue until the money lands', async () => {
        const view = render(<MantecaBankWithdrawFlow searchParams={searchParams} />)
        await flush()
        fireEvent.click(addButton('$35.90'))
        act(() => drawerProps!.onBankSent(true))
        expect(screen.getByText('card.addMoney.bankSentPending {"amount":"$35.90"}')).toBeInTheDocument()
        expect(screen.getByText('common.continue')).toBeDisabled()
        expect(screen.getByText('addMoney.anotherWay')).toBeInTheDocument()

        mockBalanceUsd = 60
        view.rerender(<MantecaBankWithdrawFlow searchParams={searchParams} />)
        await flush()
        expect(screen.getByText('common.continue')).not.toBeDisabled()
        expect(screen.queryByText('card.addMoney.bankSentPending {"amount":"$35.90"}')).toBeNull()
    })
})

// TASK-25863: the review prepares the smart-only op, as the QR payment does, so the passkey comes at the tap
describe('the op is prepared while the review is on screen', () => {
    const DEPOSIT = '0x3333333333333333333333333333333333333333'
    const signed = (call: number) => mockSignSpend.mock.calls[call][0]

    beforeEach(() => {
        mockSmartUsd = 100
        mockInitiateWithdraw.mockResolvedValue({ data: { ...LOCK, depositAddress: DEPOSIT } })
        mockWithdrawWithSignedTx.mockResolvedValue({ data: {} })
    })

    it('a covered lock is prepared before the tap, and the tap signs with that op', async () => {
        await openReview()
        await flush()
        expect(mockPrepareCallsUserOp).toHaveBeenCalledTimes(1)
        expect(mockPrepareCallsUserOp).toHaveBeenCalledWith(
            [buildUsdcTransferCall(DEPOSIT, 50_000_000n)],
            PEANUT_WALLET_CHAIN.id.toString()
        )
        expect(mockSignSpend).not.toHaveBeenCalled()

        fireEvent.click(withdrawButton())
        await flush()

        expect(mockSignSpend).toHaveBeenCalledTimes(1)
        expect(signed(0)).toMatchObject({
            requiredUsdcAmount: 50_000_000n,
            recipient: DEPOSIT,
            preparedSmartSpend: { ...PREPARED, lockCode: 'lock-1' },
        })
        expect(mockWithdrawWithSignedTx).toHaveBeenCalledTimes(1)
    })

    it('a failed preparation leaves the tap to sign as today', async () => {
        mockPrepareCallsUserOp.mockRejectedValue(new Error('paymaster unavailable'))
        await openReview()
        await flush()
        expect(mockPrepareCallsUserOp).toHaveBeenCalledTimes(1)

        fireEvent.click(withdrawButton())
        await flush()

        expect(signed(0)).toMatchObject({
            requiredUsdcAmount: 50_000_000n,
            recipient: DEPOSIT,
            preparedSmartSpend: null,
        })
        expect(mockWithdrawWithSignedTx).toHaveBeenCalledTimes(1)
    })

    it("the wallet's own USDC short of the lock prepares nothing, though the card balance covers it", async () => {
        mockSmartUsd = 10
        await openReview()
        await flush()
        expect(mockPrepareCallsUserOp).not.toHaveBeenCalled()

        fireEvent.click(withdrawButton())
        await flush()

        expect(signed(0)).toMatchObject({
            requiredUsdcAmount: 50_000_000n,
            recipient: DEPOSIT,
            preparedSmartSpend: null,
        })
        expect(mockWithdrawWithSignedTx).toHaveBeenCalledTimes(1)
    })

    it('a lock replaced on the review drops the op prepared for the old lock', async () => {
        mockInitiateWithdraw
            .mockResolvedValueOnce({ data: { ...LOCK, depositAddress: DEPOSIT, expiresInMs: 1_000 } })
            .mockResolvedValueOnce({ data: { ...LOCK, depositAddress: DEPOSIT, priceLockCode: 'lock-2' } })
        // the new lock's op is still being prepared at the tap
        mockPrepareCallsUserOp.mockResolvedValueOnce(PREPARED).mockReturnValueOnce(new Promise(() => {}))
        const view = await openReview()
        await flush()
        expect(mockPrepareCallsUserOp).toHaveBeenCalledTimes(1)

        // the lock dies on screen: the tap re-quotes and signs nothing
        await act(async () => {
            await jest.advanceTimersByTimeAsync(2_000)
        })
        fireEvent.click(withdrawButton())
        await flush()
        view.rerender(<MantecaBankWithdrawFlow searchParams={searchParams} />)
        await flush()
        expect(mockSignSpend).not.toHaveBeenCalled()
        expect(mockInitiateWithdraw).toHaveBeenCalledTimes(2)
        expect(mockPrepareCallsUserOp).toHaveBeenCalledTimes(2)

        fireEvent.click(withdrawButton())
        await flush()

        expect(mockSignSpend).toHaveBeenCalledTimes(1)
        expect(signed(0)).toMatchObject({
            requiredUsdcAmount: 50_000_000n,
            recipient: DEPOSIT,
            preparedSmartSpend: null,
        })
        expect(mockWithdrawWithSignedTx.mock.calls[0][0]).toMatchObject({ priceLockCode: 'lock-2' })
    })

    it('a recovery re-sign does not reuse the first op', async () => {
        // the first submit moved nothing; the recovery re-signs through the flow's own re-sign
        mockWithdrawWithSignedTx.mockRejectedValueOnce(new Error('controller changed'))
        mockRecoverSignedSpend.mockImplementation((_failure: unknown, _artifact: unknown, resign: () => unknown) =>
            resign()
        )
        await openReview()
        await flush()

        fireEvent.click(withdrawButton())
        await flush()

        expect(mockSignSpend).toHaveBeenCalledTimes(2)
        expect(signed(0)).toMatchObject({ preparedSmartSpend: { ...PREPARED, lockCode: 'lock-1' } })
        expect(signed(1)).toMatchObject({
            requiredUsdcAmount: 50_000_000n,
            recipient: DEPOSIT,
            suppressCooldownEvent: true,
            preparedSmartSpend: null,
        })
        expect(mockWithdrawWithSignedTx).toHaveBeenCalledTimes(2)
        expect(mockPrepareCallsUserOp).toHaveBeenCalledTimes(1)
    })

    it('validates against locked quote on review, and clears stale priceLock when returning to amount (R2-F31)', async () => {
        mockInitiateWithdraw.mockResolvedValueOnce({
            data: { ...LOCK, usdAmount: '55.50', fiatAmount: '61050', price: '1100', depositAddress: DEPOSIT },
        })
        const view = await openReview()
        await flush()

        // On review step, useLimitsValidation receives the locked quote values
        expect(mockUseLimitsValidation).toHaveBeenLastCalledWith(
            expect.objectContaining({
                amount: '55.50',
                localAmount: '61050',
                exchangeRate: 1100,
            })
        )

        // Browser back to amount step drops the stale lock and validates against live indicative values
        mockStepper.step = 'amount'
        view.rerender(<MantecaBankWithdrawFlow searchParams={searchParams} />)
        await flush()

        expect(mockUseLimitsValidation).toHaveBeenLastCalledWith(
            expect.objectContaining({
                amount: '50.00',
                localAmount: '50000.00',
                exchangeRate: 1000,
            })
        )
    })
})
