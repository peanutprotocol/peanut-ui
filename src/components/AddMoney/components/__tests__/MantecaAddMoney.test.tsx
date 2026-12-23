let mockUserId = 'legacy-user'
let mockLimitBlocks = false
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({
        user: {
            user: { userId: mockUserId },
            capabilities: mockCapabilityBlock(),
            identityVerification: { status: mockIsIdentityVerified ? 'verified' : 'not_started' },
        },
        fetchUser: mockFetchUser,
    }),
}))
/**
 * MantecaAddMoney — denomination defaulting + URL round-trip.
 *
 * The input must open in the country's LOCAL currency (ARS/BRL) — matching the
 * withdraw flow — unless the URL explicitly pins one (?currency=USD). This was
 * silently narrowed to Brazil-only once (3ab066885); this suite pins it.
 * The ?currency= param stores ISO codes while AmountInput reports display
 * symbols ('R$'), so the write-back must map symbol → code or the enum parser
 * silently drops it. Nested primitives are stubbed so only this component's
 * own logic is under test.
 */
import React from 'react'
import { withFeatureReport } from '@/test-utils/featureReport.fixture'
import type { FeatureReportEntry, NextAction, RailCapability } from '@/types/capabilities'
import { act, fireEvent, render as rtlRender, screen, waitFor, within } from '@testing-library/react'
import { IntlWrapper } from '@/test-utils/intl'
import en from '@/i18n/app/messages/en.json'
import { MantecaAccountUnavailable } from '@/components/Common/MantecaAccountUnavailable'
import { LOCAL_SERVED_ELSEWHERE_REASON } from '@/features/kyc-features/report'
// jest.mock calls are hoisted above this import, so the mocks below apply to it
import MantecaAddMoney from '../MantecaAddMoney'
import posthog from 'posthog-js'
import { ApiError } from '@/services/api-error'

const render = (ui: React.ReactElement, options?: Omit<Parameters<typeof rtlRender>[1], 'wrapper'>) =>
    rtlRender(ui, { wrapper: IntlWrapper, ...options })

const mockParams: Record<string, string> = {}
jest.mock('next/navigation', () => ({
    useParams: () => mockParams,
    useSearchParams: () => ({ get: () => null }),
    useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), prefetch: jest.fn() }),
    // the residence screen renders NavHeader, whose maintenance banner reads it
    usePathname: () => '/add-money',
}))

const mockQueryState: Record<string, unknown> = {}
const mockSetQueryState = jest.fn((updates: Record<string, unknown>) => {
    Object.entries(updates).forEach(([k, v]) => {
        mockQueryState[k] = v
    })
})
jest.mock('nuqs', () => ({
    useQueryStates: () => [mockQueryState, mockSetQueryState],
    parseAsString: {},
    parseAsStringEnum: () => ({}),
}))

// the open-order lookup's answer; every other query answers nothing
const SETTLED_NONE = { data: { data: null }, isFetching: false, isError: false }
const mockRefetchOpenDeposit = jest.fn()
const mockSetQueryData = jest.fn()
const mockInvalidateQueries = jest.fn()
let mockOpenDepositLookup: { data?: unknown; isFetching: boolean; isError?: boolean } = SETTLED_NONE
jest.mock('@tanstack/react-query', () => ({
    useQueryClient: () => ({ invalidateQueries: mockInvalidateQueries, setQueryData: mockSetQueryData }),
    useQuery: ({ queryKey }: { queryKey: unknown[] }) =>
        queryKey[0] === 'manteca-open-deposit'
            ? { ...mockOpenDepositLookup, refetch: mockRefetchOpenDeposit }
            : { data: undefined, refetch: jest.fn() },
}))

jest.mock('@/hooks/useSafeBack', () => ({ useSafeBack: () => jest.fn(), useReturnTo: () => jest.fn() }))

jest.mock('@/components/AddMoney/consts', () => ({
    countryData: [
        { type: 'country', id: 'AR', path: 'argentina', title: 'Argentina', currency: 'ARS' },
        { type: 'country', id: 'BR', path: 'brazil', title: 'Brazil', currency: 'BRL' },
    ],
}))

jest.mock('@/utils/native-routes', () => ({ addMoneyCountryUrl: (path: string) => `/add-money/${path}` }))

jest.mock('@/hooks/useCurrency', () => ({
    useCurrency: (code: string | null) => ({
        code,
        symbol: code === 'BRL' ? 'R$' : code,
        price: { buy: 1000, sell: 1000 },
        isLoading: false,
        isError: false,
    }),
}))

let mockCapabilitiesLoading = false
let mockResidence: string | null = null
let mockRails: RailCapability[] = []
let mockClosedCountries = new Set<string>()
let mockCapabilityRevision = 0
const mockCapabilityListeners = new Set<() => void>()
const mockSubscribeCapabilities = (listener: () => void) => {
    mockCapabilityListeners.add(listener)
    return () => {
        mockCapabilityListeners.delete(listener)
    }
}
let mockApiArs: FeatureReportEntry | null = null
let mockNextActions: NextAction[] = []
const mockCapabilityBlock = () => {
    const block = withFeatureReport(
        { rails: mockRails, nextActions: mockNextActions, restrictions: [] },
        {
            identity: { status: mockIsIdentityVerified ? 'verified' : 'not_started' },
            residence: mockResidence,
            mantecaClosedCountries: mockClosedCountries,
        }
    )
    if (mockApiArs && block.features)
        block.features = {
            ...block.features,
            local: { ...block.features.local, accounts: { ...block.features.local.accounts, ARS: mockApiArs } },
        }
    return block
}
const mockFetchUser = jest.fn(async () => {
    mockClosedCountries = new Set([mockParams.country === 'brazil' ? 'BR' : 'AR'])
    mockCapabilityRevision += 1
    mockCapabilityListeners.forEach((listener) => listener())
    return { capabilities: mockCapabilityBlock() }
})
jest.mock('@/hooks/useCapabilities', () => ({
    useCapabilities: () => {
        jest.requireActual('react').useSyncExternalStore(mockSubscribeCapabilities, () => mockCapabilityRevision)
        return {
            capabilities: mockCapabilityBlock(),
            rails: mockRails,
            nextActions: mockNextActions,
            isLoading: mockCapabilitiesLoading,
        }
    },
}))
let mockIsIdentityVerified = true
let mockIsVerifiedForCountry = true
jest.mock('@/hooks/useIdentityVerification', () => ({ useIdentityVerification: () => ({}) }))
jest.mock('@/hooks/useVerification', () => ({
    useVerification: () => ({ identityVerified: mockIsIdentityVerified, canUse: () => mockIsVerifiedForCountry }),
}))
// regions.utils reads AddMoney/consts at load, which this test mocks
jest.mock('@/utils/regions.utils', () => ({}))
let mockRejection: Record<string, unknown> = { state: 'happy' }
jest.mock('@/utils/provider-rejection.utils', () => ({ deriveProviderRejection: () => mockRejection }))
const mockKycFlow = {
    error: null as string | null,
    isLoading: false,
    showWrapper: false,
    isModalOpen: false,
    handleFixableRejection: jest.fn(),
    handleSelfHealResubmit: jest.fn(),
    handleRestartIdentity: jest.fn(),
    handleInitiateKyc: jest.fn(),
}
jest.mock('@/hooks/useMultiPhaseKycFlow', () => ({
    useMultiPhaseKycFlow: () => mockKycFlow,
}))
jest.mock('@/features/limits/hooks/useLimitsValidation', () => ({
    useLimitsValidation: () => ({ isBlocking: mockLimitBlocks, isWarning: false, currency: 'USD' }),
}))

const mockDeposit = jest.fn()
const mockGetOpenDeposit = jest.fn()
jest.mock('@/services/manteca', () => ({
    mantecaApi: {
        deposit: (...args: unknown[]) => mockDeposit(...args),
        getOpenDeposit: (...args: unknown[]) => mockGetOpenDeposit(...args),
    },
}))
// the real mantecaApi.deposit runs over this in the malformed-order case
const mockServerFetch = jest.fn()
jest.mock('@/utils/api-fetch', () => ({
    ...jest.requireActual('@/utils/api-fetch'),
    serverFetch: (...args: unknown[]) => mockServerFetch(...args),
}))
jest.mock('@/utils/sentry-lazy', () => ({ ...jest.requireActual('@/utils/sentry-lazy'), captureMessage: jest.fn() }))
const mockSetIsSupportModalOpen = jest.fn()
const mockOpenSupportWithMessage = jest.fn()
jest.mock('@/context/ModalsContext', () => ({
    useModalsContext: () => ({
        setIsSupportModalOpen: mockSetIsSupportModalOpen,
        openSupportWithMessage: mockOpenSupportWithMessage,
    }),
    useModalsContextOptional: () => null,
}))
jest.mock('posthog-js', () => ({ capture: jest.fn() }))
const mockUpdateUserById = jest.fn()
jest.mock('@/app/actions/users', () => ({ updateUserById: (...args: unknown[]) => mockUpdateUserById(...args) }))

jest.mock('@/components/Kyc/SumsubKycModals', () => ({
    SumsubKycModals: ({ flow }: { flow: { isModalOpen: boolean; showWrapper: boolean } }) => (
        <>
            {flow.isModalOpen && <div role="dialog" aria-label="Verification in progress" />}
            {flow.showWrapper && <div data-testid="verification-sdk" />}
        </>
    ),
}))
jest.mock('@/components/Kyc/modals/KycFailedModal', () => ({
    KycFailedModal: ({ visible }: { visible: boolean }) =>
        visible ? <div data-testid="identity-failed-modal" /> : null,
}))
// captures the KYC modal wiring so a test can drive its CTA
type KycModalProps = {
    visible: boolean
    variant?: string
    reasonCode?: string
    taxIdCountry?: string
    error?: string | null
    onClose: () => void
    onVerify: () => Promise<unknown>
}
let lastKycModalProps: KycModalProps | null = null
jest.mock('@/components/Kyc/InitiateKycModal', () => ({
    InitiateKycModal: (props: KycModalProps) => {
        lastKycModalProps = props
        return props.visible ? (
            <div role="dialog" aria-label="Identity verification">
                {props.error && <div role="alert">{props.error}</div>}
                <button onClick={() => void props.onVerify()}>Start verification</button>
            </div>
        ) : null
    },
}))
jest.mock('@/components/AddMoney/components/MantecaDepositShareDetails', () => ({
    __esModule: true,
    default: ({
        depositDetails,
        onStartOver,
        onChangeAmount,
    }: {
        depositDetails?: { id?: string }
        onStartOver?: () => void
        onChangeAmount?: () => void
    }) => (
        <div data-testid="share-details" data-order-id={depositDetails?.id ?? ''}>
            <button onClick={onStartOver}>Start a new deposit</button>
            {onChangeAmount && <button onClick={onChangeAmount}>Change amount</button>}
        </div>
    ),
}))

// records the props MantecaAddMoney hands to the amount step
type InputStepProps = {
    details?: React.ReactNode
    tokenAmount?: string
    initialDenomination?: string
    setCurrentDenomination: (denomination: string) => void
    onSubmit: () => Promise<void>
    error?: string | null
    providerFinePrint?: React.ReactElement<{ providerId: string }>
    submitLabel?: string
    flowErrorAction?: { label: string; onClick: () => void }
}
let lastInputStepProps: InputStepProps | null = null
jest.mock('@/components/AddMoney/components/InputAmountStep', () => ({
    __esModule: true,
    default: (props: InputStepProps) => {
        lastInputStepProps = props
        return <div data-testid="input-amount-step" data-denomination={props.initialDenomination} />
    },
}))

const setCountry = (path: string) => {
    mockParams.country = path
}

beforeEach(() => {
    window.sessionStorage.clear()
    mockUserId = 'legacy-user'
    mockRefetchOpenDeposit.mockReset()
    Object.keys(mockQueryState).forEach((k) => delete mockQueryState[k])
    mockSetQueryState.mockClear()
    lastInputStepProps = null
    lastKycModalProps = null
    mockIsVerifiedForCountry = true
    mockIsIdentityVerified = true
    mockCapabilitiesLoading = false
    mockResidence = null
    mockRails = []
    mockApiArs = null
    mockNextActions = []
    mockClosedCountries = new Set()
    mockFetchUser.mockClear()
    mockRejection = { state: 'happy' }
    Object.values(mockKycFlow).forEach((v) => typeof v === 'function' && (v as jest.Mock).mockClear())
    mockKycFlow.error = null
    mockKycFlow.isModalOpen = false
    mockKycFlow.showWrapper = false
    mockKycFlow.handleInitiateKyc.mockReset().mockResolvedValue(true)
    mockKycFlow.handleRestartIdentity.mockReset().mockResolvedValue(true)
    mockKycFlow.handleFixableRejection.mockReset().mockResolvedValue(true)
    mockDeposit.mockReset()
    mockGetOpenDeposit.mockReset().mockResolvedValue({ data: null })
    mockOpenDepositLookup = SETTLED_NONE
    mockOpenSupportWithMessage.mockReset()
    mockSetIsSupportModalOpen.mockReset()
})

describe('denomination default', () => {
    test('Argentina opens in ARS (local currency), not USD', () => {
        setCountry('argentina')
        render(<MantecaAddMoney />)

        expect(screen.getByTestId('input-amount-step')).toHaveAttribute('data-denomination', 'ARS')
    })

    test('an explicit ?currency=USD deep-link still wins', () => {
        setCountry('argentina')
        mockQueryState.currency = 'USD'
        render(<MantecaAddMoney />)

        expect(screen.getByTestId('input-amount-step')).toHaveAttribute('data-denomination', 'USD')
    })
})

describe('provider fine print', () => {
    test('Argentina names the Argentine Manteca entity under the amount', () => {
        setCountry('argentina')
        render(<MantecaAddMoney />)

        expect(lastInputStepProps!.providerFinePrint?.props.providerId).toBe('manteca-ar')
    })
})

// TASK-25101: replays showed Argentines leaving the amount screen without knowing that
// the CBU and alias come next. They are minted per order, so the screen names the next step.
describe('ARS amount screen button names the transfer details that come next', () => {
    test('Argentina labels the button with the next step', () => {
        setCountry('argentina')
        render(<MantecaAddMoney />)

        expect(lastInputStepProps!.submitLabel).toBe(en.addMoney.manteca.seeTransferDetails)
    })

    test('the button still creates the order for the typed amount before any details show', async () => {
        setCountry('argentina')
        mockQueryState.amount = '10000'
        mockDeposit.mockResolvedValue({ id: 'ars-order' })
        render(<MantecaAddMoney />)

        await act(() => lastInputStepProps!.onSubmit())

        expect(mockDeposit).toHaveBeenCalledWith({ amount: '10000', isUsdDenominated: false, currency: 'ARS' })
        expect(mockSetQueryState).toHaveBeenCalledWith({ step: 'depositDetails' })
    })

    // Release 171 chaos test: five instant taps sent five POST /manteca/deposit, five orders.
    test('a burst of taps creates one order', async () => {
        setCountry('argentina')
        mockQueryState.amount = '10000'
        let answer: (value: { id: string }) => void = () => {}
        mockDeposit.mockReturnValue(new Promise((resolve) => (answer = resolve)))
        render(<MantecaAddMoney />)

        // every tap reads the props of one render, as five taps inside one frame do
        const submit = lastInputStepProps!.onSubmit
        let taps: Promise<void>[] = []
        act(() => {
            taps = Array.from({ length: 5 }, () => submit())
        })
        await act(async () => {
            answer({ id: 'ars-order' })
            await Promise.all(taps)
        })

        expect(mockDeposit).toHaveBeenCalledTimes(1)
    })

    test('a tap after a failed order sends the request again', async () => {
        setCountry('argentina')
        mockQueryState.amount = '10000'
        mockDeposit.mockRejectedValueOnce(new TypeError('Failed to fetch'))
        mockDeposit.mockResolvedValueOnce({ id: 'ars-order' })
        render(<MantecaAddMoney />)

        await act(() => lastInputStepProps!.onSubmit())
        await act(() => lastInputStepProps!.onSubmit())

        expect(mockDeposit).toHaveBeenCalledTimes(2)
        expect(mockSetQueryState).toHaveBeenCalledWith({ step: 'depositDetails' })
    })

    test('Brazil keeps the plain Continue', () => {
        setCountry('brazil')
        render(<MantecaAddMoney />)

        expect(lastInputStepProps!.submitLabel).toBeUndefined()
    })
})

describe('denomination change → URL write-back', () => {
    test('toggling to USD writes USD', () => {
        setCountry('argentina')
        render(<MantecaAddMoney />)

        lastInputStepProps!.setCurrentDenomination('USD')

        expect(mockSetQueryState).toHaveBeenCalledWith({ currency: 'USD' })
    })
})

/**
 * Post-KYC "upload document" loop (add-money, Manteca). A rail that needs a
 * specific Sumsub RFI (source of funds, PEP/FEP) carries a `sumsub:*` action
 * key on its verdict; the modal's CTA must hand that key to the flow instead of
 * the generic resubmit, or Sumsub opens the already-complete ID-reupload action
 * ("profile verified"), nothing is submitted, and Continue shows the same modal.
 */
describe('KYC modal — fixable Manteca rejection', () => {
    const sofRejection = {
        provider: 'MANTECA',
        state: 'fixable',
        userMessage: 'We need information about your source of funds.',
        reasonCode: 'source_of_funds',
        actionKey: 'sumsub:source_of_funds',
    }

    test('Continue on an un-upgraded rail opens the provider_rejection modal with the reason code', async () => {
        setCountry('argentina')
        mockIsVerifiedForCountry = false
        mockRejection = sofRejection
        mockQueryState.amount = '100'
        render(<MantecaAddMoney />)

        await act(() => lastInputStepProps!.onSubmit())

        expect(lastKycModalProps!.visible).toBe(true)
        expect(lastKycModalProps!.variant).toBe('provider_rejection')
        expect(lastKycModalProps!.reasonCode).toBe('source_of_funds')
    })

    test('the CTA hands the whole rejection (incl. actionKey) to handleFixableRejection', async () => {
        setCountry('argentina')
        mockIsVerifiedForCountry = false
        mockRejection = sofRejection
        render(<MantecaAddMoney />)

        await act(() => lastInputStepProps!.onSubmit())
        await act(() => lastKycModalProps!.onVerify())

        expect(mockKycFlow.handleFixableRejection).toHaveBeenCalledWith(sofRejection)
        expect(mockKycFlow.handleSelfHealResubmit).not.toHaveBeenCalled()
        expect(mockKycFlow.handleInitiateKyc).not.toHaveBeenCalled()
    })
})

// The rail the API sends when Manteca's onboarding ID check failed or the ID expired: a step, carrying the restart.
describe('KYC modal — Manteca asks for a new ID', () => {
    const { deriveProviderRejection } = jest.requireActual('@/utils/provider-rejection.utils')
    const mantecaIdRequest = (reason: string, resolved: boolean): RailCapability => {
        const restart = { key: 'restart-identity', kind: 'restart-identity' as const, purpose: reason }
        return {
            id: 'manteca.bank_transfer_ar',
            provider: 'manteca',
            method: 'BANK_TRANSFER_AR',
            channel: 'bank',
            country: 'AR',
            currency: 'ARS',
            status: 'requires-info',
            blockingActions: [restart.key],
            reason: { code: reason, userMessage: 'Your ID has expired.' },
            ...(resolved
                ? {
                      resolved: {
                          status: 'blocked' as const,
                          blocking: {
                              code: reason,
                              userMessage: 'Your ID has expired.',
                              selfHealable: true,
                              selfHealKind: 'restart-identity' as const,
                          },
                          nextAction: restart,
                      },
                  }
                : {}),
        }
    }

    test.each([
        ['id_expired', true],
        ['id_verification_failed', true],
        ['id_expired', false],
    ])(
        'an ID Manteca asks for again (%s, verdict sent: %s) opens the identity restart, never a resubmit',
        async (reason, resolved) => {
            setCountry('argentina')
            mockIsVerifiedForCountry = false
            mockRejection = deriveProviderRejection([mantecaIdRequest(reason, resolved)], 'MANTECA', [
                { key: 'restart-identity', kind: 'restart-identity', purpose: reason },
            ])
            render(<MantecaAddMoney />)

            expect(lastKycModalProps!.visible).toBe(true)
            expect(lastKycModalProps!.variant).toBe('restart_identity')
            expect(lastKycModalProps!.reasonCode).toBe(reason)
            await act(() => lastKycModalProps!.onVerify())

            expect(mockKycFlow.handleRestartIdentity).toHaveBeenCalled()
            expect(mockKycFlow.handleFixableRejection).not.toHaveBeenCalled()
            expect(mockKycFlow.handleSelfHealResubmit).not.toHaveBeenCalled()
            expect(mockKycFlow.handleInitiateKyc).not.toHaveBeenCalled()
        }
    )
})

/**
 * The gate comes BEFORE the amount. Manteca mints a CVU/QR for an exact locked
 * amount, so the amount screen has to stay first among the coordinates — but a
 * user who cannot deposit should learn it on arrival, not after typing a number.
 * The amount step stays mounted underneath so a dismissed drawer leaves a screen
 * that explains itself. The intro it opens is covered in InitiateKycModal.intro.
 */
describe('identity gate on arrival', () => {
    test('an unverified user lands on the amount step with the gate already open', () => {
        setCountry('argentina')
        mockIsVerifiedForCountry = false
        mockIsIdentityVerified = false
        render(<MantecaAddMoney />)

        expect(lastKycModalProps!.visible).toBe(true)
        expect(lastKycModalProps!.variant).toBe('country_payments')
        expect(lastKycModalProps!.taxIdCountry).toBe('AR')
        // the amount input is underneath, not replaced
        expect(screen.getByTestId('input-amount-step')).toBeInTheDocument()
        expect(mockDeposit).not.toHaveBeenCalled()
    })

    test('a verified user sees no gate', () => {
        setCountry('argentina')
        render(<MantecaAddMoney />)

        expect(lastKycModalProps!.visible).toBe(false)
    })

    test('no gate flashes while the capabilities are still loading', () => {
        setCountry('argentina')
        mockIsVerifiedForCountry = false
        mockCapabilitiesLoading = true
        render(<MantecaAddMoney />)

        expect(lastKycModalProps!.visible).toBe(false)
    })

    test('Continue re-opens the gate after the user dismissed it', async () => {
        setCountry('argentina')
        mockIsVerifiedForCountry = false
        mockIsIdentityVerified = false
        render(<MantecaAddMoney />)

        act(() => lastKycModalProps!.onClose())
        expect(lastKycModalProps!.visible).toBe(false)

        await act(() => lastInputStepProps!.onSubmit())

        expect(lastKycModalProps!.visible).toBe(true)
    })

    test('a dismissed gate stays closed on re-render', () => {
        setCountry('argentina')
        mockIsVerifiedForCountry = false
        const { rerender } = render(<MantecaAddMoney />)

        act(() => lastKycModalProps!.onClose())
        rerender(<MantecaAddMoney />)

        expect(lastKycModalProps!.visible).toBe(false)
    })
})

describe('KYC start failure recovery', () => {
    test.each([
        ['ordinary onboarding', { state: 'happy' }, 'handleInitiateKyc'],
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
        setCountry('argentina')
        mockIsVerifiedForCountry = false
        mockIsIdentityVerified = false
        mockRejection = rejection
        const startError = 'Verification could not start. Please try again.'
        mockKycFlow[action].mockImplementation(async () => {
            mockKycFlow.error = startError
            return false
        })
        const view = render(<MantecaAddMoney />)
        expect(screen.getByRole('dialog', { name: 'Identity verification' })).toBeVisible()

        await act(async () => {
            await lastKycModalProps!.onVerify()
        })
        view.rerender(<MantecaAddMoney />)

        expect(mockKycFlow[action]).toHaveBeenCalledTimes(1)
        const dialog = screen.getByRole('dialog', { name: 'Identity verification' })
        expect(dialog).toBeVisible()
        expect(within(dialog).getByRole('alert')).toHaveTextContent(startError)
        expect(screen.queryByRole('dialog', { name: 'Verification in progress' })).not.toBeInTheDocument()
        expect(screen.queryByTestId('verification-sdk')).not.toBeInTheDocument()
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
            setCountry('argentina')
            mockIsVerifiedForCountry = false
            mockRejection = rejection
            let finishStart!: (success: boolean) => void
            mockKycFlow[action].mockImplementation(
                () =>
                    new Promise<boolean>((resolve) => {
                        finishStart = resolve
                    })
            )
            const view = render(<MantecaAddMoney />)
            expect(screen.getByRole('dialog', { name: 'Identity verification' })).toBeVisible()
            let verification!: Promise<unknown>
            act(() => {
                verification = lastKycModalProps!.onVerify()
            })
            expect(screen.getByRole('dialog', { name: 'Identity verification' })).toBeVisible()

            await act(async () => {
                mockKycFlow.showWrapper = true
                finishStart(true)
                await verification
            })
            expect(mockKycFlow[action]).toHaveBeenCalledTimes(1)
            expect(screen.queryByRole('dialog', { name: 'Identity verification' })).not.toBeInTheDocument()
            expect(screen.getByTestId('input-amount-step')).toBeInTheDocument()
            expect(screen.queryByText('We need information about your source of funds.')).not.toBeInTheDocument()

            mockKycFlow.showWrapper = false
            view.rerender(<MantecaAddMoney />)
            expect(screen.queryByRole('dialog', { name: 'Identity verification' })).not.toBeInTheDocument()
            expect(screen.getByTestId('input-amount-step')).toBeInTheDocument()
        }
    )

    test('waits for ordinary start to succeed before closing its drawer', async () => {
        setCountry('argentina')
        mockIsVerifiedForCountry = false
        mockIsIdentityVerified = false
        let finishStart!: (success: boolean) => void
        mockKycFlow.handleInitiateKyc.mockImplementation(
            () =>
                new Promise<boolean>((resolve) => {
                    finishStart = resolve
                })
        )
        render(<MantecaAddMoney />)
        let verification!: Promise<unknown>
        act(() => {
            verification = lastKycModalProps!.onVerify()
        })
        expect(screen.getByRole('dialog', { name: 'Identity verification' })).toBeVisible()

        await act(async () => {
            finishStart(true)
            await verification
        })

        expect(mockKycFlow.handleInitiateKyc).toHaveBeenCalledTimes(1)
        expect(screen.queryByRole('dialog', { name: 'Identity verification' })).not.toBeInTheDocument()
    })
})

describe('Manteca account rejection during deposit', () => {
    test.each([undefined, 'invalid'])('keeps generic closure guidance for country %s', (countryCode) => {
        render(
            <MantecaAccountUnavailable
                title="Add money"
                countryCode={countryCode}
                onBack={jest.fn()}
                onSupport={jest.fn()}
            />
        )

        expect(screen.getByText(en.errors.mantecaAccountRejected)).toBeInTheDocument()
    })

    test('shows the account rejection and opens support without entering KYC or creating deposit details', async () => {
        setCountry('argentina')
        mockQueryState.amount = '100'
        mockDeposit.mockRejectedValue(
            Object.assign(
                new Error('KYC_REQUIRED: Manteca closed this account for deposits and withdrawals in this country'),
                {
                    code: 'MANTECA_ACCOUNT_REJECTED',
                    status: 403,
                }
            )
        )
        render(<MantecaAddMoney />)

        await act(() => lastInputStepProps!.onSubmit())

        expect(screen.getByText(/You can’t add or withdraw money in Argentina/i)).toBeInTheDocument()
        expect(screen.getByText(/QR payments still work/i)).toBeInTheDocument()
        expect(lastKycModalProps!.visible).toBe(false)
        expect(mockKycFlow.handleInitiateKyc).not.toHaveBeenCalled()
        expect(mockDeposit).toHaveBeenCalledTimes(1)
        expect(mockFetchUser).toHaveBeenCalledTimes(1)
        expect(screen.queryByTestId('share-details')).not.toBeInTheDocument()

        const support = screen.getByRole('button', { name: /contact support/i })
        await act(() => support.click())
        expect(mockOpenSupportWithMessage).toHaveBeenCalled()
    })

    test('an API answer with the code gets the same rejection handling, and capability refresh cannot reopen KYC', async () => {
        setCountry('argentina')
        mockQueryState.amount = '100'
        mockDeposit.mockRejectedValue(
            new ApiError('KYC_REQUIRED: Manteca closed this account for deposits and withdrawals in this country', {
                status: 403,
                code: 'MANTECA_ACCOUNT_REJECTED',
            })
        )
        const view = render(<MantecaAddMoney />)

        await act(() => lastInputStepProps!.onSubmit())

        expect(screen.getByText(/You can’t add or withdraw money in Argentina/i)).toBeInTheDocument()
        expect(lastKycModalProps!.visible).toBe(false)
        expect(mockKycFlow.handleInitiateKyc).not.toHaveBeenCalled()
        expect(mockDeposit).toHaveBeenCalledTimes(1)
        expect(mockFetchUser).toHaveBeenCalledTimes(1)
        mockRejection = { state: 'fixable', userMessage: 'Please verify your identity.' }
        view.rerender(<MantecaAddMoney />)
        expect(lastKycModalProps!.visible).toBe(false)
        expect(mockKycFlow.handleInitiateKyc).not.toHaveBeenCalled()
        expect(mockDeposit).toHaveBeenCalledTimes(1)
        expect(mockFetchUser).toHaveBeenCalledTimes(1)
    })

    test('rejection guidance is scoped to the country that returned it', async () => {
        setCountry('argentina')
        mockQueryState.amount = '100'
        mockDeposit.mockRejectedValue(
            new ApiError('Manteca closed this account for deposits and withdrawals in this country', {
                status: 403,
                code: 'MANTECA_ACCOUNT_REJECTED',
            })
        )
        const view = render(<MantecaAddMoney />)
        await act(() => lastInputStepProps!.onSubmit())
        expect(screen.getByText(/You can’t add or withdraw money in Argentina/i)).toBeInTheDocument()

        setCountry('brazil')
        view.rerender(<MantecaAddMoney />)

        expect(screen.queryByText(/You can’t add or withdraw money in .+/i)).not.toBeInTheDocument()
        expect(screen.getByTestId('input-amount-step')).toBeInTheDocument()
        expect(lastKycModalProps!.visible).toBe(false)
    })
})

// An already-verified user opening a country they have not been uplifted for is
// still gated — with the cross-region copy, not the first-time one.
test('a verified user missing the regional uplift gets the cross-region gate', () => {
    setCountry('argentina')
    mockIsVerifiedForCountry = false
    render(<MantecaAddMoney />)

    expect(lastKycModalProps!.visible).toBe(true)
    expect(lastKycModalProps!.variant).toBe('cross_region')
})

/**
 * The residence rule comes before the amount and the KYC drawer. Manteca opens
 * the Argentine top-up only for an Argentine resident and rejects the rest
 * after amount + KYC, so a non-resident reads the rule on arrival — with the QR
 * route that still works from any balance — instead of sailing into a deposit
 * Manteca will refuse.
 */
describe('residence gate — Argentina', () => {
    test('a non-resident sees the residence screen, not the amount step or KYC gate', () => {
        setCountry('argentina')
        mockResidence = 'DE'
        render(<MantecaAddMoney />)

        expect(screen.queryByTestId('input-amount-step')).not.toBeInTheDocument()
        // the KYC drawer is never mounted for a non-resident
        expect(lastKycModalProps).toBeNull()
        expect(screen.getByText(/only legal residents of argentina/i)).toBeInTheDocument()
        expect(screen.getByTestId('corridor-qr-pay')).toHaveAttribute('href', '/qr-pay')
    })

    test('an Argentine resident reaches the amount step', () => {
        setCountry('argentina')
        mockResidence = 'AR'
        render(<MantecaAddMoney />)

        expect(screen.getByTestId('input-amount-step')).toBeInTheDocument()
    })
})

/**
 * Audit C4: the gate keeps non-residents out of a flow Manteca refuses (ui#3349),
 * but a user whose rail already moves money is not refused by Manteca. The
 * Accounts row reads Available for them, so the top-up opens too — the API report supplies the same answer to both.
 */
describe('residence gate — a rail that already works', () => {
    test('a non-resident with a working ars rail reaches the amount step', () => {
        setCountry('argentina')
        mockResidence = 'PT'
        mockRails = [
            {
                id: 'manteca.ars',
                provider: 'manteca',
                method: 'BANK_TRANSFER_AR',
                channel: 'bank',
                country: 'AR',
                currency: 'ARS',
                status: 'enabled',
            },
        ]
        render(<MantecaAddMoney />)

        expect(screen.getByTestId('input-amount-step')).toBeInTheDocument()
        expect(screen.queryByText(/only legal residents/i)).not.toBeInTheDocument()
    })

    test('a rail still in progress does not lift the gate', () => {
        setCountry('argentina')
        mockResidence = 'PT'
        mockRails = [
            {
                id: 'manteca.ars',
                provider: 'manteca',
                method: 'BANK_TRANSFER_AR',
                channel: 'bank',
                country: 'AR',
                currency: 'ARS',
                status: 'pending',
            },
        ]
        render(<MantecaAddMoney />)

        expect(screen.getByText(/only legal residents of argentina/i)).toBeInTheDocument()
    })

    test('the gate waits for the rails instead of refusing a depositor while they load', () => {
        setCountry('argentina')
        mockResidence = 'PT'
        mockCapabilitiesLoading = true
        render(<MantecaAddMoney />)

        expect(screen.queryByText(/only legal residents/i)).not.toBeInTheDocument()
    })
})

/**
 * The provider refuses the top-up for the account (a document it still needs).
 * The API answers a typed 422 PROVIDER_REJECTED whose `error` is the generic
 * "Unexpected error"; the screen shows what happened instead (TASK-20344).
 */
describe('provider refusal', () => {
    afterEach(() => mockDeposit.mockReset())

    test('a PROVIDER_REJECTED answer shows the refusal copy, not "Unexpected error"', async () => {
        setCountry('argentina')
        mockQueryState.amount = '10000'
        mockDeposit.mockRejectedValue(new ApiError('Unexpected error', { status: 422, code: 'PROVIDER_REJECTED' }))
        render(<MantecaAddMoney />)

        await act(() => lastInputStepProps!.onSubmit())

        expect(lastInputStepProps!.error).toBe(en.errors.providerRejected)
    })

    // Release 171 chaos test: the screen showed the raw "Failed to create on-ramp transfer for guest."
    test.each([
        [
            'a 500',
            new ApiError('Failed to create the Manteca deposit order.', { status: 500 }),
            en.errors.networkBusyTimeout,
        ],
        ['a 502', new ApiError('Bad Gateway', { status: 502 }), en.errors.networkBusyTimeout],
        ['a 401', new ApiError('Unauthorized', { status: 401 }), en.errors.sessionExpired],
        ['no connection', new TypeError('Failed to fetch'), en.errors.connectionLost],
        [
            'a timeout',
            Object.assign(new Error('Request to /manteca/deposit timed out after 30000ms'), {
                name: 'ConnectionTimeoutError',
            }),
            en.errors.connectionTimeout,
        ],
        [
            'an untyped 400 with only the fallback text',
            new ApiError('Failed to create the Manteca deposit order.', { status: 400 }),
            en.errors.genericSupport,
        ],
    ])('%s shows friendly copy, never the raw server text', async (_, failure, copy) => {
        setCountry('argentina')
        mockQueryState.amount = '10000'
        mockDeposit.mockRejectedValue(failure)
        render(<MantecaAddMoney />)

        await act(() => lastInputStepProps!.onSubmit())

        expect(lastInputStepProps!.error).toBe(copy)
    })
})

/**
 * Release 171 chaos test: POST /manteca/deposit answering 200 with `{}` reached the bank details step and
 * crashed it on `details.depositAddress`. The real mantecaApi.deposit runs here over that body. The API may
 * have opened the order, so the screen looks it up before it offers another one.
 */
describe('a 200 answer that is not a deposit order', () => {
    const OPEN_ORDER = { id: 'dep-open', details: {}, stages: {} }
    beforeEach(() => {
        const { mantecaApi } = jest.requireActual<typeof import('@/services/manteca')>('@/services/manteca')
        mockDeposit.mockImplementation(mantecaApi.deposit)
        mockServerFetch.mockResolvedValue({ ok: true, status: 200, json: async () => ({}) })
        setCountry('argentina')
        mockQueryState.amount = '10000'
    })
    afterEach(() => {
        mockDeposit.mockReset()
        mockGetOpenDeposit.mockReset()
    })

    test('shows the order the API opened', async () => {
        mockGetOpenDeposit.mockResolvedValue({ data: OPEN_ORDER })
        render(<MantecaAddMoney />)

        await act(() => lastInputStepProps!.onSubmit())

        expect(mockGetOpenDeposit).toHaveBeenCalledWith('ARS')
        expect(mockDeposit).toHaveBeenCalledTimes(1)
        expect(mockSetQueryState).toHaveBeenCalledWith({ step: 'depositDetails' })
        expect(lastInputStepProps!.error).toBeFalsy()
    })

    test('with no open order, says the order did not go through and offers support', async () => {
        mockGetOpenDeposit.mockResolvedValue({ data: null })
        render(<MantecaAddMoney />)

        await act(() => lastInputStepProps!.onSubmit())

        expect(lastInputStepProps!.error).toBe(en.addMoney.manteca.orderFailedDescription)
        expect(mockDeposit).toHaveBeenCalledTimes(1)
        expect(mockSetQueryState).not.toHaveBeenCalledWith({ step: 'depositDetails' })
    })

    // the lookup on arrival failed: a new order would cancel one the API may hold, so ask again first
    describe('when the open-order lookup on arrival failed', () => {
        beforeEach(() => {
            mockOpenDepositLookup = {
                data: { error: 'The open deposit order has the wrong shape.' },
                isFetching: false,
            }
        })

        test('creates nothing while the lookup still fails', async () => {
            mockGetOpenDeposit.mockResolvedValue({ error: 'The open deposit order has the wrong shape.' })
            render(<MantecaAddMoney />)

            await act(() => lastInputStepProps!.onSubmit())

            expect(mockDeposit).not.toHaveBeenCalled()
            expect(lastInputStepProps!.error).toBeTruthy()
        })

        test('shows the open order the second lookup finds', async () => {
            mockGetOpenDeposit.mockResolvedValue({ data: OPEN_ORDER })
            render(<MantecaAddMoney />)

            await act(() => lastInputStepProps!.onSubmit())

            expect(mockDeposit).not.toHaveBeenCalled()
            expect(mockSetQueryState).toHaveBeenCalledWith({ step: 'depositDetails', amount: null })
        })

        test('creates the order once the second lookup says there is none', async () => {
            mockGetOpenDeposit.mockResolvedValue({ data: null })
            mockDeposit.mockReset().mockResolvedValue(OPEN_ORDER)
            render(<MantecaAddMoney />)

            await act(() => lastInputStepProps!.onSubmit())

            expect(mockDeposit).toHaveBeenCalledTimes(1)
            expect(mockSetQueryState).toHaveBeenCalledWith({ step: 'depositDetails' })
        })
    })
})

/**
 * Chip on #4375: a new order cancels the open one, which may already be paid. So no create goes out
 * while the open-order lookup is pending, and a create whose outcome is unknown is looked up before
 * the next one. A 4xx refusal happened before any order existed and keeps the plain retry.
 */
describe('no second order while an open one may exist', () => {
    const ORDER = { id: 'dep-open', details: {}, stages: {} }
    beforeEach(() => {
        setCountry('argentina')
        mockQueryState.amount = '10000'
    })

    test('a tap while the open-order lookup is pending sends no create', async () => {
        mockOpenDepositLookup = { data: undefined, isFetching: true }
        mockGetOpenDeposit.mockReturnValue(new Promise(() => {}))
        render(<MantecaAddMoney />)

        act(() => {
            void lastInputStepProps!.onSubmit()
        })
        await act(async () => {})

        expect(mockGetOpenDeposit).toHaveBeenCalledWith('ARS')
        expect(mockDeposit).not.toHaveBeenCalled()
    })

    test('a tap while the lookup is pending shows the open order it finds', async () => {
        mockOpenDepositLookup = { data: undefined, isFetching: true }
        mockGetOpenDeposit.mockResolvedValue({ data: ORDER })
        render(<MantecaAddMoney />)

        await act(() => lastInputStepProps!.onSubmit())

        expect(mockDeposit).not.toHaveBeenCalled()
        expect(mockSetQueryState).toHaveBeenCalledWith({ step: 'depositDetails', amount: null })
    })

    const ambiguous: [string, Error][] = [
        ['a response timeout', Object.assign(new Error('timed out'), { name: 'MutationResponseTimeoutError' })],
        ['a request timeout', Object.assign(new Error('timed out'), { name: 'ConnectionTimeoutError' })],
        ['a 500', new ApiError('Failed to create the Manteca deposit order.', { status: 500 })],
        ['a 503', new ApiError('Service Unavailable', { status: 503 })],
        ['a transport failure', new TypeError('Failed to fetch')],
        ['a 200 that is not JSON', new SyntaxError('Unexpected token < in JSON')],
    ]

    test.each(ambiguous)('after %s, shows the order the create opened', async (_, failure) => {
        mockDeposit.mockRejectedValue(failure)
        mockGetOpenDeposit.mockResolvedValue({ data: ORDER })
        render(<MantecaAddMoney />)

        await act(() => lastInputStepProps!.onSubmit())

        expect(mockDeposit).toHaveBeenCalledTimes(1)
        expect(mockGetOpenDeposit).toHaveBeenCalledWith('ARS')
        expect(mockSetQueryState).toHaveBeenCalledWith({ step: 'depositDetails' })
    })

    test.each(ambiguous)('after %s with no open order, the next tap creates one', async (_, failure) => {
        mockDeposit.mockRejectedValueOnce(failure).mockResolvedValueOnce(ORDER)
        mockGetOpenDeposit.mockResolvedValue({ data: null })
        render(<MantecaAddMoney />)

        await act(() => lastInputStepProps!.onSubmit())
        expect(lastInputStepProps!.error).toBeTruthy()
        await act(() => lastInputStepProps!.onSubmit())

        expect(mockDeposit).toHaveBeenCalledTimes(2)
    })

    test.each(ambiguous)('after %s with no lookup answer, the next tap asks again first', async (_, failure) => {
        mockDeposit.mockRejectedValue(failure)
        mockGetOpenDeposit.mockResolvedValueOnce({ error: 'Failed to fetch' }).mockResolvedValueOnce({ data: ORDER })
        render(<MantecaAddMoney />)

        await act(() => lastInputStepProps!.onSubmit())
        await act(() => lastInputStepProps!.onSubmit())

        expect(mockDeposit).toHaveBeenCalledTimes(1)
        expect(mockGetOpenDeposit).toHaveBeenCalledTimes(2)
        expect(mockSetQueryState).toHaveBeenCalledWith({ step: 'depositDetails', amount: null })
    })

    test('a 4xx refusal keeps the plain retry, with no lookup', async () => {
        mockDeposit
            .mockRejectedValueOnce(new ApiError('Failed to create the Manteca deposit order.', { status: 400 }))
            .mockResolvedValueOnce(ORDER)
        render(<MantecaAddMoney />)

        await act(() => lastInputStepProps!.onSubmit())
        await act(() => lastInputStepProps!.onSubmit())

        expect(mockGetOpenDeposit).not.toHaveBeenCalled()
        expect(mockDeposit).toHaveBeenCalledTimes(2)
    })
})

/**
 * TASK-25059: every Continue that reaches the submit leaves one deposit event, so a tap that shows no bank
 * details can be counted. The guards that return without one cannot be reached from the screen: no country
 * renders nothing, a rejected account renders MantecaAccountUnavailable, and a request in flight disables Continue.
 */
describe('Continue leaves one deposit event per outcome', () => {
    const events = () =>
        jest
            .mocked(posthog.capture)
            .mock.calls.filter(([name]) => name.startsWith('deposit_'))
            .map(([name, props]) => [name, props?.reason])
    beforeEach(() => jest.mocked(posthog.capture).mockClear())

    test('a user not verified for the country: deposit_submit_blocked, verification_required', async () => {
        setCountry('argentina')
        mockIsVerifiedForCountry = false
        mockQueryState.amount = '100'
        render(<MantecaAddMoney />)
        await act(() => lastInputStepProps!.onSubmit())
        expect(events()).toEqual([['deposit_submit_blocked', 'verification_required']])
        expect(mockDeposit).not.toHaveBeenCalled()
    })

    test.each([
        [
            'an API answer',
            () =>
                mockDeposit.mockRejectedValue(
                    new ApiError('closed', { status: 403, code: 'MANTECA_ACCOUNT_REJECTED' })
                ),
        ],
        [
            'a plain error with the code',
            () =>
                mockDeposit.mockRejectedValue(
                    Object.assign(new Error('closed'), { code: 'MANTECA_ACCOUNT_REJECTED', status: 403 })
                ),
        ],
    ])('Manteca closed the account (%s): deposit_submit_blocked, account_rejected', async (_, answer) => {
        setCountry('argentina')
        mockQueryState.amount = '100'
        answer()
        render(<MantecaAddMoney />)
        await act(() => lastInputStepProps!.onSubmit())
        expect(events()).toEqual([
            ['deposit_amount_entered', undefined],
            ['deposit_submit_blocked', 'account_rejected'],
        ])
    })

    test('a failed deposit: deposit_failed', async () => {
        setCountry('argentina')
        mockQueryState.amount = '100'
        mockDeposit.mockRejectedValue(new ApiError('Unexpected error', { status: 422, code: 'PROVIDER_REJECTED' }))
        render(<MantecaAddMoney />)
        await act(() => lastInputStepProps!.onSubmit())
        expect(events()).toEqual([
            ['deposit_amount_entered', undefined],
            ['deposit_failed', undefined],
        ])
    })

    test('a created deposit: deposit_confirmed and the bank details step', async () => {
        setCountry('argentina')
        mockQueryState.amount = '100'
        mockDeposit.mockResolvedValue({ id: 'dep-1', details: {}, stages: {} })
        render(<MantecaAddMoney />)
        await act(() => lastInputStepProps!.onSubmit())
        expect(events()).toEqual([
            ['deposit_amount_entered', undefined],
            ['deposit_confirmed', undefined],
        ])
        expect(mockSetQueryState).toHaveBeenCalledWith({ step: 'depositDetails' })
    })
})

describe('an expired peso order is offered again in one tap', () => {
    test('"Start a new deposit" opens the amount step with the old order\'s amount and currency', async () => {
        setCountry('argentina')
        mockQueryState.amount = '20'
        mockQueryState.currency = 'USD'
        mockDeposit.mockResolvedValue({
            id: 'dep-1',
            details: {},
            stages: { '1': { asset: 'ARS', thresholdAmount: '15000.00' } },
        })
        render(<MantecaAddMoney />)
        await act(() => lastInputStepProps!.onSubmit())
        fireEvent.click(screen.getByRole('button', { name: 'Start a new deposit' }))
        expect(mockSetQueryState).toHaveBeenLastCalledWith({
            step: 'inputAmount',
            amount: '15000.00',
            currency: 'ARS',
        })
        await waitFor(() => expect(lastInputStepProps?.tokenAmount).toBe('15000.00'))
        expect(lastInputStepProps?.initialDenomination).toBe('ARS')
    })
})

describe('refused local accounts retain their own reason and remedy', () => {
    const setRefusal = (entry: FeatureReportEntry) => {
        setCountry('argentina')
        mockResidence = 'AR'
        mockApiArs = entry
        mockNextActions = [
            { key: 'contact-support', kind: 'contact-support', purpose: 'kyc-support' } as NextAction,
            {
                key: 'restart-identity',
                kind: 'restart-identity',
                purpose: 'document_country_unsupported',
            } as NextAction,
        ]
    }
    const expectRefused = () => {
        expect(screen.queryByText(/only legal residents of argentina/i)).not.toBeInTheDocument()
        expect(screen.queryByTestId('input-amount-step')).not.toBeInTheDocument()
        expect(mockDeposit).not.toHaveBeenCalled()
    }

    test('a rejected identity opens the identity failure explanation', () => {
        setRefusal({ state: 'refused', reason: 'identity_rejected', action: 'identity' })
        render(<MantecaAddMoney />)
        expectRefused()
        expect(screen.getByTestId('identity-failed-modal')).toBeInTheDocument()
    })

    test('a document refusal opens the identity restart remedy', async () => {
        setRefusal({ state: 'refused', reason: 'document_country_unsupported', action: 'restart-identity' })
        render(<MantecaAddMoney />)
        expectRefused()
        expect(lastKycModalProps).toMatchObject({
            visible: true,
            variant: 'restart_identity',
            reasonCode: 'document_country_unsupported',
        })
        await act(() => lastKycModalProps!.onVerify())
        expect(mockKycFlow.handleRestartIdentity).toHaveBeenCalled()
        expect(mockKycFlow.handleSelfHealResubmit).not.toHaveBeenCalled()
    })

    test.each(['duplicate_account', 'verification_blocked'] as const)(
        '%s shows localized support guidance',
        (reason) => {
            setRefusal({
                state: 'refused',
                reason,
                ...(reason === 'verification_blocked' ? { action: 'contact-support' } : {}),
            })
            render(<MantecaAddMoney />)
            expectRefused()
            expect(screen.getByText(en.identity.reasons[reason])).toBeInTheDocument()
            fireEvent.click(screen.getByRole('button', { name: /contact support/i }))
            expect(mockSetIsSupportModalOpen.mock.calls.length + mockOpenSupportWithMessage.mock.calls.length).toBe(1)
            expect(mockKycFlow.handleInitiateKyc).not.toHaveBeenCalled()
        }
    )

    test('a generic refusal uses its localized reason without opening amount entry', () => {
        setRefusal({
            state: 'refused',
            reason: 'compliance_block',
            message: 'Provider English must not replace localized copy.',
        })
        render(<MantecaAddMoney />)
        expectRefused()
        expect(screen.getByText(en.identity.reasons.compliance_block)).toBeInTheDocument()
        expect(screen.queryByText('Provider English must not replace localized copy.')).not.toBeInTheDocument()
        expect(mockKycFlow.handleInitiateKyc).not.toHaveBeenCalled()
    })

    // another entry serving the residence (Brazil's Pix) is the residence's answer for Argentina too
    test.each(['local_residence_unsupported', LOCAL_SERVED_ELSEWHERE_REASON])(
        'a residence refusal (%s) keeps the residence explanation',
        (reason) => {
            setCountry('argentina')
            mockApiArs = { state: 'refused', reason }
            render(<MantecaAddMoney />)
            expect(screen.getByText(/only legal residents of argentina/i)).toBeInTheDocument()
            expect(screen.queryByTestId('input-amount-step')).not.toBeInTheDocument()
        }
    )
})

// TASK-25345: Manteca parked the account for a missing email. "Contact support" was the only button
// and did nothing; saving an email resubmits the account (api update-user).
describe('ARS account parked for a missing email', () => {
    const parkForEmail = () => {
        setCountry('argentina')
        mockResidence = 'AR'
        mockIsVerifiedForCountry = false
        mockApiArs = { state: 'action_required', reason: 'email_required', action: 'provide-email' }
        mockNextActions = [
            { key: 'provide-email', kind: 'provide-email', purpose: 'submission-failed-no-email' } as NextAction,
        ]
        // deriveProviderRejection reads a provide-email verdict as blocked
        mockRejection = { state: 'blocked', reasonCode: 'email_required' }
    }

    test('opens the email step instead of the support drawer', () => {
        parkForEmail()
        render(<MantecaAddMoney />)

        expect(screen.getByTestId('provide-email-form')).toBeInTheDocument()
        expect(lastKycModalProps!.visible).toBe(false)
        expect(screen.getByTestId('input-amount-step')).toBeInTheDocument()
    })

    test('saving the email refreshes the account and closes the step', async () => {
        parkForEmail()
        mockUpdateUserById.mockResolvedValue({})
        mockFetchUser.mockImplementationOnce(async () => {
            mockApiArs = { state: 'setting_up' }
            mockNextActions = []
            mockCapabilityRevision += 1
            mockCapabilityListeners.forEach((listener) => listener())
            return { capabilities: mockCapabilityBlock() }
        })
        render(<MantecaAddMoney />)

        fireEvent.change(within(screen.getByTestId('provide-email-form')).getByRole('textbox'), {
            target: { value: 'ana@example.com' },
        })
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: en.kyc.provideEmail.save }))
        })

        expect(mockUpdateUserById).toHaveBeenCalledWith({ userId: 'legacy-user', email: 'ana@example.com' })
        expect(mockFetchUser).toHaveBeenCalled()
        expect(screen.queryByTestId('provide-email-form')).not.toBeInTheDocument()
        expect(mockSetIsSupportModalOpen).not.toHaveBeenCalled()
    })

    test('Continue reopens the email step after "Not now"', async () => {
        parkForEmail()
        render(<MantecaAddMoney />)

        fireEvent.click(screen.getByRole('button', { name: en.kyc.provideEmail.notNow }))
        await waitFor(() => expect(screen.queryByTestId('provide-email-form')).not.toBeInTheDocument())

        await act(() => lastInputStepProps!.onSubmit())

        expect(screen.getByTestId('provide-email-form')).toBeInTheDocument()
        expect(mockDeposit).not.toHaveBeenCalled()
    })

    test('any other blocked account keeps the support drawer', () => {
        setCountry('argentina')
        mockResidence = 'AR'
        mockIsVerifiedForCountry = false
        mockRejection = { state: 'blocked', reasonCode: 'submission_failed' }
        render(<MantecaAddMoney />)

        expect(screen.queryByTestId('provide-email-form')).not.toBeInTheDocument()
        expect(lastKycModalProps).toMatchObject({ visible: true, variant: 'blocked' })
    })
})

describe('no-token verification status handoff', () => {
    test.each([
        ['ordinary onboarding', { state: 'happy' }, 'handleInitiateKyc'],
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
            mockKycFlow[action].mockImplementation(
                () =>
                    new Promise<boolean>((resolve) => {
                        finishStart = resolve
                    })
            )
            setCountry('argentina')
            mockIsVerifiedForCountry = false
            mockIsIdentityVerified = false
            mockRejection = rejection
            const view = render(<MantecaAddMoney />)
            expect(screen.getByRole('dialog', { name: 'Identity verification' })).toBeVisible()
            let verification!: Promise<unknown>
            act(() => {
                verification = lastKycModalProps!.onVerify()
            })
            expect(screen.getByRole('dialog', { name: 'Identity verification' })).toBeVisible()

            // The hook publishes its status-modal state on a later render; false means no SDK token.
            await act(async () => {
                finishStart(false)
                await verification
            })
            mockKycFlow.isModalOpen = true
            view.rerender(<MantecaAddMoney />)

            expect(mockKycFlow[action]).toHaveBeenCalledTimes(1)
            expect(screen.queryByRole('dialog', { name: 'Identity verification' })).not.toBeInTheDocument()
            expect(screen.getByRole('dialog', { name: 'Verification in progress' })).toBeVisible()
            expect(screen.queryByTestId('verification-sdk')).not.toBeInTheDocument()

            view.rerender(<MantecaAddMoney />)
            expect(screen.queryByRole('dialog', { name: 'Identity verification' })).not.toBeInTheDocument()
            expect(screen.getByRole('dialog', { name: 'Verification in progress' })).toBeVisible()
        }
    )
})

describe('fund-origin refusal during deposit', () => {
    test('shows the remaining ARS limit and support prompt, without retrying open-order lookup or leaking limit to analytics', async () => {
        setCountry('argentina')
        mockQueryState.amount = '2500000'
        mockDeposit.mockRejectedValueOnce(
            new ApiError('This amount requires proof of fund origin.', {
                status: 422,
                code: 'MANTECA_FUND_ORIGIN_REQUIRED',
                limit: { amount: '1500000', currency: 'ARS' },
            })
        )
        render(<MantecaAddMoney />)

        await act(() => lastInputStepProps!.onSubmit())

        expect(lastInputStepProps!.error).toBe(
            'This amount requires proof of fund origin. Try up to ARS 1.500.000, or contact support to raise your limit.'
        )
        expect(mockGetOpenDeposit).not.toHaveBeenCalled()
        expect(lastKycModalProps!.visible).toBe(false)
        expect(posthog.capture).toHaveBeenCalledWith(
            'deposit_failed',
            expect.objectContaining({
                method_type: 'manteca',
                country: 'argentina',
                error_message: 'MANTECA_FUND_ORIGIN_REQUIRED',
            })
        )
    })

    test('shows limit-reached copy when remaining limit is 0 instead of suggesting up to 0', async () => {
        setCountry('argentina')
        mockQueryState.amount = '50000'
        mockDeposit.mockRejectedValueOnce(
            new ApiError('Limit reached', {
                status: 422,
                code: 'MANTECA_FUND_ORIGIN_REQUIRED',
                limit: { amount: '0', currency: 'ARS' },
            })
        )
        render(<MantecaAddMoney />)

        await act(() => lastInputStepProps!.onSubmit())

        expect(lastInputStepProps!.error).toBe(
            'You reached your ARS limit and need proof of fund origin to add more. Contact support to raise your limit.'
        )
        expect(lastInputStepProps!.error).not.toContain('up to')
    })

    test('falls back to generic fund-origin copy when the API omits a limit', async () => {
        setCountry('argentina')
        mockQueryState.amount = '2500000'
        mockDeposit.mockRejectedValueOnce(
            new ApiError('Failed to create manteca on ramp: Needs fund origin.', {
                status: 422,
                code: 'MANTECA_FUND_ORIGIN_REQUIRED',
            })
        )
        render(<MantecaAddMoney />)

        await act(() => lastInputStepProps!.onSubmit())

        expect(lastInputStepProps!.error).toBe(en.errors.mantecaFundOriginRequired)
    })

    test('falls back to generic fund-origin copy when the API limit currency does not match the deposit currency', async () => {
        setCountry('argentina')
        mockQueryState.amount = '2500000'
        mockDeposit.mockRejectedValueOnce(
            new ApiError('This amount requires proof of fund origin.', {
                status: 422,
                code: 'MANTECA_FUND_ORIGIN_REQUIRED',
                limit: { amount: '100', currency: 'USDT' },
            })
        )
        render(<MantecaAddMoney />)

        await act(() => lastInputStepProps!.onSubmit())

        expect(lastInputStepProps!.error).toBe(en.errors.mantecaFundOriginRequired)
        expect(lastInputStepProps!.error).not.toContain('USDT')
    })

    test.each([
        ['no upload', false, en.errors.providerRejected],
        ['upload offered', true, en.addMoney.manteca.fundOriginAllBlocked],
    ])('words a refusal of every operation: %s', async (_case, canRequestLimitIncrease, copy) => {
        setCountry('argentina')
        mockQueryState.amount = '50000'
        mockDeposit.mockRejectedValueOnce(
            new ApiError('Fund origin required', {
                status: 422,
                code: 'MANTECA_FUND_ORIGIN_REQUIRED',
                fundOrigin: { allOperationsBlocked: true, canRequestLimitIncrease, geo: 'AR' },
            })
        )
        render(<MantecaAddMoney />)

        await act(() => lastInputStepProps!.onSubmit())

        expect(lastInputStepProps!.error).toBe(copy)
        expect(!!lastInputStepProps!.flowErrorAction).toBe(canRequestLimitIncrease)
    })

    test.each([
        [
            'an amount left',
            { amount: '1500000', currency: 'ARS' },
            'This amount requires proof of fund origin. Try up to ARS 1.500.000, or upload a document to raise your limit.',
        ],
        [
            'nothing left',
            { amount: '0', currency: 'ARS' },
            'You reached your ARS limit. Upload proof of fund origin to raise it.',
        ],
        ['no limit named', undefined, en.addMoney.manteca.fundOriginUpload],
    ])('never sends the user to support next to the upload link: %s', async (_case, limit, copy) => {
        setCountry('argentina')
        mockQueryState.amount = '2500000'
        mockDeposit.mockRejectedValueOnce(
            new ApiError('Fund origin required', {
                status: 422,
                code: 'MANTECA_FUND_ORIGIN_REQUIRED',
                limit,
                fundOrigin: { allOperationsBlocked: false, canRequestLimitIncrease: true, geo: 'AR' },
            })
        )
        render(<MantecaAddMoney />)

        await act(() => lastInputStepProps!.onSubmit())

        expect(lastInputStepProps!.error).toBe(copy)
        expect(lastInputStepProps!.flowErrorAction).toBeTruthy()
    })

    test.each([
        ['within the limit', false],
        ['over the limit', true],
    ])('says that bank details come next only when they do: %s', (_case, blocks) => {
        setCountry('argentina')
        mockLimitBlocks = blocks
        render(<MantecaAddMoney />)
        mockLimitBlocks = false

        expect(!!lastInputStepProps!.details).toBe(!blocks)
    })

    test('lowering the amount after a fund-origin refusal clears the error and opens deposit details', async () => {
        setCountry('argentina')
        mockQueryState.amount = '2500000'
        mockDeposit
            .mockRejectedValueOnce(
                new ApiError('Fund origin required', {
                    status: 422,
                    code: 'MANTECA_FUND_ORIGIN_REQUIRED',
                    limit: { amount: '1500000', currency: 'ARS' },
                })
            )
            .mockResolvedValueOnce({ id: 'ars-order-smaller' })
        const view = render(<MantecaAddMoney />)

        await act(() => lastInputStepProps!.onSubmit())
        expect(lastInputStepProps!.error).toContain('ARS 1.500.000')

        mockQueryState.amount = '1000000'
        view.rerender(<MantecaAddMoney />)
        await act(() => lastInputStepProps!.onSubmit())

        expect(mockDeposit).toHaveBeenLastCalledWith({
            amount: '1000000',
            isUsdDenominated: false,
            currency: 'ARS',
        })
        expect(mockSetQueryState).toHaveBeenCalledWith({ step: 'depositDetails' })
    })
})

describe('open ARS order cache security, lookup recovery, change amount, and replacement confirmation', () => {
    const makeOpenOrder = (id: string, amount = '50000.00') => ({
        id,
        details: {
            depositAddress: `000000310000000000${id}`,
            depositAlias: `peanut.${id}`,
            price: '1200',
            withdrawCostInAsset: '0',
        },
        stages: {
            '1': {
                asset: 'ARS',
                thresholdAmount: amount,
                expireAt: new Date(Date.now() + 20 * 60_000).toISOString(),
            },
            '3': { amount: '41.67' },
        },
    })

    test('account switching: another account never inherits a previous user cached CVU/alias', async () => {
        const { writeCachedMantecaDeposit, forgetAllMantecaOpenDepositCaches, readCachedMantecaDeposit } =
            jest.requireActual('@/components/AddMoney/utils/mantecaOpenDepositCache')
        const userAOrder = makeOpenOrder('user-a-order')
        writeCachedMantecaDeposit('user-a', 'ARS', userAOrder)

        // Even before logout clear, User B cannot read User A's cached order
        expect(readCachedMantecaDeposit('user-b', 'ARS')).toBeUndefined()

        // User B opens ?step=depositDetails with no open order on their account
        setCountry('argentina')
        mockUserId = 'user-b'
        mockQueryState.step = 'depositDetails'
        mockOpenDepositLookup = SETTLED_NONE
        render(<MantecaAddMoney />)

        expect(screen.queryByTestId('share-details')).not.toBeInTheDocument()
        await waitFor(() => expect(mockSetQueryState).toHaveBeenCalledWith({ step: 'inputAmount' }))

        // Logout clears all cached Manteca deposit entries
        forgetAllMantecaOpenDepositCaches()
        expect(readCachedMantecaDeposit('user-a', 'ARS')).toBeUndefined()
    })

    test('remote replacement: a newer authenticated open order supersedes a stale cached order', async () => {
        const { writeCachedMantecaDeposit } = jest.requireActual('@/components/AddMoney/utils/mantecaOpenDepositCache')
        const oldOrder = makeOpenOrder('order-1', '10000.00')
        const newerOrder = makeOpenOrder('order-2', '25000.00')
        writeCachedMantecaDeposit('legacy-user', 'ARS', oldOrder)

        setCountry('argentina')
        mockQueryState.step = 'depositDetails'
        mockOpenDepositLookup = { data: { data: newerOrder }, isFetching: false, isError: false }
        render(<MantecaAddMoney />)

        await waitFor(() => expect(screen.getByTestId('share-details')).toHaveAttribute('data-order-id', 'order-2'))
    })

    test('lookup failure on depositDetails shows a retry screen that only repeats the read', () => {
        setCountry('argentina')
        mockQueryState.step = 'depositDetails'
        mockOpenDepositLookup = { data: { error: 'Network down' }, isFetching: false, isError: false }
        render(<MantecaAddMoney />)

        expect(screen.getByText(en.addMoney.manteca.orderCheckFailedTitle)).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: en.common.tryAgain }))

        expect(mockRefetchOpenDeposit).toHaveBeenCalledTimes(1)
        expect(mockDeposit).not.toHaveBeenCalled()
    })

    test('auto-resumed unpaid order offers Change amount without re-triggering auto-resume or posting', async () => {
        const openOrder = makeOpenOrder('open-order-1', '50000.00')
        setCountry('argentina')
        mockOpenDepositLookup = { data: { data: openOrder }, isFetching: false, isError: false }
        const view = render(<MantecaAddMoney />)

        // Auto-resumes to depositDetails
        await waitFor(() => expect(mockSetQueryState).toHaveBeenCalledWith({ step: 'depositDetails', amount: null }))
        view.rerender(<MantecaAddMoney />)
        expect(screen.getByTestId('share-details')).toHaveAttribute('data-order-id', 'open-order-1')

        // Clicking Change amount goes back to inputAmount with amount prefilled and no POST
        mockSetQueryState.mockClear()
        fireEvent.click(screen.getByRole('button', { name: 'Change amount' }))
        expect(mockSetQueryState).toHaveBeenCalledWith({
            step: 'inputAmount',
            amount: '50000.00',
            currency: 'ARS',
        })
        view.rerender(<MantecaAddMoney />)
        expect(screen.getByTestId('input-amount-step')).toBeInTheDocument()
        expect(mockDeposit).not.toHaveBeenCalled()
    })

    test('clearing a prefilled amount keeps the user on the amount step', () => {
        setCountry('argentina')
        mockQueryState.amount = '75000'
        mockOpenDepositLookup = { data: { data: makeOpenOrder('open-order-1') }, isFetching: false, isError: false }
        const view = render(<MantecaAddMoney />)

        mockSetQueryState.mockClear()
        mockQueryState.amount = null
        view.rerender(<MantecaAddMoney />)

        expect(screen.getByTestId('input-amount-step')).toBeInTheDocument()
        expect(mockSetQueryState).not.toHaveBeenCalledWith({ step: 'depositDetails', amount: null })
    })

    test('replacement confirmation guards POST on submit, dismiss, view existing, and double-confirm', async () => {
        const openOrder = makeOpenOrder('open-order-1', '50000.00')
        setCountry('argentina')
        mockQueryState.amount = '75000'
        mockOpenDepositLookup = { data: { data: openOrder }, isFetching: false, isError: false }
        render(<MantecaAddMoney />)

        // Submit opens confirmation modal with zero POSTs
        await act(() => lastInputStepProps!.onSubmit())
        expect(screen.getByText(en.addMoney.manteca.replaceOpenTitle)).toBeInTheDocument()
        expect(mockDeposit).not.toHaveBeenCalled()

        // Viewing the existing order sends zero POSTs
        fireEvent.click(screen.getByRole('button', { name: en.addMoney.manteca.openTransferCta }))
        expect(mockDeposit).not.toHaveBeenCalled()
        expect(mockSetQueryState).toHaveBeenCalledWith({ step: 'depositDetails', amount: null })
    })

    test('confirming replacement twice while creation is pending sends exactly one POST for the new amount', async () => {
        const openOrder = makeOpenOrder('open-order-1', '50000.00')
        const replacementOrder = makeOpenOrder('open-order-2', '75000.00')
        let resolveDeposit: (v: unknown) => void = () => {}
        mockDeposit.mockReturnValue(new Promise((resolve) => (resolveDeposit = resolve)))

        setCountry('argentina')
        mockQueryState.amount = '75000'
        mockOpenDepositLookup = { data: { data: openOrder }, isFetching: false, isError: false }
        render(<MantecaAddMoney />)

        await act(() => lastInputStepProps!.onSubmit())
        const confirmBtn = screen.getByRole('button', { name: en.addMoney.manteca.replaceOpenConfirm })
        fireEvent.click(confirmBtn)
        fireEvent.click(confirmBtn)

        await act(async () => {
            resolveDeposit(replacementOrder)
        })

        expect(mockDeposit).toHaveBeenCalledTimes(1)
        expect(mockDeposit).toHaveBeenCalledWith({ amount: '75000', isUsdDenominated: false, currency: 'ARS' })
        expect(mockSetQueryData).toHaveBeenCalledWith(['manteca-open-deposit', 'ARS'], { data: replacementOrder })
    })
})
