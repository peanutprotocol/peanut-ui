/**
 * @jest-environment jsdom
 */
import { withFeatureReport } from '@/test-utils/featureReport.fixture'
import { renderHook, act, waitFor } from '@testing-library/react'
import { withNuqsTestingAdapter, type UrlUpdateEvent } from 'nuqs/adapters/testing'

// ---------- navigation ----------

let mockParams: Record<string, string> = { country: 'germany' }
const mockRouterPush = jest.fn()
jest.mock('next/navigation', () => ({
    useParams: () => mockParams,
    useRouter: () => ({ push: mockRouterPush }),
}))

jest.mock('next-intl', () => ({
    useLocale: () => 'en',
    useTranslations: () => (key: string) => key,
}))

// ---------- contexts ----------

const mockOnrampFlow = {
    error: { showError: false, errorMessage: '' },
    setError: jest.fn(),
    onrampData: null as any,
    setOnrampData: jest.fn(),
}
jest.mock('@/context/OnrampFlowContext', () => ({
    useOnrampFlow: () => mockOnrampFlow,
}))

const mockFetchUser = jest.fn()
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({
        user: {
            user: { userId: 'u1' },
            capabilities: withFeatureReport(
                { rails: [], nextActions: [], restrictions: [] },
                { identity: { status: 'verified' } }
            ),
            identityVerification: { status: 'verified' },
        },
        fetchUser: mockFetchUser,
    }),
}))

const mockSetIsSupportModalOpen = jest.fn()
const mockOpenSupportWithMessage = jest.fn()
jest.mock('@/context/ModalsContext', () => ({
    useModalsContext: () => ({
        setIsSupportModalOpen: mockSetIsSupportModalOpen,
        openSupportWithMessage: mockOpenSupportWithMessage,
    }),
}))

// ---------- hooks ----------

jest.mock('@/hooks/wallet/useWallet', () => ({
    useWallet: () => ({ balance: undefined }),
}))

const mockCreateOnramp = jest.fn()
jest.mock('@/hooks/useCreateOnramp', () => ({
    GENERIC_ONRAMP_ERROR: 'generic onramp error',
    useCreateOnramp: () => ({ createOnramp: mockCreateOnramp, isLoading: false }),
}))

const mockTrackUpliftStarted = jest.fn()
jest.mock('@/hooks/useEeaUpliftFunnel', () => ({
    useEeaUpliftFunnel: () => ({
        trackStarted: mockTrackUpliftStarted,
        trackCompleted: jest.fn(),
        reset: jest.fn(),
    }),
}))

const mockSumsubFlow = {
    isLoading: false,
    error: null,
    showWrapper: false,
    handleSelfHealResubmit: jest.fn(),
    handleFixableGate: jest.fn(),
    handleRestartIdentity: jest.fn(),
}
jest.mock('@/hooks/useSumsubKycFlow', () => ({
    useSumsubKycFlow: () => mockSumsubFlow,
}))

const mockPaperworkEntryRoute = jest.fn()
jest.mock('@/features/paperwork-verification/paperworkVerificationEntry', () => ({
    ...jest.requireActual('@/features/paperwork-verification/paperworkVerificationEntry'),
    paperworkVerificationEntryRoute: (...args: unknown[]) => mockPaperworkEntryRoute(...args),
    paperworkVerificationFeaturePath: (feature: string) => `/verify?mode=reverify&feature=${feature}`,
}))

jest.mock('@/hooks/useSafeBack', () => ({
    useSafeBack: () => jest.fn(),
}))

let mockGate: any = { kind: 'ready' }
let mockCapabilitiesOverride: any = null
jest.mock('@/hooks/useCapabilities', () => ({
    useCapabilities: () => ({
        capabilities:
            mockCapabilitiesOverride ??
            withFeatureReport({ rails: [], nextActions: [], restrictions: [] }, { identity: { status: 'verified' } }),
        gateFor: () => mockGate,
    }),
}))

const mockPendingModalOpen = jest.fn()
jest.mock('@/hooks/useWaitingOnProviderModal', () => ({
    useWaitingOnProviderModal: () => ({
        isOpen: false,
        open: mockPendingModalOpen,
        close: jest.fn(),
        message: null,
    }),
}))

const mockGuardWithTos = jest.fn()
jest.mock('@/hooks/useTosGuard', () => ({
    useTosGuard: () => ({ guardWithTos: mockGuardWithTos, showBridgeTos: false, hideTos: jest.fn() }),
}))

jest.mock('@/hooks/useCurrency', () => ({
    useCurrency: () => ({
        price: { buy: 1, sell: 1 },
        isLoading: false,
        isError: false,
        refetch: jest.fn(),
    }),
}))

const mockUseLimitsValidation = jest.fn()
jest.mock('@/features/limits/hooks/useLimitsValidation', () => ({
    useLimitsValidation: (...args: any[]) => mockUseLimitsValidation(...args),
}))

// ---------- consts / utils ----------

jest.mock('@/components/AddMoney/consts', () => ({
    countryData: [
        { type: 'country', id: 'DE', path: 'germany', region: 'europe' },
        { type: 'country', id: 'US', path: 'us', region: 'north-america' },
    ],
    BRIDGE_ALPHA3_TO_ALPHA2: { DEU: 'DE', USA: 'US' },
}))

jest.mock('@/constants/countryCurrencyMapping', () => ({
    __esModule: true,
    default: [{ country: 'germany', currencyCode: 'EUR', path: 'germany' }],
    getFlagUrl: jest.fn(() => '/flag.svg'),
    isNonEuroSepaCountry: jest.fn(() => false),
    isUKCountry: jest.fn(() => false),
}))

jest.mock('@/utils/bridge.utils', () => ({
    getCurrencyConfig: jest.fn(() => ({ currency: 'usd' })),
    getMinimumAmount: jest.fn(() => 5),
    railJurisdictionForBank: jest.fn(() => 'EU'),
}))

// the real step rule, exercised end-to-end
jest.mock('@/utils/capability-gate', () => jest.requireActual('@/utils/capability-gate'))

jest.mock('@/utils/eea-uplift.utils', () => ({
    upliftTriggerFromGate: jest.fn(() => null),
    upliftTriggerFromAdvisory: jest.fn(() => null),
}))

jest.mock('@/utils/general.utils', () => ({
    formatAmount: jest.fn((v: any) => v?.toString() ?? ''),
}))

jest.mock('@/utils/native-routes', () => ({
    addMoneyCountryUrl: (path: string) => `/add-money/${path}`,
}))

jest.mock('@/constants/zerodev.consts', () => ({
    PEANUT_WALLET_TOKEN_DECIMALS: 6,
}))

jest.mock('@/constants/analytics.consts', () => ({
    ANALYTICS_EVENTS: {
        DEPOSIT_AMOUNT_ENTERED: 'deposit_amount_entered',
        DEPOSIT_CONFIRMED: 'deposit_confirmed',
        DEPOSIT_FAILED: 'deposit_failed',
    },
}))

const mockCapture = jest.fn()
jest.mock('posthog-js', () => ({
    __esModule: true,
    default: { capture: (...args: any[]) => mockCapture(...args) },
}))

import { useBridgeBankFlow } from '../useBridgeBankFlow'
import { deriveGate, type GateState } from '@/utils/capability-gate'
import type { NextAction, RailCapability } from '@/types/capabilities'

const renderFlow = (search = '', onUrlUpdate?: (e: UrlUpdateEvent) => void) =>
    renderHook(() => useBridgeBankFlow(), { wrapper: withNuqsTestingAdapter({ searchParams: search, onUrlUpdate }) })

describe('useBridgeBankFlow', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockParams = { country: 'germany' }
        mockGate = { kind: 'ready' }
        mockCapabilitiesOverride = null
        mockOnrampFlow.error = { showError: false, errorMessage: '' }
        mockOnrampFlow.onrampData = null
        mockOnrampFlow.setOnrampData = jest.fn((data) => {
            mockOnrampFlow.onrampData = data
        })
        mockUseLimitsValidation.mockReturnValue({ isBlocking: false, isWarning: false })
        mockSumsubFlow.showWrapper = false
        mockPaperworkEntryRoute.mockReset().mockResolvedValue('/verify')
    })

    it('resolves the selected country from the path and fetches the user on mount', () => {
        const { result } = renderFlow()
        expect(result.current.selectedCountry?.id).toBe('DE')
        expect(mockFetchUser).toHaveBeenCalledTimes(1)
    })

    it('steers a missing step to inputAmount when the gate is ready', async () => {
        const events: UrlUpdateEvent[] = []
        renderFlow('', (e) => events.push(e))
        await waitFor(() => expect(events.at(-1)?.searchParams.get('step')).toBe('inputAmount'))
    })

    it('steers a stale inputAmount step back to verify when identity is needed', async () => {
        mockGate = { kind: 'needs-identity' }
        const events: UrlUpdateEvent[] = []
        renderFlow('?step=inputAmount&amount=100', (e) => events.push(e))
        await waitFor(() => expect(events.at(-1)?.searchParams.get('step')).toBe('verify'))
    })

    it('flags an amount below the country minimum as a validation error', () => {
        const { result } = renderFlow('?step=inputAmount&amount=2')
        expect(result.current.validationError).toBe('errors.minimumDeposit')
        expect(result.current.minimumAmount).toBe(5)
    })

    it('Continue on a ready gate records the amount and opens the confirmation modal', () => {
        const { result } = renderFlow('?step=inputAmount&amount=100')

        act(() => result.current.handleAmountContinue())

        expect(mockCapture).toHaveBeenCalledWith('deposit_amount_entered', {
            amount_usd: 100,
            method_type: 'bank',
            country: 'germany',
        })
        expect(result.current.showWarningModal).toBe(true)
    })

    it('a future-dated verification request never holds the deposit: Continue opens the confirmation and the deadline is exposed for the notice', () => {
        const dueSoon = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
        mockGate = {
            kind: 'ready',
            advisory: { effectiveDate: dueSoon, actionKey: 'sumsub:eea_uplift', requirementKey: 'nationalities' },
        }
        const { result } = renderFlow('?step=inputAmount&amount=100')

        expect(result.current.advisoryDeadline).toBe(dueSoon)
        act(() => result.current.handleAmountContinue())

        expect(result.current.showWarningModal).toBe(true)
        expect(result.current.showKycModal).toBe(false)
    })

    it('Continue on a pending gate opens the wait modal, never the KYC modal', () => {
        mockGate = { kind: 'pending' }
        const { result } = renderFlow('?step=inputAmount&amount=100')

        act(() => result.current.handleAmountContinue())

        expect(mockPendingModalOpen).toHaveBeenCalled()
        expect(result.current.showKycModal).toBe(false)
    })

    it('Continue on an accept-tos gate routes through the ToS guard', () => {
        mockGate = { kind: 'accept-tos' }
        const { result } = renderFlow('?step=inputAmount&amount=100')

        act(() => result.current.handleAmountContinue())

        expect(mockGuardWithTos).toHaveBeenCalled()
        expect(result.current.showKycModal).toBe(false)
    })

    it('Continue on a verifiable gate opens the KYC modal', () => {
        mockGate = { kind: 'needs-identity' }
        const { result } = renderFlow('?step=inputAmount&amount=100')

        act(() => result.current.handleAmountContinue())

        expect(result.current.showKycModal).toBe(true)
        expect(mockPendingModalOpen).not.toHaveBeenCalled()
    })

    it('closes the KYC modal when the SDK opens', () => {
        mockGate = { kind: 'needs-identity' }
        const { result, rerender } = renderFlow('?step=inputAmount&amount=100')
        act(() => result.current.handleAmountContinue())
        expect(result.current.showKycModal).toBe(true)

        mockSumsubFlow.showWrapper = true
        rerender()
        expect(result.current.showKycModal).toBe(false)
    })

    it('Continue on a loading gate silently no-ops', () => {
        mockGate = { kind: 'loading' }
        const { result } = renderFlow('?step=inputAmount&amount=100')

        act(() => result.current.handleAmountContinue())

        expect(result.current.showKycModal).toBe(false)
        expect(result.current.showWarningModal).toBe(false)
        expect(mockPendingModalOpen).not.toHaveBeenCalled()
    })

    it('confirm creates the onramp with the displayed amount and moves to showDetails', async () => {
        mockCreateOnramp.mockResolvedValue({ transferId: 'transfer-123' })
        const events: UrlUpdateEvent[] = []
        const { result } = renderFlow('?step=inputAmount&amount=100', (e) => events.push(e))

        await act(async () => {
            await result.current.handleWarningConfirm()
        })

        expect(mockCreateOnramp).toHaveBeenCalledWith({
            amount: '100',
            country: expect.objectContaining({ id: 'DE' }),
            idempotencyKey: expect.any(String),
        })
        expect(mockOnrampFlow.setOnrampData).toHaveBeenCalledWith({ transferId: 'transfer-123' })
        expect(mockCapture).toHaveBeenCalledWith('deposit_confirmed', {
            amount_usd: 100,
            method_type: 'bank',
            country: 'germany',
        })
        await waitFor(() => expect(events.at(-1)?.searchParams.get('step')).toBe('showDetails'))
    })

    it('a failed onramp surfaces the thrown message and records the failure', async () => {
        mockCreateOnramp.mockRejectedValue(new Error('Service unavailable'))
        const events: UrlUpdateEvent[] = []
        const { result } = renderFlow('?step=inputAmount&amount=100', (e) => events.push(e))

        await act(async () => {
            await result.current.handleWarningConfirm()
        })

        expect(mockCapture).toHaveBeenCalledWith('deposit_failed', {
            method_type: 'bank',
            error_message: 'Service unavailable',
        })
        expect(mockOnrampFlow.setError).toHaveBeenCalledWith({
            showError: true,
            errorMessage: 'Service unavailable',
        })
        expect(events.every((e) => e.searchParams.get('step') !== 'showDetails')).toBe(true)
    })

    it('confirming the same amount again after a failure reuses the idempotency key', async () => {
        mockCreateOnramp.mockRejectedValueOnce(new Error('Service unavailable'))
        mockCreateOnramp.mockResolvedValueOnce({ transferId: 'transfer-123' })
        const { result } = renderFlow('?step=inputAmount&amount=100')

        await act(async () => {
            await result.current.handleWarningConfirm()
        })
        await act(async () => {
            await result.current.handleWarningConfirm()
        })

        const keys = mockCreateOnramp.mock.calls.map(([params]) => params.idempotencyKey)
        expect(keys).toHaveLength(2)
        expect(keys[1]).toBe(keys[0])
    })

    it('the same amount typed differently keeps the idempotency key; a new amount gets a new one', async () => {
        mockCreateOnramp.mockRejectedValueOnce(new Error('Service unavailable'))
        mockCreateOnramp.mockRejectedValueOnce(new Error('Service unavailable'))
        mockCreateOnramp.mockResolvedValueOnce({ transferId: 'transfer-123' })
        const { result } = renderFlow('?step=inputAmount&amount=100')

        await act(async () => {
            await result.current.handleWarningConfirm()
        })
        await act(async () => {
            await result.current.setUrlState({ amount: '100.0' })
        })
        await act(async () => {
            await result.current.handleWarningConfirm()
        })
        await act(async () => {
            await result.current.setUrlState({ amount: '101' })
        })
        await act(async () => {
            await result.current.handleWarningConfirm()
        })

        const calls = mockCreateOnramp.mock.calls.map(([params]) => params)
        expect(calls.map((c) => c.amount)).toEqual(['100', '100.0', '101'])
        expect(calls[1].idempotencyKey).toBe(calls[0].idempotencyKey)
        expect(calls[2].idempotencyKey).not.toBe(calls[0].idempotencyKey)
    })

    it('handleVerify routes each gate to its own KYC action', async () => {
        mockGate = { kind: 'restart-identity' }
        let { result } = renderFlow('?step=verify')
        await act(async () => result.current.handleVerify())
        expect(mockSumsubFlow.handleRestartIdentity).toHaveBeenCalled()

        // The WHOLE gate, not just the provider: the shared router reads
        // `reason.code` off it to send a residence park to the address step
        // instead of the resubmit route that 404s for it (TASK-22286).
        mockGate = { kind: 'fixable-rejection', reason: { code: 'residence_unresolved' } }
        ;({ result } = renderFlow('?step=verify'))
        await act(async () => result.current.handleVerify())
        expect(mockSumsubFlow.handleFixableGate).toHaveBeenCalledWith('BRIDGE', mockGate)
        expect(mockSumsubFlow.handleSelfHealResubmit).not.toHaveBeenCalled()

        mockGate = { kind: 'needs-identity' }
        ;({ result } = renderFlow('?step=verify'))
        await act(async () => result.current.handleVerify())
        expect(mockPaperworkEntryRoute).toHaveBeenCalledWith({
            intent: 'EU',
            corridor: undefined,
            targetCountry: 'DE',
        })
        expect(mockRouterPush).toHaveBeenCalledWith('/verify')
    })

    describe('each gate kind leads to the step that resolves it', () => {
        const expectNoVerificationStarted = () => {
            expect(mockPaperworkEntryRoute).not.toHaveBeenCalled()
            expect(mockSumsubFlow.handleFixableGate).not.toHaveBeenCalled()
            expect(mockSumsubFlow.handleRestartIdentity).not.toHaveBeenCalled()
        }

        it('names the entry to the start screen, so a verify-once user goes straight to /verify', () => {
            mockGate = { kind: 'needs-identity' }
            const { result } = renderFlow('?step=verify')
            expect(result.current.verifyEntry).toEqual({ intent: 'EU', targetCountry: 'DE' })
        })

        it('provide-email stays on the amount step and opens the email sheet, never the verify screen', async () => {
            mockGate = { kind: 'provide-email', userMessage: null }
            const events: UrlUpdateEvent[] = []
            const { result } = renderFlow('?step=inputAmount&amount=100', (e) => events.push(e))
            await act(async () => {})
            expect(events.some((e) => e.searchParams.get('step') === 'verify')).toBe(false)

            act(() => result.current.handleAmountContinue())

            expect(result.current.showProvideEmail).toBe(true)
            expect(result.current.showKycModal).toBe(false)
            expectNoVerificationStarted()
        })

        it('blocked-rejection never starts a verification; its button opens support', async () => {
            mockGate = { kind: 'blocked-rejection', userMessage: null, reason: { code: 'verification_blocked' } }
            const { result } = renderFlow('?step=verify')

            await act(async () => result.current.handleVerify())
            expectNoVerificationStarted()

            act(() => result.current.handleContactSupport())
            expect(mockSetIsSupportModalOpen).toHaveBeenCalledWith(true)
        })

        it('a duplicate account opens support with a message naming the case', () => {
            mockGate = {
                kind: 'blocked-rejection',
                userMessage: null,
                reason: { code: 'duplicate_account', userMessage: '' },
            }
            const { result } = renderFlow('?step=verify')

            act(() => result.current.handleContactSupport())

            expect(mockOpenSupportWithMessage).toHaveBeenCalledTimes(1)
            const message = mockOpenSupportWithMessage.mock.calls[0][0] as string
            expect(message).toContain('initiate.supportMessageDuplicateAccount')
            expect(message).toContain('reason: duplicate_account')
            expect(mockSetIsSupportModalOpen).not.toHaveBeenCalled()
        })

        it('a rejected imported identity opens support naming that case, and never verification', async () => {
            mockGate = {
                kind: 'blocked-rejection',
                userMessage: null,
                reason: {
                    code: 'imported_identity_rejected',
                    userMessage: "Our banking partner couldn't verify the ID from your earlier verification.",
                    details: 'Bridge asks: government_id_verification_failed',
                },
            }
            const { result } = renderFlow('?step=verify')

            await act(async () => result.current.handleVerify())
            act(() => result.current.handleContactSupport())

            expectNoVerificationStarted()
            const message = mockOpenSupportWithMessage.mock.calls[0][0] as string
            expect(message).toContain('initiate.supportMessageImportedIdentity')
            expect(message).toContain('reason: imported_identity_rejected')
            expect(message).toContain('Bridge asks: government_id_verification_failed')
        })

        it("a fixable rejection naming Bridge's hosted check opens that check, not a resubmit", async () => {
            mockGate = {
                kind: 'fixable-rejection',
                userMessage: null,
                actionKey: 'bridge-hosted',
                nextAction: { key: 'bridge-hosted', kind: 'bridge-hosted', purpose: 'bridge-additional-verification' },
            }
            const { result } = renderFlow('?step=verify')

            await act(async () => result.current.handleVerify())

            expect(mockRouterPush).toHaveBeenCalledWith('/profile/accounts/additional')
            expectNoVerificationStarted()
        })

        // TASK-24046: identity reads verified, the Bridge rail needs Bridge's own
        // check, and Add money → bank sent the user to re-upload an ID instead.
        it('a verified identity with a Bridge requires-info rail is sent to that ask, never to verification', async () => {
            const hosted: NextAction = {
                key: 'bridge-hosted',
                kind: 'bridge-hosted',
                purpose: 'bridge-additional-verification',
                requirementKey: 'kyc_approval',
            }
            const sepa: RailCapability = {
                id: 'bridge.sepa_eu',
                provider: 'bridge',
                method: 'SEPA_EU',
                channel: 'bank',
                country: 'EU',
                currency: 'EUR',
                status: 'requires-info',
                reason: { code: 'document_rejected', userMessage: 'Please upload a clearer photo of your ID.' },
                resolved: {
                    status: 'fixable',
                    blocking: {
                        code: 'document_rejected',
                        userMessage: 'Please upload a clearer photo of your ID.',
                        selfHealable: true,
                        selfHealKind: 'document-resubmit',
                    },
                },
            }
            mockGate = deriveGate(
                {
                    ...withFeatureReport(
                        { rails: [sepa], nextActions: [hosted], restrictions: [] },
                        { identity: { status: 'verified' } }
                    ),
                    isLoading: false,
                },
                'deposit',
                { channel: 'bank', country: 'EU' }
            ) as GateState
            const events: UrlUpdateEvent[] = []
            const { result } = renderFlow('?step=inputAmount&amount=100', (e) => events.push(e))
            await waitFor(() => expect(events.at(-1)?.searchParams.get('step')).toBe('verify'))

            await act(async () => result.current.handleVerify())

            expect(mockRouterPush).toHaveBeenCalledWith('/profile/accounts/additional')
            expectNoVerificationStarted()
        })
    })

    it('bounces a deep-linked showDetails without onramp data back to inputAmount', async () => {
        const events: UrlUpdateEvent[] = []
        renderFlow('?step=showDetails', (e) => events.push(e))
        await waitFor(() => expect(events.at(-1)?.searchParams.get('step')).toBe('inputAmount'))
    })

    describe('handleTokenAmountChange', () => {
        const amountWrites = (events: UrlUpdateEvent[]) => events.map((e) => e.searchParams.get('amount'))

        it('writes nothing when the field reports the amount the URL already holds', async () => {
            const events: UrlUpdateEvent[] = []
            const { result } = renderFlow('?step=inputAmount&amount=100', (e) => events.push(e))
            await act(async () => result.current.handleTokenAmountChange('100'))
            expect(events).toEqual([])
            expect(result.current.rawTokenAmount).toBe('100')
        })

        it('writes a new amount, and a cleared field removes it, so confirm sends what the field shows', async () => {
            const events: UrlUpdateEvent[] = []
            const { result } = renderFlow('?step=inputAmount&amount=100', (e) => events.push(e))
            await act(async () => result.current.handleTokenAmountChange('26.80'))
            await waitFor(() => expect(result.current.rawTokenAmount).toBe('26.80'))
            await act(async () => result.current.handleTokenAmountChange(''))
            await waitFor(() => expect(result.current.rawTokenAmount).toBe(''))
            expect(amountWrites(events)).toEqual(['26.80', null])
        })
    })

    it('falls back to open bank informationRequest deadline for advisoryDeadline when gate has no advisory', () => {
        const dueSoon = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
        const base = withFeatureReport(
            { rails: [], nextActions: [], restrictions: [] },
            { identity: { status: 'verified' } }
        )
        base.features!.bank.informationRequest = {
            id: 'creq_advisory',
            provider: 'bridge',
            state: 'open',
            deadline: dueSoon,
            onExpiry: 'pause_account',
            itemCount: 1,
        }
        mockCapabilitiesOverride = base
        mockGate = { kind: 'ready' }
        const { result } = renderFlow('?step=inputAmount&amount=100')
        expect(result.current.advisoryDeadline).toBe(dueSoon)
    })

    it('Continue on an information-request gate navigates directly to the request flow', () => {
        mockGate = { kind: 'fixable-rejection', userMessage: null, informationRequestId: 'creq_block_1' }
        const { result } = renderFlow('?step=inputAmount&amount=100')
        act(() => result.current.handleAmountContinue())
        expect(mockRouterPush).toHaveBeenCalledWith('/settings/verification/request?request=creq_block_1')
        expect(result.current.showKycModal).toBe(false)
    })
})
