// the amount step's add-money action (TASK-25467) reads the add-money readiness; its own tests cover it
jest.mock('@/features/add-money/useAddMoneyReadiness', () => ({
    useAddMoneyReadiness: () => ({ isLoading: true, residenceIso2s: [], ready: {}, topUpGates: {} }),
}))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: { user: { userId: 'legacy-user' } } }) }))
/**
 * Manteca withdraw — submit-time balance/limits gates (Chip review round 5).
 *
 * The page re-checks the async balance/limits gates at the two money
 * boundaries: before locking a price (handleBankDetailsSubmit) and right
 * before signing/submitting (handleWithdraw). A gate that flips to blocking
 * while the user sits on review must bounce back to the amount step WITHOUT
 * calling signSpend / mantecaApi.withdrawWithSignedTx; with all gates clear
 * the withdraw call fires once with the locked priceLockCode + usdAmount.
 *
 * Strategy (same as crypto-withdraw-confirm.test.tsx): mock every hook and
 * UI component at the module level, drive the real page component. The flow
 * reaches review through the REAL useMantecaAmountSeed (?amount= hand-off)
 * and the real price-lock handler (mantecaApi.initiateWithdraw mocked).
 */
import React from 'react'
import { render as rtlRender, screen, fireEvent, waitFor, act, within } from '@testing-library/react'
import { registerSpendArtifactMeta, SpendRecoveryQuoteReviewError } from '@/hooks/wallet/signSpendRetry'
import { MANTECA_DEPOSIT_ADDRESS } from '@/constants/manteca.consts'
import { API_ERROR_CODES, ApiError } from '@/services/api-error'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'

// ---------- module-level mocks ----------

const mockRouterReplace = jest.fn()
const searchParamsMap: Record<string, string> = {
    country: 'argentina',
    destination: '0000003100010000000001',
}
jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: mockRouterReplace, prefetch: jest.fn() }),
    useSearchParams: () => ({ get: (k: string) => searchParamsMap[k] ?? null }),
    usePathname: () => '/withdraw/manteca',
}))

jest.mock('next-intl', () => ({
    useTranslations: (ns: string) => (key: string, values?: { country: string }) => {
        const messages = jest.requireActual('@/i18n/app/messages/en.json')
        if (ns === 'withdraw' && key === 'errors.completeAccountSetup')
            return messages.withdraw.errors.completeAccountSetup
        if (ns === 'errors' && ['mantecaAccountRejected', 'completeAccountSetup'].includes(key)) {
            return messages.errors[key]
        }
        if (ns === 'errors' && key === 'mantecaAccountRejectedForCountry')
            return messages.errors[key].replace('{country}', values?.country ?? '')
        if (ns === 'common' && key === 'contactSupport') return messages.common.contactSupport
        return `${ns}.${key}`
    },
    useLocale: () => 'en',
}))

const mockPosthogCapture = jest.fn()
jest.mock('posthog-js', () => ({
    __esModule: true,
    default: { capture: (...args: unknown[]) => mockPosthogCapture(...args), init: jest.fn() },
}))

jest.mock('@sentry/nextjs', () => ({
    captureMessage: jest.fn(),
    captureException: jest.fn(),
}))

jest.mock('@/constants/zerodev.consts', () => ({
    PEANUT_WALLET_CHAIN: { id: 42161 },
    PEANUT_WALLET_TOKEN_DECIMALS: 6,
}))

jest.mock('@/constants/analytics.consts', () => ({
    ANALYTICS_EVENTS: {
        WITHDRAW_CONFIRMED: 'withdraw_confirmed',
        WITHDRAW_COMPLETED: 'withdraw_completed',
        WITHDRAW_FAILED: 'withdraw_failed',
    },
}))

// ---------- UI component stubs ----------

jest.mock('@/components/0_Bruddle/Button', () => ({
    Button: (props: { onClick?: () => void; disabled?: boolean; children?: React.ReactNode }) => (
        <button onClick={props.onClick} disabled={props.disabled}>
            {props.children}
        </button>
    ),
}))
jest.mock('@/components/0_Bruddle/Card', () => ({
    Card: (props: { children?: React.ReactNode }) => <div>{props.children}</div>,
}))
jest.mock('@/components/0_Bruddle/IconBubble', () => ({ IconBubble: () => null }))
jest.mock('@/components/0_Bruddle/Callout', () => ({
    Callout: (props: { children?: React.ReactNode; ctas?: Array<{ label: React.ReactNode; onClick: () => void }> }) => (
        <div role="alert">
            {props.children}
            {props.ctas?.map((cta, index) => (
                <button key={index} onClick={cta.onClick}>
                    {cta.label}
                </button>
            ))}
        </div>
    ),
}))
jest.mock('@/components/0_Bruddle/LinkButton', () => ({
    LinkButton: (props: { onClick?: () => void; children?: React.ReactNode }) => (
        <button onClick={props.onClick}>{props.children}</button>
    ),
}))
jest.mock('@/components/0_Bruddle/BaseSelect', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/NavHeader', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/Icons/Icon', () => ({ Icon: () => null }))
jest.mock('@/components/Global/Loading', () => ({ __esModule: true, default: () => <div data-testid="loading" /> }))
jest.mock('@/components/Global/RateUnavailable/RateGateScreen', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/SoundPlayer', () => ({ SoundPlayer: () => null }))
jest.mock('@/components/Global/ValidatedInput', () => ({
    __esModule: true,
    default: (props: {
        value: string
        onUpdate: (u: { value: string; isValid: boolean; isChanging: boolean }) => void
    }) => (
        <input
            data-testid="destination-input"
            value={props.value}
            onChange={(e) => props.onUpdate({ value: e.target.value, isValid: true, isChanging: false })}
        />
    ),
}))
// The buttons stand in for what the real field reports: a typed local amount,
// a USD toggle, a balance fill. Only the exact-amount cases press them.
jest.mock('@/components/Global/AmountInput', () => ({
    __esModule: true,
    default: (props: {
        walletBalance?: string
        balanceFillAmount?: number
        setPrimaryAmount: (v: string) => void
        setSecondaryAmount?: (v: string) => void
        setCurrentDenomination?: (symbol: string) => void
        onBalanceFilled?: (v: string) => void
        onAmountTyped?: (denomination: string) => void
        initialAmount?: string
    }) => (
        <div
            data-testid="amount-input"
            data-wallet-balance={props.walletBalance}
            data-balance-fill={props.balanceFillAmount}
        >
            <button
                onClick={() => {
                    props.onAmountTyped?.('ARS')
                    props.setPrimaryAmount('20000')
                    props.setSecondaryAmount?.('13.33')
                }}
            >
                type-ars
            </button>
            <button
                onClick={() => {
                    // the user clears the seeded amount and types the same digits again
                    props.onAmountTyped?.('ARS')
                    props.setPrimaryAmount(props.initialAmount ?? '')
                }}
            >
                retype-same
            </button>
            <button
                onClick={() => {
                    // a lower local amount whose USD estimate rounds the same
                    props.onAmountTyped?.('ARS')
                    props.setPrimaryAmount('19996')
                    props.setSecondaryAmount?.('13.33')
                }}
            >
                type-ars-lower
            </button>
            <button
                onClick={() => {
                    props.setCurrentDenomination?.('USD')
                    props.onAmountTyped?.('USD')
                    props.setPrimaryAmount('30000')
                    props.setSecondaryAmount?.('20')
                }}
            >
                type-usd
            </button>
            <button
                onClick={() => {
                    // the toggle only switches what the field shows; nothing is typed
                    props.setCurrentDenomination?.('ARS')
                }}
            >
                show-local
            </button>
            <button onClick={() => props.setCurrentDenomination?.('USD')}>show-usd</button>
            <button
                onClick={() => {
                    props.onBalanceFilled?.('150000')
                    props.setPrimaryAmount('150000')
                    props.setSecondaryAmount?.('100')
                }}
            >
                fill-balance
            </button>
        </div>
    ),
}))
jest.mock('@/components/Payment/PaymentInfoRow', () => ({ PaymentInfoRow: () => null }))
jest.mock('@/components/Common/PointsCard', () => ({ __esModule: true, default: () => null }))
jest.mock('@/features/limits/components/LimitsWarningCard', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Kyc/SumsubKycModals', () => ({
    SumsubKycModals: ({ flow }: { flow: { isModalOpen: boolean; showWrapper: boolean } }) => (
        <>
            {flow.isModalOpen && <div role="dialog" aria-label="Verification in progress" />}
            {flow.showWrapper && <div data-testid="verification-sdk" />}
        </>
    ),
}))
let mockKycModal: {
    visible: boolean
    variant?: string
    reasonCode?: string
    error?: string | null
    onVerify: () => Promise<unknown>
} | null = null
jest.mock('@/components/Kyc/InitiateKycModal', () => ({
    InitiateKycModal: (props: NonNullable<typeof mockKycModal>) => {
        mockKycModal = props
        return props.visible ? (
            <div role="dialog" aria-label="Identity verification">
                {props.error && <div role="alert">{props.error}</div>}
                <button onClick={() => void props.onVerify()}>Start verification</button>
            </div>
        ) : null
    },
}))
jest.mock('@/components/Kyc/SumsubKycWrapper', () => ({
    SumsubKycWrapper: ({ visible }: { visible: boolean }) => {
        const { useKycControl } = jest.requireActual('@/features/paperwork-verification/analytics')
        const { track } = useKycControl('manteca-rfi', 'kyc_legacy')
        return visible ? <button onClick={() => track('help', 'open')}>RFI help</button> : null
    },
}))
jest.mock('@/components/Global/Banner/MantecaTransfersMaintenanceView', () => ({
    MantecaTransfersMaintenanceView: () => <div data-testid="maintenance" />,
}))
// the Brazil pause reads the signed-in user; it is off here (amount-guard covers it)
jest.mock('@/features/pix/usePixPayBlock', () => ({ usePixPayBlock: () => null }))
jest.mock('@/features/withdraw/views/PixKeySendView', () => ({ __esModule: true, default: () => null }))
jest.mock('next/image', () => ({
    __esModule: true,
    default: (props: { src: string; alt?: string }) => <img src={props.src} alt={props.alt ?? ''} />,
}))

// ---------- hook mocks ----------

let mockBalance: bigint | undefined = 100n * 10n ** 6n // 100 USDC
jest.mock('@/hooks/wallet/useWallet', () => ({
    useWallet: () => ({
        spendableBalance: mockBalance,
        formattedSpendableBalance: '$100.00',
        spendableBalanceDecimal: mockBalance === undefined ? undefined : Number(mockBalance) / 1e6,
    }),
}))

const mockSignSpend = jest.fn()
jest.mock('@/hooks/wallet/useSignSpendBundle', () => ({
    useSignSpendBundle: () => ({ signSpend: mockSignSpend }),
}))
jest.mock('@/hooks/wallet/useSmartSpendPreparation', () => ({
    useSmartSpendPreparation: () => ({ takePreparedSmartSpend: () => null }),
}))
jest.mock('@/hooks/wallet/useStaleSessionGuard', () => ({
    useStaleSessionGuard: () => jest.fn(),
}))
// Stubbed to keep the heavy real module (balance query, viem client) out of
// this page test; it has to expose what the page tree actually calls.
jest.mock('@/hooks/wallet/spendPreflight', () => {
    class SessionKeyGrantRequiredError extends Error {
        constructor(readonly cause?: { kind?: string }) {
            super('Session-key grant required')
            this.name = 'SessionKeyGrantRequiredError'
        }
    }
    class RainControllerCheckError extends Error {}
    const WEBAUTHN_NAMES = ['NotAllowedError', 'NotReadableError', 'InvalidStateError', 'NotSupportedError']
    return {
        SessionKeyGrantRequiredError,
        RainControllerCheckError,
        isUserCancellation: (error: unknown) =>
            error instanceof SessionKeyGrantRequiredError
                ? error.cause?.kind === 'user-cancelled'
                : error instanceof Error && WEBAUTHN_NAMES.includes(error.name),
        sameAddress: (a: string | undefined, b: string | undefined) =>
            !!a && !!b && a.toLowerCase() === b.toLowerCase(),
    }
})
jest.mock('@/hooks/useRainCardOverview', () => ({
    useRainCardOverview: () => ({ overview: null }),
}))
jest.mock('@/context/loadingStates.context', () => {
    const ReactActual = jest.requireActual('react')
    return {
        loadingStateContext: ReactActual.createContext({
            isLoading: false,
            loadingState: 'Idle',
            setLoadingState: jest.fn(),
        }),
    }
})
const mockOpenSupportWithMessage = jest.fn()
jest.mock('@/context/ModalsContext', () => ({
    useModalsContext: () => ({ setIsSupportModalOpen: jest.fn(), openSupportWithMessage: mockOpenSupportWithMessage }),
}))
jest.mock('@/hooks/useCapabilities', () => ({
    useCapabilities: () => ({ rails: [], nextActions: undefined, capabilities: { routes: [] } }),
}))
let mockMantecaRejection: unknown = { state: 'none', userMessage: null }
jest.mock('@/utils/provider-rejection.utils', () => ({
    deriveProviderRejection: () => mockMantecaRejection,
}))
const sumsubFlowStub = {
    isLoading: false,
    error: null as string | null,
    showWrapper: false,
    isModalOpen: false,
    accessToken: null,
    handleRestartIdentity: jest.fn(),
    handleFixableRejection: jest.fn(),
    handleInitiateKyc: jest.fn(),
    handleSelfHealResubmit: jest.fn(),
    handleClose: jest.fn(),
    handleSdkComplete: jest.fn(),
    refreshToken: jest.fn(),
}
jest.mock('@/hooks/useMultiPhaseKycFlow', () => ({
    useMultiPhaseKycFlow: () => sumsubFlowStub,
}))
let mockLimitIncreaseOpen = false
jest.mock('@/hooks/useSumsubActionFlow', () => ({
    useSumsubActionFlow: () => ({
        showWrapper: mockLimitIncreaseOpen,
        accessToken: null,
        isLoading: false,
        handleInitiate: jest.fn(),
        handleClose: jest.fn(),
        handleSdkComplete: jest.fn(),
        refreshToken: jest.fn(),
    }),
}))
jest.mock('@/app/actions/increase-limits', () => ({
    initiateIncreaseLimits: jest.fn(),
}))
jest.mock('@/hooks/wallet/usePendingTransactions', () => ({
    usePendingTransactions: () => ({ hasPendingTransactions: false }),
}))
jest.mock('@/hooks/usePointsConfetti', () => ({ usePointsConfetti: () => {} }))
jest.mock('@/hooks/usePointsCalculation', () => ({
    usePointsCalculation: () => ({ pointsData: null, pointsDivRef: { current: null } }),
}))
// mutable limits verdict — the gate under test
const mockLimitsValidation = {
    isBlocking: false,
    isLoading: false,
    isWarning: false,
    message: null as string | null,
    remainingLimit: null,
    totalLimit: null,
    daysUntilReset: null,
    currency: 'ARS',
    limitCurrency: null,
    // the verdict on a price lock, before the review opens
    validateAmount: () => ({ isBlocking: false }),
}
jest.mock('@/features/limits/hooks/useLimitsValidation', () => ({
    useLimitsValidation: () => mockLimitsValidation,
}))
jest.mock('@/features/limits/utils', () => ({
    overLimitAction: jest.requireActual('@/features/limits/utils').overLimitAction,
    getLimitsWarningCardProps: () => null,
    isBrUserEligibleForLimitIncrease: () => false,
}))
jest.mock('@/hooks/useLimits', () => ({
    useLimits: () => ({ mantecaLimits: null, refetch: jest.fn() }),
}))
let mockVerifiedForCountry = true
jest.mock('@/hooks/useIdentityVerification', () => ({ useIdentityVerification: () => ({}) }))
jest.mock('@/hooks/useVerification', () => ({
    useVerification: () => ({ identityVerified: true, canUse: () => mockVerifiedForCountry }),
}))
jest.mock('@/hooks/useCurrency', () => ({
    useCurrency: () => ({
        code: 'ARS',
        price: { sell: 1500, buy: 1490 },
        isLoading: false,
        refetch: jest.fn(),
    }),
}))
const mockInitiateWithdraw = jest.fn()
const mockWithdrawWithSignedTx = jest.fn()
jest.mock('@/services/manteca', () => ({
    mantecaApi: {
        initiateWithdraw: (...args: unknown[]) => mockInitiateWithdraw(...args),
        withdrawWithSignedTx: (...args: unknown[]) => mockWithdrawWithSignedTx(...args),
    },
}))
jest.mock('@/utils/friendly-error.utils', () => ({
    friendlyError: (error: unknown) => {
        const code = error instanceof Error && (error as Error & { code?: string }).code
        if (code === 'MANTECA_ACCOUNT_REJECTED') return { kind: 'code', code: 'mantecaAccountRejected' }
        if (code === 'MANTECA_KYC_REQUIRED') return { kind: 'code', code: 'completeAccountSetup' }
        return { kind: 'text' }
    },
}))
jest.mock('@/hooks/useFriendlyError', () => ({
    useFriendlyError: () => (err: unknown) =>
        err instanceof Error && (err as Error & { code?: string }).code === 'MANTECA_ACCOUNT_REJECTED'
            ? jest.requireActual('@/i18n/app/messages/en.json').errors.mantecaAccountRejected
            : err instanceof Error && (err as Error & { code?: string }).code === 'MANTECA_KYC_REQUIRED'
              ? jest.requireActual('@/i18n/app/messages/en.json').errors.completeAccountSetup
              : err instanceof Error
                ? err.message
                : String(err),
}))
jest.mock('@/utils/network-triage', () => ({
    captureNetworkTriagedFailure: jest.fn(),
    isNetworkLayerFailure: () => false,
}))
jest.mock('@/utils/sentry-critical-flow', () => ({
    criticalFlowTags: () => ({}),
}))
jest.mock('@/utils/native-routes', () => ({
    withdrawCountryUrl: (country: string) => `/withdraw/${country}`,
}))
// the no-history Back fallback each render asks for
const mockSafeBackFallbacks: string[] = []
jest.mock('@/hooks/useSafeBack', () => ({
    useSafeBack: (fallbackUrl: string) => {
        mockSafeBackFallbacks.push(fallbackUrl)
        return jest.fn()
    },
    useReturnTo: () => jest.fn(),
}))
jest.mock('@/constants/countryCurrencyMapping', () => ({
    getFlagUrl: () => '/flag.png',
}))
jest.mock('@/i18n/app/loading-states', () => ({
    loadingStateKey: (s: string) => s,
}))
jest.mock('@tanstack/react-query', () => ({
    useQueryClient: () => ({ invalidateQueries: jest.fn() }),
}))

// Only what the controller-recovery path reads: the cache repair and the
// controller comparison that authorises a replacement.
const mockRefreshControllerAddress = jest.fn()
jest.mock('@/services/rain', () => ({
    rainApi: {
        refreshControllerAddress: (...args: unknown[]) => mockRefreshControllerAddress(...args),
        cancelPreparation: jest.fn(),
    },
    RainCooldownError: class RainCooldownError extends Error {
        readonly retryAfterSec: number | null
        constructor(message: string, retryAfterSec: number | null) {
            super(message)
            this.name = 'RainCooldownError'
            this.retryAfterSec = retryAfterSec
        }
    },
    RAIN_STALE_APPROVAL_EVENT: 'rain:stale-card-approval',
}))

// URL stepper: mutable step, like crypto-withdraw-confirm.test.tsx
const mockStepperGoTo = jest.fn()
const mockStepper = {
    step: 'amount' as string,
    goTo: mockStepperGoTo,
    back: jest.fn(),
    reset: jest.fn(),
    isFirst: false,
}
jest.mock('@/hooks/useFlowStepper', () => ({
    useFlowStepper: () => mockStepper,
}))

let mockUrlAmount = '50'
jest.mock('@/features/withdraw/useWithdrawAmount', () => ({
    useWithdrawAmount: () => [mockUrlAmount, jest.fn()],
}))
jest.mock('@/features/verification/verificationDrawerParams', () => ({
    useVerificationDrawer: () => ({ openLimitIncrease: jest.fn() }),
}))

import MantecaWithdrawFlow from '../page'

// ---------- helpers ----------

const PRICE_LOCK = { priceLockCode: 'lock-1', usdAmount: '50.00', fiatAmount: '75000.00' }

const render = (ui: React.ReactElement) => rtlRender(ui)

/** Destination confirmation precedes amount entry and the price lock. */
const reachReview = async (lock: Record<string, unknown> = PRICE_LOCK) => {
    mockInitiateWithdraw.mockResolvedValue({ data: lock })
    mockStepper.step = 'bank-details'
    const view = render(<MantecaWithdrawFlow />)
    fireEvent.change(screen.getByTestId('destination-input'), { target: { value: '0000003100010000000009' } })
    fireEvent.click(screen.getByText('common.continue'))
    expect(mockInitiateWithdraw).not.toHaveBeenCalled()
    expect(mockStepperGoTo).toHaveBeenCalledWith('amount')
    mockStepper.step = 'amount'
    view.rerender(<MantecaWithdrawFlow />)
    fireEvent.click(screen.getByText('common.continue'))
    // the price locked and the flow asked for review
    await waitFor(() => expect(mockInitiateWithdraw).toHaveBeenCalledWith({ amount: '50.00', currency: 'ARS' }))
    await waitFor(() => expect(mockStepperGoTo).toHaveBeenCalledWith('review'))

    mockStepper.step = 'review'
    view.rerender(<MantecaWithdrawFlow />)
    return view
}

const clickConfirm = () => fireEvent.click(screen.getByText('navigation.withdraw'))

beforeEach(() => {
    jest.clearAllMocks()
    mockLimitIncreaseOpen = false
    mockBalance = 100n * 10n ** 6n
    mockUrlAmount = '50'
    mockStepper.step = 'amount'
    Object.assign(mockLimitsValidation, { isBlocking: false, isLoading: false })
    mockVerifiedForCountry = true
    mockMantecaRejection = { state: 'none', userMessage: null }
    mockKycModal = null
    sumsubFlowStub.error = null
    sumsubFlowStub.isModalOpen = false
    sumsubFlowStub.showWrapper = false
    sumsubFlowStub.handleInitiateKyc.mockReset().mockResolvedValue(true)
    sumsubFlowStub.handleRestartIdentity.mockReset().mockResolvedValue(true)
    sumsubFlowStub.handleFixableRejection.mockReset().mockResolvedValue(true)
})

describe('Manteca withdraw KYC start failure recovery', () => {
    test.each([
        ['ordinary onboarding', { state: 'none' }, 'handleInitiateKyc'],
        [
            'identity restart',
            { state: 'restart-identity', provider: 'MANTECA', reasonCode: 'id_expired' },
            'handleRestartIdentity',
        ],
        [
            'fixable provider rejection',
            { state: 'fixable', reasonCode: 'source_of_funds', actionKey: 'sumsub:source_of_funds' },
            'handleFixableRejection',
        ],
    ] as const)('%s keeps its drawer open with the start error', async (_label, rejection, action) => {
        mockVerifiedForCountry = false
        mockMantecaRejection = rejection
        const startError = 'Verification could not start. Please try again.'
        sumsubFlowStub[action].mockImplementation(async () => {
            sumsubFlowStub.error = startError
            return false
        })
        mockStepper.step = 'bank-details'
        const view = render(<MantecaWithdrawFlow />)
        fireEvent.change(screen.getByTestId('destination-input'), { target: { value: '0000003100010000000009' } })
        fireEvent.click(screen.getByText('common.continue'))
        mockStepper.step = 'amount'
        view.rerender(<MantecaWithdrawFlow />)
        fireEvent.click(screen.getByText('common.continue'))
        await waitFor(() => expect(screen.getByRole('dialog', { name: 'Identity verification' })).toBeVisible())

        await act(async () => {
            await mockKycModal!.onVerify()
        })
        view.rerender(<MantecaWithdrawFlow />)

        expect(sumsubFlowStub[action]).toHaveBeenCalledTimes(1)
        const dialog = screen.getByRole('dialog', { name: 'Identity verification' })
        expect(dialog).toBeVisible()
        expect(within(dialog).getByRole('alert')).toHaveTextContent(startError)
        expect(screen.queryByRole('dialog', { name: 'Verification in progress' })).not.toBeInTheDocument()
        expect(screen.queryByTestId('verification-sdk')).not.toBeInTheDocument()
        expect(mockInitiateWithdraw).not.toHaveBeenCalled()
        expect(mockSignSpend).not.toHaveBeenCalled()
    })

    test.each([
        [
            'identity restart',
            { state: 'restart-identity', provider: 'MANTECA', reasonCode: 'id_expired' },
            'handleRestartIdentity',
        ],
        [
            'fixable provider rejection',
            {
                state: 'fixable',
                reasonCode: 'source_of_funds',
                actionKey: 'sumsub:source_of_funds',
                userMessage: 'We need information about your source of funds.',
            },
            'handleFixableRejection',
        ],
    ] as const)(
        '%s closes only after SDK start succeeds and stays closed after SDK closure',
        async (_label, rejection, action) => {
            mockVerifiedForCountry = false
            mockMantecaRejection = rejection
            let finishStart!: (success: boolean) => void
            sumsubFlowStub[action].mockImplementation(
                () =>
                    new Promise<boolean>((resolve) => {
                        finishStart = resolve
                    })
            )
            mockStepper.step = 'bank-details'
            const view = render(<MantecaWithdrawFlow />)
            fireEvent.change(screen.getByTestId('destination-input'), { target: { value: '0000003100010000000009' } })
            fireEvent.click(screen.getByText('common.continue'))
            mockStepper.step = 'amount'
            view.rerender(<MantecaWithdrawFlow />)
            fireEvent.click(screen.getByText('common.continue'))
            await waitFor(() => expect(screen.getByRole('dialog', { name: 'Identity verification' })).toBeVisible())
            expect(screen.getByRole('dialog', { name: 'Identity verification' })).toBeVisible()
            let verification!: Promise<unknown>
            act(() => {
                verification = mockKycModal!.onVerify()
            })
            expect(screen.getByRole('dialog', { name: 'Identity verification' })).toBeVisible()

            await act(async () => {
                sumsubFlowStub.showWrapper = true
                finishStart(true)
                await verification
            })
            expect(sumsubFlowStub[action]).toHaveBeenCalledTimes(1)
            expect(screen.queryByRole('dialog', { name: 'Identity verification' })).not.toBeInTheDocument()

            sumsubFlowStub.showWrapper = false
            view.rerender(<MantecaWithdrawFlow />)
            expect(screen.queryByRole('dialog', { name: 'Identity verification' })).not.toBeInTheDocument()
        }
    )

    test('waits for ordinary start to succeed before closing its drawer', async () => {
        mockVerifiedForCountry = false
        let finishStart!: (success: boolean) => void
        sumsubFlowStub.handleInitiateKyc.mockImplementation(
            () =>
                new Promise<boolean>((resolve) => {
                    finishStart = resolve
                })
        )
        mockStepper.step = 'bank-details'
        const view = render(<MantecaWithdrawFlow />)
        fireEvent.change(screen.getByTestId('destination-input'), { target: { value: '0000003100010000000009' } })
        fireEvent.click(screen.getByText('common.continue'))
        mockStepper.step = 'amount'
        view.rerender(<MantecaWithdrawFlow />)
        fireEvent.click(screen.getByText('common.continue'))
        await waitFor(() => expect(screen.getByRole('dialog', { name: 'Identity verification' })).toBeVisible())
        let verification!: Promise<unknown>
        act(() => {
            verification = mockKycModal!.onVerify()
        })
        expect(screen.getByRole('dialog', { name: 'Identity verification' })).toBeVisible()

        await act(async () => {
            finishStart(true)
            await verification
        })

        expect(sumsubFlowStub.handleInitiateKyc).toHaveBeenCalledTimes(1)
        expect(screen.queryByRole('dialog', { name: 'Identity verification' })).not.toBeInTheDocument()
    })
})

it('wraps the limit-increase SDK shell in the provider-request flow, without destination or token data', () => {
    mockLimitIncreaseOpen = true
    render(<MantecaWithdrawFlow />)
    fireEvent.click(screen.getByRole('button', { name: 'RFI help' }))
    expect(mockPosthogCapture.mock.calls.filter(([event]) => event === ANALYTICS_EVENTS.CONTROL_USED)).toEqual([
        [
            ANALYTICS_EVENTS.CONTROL_USED,
            { flow: 'kyc_provider_request', screen_id: 'manteca-rfi', control: 'help', action: 'open' },
        ],
    ])
    expect(JSON.stringify(mockPosthogCapture.mock.calls)).not.toContain('0000003100010000000001')
})

// ---------- tests ----------

// Back with no in-app history landed on /withdraw?showAll=true, the full method
// list, and skipped the saved destinations. /withdraw shows them when there are any.
describe('manteca withdraw — Back without history', () => {
    it('falls back to the withdraw entry, not the full method list', () => {
        mockStepper.step = 'bank-details'
        render(<MantecaWithdrawFlow />)

        expect(mockSafeBackFallbacks.at(-1)).toBe('/withdraw')
    })
})

describe('manteca withdraw — submit-time gates (Chip review round 5)', () => {
    const rejected = () =>
        Object.assign(
            new Error('KYC_REQUIRED: Manteca closed this account for deposits and withdrawals in this country'),
            { code: 'MANTECA_ACCOUNT_REJECTED', status: 403 }
        )

    it('a rejected initial quote shows terminal support guidance and makes no signature or second quote', async () => {
        mockInitiateWithdraw.mockResolvedValue({ error: rejected().message, code: 'MANTECA_ACCOUNT_REJECTED' })
        mockStepper.step = 'bank-details'
        const view = render(<MantecaWithdrawFlow />)
        fireEvent.change(screen.getByTestId('destination-input'), { target: { value: '0000003100010000000009' } })
        fireEvent.click(screen.getByText('common.continue'))
        mockStepper.step = 'amount'
        view.rerender(<MantecaWithdrawFlow />)
        fireEvent.click(screen.getByText('common.continue'))

        await waitFor(() =>
            expect(screen.getByText(/You can’t add or withdraw money in Argentina/i)).toBeInTheDocument()
        )
        expect(mockSignSpend).not.toHaveBeenCalled()
        expect(mockWithdrawWithSignedTx).not.toHaveBeenCalled()
        expect(mockInitiateWithdraw).toHaveBeenCalledTimes(1)
        expect(sumsubFlowStub.handleInitiateKyc).not.toHaveBeenCalled()
        fireEvent.click(screen.getByRole('button', { name: /contact support/i }))
        expect(mockOpenSupportWithMessage).toHaveBeenCalled()
    })

    it('a rejected signed submission is terminal and opens support without retry or KYC', async () => {
        mockSignSpend.mockResolvedValue({
            strategy: 'smart-only',
            signedUserOp: { signedUserOp: '0xsigned', chainId: '42161', entryPointAddress: '0xep' },
        })
        mockWithdrawWithSignedTx.mockResolvedValue({ error: rejected().message, code: 'MANTECA_ACCOUNT_REJECTED' })
        await reachReview()
        clickConfirm()

        await waitFor(() =>
            expect(screen.getByText(/You can’t add or withdraw money in Argentina/i)).toBeInTheDocument()
        )
        expect(mockSignSpend).toHaveBeenCalledTimes(1)
        expect(mockWithdrawWithSignedTx).toHaveBeenCalledTimes(1)
        expect(mockInitiateWithdraw).toHaveBeenCalledTimes(1)
        expect(sumsubFlowStub.handleInitiateKyc).not.toHaveBeenCalled()
        fireEvent.click(screen.getByRole('button', { name: /contact support/i }))
        expect(mockOpenSupportWithMessage).toHaveBeenCalled()
    })

    it('a rejected recovery quote is terminal and does not sign or submit again', async () => {
        mockSignSpend.mockRejectedValueOnce(new SpendRecoveryQuoteReviewError(new Error('price lock expired')))
        await reachReview()
        mockInitiateWithdraw.mockResolvedValueOnce({ error: rejected().message, code: 'MANTECA_ACCOUNT_REJECTED' })
        mockInitiateWithdraw.mockClear()

        clickConfirm()

        await waitFor(() => expect(mockInitiateWithdraw).toHaveBeenCalledTimes(1))
        expect(await screen.findByText(/You can’t add or withdraw money in Argentina/i)).toBeInTheDocument()
        expect(mockSignSpend).toHaveBeenCalledTimes(1)
        expect(mockWithdrawWithSignedTx).not.toHaveBeenCalled()
        expect(sumsubFlowStub.handleInitiateKyc).not.toHaveBeenCalled()
    })

    it('MANTECA_KYC_REQUIRED on the initial quote retains account-setup advice', async () => {
        mockInitiateWithdraw.mockResolvedValue({ error: 'MANTECA_KYC_REQUIRED', code: 'MANTECA_KYC_REQUIRED' })
        mockStepper.step = 'bank-details'
        const view = render(<MantecaWithdrawFlow />)
        fireEvent.change(screen.getByTestId('destination-input'), { target: { value: '0000003100010000000009' } })
        fireEvent.click(screen.getByText('common.continue'))
        mockStepper.step = 'amount'
        view.rerender(<MantecaWithdrawFlow />)
        fireEvent.click(screen.getByText('common.continue'))

        await waitFor(() => expect(mockInitiateWithdraw).toHaveBeenCalledTimes(1))
        expect(
            await screen.findByText('Please complete your account setup. Go to Settings to update your profile.')
        ).toBeInTheDocument()
        expect(mockSignSpend).not.toHaveBeenCalled()
        expect(mockWithdrawWithSignedTx).not.toHaveBeenCalled()
        expect(sumsubFlowStub.handleInitiateKyc).not.toHaveBeenCalled()
    })

    it('MANTECA_KYC_REQUIRED on submission retains account-setup advice', async () => {
        mockSignSpend.mockResolvedValue({
            strategy: 'smart-only',
            signedUserOp: { signedUserOp: '0xsigned', chainId: '42161', entryPointAddress: '0xep' },
        })
        mockWithdrawWithSignedTx.mockResolvedValue({ error: 'MANTECA_KYC_REQUIRED', code: 'MANTECA_KYC_REQUIRED' })
        await reachReview()
        clickConfirm()

        expect(
            await screen.findByText('Please complete your account setup. Go to Settings to update your profile.')
        ).toBeInTheDocument()
        expect(mockSignSpend).toHaveBeenCalledTimes(1)
        expect(mockWithdrawWithSignedTx).toHaveBeenCalledTimes(1)
        expect(mockInitiateWithdraw).toHaveBeenCalledTimes(1)
        expect(sumsubFlowStub.handleInitiateKyc).not.toHaveBeenCalled()
    })

    it('all gates clear: the withdraw fires once with the locked price and amount', async () => {
        mockSignSpend.mockResolvedValue({
            strategy: 'smart-only',
            signedUserOp: { signedUserOp: '0xsigned', chainId: '42161', entryPointAddress: '0xep' },
        })
        mockWithdrawWithSignedTx.mockResolvedValue({ data: { ok: true } })

        await reachReview()
        clickConfirm()

        await waitFor(() => expect(mockWithdrawWithSignedTx).toHaveBeenCalledTimes(1))
        expect(mockWithdrawWithSignedTx).toHaveBeenCalledWith(
            expect.objectContaining({ priceLockCode: 'lock-1', amount: '50.00' })
        )
        expect(mockSignSpend).toHaveBeenCalledTimes(1)
    })

    it('limits flip to blocking on review: Confirm bounces to the amount step and moves no money', async () => {
        const view = await reachReview()

        // the async limits verdict flips while the user sits on review
        mockLimitsValidation.isBlocking = true
        view.rerender(<MantecaWithdrawFlow />)
        mockStepperGoTo.mockClear()
        clickConfirm()

        await waitFor(() => expect(mockStepperGoTo).toHaveBeenCalledWith('amount'))
        expect(mockSignSpend).not.toHaveBeenCalled()
        expect(mockWithdrawWithSignedTx).not.toHaveBeenCalled()
    })

    it('balance becomes undefined on review (refetch gap): Confirm bounces and moves no money', async () => {
        const view = await reachReview()

        mockBalance = undefined
        view.rerender(<MantecaWithdrawFlow />)
        mockStepperGoTo.mockClear()
        clickConfirm()

        await waitFor(() => expect(mockStepperGoTo).toHaveBeenCalledWith('amount'))
        expect(mockSignSpend).not.toHaveBeenCalled()
        expect(mockWithdrawWithSignedTx).not.toHaveBeenCalled()
    })

    it('balance drops below the amount on review: Confirm bounces synchronously and moves no money', async () => {
        const view = await reachReview()

        // the live balance drops under the $50 amount while the user sits on
        // review — the gate must ask the LIVE balance, not the effect-lagged
        // message state (Chip round 6)
        mockBalance = 10n * 10n ** 6n
        view.rerender(<MantecaWithdrawFlow />)
        mockStepperGoTo.mockClear()
        clickConfirm()

        await waitFor(() => expect(mockStepperGoTo).toHaveBeenCalledWith('amount'))
        expect(mockSignSpend).not.toHaveBeenCalled()
        expect(mockWithdrawWithSignedTx).not.toHaveBeenCalled()
    })

    /*
     * The offramp twin of the QR replacement case: the backend's definitive
     * no-effect rejection created no Manteca order, so the SAME payment is
     * re-signed and re-submitted under the SAME price lock — same money, same
     * bank destination — with only the preparation/artifact fresh. No quote is
     * re-minted and the user is asked for nothing.
     */
    it('a definitive no-effect rejection replays once under the SAME price lock with a fresh artifact', async () => {
        const OLD_COORD = `0x${'a'.repeat(40)}`
        const NEW_COORD = `0x${'b'.repeat(40)}`
        const mixedArtifact = (prep: string, coordinatorAddress: string) =>
            registerSpendArtifactMeta(
                {
                    strategy: 'mixed' as const,
                    rainPreparationId: prep,
                    signedUserOp: { signedUserOp: '0xsigned', chainId: '42161', entryPointAddress: '0xep' },
                },
                { coordinatorAddress, mixedSpendContract: 'broadcast-first-revert-v1' }
            )
        mockSignSpend
            .mockResolvedValueOnce(mixedArtifact('prep-1', OLD_COORD))
            .mockResolvedValueOnce(mixedArtifact('prep-2', NEW_COORD))
        mockRefreshControllerAddress.mockResolvedValue({ coordinatorAddress: NEW_COORD, changed: true })
        mockWithdrawWithSignedTx
            .mockResolvedValueOnce({ error: 'Failed to broadcast UserOp', code: 'USER_OP_REVERTED' })
            .mockResolvedValueOnce({ transactionHash: '0xhash' })

        await reachReview()
        mockInitiateWithdraw.mockClear()
        clickConfirm()

        await waitFor(() => expect(mockWithdrawWithSignedTx).toHaveBeenCalledTimes(2))
        const firstBody = mockWithdrawWithSignedTx.mock.calls[0][0]
        const secondBody = mockWithdrawWithSignedTx.mock.calls[1][0]
        expect(firstBody).toMatchObject({
            priceLockCode: 'lock-1',
            amount: '50.00',
            destinationAddress: '0000003100010000000009',
            currency: 'ARS',
        })
        // Same quote and same payout instruction on both submissions.
        expect(secondBody.priceLockCode).toBe(firstBody.priceLockCode)
        expect(secondBody.amount).toBe(firstBody.amount)
        expect(secondBody.destinationAddress).toBe(firstBody.destinationAddress)
        expect(firstBody.bankCode).toBeUndefined()
        expect(secondBody.bankCode).toBeUndefined()
        expect(firstBody.accountType).toBeUndefined()
        expect(secondBody.accountType).toBeUndefined()
        expect(secondBody.currency).toBe(firstBody.currency)
        // Fresh replacement artifact.
        expect(firstBody.rainPreparationId).toBe('prep-1')
        expect(secondBody.rainPreparationId).toBe('prep-2')
        // Re-signed for the same money and recipient — and no new quote.
        expect(mockSignSpend).toHaveBeenCalledTimes(2)
        expect(mockSignSpend.mock.calls[0][0]).toMatchObject({
            requiredUsdcAmount: 50_000_000n,
            recipient: MANTECA_DEPOSIT_ADDRESS,
            kind: 'FIAT_OFFRAMP',
        })
        expect(mockSignSpend.mock.calls[1][0].requiredUsdcAmount).toBe(
            mockSignSpend.mock.calls[0][0].requiredUsdcAmount
        )
        expect(mockSignSpend.mock.calls[1][0].recipient).toBe(mockSignSpend.mock.calls[0][0].recipient)
        expect(mockInitiateWithdraw).not.toHaveBeenCalled()
        expect(mockStepperGoTo).not.toHaveBeenCalledWith('failure')
    }, 20_000)

    /*
     * Controller-rotation quote handoff: nothing was ordered or broadcast, so
     * the SAME payment stays on review — Rain's cooldown is waited out first,
     * then the quote is re-locked for the SAME USD amount and the user must
     * confirm again. No submission happens under terms they did not see.
     */
    it('a quote-review handoff waits, re-locks the same amount, and cannot be re-entered meanwhile', async () => {
        jest.useFakeTimers({ advanceTimers: true })
        mockSignSpend.mockRejectedValueOnce(new SpendRecoveryQuoteReviewError(new Error('cooling down'), 2))
        await reachReview()
        mockInitiateWithdraw.mockClear()
        // reachReview itself passes through the amount step (destination first).
        mockStepperGoTo.mockClear()

        clickConfirm()
        await waitFor(() => expect(mockSignSpend).toHaveBeenCalledTimes(1))

        // Inside the cooldown: no new quote yet, and a second tap re-enters
        // nothing — no signature, no submission.
        expect(mockInitiateWithdraw).not.toHaveBeenCalled()
        clickConfirm()
        expect(mockSignSpend).toHaveBeenCalledTimes(1)
        expect(mockWithdrawWithSignedTx).not.toHaveBeenCalled()

        await act(async () => {
            await jest.advanceTimersByTimeAsync(3_100)
        })
        // Re-locked for the SAME USD amount; the review step never bounced.
        await waitFor(() => expect(mockInitiateWithdraw).toHaveBeenCalledWith({ amount: '50.00', currency: 'ARS' }))
        expect(mockWithdrawWithSignedTx).not.toHaveBeenCalled()
        expect(mockStepperGoTo).not.toHaveBeenCalledWith('amount')
        jest.useRealTimers()
    }, 20_000)

    it('a failed re-lock leaves review usable: the next tap re-quotes only, the one after pays', async () => {
        mockSignSpend.mockRejectedValueOnce(new SpendRecoveryQuoteReviewError(new Error('cooling down')))
        mockSignSpend.mockResolvedValue({
            strategy: 'smart-only',
            signedUserOp: { signedUserOp: '0xsigned', chainId: '42161', entryPointAddress: '0xep' },
        })
        await reachReview()
        mockInitiateWithdraw.mockClear()
        mockInitiateWithdraw.mockResolvedValueOnce({ error: 'provider down' })

        // Tap 1: the handoff re-quotes, and the re-quote fails.
        clickConfirm()
        await waitFor(() => expect(mockInitiateWithdraw).toHaveBeenCalledTimes(1))
        expect(mockWithdrawWithSignedTx).not.toHaveBeenCalled()

        // Tap 2: quote ONLY — never a signature against the dead lock.
        mockInitiateWithdraw.mockResolvedValueOnce({
            data: { priceLockCode: 'lock-2', usdAmount: '50.00', fiatAmount: '76000.00' },
        })
        clickConfirm()
        await waitFor(() => expect(mockInitiateWithdraw).toHaveBeenCalledTimes(2))
        expect(mockSignSpend).toHaveBeenCalledTimes(1)
        expect(mockWithdrawWithSignedTx).not.toHaveBeenCalled()

        // Tap 3 confirms the fresh terms and pays under the NEW lock.
        clickConfirm()
        await waitFor(() => expect(mockWithdrawWithSignedTx).toHaveBeenCalledTimes(1))
        expect(mockWithdrawWithSignedTx).toHaveBeenCalledWith(
            expect.objectContaining({ priceLockCode: 'lock-2', amount: '50.00' })
        )
    }, 20_000)

    it('an expired quote never signs: it re-locks and waits for a new confirmation', async () => {
        // the API measured no time left on the lock
        await reachReview({ ...PRICE_LOCK, expiresInMs: 0 })
        mockInitiateWithdraw.mockClear()

        clickConfirm()

        await waitFor(() => expect(mockInitiateWithdraw).toHaveBeenCalledTimes(1))
        expect(mockSignSpend).not.toHaveBeenCalled()
        expect(mockWithdrawWithSignedTx).not.toHaveBeenCalled()
    }, 20_000)

    // A phone clock a few minutes fast read Manteca's expiresAt as already past
    // and re-quoted on every attempt. The lock's remaining time decides.
    it('a fast device clock does not expire a live quote: it signs', async () => {
        await reachReview({
            ...PRICE_LOCK,
            expiresAt: new Date(Date.now() - 60_000).toISOString(),
            expiresInMs: 120_000,
        })
        mockInitiateWithdraw.mockClear()

        clickConfirm()

        await waitFor(() => expect(mockSignSpend).toHaveBeenCalledTimes(1))
        expect(mockInitiateWithdraw).not.toHaveBeenCalled()
    }, 20_000)

    it('does not lock a price while limits are loading', async () => {
        mockStepper.step = 'bank-details'
        const view = render(<MantecaWithdrawFlow />)
        fireEvent.change(screen.getByTestId('destination-input'), { target: { value: '0000003100010000000009' } })
        fireEvent.click(screen.getByText('common.continue'))
        mockStepper.step = 'amount'
        mockLimitsValidation.isLoading = true
        view.rerender(<MantecaWithdrawFlow />)
        expect(screen.getByText('common.continue')).toBeDisabled()
        expect(mockInitiateWithdraw).not.toHaveBeenCalled()
    })
})

/**
 * The provider refuses for a reason of the user's account (a document it still
 * needs, a bank account it does not accept). The API answers a typed 422
 * PROVIDER_REJECTED before any money moved; the screen shows that instead of
 * "Failed to lock price" or the provider's English prose (TASK-20344).
 */
describe('manteca withdraw — provider refusal', () => {
    it('a refused price lock shows the refusal copy and stays on the amount step', async () => {
        mockStepper.step = 'bank-details'
        const view = render(<MantecaWithdrawFlow />)
        fireEvent.change(screen.getByTestId('destination-input'), { target: { value: '0000003100010000000009' } })
        fireEvent.click(screen.getByText('common.continue'))
        mockStepper.step = 'amount'
        view.rerender(<MantecaWithdrawFlow />)
        mockInitiateWithdraw.mockResolvedValue({
            error: 'Failed to lock price',
            code: API_ERROR_CODES.PROVIDER_REJECTED,
        })

        fireEvent.click(screen.getByText('common.continue'))

        expect(await screen.findByText('errors.providerRejected')).toBeInTheDocument()
        expect(mockStepperGoTo).not.toHaveBeenCalledWith('review')
    })

    it('a refused order shows the refusal copy, not the provider prose', async () => {
        mockSignSpend.mockResolvedValue({
            strategy: 'smart-only',
            signedUserOp: { signedUserOp: '0xsigned', chainId: '42161', entryPointAddress: '0xep' },
        })
        mockWithdrawWithSignedTx.mockResolvedValue({
            error: 'Manteca withdraw failed',
            message: 'User needs extra doc.',
            code: API_ERROR_CODES.PROVIDER_REJECTED,
        })

        await reachReview()
        clickConfirm()

        expect(await screen.findByText('errors.providerRejected')).toBeInTheDocument()
        expect(screen.queryByText('User needs extra doc.')).not.toBeInTheDocument()
        expect(mockWithdrawWithSignedTx).toHaveBeenCalledTimes(1)
    })
})

/**
 * Collateral that covers the withdrawal signs DIRECTLY: the artifact goes to the
 * backend as `kind: 'rainWithdrawal'`. Recovery is the real shared engine; a
 * direct artifact only ever replays after the backend's proven pre-effect
 * RAIN_CONTROLLER_CHANGED — pending, unknown and structured late failures are
 * submitted once and never re-signed.
 */
describe('manteca withdraw — direct collateral artifact', () => {
    const OLD_COORD = `0x${'a'.repeat(40)}`
    const NEW_COORD = `0x${'b'.repeat(40)}`
    // The provider's entity-aware deposit address: the SPEND recipient, never
    // the bank destination typed by the user.
    const PROVIDER_ADDRESS = '0x6E945f8EC93061f5f11Edc5e6Fb4A70BeB514e97'
    const BANK_DESTINATION = '0000003100010000000009'
    const LOCK = { ...PRICE_LOCK, depositAddress: PROVIDER_ADDRESS }

    const directArtifact = (prep: string, coordinatorAddress: string) =>
        registerSpendArtifactMeta(
            {
                strategy: 'collateral-only' as const,
                rainWithdrawal: {
                    preparedCoordinatorAddress: coordinatorAddress,
                    preparationId: prep,
                    amount: '50000000',
                    recipientAddress: PROVIDER_ADDRESS as `0x${string}`,
                    directTransfer: true,
                    adminSalt: `0x${'11'.repeat(32)}`,
                    adminNonce: '1',
                    adminSignature: `0x${'ab'.repeat(65)}`,
                    executorSignature: '0x44',
                    executorSalt: `0x${'22'.repeat(32)}`,
                    expiresAt: 1234567890,
                },
            },
            { coordinatorAddress }
        )

    it('signs once and submits the direct artifact with the provider recipient apart from the bank destination', async () => {
        const artifact = directArtifact('prep-1', OLD_COORD)
        mockSignSpend.mockResolvedValue(artifact)
        mockWithdrawWithSignedTx.mockResolvedValue({ transactionHash: '0xhash' })

        await reachReview(LOCK)
        clickConfirm()

        await waitFor(() => expect(mockWithdrawWithSignedTx).toHaveBeenCalledTimes(1))
        expect(mockSignSpend).toHaveBeenCalledTimes(1)
        expect(mockSignSpend.mock.calls[0][0]).toMatchObject({
            requiredUsdcAmount: 50_000_000n,
            recipient: PROVIDER_ADDRESS,
            kind: 'FIAT_OFFRAMP',
        })
        const body = mockWithdrawWithSignedTx.mock.calls[0][0]
        expect(body).toEqual({
            kind: 'rainWithdrawal',
            priceLockCode: 'lock-1',
            amount: '50.00',
            destinationAddress: BANK_DESTINATION,
            bankCode: undefined,
            accountType: undefined,
            currency: 'ARS',
            signedRainWithdrawal: (artifact as { rainWithdrawal: unknown }).rainWithdrawal,
            chainId: '42161',
        })
        expect(body.destinationAddress).not.toBe(PROVIDER_ADDRESS)
        expect(mockStepperGoTo).toHaveBeenCalledWith('success')
    })

    it.each([
        ['an unknown network failure', () => Promise.reject(new Error('Network request timed out'))],
        [
            'a WITHDRAWAL_PENDING_CONFIRMATION conflict',
            () =>
                Promise.reject(
                    new ApiError('Withdrawal pending confirmation', {
                        status: 409,
                        code: 'WITHDRAWAL_PENDING_CONFIRMATION',
                    })
                ),
        ],
        [
            'a structured revert even with a moved controller',
            () => Promise.resolve({ error: 'Failed to broadcast UserOp', code: 'USER_OP_REVERTED' }),
        ],
        ['a still-pending response', () => Promise.resolve({ status: 'PENDING' })],
    ])('%s: submitted once, never re-signed', async (_label, outcome) => {
        mockSignSpend.mockResolvedValue(directArtifact('prep-1', OLD_COORD))
        mockRefreshControllerAddress.mockResolvedValue({ coordinatorAddress: NEW_COORD, changed: true })
        mockWithdrawWithSignedTx.mockImplementation(outcome)

        await reachReview(LOCK)
        mockInitiateWithdraw.mockClear()
        clickConfirm()

        await waitFor(() => expect(mockWithdrawWithSignedTx).toHaveBeenCalledTimes(1))
        // Let any (wrongly) triggered recovery run before asserting it did not.
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 50))
        })
        expect(mockWithdrawWithSignedTx).toHaveBeenCalledTimes(1)
        expect(mockSignSpend).toHaveBeenCalledTimes(1)
        expect(mockInitiateWithdraw).not.toHaveBeenCalled()
    })

    it('a proven pre-effect RAIN_CONTROLLER_CHANGED re-signs once under the SAME lock and amount', async () => {
        mockSignSpend
            .mockResolvedValueOnce(directArtifact('prep-1', OLD_COORD))
            .mockResolvedValueOnce(directArtifact('prep-2', NEW_COORD))
        mockWithdrawWithSignedTx
            .mockRejectedValueOnce(
                new ApiError('Rain controller changed', {
                    status: 409,
                    code: API_ERROR_CODES.RAIN_CONTROLLER_CHANGED,
                })
            )
            .mockResolvedValueOnce({ transactionHash: '0xhash' })

        await reachReview(LOCK)
        mockInitiateWithdraw.mockClear()
        clickConfirm()

        await waitFor(() => expect(mockWithdrawWithSignedTx).toHaveBeenCalledTimes(2))
        const [first, second] = mockWithdrawWithSignedTx.mock.calls.map(([body]) => body)
        expect(first.signedRainWithdrawal.preparationId).toBe('prep-1')
        expect(second).toMatchObject({
            kind: 'rainWithdrawal',
            priceLockCode: 'lock-1',
            amount: '50.00',
            destinationAddress: BANK_DESTINATION,
            currency: 'ARS',
        })
        expect(second.signedRainWithdrawal.preparationId).toBe('prep-2')
        expect(mockSignSpend).toHaveBeenCalledTimes(2)
        expect(mockSignSpend.mock.calls[1][0]).toMatchObject({
            requiredUsdcAmount: 50_000_000n,
            recipient: PROVIDER_ADDRESS,
            kind: 'FIAT_OFFRAMP',
        })
        expect(mockInitiateWithdraw).not.toHaveBeenCalled()
        expect(mockStepperGoTo).not.toHaveBeenCalledWith('failure')
    }, 20_000)
})

// TASK-22452: the amount field is in the local currency while the balance row is
// in USD, so the fill has to cross the same rate the screen quotes — a raw USD
// number here would offer ~1/1500th of the balance.
describe('manteca withdraw — balance fill crosses the quoted rate', () => {
    it('offers the spendable balance converted at currencyPrice.sell', () => {
        mockStepper.step = 'amount'
        render(<MantecaWithdrawFlow />)

        // 100 USDC spendable x 1500 ARS/USD = 150000 ARS
        expect(screen.getByTestId('amount-input')).toHaveAttribute('data-balance-fill', '150000')
    })

    it('offers nothing while the balance is still loading', () => {
        mockBalance = undefined
        mockStepper.step = 'amount'
        render(<MantecaWithdrawFlow />)

        expect(screen.getByTestId('amount-input')).not.toHaveAttribute('data-balance-fill')
    })
})

/*
 * TASK-23997: a local amount the user typed reaches the bank unchanged. The
 * lock prices the exact USDC for it (6 decimals) and the app signs and orders
 * exactly that. A USD amount the user chose (USD toggle, ?amount= hand-off,
 * balance fill) is still the amount to deliver, so the lock prices that USD.
 */
describe('manteca withdraw — exact typed amount (TASK-23997)', () => {
    const ARS_LOCK = { priceLockCode: 'lock-ars', usdAmount: '13.336891', fiatAmount: '20000.00' }
    const smartOnly = {
        strategy: 'smart-only',
        signedUserOp: { signedUserOp: '0xsigned', chainId: '42161', entryPointAddress: '0xep' },
    }

    /** Destination confirmed, amount step open; `press` is the field action. */
    const enterAmount = (press: string | null) => {
        mockStepper.step = 'bank-details'
        const view = render(<MantecaWithdrawFlow />)
        fireEvent.change(screen.getByTestId('destination-input'), { target: { value: '0000003100010000000009' } })
        fireEvent.click(screen.getByText('common.continue'))
        mockStepper.step = 'amount'
        view.rerender(<MantecaWithdrawFlow />)
        if (press) fireEvent.click(screen.getByText(press))
        return view
    }

    const lockAndOpenReview = async (view: ReturnType<typeof render>, lock: Record<string, unknown>) => {
        mockInitiateWithdraw.mockResolvedValue({ data: lock })
        fireEvent.click(screen.getByText('common.continue'))
        await waitFor(() => expect(mockStepperGoTo).toHaveBeenCalledWith('review'))
        mockStepper.step = 'review'
        view.rerender(<MantecaWithdrawFlow />)
    }

    beforeEach(() => {
        mockUrlAmount = ''
    })

    it('a typed ARS amount is locked as fiat, then signed and ordered as the lock’s exact USDC', async () => {
        mockSignSpend.mockResolvedValue(smartOnly)
        mockWithdrawWithSignedTx.mockResolvedValue({ data: { ok: true } })
        const view = enterAmount('type-ars')

        await lockAndOpenReview(view, ARS_LOCK)
        // the USD estimate rides along for an API that predates fiatAmount
        expect(mockInitiateWithdraw).toHaveBeenCalledWith({ amount: '13.33', fiatAmount: '20000', currency: 'ARS' })
        clickConfirm()

        await waitFor(() => expect(mockWithdrawWithSignedTx).toHaveBeenCalledTimes(1))
        expect(mockSignSpend.mock.calls[0][0].requiredUsdcAmount).toBe(13_336_891n)
        expect(mockWithdrawWithSignedTx).toHaveBeenCalledWith(
            expect.objectContaining({ priceLockCode: 'lock-ars', amount: '13.336891' })
        )
    })

    it('review shows the locked USD rounded up to the cent a card-funded withdrawal debits', async () => {
        const view = enterAmount('type-ars')

        await lockAndOpenReview(view, { ...ARS_LOCK, usdAmount: '12.493001' })

        expect(screen.getByText('$12.50')).toBeInTheDocument()
        expect(screen.queryByText('$12.49')).not.toBeInTheDocument()
    })

    it('an amount typed in USD is locked as USD only', async () => {
        const view = enterAmount('type-usd')

        await lockAndOpenReview(view, { priceLockCode: 'lock-usd', usdAmount: '20', fiatAmount: '30120.00' })

        expect(mockInitiateWithdraw).toHaveBeenCalledWith({ amount: '20', currency: 'ARS' })
    })

    it('USD typed and then shown in the local currency stays USD (Chip review)', async () => {
        const view = enterAmount('type-usd')
        fireEvent.click(screen.getByText('show-local'))

        await lockAndOpenReview(view, { priceLockCode: 'lock-usd', usdAmount: '20', fiatAmount: '30120.00' })

        expect(mockInitiateWithdraw).toHaveBeenCalledWith({ amount: '20', currency: 'ARS' })
    })

    it('a local amount typed and then shown in USD stays the local amount', async () => {
        const view = enterAmount('type-ars')
        fireEvent.click(screen.getByText('show-usd'))

        await lockAndOpenReview(view, ARS_LOCK)

        expect(mockInitiateWithdraw).toHaveBeenCalledWith({ amount: '13.33', fiatAmount: '20000', currency: 'ARS' })
    })

    it('a filled balance is locked as USD only: the user asked for everything', async () => {
        const view = enterAmount('fill-balance')

        await lockAndOpenReview(view, { priceLockCode: 'lock-all', usdAmount: '100', fiatAmount: '150600.00' })

        expect(mockInitiateWithdraw).toHaveBeenCalledWith({ amount: '100', currency: 'ARS' })
    })

    it('a ?amount= hand-off is locked as USD only until the user edits the local amount', async () => {
        mockUrlAmount = '50'
        const seeded = enterAmount(null)
        await lockAndOpenReview(seeded, PRICE_LOCK)
        expect(mockInitiateWithdraw).toHaveBeenLastCalledWith({ amount: '50.00', currency: 'ARS' })
        seeded.unmount()

        mockStepperGoTo.mockClear()
        const edited = enterAmount('type-ars')
        await lockAndOpenReview(edited, ARS_LOCK)
        expect(mockInitiateWithdraw).toHaveBeenLastCalledWith({
            amount: '13.33',
            fiatAmount: '20000',
            currency: 'ARS',
        })
    })

    it('retyping the seeded local amount makes it the amount to deliver (Chip review)', async () => {
        mockUrlAmount = '50'
        const view = enterAmount('retype-same')

        await lockAndOpenReview(view, PRICE_LOCK)

        const sent = mockInitiateWithdraw.mock.lastCall?.[0] as { amount: string; fiatAmount?: string }
        expect(sent.amount).toBe('50.00')
        // the same digits as the seed, but typed: the bank must receive them
        expect(sent.fiatAmount).toBeDefined()
    })

    it('a quote recovery re-locks with the same fiat request', async () => {
        mockSignSpend.mockRejectedValueOnce(new SpendRecoveryQuoteReviewError(new Error('cooling down')))
        const view = enterAmount('type-ars')
        await lockAndOpenReview(view, ARS_LOCK)
        mockInitiateWithdraw.mockClear()

        clickConfirm()

        await waitFor(() => expect(mockInitiateWithdraw).toHaveBeenCalledTimes(1))
        expect(mockInitiateWithdraw).toHaveBeenCalledWith({ amount: '13.33', fiatAmount: '20000', currency: 'ARS' })
        expect(mockWithdrawWithSignedTx).not.toHaveBeenCalled()
    })

    it('a lock that needs more USDC than the balance stays on the amount step and says so', async () => {
        const view = enterAmount('fill-balance')
        // the user edits the filled amount, so it is a typed local amount again
        fireEvent.click(screen.getByText('type-ars'))
        mockInitiateWithdraw.mockResolvedValue({ data: { ...ARS_LOCK, usdAmount: '100.300000' } })

        fireEvent.click(screen.getByText('common.continue'))

        await waitFor(() => expect(mockInitiateWithdraw).toHaveBeenCalledTimes(1))
        view.rerender(<MantecaWithdrawFlow />)
        expect(await screen.findByText('errors.notEnoughBalanceAddFunds')).toBeInTheDocument()
        expect(mockStepperGoTo).not.toHaveBeenCalledWith('review')
    })

    it('a lower local amount after an unaffordable lock gets a new lock, not the old error (Chip review)', async () => {
        // enough for the 13.33 estimate, not for the locked 13.336891
        mockBalance = 13_335_000n
        const view = enterAmount('type-ars')
        mockInitiateWithdraw.mockResolvedValue({ data: ARS_LOCK })
        fireEvent.click(screen.getByText('common.continue'))
        await waitFor(() => expect(mockInitiateWithdraw).toHaveBeenCalledTimes(1))
        view.rerender(<MantecaWithdrawFlow />)
        expect(await screen.findByText('errors.notEnoughBalanceAddFunds')).toBeInTheDocument()

        // same USD estimate, different typed amount: the old lock no longer applies
        fireEvent.click(screen.getByText('type-ars-lower'))
        view.rerender(<MantecaWithdrawFlow />)
        await waitFor(() => expect(screen.queryByText('errors.notEnoughBalanceAddFunds')).not.toBeInTheDocument())
        await lockAndOpenReview(view, { ...ARS_LOCK, usdAmount: '13.334193', fiatAmount: '19996.00' })

        expect(mockInitiateWithdraw).toHaveBeenLastCalledWith({ amount: '13.33', fiatAmount: '19996', currency: 'ARS' })
    })

    it('a balance that drops under the locked USDC on review returns to the amount step and moves no money', async () => {
        const view = enterAmount('type-ars')
        await lockAndOpenReview(view, ARS_LOCK)

        // still enough for the 13.33 estimate, not for the locked 13.336891
        mockBalance = 13_335_000n
        view.rerender(<MantecaWithdrawFlow />)
        mockStepperGoTo.mockClear()
        clickConfirm()

        await waitFor(() => expect(mockStepperGoTo).toHaveBeenCalledWith('amount'))
        expect(mockSignSpend).not.toHaveBeenCalled()
        expect(mockWithdrawWithSignedTx).not.toHaveBeenCalled()
        mockStepper.step = 'amount'
        view.rerender(<MantecaWithdrawFlow />)
        expect(screen.getByText('errors.notEnoughBalanceAddFunds')).toBeInTheDocument()
    })
})

// The rail the API sends when Manteca's onboarding ID check failed or the ID expired: a step, carrying the restart.
describe('manteca withdraw — Manteca asks for a new ID', () => {
    const { deriveProviderRejection } = jest.requireActual('@/utils/provider-rejection.utils')

    it.each(['id_expired', 'id_verification_failed'])(
        'an ID Manteca asks for again (%s) opens the identity restart from the withdraw gate, never a resubmit',
        async (reason) => {
            const restart = { key: 'restart-identity', kind: 'restart-identity', purpose: reason }
            const rail = {
                id: 'manteca.bank_transfer_ar',
                provider: 'manteca',
                method: 'BANK_TRANSFER_AR',
                channel: 'bank',
                country: 'AR',
                currency: 'ARS',
                status: 'requires-info',
                blockingActions: [restart.key],
                reason: { code: reason, userMessage: 'Your ID has expired.' },
                resolved: {
                    status: 'blocked',
                    blocking: {
                        code: reason,
                        userMessage: 'Your ID has expired.',
                        selfHealable: true,
                        selfHealKind: 'restart-identity',
                    },
                    nextAction: restart,
                },
            }
            mockMantecaRejection = deriveProviderRejection([rail], 'MANTECA', [restart])
            mockVerifiedForCountry = false
            mockStepper.step = 'bank-details'
            const view = render(<MantecaWithdrawFlow />)
            fireEvent.change(screen.getByTestId('destination-input'), { target: { value: '0000003100010000000009' } })
            fireEvent.click(screen.getByText('common.continue'))
            mockStepper.step = 'amount'
            view.rerender(<MantecaWithdrawFlow />)
            fireEvent.click(screen.getByText('common.continue'))

            await waitFor(() => expect(mockKycModal?.visible).toBe(true))
            expect(mockKycModal).toMatchObject({ variant: 'restart_identity', reasonCode: reason })
            await act(() => mockKycModal!.onVerify())
            expect(sumsubFlowStub.handleRestartIdentity).toHaveBeenCalled()
            expect(sumsubFlowStub.handleFixableRejection).not.toHaveBeenCalled()
            expect(sumsubFlowStub.handleSelfHealResubmit).not.toHaveBeenCalled()
            expect(mockInitiateWithdraw).not.toHaveBeenCalled()
        }
    )
})

describe('no-token verification status handoff', () => {
    test.each([
        ['ordinary onboarding', { state: 'none' }, 'handleInitiateKyc'],
        [
            'identity restart',
            { state: 'restart-identity', provider: 'MANTECA', reasonCode: 'id_expired' },
            'handleRestartIdentity',
        ],
        [
            'fixable provider rejection',
            { state: 'fixable', reasonCode: 'source_of_funds', actionKey: 'sumsub:source_of_funds' },
            'handleFixableRejection',
        ],
    ] as const)(
        '%s replaces the gate with progress when no SDK token is returned',
        async (_label, rejection, action) => {
            let finishStart!: (success: boolean) => void
            sumsubFlowStub[action].mockImplementation(
                () =>
                    new Promise<boolean>((resolve) => {
                        finishStart = resolve
                    })
            )
            mockVerifiedForCountry = false
            mockMantecaRejection = rejection
            mockStepper.step = 'bank-details'
            const view = render(<MantecaWithdrawFlow />)
            fireEvent.change(screen.getByTestId('destination-input'), { target: { value: '0000003100010000000009' } })
            fireEvent.click(screen.getByText('common.continue'))
            mockStepper.step = 'amount'
            view.rerender(<MantecaWithdrawFlow />)
            fireEvent.click(screen.getByText('common.continue'))
            expect(screen.getByRole('dialog', { name: 'Identity verification' })).toBeVisible()
            let verification!: Promise<unknown>
            act(() => {
                verification = mockKycModal!.onVerify()
            })
            expect(screen.getByRole('dialog', { name: 'Identity verification' })).toBeVisible()

            // The hook publishes its status-modal state on a later render; false means no SDK token.
            await act(async () => {
                finishStart(false)
                await verification
            })
            sumsubFlowStub.isModalOpen = true
            view.rerender(<MantecaWithdrawFlow />)

            expect(sumsubFlowStub[action]).toHaveBeenCalledTimes(1)
            expect(screen.queryByRole('dialog', { name: 'Identity verification' })).not.toBeInTheDocument()
            expect(screen.getByRole('dialog', { name: 'Verification in progress' })).toBeVisible()
            expect(screen.queryByTestId('verification-sdk')).not.toBeInTheDocument()

            view.rerender(<MantecaWithdrawFlow />)
            expect(screen.queryByRole('dialog', { name: 'Identity verification' })).not.toBeInTheDocument()
            expect(screen.getByRole('dialog', { name: 'Verification in progress' })).toBeVisible()
        }
    )
})
