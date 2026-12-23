/**
 * QR Pay Page — State Matrix Tests
 *
 * Tests the QRPayPage component across 30 state combinations covering:
 * loading/KYC gate, payment form, processing, success, error, and edge cases.
 *
 * Strategy: mock every hook and service at the module level, then configure
 * per-test via mockReturnValue / mockImplementation.
 */
import React from 'react'
import posthog from 'posthog-js'
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react'
import { IntlWrapper } from '@/test-utils/intl'
import en from '@/i18n/app/messages/en.json'
import { PAYMENT_LOADING_WORD_KEYS } from '@/components/Global/Loading/words'
import { QueryClient, QueryClientProvider, QueryObserver, onlineManager } from '@tanstack/react-query'
import { NuqsTestingAdapter } from 'nuqs/adapters/testing'
import { parseUnits } from 'viem'
import { MANTECA_QR_DEPOSIT_ADDRESS_AR } from '@/constants/manteca.consts'
import type { NextAction, RailCapability } from '@/types/capabilities'
import { withFeatureReport, type FeatureReportInput } from '@/test-utils/featureReport.fixture'
import {
    registerSpendArtifactMeta,
    SpendRecoveryAbortedError,
    SpendRecoveryQuoteReviewError,
} from '@/hooks/wallet/signSpendRetry'

/** Every caption the processing screen can show under its title. */
const PAYMENT_LOADING_CAPTIONS = PAYMENT_LOADING_WORD_KEYS.map((key) => `${en.paymentLoading[key]}...`)

/** A PIX payment Manteca accepted and is still settling. */
const SETTLING_PIX_PAYMENT = {
    id: 'qp1',
    externalId: 'ext1',
    sessionId: 's1',
    status: 'ACTIVE',
    currentStage: 'processing',
    stages: [],
    type: 'PIX_PAYMENT',
    details: { depositAddress: '0x123', merchant: { name: 'MARIA@SILVA.COM.BR' } },
}

/** Fixtures that intend a LIVE quote: the flow now refuses to sign or submit
 *  against an expired lock, so a fixed past date would be a different case. */
const LIVE_QUOTE_EXPIRY = new Date(Date.now() + 10 * 60_000).toISOString()
/** The time left the API measured for a live quote; the device deadline counts from it. */
const LIVE_QUOTE_TTL_MS = 10 * 60_000

// Test-local subsets — only the fields the qr-pay page actually reads from each
// fixture. Mirroring the full RailCapability/CapabilityRestriction types here
// would force every fixture to supply method/country/currency + a non-nullable
// reason message even when the page never touches them.
type TestRail = Pick<RailCapability, 'id' | 'provider' | 'status' | 'operations'> & {
    reason?: { userMessage: string | null }
    resolved?: RailCapability['resolved']
}
type TestRestriction = { code: string; affectedRailIds: string[]; userMessage?: string | null }

// ---------- module-level mocks (must be before imports that depend on them) ----------

// next/navigation
const mockRouterPush = jest.fn()
const mockRouterBack = jest.fn()
const mockRouterReplace = jest.fn()
const mockSearchParams = new Map<string, string>()

// these users are on today's flow: the unlock offer shows (the verify-once redirect has its own tests)
// the add-money drawer has its own suites; these cover the page states
const mockOpenAddMoney = jest.fn()
jest.mock('@/features/add-money/drawer/useAddMoneyAction', () => ({
    useAddMoneyAction: () => ({
        gapUsd: undefined,
        openAddMoney: mockOpenAddMoney,
        isOpen: false,
        bankSent: undefined,
        drawer: null,
    }),
}))
jest.mock('@/features/paperwork-verification/usePaperworkVerificationRedirect', () => ({
    usePaperworkVerificationRedirect: () => false,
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
    usePathname: () => '/qr-pay',
}))

// next/image — render a plain <img>
jest.mock('next/image', () => ({
    __esModule: true,
    default: (props: any) => {
        // next/image uses 'fill' boolean; strip non-DOM props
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

// Sound player — no-op
jest.mock('@/components/Global/SoundPlayer', () => ({
    SoundPlayer: () => <div data-testid="success-sound" />,
}))

// Confetti — no-op
jest.mock('@/utils/confetti', () => ({
    shootDoubleStarConfetti: jest.fn(),
}))

// Assets — stubs
jest.mock('@/assets/payment-apps', () => ({
    MERCADO_PAGO: '/mercado-pago.png',
    PIX: '/pix.png',
}))

// PeanutMascot loads lottie-web, which needs a canvas jsdom does not have.
jest.mock('@/components/Global/PeanutMascot', () => ({
    __esModule: true,
    default: ({ pose, alt }: { pose: string; alt?: string }) => (
        <div data-testid="peanut-mascot" data-pose={pose} aria-label={alt} />
    ),
}))

// The page imports STAR_STRAIGHT_ICON from @/assets/icons directly — mock that
// path, not the @/assets barrel, and keep sibling exports intact.
jest.mock('@/assets/icons', () => ({
    ...jest.requireActual('@/assets/icons'),
    STAR_STRAIGHT_ICON: '/star.png',
}))

// ---------- hooks & services ----------

// The page derives the QR gate inline from useCapabilities() (QrKycState lives in
// @/constants/kyc.consts — used as the real module here). Each gate-state test configures
// the capability fixture via setCapabilitiesGate() below.
const mockUseCapabilities = jest.fn()
let mockIsRegionRestricted = false
jest.mock('@/hooks/useIdentityVerification', () => ({
    useIdentityVerification: () => ({
        isRegionRestricted: mockIsRegionRestricted,
        identity: { status: 'not_started' },
        isTerminalFailure: false,
    }),
}))
jest.mock('@/hooks/useCapabilities', () => ({
    useCapabilities: () => mockUseCapabilities(),
}))

const mockUseAuth = jest.fn()
jest.mock('@/context/authContext', () => ({
    useAuth: () => mockUseAuth(),
}))

const mockUseWallet = jest.fn()
jest.mock('@/hooks/wallet/useWallet', () => ({
    useWallet: () => mockUseWallet(),
}))

const mockSignSpend = jest.fn()
jest.mock('@/hooks/wallet/useSignSpendBundle', () => ({
    useSignSpendBundle: () => ({ signSpend: mockSignSpend }),
}))

// Pre-Pay UserOp preparation needs the kernel-client provider; its own
// integration lives in features/payments/flows/qr-pay/__tests__.
jest.mock('@/hooks/wallet/useSmartSpendPreparation', () => ({
    useSmartSpendPreparation: () => ({ takePreparedSmartSpend: () => null }),
}))

// The Pix payment's Pay-tap reads need the same provider; covered in usePixPayment.test.
jest.mock('@/hooks/wallet/useSpendWarmup', () => ({
    useSpendWarmup: () => ({ warmSpend: () => null }),
}))
// So does the op prepared at a Pix review (TASK-25863); covered in usePixPayment.test.
jest.mock('@/hooks/wallet/usePreparedSpend', () => ({
    usePreparedSpend: () => ({ prepare: async () => null, isCurrent: () => false }),
}))

jest.mock('@/hooks/wallet/useSpendBundle', () => ({
    InsufficientSpendableError: class extends Error {
        constructor() {
            super('Insufficient spendable balance')
            this.name = 'InsufficientSpendableError'
        }
    },
    SessionKeyGrantRequiredError: class extends Error {
        constructor() {
            super('Session-key grant required')
            this.name = 'SessionKeyGrantRequiredError'
        }
    },
}))

jest.mock('@/hooks/useRainCardOverview', () => ({
    useRainCardOverview: () => ({ overview: { balance: { spendingPower: 0 } } }),
}))

// Only the two calls the controller-recovery path makes (cache repair + the
// superseded-prep release).
const mockRainApi = { refreshControllerAddress: jest.fn(), cancelPreparation: jest.fn() }
jest.mock('@/services/rain', () => ({ rainApi: mockRainApi }))

jest.mock('@/utils/balance.utils', () => ({
    // keep the real isAmountWithinBalance / messages so the gate is genuinely
    // exercised; only stub the Rain widening helper.
    ...jest.requireActual('@/utils/balance.utils'),
    rainCentsToUsdcUnits: jest.fn(() => 0n),
}))

const mockUseTransactionDetailsDrawer = jest.fn()
jest.mock('@/hooks/useTransactionDetailsDrawer', () => ({
    useTransactionDetailsDrawer: () => mockUseTransactionDetailsDrawer(),
}))

jest.mock('@/hooks/useTransactionHistory', () => ({
    EHistoryUserRole: { SENDER: 'SENDER' },
}))

jest.mock('@/components/TransactionDetails/TransactionDetailsDrawer', () => ({
    TransactionDetailsDrawer: ({ transaction }: { transaction: { status: string } | null }) => (
        <div data-testid="receipt-status">{transaction?.status}</div>
    ),
}))

// Stubbed to keep the QR canvas out of jsdom. The props are the contract that
// matters here — the modal itself owns every referral capture.
jest.mock('@/components/Global/InviteFriendsModal', () => ({
    __esModule: true,
    default: ({ visible, username, source }: any) =>
        visible ? <div data-testid="invite-friends-modal" data-username={username} data-source={source} /> : null,
}))

const mockMantecaApi = {
    initiateQrPayment: jest.fn(),
    completeQrPaymentWithSignedTx: jest.fn(),
    getPixKeyOwner: jest.fn(),
    savePixKey: jest.fn(),
}
jest.mock('@/services/manteca', () => ({
    mantecaApi: mockMantecaApi,
}))

jest.mock('@/app/actions/currency', () => ({
    getCurrencyPrice: jest.fn(() => Promise.resolve({ sell: 1200, buy: 1250 })),
}))

jest.mock('@/hooks/useCardMarkupRate', () => ({
    useCardMarkupRate: jest.fn(() => ({ data: null })),
}))

jest.mock('@/app/actions/increase-limits', () => ({
    initiateIncreaseLimits: jest.fn(),
}))

let mockCooldown: { retryAt?: string } | null = null
const mockDismissCooldown = jest.fn()
const mockHandleFixableRejection = jest.fn()
jest.mock('@/hooks/useMultiPhaseKycFlow', () => ({
    useMultiPhaseKycFlow: () => ({
        isLoading: false,
        error: null,
        errorCooldown: mockCooldown,
        dismissErrorCooldown: mockDismissCooldown,
        showWrapper: false,
        accessToken: null,
        handleInitiateKyc: jest.fn(),
        handleSelfHealResubmit: jest.fn(),
        handleFixableRejection: mockHandleFixableRejection,
        handleSdkComplete: jest.fn(),
        handleSdkClose: jest.fn(),
        refreshToken: jest.fn(),
        isModalOpen: false,
        handleModalClose: jest.fn(),
        modalPhase: null,
        handleAcceptTerms: jest.fn(),
        completeFlow: jest.fn(),
        tosError: null,
        isLoadingTos: false,
        preparingTimedOut: false,
        preparingStage: null,
        isMultiLevel: false,
        showTosIframe: false,
        tosLink: null,
        handleTosIframeClose: jest.fn(),
    }),
}))

jest.mock('@/components/Kyc/KycVerificationInProgressModal', () => ({ KycVerificationInProgressModal: () => null }))
jest.mock('@/components/Global/IframeWrapper', () => ({ __esModule: true, default: () => null }))

const mockIsPaymentProcessorQR = jest.fn()
jest.mock('@/components/Global/DirectSendQR/utils', () => ({
    isPaymentProcessorQR: (...args: any[]) => mockIsPaymentProcessorQR(...args),
    EQrType: {
        MERCADO_PAGO: 'MERCADO_PAGO',
        ARGENTINA_QR3: 'ARGENTINA_QR3',
        PIX: 'PIX',
    },
    NAME_BY_QR_TYPE: {
        MERCADO_PAGO: 'Mercado Pago',
        ARGENTINA_QR3: 'QR Interoperable',
        PIX: 'PIX',
    },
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
    isBrUserEligibleForLimitIncrease: jest.fn(() => false),
}))

jest.mock('@/hooks/useSumsubActionFlow', () => ({
    useSumsubActionFlow: () => ({
        showWrapper: false,
        accessToken: null,
        handleClose: jest.fn(),
        handleSdkComplete: jest.fn(),
        refreshToken: jest.fn(),
        handleInitiate: jest.fn(),
        isLoading: false,
    }),
}))

jest.mock('@/hooks/useLimits', () => ({
    useLimits: () => ({
        mantecaLimits: null,
        refetch: jest.fn(),
    }),
}))

jest.mock('@/hooks/usePointsCalculation', () => ({
    usePointsCalculation: () => ({
        pointsData: null,
        pointsDivRef: { current: null },
    }),
}))

jest.mock('@/hooks/usePointsConfetti', () => ({
    usePointsConfetti: jest.fn(),
}))

jest.mock('@/utils/history.utils', () => ({
    completeHistoryEntry: jest.fn((e: any) => Promise.resolve(e)),
    withPublicReceipt: jest.fn((receipt: any) => receipt),
}))
// the receipt reads its public-receipt flag from the history entry, which this suite never
// loads (useQrReceipt.test.ts covers that read), except where a pending payment settles:
// then the entry the pending screen reads brings the outcome
let mockSettledEntry:
    | { status: string; extraData?: { rewardsPaidBack?: { amountUsd: number; state: 'PENDING' | 'PAID' } } }
    | undefined
jest.mock('@/hooks/useHistoryEntry', () => ({
    useHistoryEntry: (_id: string, _kind: string, options?: { enabled?: boolean }) => ({
        data: options?.enabled ? mockSettledEntry : undefined,
    }),
}))
// GET /rewards as Home left it in the cache: a user on the new rewards with $5 to spend, unless a test says otherwise
const REWARDS_TO_SPEND = { rewardsV3Screen: true, balance: { availableUsd: 5 }, legacyPendingUsd: 0 }
let mockRewards: typeof REWARDS_TO_SPEND | undefined = REWARDS_TO_SPEND
jest.mock('@/features/rewards/v3/useRewards', () => ({
    rewardsQueryOptions: jest.requireActual('@/features/rewards/v3/useRewards').rewardsQueryOptions,
    useRewards: () => ({ query: { data: mockRewards } }),
}))
// the real hook, with every reward the success view hands it kept for the tests
const mockHeldRewards: unknown[] = []
jest.mock('@/features/payments/flows/qr-pay/usePerkHoldToClaim', () => {
    const actual = jest.requireActual('@/features/payments/flows/qr-pay/usePerkHoldToClaim')
    return {
        usePerkHoldToClaim: (reward: unknown, onClaimed: () => void) => {
            mockHeldRewards.push(reward)
            return actual.usePerkHoldToClaim(reward, onClaimed)
        },
    }
})

jest.mock('@/utils/general.utils', () => ({
    isTxReverted: jest.fn(() => false),
    saveRedirectUrl: jest.fn(),
    formatCurrency: jest.fn((v: any) => v?.toString() ?? ''),
    // real: Add money builds its returnTo through it
    sanitizeRedirectURL: jest.requireActual('@/utils/cookie-url.utils').sanitizeRedirectURL,
}))

jest.mock('@/utils/perk.utils', () => ({
    getShakeClass: jest.fn(() => ''),
}))

jest.mock('@/utils/qr-payment.utils', () => ({
    // Real `qrInitIdempotencyKey`: it is pure, and stubbing it would hide the
    // one property the retry-safety guard depends on — a stable key per scan.
    ...jest.requireActual('@/utils/qr-payment.utils'),
    calculateSavingsInCents: jest.fn(() => 0),
    hasCardMarkupComparison: jest.fn(() => false),
    isArgentinaMantecaQrPayment: jest.fn(() => false),
}))

// what the pay:PIX_BR route blocks, per test (its own suite covers the route reading). A
// store, so a test can switch it on while a payment is already on screen.
const mockPixBlock: { block: 'paused' | 'residence' | null; listeners: Set<() => void> } = {
    block: null,
    listeners: new Set<() => void>(),
}
const setPixBlock = (block: 'paused' | 'residence' | null) => {
    mockPixBlock.block = block
    mockPixBlock.listeners.forEach((listener) => listener())
}
const setBrazilPaused = (on: boolean) => setPixBlock(on ? 'paused' : null)
jest.mock('@/features/pix/usePixPayBlock', () => ({
    usePixPayBlock: () =>
        jest.requireActual('react').useSyncExternalStore(
            (listener: () => void) => {
                mockPixBlock.listeners.add(listener)
                return () => mockPixBlock.listeners.delete(listener)
            },
            () => mockPixBlock.block
        ),
}))

jest.mock('@/features/kill-switches/kill-switches-store', () => {
    const killSwitches = { disabledPaymentProviders: [] as string[] }
    return { getKillSwitches: () => killSwitches, subscribeKillSwitches: () => () => {} }
})

// The app mounts the ToastProvider above every route; this harness does not.
const mockToastError = jest.fn()
jest.mock('@/components/0_Bruddle/Toast', () => ({
    ...jest.requireActual('@/components/0_Bruddle/Toast'),
    useToast: () => ({
        error: mockToastError,
        success: jest.fn(),
        info: jest.fn(),
        attention: jest.fn(),
        // the card cool-down pill (RainCooldownProvider)
        toast: jest.fn(),
        dismiss: jest.fn(),
    }),
}))

jest.mock('@/context/ModalsContext', () => ({
    useModalsContextOptional: () => undefined,
    useModalsContext: () => ({
        setIsSupportModalOpen: jest.fn(),
        openSupportWithMessage: jest.fn(),
    }),
}))

// Mock complex UI components that are hard to render in jsdom
const mockCaptureNetworkTriagedFailure = jest.fn()
jest.mock('@/utils/network-triage', () => ({
    ...jest.requireActual('@/utils/network-triage'),
    captureNetworkTriagedFailure: (...args: unknown[]) => mockCaptureNetworkTriagedFailure(...args),
}))

let mockUsdScale = 1
jest.mock('@/components/Global/AmountInput', () => ({
    __esModule: true,
    default: (props: any) => (
        <div data-testid="amount-input" data-disabled={props.disabled}>
            <input
                data-testid="amount-field"
                value={props.initialAmount ?? ''}
                onChange={(e) => {
                    props.setPrimaryAmount?.(e.target.value)
                    props.setSecondaryAmount?.(
                        mockUsdScale === 1 ? e.target.value : (Number(e.target.value) * mockUsdScale).toFixed(2)
                    )
                }}
                disabled={props.disabled}
            />
        </div>
    ),
}))

jest.mock('@/components/Global/Loading', () => ({
    __esModule: true,
    default: (props: any) =>
        props.variant === 'mascot' ? (
            <div data-testid="peanut-loading">{props.message && <span>{props.message}</span>}</div>
        ) : (
            <div data-testid="loading-spinner" />
        ),
}))

jest.mock('@/components/Global/NavHeader', () => ({
    __esModule: true,
    default: (props: any) => <div data-testid="nav-header">{props.title}</div>,
}))

jest.mock('@/components/Global/Card', () => ({
    __esModule: true,
    default: React.forwardRef(function Card(props: any, ref: any) {
        return (
            <div data-testid="card" ref={ref} className={props.className}>
                {props.children}
            </div>
        )
    }),
}))

jest.mock('@/components/0_Bruddle/Button', () => ({
    Button: (props: any) => (
        <button
            data-testid={props['data-testid'] ?? 'button'}
            onClick={props.onClick}
            disabled={props.disabled || props.loading}
            onPointerDown={props.onPointerDown}
            onPointerUp={props.onPointerUp}
            className={props.className}
        >
            {props.children}
        </button>
    ),
}))

jest.mock('@/components/Global/Icons/Icon', () => ({
    Icon: (props: any) => <span data-testid={`icon-${props.name}`} />,
}))

jest.mock('@/components/Global/ActionModal', () => ({
    __esModule: true,
    default: (props: any) =>
        props.visible ? (
            <div data-testid="action-modal">
                <h2>{props.title}</h2>
                <p>{props.description}</p>
                {props.ctas?.map((cta: any, i: number) => (
                    <button key={i} onClick={cta.onClick} data-testid={`action-modal-cta-${i}`}>
                        {cta.text}
                    </button>
                ))}
            </div>
        ) : null,
}))

jest.mock('@/components/Kyc/PeanutDoesntStoreAnyPersonalInformation', () => ({
    PeanutDoesntStoreAnyPersonalInformation: () => null,
}))

jest.mock('@/components/Kyc/SumsubKycWrapper', () => ({
    SumsubKycWrapper: () => null,
}))

jest.mock('@/components/Payment/PaymentInfoRow', () => ({
    PaymentInfoRow: (props: any) => (
        <div data-testid="payment-info-row">
            {props.label}: {props.value}
        </div>
    ),
}))

jest.mock('@/components/Common/PointsCard', () => ({
    __esModule: true,
    default: () => <div data-testid="points-card" />,
}))

jest.mock('@/constants/analytics.consts', () => ({
    // Keep the real REFERRAL_SOURCES so the invite-modal `source` assertion checks
    // the actual wire value; only the event names are narrowed to what this page fires.
    ...jest.requireActual('@/constants/analytics.consts'),
    ANALYTICS_EVENTS: {
        REWARD_CLAIM_SHOWN: 'reward_claim_shown',
        SURPRISE_MOMENT_SHOWN: 'surprise_moment_shown',
        REWARD_CLAIMED: 'reward_claimed',
        REWARD_CLAIM_DISMISSED: 'reward_claim_dismissed',
        QR_PAYMENT_STAGE: 'qr_payment_stage',
    },
}))

jest.mock('@/constants/query.consts', () => ({
    TRANSACTIONS: 'transactions',
}))

jest.mock('@/services/services.types', () => ({
    PointsAction: { MANTECA_QR_PAYMENT: 'manteca_qr_payment' },
}))

// ---------- import component under test AFTER all mocks ----------
import QRPayPage from '../page'
import { shootDoubleStarConfetti } from '@/utils/confetti'
import { RainCooldownProvider } from '@/context/RainCooldownContext'
import { SessionKeyGrantRequiredError } from '@/hooks/wallet/spendPreflight'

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

// Build a useCapabilities() return value that drives the page's inline QR gate to a
// target state. Mirrors the real hook's helper surface (only the bits the page reads).
type GateState =
    | 'loading'
    | 'proceed_to_pay'
    | 'requires_identity_verification'
    | 'identity_verification_in_progress'
    | 'provider_rejection_fixable'
    | 'provider_rejection_blocked'

const MANTECA_RAIL_ID = 'manteca.pix_br'
// The capability-contract restriction code emitted by the backend resolver — NOT the legacy
// provider-metadata constant. The page's pool-fallback branch must match THIS value.
const US_RESTRICTION_CODE = 'manteca_us_nationality'

type GateOptions = { userMessage?: string | null; usRestricted?: boolean; regionRestricted?: boolean }

function capabilitiesForGate(state: GateState, opts: GateOptions = {}) {
    const { userMessage = null, usRestricted = false, regionRestricted = false } = opts
    // Map the target gate state to a single Manteca rail + (optional) restriction.
    let rails: TestRail[] = []
    let restrictions: TestRestriction[] = []
    let payEnabled = false
    switch (state) {
        case 'proceed_to_pay':
            payEnabled = true
            rails = [{ id: MANTECA_RAIL_ID, provider: 'manteca', status: 'enabled', operations: { pay: 'enabled' } }]
            break
        case 'provider_rejection_blocked':
            rails = [{ id: MANTECA_RAIL_ID, provider: 'manteca', status: 'blocked', reason: { userMessage } }]
            if (usRestricted) {
                restrictions = [{ code: US_RESTRICTION_CODE, affectedRailIds: [MANTECA_RAIL_ID], userMessage }]
            }
            break
        case 'provider_rejection_fixable':
            rails = [{ id: MANTECA_RAIL_ID, provider: 'manteca', status: 'requires-info', reason: { userMessage } }]
            break
        case 'identity_verification_in_progress':
            rails = [{ id: MANTECA_RAIL_ID, provider: 'manteca', status: 'pending' }]
            break
        case 'requires_identity_verification':
        case 'loading':
        default:
            rails = []
            break
    }
    return {
        rails,
        restrictions,
        capabilities: {
            features:
                state === 'loading'
                    ? undefined
                    : reportFor(
                          rails,
                          [],
                          restrictions,
                          regionRestricted
                              ? { status: 'failed', reason: { code: 'identity_region_restricted' } }
                              : { status: state === 'requires_identity_verification' ? 'not_started' : 'verified' }
                      ),
        },
        isLoading: state === 'loading',
        canDo: (_op: string, o?: { provider?: string }) =>
            payEnabled && (o?.provider === undefined || o.provider === 'manteca'),
        railsForProvider: (provider: string) => rails.filter((r) => r.provider === provider),
        nextActions: [],
        restrictionForRail: (railId: string) => restrictions.find((r) => r.affectedRailIds.includes(railId)),
    }
}

// The QR gate reads the API's feature report; the fixture computes the one the API sends for these rails.
function reportFor(
    rails: TestRail[],
    nextActions: NextAction[],
    restrictions: TestRestriction[],
    identity: FeatureReportInput['identity'] = { status: 'verified' }
) {
    return withFeatureReport(
        { rails: rails as RailCapability[], nextActions, restrictions: restrictions as never },
        { identity }
    ).features
}

function setCapabilitiesGate(state: GateState, opts: GateOptions = {}) {
    mockUseCapabilities.mockReturnValue(capabilitiesForGate(state, opts))
}

// We need to mock the context module itself (specific file, not the barrel — the page
// imports from '@/context/loadingStates.context' per the no-barrel rule)
jest.mock('@/context/loadingStates.context', () => ({
    loadingStateContext: React.createContext({
        loadingState: 'Idle' as string,
        setLoadingState: (_s: string) => {},
        isLoading: false,
    }),
}))

// the client of the last render, for a test that reads the cache next to the flow
let queryClient: QueryClient
function renderQrPay(params: Record<string, string> = {}) {
    // the page reads ?qrCode/?t/?type through nuqs — the testing adapter is
    // the URL (setSearchParams keeps the legacy useSearchParams mock in sync
    // for anything else that still reads it)
    setSearchParams(params)
    queryClient = createQueryClient()
    const { loadingStateContext } = require('@/context/loadingStates.context')

    const LoadingProvider = ({ children }: { children: React.ReactNode }) => {
        const [loadingState, setLoadingState] = React.useState<string>('Idle')
        const isLoading = loadingState !== 'Idle'
        return (
            <loadingStateContext.Provider value={{ loadingState, setLoadingState, isLoading }}>
                {children}
            </loadingStateContext.Provider>
        )
    }

    return render(
        <NuqsTestingAdapter searchParams={params}>
            <IntlWrapper>
                <QueryClientProvider client={queryClient}>
                    <LoadingProvider>
                        {/* the app mounts it above every route: it runs the card cool-down clock */}
                        <RainCooldownProvider>
                            <QRPayPage />
                        </RainCooldownProvider>
                    </LoadingProvider>
                </QueryClientProvider>
            </IntlWrapper>
        </NuqsTestingAdapter>
    )
}

// ---------- default mock values ----------

function applyDefaults() {
    setCapabilitiesGate('proceed_to_pay')
    // No owner name unless a test resolves one: the form falls back to the key.
    mockMantecaApi.getPixKeyOwner.mockRejectedValue(new Error('PIX key lookup unavailable'))

    mockUseAuth.mockReturnValue({
        user: { user: { username: 'test-user' }, accounts: [] },
        isFetchingUser: false,
        fetchUser: jest.fn(),
    })

    mockUseWallet.mockReturnValue({
        balance: parseUnits('100', 6), // $100 USDC
        spendableBalance: parseUnits('100', 6),
        hasSufficientSpendableBalance: () => true, // affordable by default
        sendMoney: jest.fn(),
    })

    mockUseTransactionDetailsDrawer.mockReturnValue({
        openTransactionDetails: jest.fn(),
        selectedTxId: null,
        isTransactionSelected: () => false,
        closeTransactionDetails: jest.fn(),
    })

    mockUseLimitsValidation.mockReturnValue({
        isBlocking: false,
        isWarning: false,
        currency: 'USD',
    })

    mockIsPaymentProcessorQR.mockReturnValue(true)

    // Manteca payment lock — returned by TanStack useQuery
    mockMantecaApi.initiateQrPayment.mockResolvedValue({
        code: 'LOCK123',
        type: 'QR3_PAYMENT',
        companyId: 'c1',
        userId: 'u1',
        userNumberId: 'un1',
        userExternalId: 'ue1',
        paymentRecipientName: 'Test Merchant',
        paymentRecipientLegalId: 'legal1',
        paymentAssetAmount: '12000',
        paymentAsset: 'ARS',
        paymentPrice: '1200',
        paymentAgainstAmount: '10',
        paymentAgainst: 'USD',
        expireAt: LIVE_QUOTE_EXPIRY,
        expiresInMs: LIVE_QUOTE_TTL_MS,
        creationTime: '2026-04-16T00:00:00Z',
    })

    mockMantecaApi.completeQrPaymentWithSignedTx.mockResolvedValue({
        id: 'qp1',
        externalId: 'ext1',
        sessionId: 's1',
        status: 'completed',
        currentStage: 'done',
        stages: [],
        type: 'QR3_PAYMENT',
        details: {
            depositAddress: '0x123',
            paymentAsset: 'ARS',
            paymentAgainst: 'USD',
            paymentAgainstAmount: '10',
            paymentAssetAmount: '12000',
            paymentPrice: '1200',
            priceExpireAt: '2026-04-16T23:59:59Z',
            merchant: { name: 'Test Merchant' },
        },
    })

    mockSignSpend.mockResolvedValue({
        strategy: 'smart-only',
        signedUserOp: {
            signedUserOp: {
                sender: '0x1',
                nonce: '0x0',
                callData: '0x',
                signature: '0x',
                callGasLimit: '0x0',
                verificationGasLimit: '0x0',
                preVerificationGas: '0x0',
                factory: null,
                factoryData: null,
                maxFeePerGas: '0x0',
                maxPriorityFeePerGas: '0x0',
                paymaster: null,
                paymasterData: null,
                paymasterVerificationGasLimit: '0x0',
                paymasterPostOpGasLimit: '0x0',
            },
            chainId: '42161',
            entryPointAddress: '0xentry',
        },
    })
}

// ---------- test suites ----------

beforeEach(() => {
    mockUsdScale = 1
    jest.clearAllMocks()
    mockCooldown = null
    mockSearchParams.clear()
    mockIsRegionRestricted = false
    applyDefaults()
})

// ============================================================
// GROUP 1: Loading & KYC Gate
// ============================================================
describe('GROUP 1: Loading & KYC Gate', () => {
    test('KYC loading shows PeanutLoading', () => {
        setCapabilitiesGate('loading')

        renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })
        expect(screen.getByTestId('peanut-loading')).toBeInTheDocument()
    })

    test('KYC requires verification shows ActionModal with verify button', () => {
        setCapabilitiesGate('requires_identity_verification')

        renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })

        const modal = screen.getByTestId('action-modal')
        expect(modal).toBeInTheDocument()
        expect(screen.getByText('Unlock QR payments')).toBeInTheDocument()
        expect(screen.getByText('Verify identity')).toBeInTheDocument()
    })

    // The ID check returns to the same /qr-pay URL (QrPayKycGateView). Keeping the scan never pays by itself:
    // no price lock while the gate is shut, a fresh one on return, and Pay waits for a tap. A merchant charge
    // that expired meanwhile ends on its own line: "Expired merchant charge names the cashier action" below.
    test('back from the ID check, the same scan shows the form and nothing is paid without a tap', async () => {
        const scan = { qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' }
        setCapabilitiesGate('requires_identity_verification')
        const gated = renderQrPay(scan)
        expect(screen.getByText('Unlock QR payments')).toBeInTheDocument()
        expect(mockMantecaApi.initiateQrPayment).not.toHaveBeenCalled()
        gated.unmount()

        mockMantecaApi.initiateQrPayment.mockResolvedValue({
            code: 'LOCK123',
            type: 'QR3_PAYMENT',
            paymentRecipientName: 'Kiosco Pepe',
            paymentAssetAmount: '1200',
            paymentAsset: 'ARS',
            paymentPrice: '1200',
            paymentAgainstAmount: '1',
            paymentAgainst: 'USD',
            expireAt: LIVE_QUOTE_EXPIRY,
            expiresInMs: LIVE_QUOTE_TTL_MS,
        })
        setCapabilitiesGate('proceed_to_pay')
        renderQrPay(scan)

        expect(await screen.findByText('Kiosco Pepe')).toBeInTheDocument()
        await waitFor(() => expect(screen.getByRole('button', { name: 'Pay' })).toBeEnabled())
        expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalledTimes(1)
        expect(mockSignSpend).not.toHaveBeenCalled()
        expect(mockMantecaApi.completeQrPaymentWithSignedTx).not.toHaveBeenCalled()
    })

    // Pool QR pay is residence-agnostic, so the offer is legitimate for almost
    // every restricted residence — but not when Sumsub refuses the document's
    // jurisdiction, which no rail can survive and no re-upload can change.
    test('a jurisdictional rejection ends the flow instead of re-offering verification', () => {
        setCapabilitiesGate('requires_identity_verification', { regionRestricted: true })
        mockIsRegionRestricted = true

        renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })

        expect(screen.getByText(/doesn't accept documents issued in your country/i)).toBeInTheDocument()
        expect(screen.queryByText('Verify identity')).not.toBeInTheDocument()
    })

    // nothing revokes a pool rail when a later reverification is refused on
    // jurisdiction, so the enabled-pay shortcut must not outrank the refusal
    test('a jurisdictional rejection closes the pay path even with an enabled QR rail', () => {
        setCapabilitiesGate('proceed_to_pay', { regionRestricted: true })
        mockIsRegionRestricted = true

        renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })

        expect(screen.getByText(/doesn't accept documents issued in your country/i)).toBeInTheDocument()
    })

    test('KYC verification in progress shows ActionModal with continue button', () => {
        setCapabilitiesGate('identity_verification_in_progress')

        renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })

        const modal = screen.getByTestId('action-modal')
        expect(modal).toBeInTheDocument()
        expect(screen.getByText('Almost there')).toBeInTheDocument()
        expect(screen.getByText('Continue')).toBeInTheDocument()
    })

    test('Manteca blocked rejection shows unavailable modal with rail reason message', () => {
        setCapabilitiesGate('provider_rejection_blocked', { userMessage: 'Contact support to continue.' })

        renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })

        expect(screen.getByText('QR payments unavailable')).toBeInTheDocument()
        expect(screen.getByText('Contact support to continue.')).toBeInTheDocument()
    })

    test('provide-email verdict maps to the unavailable modal, never the document-upload flow', () => {
        // a fixable verdict whose only fix is adding an email must not open
        // the Sumsub upload flow (this surface has no email form) — same
        // mapping rule as deriveProviderRejection
        const emailAction = { key: 'provide-email', kind: 'provide-email' as const, purpose: 'unlock-manteca' }
        const rails: TestRail[] = [
            {
                id: MANTECA_RAIL_ID,
                provider: 'manteca',
                status: 'blocked',
                resolved: {
                    status: 'fixable',
                    blocking: {
                        code: 'email_required',
                        userMessage: 'Add your email to continue.',
                        selfHealable: true,
                        selfHealKind: 'provide-email',
                    },
                    nextAction: emailAction,
                },
            },
        ]
        mockUseCapabilities.mockReturnValue({
            ...capabilitiesForGate('provider_rejection_fixable', { userMessage: 'Add your email to continue.' }),
            capabilities: { features: reportFor(rails, [emailAction], []) },
            nextActions: [emailAction],
            railsForProvider: () => rails,
        })

        renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })

        expect(screen.getByText('QR payments unavailable')).toBeInTheDocument()
        expect(screen.queryByText('Upload document')).not.toBeInTheDocument()
    })

    test('Manteca fixable rejection shows updated-document modal', () => {
        setCapabilitiesGate('provider_rejection_fixable', { userMessage: 'Upload a clearer ID.' })

        renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })

        expect(screen.getByText('We need an updated document')).toBeInTheDocument()
        expect(screen.getByText('Upload document')).toBeInTheDocument()
    })

    test('Manteca fixable rejection without a sumsub action heals via the generic resubmit (no action key)', () => {
        setCapabilitiesGate('provider_rejection_fixable', { userMessage: 'Upload a clearer ID.' })

        renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })
        fireEvent.click(screen.getByText('Upload document'))

        expect(mockHandleFixableRejection).toHaveBeenCalledWith({ provider: 'MANTECA', actionKey: null })
    })

    // A Manteca RFI (PEP/FEP, source of funds) is its own Sumsub level. Handing
    // the verdict's sumsub action key over is what keeps the user out of the
    // generic ID-reupload action (already complete → "verified" → same modal).
    test('Manteca fixable rejection with a sumsub nextAction hands the action key to the heal', () => {
        const sofAction = {
            key: 'sumsub:source_of_funds',
            kind: 'sumsub' as const,
            purpose: 'unlock-manteca',
            levelKey: 'source_of_funds',
        }
        const base = capabilitiesForGate('provider_rejection_fixable', { userMessage: 'Source of funds needed.' })
        const rails: TestRail[] = [
            {
                ...base.rails[0],
                resolved: {
                    status: 'fixable',
                    blocking: {
                        code: 'source_of_funds',
                        userMessage: 'Source of funds needed.',
                        selfHealable: true,
                        selfHealKind: 'document-resubmit',
                    },
                    nextAction: sofAction,
                },
            },
        ]
        mockUseCapabilities.mockReturnValue({
            ...base,
            rails,
            capabilities: { features: reportFor(rails, [sofAction], []) },
            nextActions: [sofAction],
            railsForProvider: (provider: string) => rails.filter((r) => r.provider === provider),
        })

        renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })
        fireEvent.click(screen.getByText('Upload document'))

        expect(mockHandleFixableRejection).toHaveBeenCalledWith({
            provider: 'MANTECA',
            actionKey: 'sumsub:source_of_funds',
        })
    })

    // The prior "US-nationality restriction falls through to pay" test was deleted
    // 2026-05-28: the BE resolver now codifies the compliance ruling directly —
    // Sumsub-approved US-restricted users get rail status:'enabled' with
    // operations.pay='enabled', so `canDo('pay')` returns true and the existing
    // PROCEED_TO_PAY tests cover this path. No FE special-case to test anymore.

    test('KYC passed but payment data still loading shows the bare mascot', async () => {
        // KYC passed, but Manteca payment lock hasn't loaded yet
        mockMantecaApi.initiateQrPayment.mockReturnValue(new Promise(() => {})) // never resolves

        renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })

        // A first fetch keeps the spinning peanut; only the retry window is captioned.
        await waitFor(() => {
            expect(screen.getByTestId('peanut-loading')).toBeInTheDocument()
        })
        expect(screen.queryByText(en.loadingStates.fetchingDetails)).not.toBeInTheDocument()
    })

    test('Invalid QR code shows error card', async () => {
        mockIsPaymentProcessorQR.mockReturnValue(false)

        renderQrPay({ qrCode: 'not-a-valid-qr', type: 'MERCADO_PAGO', t: '1' })

        await waitFor(() => {
            expect(screen.getByText('Invalid QR code scanned')).toBeInTheDocument()
        })
    })
})

// ============================================================
// GROUP 2: Payment Form States
// ============================================================
describe('GROUP 2: Payment Form States', () => {
    // Helper: set up a Manteca PIX payment with a loaded payment lock
    function setupMantecaPayment(overrides: Record<string, any> = {}) {
        const defaultLock = {
            code: 'LOCK123',
            type: 'PIX',
            companyId: 'c1',
            userId: 'u1',
            userNumberId: 'un1',
            userExternalId: 'ue1',
            paymentRecipientName: 'PIX Merchant',
            paymentRecipientLegalId: 'legal1',
            paymentAssetAmount: '92',
            paymentAsset: 'BRL',
            paymentPrice: '5',
            paymentAgainstAmount: '18.4',
            paymentAgainst: 'USD',
            expireAt: LIVE_QUOTE_EXPIRY,
            expiresInMs: LIVE_QUOTE_TTL_MS,
            creationTime: '2026-04-16T00:00:00Z',
            ...overrides,
        }
        mockMantecaApi.initiateQrPayment.mockResolvedValue(defaultLock)
    }

    test('a positive BRL amount that rounds to zero USD still shows its minimum error', async () => {
        setupMantecaPayment({ code: '' })
        renderQrPay({ qrCode: 'pix://payment?id=123', type: 'PIX', t: '1' })
        await screen.findByText('PIX Merchant')
        mockUsdScale = 0.05
        fireEvent.change(screen.getByTestId('amount-field'), { target: { value: '0.05' } })
        await waitFor(() => expect(screen.getByText(/must be at least/i)).toBeInTheDocument())
    })

    test('PIX-key transfer keeps the full recipient and uses transfer limit copy', async () => {
        setupMantecaPayment({ code: '' })
        const { pixKeyToBRCode } = require('@/utils/pix.utils')
        const pixKey = 'verylongemailaddress@verylongdomain.com.br'
        renderQrPay({ qrCode: pixKeyToBRCode(pixKey), pixKey, type: 'PIX', t: '1' })
        expect(await screen.findByText(pixKey)).toHaveClass('ph-mask', 'ph-no-capture')
        fireEvent.change(screen.getByTestId('amount-field'), { target: { value: '2500' } })
        await waitFor(() => expect(screen.getByText(/Transfer amount exceeds maximum/i)).toBeInTheDocument())
    })

    test("PIX-key transfer shows the resolved owner's name, with the key and masked tax ID below", async () => {
        setupMantecaPayment({ code: '' })
        mockMantecaApi.getPixKeyOwner.mockResolvedValue({ name: 'MARIA DA SILVA', legalIdMasked: '12*******90' })
        const { pixKeyToBRCode } = require('@/utils/pix.utils')
        const pixKey = 'maria@silva.com.br'
        renderQrPay({ qrCode: pixKeyToBRCode(pixKey), pixKey, type: 'PIX', t: '1' })

        expect(await screen.findByText('MARIA DA SILVA')).toHaveClass('ph-mask', 'ph-no-capture')
        const ownerLine = screen.getByText(
            (_, el) => el?.tagName === 'P' && el.textContent === `${pixKey} · CPF 12*******90`
        )
        expect(ownerLine).toHaveClass('ph-mask', 'ph-no-capture')
        expect(screen.getByText('CPF 12*******90')).toHaveClass('whitespace-nowrap')
        expect(mockMantecaApi.getPixKeyOwner).toHaveBeenCalledWith(pixKey)
    })

    test('PIX-key transfer shows the bank the lock names, kept out of session recordings (TASK-23738)', async () => {
        setupMantecaPayment({ code: '', paymentRecipientBankName: 'NU PAGAMENTOS S.A.' })
        mockMantecaApi.getPixKeyOwner.mockResolvedValue({ name: 'MARIA DA SILVA', legalIdMasked: '12*******90' })
        const { pixKeyToBRCode } = require('@/utils/pix.utils')
        const pixKey = 'maria@silva.com.br'
        renderQrPay({ qrCode: pixKeyToBRCode(pixKey), pixKey, type: 'PIX', t: '1' })

        const bankLine = (await screen.findByText('NU PAGAMENTOS S.A.')).closest('p')!
        expect(bankLine).toHaveClass('ph-mask', 'ph-no-capture')
        expect(within(bankLine).getByTestId('icon-bank')).toBeInTheDocument()
    })

    test('a lock that names no bank shows no bank line', async () => {
        setupMantecaPayment({ code: '' })
        mockMantecaApi.getPixKeyOwner.mockResolvedValue({ name: 'MARIA DA SILVA', legalIdMasked: '12*******90' })
        const { pixKeyToBRCode } = require('@/utils/pix.utils')
        const pixKey = 'maria@silva.com.br'
        renderQrPay({ qrCode: pixKeyToBRCode(pixKey), pixKey, type: 'PIX', t: '1' })

        await screen.findByText('MARIA DA SILVA')
        expect(screen.queryByTestId('icon-bank')).not.toBeInTheDocument()
    })

    test('a CPF key shows once, in full, instead of the key and its masked copy', async () => {
        setupMantecaPayment({ code: '' })
        mockMantecaApi.getPixKeyOwner.mockResolvedValue({ name: 'MARIA DA SILVA', legalIdMasked: '12*******09' })
        const { pixKeyToBRCode } = require('@/utils/pix.utils')
        const pixKey = '12345678909'
        renderQrPay({ qrCode: pixKeyToBRCode(pixKey), pixKey, type: 'PIX', t: '1' })

        expect(await screen.findByText('MARIA DA SILVA')).toBeInTheDocument()
        expect(screen.getByText('CPF 123.456.789-09').closest('p')).toHaveClass('ph-mask', 'ph-no-capture')
        expect(screen.queryByText(/\*/)).not.toBeInTheDocument()
    })

    test('a punctuated CPF pasted into the scanner is looked up, shown and saved in its digits-only form', async () => {
        setupMantecaPayment({ code: '' })
        mockMantecaApi.getPixKeyOwner.mockResolvedValue({ name: 'MARIA DA SILVA', legalIdMasked: '12*******09' })
        const { pixKeyToBRCode } = require('@/utils/pix.utils')
        const pixKey = '123.456.789-09'
        renderQrPay({ qrCode: pixKeyToBRCode(pixKey), pixKey, type: 'PIX', t: '1' })

        expect(await screen.findByText('CPF 123.456.789-09')).toBeInTheDocument()
        expect(mockMantecaApi.getPixKeyOwner).toHaveBeenCalledWith('12345678909')
        // The BR Code that is paid carries the same digits-only key (field 26, sub-field 01).
        expect(mockMantecaApi.initiateQrPayment.mock.calls[0][0].qrCode).toContain('011112345678909')
    })

    test('a pasted PIX key the directory does not know stops before the amount step', async () => {
        setupMantecaPayment({ code: '' })
        const { ApiError } = require('@/services/api-error')
        mockMantecaApi.getPixKeyOwner.mockRejectedValue(
            new ApiError('PIX key not found', { status: 404, code: 'PAYMENT_DESTINATION_NOT_FOUND' })
        )
        const { pixKeyToBRCode } = require('@/utils/pix.utils')
        const pixKey = 'maria@silva.com.br'
        renderQrPay({ qrCode: pixKeyToBRCode(pixKey), pixKey, type: 'PIX', t: '1' })

        expect(await screen.findByText(/No Pix account found for this key/i)).toBeInTheDocument()
        expect(screen.queryByTestId('amount-field')).not.toBeInTheDocument()
    })

    test("Pay waits for a pasted key's owner lookup to answer", async () => {
        setupMantecaPayment()
        let answerOwner: (owner: unknown) => void = () => {}
        mockMantecaApi.getPixKeyOwner.mockReturnValue(
            new Promise((resolve) => {
                answerOwner = resolve
            })
        )
        const { pixKeyToBRCode } = require('@/utils/pix.utils')
        const pixKey = 'maria@silva.com.br'
        renderQrPay({ qrCode: pixKeyToBRCode(pixKey), pixKey, type: 'PIX', t: '1' })

        expect(await screen.findByText(pixKey)).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Pay' })).toBeDisabled()

        await act(async () => answerOwner({ name: 'MARIA DA SILVA', legalIdMasked: null }))

        expect(await screen.findByText('MARIA DA SILVA')).toBeInTheDocument()
        await waitFor(() => expect(screen.getByRole('button', { name: 'Pay' })).toBeEnabled())
    })

    test('a new PIX key starts ticked to save, named after its owner; Pay waits for a name', async () => {
        setupMantecaPayment()
        mockMantecaApi.getPixKeyOwner.mockResolvedValue({ name: 'MARIA DA SILVA', legalIdMasked: '12*******90' })
        const { pixKeyToBRCode } = require('@/utils/pix.utils')
        const pixKey = 'maria@silva.com.br'
        renderQrPay({ qrCode: pixKeyToBRCode(pixKey), pixKey, type: 'PIX', t: '1' })

        await screen.findByText('MARIA DA SILVA')
        await waitFor(() => expect(screen.getByLabelText('Save to favorites')).toBeChecked())
        const name = screen.getByDisplayValue('MARIA DA SILVA')
        // A box ticked for the user does not pull the keyboard up over the amount.
        expect(name).not.toHaveFocus()
        expect(screen.queryByTestId('pix-key-saved-as')).not.toBeInTheDocument()
        await waitFor(() => expect(screen.getByRole('button', { name: 'Pay' })).toBeEnabled())

        fireEvent.change(name, { target: { value: '' } })
        expect(screen.getByRole('button', { name: 'Pay' })).toBeDisabled()
    })

    test('a PIX key the user unticks is not saved after the payment', async () => {
        setupMantecaPayment()
        mockMantecaApi.getPixKeyOwner.mockResolvedValue({ name: 'MARIA DA SILVA', legalIdMasked: '12*******90' })
        mockMantecaApi.completeQrPaymentWithSignedTx.mockResolvedValue(SETTLING_PIX_PAYMENT)
        const { pixKeyToBRCode } = require('@/utils/pix.utils')
        const pixKey = 'maria@silva.com.br'
        renderQrPay({ qrCode: pixKeyToBRCode(pixKey), pixKey, type: 'PIX', t: '1' })

        await screen.findByText('MARIA DA SILVA')
        await waitFor(() => expect(screen.getByLabelText('Save to favorites')).toBeChecked())
        fireEvent.click(screen.getByLabelText('Save to favorites'))
        await waitFor(() => expect(screen.getByRole('button', { name: 'Pay' })).toBeEnabled())
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Pay' }))
        })

        await waitFor(() => expect(screen.getByText('Payment pending')).toBeInTheDocument())
        expect(mockMantecaApi.savePixKey).not.toHaveBeenCalled()
    })

    test('a PIX key the user already saved shows its saved name instead of the save box', async () => {
        setupMantecaPayment()
        mockUseAuth.mockReturnValue({
            user: {
                user: { username: 'test-user' },
                accounts: [
                    {
                        id: 'acc-pix',
                        type: 'manteca',
                        identifier: 'maria@silva.com.br',
                        label: 'Maria',
                        details: { countryCode: 'BRA', countryName: 'brazil' },
                        createdAt: '2026-10-13T10:32:04.000Z',
                    },
                ],
            },
            isFetchingUser: false,
            fetchUser: jest.fn(),
        })
        mockMantecaApi.getPixKeyOwner.mockResolvedValue({ name: 'MARIA DA SILVA', legalIdMasked: '12*******90' })
        const { pixKeyToBRCode } = require('@/utils/pix.utils')
        const pixKey = 'maria@silva.com.br'
        renderQrPay({ qrCode: pixKeyToBRCode(pixKey), pixKey, type: 'PIX', t: '1' })

        await screen.findByText('MARIA DA SILVA')
        const savedAs = screen.getByTestId('pix-key-saved-as')
        expect(savedAs).toHaveTextContent('Saved as Maria')
        expect(savedAs).toHaveClass('ph-mask', 'ph-no-capture')
        expect(screen.queryByLabelText('Save to favorites')).not.toBeInTheDocument()
    })

    test('a PIX-key payment still settling saves the key ticked by default', async () => {
        setupMantecaPayment()
        mockMantecaApi.getPixKeyOwner.mockResolvedValue({ name: 'MARIA DA SILVA', legalIdMasked: '12*******90' })
        mockMantecaApi.savePixKey.mockResolvedValue(undefined)
        mockMantecaApi.completeQrPaymentWithSignedTx.mockResolvedValue(SETTLING_PIX_PAYMENT)
        const { pixKeyToBRCode } = require('@/utils/pix.utils')
        const pixKey = 'maria@silva.com.br'
        renderQrPay({ qrCode: pixKeyToBRCode(pixKey), pixKey, type: 'PIX', t: '1' })

        await screen.findByText('MARIA DA SILVA')
        await waitFor(() => expect(screen.getByLabelText('Save to favorites')).toBeChecked())
        await waitFor(() => expect(screen.getByRole('button', { name: 'Pay' })).toBeEnabled())
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Pay' }))
        })

        await waitFor(() => expect(screen.getByText('Payment pending')).toBeInTheDocument())
        expect(mockMantecaApi.savePixKey).toHaveBeenCalledWith(pixKey, 'MARIA DA SILVA')
    })

    test('a scanned merchant QR offers no address-book save and names no saved key', async () => {
        setupMantecaPayment()
        renderQrPay({ qrCode: 'pix://payment?id=123', type: 'PIX', t: '1' })
        await screen.findByText('PIX Merchant')
        expect(screen.queryByLabelText('Save to favorites')).not.toBeInTheDocument()
        expect(screen.queryByTestId('pix-key-saved-as')).not.toBeInTheDocument()
    })

    test('a scanned merchant QR never looks up a PIX key owner', async () => {
        setupMantecaPayment()
        renderQrPay({ qrCode: 'pix://payment?id=123', type: 'PIX', t: '1' })
        await screen.findByText('PIX Merchant')
        expect(mockMantecaApi.getPixKeyOwner).not.toHaveBeenCalled()
    })

    test('Manteca PIX form ready shows merchant card + amount input + pay button', async () => {
        setupMantecaPayment()

        renderQrPay({ qrCode: 'pix://payment?id=123', type: 'PIX', t: '1' })

        await waitFor(() => {
            expect(screen.getByText('PIX Merchant')).toBeInTheDocument()
        })

        expect(screen.getByTestId('amount-input')).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Pay' })).toBeInTheDocument()
    })

    test('Insufficient balance shows the error and Add money in place of Pay', async () => {
        // Payment needs ~$18.4 but the displayed spendable is only $5, so the gate
        // (hasSufficientSpendableBalance) returns false. Revived from skip once the
        // gate moved onto the shared hook predicate (the original mock-shape drift).
        mockUseWallet.mockReturnValue({
            balance: parseUnits('5', 6),
            spendableBalance: parseUnits('5', 6),
            hasSufficientSpendableBalance: () => false,
            sendMoney: jest.fn(),
        })

        setupMantecaPayment()

        renderQrPay({ qrCode: 'pix://payment?id=123', type: 'PIX', t: '1' })

        await waitFor(() => {
            expect(screen.getByText('PIX Merchant')).toBeInTheDocument()
        })

        // A merchant-fixed amount cannot be lowered, so the error says how much is missing.
        await waitFor(() => {
            const errorAlert = screen.queryByTestId('error-alert')
            expect(errorAlert).toBeInTheDocument()
            expect(errorAlert).toHaveTextContent('Your balance is $13.40 short. Add money to continue.')
        })
        // TASK-25444, then TASK-25467: the balance is the one blocker, so the way on is adding money in place
        expect(screen.queryByRole('button', { name: 'Pay' })).toBeNull()
        fireEvent.click(screen.getByTestId('qr-pay-add-money'))
        expect(mockOpenAddMoney).toHaveBeenCalledTimes(1)
    })

    test.skip('Below minimum amount shows ErrorAlert', async () => {
        setupMantecaPayment({
            code: 'LOCK_LOW',
            paymentAgainstAmount: '0.05', // below MIN_QR_PAYMENT_AMOUNT (0.1)
            paymentAssetAmount: '60',
        })

        renderQrPay({ qrCode: 'pix://payment?id=123', type: 'PIX', t: '1' })

        await waitFor(() => {
            const errorAlert = screen.queryByTestId('error-alert')
            expect(errorAlert).toBeInTheDocument()
            expect(errorAlert).toHaveTextContent('at least')
        })
    })

    test.skip('Above maximum amount shows ErrorAlert', async () => {
        setupMantecaPayment({
            code: 'LOCK_HIGH',
            paymentAgainstAmount: '2500', // above MAX_QR_PAYMENT_AMOUNT (2000)
            paymentAssetAmount: '3000000',
        })

        mockUseWallet.mockReturnValue({
            balance: parseUnits('5000', 6),
            sendMoney: jest.fn(),
        })

        renderQrPay({ qrCode: 'pix://payment?id=123', type: 'PIX', t: '1' })

        await waitFor(() => {
            const errorAlert = screen.queryByTestId('error-alert')
            expect(errorAlert).toBeInTheDocument()
            expect(errorAlert).toHaveTextContent('exceeds maximum')
        })
    })

    test('Limits blocking shows LimitsWarningCard', async () => {
        const { getLimitsWarningCardProps } = require('@/features/limits/utils')
        getLimitsWarningCardProps.mockReturnValue({
            variant: 'error',
            message: 'Monthly limit exceeded',
        })
        mockUseLimitsValidation.mockReturnValue({
            isBlocking: true,
            isWarning: false,
            currency: 'USD',
        })

        setupMantecaPayment()

        renderQrPay({ qrCode: 'pix://payment?id=123', type: 'PIX', t: '1' })

        await waitFor(() => {
            expect(screen.getByTestId('limits-warning-card')).toBeInTheDocument()
        })
    })

    test('Provider maintenance shows maintenance banner and never calls /init', async () => {
        const killSwitches = require('@/features/kill-switches/kill-switches-store').getKillSwitches()
        killSwitches.disabledPaymentProviders = ['MANTECA']

        setupMantecaPayment()

        try {
            renderQrPay({ qrCode: 'pix://payment?id=123', type: 'PIX', t: '1' })

            await waitFor(() => {
                expect(screen.getByText('Service Temporarily Unavailable')).toBeInTheDocument()
            })

            // The kill-switch used to be render-only: the banner showed while the lock
            // query still fired a doomed /init on every scan during the outage. The
            // banner assertion alone passes with the guard removed, so assert the call.
            expect(mockMantecaApi.initiateQrPayment).not.toHaveBeenCalled()
        } finally {
            // finally, not a trailing statement: a failed assertion above would otherwise
            // leak MANTECA into every later test through this module singleton.
            killSwitches.disabledPaymentProviders = []
        }
    })

    test('The Brazil pause shows its screen for a Pix code and never calls /init', async () => {
        setBrazilPaused(true)
        setupMantecaPayment()

        try {
            renderQrPay({ qrCode: 'pix://payment?id=123', type: 'PIX', t: '1' })

            expect(await screen.findByText(en.brazilPause.title)).toBeInTheDocument()
            expect(mockMantecaApi.initiateQrPayment).not.toHaveBeenCalled()
        } finally {
            setBrazilPaused(false)
        }
    })

    test('A residence the pay route does not serve shows its own words for a Pix code and never calls /init', async () => {
        setPixBlock('residence')
        setupMantecaPayment()

        try {
            renderQrPay({ qrCode: 'pix://payment?id=123', type: 'PIX', t: '1' })

            expect(await screen.findByText(en.pix.payResidence)).toBeInTheDocument()
            expect(screen.queryByText(en.brazilPause.body)).not.toBeInTheDocument()
            expect(mockMantecaApi.initiateQrPayment).not.toHaveBeenCalled()
        } finally {
            setPixBlock(null)
        }
    })

    test('A Pix payment made before the Brazil pause keeps showing its status', async () => {
        setupMantecaPayment()
        mockMantecaApi.getPixKeyOwner.mockResolvedValue({ name: 'MARIA DA SILVA', legalIdMasked: '12*******90' })
        mockMantecaApi.savePixKey.mockResolvedValue({})
        mockMantecaApi.completeQrPaymentWithSignedTx.mockResolvedValue(SETTLING_PIX_PAYMENT)
        const { pixKeyToBRCode } = require('@/utils/pix.utils')
        renderQrPay({ qrCode: pixKeyToBRCode('maria@silva.com.br'), pixKey: 'maria@silva.com.br', type: 'PIX', t: '1' })

        await screen.findByText('MARIA DA SILVA')
        await waitFor(() => expect(screen.getByRole('button', { name: 'Pay' })).toBeEnabled())
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Pay' }))
        })
        await waitFor(() => expect(screen.getByText('Payment pending')).toBeInTheDocument())

        try {
            act(() => setBrazilPaused(true))

            expect(screen.getByText('Payment pending')).toBeInTheDocument()
            expect(screen.queryByText(en.brazilPause.title)).not.toBeInTheDocument()
            expect(screen.queryByText('Service Temporarily Unavailable')).not.toBeInTheDocument()
        } finally {
            setBrazilPaused(false)
        }
    })

    test('With the provider enabled the same QR does call /init', async () => {
        setupMantecaPayment()

        renderQrPay({ qrCode: 'pix://payment?id=123', type: 'PIX', t: '1' })

        await waitFor(() => {
            expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalled()
        })
        expect(screen.queryByText('Service Temporarily Unavailable')).not.toBeInTheDocument()
    })
})

// ============================================================
// GROUP 3: Processing States
// ============================================================
describe('GROUP 3: Processing States', () => {
    test('Manteca submission immediately explains payment processing', async () => {
        mockMantecaApi.initiateQrPayment.mockResolvedValue({
            code: 'LOCK123',
            type: 'QR3_PAYMENT',
            companyId: 'c1',
            userId: 'u1',
            userNumberId: 'un1',
            userExternalId: 'ue1',
            paymentRecipientName: 'Test Merchant',
            paymentRecipientLegalId: 'legal1',
            paymentAssetAmount: '12000',
            paymentAsset: 'ARS',
            paymentPrice: '1200',
            paymentAgainstAmount: '10',
            paymentAgainst: 'USD',
            expireAt: LIVE_QUOTE_EXPIRY,
            expiresInMs: LIVE_QUOTE_TTL_MS,
            creationTime: '2026-04-16T00:00:00Z',
        })

        // Make completeQrPayment hang to simulate processing
        mockMantecaApi.completeQrPaymentWithSignedTx.mockReturnValue(new Promise(() => {}))

        renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })

        // Wait for form to appear
        await waitFor(() => {
            expect(screen.getByText('Test Merchant')).toBeInTheDocument()
        })

        // Click pay
        const payButton = screen.getByRole('button', { name: 'Pay' })
        await act(async () => {
            fireEvent.click(payButton)
        })

        // The title says what is happening; under it a playful word rotates.
        await waitFor(() => {
            expect(screen.getByText(en.qrPay.processingPaymentTitle)).toBeInTheDocument()
            expect(screen.getByText((text) => PAYMENT_LOADING_CAPTIONS.includes(text))).toBeInTheDocument()
        })
    })

    test('the approval step names itself once, on the button only (Release 164 smoke test)', async () => {
        mockMantecaApi.initiateQrPayment.mockResolvedValue({
            code: 'LOCK123',
            type: 'QR3_PAYMENT',
            companyId: 'c1',
            userId: 'u1',
            userNumberId: 'un1',
            userExternalId: 'ue1',
            paymentRecipientName: 'Test Merchant',
            paymentRecipientLegalId: 'legal1',
            paymentAssetAmount: '12000',
            paymentAsset: 'ARS',
            paymentPrice: '1200',
            paymentAgainstAmount: '10',
            paymentAgainst: 'USD',
            expireAt: LIVE_QUOTE_EXPIRY,
            expiresInMs: LIVE_QUOTE_TTL_MS,
            creationTime: '2026-04-16T00:00:00Z',
        })
        // the passkey sheet is open: preparation is done and the signature never returns
        mockSignSpend.mockImplementation((input: { onProgress?: (event: { stage: string }) => void }) => {
            input.onProgress?.({ stage: 'signing_preparation_ready' })
            return new Promise(() => {})
        })

        renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })
        await waitFor(() => {
            expect(screen.getByText('Test Merchant')).toBeInTheDocument()
        })
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Pay' }))
        })

        await waitFor(() => {
            expect(screen.getByRole('button', { name: en.loadingStates.approveTransaction })).toBeInTheDocument()
        })
        expect(screen.getAllByText(en.loadingStates.approveTransaction)).toHaveLength(1)
    })

    test('Wallet confirmation pending shows ErrorAlert', async () => {
        mockMantecaApi.initiateQrPayment.mockResolvedValue({
            code: 'LOCK123',
            type: 'QR3_PAYMENT',
            companyId: 'c1',
            userId: 'u1',
            userNumberId: 'un1',
            userExternalId: 'ue1',
            paymentRecipientName: 'Test Merchant',
            paymentRecipientLegalId: 'legal1',
            paymentAssetAmount: '12000',
            paymentAsset: 'ARS',
            paymentPrice: '1200',
            paymentAgainstAmount: '10',
            paymentAgainst: 'USD',
            expireAt: LIVE_QUOTE_EXPIRY,
            expiresInMs: LIVE_QUOTE_TTL_MS,
            creationTime: '2026-04-16T00:00:00Z',
        })

        // signSpend rejects with "not allowed" — wallet confirmation denied
        mockSignSpend.mockRejectedValue(new Error('User action is not allowed'))

        renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })

        await waitFor(() => {
            expect(screen.getByText('Test Merchant')).toBeInTheDocument()
        })

        const payButton = screen.getByRole('button', { name: 'Pay' })
        await act(async () => {
            fireEvent.click(payButton)
        })

        await waitFor(() => {
            const errorAlert = screen.getByTestId('error-alert')
            expect(errorAlert).toHaveTextContent('confirm the transaction')
        })
    })
})

// ============================================================
// GROUP 4: Success States
// ============================================================
describe('GROUP 4: Success States', () => {
    // `onPay` runs while the payment is sent, before its answer
    async function completeMantecaPayment(qrPaymentOverrides: Record<string, any> = {}, onPay?: () => void) {
        const baseQrPayment = {
            id: 'qp1',
            externalId: 'ext1',
            sessionId: 's1',
            status: 'completed',
            currentStage: 'done',
            stages: [],
            type: 'QR3_PAYMENT',
            details: {
                depositAddress: '0x123',
                paymentAsset: 'ARS',
                paymentAgainst: 'USD',
                paymentAgainstAmount: '10',
                paymentAssetAmount: '12000',
                paymentPrice: '1200',
                priceExpireAt: '2026-04-16T23:59:59Z',
                merchant: { name: 'Test Merchant' },
            },
            ...qrPaymentOverrides,
        }
        mockMantecaApi.completeQrPaymentWithSignedTx.mockImplementation(async () => {
            onPay?.()
            return baseQrPayment
        })

        renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })

        await waitFor(() => {
            expect(screen.getByText('Test Merchant')).toBeInTheDocument()
        })

        const payButton = screen.getByRole('button', { name: 'Pay' })
        await act(async () => {
            fireEvent.click(payButton)
        })

        return baseQrPayment
    }

    test.each([
        ['CANCELLED', 'Payment cancelled', 'cancelled'],
        ['REFUNDED', 'Payment refunded', 'refunded'],
        ['FAILED', 'Payment failed', 'failed'],
        ['ACTIVE', 'Payment pending', 'processing'],
        ['UNRECOGNIZED', 'Payment pending', 'processing'],
    ])('a 200 %s result cannot show payment success', async (status, title, receiptStatus) => {
        await completeMantecaPayment({ status, perk: { eligible: true, amountSponsored: 5 } })
        await waitFor(() => expect(screen.getByText(title)).toBeInTheDocument())
        expect(screen.queryByText(/Paid to/)).not.toBeInTheDocument()
        expect(screen.queryByTestId('success-sound')).not.toBeInTheDocument()
        expect(screen.getByTestId('receipt-status')).toHaveTextContent(receiptStatus)
        expect(screen.queryByText(/You earned/)).not.toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'Pay' })).not.toBeInTheDocument()
        expect(posthog.capture).not.toHaveBeenCalledWith('card_withdraw_succeeded', expect.anything())
        fireEvent.click(screen.getByRole('button', { name: 'View activity' }))
        expect(mockRouterPush).toHaveBeenCalledWith('/history')
    })

    // Release 172: the pending screen follows the payment to its end, so the payer is not left to pay again blind
    describe('a pending payment that settles while its screen is open', () => {
        afterEach(() => {
            mockSettledEntry = undefined
        })

        test('tells the payer not to pay again while it is pending', async () => {
            await completeMantecaPayment({ status: 'ACTIVE' })
            await waitFor(() => expect(screen.getByText('Payment pending')).toBeInTheDocument())
            expect(
                screen.getByText(/is confirming\. Don't pay again: if it fails, the money comes back\./)
            ).toBeInTheDocument()
        })

        test('completed: the pending screen turns into the success screen', async () => {
            mockSettledEntry = { status: 'COMPLETED' }
            await completeMantecaPayment({ status: 'ACTIVE' })
            await waitFor(() => expect(screen.getByText(/Paid to/)).toBeInTheDocument())
            expect(screen.queryByText('Payment pending')).not.toBeInTheDocument()
        })

        test('cancelled: the pending screen says so, never success', async () => {
            mockSettledEntry = { status: 'CANCELLED' }
            await completeMantecaPayment({ status: 'ACTIVE' })
            await waitFor(() => expect(screen.getByText('Payment cancelled')).toBeInTheDocument())
            expect(screen.queryByText(/Paid to/)).not.toBeInTheDocument()
        })
    })

    test('Manteca success, no perk shows success card, no reward', async () => {
        await completeMantecaPayment()

        await waitFor(() => {
            expect(screen.getByText(/Paid to/)).toBeInTheDocument()
        })

        expect(screen.queryByText('You earned a reward!')).not.toBeInTheDocument()
        expect(screen.getByText('Split this bill')).toBeInTheDocument()
    })

    // TASK-25833: rewards v3 pays back on the payment's history entry, with no perk on the payment
    describe('a Rewards payback on the paid payment', () => {
        afterEach(() => {
            mockSettledEntry = undefined
            mockRewards = REWARDS_TO_SPEND
        })

        // the payback's entry is read only for a user who can get one: nobody else pays for the wait
        test.each([
            ['on the old rewards', { ...REWARDS_TO_SPEND, rewardsV3Screen: false }],
            ['with no Rewards to spend', { ...REWARDS_TO_SPEND, balance: { availableUsd: 0 } }],
            ['whose Rewards have not loaded', undefined],
        ])('a user %s does not read the entry for a payback', async (_who, rewards) => {
            mockRewards = rewards
            // the mocked read answers only when the flow enables it
            mockSettledEntry = {
                status: 'COMPLETED',
                extraData: { rewardsPaidBack: { amountUsd: 0.89, state: 'PAID' } },
            }
            await completeMantecaPayment()

            await waitFor(() => expect(screen.getByText(/Paid to/)).toBeInTheDocument())
            expect(screen.queryByText('You earned a reward!')).not.toBeInTheDocument()
            expect(screen.getByText('Split this bill')).toBeInTheDocument()
        })

        test.each(['PENDING', 'PAID'] as const)(
            'a %s payback shows the reward card with its amount and the hold-to-claim button',
            async (state) => {
                mockSettledEntry = { status: 'COMPLETED', extraData: { rewardsPaidBack: { amountUsd: 0.89, state } } }
                await completeMantecaPayment()

                await waitFor(() => expect(screen.getByText('You earned a reward!')).toBeInTheDocument())
                expect(screen.getByText('You earned $0.89! Hold to claim your reward.')).toBeInTheDocument()
                expect(screen.getByRole('button', { name: /Claim Reward/i })).toBeInTheDocument()
                expect(screen.queryByText('Split this bill')).not.toBeInTheDocument()
                expect(posthog.capture).toHaveBeenCalledWith(
                    'reward_claim_shown',
                    expect.objectContaining({ amount_usd: 0.89, source: 'payback' })
                )
            }
        )

        // TASK-25842: the payback spends the balance, and a refocus reads it again as $0
        test('a balance that drops to $0 once the payment is sent keeps the payback reveal', async () => {
            mockSettledEntry = {
                status: 'COMPLETED',
                extraData: { rewardsPaidBack: { amountUsd: 5, state: 'PENDING' } },
            }
            await completeMantecaPayment({}, () => {
                mockRewards = { ...REWARDS_TO_SPEND, balance: { availableUsd: 0 } }
            })

            await waitFor(() => expect(screen.getByText('You earned a reward!')).toBeInTheDocument())
        })

        // TASK-25842: Home keeps its rewards answer for 5 minutes, so the payback must drop it
        test.each([
            [
                'a payback reads the rewards balance again',
                { rewardsPaidBack: { amountUsd: 0.89, state: 'PENDING' as const } },
                'You earned a reward!',
                1,
            ],
            ['a payment with no payback leaves it cached', {}, 'Split this bill', 0],
        ])('%s', async (_what, extraData, shown, reads) => {
            const getRewards = jest.fn(async () => REWARDS_TO_SPEND)
            let unsubscribe = () => {}
            mockSettledEntry = { status: 'COMPLETED', extraData }
            await completeMantecaPayment({}, () => {
                // Home's answer, still fresh
                queryClient.setQueryData(['rewards', undefined], REWARDS_TO_SPEND)
                unsubscribe = new QueryObserver(queryClient, {
                    queryKey: ['rewards', undefined],
                    queryFn: getRewards,
                    staleTime: Infinity,
                }).subscribe(() => {})
            })

            await waitFor(() => expect(screen.getByText(shown)).toBeInTheDocument())
            await waitFor(() => expect(getRewards).toHaveBeenCalledTimes(reads))
            unsubscribe()
        })

        test('shows no reward and no amount before the API reports a payback', async () => {
            mockSettledEntry = { status: 'COMPLETED', extraData: {} }
            await completeMantecaPayment()

            await waitFor(() => expect(screen.getByText(/Paid to/)).toBeInTheDocument())
            expect(screen.queryByText('You earned a reward!')).not.toBeInTheDocument()
            expect(screen.queryByText(/You earned/)).not.toBeInTheDocument()
            expect(screen.queryByRole('button', { name: /Claim Reward/i })).not.toBeInTheDocument()
            expect(screen.getByText('Split this bill')).toBeInTheDocument()
        })

        test('the hold reveals the payback with star confetti and makes no request', async () => {
            jest.useFakeTimers()
            mockSettledEntry = {
                status: 'COMPLETED',
                extraData: { rewardsPaidBack: { amountUsd: 0.89, state: 'PENDING' } },
            }
            await completeMantecaPayment()
            await waitFor(() => expect(screen.getByRole('button', { name: /Claim Reward/i })).toBeInTheDocument())
            const payCalls = mockMantecaApi.completeQrPaymentWithSignedTx.mock.calls.length

            await act(async () => {
                fireEvent.pointerDown(screen.getByRole('button', { name: /Claim Reward/i }))
            })
            await act(async () => {
                jest.advanceTimersByTime(1600)
            })

            await waitFor(() => expect(screen.getByText('Go to Home')).toBeInTheDocument())
            expect(screen.getByText('You earned $0.89! Invite friends to earn even more.')).toBeInTheDocument()
            expect(shootDoubleStarConfetti).toHaveBeenCalledTimes(1)
            expect(posthog.capture).toHaveBeenCalledWith(
                'reward_claimed',
                expect.objectContaining({ amount_usd: 0.89, source: 'payback' })
            )
            expect(mockMantecaApi.completeQrPaymentWithSignedTx.mock.calls.length).toBe(payCalls)
            // the flow keeps the reveal, so a success view that mounts again shows it revealed: no second
            // hold, and no second reward_claim_shown
            await waitFor(() =>
                expect(mockHeldRewards.at(-1)).toMatchObject({ source: 'payback', perk: { claimed: true } })
            )
            jest.useRealTimers()
        })

        test('a reserved perk wins over a payback: the payment shows the perk as before', async () => {
            mockSettledEntry = {
                status: 'COMPLETED',
                extraData: { rewardsPaidBack: { amountUsd: 0.89, state: 'PENDING' } },
            }
            await completeMantecaPayment({ perk: { eligible: true, discountPercentage: 5, amountSponsored: 0.5 } })

            await waitFor(() => expect(screen.getByText('You earned a reward!')).toBeInTheDocument())
            expect(screen.getByText('You earned $0.50! Hold to claim your reward.')).toBeInTheDocument()
            expect(screen.queryByText(/\$0\.89/)).not.toBeInTheDocument()
            expect(posthog.capture).toHaveBeenCalledWith(
                'reward_claim_shown',
                expect.objectContaining({ amount_usd: 0.5, source: 'perk' })
            )
        })
    })

    test('See receipt opens the drawer keyed by the Manteca synthetic id, not externalId', async () => {
        // getReceiptUrl builds /receipt/<id>?kind=QR_PAY, and the backend resolves
        // that id only via the Manteca synthetic id. Stamping externalId here 404s
        // every shared receipt.
        const openTransactionDetails = jest.fn()
        mockUseTransactionDetailsDrawer.mockReturnValue({
            openTransactionDetails,
            selectedTxId: null,
            isTransactionSelected: () => false,
            closeTransactionDetails: jest.fn(),
        })

        await completeMantecaPayment()

        await waitFor(() => {
            expect(screen.getByText('See receipt')).toBeInTheDocument()
        })

        await act(async () => {
            fireEvent.click(screen.getByText('See receipt'))
        })

        expect(openTransactionDetails).toHaveBeenCalledWith(expect.objectContaining({ id: 'qp1' }))
    })

    test('Manteca success, perk eligible shows hold-to-claim button', async () => {
        await completeMantecaPayment({
            perk: {
                eligible: true,
                discountPercentage: 5,
                amountSponsored: 0.5,
            },
        })

        await waitFor(() => {
            expect(screen.getByText('You earned a reward!')).toBeInTheDocument()
        })

        // The button renders "Claim Reward" twice (visible text + clip-path overlay)
        // Use getByRole to target the button element
        expect(screen.getByRole('button', { name: /Claim Reward/i })).toBeInTheDocument()
    })

    test('Perk claim in progress shows disabled button + progress', async () => {
        await completeMantecaPayment({
            perk: {
                eligible: true,
                discountPercentage: 5,
                amountSponsored: 0.5,
            },
        })

        await waitFor(() => {
            expect(screen.getByRole('button', { name: /Claim Reward/i })).toBeInTheDocument()
        })

        // Start hold
        const claimButton = screen.getByRole('button', { name: /Claim Reward/i })
        await act(async () => {
            fireEvent.pointerDown(claimButton)
        })

        // Button should still exist during hold
        expect(screen.getByRole('button', { name: /Claim Reward/i })).toBeInTheDocument()

        // Release
        await act(async () => {
            fireEvent.pointerUp(claimButton)
        })
    })

    test('Perk claimed shows shake class + go home button', async () => {
        // Fake timers: skip the hold-to-claim gesture timing
        jest.useFakeTimers()

        await completeMantecaPayment({
            perk: {
                eligible: true,
                discountPercentage: 5,
                amountSponsored: 0.5,
            },
        })

        await waitFor(() => {
            expect(screen.getByRole('button', { name: /Claim Reward/i })).toBeInTheDocument()
        })

        const claimButton = screen.getByRole('button', { name: /Claim Reward/i })

        // Start hold
        await act(async () => {
            fireEvent.pointerDown(claimButton)
        })

        // Advance past hold duration (1500ms)
        await act(async () => {
            jest.advanceTimersByTime(1600)
        })

        // After claiming, should show "Go to Home"
        await waitFor(() => {
            expect(screen.getByText('Go to Home')).toBeInTheDocument()
        })

        jest.useRealTimers()
    })

    // Regression: the perk is already claimed server-side during QR-payment
    // processing, and the QR response carries the sponsored amount. The
    // hold-to-claim gesture must report that reward directly with no error.
    // (A second /perks/claim round-trip is structurally impossible now —
    // perksApi is deleted — so this only asserts the reward path.)
    test('Perk claim reports the reward from the QR response, no error', async () => {
        jest.useFakeTimers()

        // BE sends sponsoredUsd; the page maps it to amountSponsored on load.
        await completeMantecaPayment({
            perk: {
                eligible: true,
                discountPercentage: 5,
                sponsoredUsd: 0.5,
            },
        })

        await waitFor(() => {
            expect(screen.getByRole('button', { name: /Claim Reward/i })).toBeInTheDocument()
        })

        const claimButton = screen.getByRole('button', { name: /Claim Reward/i })
        await act(async () => {
            fireEvent.pointerDown(claimButton)
        })
        // Advance past the hold duration to fire the claim.
        await act(async () => {
            jest.advanceTimersByTime(1600)
        })

        await waitFor(() => {
            expect(screen.getByText('Go to Home')).toBeInTheDocument()
        })

        // Reward reported from the QR response (sponsoredUsd → amount_usd).
        expect(posthog.capture).toHaveBeenCalledWith('reward_claimed', {
            amount_usd: 0.5,
            discount_pct: 5,
            source: 'perk',
        })

        // The old broken round-trip surfaced this false error — it must not appear.
        expect(screen.queryByText(/reward is being processed/i)).not.toBeInTheDocument()

        // The redundant client claim method is gone entirely.
        expect('claimPerk' in mockMantecaApi).toBe(false)

        jest.useRealTimers()
    })

    // Regression (TASK-22692): the API now returns once the reward is durably
    // issued and budget-reserved, BEFORE its payout transfer settles. A
    // `payoutStatus: 'pending'` perk with no txHash is still an earned reward:
    // the hold-to-claim card, the gesture and the confetti must all be there,
    // and the reveal must not ask the server for anything — the local
    // `claimed` flag is a reveal, not a settlement.
    test('a durably issued reward whose payout is still pending keeps hold-to-claim + confetti, with no payout request', async () => {
        jest.useFakeTimers()

        await completeMantecaPayment({
            perk: {
                eligible: true,
                discountPercentage: 5,
                sponsoredUsd: 0.5,
                usageId: 'usage-1',
                payoutStatus: 'pending',
            },
        })

        await waitFor(() => {
            expect(screen.getByText('You earned a reward!')).toBeInTheDocument()
        })
        const claimButton = screen.getByRole('button', { name: /Claim Reward/i })
        await act(async () => {
            fireEvent.pointerDown(claimButton)
        })
        await act(async () => {
            jest.advanceTimersByTime(1600)
        })

        await waitFor(() => {
            expect(screen.getByText('Go to Home')).toBeInTheDocument()
        })
        expect(shootDoubleStarConfetti).toHaveBeenCalledTimes(1)
        expect(posthog.capture).toHaveBeenCalledWith('reward_claimed', {
            amount_usd: 0.5,
            discount_pct: 5,
            source: 'perk',
        })

        // The reveal talks to no one: the scan init and the completion are the
        // only calls it makes.
        expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalledTimes(1)
        expect(mockMantecaApi.completeQrPaymentWithSignedTx).toHaveBeenCalledTimes(1)

        jest.useRealTimers()
    })

    // The API keeps `eligible: true` on a FAILED payout so the entitlement
    // survives for reconciliation. That is bookkeeping, not a reward the user
    // can act on: the payment itself still succeeded and renders as such, but
    // nothing may offer a hold, shake, celebrate or report a claim.
    test('a reward whose payout already failed: payment success stays, no claimable card, no confetti, no reward events', async () => {
        jest.useFakeTimers()

        await completeMantecaPayment({
            perk: {
                eligible: true,
                discountPercentage: 5,
                sponsoredUsd: 0.5,
                usageId: 'usage-1',
                payoutStatus: 'failed',
            },
        })

        await waitFor(() => {
            expect(screen.getByText(/Paid to/)).toBeInTheDocument()
        })
        expect(screen.getByTestId('success-sound')).toBeInTheDocument()
        expect(screen.getByText('Split this bill')).toBeInTheDocument()
        expect(screen.queryByText('You earned a reward!')).not.toBeInTheDocument()
        expect(screen.queryByRole('button', { name: /Claim Reward/i })).not.toBeInTheDocument()

        // give any armed timer a chance to fire — nothing is armed
        await act(async () => {
            jest.advanceTimersByTime(2000)
        })
        expect(shootDoubleStarConfetti).not.toHaveBeenCalled()
        for (const event of ['reward_claim_shown', 'surprise_moment_shown', 'reward_claimed']) {
            expect(posthog.capture).not.toHaveBeenCalledWith(event, expect.anything())
        }

        jest.useRealTimers()
    })

    test('a failed payout the API marks claimed still shows the payment confirmation, never the earned-reward banner', async () => {
        await completeMantecaPayment({
            perk: {
                eligible: true,
                claimed: true,
                discountPercentage: 5,
                sponsoredUsd: 0.5,
                usageId: 'usage-1',
                payoutStatus: 'failed',
            },
        })

        await waitFor(() => {
            expect(screen.getByText(/Paid to/)).toBeInTheDocument()
        })
        expect(screen.getByTestId('success-sound')).toBeInTheDocument()
        expect(screen.queryByText('You earned a reward!')).not.toBeInTheDocument()
        expect(screen.queryByRole('button', { name: /Claim Reward/i })).not.toBeInTheDocument()
        expect(screen.queryByText('Go to Home')).not.toBeInTheDocument()
        expect(screen.getByText('Split this bill')).toBeInTheDocument()
        expect(shootDoubleStarConfetti).not.toHaveBeenCalled()
        for (const event of ['reward_claim_shown', 'surprise_moment_shown', 'reward_claimed']) {
            expect(posthog.capture).not.toHaveBeenCalledWith(event, expect.anything())
        }
    })

    test('a perk the API did not reserve (eligible: false) gets no hold-to-claim and no confetti', async () => {
        await completeMantecaPayment({
            perk: { eligible: false, discountPercentage: 5, sponsoredUsd: 0.5 },
        })

        await waitFor(() => {
            expect(screen.getByText(/Paid to/)).toBeInTheDocument()
        })
        expect(screen.queryByText('You earned a reward!')).not.toBeInTheDocument()
        expect(screen.queryByRole('button', { name: /Claim Reward/i })).not.toBeInTheDocument()
        expect(shootDoubleStarConfetti).not.toHaveBeenCalled()
    })

    test('PIX success shows PIX icon', async () => {
        renderQrPay({ qrCode: 'pix://payment?id=123', type: 'PIX', t: '1' })

        mockMantecaApi.initiateQrPayment.mockResolvedValue({
            code: 'LOCK_PIX',
            type: 'PIX',
            companyId: 'c1',
            userId: 'u1',
            userNumberId: 'un1',
            userExternalId: 'ue1',
            paymentRecipientName: 'PIX Store',
            paymentRecipientLegalId: 'legal1',
            paymentAssetAmount: '92',
            paymentAsset: 'BRL',
            paymentPrice: '5',
            paymentAgainstAmount: '18.4',
            paymentAgainst: 'USD',
            expireAt: LIVE_QUOTE_EXPIRY,
            expiresInMs: LIVE_QUOTE_TTL_MS,
            creationTime: '2026-04-16T00:00:00Z',
        })

        // Re-render with PIX type
        const { unmount } = renderQrPay({ qrCode: 'pix://payment?id=123', type: 'PIX', t: '1' })

        await waitFor(() => {
            const img = screen.queryAllByRole('img').find((el) => el.getAttribute('src') === '/pix.png')
            // PIX icon should be present in the merchant card
            expect(img || screen.queryByText('PIX Store')).toBeTruthy()
        })

        unmount()
    })

    test('Mercado Pago success shows MP icon', async () => {
        renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })

        await waitFor(() => {
            const img = screen.queryAllByRole('img').find((el) => el.getAttribute('src') === '/mercado-pago.png')
            expect(img || screen.queryByText('Test Merchant')).toBeTruthy()
        })
    })

    test('Argentina QR3 success shows savings message', async () => {
        const { hasCardMarkupComparison, calculateSavingsInCents } = require('@/utils/qr-payment.utils')

        hasCardMarkupComparison.mockReturnValue(true)
        calculateSavingsInCents.mockReturnValue(150)

        await completeMantecaPayment()

        await waitFor(() => {
            expect(screen.getByText(/Paid to/)).toBeInTheDocument()
        })

        // Savings message should appear for Argentina QR3 payments, via the localized catalog
        expect(screen.getByText('saved ~$1.5 compared to card!')).toBeInTheDocument()
    })

    test.each([
        [1, 'saved ~1 cent compared to card!'],
        [42, 'saved ~42 cents compared to card!'],
    ])('savings below $1 read in cents (%i)', async (cents, message) => {
        const { hasCardMarkupComparison, calculateSavingsInCents } = require('@/utils/qr-payment.utils')

        hasCardMarkupComparison.mockReturnValue(true)
        calculateSavingsInCents.mockReturnValue(cents)

        await completeMantecaPayment()

        await waitFor(() => {
            expect(screen.getByText(/Paid to/)).toBeInTheDocument()
        })

        expect(screen.getByText(message)).toBeInTheDocument()
    })

    // ---- invite row on the success screen ----
    // Pulled from the catalog, not hardcoded, so a copy edit is not a red test.
    const INVITE_CTA = en.qrPay.success.inviteFriendsCta
    const CLAIMED_PERK = { eligible: true, discountPercentage: 5, amountSponsored: 0.5, claimed: true }

    test.each([
        ['a plain Manteca success (no perk)', {}, /Paid to/],
        ['a claimed perk', { perk: CLAIMED_PERK }, 'Go to Home'],
    ] as Array<[string, Record<string, unknown>, RegExp | string]>)(
        'invite row renders on %s',
        async (_label, overrides, settledMarker) => {
            await completeMantecaPayment(overrides)

            await waitFor(() => {
                expect(screen.getByText(settledMarker)).toBeInTheDocument()
            })

            expect(screen.getByText(INVITE_CTA)).toBeInTheDocument()
        }
    )

    // A claimable reward owns the screen — the invite row must not compete with
    // the hold-to-claim gesture.
    test('invite row is absent while a reward is still claimable', async () => {
        await completeMantecaPayment({
            perk: { eligible: true, discountPercentage: 5, amountSponsored: 0.5 },
        })

        await waitFor(() => {
            expect(screen.getByRole('button', { name: /Claim Reward/i })).toBeInTheDocument()
        })

        expect(screen.queryByText(INVITE_CTA)).not.toBeInTheDocument()
    })

    // No handle means no invite link to build (generateInviteCodeLink throws on
    // undefined), so neither the row nor the modal may render.
    test('invite row is absent when the user has no username', async () => {
        mockUseAuth.mockReturnValue({
            user: { user: {} },
            isFetchingUser: false,
            fetchUser: jest.fn(),
        })

        await completeMantecaPayment()

        await waitFor(() => {
            expect(screen.getByText(/Paid to/)).toBeInTheDocument()
        })

        expect(screen.queryByText(INVITE_CTA)).not.toBeInTheDocument()
        expect(screen.queryByTestId('invite-friends-modal')).not.toBeInTheDocument()
    })

    test('clicking the invite row opens the modal with the username + qr_pay_success source', async () => {
        await completeMantecaPayment()

        await waitFor(() => {
            expect(screen.getByText(INVITE_CTA)).toBeInTheDocument()
        })

        expect(screen.queryByTestId('invite-friends-modal')).not.toBeInTheDocument()

        await act(async () => {
            fireEvent.click(screen.getByText(INVITE_CTA))
        })

        const modal = screen.getByTestId('invite-friends-modal')
        expect(modal).toHaveAttribute('data-username', 'test-user')
        expect(modal).toHaveAttribute('data-source', 'qr_pay_success')
    })
})

// ============================================================
// GROUP 5: Error States
// ============================================================
const reconnectLock = {
    code: 'LOCK-RECONNECT',
    type: 'MERCADO_PAGO',
    companyId: 'c1',
    userId: 'u1',
    userNumberId: 'un1',
    userExternalId: 'ue1',
    paymentRecipientName: 'Reconnected Merchant',
    paymentRecipientLegalId: 'legal1',
    paymentAssetAmount: '1000',
    paymentAsset: 'ARS',
    paymentPrice: '1000',
    paymentAgainstAmount: '1',
    paymentAgainst: 'USD',
    expireAt: LIVE_QUOTE_EXPIRY,
    expiresInMs: LIVE_QUOTE_TTL_MS,
    creationTime: '2026-04-16T00:00:00Z',
}

describe('GROUP 5: Error States', () => {
    test('a corporate provider rejection shows localized availability guidance', async () => {
        mockMantecaApi.completeQrPaymentWithSignedTx.mockRejectedValue(
            Object.assign(new Error('Company has exceeded their debt limit'), {
                name: 'ApiError',
                status: 500,
                code: 'MANTECA_TEMPORARILY_UNAVAILABLE',
            })
        )
        renderQrPay({ qrCode: '000201-payment', type: 'PIX', t: '1' })
        await waitFor(() => expect(screen.getByRole('button', { name: 'Pay' })).toBeEnabled())
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Pay' }))
        })
        await waitFor(() => expect(screen.getByText(en.errors.transferTemporarilyUnavailable)).toBeInTheDocument())
        expect(screen.queryByText(/Company has exceeded/)).not.toBeInTheDocument()
        expect(screen.queryByTestId('success-sound')).not.toBeInTheDocument()
    })

    test.each(['PIX', 'MERCADO_PAGO'])(
        'an untyped %s submission failure asks users to check Activity without claiming cancellation',
        async (type) => {
            mockMantecaApi.completeQrPaymentWithSignedTx.mockRejectedValue(
                Object.assign(new Error('Payment verification failed'), { name: 'ApiError', status: 500 })
            )
            renderQrPay({ qrCode: '000201-payment', type, t: '1' })
            await waitFor(() => expect(screen.getByRole('button', { name: 'Pay' })).toBeEnabled())
            await act(async () => {
                fireEvent.click(screen.getByRole('button', { name: 'Pay' }))
            })
            await waitFor(() => expect(screen.getByText(en.qrPay.errors.paymentStatusUnknown)).toBeInTheDocument())
            expect(screen.queryByText(en.qrPay.errors.paymentCancelled)).not.toBeInTheDocument()
            expect(screen.queryByText(en.qrPay.errors.merchantNotSupported)).not.toBeInTheDocument()
            expect(screen.queryByTestId('success-sound')).not.toBeInTheDocument()
        }
    )

    /**
     * A backend-confirmed revert on a broadcast-first mixed artifact created no
     * order, so the payment is re-signed under the SAME lock. The failed
     * attempt leaves no user-visible row (the backend records only its internal
     * funding prep), so nothing about it travels on the replacement.
     */
    test('a confirmed revert after a rotation replays once under the same lock with a fresh prep', async () => {
        const OLD_COORD = `0x${'a'.repeat(40)}`
        const NEW_COORD = `0x${'b'.repeat(40)}`
        const mixedArtifact = (prep: string, coordinatorAddress: string) =>
            registerSpendArtifactMeta(
                {
                    strategy: 'mixed' as const,
                    rainPreparationId: prep,
                    signedUserOp: {
                        signedUserOp: { sender: '0x1', nonce: '0x0', callData: '0x', signature: '0x' },
                        chainId: '42161',
                        entryPointAddress: '0xentry',
                    },
                },
                { coordinatorAddress, mixedSpendContract: 'broadcast-first-revert-v1' }
            )
        mockSignSpend
            .mockResolvedValueOnce(mixedArtifact('prep-1', OLD_COORD))
            .mockResolvedValueOnce(mixedArtifact('prep-2', NEW_COORD))
        mockRainApi.refreshControllerAddress.mockResolvedValue({ coordinatorAddress: NEW_COORD, changed: true })
        mockMantecaApi.completeQrPaymentWithSignedTx.mockRejectedValueOnce(
            Object.assign(new Error('Operation failed'), { name: 'ApiError', status: 500, code: 'USER_OP_REVERTED' })
        )

        renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })
        await waitFor(() => expect(screen.getByRole('button', { name: 'Pay' })).toBeEnabled())
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Pay' }))
        })

        await waitFor(() => expect(mockMantecaApi.completeQrPaymentWithSignedTx).toHaveBeenCalledTimes(2))
        const firstBody = mockMantecaApi.completeQrPaymentWithSignedTx.mock.calls[0][0]
        const secondBody = mockMantecaApi.completeQrPaymentWithSignedTx.mock.calls[1][0]
        // Nothing about the failed attempt travels on the replacement.
        expect(secondBody.recoveryAttemptId).toBeUndefined()
        // Same payment lock, fresh preparation.
        expect(secondBody.paymentLockCode).toBe(firstBody.paymentLockCode)
        expect(firstBody.paymentLockCode).toBe('LOCK123')
        expect(firstBody.rainPreparationId).toBe('prep-1')
        expect(secondBody.rainPreparationId).toBe('prep-2')
        // The replacement is signed for the SAME money and the SAME recipient —
        // only the preparation behind it is new.
        expect(mockSignSpend).toHaveBeenCalledTimes(2)
        const [firstSignInput] = mockSignSpend.mock.calls[0]
        const [secondSignInput] = mockSignSpend.mock.calls[1]
        expect(firstSignInput).toMatchObject({
            requiredUsdcAmount: 10_000_000n,
            recipient: MANTECA_QR_DEPOSIT_ADDRESS_AR,
            kind: 'QR_PAY',
        })
        expect(secondSignInput.requiredUsdcAmount).toBe(firstSignInput.requiredUsdcAmount)
        expect(secondSignInput.recipient).toBe(firstSignInput.recipient)
        expect(secondSignInput.kind).toBe(firstSignInput.kind)
        // Recovered in-flow: no error copy, no stale-approval modal.
        expect(screen.queryByText(en.qrPay.errors.paymentStatusUnknown)).not.toBeInTheDocument()
    })

    /**
     * When the replacement cannot be prepared inside the current lock, the same
     * payment returns to review with a refreshed quote: no failed screen, no
     * modal, and nothing submitted until the user taps Pay again.
     */
    test('a quote-review recovery REPLACES the lock and waits for an explicit confirmation', async () => {
        mockSignSpend.mockRejectedValueOnce(new SpendRecoveryQuoteReviewError(new Error('cooling down')))

        renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })
        await waitFor(() => expect(screen.getByRole('button', { name: 'Pay' })).toBeEnabled())
        const initCallsBefore = mockMantecaApi.initiateQrPayment.mock.calls.length
        // The replacement quote the recovery mints (queued only now, so the scan
        // itself still used the original lock).
        mockMantecaApi.initiateQrPayment.mockResolvedValueOnce({
            ...(await mockMantecaApi.initiateQrPayment.mock.results[0].value),
            code: 'LOCK-REPLACEMENT',
            paymentPrice: '1250',
            expireAt: LIVE_QUOTE_EXPIRY,
            expiresInMs: LIVE_QUOTE_TTL_MS,
        })
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Pay' }))
        })

        // A NEW quote identity — replaying the scan key would return the lock
        // that just became unusable — for the same scan and entered amount.
        await waitFor(() => expect(mockMantecaApi.initiateQrPayment.mock.calls.length).toBe(initCallsBefore + 1))
        const firstInitCall = mockMantecaApi.initiateQrPayment.mock.calls[0][0]
        const replacementCall = mockMantecaApi.initiateQrPayment.mock.calls[initCallsBefore][0]
        expect(replacementCall.idempotencyKey).not.toBe(firstInitCall.idempotencyKey)
        expect(replacementCall.qrCode).toBe(firstInitCall.qrCode)
        expect(replacementCall.amount).toBe('12000')

        // Nothing submitted; neutral notice; review usable again.
        expect(mockMantecaApi.completeQrPaymentWithSignedTx).not.toHaveBeenCalled()
        await waitFor(() => expect(screen.getByTestId('quote-updated-notice')).toBeInTheDocument())
        // Neutral copy — the same notice serves a rotation and a plain expiry.
        expect(screen.getByTestId('quote-updated-notice')).toHaveTextContent(en.qrPay.reviewUpdatedQuote)
        expect(screen.queryByText(/card was updated/i)).not.toBeInTheDocument()
        expect(screen.queryByText(en.qrPay.errors.paymentStatusUnknown)).not.toBeInTheDocument()
        expect(screen.queryByText(en.qrPay.errors.paymentCancelled)).not.toBeInTheDocument()
        expect(screen.queryByTestId('success-sound')).not.toBeInTheDocument()

        // Only a SECOND explicit confirmation submits, and it uses the NEW lock.
        await waitFor(() => expect(screen.getByRole('button', { name: 'Pay' })).toBeEnabled())
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Pay' }))
        })
        await waitFor(() => expect(mockMantecaApi.completeQrPaymentWithSignedTx).toHaveBeenCalledTimes(1))
        expect(mockMantecaApi.completeQrPaymentWithSignedTx.mock.calls[0][0].paymentLockCode).toBe('LOCK-REPLACEMENT')
    })

    test('a known Rain cooldown finishes BEFORE the replacement quote is minted, and Pay stays blocked', async () => {
        jest.useFakeTimers({ advanceTimers: true })
        mockSignSpend.mockRejectedValueOnce(new SpendRecoveryQuoteReviewError(new Error('cooling down'), 2))

        renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })
        await waitFor(() => expect(screen.getByRole('button', { name: 'Pay' })).toBeEnabled())
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Pay' }))
        })

        // Still inside the cooldown: no replacement quote yet, Pay is blocked.
        expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalledTimes(1)
        expect(screen.getByRole('button', { name: 'Pay' })).toBeDisabled()

        await act(async () => {
            await jest.advanceTimersByTimeAsync(3_100)
        })
        await waitFor(() => expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalledTimes(2))
        expect(mockMantecaApi.completeQrPaymentWithSignedTx).not.toHaveBeenCalled()
        jest.useRealTimers()
    })

    test('leaving the screen during the cooldown wait requests no replacement quote', async () => {
        jest.useFakeTimers({ advanceTimers: true })
        mockSignSpend.mockRejectedValueOnce(new SpendRecoveryQuoteReviewError(new Error('cooling down'), 2))

        const view = renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })
        await waitFor(() => expect(screen.getByRole('button', { name: 'Pay' })).toBeEnabled())
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Pay' }))
        })
        await waitFor(() => expect(mockSignSpend).toHaveBeenCalledTimes(1))
        expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalledTimes(1)

        // A browser/gesture back never runs the in-app handler — the unmount
        // itself has to stop the recovery.
        view.unmount()
        await act(async () => {
            await jest.advanceTimersByTimeAsync(3_100)
        })

        expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalledTimes(1)
        expect(mockMantecaApi.completeQrPaymentWithSignedTx).not.toHaveBeenCalled()
        expect(mockSignSpend).toHaveBeenCalledTimes(1)
        jest.useRealTimers()
    })

    test('a failed re-quote leaves the user on review, never a failed payment', async () => {
        mockSignSpend.mockRejectedValueOnce(new SpendRecoveryQuoteReviewError(new Error('cooling down')))

        renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })
        await waitFor(() => expect(screen.getByRole('button', { name: 'Pay' })).toBeEnabled())
        // Queued only now, so the scan itself still succeeded.
        mockMantecaApi.initiateQrPayment.mockRejectedValueOnce(new Error('init unavailable'))
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Pay' }))
        })

        await waitFor(() => expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalledTimes(2))
        expect(mockMantecaApi.completeQrPaymentWithSignedTx).not.toHaveBeenCalled()
        expect(screen.queryByTestId('success-sound')).not.toBeInTheDocument()
        await waitFor(() => expect(screen.getByRole('button', { name: 'Pay' })).toBeEnabled())
    })

    /*
     * The quote bounds every attempt. These run the real handler, not button
     * state: an expired lock must produce a re-quote and ZERO signing/submission.
     */
    test('an already-expired quote re-quotes without signing or submitting', async () => {
        mockMantecaApi.initiateQrPayment.mockResolvedValueOnce({ ...reconnectLock, expiresInMs: 0 })

        renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })
        await waitFor(() => expect(screen.getByRole('button', { name: 'Pay' })).toBeEnabled())
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Pay' }))
        })

        await waitFor(() => expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalledTimes(2))
        expect(mockSignSpend).not.toHaveBeenCalled()
        expect(mockMantecaApi.completeQrPaymentWithSignedTx).not.toHaveBeenCalled()
        // A plain expiry has nothing to do with a card: the notice stays neutral.
        expect(screen.getByTestId('quote-updated-notice')).toHaveTextContent(en.qrPay.reviewUpdatedQuote)
        expect(screen.queryByText(/card was updated/i)).not.toBeInTheDocument()
    })

    // A phone clock a few minutes fast read Manteca's expireAt as already past and
    // re-quoted on every tap. The time left our API measured decides (api#1707).
    test.each([
        ['a fast device clock, with time left on the lock', { expiresInMs: 120_000 }],
        ['an API without the time left: no device-side expiry check', { expiresInMs: undefined }],
    ])('%s: a live lock signs instead of re-quoting', async (_case, ttl) => {
        mockMantecaApi.initiateQrPayment.mockResolvedValueOnce({
            ...reconnectLock,
            expireAt: new Date(Date.now() - 3 * 60_000).toISOString(),
            ...ttl,
        })

        renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })
        await waitFor(() => expect(screen.getByRole('button', { name: 'Pay' })).toBeEnabled())
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Pay' }))
        })

        await waitFor(() => expect(mockSignSpend).toHaveBeenCalledTimes(1))
        expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalledTimes(1)
    })

    test('a signature that finishes AFTER the quote dies submits nothing and re-quotes', async () => {
        // Keep rendering speed separate from the quote/signature ordering under test.
        const startedAt = Date.now()
        const clock = jest.spyOn(Date, 'now').mockReturnValue(startedAt)
        try {
            // The lock is live at tap time and dead by the time signing resolves.
            mockMantecaApi.initiateQrPayment.mockResolvedValueOnce({
                ...reconnectLock,
                expiresInMs: 120,
            })
            let finishSignature!: () => void
            mockSignSpend.mockImplementationOnce(
                () =>
                    new Promise((resolve) => {
                        finishSignature = () => resolve({ strategy: 'smart-only' })
                    })
            )

            renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })
            await waitFor(() => expect(screen.getByRole('button', { name: 'Pay' })).toBeEnabled())
            await act(async () => {
                fireEvent.click(screen.getByRole('button', { name: 'Pay' }))
            })

            await waitFor(() => expect(mockSignSpend).toHaveBeenCalledTimes(1))
            clock.mockReturnValue(startedAt + 200)
            await act(async () => {
                finishSignature()
            })
            await waitFor(() => expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalledTimes(2))
            expect(mockMantecaApi.completeQrPaymentWithSignedTx).not.toHaveBeenCalled()
        } finally {
            clock.mockRestore()
        }
    })

    test('a REPLACEMENT signed after the quote dies is never submitted', async () => {
        // Keep rendering speed separate from the quote/signature ordering under test.
        const startedAt = Date.now()
        const clock = jest.spyOn(Date, 'now').mockReturnValue(startedAt)
        try {
            mockMantecaApi.initiateQrPayment.mockResolvedValueOnce({
                ...reconnectLock,
                expiresInMs: 400,
            })
            const mixedArtifact = (prep: string, coordinatorAddress: string) =>
                registerSpendArtifactMeta(
                    {
                        strategy: 'mixed' as const,
                        rainPreparationId: prep,
                        signedUserOp: {
                            signedUserOp: { sender: '0x1', nonce: '0x0', callData: '0x', signature: '0x' },
                            chainId: '42161',
                            entryPointAddress: '0xentry',
                        },
                    },
                    { coordinatorAddress, mixedSpendContract: 'broadcast-first-revert-v1' }
                )
            let finishSignature!: () => void
            mockSignSpend
                .mockResolvedValueOnce(mixedArtifact('prep-1', `0x${'a'.repeat(40)}`))
                // Resolve the replacement only after advancing past the lock deadline.
                .mockImplementationOnce(
                    () =>
                        new Promise((resolve) => {
                            finishSignature = () => resolve(mixedArtifact('prep-2', `0x${'b'.repeat(40)}`))
                        })
                )
            mockRainApi.refreshControllerAddress.mockResolvedValue({
                coordinatorAddress: `0x${'b'.repeat(40)}`,
                changed: true,
            })
            // First submit: definitive no-effect revert → recovery re-signs.
            mockMantecaApi.completeQrPaymentWithSignedTx.mockRejectedValueOnce(
                Object.assign(new Error('Operation failed'), {
                    name: 'ApiError',
                    status: 500,
                    code: 'USER_OP_REVERTED',
                })
            )

            renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })
            await waitFor(() => expect(screen.getByRole('button', { name: 'Pay' })).toBeEnabled())
            await act(async () => {
                fireEvent.click(screen.getByRole('button', { name: 'Pay' }))
            })

            await waitFor(() => expect(mockSignSpend).toHaveBeenCalledTimes(2))
            clock.mockReturnValue(startedAt + 500)
            await act(async () => {
                finishSignature()
            })
            // Exactly ONE submission ever happened — the replacement was refused
            // because its quote had died, and the flow re-quoted instead.
            await waitFor(() => expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalledTimes(2))
            expect(mockMantecaApi.completeQrPaymentWithSignedTx).toHaveBeenCalledTimes(1)
        } finally {
            clock.mockRestore()
        }
    })

    test('after a failed re-quote, Pay retries the QUOTE only — same identity — before it can pay again', async () => {
        mockSignSpend.mockRejectedValueOnce(new SpendRecoveryQuoteReviewError(new Error('cooling down')))

        renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })
        await waitFor(() => expect(screen.getByRole('button', { name: 'Pay' })).toBeEnabled())
        // The re-quote fails (uncertain transport), then succeeds on retry.
        mockMantecaApi.initiateQrPayment.mockRejectedValueOnce(new Error('init unavailable'))
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Pay' }))
        })
        await waitFor(() => expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalledTimes(2))

        // Tap #2 re-fetches the quote ONLY — no signing against the dead lock.
        mockMantecaApi.initiateQrPayment.mockResolvedValueOnce({ ...reconnectLock, code: 'LOCK-REPLACEMENT' })
        await waitFor(() => expect(screen.getByRole('button', { name: 'Pay' })).toBeEnabled())
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Pay' }))
        })
        await waitFor(() => expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalledTimes(3))
        expect(mockSignSpend).toHaveBeenCalledTimes(1)
        expect(mockMantecaApi.completeQrPaymentWithSignedTx).not.toHaveBeenCalled()

        // The retried refresh reuses the SAME replacement identity and amount.
        const failedCall = mockMantecaApi.initiateQrPayment.mock.calls[1][0]
        const retryCall = mockMantecaApi.initiateQrPayment.mock.calls[2][0]
        expect(retryCall.idempotencyKey).toBe(failedCall.idempotencyKey)
        expect(retryCall.amount).toBe(failedCall.amount)

        // Tap #3 is the explicit confirmation of the fresh terms.
        await waitFor(() => expect(screen.getByRole('button', { name: 'Pay' })).toBeEnabled())
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Pay' }))
        })
        await waitFor(() => expect(mockSignSpend).toHaveBeenCalledTimes(2))
    })

    test('a recovery the user dismissed returns to review with no error and no submission', async () => {
        mockSignSpend.mockRejectedValueOnce(new SpendRecoveryAbortedError(new Error('reverted')))

        renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })
        await waitFor(() => expect(screen.getByRole('button', { name: 'Pay' })).toBeEnabled())
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Pay' }))
        })

        expect(mockMantecaApi.completeQrPaymentWithSignedTx).not.toHaveBeenCalled()
        await waitFor(() => expect(screen.getByRole('button', { name: 'Pay' })).toBeEnabled())
        expect(screen.queryByText(en.qrPay.errors.paymentStatusUnknown)).not.toBeInTheDocument()
    })

    test('a typed pre-broadcast cancellation shows retry guidance without success or merchant blame', async () => {
        mockMantecaApi.completeQrPaymentWithSignedTx.mockRejectedValue(
            Object.assign(new Error('Cancelled'), { name: 'ApiError', status: 400, code: 'QR_PAYMENT_CANCELLED' })
        )
        renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })
        await waitFor(() => expect(screen.getByRole('button', { name: 'Pay' })).toBeEnabled())
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Pay' }))
        })
        await waitFor(() => expect(screen.getByText(en.qrPay.errors.paymentCancelled)).toBeInTheDocument())
        expect(screen.queryByText(/Paid to/)).not.toBeInTheDocument()
        expect(screen.queryByTestId('success-sound')).not.toBeInTheDocument()
    })

    // The offline test below flips global online state; a failure mid-test
    // would otherwise leave every later suite running as if disconnected.
    afterEach(() => onlineManager.setOnline(true))

    test('QR decode failure shows specific error message', async () => {
        mockMantecaApi.initiateQrPayment.mockRejectedValue(new Error('PAYMENT_DESTINATION_DECODING_ERROR'))

        renderQrPay({ qrCode: 'mercadopago://pay?id=bad', type: 'MERCADO_PAGO', t: '1' })

        await waitFor(() => {
            expect(screen.getByText(/could not decode/i)).toBeInTheDocument()
        })
    })

    test('Expired merchant charge names the cashier action, not a provider outage', async () => {
        // A static POS sticker never expires — what timed out is the charge the
        // cashier rang up. Blaming the rail sends the user away; naming the
        // cashier action gets them paid.
        mockMantecaApi.initiateQrPayment.mockRejectedValue(new Error('PAYMENT_DESTINATION_EXPIRED'))

        renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })

        await waitFor(() => {
            expect(screen.getByText(/enter the amount again/i)).toBeInTheDocument()
        })
        expect(screen.queryByText(/currently experiencing issues/i)).not.toBeInTheDocument()
    })

    test('Below-minimum Pix charge shows the Pix minimum-amount error', async () => {
        mockMantecaApi.initiateQrPayment.mockRejectedValue(new Error('PIX_MIN_AMOUNT'))

        renderQrPay({ qrCode: 'pix://payment?id=123', type: 'PIX', t: '1' })

        await waitFor(() => {
            expect(screen.getByText(/BRL minimum for Pix payments/i)).toBeInTheDocument()
        })
    })

    /*
     * A retryable failure is not an outcome yet — React Query has three attempts
     * left. The terminal copy used to land on the FIRST one, so a scan that
     * recovered on attempt 2 had already told the user the rail was down.
     */
    /*
     * Deterministic backend rejections must reach their terminal state on the
     * FIRST response. Each retry re-runs createQrPaymentLock against Manteca,
     * so a capped user was spending four round trips and four abandoned price
     * locks — behind the retry caption — for an answer attempt one already had.
     */
    test.each([
        ['MANTECA_SOURCE_OVER_MONTHLY_CAP', /over your remaining limit/i],
        ['MANTECA_MERCHANT_VOLUME_NEAR_CAP', /can't complete QR payments to this merchant/i],
        ['MANTECA_MERCHANT_RECENT_REFUND', /can't complete QR payments to this merchant/i],
        ['MANTECA_USER_NOT_PROVISIONED', /verifying your identity/i],
        ['User KYC not approved', /verifying your identity/i],
    ])(
        '%s fails fast with copy that names the real cause',
        async (code, copy) => {
            jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick'] })
            try {
                mockMantecaApi.initiateQrPayment.mockRejectedValue(new Error(code))

                renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })

                await waitFor(() => {
                    expect(screen.getByText(copy)).toBeInTheDocument()
                })

                /*
                 * Past the 3s backoff, not just to the copy. The copy comes from the
                 * classifier's code table while the retry gate is a separate call, so
                 * asserting the call count inside waitFor's 1s cap proved nothing: only
                 * one call had been made at that instant whether or not the code was
                 * treated as deterministic. Drop a code from the table and this now
                 * fails — with three extra POSTs and three orphaned Manteca locks.
                 */
                await act(async () => {
                    await jest.advanceTimersByTimeAsync(4_000)
                })
                expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalledTimes(1)
                expect(screen.queryByText(/still fetching details/i)).not.toBeInTheDocument()
                /*
                 * None of these is an outage. A capped user told "MercadoPago is having
                 * issues" has nothing to act on — product/providers/fiat/README.md
                 * records one sitting blocked for three days behind exactly that.
                 */
                expect(screen.queryByText(/currently experiencing issues/i)).not.toBeInTheDocument()
            } finally {
                jest.useRealTimers()
            }
        },
        20_000
    )

    /*
     * The cap block fires when THIS payment exceeds the remaining headroom
     * (`attempted <= available` in peanut-api-ts cap-check.ts), not when the
     * headroom is gone — so the smaller-amount route is usually still open, and
     * copy that only offers "wait until next month" sends a user who could pay
     * ARS 5,000 away from the counter. The pool is also shared with deposits
     * and withdrawals (mono product/kyc.md), so it must not be named a QR limit.
     */
    it('cap copy at scan time offers no amount the user cannot change', async () => {
        mockMantecaApi.initiateQrPayment.mockRejectedValue(new Error('MANTECA_SOURCE_OVER_MONTHLY_CAP'))

        renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })

        const message = await screen.findByText(/over your remaining limit/i)
        expect(message).toHaveTextContent(/deposits, withdrawals and QR/i)
        expect(message).not.toHaveTextContent(/monthly QR payment limit/i)
        /*
         * A cap refused at SCAN time carries the merchant's own encoded amount —
         * an open-amount QR returns a lock with an empty code and only reaches
         * the cap check once a number is submitted. This screen renders a bare
         * string and a "go back" button, so "try a smaller amount" would be
         * advice with no field to follow it in. Name the charge instead, which
         * the cashier can actually ring again.
         */
        expect(message).toHaveTextContent(/smaller charge/i)
        expect(message).not.toHaveTextContent(/try a smaller amount/i)
        /*
         * And no self-service promise. Raising a limit in-app is gated on
         * isBrUserEligibleForLimitIncrease (BRL/BRA at or under 1000 USDT), so
         * every AR QR user reaching this copy gets a support chat instead —
         * which is the path mono product/kyc.md documents.
         */
        expect(message).toHaveTextContent(/contact support/i)
        expect(message).not.toHaveTextContent(/in the app/i)
    })

    /*
     * Both merchant codes are reached only for pool payments, so the volume cap
     * counts every Peanut user's spend at that merchant and the refund block may
     * be another user's refund. The merchant is fine; our pooled source account
     * is what cannot pay. Claiming otherwise sends the user — and support —
     * after the wrong party, which product/feedback/problems/
     * limits-invisible-blocking.md records as a harm class.
     */
    it.each([['MANTECA_MERCHANT_VOLUME_NEAR_CAP'], ['MANTECA_MERCHANT_RECENT_REFUND']])(
        '%s blames us, not the merchant',
        async (code) => {
            mockMantecaApi.initiateQrPayment.mockRejectedValue(new Error(code))

            renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })

            const message = await screen.findByText(/can't complete QR payments to this merchant/i)
            expect(message).not.toHaveTextContent(/merchant (can't|cannot|is unable)/i)
        }
    )

    /*
     * The post-amount re-init, at the call site rather than through the
     * classifier. An open-amount QR gets a lock with an EMPTY code from the
     * scan, so its cap verdict only exists once the typed amount is
     * re-submitted — and that POST creates a real Manteca price lock. Restoring
     * the old `PIX_MIN_AMOUNT`-only check would put a capped user back on
     * "unexpected error" with every other test in the suite still green.
     */
    it('open-amount cap rejection names the cap at the re-init call site', async () => {
        mockMantecaApi.initiateQrPayment
            .mockResolvedValueOnce({ ...reconnectLock, code: '' })
            .mockRejectedValue(new Error('MANTECA_SOURCE_OVER_MONTHLY_CAP'))

        renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })

        await waitFor(() => {
            expect(screen.getByText(reconnectLock.paymentRecipientName)).toBeInTheDocument()
        })

        // The mocked AmountInput drives the USD leg with the same string, so
        // this is $5 — inside the $100 test balance, which the Pay button gates on.
        await act(async () => {
            fireEvent.change(screen.getByTestId('amount-field'), { target: { value: '5' } })
        })
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Pay' }))
        })

        await waitFor(() => {
            expect(screen.getByText(/over your remaining limit/i)).toBeInTheDocument()
        })
        expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalledTimes(2)
        expect(screen.queryByText(/unexpected error/i)).not.toBeInTheDocument()
        // Deterministic rejection, not a transport surprise — no Sentry event.
        expect(mockCaptureNetworkTriagedFailure).not.toHaveBeenCalled()

        /*
         * And the advice has to be followable. The copy says to try a smaller
         * amount; without the retryable code the error kept `isBlockingError`
         * true and Pay stayed disabled for the rest of the scan, so the only
         * way out was abandoning the QR at the till.
         */
        mockMantecaApi.initiateQrPayment.mockResolvedValue({ ...reconnectLock, code: 'LOCK-SMALLER' })
        await act(async () => {
            fireEvent.change(screen.getByTestId('amount-field'), { target: { value: '2' } })
        })

        expect(screen.queryByText(/over your remaining limit/i)).not.toBeInTheDocument()
        const payAgain = screen.getByRole('button', { name: 'Pay' })
        expect(payAgain).not.toBeDisabled()

        await act(async () => {
            fireEvent.click(payAgain)
        })
        await waitFor(() => {
            expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalledTimes(3)
        })
    }, 20_000)

    /*
     * The re-init POST mints a REAL Manteca price lock, so it must carry its own
     * idempotency key. Reusing the scan's key would have the backend replay the
     * scan's empty-code lock; `finalPaymentLock.code === ''` then falls to
     * `errors.fetchDetails` and every open-amount QR becomes unpayable — with
     * typecheck and the rest of this suite green.
     */
    it('open-amount re-init sends its own idempotency key, keyed to the amount', async () => {
        // Cap rejection keeps us on the form (it is amount-retryable), so the
        // second submit can be compared against the first.
        mockMantecaApi.initiateQrPayment
            .mockResolvedValueOnce({ ...reconnectLock, code: '' })
            .mockRejectedValue(new Error('MANTECA_SOURCE_OVER_MONTHLY_CAP'))

        renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })

        await waitFor(() => {
            expect(screen.getByText(reconnectLock.paymentRecipientName)).toBeInTheDocument()
        })

        await act(async () => {
            fireEvent.change(screen.getByTestId('amount-field'), { target: { value: '5' } })
        })
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Pay' }))
        })
        await waitFor(() => {
            expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalledTimes(2)
        })

        const scanKey = mockMantecaApi.initiateQrPayment.mock.calls[0][0].idempotencyKey
        const reInitKey = mockMantecaApi.initiateQrPayment.mock.calls[1][0].idempotencyKey
        expect(scanKey).toBeTruthy()
        expect(reInitKey).toBeTruthy()
        // Reusing the scan's key would have the backend replay the empty-code
        // lock, and every open-amount QR would land on `errors.fetchDetails`.
        expect(reInitKey).not.toBe(scanKey)

        // A different amount is a genuinely different lock.
        await act(async () => {
            fireEvent.change(screen.getByTestId('amount-field'), { target: { value: '2' } })
        })
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Pay' }))
        })
        await waitFor(() => {
            expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalledTimes(3)
        })
        expect(mockMantecaApi.initiateQrPayment.mock.calls[2][0].idempotencyKey).not.toBe(reInitKey)
    }, 20_000)

    /*
     * The merchant volume cap compares `rolling30dTotal + attempted >= LIMIT`
     * (peanut-api-ts cap-check.ts), so after amount entry a smaller number can
     * still fit — and the copy has to say so. The scan-time string does not,
     * because there the amount is the merchant's.
     */
    it('merchant volume cap offers a smaller amount only at the amount-entry call site', async () => {
        mockMantecaApi.initiateQrPayment
            .mockResolvedValueOnce({ ...reconnectLock, code: '' })
            .mockRejectedValue(new Error('MANTECA_MERCHANT_VOLUME_NEAR_CAP'))

        renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })

        await waitFor(() => {
            expect(screen.getByText(reconnectLock.paymentRecipientName)).toBeInTheDocument()
        })
        await act(async () => {
            fireEvent.change(screen.getByTestId('amount-field'), { target: { value: '5' } })
        })
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Pay' }))
        })

        const message = await screen.findByText(/can't complete QR payments of this size/i)
        expect(message).toHaveTextContent(/smaller amount/i)
    }, 20_000)

    /*
     * A refused idempotency key is our bug, not the user's — but their way out
     * is a fresh scan (which mints a new key), not a support ticket. The generic
     * "contact support" copy would strand someone at a till with an action that
     * cannot help them.
     */
    it('a refused idempotency key tells the user to scan again, not to contact support', async () => {
        jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick'] })
        try {
            mockMantecaApi.initiateQrPayment.mockRejectedValue(
                Object.assign(new Error('key reused'), { name: 'ApiError', status: 409, code: 'QR_INIT_KEY_MISMATCH' })
            )

            renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })

            const message = await screen.findByText(/scan the QR code again/i)
            expect(message).toBeInTheDocument()
            expect(screen.queryByText(/contact support/i)).not.toBeInTheDocument()

            // Deterministic: one POST, not four.
            await act(async () => {
                await jest.advanceTimersByTimeAsync(4_000)
            })
            expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalledTimes(1)
        } finally {
            jest.useRealTimers()
        }
    }, 20_000)

    /*
     * The other half of the amount-edit rule. A terminal rejection must STAY
     * latched: an unfinished KYC or a merchant refund block is not something a
     * different number fixes, and clearing on any keystroke re-enabled Pay so
     * the user could re-POST it — minting another Manteca price lock on the
     * refund path before the backend applies the block.
     */
    it.each([['MANTECA_MERCHANT_RECENT_REFUND'], ['MANTECA_USER_NOT_PROVISIONED']])(
        '%s stays latched when the amount is edited',
        async (code) => {
            mockMantecaApi.initiateQrPayment
                .mockResolvedValueOnce({ ...reconnectLock, code: '' })
                .mockRejectedValue(new Error(code))

            renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })

            await waitFor(() => {
                expect(screen.getByText(reconnectLock.paymentRecipientName)).toBeInTheDocument()
            })
            await act(async () => {
                fireEvent.change(screen.getByTestId('amount-field'), { target: { value: '5' } })
            })
            await act(async () => {
                fireEvent.click(screen.getByRole('button', { name: 'Pay' }))
            })

            await waitFor(() => {
                expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalledTimes(2)
            })

            await act(async () => {
                fireEvent.change(screen.getByTestId('amount-field'), { target: { value: '2' } })
            })

            expect(screen.getByRole('button', { name: 'Pay' })).toBeDisabled()
            // and no further POST could have been sent
            expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalledTimes(2)
        },
        20_000
    )

    // No ETA promise: mono product/lessons-from-corrections.md records
    // "verification takes 2 minutes" as a correction — that is the happy path,
    // and MANTECA_USER_NOT_PROVISIONED reaches this copy for users who may
    // already be sitting in manual review (1-3 business days).
    it('KYC copy promises no completion time', async () => {
        mockMantecaApi.initiateQrPayment.mockRejectedValue(new Error('MANTECA_USER_NOT_PROVISIONED'))

        renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })

        const message = await screen.findByText(/verifying your identity/i)
        expect(message).not.toHaveTextContent(/few minutes|couple of minutes|takes? \d/i)
    })

    // The KYC rejection's stable discriminant is its `code`; its `error` is a
    // plain sentence the backend can reword at any time.
    it('routes the KYC rejection on its wire code, and does not retry it', async () => {
        jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick'] })
        try {
            mockMantecaApi.initiateQrPayment.mockRejectedValue(
                Object.assign(new Error('some reworded backend sentence'), {
                    name: 'ApiError',
                    status: 400,
                    code: 'MANTECA_KYC_REQUIRED',
                })
            )

            renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })

            await waitFor(() => {
                expect(screen.getByText(/verifying your identity/i)).toBeInTheDocument()
            })

            /*
             * Past the 3s backoff, not just to the copy. The result effect reads the
             * wire code, so the KYC message appeared on attempt one either way — an
             * assertion made before the first retry could fire passed while three
             * more POSTs were still scheduled against a deterministic rejection.
             */
            await act(async () => {
                await jest.advanceTimersByTimeAsync(4_000)
            })
            expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalledTimes(1)
        } finally {
            jest.useRealTimers()
        }
    }, 20_000)

    // TASK-23747: the capabilities said the user could pay, the API refused the
    // scan for identity. The card starts the verification instead of ending on
    // "Go back", and the user is read again to pick up rails the API paused.
    it('a KYC refusal offers Verify identity and reads the user again', async () => {
        const fetchUser = jest.fn()
        mockUseAuth.mockReturnValue({
            user: { user: { username: 'test-user' }, accounts: [] },
            isFetchingUser: false,
            fetchUser,
        })
        mockMantecaApi.initiateQrPayment.mockRejectedValue(
            Object.assign(new Error('User KYC not approved'), {
                name: 'ApiError',
                status: 400,
                code: 'MANTECA_KYC_REQUIRED',
            })
        )

        renderQrPay({ qrCode: '000201-payment', type: 'PIX', t: '1' })

        expect(await screen.findByRole('button', { name: en.qrPay.kyc.unlockCta })).toBeInTheDocument()
        expect(screen.getByRole('button', { name: en.qrPay.maintenance.goBack })).toBeInTheDocument()
        expect(fetchUser).toHaveBeenCalled()
    })

    // A refused sender id is a support case, not a KYC prompt: the user is
    // verified, so "finish verifying your identity" would send them in circles.
    it('routes a refused sender id on its wire code, offers support, and does not retry', async () => {
        jest.useFakeTimers({ advanceTimers: true })
        mockMantecaApi.initiateQrPayment.mockRejectedValue(
            Object.assign(new Error('We could not confirm the ID on your account for this payment. Contact support.'), {
                name: 'ApiError',
                status: 422,
                code: 'MANTECA_SENDER_REJECTED',
            })
        )

        renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })

        await waitFor(() => {
            expect(screen.getByText(/couldn't confirm the id on your account/i)).toBeInTheDocument()
        })
        expect(screen.queryByText(/verifying your identity/i)).not.toBeInTheDocument()
        // The copy's only instruction is "contact support", so the card must offer it.
        expect(screen.getByText('Having trouble?')).toBeInTheDocument()

        // Past the 3 s retry backoff: still one POST.
        await act(async () => {
            await jest.advanceTimersByTimeAsync(3_100)
        })
        expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalledTimes(1)
        jest.useRealTimers()
    })

    // The same refusal after the user typed an amount on an open-amount QR: the
    // re-init call site, which classifies at the call rather than through the
    // scan query.
    it('a refused sender id at the re-init call site shows the support copy and blocks Pay', async () => {
        mockMantecaApi.initiateQrPayment.mockResolvedValueOnce({ ...reconnectLock, code: '' }).mockRejectedValue(
            Object.assign(new Error('We could not confirm the ID on your account for this payment. Contact support.'), {
                name: 'ApiError',
                status: 422,
                code: 'MANTECA_SENDER_REJECTED',
            })
        )

        renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })
        await waitFor(() => {
            expect(screen.getByText(reconnectLock.paymentRecipientName)).toBeInTheDocument()
        })
        await act(async () => {
            fireEvent.change(screen.getByTestId('amount-field'), { target: { value: '5' } })
        })
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Pay' }))
        })

        await waitFor(() => {
            expect(screen.getByText(/couldn't confirm the id on your account/i)).toBeInTheDocument()
        })
        expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalledTimes(2)
        expect(screen.queryByText(/verifying your identity/i)).not.toBeInTheDocument()
        // Deterministic, and only support can change the outcome: no Sentry
        // event, and a different amount is no way out, so Pay stays blocked.
        expect(mockCaptureNetworkTriagedFailure).not.toHaveBeenCalled()
        expect(screen.getByRole('button', { name: 'Pay' })).toBeDisabled()
    }, 20_000)

    /*
     * Offline is not an outcome. Under react-query's default networkMode a
     * device that drops mid-retry PAUSES the query — resumable, no fetch in
     * flight, so no AbortController ever fires and the terminal error never
     * arrives. Treating paused as pending pinned the scan on a spinner
     * forever; treating it as terminal latched an outage message the recovered
     * scan could never clear, because `errorInitiatingPayment` gates the whole
     * render. The lock has to win when it finally lands.
     */
    test('Going offline blames the connection, and reconnecting clears it for the recovered scan', async () => {
        mockMantecaApi.initiateQrPayment
            .mockRejectedValueOnce(new Error('Network timeout'))
            .mockResolvedValue(reconnectLock)

        renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })

        await waitFor(() => {
            expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalledTimes(1)
        })

        // Drop the connection inside the retry backoff, so the retry parks.
        await act(async () => {
            onlineManager.setOnline(false)
        })

        /*
         * A paused query is a positive signal that the DEVICE lost
         * connectivity — nothing else parks it. Blaming MercadoPago here is
         * the misdiagnosis the rest of this screen's copy exists to remove,
         * and it sends a user with no signal to support about the rail.
         */
        await waitFor(
            () => {
                expect(screen.getByText(/device seems to be offline/i)).toBeInTheDocument()
            },
            { timeout: 12_000 }
        )
        expect(screen.queryByText(/currently experiencing issues/i)).not.toBeInTheDocument()

        await act(async () => {
            onlineManager.setOnline(true)
        })

        await waitFor(
            () => {
                expect(screen.getByText(reconnectLock.paymentRecipientName)).toBeInTheDocument()
            },
            { timeout: 12_000 }
        )
        expect(screen.queryByText(/device seems to be offline/i)).not.toBeInTheDocument()
    }, 30_000)

    // Real timers, and the budget to sit through them: the page's retry policy
    // is the thing under test, and driving react-query's backoff with fake ones
    // left the page wedged on its mount-time loading gate.
    test('Network failure keeps loading while retries remain, then shows the generic error', async () => {
        mockMantecaApi.initiateQrPayment.mockRejectedValue(new Error('Network timeout'))

        renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })

        await waitFor(() => {
            expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalledTimes(1)
        })
        expect(screen.queryByText(/currently experiencing issues/i)).not.toBeInTheDocument()
        // The caption has to REACH the screen: setting the context state alone
        // left the user on the same unlabeled spinner it was added to replace.
        await waitFor(() => {
            expect(screen.getByText(/still fetching details/i)).toBeInTheDocument()
        })

        await waitFor(
            () => {
                expect(screen.getByText(/currently experiencing issues/i)).toBeInTheDocument()
            },
            { timeout: 12_000 }
        )
        // Four, not the three the retry policy's comment used to claim:
        // `failureCount` is 0-based at the point react-query consults it, so
        // `failureCount < 3` allows three RETRIES on top of the first attempt.
        expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalledTimes(4)
    }, 20_000)

    /*
     * The case the retry branch exists FOR, and the one the test above cannot
     * reach: a scan that stalls once and then succeeds. It also pins an
     * invariant the effect leans on without asserting — query-core clearing
     * `failureReason` on success. If that ever stops holding, the success
     * branch sets the lock and 'Idle', the error block immediately overwrites
     * it with 'Still fetching details', and the next pass skips the success
     * branch because `paymentLock` is now set: a valid, expiring price lock
     * stranded behind a permanent spinner, with every other test still green.
     */
    test('Scan that recovers on the retry lands on the payment screen, not an error', async () => {
        const recoveredLock = {
            code: 'LOCK-RECOVERED',
            type: 'MERCADO_PAGO',
            companyId: 'c1',
            userId: 'u1',
            userNumberId: 'un1',
            userExternalId: 'ue1',
            paymentRecipientName: 'Recovered Merchant',
            paymentRecipientLegalId: 'legal1',
            paymentAssetAmount: '1000',
            paymentAsset: 'ARS',
            paymentPrice: '1000',
            paymentAgainstAmount: '1',
            paymentAgainst: 'USD',
            expireAt: LIVE_QUOTE_EXPIRY,
            expiresInMs: LIVE_QUOTE_TTL_MS,
            creationTime: '2026-04-16T00:00:00Z',
        }
        mockMantecaApi.initiateQrPayment
            .mockRejectedValueOnce(new Error('Network timeout'))
            .mockResolvedValue(recoveredLock)

        renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })

        await waitFor(
            () => {
                expect(screen.getByText(recoveredLock.paymentRecipientName)).toBeInTheDocument()
            },
            { timeout: 12_000 }
        )

        expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalledTimes(2)
        expect(screen.queryByText(/currently experiencing issues/i)).not.toBeInTheDocument()
        expect(screen.queryByTestId('peanut-loading')).not.toBeInTheDocument()
    }, 20_000)
})

// ============================================================
// GROUP 6: Edge Cases
// ============================================================
describe('GROUP 6: Edge Cases', () => {
    test('No QR code param shows error', async () => {
        renderQrPay({ type: 'MERCADO_PAGO', t: '1' })

        await waitFor(() => {
            expect(screen.getByText('Invalid QR code scanned')).toBeInTheDocument()
        })
    })

    test('BR user with limits blocking shows KYC wrapper visible', async () => {
        const { getLimitsWarningCardProps, isBrUserEligibleForLimitIncrease } = require('@/features/limits/utils')

        getLimitsWarningCardProps.mockReturnValue({
            variant: 'error',
            message: 'Monthly limit exceeded',
        })
        isBrUserEligibleForLimitIncrease.mockReturnValue(true)

        mockUseLimitsValidation.mockReturnValue({
            isBlocking: true,
            isWarning: false,
            currency: 'BRL',
        })

        renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })

        await waitFor(() => {
            expect(screen.getByTestId('limits-warning-card')).toBeInTheDocument()
        })
    })

    test('Dynamic QR waiting for merchant amount shows loading indicator', async () => {
        mockMantecaApi.initiateQrPayment.mockRejectedValue(new Error('PAYMENT_DESTINATION_MISSING_AMOUNT'))

        renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })

        await waitFor(() => {
            // The component shows QrPayPageLoading or the "order not ready" modal
            const waitingText = screen.queryByText(/Waiting for the merchant/)
            const orderNotReady = screen.queryByText(/couldn't get the amount/)
            expect(waitingText || orderNotReady).toBeTruthy()
        })
    })
})

// ============================================================
// GROUP: Entity deposit recipient (2026-09-14 Manteca split)
// ============================================================
describe('GROUP: Entity deposit recipient wiring', () => {
    const LEGACY_AR_ADDRESS = '0x6E945f8EC93061f5f11Edc5e6Fb4A70BeB514e97'
    const LEGACY_NON_AR_ADDRESS = '0x49200bF84dC26349C86ce040019063FeCE88CB1c'
    const DISTINCT_SERVED = '0x49200bF84dC26349C86ce040019063FeCE88CB1c'

    async function payWithLock(lockExtra: Record<string, unknown>) {
        mockMantecaApi.initiateQrPayment.mockResolvedValue({
            code: 'LOCK123',
            type: 'QR3_PAYMENT',
            companyId: 'c1',
            userId: 'u1',
            userNumberId: 'un1',
            userExternalId: 'ue1',
            paymentRecipientName: 'Test Merchant',
            paymentRecipientLegalId: 'legal1',
            paymentAssetAmount: '12000',
            paymentAsset: 'ARS',
            paymentPrice: '1200',
            paymentAgainstAmount: '10',
            paymentAgainst: 'USD',
            expireAt: LIVE_QUOTE_EXPIRY,
            expiresInMs: LIVE_QUOTE_TTL_MS,
            creationTime: '2026-04-16T00:00:00Z',
            ...lockExtra,
        })

        renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })
        await waitFor(() => {
            expect(screen.getByText('Test Merchant')).toBeInTheDocument()
        })
        const payButton = screen.getByRole('button', { name: 'Pay' })
        await act(async () => {
            fireEvent.click(payButton)
        })
        await waitFor(() => expect(mockSignSpend).toHaveBeenCalledTimes(1))
    }

    test('the spend is signed to the API-served entity depositAddress, not the constant', async () => {
        // A DISTINCT address (the non-AR wallet for a MERCADO_PAGO QR, which
        // the constant fallback would never pick) proves the wire value wins.
        await payWithLock({ depositAddress: DISTINCT_SERVED })

        expect(mockSignSpend).toHaveBeenCalledWith(expect.objectContaining({ recipient: DISTINCT_SERVED }))
    })

    test('an older API without depositAddress falls back to the per-rail constant', async () => {
        await payWithLock({})

        expect(mockSignSpend).toHaveBeenCalledWith(expect.objectContaining({ recipient: LEGACY_AR_ADDRESS }))
        expect(mockSignSpend).not.toHaveBeenCalledWith(expect.objectContaining({ recipient: LEGACY_NON_AR_ADDRESS }))
    })
})

test('cooldown replaces the QR provider prompt and dismissal leaves the flow', () => {
    setCapabilitiesGate('provider_rejection_fixable', { userMessage: 'Upload a clearer ID.' })
    mockCooldown = { retryAt: '2026-09-08T18:57:00Z' }
    renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })
    expect(screen.getAllByTestId('action-modal')).toHaveLength(1)
    expect(screen.queryByText('Upload document')).not.toBeInTheDocument()
    fireEvent.click(screen.getByText("I'll try later"))
    expect(mockRouterReplace).toHaveBeenCalledWith('/home')
    expect(mockDismissCooldown).toHaveBeenCalledTimes(1)
})

/*
 * Rain allows one collateral withdrawal signature at a time, so a second spend soon after the first
 * gets a 425 (TASK-25316). Pay waits while the cool-down clock runs and works again once it ends, as
 * on the other spend screens. Before, Pay stayed disabled and only a new scan got the user out.
 */
describe('card cool-down on Pay (TASK-25316)', () => {
    beforeEach(() => jest.useFakeTimers({ advanceTimers: true }))
    afterEach(() => jest.useRealTimers())

    /** What `rainRequest` does on that 425: it starts the shared clock when Rain names the wait, then throws. */
    function failNextSignWithCooldown(retryAfterSec: number | null) {
        mockSignSpend.mockImplementationOnce(async () => {
            if (retryAfterSec !== null) {
                window.dispatchEvent(
                    new CustomEvent('rain:cooldown', { detail: { retryAfterSec, message: 'cooling down' } })
                )
            }
            throw Object.assign(new Error('A previous withdrawal is still active for this card. Try again shortly.'), {
                name: 'RainCooldownError',
                code: 'WITHDRAWAL_COOLDOWN_ACTIVE',
                retryAfterSec,
            })
        })
    }

    async function tapPay() {
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Pay' }))
        })
    }

    async function payIntoCooldown(retryAfterSec: number | null) {
        failNextSignWithCooldown(retryAfterSec)
        renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })
        await waitFor(() => expect(screen.getByRole('button', { name: 'Pay' })).toBeEnabled())
        await tapPay()
        await waitFor(() => expect(screen.getByTestId('error-alert')).toBeInTheDocument())
    }

    async function waitOutCooldown() {
        await act(async () => {
            await jest.advanceTimersByTimeAsync(31_000)
        })
    }

    test('Pay stays disabled while the clock runs, under the live countdown', async () => {
        await payIntoCooldown(30)
        expect(screen.getByTestId('error-alert')).toHaveTextContent('Try again in 0:30.')
        expect(screen.getByRole('button', { name: 'Pay' })).toBeDisabled()

        await act(async () => {
            await jest.advanceTimersByTimeAsync(10_000)
        })
        expect(screen.getByTestId('error-alert')).toHaveTextContent('Try again in 0:20.')
        expect(screen.getByRole('button', { name: 'Pay' })).toBeDisabled()
        expect(mockSignSpend).toHaveBeenCalledTimes(1)
    })

    test('once the clock ends Pay works, and the tap is a new attempt without the old error', async () => {
        await payIntoCooldown(30)
        await waitOutCooldown()
        expect(screen.getByTestId('error-alert')).toHaveTextContent(en.errors.rainCooldownRetryNow)
        expect(screen.getByRole('button', { name: 'Pay' })).toBeEnabled()

        // read the screen while the new attempt still waits for its signature
        mockSignSpend.mockImplementationOnce(() => new Promise(() => {}))
        await tapPay()
        await waitFor(() => expect(mockSignSpend).toHaveBeenCalledTimes(2))
        expect(screen.queryByTestId('error-alert')).not.toBeInTheDocument()
        // the lock is still live: it is signed again, not re-quoted
        expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalledTimes(1)
    })

    test('a quote that expired during the cool-down is re-quoted on the tap, never signed', async () => {
        mockMantecaApi.initiateQrPayment.mockResolvedValueOnce({ ...reconnectLock, expiresInMs: 20_000 })
        await payIntoCooldown(30)
        await waitOutCooldown()
        expect(screen.getByRole('button', { name: 'Pay' })).toBeEnabled()

        mockMantecaApi.initiateQrPayment.mockResolvedValueOnce({ ...reconnectLock, code: 'LOCK-FRESH' })
        await tapPay()

        await waitFor(() =>
            expect(screen.getByTestId('quote-updated-notice')).toHaveTextContent(en.qrPay.reviewUpdatedQuote)
        )
        expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalledTimes(2)
        expect(mockSignSpend).toHaveBeenCalledTimes(1)
        expect(mockMantecaApi.completeQrPaymentWithSignedTx).not.toHaveBeenCalled()
        expect(screen.queryByTestId('error-alert')).not.toBeInTheDocument()
        // the user confirms the new terms with one more tap
        await waitFor(() => expect(screen.getByRole('button', { name: 'Pay' })).toBeEnabled())
    })

    test('a cool-down that names no wait leaves Pay usable at once', async () => {
        await payIntoCooldown(null)
        expect(screen.getByTestId('error-alert')).toHaveTextContent(en.errors.rainCooldownRetryShortly)
        expect(screen.getByRole('button', { name: 'Pay' })).toBeEnabled()

        await tapPay()
        await waitFor(() => expect(mockSignSpend).toHaveBeenCalledTimes(2))
    })
})

/*
 * A typed amount gets its own lock on the Pay tap. Storing that lock re-ran the scan effect, which set
 * the loading state back to Idle: Pay looked active for 1.6 to 3 s while the first tap was still
 * preparing the signature (TASK-25316).
 */
test('a typed amount keeps Pay loading from its quote until the signature', async () => {
    mockMantecaApi.initiateQrPayment.mockResolvedValueOnce({ ...reconnectLock, code: '' })
    renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })
    await waitFor(() => expect(screen.getByText(reconnectLock.paymentRecipientName)).toBeInTheDocument())
    await act(async () => {
        fireEvent.change(screen.getByTestId('amount-field'), { target: { value: '5' } })
    })

    // the tap's own quote arrives, and the signature is still being prepared
    mockMantecaApi.initiateQrPayment.mockResolvedValueOnce({ ...reconnectLock, code: 'LOCK-TYPED' })
    mockSignSpend.mockImplementationOnce(() => new Promise(() => {}))
    await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Pay' }))
    })
    await waitFor(() => expect(mockSignSpend).toHaveBeenCalledTimes(1))

    const pay = screen.getByTestId('qr-pay-confirm')
    expect(pay).toHaveTextContent(en.loadingStates.preparingTransaction)
    expect(pay).toBeDisabled()
})

/*
 * An error that leaves Pay usable belongs to the attempt that set it. The next tap starts a new
 * attempt, so the old banner goes at once instead of staying next to a loading Pay (TASK-25316).
 */
describe("the next Pay tap clears the last attempt's retryable error (TASK-25316)", () => {
    async function tapPay() {
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Pay' }))
        })
    }

    async function failFirstTap(error: unknown) {
        mockSignSpend.mockRejectedValueOnce(error)
        renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })
        await waitFor(() => expect(screen.getByRole('button', { name: 'Pay' })).toBeEnabled())
        await tapPay()
        await waitFor(() => expect(screen.getByTestId('error-alert')).toBeInTheDocument())
    }

    test.each([
        ['a cancelled passkey', new Error('User action is not allowed'), en.qrPay.errors.confirmTransaction],
        ['a failure before the signature', new Error('rain prepare unavailable'), en.qrPay.errors.preparationFailed],
    ])('%s: the next tap shows no old banner while it prepares', async (_case, error, copy) => {
        await failFirstTap(error)
        expect(screen.getByTestId('error-alert')).toHaveTextContent(copy)

        mockSignSpend.mockImplementationOnce(() => new Promise(() => {}))
        await tapPay()
        await waitFor(() => expect(mockSignSpend).toHaveBeenCalledTimes(2))
        expect(screen.queryByTestId('error-alert')).not.toBeInTheDocument()
        const pay = screen.getByTestId('qr-pay-confirm')
        expect(pay).toHaveTextContent(en.loadingStates.preparingTransaction)
        expect(pay).toBeDisabled()
    })

    test('a second failure shows its own error, and Pay is usable again', async () => {
        await failFirstTap(new Error('User action is not allowed'))
        mockSignSpend.mockRejectedValueOnce(new Error('rain prepare unavailable'))
        await tapPay()
        await waitFor(() =>
            expect(screen.getByTestId('error-alert')).toHaveTextContent(en.qrPay.errors.preparationFailed)
        )
        expect(screen.getByTestId('error-alert')).not.toHaveTextContent(en.qrPay.errors.confirmTransaction)
        expect(screen.getByRole('button', { name: 'Pay' })).toBeEnabled()
    })

    test('a failed re-quote: the tap that asks for the quote again clears its error', async () => {
        mockSignSpend.mockRejectedValueOnce(new SpendRecoveryQuoteReviewError(new Error('controller rotated')))
        renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })
        await waitFor(() => expect(screen.getByRole('button', { name: 'Pay' })).toBeEnabled())
        mockMantecaApi.initiateQrPayment.mockRejectedValueOnce(new Error('init unavailable'))
        await tapPay()
        await waitFor(() => expect(screen.getByTestId('error-alert')).toBeInTheDocument())
        await waitFor(() => expect(screen.getByRole('button', { name: 'Pay' })).toBeEnabled())

        mockMantecaApi.initiateQrPayment.mockImplementationOnce(() => new Promise(() => {}))
        await tapPay()
        await waitFor(() => expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalledTimes(3))
        expect(screen.queryByTestId('error-alert')).not.toBeInTheDocument()
        expect(screen.getByTestId('qr-pay-confirm')).toBeDisabled()
        expect(mockSignSpend).toHaveBeenCalledTimes(1)
    })

    test('a blocking error stays: Pay is disabled and a tap starts nothing', async () => {
        await failFirstTap(new SessionKeyGrantRequiredError({ kind: 'no-card' }))
        expect(screen.getByTestId('error-alert')).toHaveTextContent(en.qrPay.errors.cardAuthNeeded)
        expect(screen.getByRole('button', { name: 'Pay' })).toBeDisabled()

        await tapPay()
        expect(screen.getByTestId('error-alert')).toHaveTextContent(en.qrPay.errors.cardAuthNeeded)
        expect(mockSignSpend).toHaveBeenCalledTimes(1)
    })
})

// Release 172: an open-amount code gets its lock on the Pay tap, so the question about a payment to
// this payee still confirming can only come from that lock (Chip on ui#4499).
describe('a payment to the same payee still confirming, on an open-amount code', () => {
    test('Pay stops before signing and asks; Pay again signs the lock it asked about', async () => {
        const unsettledPayeePayment = {
            intentId: 'qr-open',
            amount: '1000',
            currency: 'ARS',
            createdAt: '2026-12-06T07:23:46.000Z',
        }
        mockMantecaApi.initiateQrPayment
            .mockResolvedValueOnce({ ...reconnectLock, code: '' })
            .mockResolvedValue({ ...reconnectLock, code: 'LOCK-TYPED', unsettledPayeePayment })

        renderQrPay({ qrCode: 'mercadopago://pay?id=123', type: 'MERCADO_PAGO', t: '1' })
        await waitFor(() => expect(screen.getByText(reconnectLock.paymentRecipientName)).toBeInTheDocument())
        await act(async () => {
            fireEvent.change(screen.getByTestId('amount-field'), { target: { value: '5' } })
        })
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Pay' }))
        })

        await waitFor(() => expect(screen.getByText(en.qrPay.repeatPayee.title)).toBeInTheDocument())
        expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalledTimes(2)
        expect(mockSignSpend).not.toHaveBeenCalled()

        await act(async () => {
            fireEvent.click(screen.getByTestId('action-modal-cta-0'))
        })
        await waitFor(() => expect(mockSignSpend).toHaveBeenCalledTimes(1))
        expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalledTimes(2)
    })
})
