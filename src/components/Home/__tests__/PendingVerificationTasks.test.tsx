jest.mock('@/utils/native-platform', () => require('@/test-utils/native-platform-mock').createNativePlatformMock())

/**
 * PendingVerificationTasks — the Home card mirroring Bridge's "additional
 * verification needed" dashboard state.
 *
 * Reads the feature report's named nextActions, including blocking tasks and
 * future-dated requests on fully enabled accounts. accept-tos routes into the existing
 * BridgeTosStep (its compliance.bridge.xyz link frames fine); bridge-hosted
 * routes to the additional-verification screen, which owns the prep copy and
 * the handoff to Persona (see AdditionalVerificationView). The ToS modal is
 * snapshotted at tap time so it survives the task list flapping under the ~4s
 * user auto-refresh.
 */
import React from 'react'
import { screen, fireEvent, act } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { USER } from '@/constants/query.consts'
import { DEPOSIT_ACCOUNTS_QUERY_KEY } from '@/features/deposit-accounts/useDepositAccounts'
import { __resetBridgeTosAcceptedForTests, markBridgeTosAccepted } from '@/hooks/useBridgeTosAccepted'
import { renderWithIntl as render } from '@/test-utils/intl'
import type { NextAction, RailCapability } from '@/types/capabilities'
import PendingVerificationTasks from '../PendingVerificationTasks'
import { formatEffectiveDate } from '@/utils/format.utils'
import en from '@/i18n/app/messages/en.json'
import { withFeatureReport } from '@/test-utils/featureReport.fixture'

let mockNextActions: NextAction[] = []
let mockRails: RailCapability[] = []
let mockBankInformationRequest:
    | {
          id: string
          provider: 'bridge'
          state: 'preparing' | 'open' | 'in_review'
          deadline: string | null
          onExpiry: 'pause_account' | 'close_request'
          itemCount: number
      }
    | undefined
// A task-only fixture states the API's account answers explicitly. Rail-based
// fixtures use the report helper, with the resolver's named action attached.
const mockCapabilities = () => {
    const rails = mockRails.map((rail) => ({
        ...rail,
        ...(rail.status === 'requires-info' && !rail.resolved
            ? {
                  resolved: {
                      status: 'fixable' as const,
                      nextAction: mockNextActions.find((action) => rail.blockingActions?.includes(action.key)),
                  },
              }
            : {}),
    }))
    const capabilities = withFeatureReport(
        { rails, nextActions: mockNextActions },
        { identity: { status: 'verified' } }
    )
    if (!mockRails.some((rail) => rail.provider === 'bridge')) {
        const bankActions = mockNextActions.filter(
            (action) => action.kind === 'accept-tos' || action.kind === 'bridge-hosted' || !!action.effectiveDate
        )
        capabilities.features!.bank.accounts = Object.fromEntries(
            bankActions.map((action, index) => [
                ['USD', 'EUR', 'GBP', 'MXN'][index],
                { state: action.effectiveDate ? 'on' : 'action_required', action: action.key },
            ])
        )
    }
    if (mockBankInformationRequest) {
        capabilities.features!.bank.informationRequest = mockBankInformationRequest
    }
    return capabilities
}
const mockFetchUser = jest.fn(() => Promise.resolve(null))
let mockStoredDismissal: string[] | undefined
const mockUpdatePreferences = jest.fn()

jest.mock('@/hooks/useCapabilities', () => ({
    useCapabilities: () => ({ nextActions: mockNextActions, rails: mockRails, capabilities: mockCapabilities() }),
}))
let mockUserId = 'user-1'
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({
        user: {
            user: { userId: mockUserId },
            identityVerification: { status: 'verified' },
            capabilities: mockCapabilities(),
        },
        fetchUser: mockFetchUser,
    }),
}))
jest.mock('@/utils/general.utils', () => ({
    getUserPreferences: () => ({ pendingVerificationTasksDismissed: mockStoredDismissal }),
    updateUserPreferences: (userId: string, prefs: Record<string, unknown>) => mockUpdatePreferences(userId, prefs),
}))
let lastBridgeTosProps: { visible: boolean; actionKey?: string; country?: string; onAccepted?: () => void } | null =
    null
jest.mock('@/components/Kyc/BridgeTosStep', () => ({
    BridgeTosStep: (props: { visible: boolean; actionKey?: string; country?: string; onAccepted?: () => void }) => {
        lastBridgeTosProps = props
        return props.visible ? <div data-testid="tos-step" /> : null
    },
}))
jest.mock('@/utils/capacitor', () => ({
    isNativeBridge: () => false,
    // mobile-release's mascot picker + useAppHaptic call these
    isAndroidNative: () => false,
    isCapacitor: () => false,
}))
const mockRouterPush = jest.fn()
jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: mockRouterPush }),
}))
const mockHandleSelfHealResubmit = jest.fn()
let mockKycFlow: {
    isLoading: boolean
    error: string | null
    handleSelfHealResubmit: jest.Mock
    handleFixableRejection?: jest.Mock
}
jest.mock('@/hooks/useMultiPhaseKycFlow', () => ({
    useMultiPhaseKycFlow: () => mockKycFlow,
}))
const mockHandleFixableRejection = jest.fn()
jest.mock('@/components/Kyc/SumsubKycModals', () => ({
    SumsubKycModals: () => null,
}))
const mockTrackUpliftStarted = jest.fn()
jest.mock('@/hooks/useEeaUpliftFunnel', () => ({
    useEeaUpliftFunnel: () => ({ trackStarted: mockTrackUpliftStarted, trackCompleted: jest.fn(), reset: jest.fn() }),
}))
const daysFromNow = (days: number) => new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
const carousel = <div data-testid="when-empty">carousel</div>

const tosAction: NextAction = { key: 'accept-tos', kind: 'accept-tos', purpose: 'accept-bridge-tos' }
const sepaTosAction: NextAction = {
    key: 'accept-tos:sepa',
    kind: 'accept-tos',
    purpose: 'accept-bridge-tos-sepa',
}
const hostedAction: NextAction = {
    key: 'bridge-hosted',
    kind: 'bridge-hosted',
    purpose: 'bridge-additional-verification',
    requirementKey: 'kyc_approval',
}

describe('PendingVerificationTasks', () => {
    beforeEach(() => {
        __resetBridgeTosAcceptedForTests()
        lastBridgeTosProps = null
        mockNextActions = []
        mockRails = []
        mockBankInformationRequest = undefined
        mockFetchUser.mockReset()
        mockFetchUser.mockResolvedValue(null)
        mockRouterPush.mockReset()
        mockStoredDismissal = undefined
        mockUpdatePreferences.mockReset()
        mockUserId = 'user-1'
        mockHandleSelfHealResubmit.mockReset()
        mockTrackUpliftStarted.mockReset()
        mockKycFlow = { isLoading: false, error: null, handleSelfHealResubmit: mockHandleSelfHealResubmit }
    })

    it('renders nothing when no bridge task is pending', () => {
        mockNextActions = [{ key: 'sumsub:proof_of_address', kind: 'sumsub', purpose: 'unlock-bridge' }]
        const { container } = render(<PendingVerificationTasks />)
        expect(container).toBeEmptyDOMElement()
    })

    it('the hosted task stands down while a Bridge rail carries a native sumsub step (TASK-22818)', () => {
        // The resolver no longer emits both; an API that still does must not
        // put the hosted card back on Home beside the upload that can clear it.
        mockNextActions = [hostedAction, { key: 'sumsub:proof_of_address', kind: 'sumsub', purpose: 'unlock-bridge' }]
        mockRails = [
            {
                id: 'bridge.sepa_eu',
                provider: 'bridge',
                method: 'SEPA_EU',
                channel: 'bank',
                country: 'EU',
                currency: 'EUR',
                status: 'requires-info',
                blockingActions: ['sumsub:proof_of_address'],
            },
        ]
        const { container } = render(<PendingVerificationTasks />)
        expect(container).toBeEmptyDOMElement()
    })

    it('accept-tos task opens BridgeTosStep with its actionKey, country, and cache invalidation', () => {
        const queryClient = new QueryClient()
        const invalidateSpy = jest.spyOn(queryClient, 'invalidateQueries')
        mockNextActions = [sepaTosAction]
        render(
            <QueryClientProvider client={queryClient}>
                <PendingVerificationTasks />
            </QueryClientProvider>
        )

        expect(screen.getByText('Accept updated provider terms')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: /review terms/i }))
        expect(screen.getByTestId('tos-step')).toBeInTheDocument()
        expect(lastBridgeTosProps?.actionKey).toBe('accept-tos:sepa')
        expect(lastBridgeTosProps?.country).toBe('EU')

        act(() => {
            lastBridgeTosProps?.onAccepted?.()
        })
        expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: [USER] })
        expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: DEPOSIT_ACCOUNTS_QUERY_KEY })
        queryClient.clear()
    })

    it('hides only the accepted accept-tos task immediately while keeping distinct variants visible', () => {
        mockNextActions = [tosAction, sepaTosAction]
        render(<PendingVerificationTasks />)
        expect(screen.getByText('Accept terms of service')).toBeInTheDocument()
        expect(screen.getByText('Accept updated provider terms')).toBeInTheDocument()

        act(() => {
            markBridgeTosAccepted('user-1', 'accept-tos')
        })
        expect(screen.queryByText('Accept terms of service')).not.toBeInTheDocument()
        expect(screen.getByText('Accept updated provider terms')).toBeInTheDocument()
    })

    it('with BOTH ToS variants pending, each row opens the one terms step', () => {
        // bridge serves whichever terms the customer still owes, so the step takes no variant
        mockNextActions = [tosAction, sepaTosAction]
        render(<PendingVerificationTasks />)

        expect(screen.getByText('Accept terms of service')).toBeInTheDocument()
        expect(screen.getByText('Accept updated provider terms')).toBeInTheDocument()

        const buttons = screen.getAllByRole('button', { name: /review terms/i })
        fireEvent.click(buttons[1]) // sepa row (render order follows nextActions)
        expect(screen.getByTestId('tos-step')).toBeInTheDocument()
    })

    it('bridge-hosted routes to the prep screen rather than handing straight to the vendor', () => {
        // Persona runs in a browser we don't control and saves nothing: a user
        // who leaves mid-check to find a document restarts from step one. The
        // screen that says so owns the handoff, so the card only navigates.
        mockNextActions = [hostedAction]
        render(<PendingVerificationTasks />)

        fireEvent.click(screen.getByRole('button', { name: /continue verification/i }))
        expect(mockRouterPush).toHaveBeenCalledWith('/profile/accounts/additional')
    })

    describe('future-dated document request (Bridge advisory sumsub step)', () => {
        // inside the heads-up window: due in 10 days
        const dueSoon = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
        const documentTask: NextAction = {
            key: 'sumsub:eea_uplift',
            kind: 'sumsub',
            purpose: 'unlock-bridge-sepa',
            levelKey: 'eea_uplift',
            effectiveDate: dueSoon,
            requirementKey: 'place_of_birth_missing',
        }

        it('renders the request with its deadline, and the tap starts the document flow for that requirement', () => {
            mockNextActions = [documentTask]
            render(<PendingVerificationTasks />)

            expect(screen.getByText('One more document needed')).toBeInTheDocument()
            expect(screen.getByText(`Complete before ${formatEffectiveDate(dueSoon, 'en')}`)).toBeInTheDocument()
            fireEvent.click(screen.getByRole('button', { name: 'Complete now' }))

            expect(mockHandleSelfHealResubmit).toHaveBeenCalledWith('BRIDGE', 'place_of_birth_missing')
            expect(mockTrackUpliftStarted).toHaveBeenCalledWith(
                expect.objectContaining({ requirementKey: 'place_of_birth_missing', source: 'advisory' })
            )
            expect(mockRouterPush).not.toHaveBeenCalled()
        })

        it('a failed start shows its error on the slide instead of doing nothing', () => {
            mockNextActions = [documentTask]
            const view = render(<PendingVerificationTasks />)
            expect(screen.queryByTestId('document-task-start-error')).not.toBeInTheDocument()

            fireEvent.click(screen.getByRole('button', { name: 'Complete now' }))
            mockKycFlow = { ...mockKycFlow, error: 'Failed to initiate document resubmission' }
            view.rerender(<PendingVerificationTasks />)

            expect(screen.getByTestId('document-task-start-error')).toHaveTextContent(
                'Failed to initiate document resubmission'
            )
        })

        it('an error from before the tap is not shown on the slide', () => {
            mockNextActions = [documentTask]
            mockKycFlow = { ...mockKycFlow, error: 'stale' }
            render(<PendingVerificationTasks />)
            expect(screen.queryByTestId('document-task-start-error')).not.toBeInTheDocument()
        })

        it('on Home in its final week it has no dismiss X and ignores a stored dismissal: the bank-screen notice points here', () => {
            const finalWeek = { ...documentTask, effectiveDate: daysFromNow(3) }
            mockNextActions = [finalWeek]
            mockStoredDismissal = [`sumsub:eea_uplift|place_of_birth_missing|${finalWeek.effectiveDate}`]
            render(<PendingVerificationTasks placement="home" />)
            expect(screen.getByText('One more document needed')).toBeInTheDocument()
            expect(screen.queryByRole('button', { name: /dismiss/i })).not.toBeInTheDocument()
        })

        it('on Home before its final week it is not a large card: the carousel (whenEmpty) carries it', () => {
            mockNextActions = [documentTask] // due in 10 days
            render(<PendingVerificationTasks placement="home" whenEmpty={carousel} whenEmptyShowsDocumentRequest />)
            expect(screen.queryByText('One more document needed')).not.toBeInTheDocument()
            expect(screen.getByTestId('when-empty')).toBeInTheDocument()
        })

        it('on Home in its final week the large card replaces the carousel — never both', () => {
            mockNextActions = [{ ...documentTask, effectiveDate: daysFromNow(3) }]
            render(<PendingVerificationTasks placement="home" whenEmpty={carousel} />)
            expect(screen.getByText('One more document needed')).toBeInTheDocument()
            expect(screen.queryByTestId('when-empty')).not.toBeInTheDocument()
        })

        it('before its final week, with no carousel to carry it (activation card on Home), the card carries it', () => {
            mockNextActions = [documentTask] // due in 10 days
            render(<PendingVerificationTasks placement="home" whenEmpty={carousel} />)
            expect(screen.getByText('One more document needed')).toBeInTheDocument()
            expect(screen.queryByTestId('when-empty')).not.toBeInTheDocument()
        })

        it('before its final week, when another task card hides the carousel, the card carries it too', () => {
            // a dated terms request: with an account that works, an undated one leaves Home (TASK-25133)
            mockNextActions = [{ ...tosAction, effectiveDate: '2099-09-01' }, documentTask]
            render(<PendingVerificationTasks placement="home" whenEmpty={carousel} whenEmptyShowsDocumentRequest />)
            expect(screen.getByText('Accept terms of service')).toBeInTheDocument()
            expect(screen.getByText('One more document needed')).toBeInTheDocument()
            expect(screen.queryByTestId('when-empty')).not.toBeInTheDocument()
        })

        it('Profile keeps the request for the whole heads-up window', () => {
            mockNextActions = [documentTask] // due in 10 days
            render(<PendingVerificationTasks />)
            expect(screen.getByText('One more document needed')).toBeInTheDocument()
        })

        it('a request due outside the heads-up window is not shown yet', () => {
            mockNextActions = [{ ...documentTask, effectiveDate: '2099-10-01' }]
            const { container } = render(<PendingVerificationTasks />)
            expect(container).toBeEmptyDOMElement()
        })

        it('an undated sumsub step that no report entry names shows no card', () => {
            mockNextActions = [{ ...documentTask, effectiveDate: undefined }]
            const { container } = render(<PendingVerificationTasks />)
            expect(container).toBeEmptyDOMElement()
        })
    })

    it('advisory task renders its deadline and keep-access copy; blocking renders enable copy', () => {
        mockNextActions = [{ ...hostedAction, effectiveDate: '2099-09-01' }]
        const { rerender } = render(<PendingVerificationTasks />)
        // Long month, UTC — the same date on every slide
        // (formatEffectiveDate), so one deadline never renders two ways.
        expect(screen.getByText(/complete before september 1, 2099/i)).toBeInTheDocument()
        expect(screen.getByText(/keep bank transfers available/i)).toBeInTheDocument()

        mockNextActions = [hostedAction]
        rerender(<PendingVerificationTasks />)
        expect(screen.getByText(/enable bank transfers/i)).toBeInTheDocument()
        expect(screen.queryByText(/complete before/i)).not.toBeInTheDocument()
    })

    it('malformed effectiveDate renders no deadline line instead of "Invalid Date"', () => {
        mockNextActions = [{ ...hostedAction, effectiveDate: 'not-a-date' }]
        render(<PendingVerificationTasks />)
        expect(screen.queryByText(/complete before/i)).not.toBeInTheDocument()
        expect(screen.queryByText(/invalid date/i)).not.toBeInTheDocument()
    })

    it('renders both tasks when ToS and hosted verification are pending together', () => {
        mockNextActions = [tosAction, hostedAction]
        render(<PendingVerificationTasks />)
        expect(screen.getByText('Accept terms of service')).toBeInTheDocument()
        expect(screen.getByText('Additional verification needed')).toBeInTheDocument()
    })

    it('a hosted task with a known currency NAMES the corridor instead of "bank transfers"', () => {
        // The 2026-09 fix: a blocking hosted task must not read as a generic
        // "additional verification needed" for the whole account — it names the
        // corridor the backend scoped it to via NextAction.currency.
        mockNextActions = [{ ...hostedAction, currency: 'EUR' }]
        render(<PendingVerificationTasks />)
        expect(screen.getByText('Verify to unlock Euro bank transfers')).toBeInTheDocument()
        expect(screen.getByText('Finish verifying to unlock Euro bank transfers.')).toBeInTheDocument()
        expect(screen.queryByText('Additional verification needed')).not.toBeInTheDocument()
    })

    it('an advisory hosted task with a currency keeps-access copy names the corridor', () => {
        mockNextActions = [{ ...hostedAction, currency: 'MXN', effectiveDate: '2099-09-01' }]
        render(<PendingVerificationTasks />)
        expect(screen.getByText('Finish verifying to keep Mexican peso bank transfers available.')).toBeInTheDocument()
    })

    it('an unknown currency falls back to the generic copy', () => {
        // Manteca-only corridors (e.g. BRL) never scope a Bridge hosted task; if
        // one ever arrives, degrade to the generic copy rather than show nothing.
        mockNextActions = [{ ...hostedAction, currency: 'BRL' }]
        render(<PendingVerificationTasks />)
        expect(screen.getByText('Additional verification needed')).toBeInTheDocument()
    })

    describe('never two CTA surfaces on Home', () => {
        it('no task: the carousel (whenEmpty) renders', () => {
            render(<PendingVerificationTasks placement="home" whenEmpty={carousel} />)
            expect(screen.getByTestId('when-empty')).toBeInTheDocument()
        })

        it('a blocking ToS task: the card renders and the carousel does not', () => {
            mockNextActions = [tosAction]
            render(<PendingVerificationTasks placement="home" whenEmpty={carousel} />)
            expect(screen.getByText('Accept terms of service')).toBeInTheDocument()
            expect(screen.queryByTestId('when-empty')).not.toBeInTheDocument()
        })

        it('dismissing the last advisory card brings the carousel back', () => {
            mockNextActions = [{ ...sepaTosAction, effectiveDate: '2099-09-01' }]
            render(<PendingVerificationTasks placement="home" whenEmpty={carousel} />)
            expect(screen.queryByTestId('when-empty')).not.toBeInTheDocument()
            fireEvent.click(screen.getByRole('button', { name: /dismiss/i }))
            expect(screen.getByTestId('when-empty')).toBeInTheDocument()
        })
    })

    describe('dismissal (home mount)', () => {
        // Only ADVISORY (future-dated) tasks are dismissible — a blocking
        // fingerprint is constant over time, so honoring one would hide a NEW
        // same-variant requirement while the user's rails are gated.
        const advisoryTos: NextAction = {
            ...sepaTosAction,
            requirementKey: 'tos_v2_acceptance',
            effectiveDate: '2099-09-01',
        }
        const advisoryHosted: NextAction = { ...hostedAction, effectiveDate: '2099-12-01' }
        const advisoryTosFingerprint = 'accept-tos:sepa|tos_v2_acceptance|2099-09-01'
        const advisoryHostedFingerprint = 'bridge-hosted|kyc_approval|2099-12-01'
        // Pre-fix localStorage can still carry blocking fingerprints.
        const legacyBlockingFingerprints = ['accept-tos||due-now', 'bridge-hosted|kyc_approval|due-now']

        it("an advisory slide's X dismisses ONLY that task — the other slide stays and the fingerprint persists", () => {
            mockNextActions = [advisoryTos, advisoryHosted]
            render(<PendingVerificationTasks placement="home" />)

            fireEvent.click(screen.getByRole('button', { name: /dismiss accept updated provider terms/i }))
            expect(screen.queryByText('Accept updated provider terms')).not.toBeInTheDocument()
            expect(screen.getByText('Additional verification needed')).toBeInTheDocument()
            expect(mockUpdatePreferences).toHaveBeenCalledWith('user-1', {
                pendingVerificationTasksDismissed: [advisoryTosFingerprint],
            })
        })

        it('BLOCKING slides carry no X; advisory siblings on the same mount do', () => {
            mockNextActions = [tosAction, advisoryHosted]
            render(<PendingVerificationTasks placement="home" />)

            expect(screen.queryByRole('button', { name: /dismiss accept terms of service/i })).not.toBeInTheDocument()
            expect(screen.getByRole('button', { name: /dismiss additional verification needed/i })).toBeInTheDocument()
        })

        it('a stored (pre-fix) blocking fingerprint never hides a blocking task', () => {
            mockStoredDismissal = legacyBlockingFingerprints
            mockNextActions = [tosAction, hostedAction]
            render(<PendingVerificationTasks placement="home" />)
            expect(screen.getByText('Accept terms of service')).toBeInTheDocument()
            expect(screen.getByText('Additional verification needed')).toBeInTheDocument()
        })

        it('dismissing the last remaining advisory hides the card entirely', () => {
            mockStoredDismissal = [advisoryTosFingerprint]
            mockNextActions = [advisoryTos, advisoryHosted]
            const { container } = render(<PendingVerificationTasks placement="home" />)

            fireEvent.click(screen.getByRole('button', { name: /dismiss additional verification needed/i }))
            expect(container).toBeEmptyDOMElement()
            expect(mockUpdatePreferences).toHaveBeenCalledWith('user-1', {
                pendingVerificationTasksDismissed: [advisoryTosFingerprint, advisoryHostedFingerprint],
            })
        })

        it('stored dismissed fingerprints hide only their advisories; undismissed tasks still show', () => {
            mockStoredDismissal = [advisoryTosFingerprint]
            mockNextActions = [advisoryTos, advisoryHosted]
            render(<PendingVerificationTasks placement="home" />)
            expect(screen.queryByText('Accept updated provider terms')).not.toBeInTheDocument()
            expect(screen.getByText('Additional verification needed')).toBeInTheDocument()
        })

        it('a dismissed ADVISORY task re-surfaces when it turns blocking (same key, date gone)', () => {
            // User dismissed the "complete before Sep 1" reminder in July…
            mockStoredDismissal = [advisoryTosFingerprint]
            // …and on Sep 1 Bridge reclassifies the same requirement as due now.
            mockNextActions = [{ ...sepaTosAction, requirementKey: 'tos_v2_acceptance' }]
            render(<PendingVerificationTasks placement="home" />)
            expect(screen.getByText('Accept updated provider terms')).toBeInTheDocument()
        })

        it('a NEW requirement under the shared bridge-hosted key re-surfaces despite a dismissal', () => {
            mockStoredDismissal = [advisoryHostedFingerprint]
            mockNextActions = [{ ...advisoryHosted, requirementKey: 'kyc_with_proof_of_address' }]
            render(<PendingVerificationTasks placement="home" />)
            expect(screen.getByText('Additional verification needed')).toBeInTheDocument()
        })

        it('all pending advisories stored as dismissed → card hidden', () => {
            mockStoredDismissal = [advisoryTosFingerprint, advisoryHostedFingerprint]
            mockNextActions = [advisoryTos, advisoryHosted]
            const { container } = render(<PendingVerificationTasks placement="home" />)
            expect(container).toBeEmptyDOMElement()
        })

        it("a user switch does not inherit the previous user's dismissals", () => {
            mockStoredDismissal = [advisoryTosFingerprint, advisoryHostedFingerprint]
            mockNextActions = [advisoryTos, advisoryHosted]
            const { container, rerender } = render(<PendingVerificationTasks placement="home" />)
            expect(container).toBeEmptyDOMElement()

            // user-2 logs in on the same mount with no stored dismissals —
            // user-1's in-memory keys must not hide user-2's tasks.
            mockUserId = 'user-2'
            mockStoredDismissal = undefined
            rerender(<PendingVerificationTasks placement="home" />)
            expect(screen.getByText('Accept updated provider terms')).toBeInTheDocument()
            expect(screen.getByText('Additional verification needed')).toBeInTheDocument()
        })

        it('the non-dismissible (profile) mount ignores stored dismissals and has no X', () => {
            mockStoredDismissal = [advisoryTosFingerprint, advisoryHostedFingerprint]
            mockNextActions = [advisoryTos, advisoryHosted]
            render(<PendingVerificationTasks />)
            expect(screen.getByText('Accept updated provider terms')).toBeInTheDocument()
            expect(screen.queryByRole('button', { name: /dismiss/i })).not.toBeInTheDocument()
        })
    })
})

describe('PendingVerificationTasks — a card application waiting on a document', () => {
    const cardRail = (blockingActions: string[]): RailCapability => ({
        id: 'rain.card_rain',
        provider: 'rain',
        method: 'CARD_RAIN',
        channel: 'card',
        country: 'GLOBAL',
        currency: 'USD',
        status: 'requires-info',
        blockingActions,
    })
    const rainPoa: NextAction = {
        key: 'sumsub:proof_of_address',
        kind: 'sumsub',
        purpose: 'rain-card',
        levelKey: 'proof_of_address',
    }
    const rainHosted: NextAction = { key: 'rain-hosted', kind: 'rain-hosted', purpose: 'rain-card' }

    beforeEach(() => {
        __resetBridgeTosAcceptedForTests()
        lastBridgeTosProps = null
        mockNextActions = []
        mockRails = []
        mockRouterPush.mockReset()
        mockStoredDismissal = undefined
        mockUserId = 'user-1'
        mockHandleSelfHealResubmit.mockReset()
        mockKycFlow = { isLoading: false, error: null, handleSelfHealResubmit: mockHandleSelfHealResubmit }
    })

    it('Home shows the proof-of-address ask in place of the carousel, and it opens the card screen', () => {
        mockNextActions = [rainPoa]
        mockRails = [cardRail([rainPoa.key])]
        render(<PendingVerificationTasks placement="home" whenEmpty={carousel} />)

        expect(screen.getByText(en.home.pendingTasks.cardDocumentTitle)).toBeInTheDocument()
        expect(screen.getByText(en.home.pendingTasks.cardAddressDescription)).toBeInTheDocument()
        expect(screen.queryByTestId('when-empty')).not.toBeInTheDocument()
        // blocking: no dismiss X
        expect(screen.queryByRole('button', { name: /dismiss/i })).not.toBeInTheDocument()

        fireEvent.click(screen.getByRole('button', { name: en.home.pendingTasks.cardDocumentCta }))
        expect(mockRouterPush).toHaveBeenCalledWith('/card')
        // the card screen starts the upload, not Home
        expect(mockHandleSelfHealResubmit).not.toHaveBeenCalled()
    })

    it('an identity re-upload reads as one and opens the card screen too', () => {
        mockNextActions = [rainHosted]
        mockRails = [cardRail([rainHosted.key])]
        render(<PendingVerificationTasks placement="home" whenEmpty={carousel} />)

        expect(screen.getByText(en.home.pendingTasks.cardIdentityDescription)).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: en.home.pendingTasks.cardDocumentCta }))
        expect(mockRouterPush).toHaveBeenCalledWith('/card')
    })

    it.each([
        [
            'proof_of_address',
            en.home.pendingTasks.cardDocumentTitle,
            en.home.pendingTasks.cardAddressDescription,
            '.lucide-contact-round',
        ],
        [
            'additional_information',
            en.card.status.requiresInfoTitle,
            en.home.pendingTasks.cardInfoDescription,
            '.lucide-contact-round',
        ],
        [
            'tos_not_accepted',
            en.home.pendingTasks.tosTitle,
            en.home.pendingTasks.cardTosDescription,
            '.lucide-shield-check',
        ],
        [
            'document_rejected',
            en.home.pendingTasks.cardDocumentTitle,
            en.home.pendingTasks.cardIdentityDescription,
            '.lucide-contact-round',
        ],
    ] as const)(
        'classifies rain-hosted with requirementKey=%s on Home with matching icon',
        (requirementKey, title, description, iconSelector) => {
            const task: NextAction = { ...rainHosted, requirementKey }
            mockNextActions = [task]
            mockRails = [cardRail([task.key])]
            const { container } = render(<PendingVerificationTasks placement="home" whenEmpty={carousel} />)

            expect(screen.getByText(title)).toBeInTheDocument()
            expect(screen.getByText(description)).toBeInTheDocument()
            expect(container.querySelector(iconSelector)).toBeInTheDocument()
            fireEvent.click(screen.getByRole('button', { name: en.home.pendingTasks.cardDocumentCta }))
            expect(mockRouterPush).toHaveBeenCalledWith('/card')
        }
    )

    it('falls back to report.card.reason when rain-hosted omits requirementKey on Home', () => {
        mockNextActions = [rainHosted]
        mockRails = [
            {
                ...cardRail([rainHosted.key]),
                reason: { code: 'proof_of_address', userMessage: 'We need a valid proof of address document.' },
            },
        ]
        const { container } = render(<PendingVerificationTasks placement="home" whenEmpty={carousel} />)

        expect(screen.getByText(en.home.pendingTasks.cardDocumentTitle)).toBeInTheDocument()
        expect(screen.getByText(en.home.pendingTasks.cardAddressDescription)).toBeInTheDocument()
        expect(container.querySelector('.lucide-contact-round')).toBeInTheDocument()
    })

    it('a Bridge task and the card ask both stay reachable', () => {
        mockNextActions = [sepaTosAction, rainPoa]
        mockRails = [cardRail([rainPoa.key])]
        render(<PendingVerificationTasks placement="home" whenEmpty={carousel} />)

        expect(screen.getByText('Accept updated provider terms')).toBeInTheDocument()
        expect(screen.getByText(en.home.pendingTasks.cardDocumentTitle)).toBeInTheDocument()
    })

    it('Profile → Accounts lists bank tasks only', () => {
        mockNextActions = [rainPoa]
        mockRails = [cardRail([rainPoa.key])]
        const { container } = render(<PendingVerificationTasks />)
        expect(container).toBeEmptyDOMElement()
    })
})

describe('PendingVerificationTasks — the selfie Bridge takes in place of the proof of address (TASK-25642)', () => {
    const upload: NextAction = {
        key: 'sumsub:proof_of_address',
        kind: 'sumsub',
        purpose: 'unlock-bridge',
        levelKey: 'proof_of_address',
    }
    const selfie: NextAction = {
        key: 'bridge-hosted',
        kind: 'bridge-hosted',
        purpose: 'bridge-hosted-selfie',
        requirementKey: 'selfie_verification',
        currency: 'EUR',
    }
    const sepaRail: RailCapability = {
        id: 'bridge.sepa_eu',
        provider: 'bridge',
        method: 'SEPA_EU',
        channel: 'bank',
        country: 'EU',
        currency: 'EUR',
        status: 'requires-info',
        blockingActions: [upload.key],
    }
    beforeEach(() => {
        mockRails = [sepaRail]
        mockStoredDismissal = []
        mockHandleFixableRejection.mockClear()
        mockKycFlow = {
            isLoading: false,
            error: null,
            handleSelfHealResubmit: jest.fn(),
            handleFixableRejection: mockHandleFixableRejection,
        }
    })

    it('reads as one more step with one Continue and no links; Continue opens the selfie and the upload', () => {
        mockNextActions = [upload, selfie]
        render(<PendingVerificationTasks placement="home" />)

        expect(screen.getByText(en.kyc.documentRequest.title)).toBeInTheDocument()
        expect(screen.getByText(en.verification.drawers.stepBody)).toBeInTheDocument()
        expect(screen.queryAllByRole('link')).toEqual([])

        fireEvent.click(screen.getByRole('button', { name: en.verification.drawers.stepCta }))
        // the choice, not the upload: the upload starts only from its own button
        expect(mockHandleFixableRejection).not.toHaveBeenCalled()
        fireEvent.click(screen.getByRole('button', { name: en.kyc.takeSelfie }))
        expect(mockRouterPush).toHaveBeenCalledWith('/profile/accounts/additional')
    })

    it('an open choice survives a refresh that drops its task, and its upload still starts', () => {
        mockNextActions = [upload, selfie]
        const { rerender } = render(<PendingVerificationTasks placement="home" />)
        fireEvent.click(screen.getByRole('button', { name: en.verification.drawers.stepCta }))

        // the ~4s user refresh answers for a moment without the task
        mockNextActions = []
        mockRails = []
        rerender(<PendingVerificationTasks placement="home" />)

        expect(screen.queryByText(en.kyc.documentRequest.title)).not.toBeInTheDocument()
        expect(screen.getByRole('button', { name: en.kyc.takeSelfie })).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: en.card.uploadProofOfAddress }))
        expect(mockHandleFixableRejection).toHaveBeenCalledWith(
            expect.objectContaining({ provider: 'BRIDGE', actionKey: upload.key })
        )
    })

    it("the upload in the choice starts today's upload", () => {
        mockNextActions = [upload, selfie]
        render(<PendingVerificationTasks placement="home" />)

        fireEvent.click(screen.getByRole('button', { name: en.verification.drawers.stepCta }))
        fireEvent.click(screen.getByRole('button', { name: en.card.uploadProofOfAddress }))
        expect(mockHandleFixableRejection).toHaveBeenCalledWith(
            expect.objectContaining({ provider: 'BRIDGE', actionKey: upload.key })
        )
    })

    it('keeps the document request when Bridge takes only the upload', () => {
        mockNextActions = [upload]
        render(<PendingVerificationTasks placement="home" />)

        expect(screen.getByText(en.kyc.documentRequest.title)).toBeInTheDocument()
        expect(screen.queryByText(en.verification.drawers.stepBody)).not.toBeInTheDocument()
    })
})

// TASK-25673: the tap went to the Bridge resubmit route, which has nothing open for a Manteca step,
// answered 404 and showed "No documents to upload right now" under a card asking for one.
describe('PendingVerificationTasks — the Manteca bank step (TASK-25673)', () => {
    const mantecaStep: NextAction = { key: 'manteca-kyc-action:AR', kind: 'sumsub', purpose: 'unlock-manteca-bank' }
    const arsRail = (code: string): RailCapability => ({
        id: 'manteca.bank_transfer_ar',
        provider: 'manteca',
        method: 'BANK_TRANSFER_AR',
        channel: 'bank',
        country: 'AR',
        currency: 'ARS',
        status: 'requires-info',
        blockingActions: [mantecaStep.key],
        reason: { code, userMessage: 'Finish the short verification to unlock local deposits and withdrawals.' },
    })
    beforeEach(() => {
        mockNextActions = [mantecaStep]
        mockStoredDismissal = []
        mockRouterPush.mockReset()
        mockHandleSelfHealResubmit.mockReset()
        mockHandleFixableRejection.mockClear()
        mockKycFlow = {
            isLoading: false,
            error: null,
            handleSelfHealResubmit: mockHandleSelfHealResubmit,
            handleFixableRejection: mockHandleFixableRejection,
        }
    })

    // the step is a short verification (questionnaire and phone check), not a document upload
    it.each([
        ['manteca_action_incomplete', en.kyc.initiate.titleBankSetup],
        ['manteca_action_expired', en.kyc.initiate.titleBankSetup],
        ['manteca_action_correction_required', en.kyc.correction.title],
    ])('Home titles the Manteca step for what it is (%s)', (code, title) => {
        mockRails = [arsRail(code)]
        render(<PendingVerificationTasks placement="home" />)

        expect(screen.getByText(title)).toBeInTheDocument()
        expect(screen.queryByText(en.kyc.documentRequest.title)).not.toBeInTheDocument()
    })

    it.each([
        ['manteca_action_expired', en.kyc.continueVerification],
        ['manteca_action_correction_required', en.kyc.correction.correct],
    ])('Home starts the Manteca step itself (%s), never the Bridge resubmit', (code, cta) => {
        mockRails = [arsRail(code)]
        render(<PendingVerificationTasks placement="home" />)

        fireEvent.click(screen.getByRole('button', { name: cta }))
        expect(mockHandleFixableRejection).toHaveBeenCalledWith(
            expect.objectContaining({ provider: 'MANTECA', actionKey: mantecaStep.key })
        )
        expect(mockHandleSelfHealResubmit).not.toHaveBeenCalled()
    })
})

describe('PendingVerificationTasks — active bank account advisory information request', () => {
    const enabledUsdRail: RailCapability = {
        id: 'bridge.ach_us',
        provider: 'bridge',
        method: 'ACH_US',
        channel: 'bank',
        country: 'US',
        currency: 'USD',
        status: 'enabled',
    }

    beforeEach(() => {
        __resetBridgeTosAcceptedForTests()
        lastBridgeTosProps = null
        mockNextActions = []
        mockRails = [enabledUsdRail]
        mockStoredDismissal = undefined
        mockUpdatePreferences.mockReset()
        mockRouterPush.mockReset()
        mockUserId = 'user-1'
        mockBankInformationRequest = undefined
    })

    it('renders an advisory card with deadline and navigates to the request flow on tap', () => {
        const dueSoon = daysFromNow(10)
        mockBankInformationRequest = {
            id: 'req-advisory-1',
            provider: 'bridge',
            state: 'open',
            deadline: dueSoon,
            onExpiry: 'pause_account',
            itemCount: 1,
        }
        render(<PendingVerificationTasks placement="home" whenEmpty={carousel} />)

        expect(screen.getByText(en.kyc.documentRequest.title)).toBeInTheDocument()
        expect(screen.getByText(`Complete before ${formatEffectiveDate(dueSoon, 'en')}`)).toBeInTheDocument()
        expect(screen.queryByTestId('when-empty')).not.toBeInTheDocument()

        fireEvent.click(screen.getByRole('button', { name: en.verification.drawers.stepCta }))
        expect(mockRouterPush).toHaveBeenCalledWith('/settings/verification/request?request=req-advisory-1')
    })

    it('is dismissible on Home and non-dismissible on Profile', () => {
        const dueSoon = daysFromNow(10)
        mockBankInformationRequest = {
            id: 'req-advisory-2',
            provider: 'bridge',
            state: 'open',
            deadline: dueSoon,
            onExpiry: 'pause_account',
            itemCount: 1,
        }
        render(<PendingVerificationTasks placement="home" whenEmpty={carousel} />)
        fireEvent.click(screen.getByRole('button', { name: /dismiss/i }))
        expect(mockUpdatePreferences).toHaveBeenCalledWith('user-1', {
            pendingVerificationTasksDismissed: [`information-request:bank||${dueSoon}`],
        })
        expect(screen.getByTestId('when-empty')).toBeInTheDocument()

        mockStoredDismissal = [`information-request:bank||${dueSoon}`]
        render(<PendingVerificationTasks placement="profile" />)
        expect(screen.getByText(en.kyc.documentRequest.title)).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: /dismiss/i })).not.toBeInTheDocument()
    })

    it('is non-dismissible on Home in its final week (<7d)', () => {
        const urgentDue = daysFromNow(3)
        mockBankInformationRequest = {
            id: 'req-urgent-1',
            provider: 'bridge',
            state: 'open',
            deadline: urgentDue,
            onExpiry: 'pause_account',
            itemCount: 1,
        }
        mockStoredDismissal = [`information-request:bank||${urgentDue}`]
        render(<PendingVerificationTasks placement="home" whenEmpty={carousel} />)
        expect(screen.getByText(en.kyc.documentRequest.title)).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: /dismiss/i })).not.toBeInTheDocument()
    })

    it('renders a blocking information request on Home when bank is setting_up and no account works', () => {
        mockRails = [
            {
                id: 'bridge.ach_us',
                provider: 'bridge',
                method: 'ACH_US',
                channel: 'bank',
                country: 'US',
                currency: 'USD',
                status: 'requires-info',
            },
        ]
        mockBankInformationRequest = {
            id: 'req-blocking-1',
            provider: 'bridge',
            state: 'open',
            deadline: null,
            onExpiry: 'close_request',
            itemCount: 1,
        }
        render(<PendingVerificationTasks placement="home" whenEmpty={carousel} />)
        expect(screen.getByText(en.kyc.documentRequest.title)).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: /dismiss/i })).not.toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: en.verification.drawers.stepCta }))
        expect(mockRouterPush).toHaveBeenCalledWith('/settings/verification/request?request=req-blocking-1')
    })

    it('renders an undated, non-dismissible card on Home and Profile when bank is active and deadline is null', () => {
        mockBankInformationRequest = {
            id: 'req-nodate',
            provider: 'bridge',
            state: 'open',
            deadline: null,
            onExpiry: 'close_request',
            itemCount: 1,
        }
        mockStoredDismissal = ['information-request:bank||due-now']
        const { rerender } = render(<PendingVerificationTasks placement="home" whenEmpty={carousel} />)
        expect(screen.getByText(en.kyc.documentRequest.title)).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: /dismiss/i })).not.toBeInTheDocument()
        expect(screen.queryByText(/Complete before/i)).not.toBeInTheDocument()

        fireEvent.click(screen.getByRole('button', { name: en.verification.drawers.stepCta }))
        expect(mockRouterPush).toHaveBeenCalledWith('/settings/verification/request?request=req-nodate')

        mockRouterPush.mockClear()
        rerender(<PendingVerificationTasks placement="profile" />)
        expect(screen.getByText(en.kyc.documentRequest.title)).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: /dismiss/i })).not.toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: en.verification.drawers.stepCta }))
        expect(mockRouterPush).toHaveBeenCalledWith('/settings/verification/request?request=req-nodate')
    })

    it('does not render when bank is active and deadline is outside the 30-day heads-up window', () => {
        mockBankInformationRequest = {
            id: 'req-future',
            provider: 'bridge',
            state: 'open',
            deadline: '2099-10-01',
            onExpiry: 'pause_account',
            itemCount: 1,
        }
        const { container } = render(<PendingVerificationTasks placement="home" />)
        expect(container).toBeEmptyDOMElement()
    })
})
