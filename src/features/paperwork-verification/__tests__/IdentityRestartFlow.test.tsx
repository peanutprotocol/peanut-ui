import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { NuqsTestingAdapter, type UrlUpdateEvent } from 'nuqs/adapters/testing'
import posthog from 'posthog-js'
import { renderWithIntl } from '@/test-utils/intl'
import {
    getKycReplacementPlan,
    resumeKycDocumentAttempt,
    startKycDocumentReplacement,
} from '@/app/actions/kyc-workflow'
import type { KycDocumentPlan } from '@/app/actions/types/kyc-workflow.types'
import type { UserCapabilities } from '@/types/capabilities'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { getKycDetails } from '@/app/actions/kyc-paperwork-verification'
import { IdentityRestartFlow } from '../IdentityRestartFlow'

// A verified user whose identity came from a verification attempt restarts it
// on the Smart Paperwork Verification ID screen: the pick goes to the restart as its
// replacement, Sumsub opens on the returned session, the review follows.

const mockPush = jest.fn()
const mockReplace = jest.fn()
jest.mock('@/utils/confetti', () => ({ confettiPresets: { success: jest.fn() } }))
jest.mock('@/components/Setup/components/SetupLanguageSwitcher', () => ({ SetupLanguageSwitcher: () => null }))
jest.mock('@/features/paperwork-verification/components/IdCardScanAnimation', () => ({
    IdCardScanAnimation: () => null,
}))
jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: mockPush, replace: mockReplace, back: jest.fn(), prefetch: jest.fn() }),
}))
jest.mock('@/app/actions/kyc-paperwork-verification', () => ({ getKycDetails: jest.fn() }))
jest.mock('@/app/actions/kyc-workflow', () => ({
    refreshKycIdentityStatus: jest.fn(async () => undefined),
    getKycReplacementPlan: jest.fn(),
    resumeKycDocumentAttempt: jest.fn(),
    startKycDocumentReplacement: jest.fn(),
}))
const mockFetchUser = jest.fn(async () => {})
let mockRestartPending = false
const mockLegacyHandleRestartIdentity = jest.fn(async () => {})
let mockCapabilities: UserCapabilities | undefined
const approved = (country: string) => ({ country, status: 'VERIFIED' as const, updatedAt: null })
const declared = (country: string) => ({ country, status: 'UNVERIFIED', updatedAt: null, secondCountry: null })
let mockResidence: { verified: ReturnType<typeof approved> | null; declared: ReturnType<typeof declared> | null }
jest.mock('@/hooks/useMultiPhaseKycFlow', () => ({
    useMultiPhaseKycFlow: () => ({
        handleRestartIdentity: mockLegacyHandleRestartIdentity,
        isLoading: false,
        error: null,
    }),
}))
jest.mock('@/components/Kyc/SumsubKycModals', () => ({
    SumsubKycModals: () => <div data-testid="legacy-sumsub-modals" />,
}))
jest.mock('@/context/authContext', () => ({
    useOptionalAuth: () =>
        mockRestartPending ? { user: { identityVerification: { status: 'verified', restartPending: true } } } : null,
    useAuth: () => ({
        fetchUser: mockFetchUser,
        user: {
            user: { username: 'tester' },
            capabilities: mockCapabilities,
            residence: mockResidence,
            // signed up from Ukraine: temporary protection is offered
            geo: { signup: { vercelIp: { country: 'UA', observedAt: '2026-10-01T10:00:00.000Z' } } },
        },
    }),
}))
jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))
jest.mock('@/components/Global/PeanutMascot', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/Loading', () => ({ __esModule: true, default: () => <div>loading</div> }))
const mockSdk: { refresh?: () => Promise<string> } = {}
jest.mock('@/components/Kyc/SumsubKycWrapper', () => ({
    SumsubKycWrapper: (props: {
        visible: boolean
        accessToken: string | null
        documentConfig?: { documentDefinitions?: { IDENTITY?: { country: string; idDocType: string } } }
        sessionKey?: string
        onComplete: () => void
        onClose: () => void
        onRefreshToken: () => Promise<string>
    }) => {
        mockSdk.refresh = props.onRefreshToken
        return props.visible ? (
            <div
                data-testid="sumsub"
                data-token={props.accessToken ?? ''}
                data-session={props.sessionKey ?? ''}
                data-document={JSON.stringify(props.documentConfig?.documentDefinitions?.IDENTITY ?? null)}
            >
                <button onClick={props.onComplete}>sumsub-submit</button>
                <button onClick={props.onClose}>sumsub-close</button>
            </div>
        ) : null
    },
}))

const mockPlan = getKycReplacementPlan as jest.MockedFunction<typeof getKycReplacementPlan>
const mockReplacement = startKycDocumentReplacement as jest.MockedFunction<typeof startKycDocumentReplacement>
const mockResume = resumeKycDocumentAttempt as jest.MockedFunction<typeof resumeKycDocumentAttempt>
const mockCapture = posthog.capture as jest.MockedFunction<typeof posthog.capture>
const captured = (event: string) => mockCapture.mock.calls.filter(([name]) => name === event).map(([, p]) => p)

const plan = {
    available: true,
    activeAttemptId: null,
    policyVersion: 'v7',
    flow: 'verify-once',
    proofOfAddress: null,
    features: { qr: true, bank: true, local: false, card: false },
    routes: [
        {
            id: 'base',
            documents: [
                {
                    key: 'identity',
                    code: 'IDENTITY',
                    requiredBy: ['SUMSUB'],
                    types: ['PASSPORT', 'ID_CARD', 'RESIDENCE_PERMIT'],
                    countries: ['PT', 'ES'],
                },
            ],
        },
    ],
} as KycDocumentPlan
const session = {
    attemptId: 'replacement-1',
    token: 'token-1',
    applicantId: 'applicant-1',
    levelName: 'base',
    status: 'COLLECTING',
    sdkConfig: {
        documentDefinitions: { IDENTITY: { country: 'PRT', idDocType: 'PASSPORT' } },
        autoSelectDocumentDefinitions: true as const,
    },
}

const mockUrlUpdate = jest.fn<void, [UrlUpdateEvent]>()
const renderFlow = (onExit = jest.fn()) =>
    renderWithIntl(
        <NuqsTestingAdapter searchParams="?step=id&restart=1" hasMemory onUrlUpdate={mockUrlUpdate}>
            <IdentityRestartFlow onExit={onExit} />
        </NuqsTestingAdapter>
    )

beforeEach(() => {
    jest.clearAllMocks()
    mockRestartPending = false
    mockCapabilities = undefined
    mockResidence = { verified: approved('PT'), declared: declared('PT') }
    jest.mocked(getKycDetails).mockResolvedValue({
        name: { first: null, last: null },
        nationality: 'PT',
        idNationality: null,
        document: null,
        heldBySumsub: [],
    })
    mockPlan.mockResolvedValue(plan)
    mockReplacement.mockResolvedValue({ kind: 'session', session })
    mockResume.mockResolvedValue({ ...session, token: 'token-2' })
})

describe('IdentityRestartFlow', () => {
    it('preserves restart choice context without duplicating SDK-owned controls on close', async () => {
        renderFlow()
        fireEvent.click(await screen.findByTestId('verify-id-option-PASSPORT-PT'))
        fireEvent.click(await screen.findByText('sumsub-close'))
        expect(captured('control_used')).toEqual([
            expect.objectContaining({
                flow: 'paperwork_verification',
                residence: 'PT',
                restart: true,
                screen_id: 'documents',
                control: 'document_type',
                action: 'select',
                value: 'PASSPORT',
            }),
        ])
        expect(captured(ANALYTICS_EVENTS.KYC_PV_IDENTITY_CLOSED)).toHaveLength(1)
        expect(JSON.stringify(mockCapture.mock.calls)).not.toContain('token-1')
        expect(JSON.stringify(mockCapture.mock.calls)).not.toContain('tester')
    })

    it('sends a fresh requestKey when the user closes Sumsub and picks a different document (TASK-25960)', async () => {
        renderFlow()
        fireEvent.click(await screen.findByTestId('verify-id-option-PASSPORT-PT'))
        fireEvent.click(await screen.findByText('sumsub-close'))

        fireEvent.click(screen.getByTestId('verify-id-option-ID_CARD-PT'))
        await screen.findByTestId('sumsub')
        expect(mockReplacement).toHaveBeenCalledTimes(2)
        expect(mockReplacement.mock.calls[1][0].requestKey).not.toBe(mockReplacement.mock.calls[0][0].requestKey)
        expect(mockReplacement.mock.calls[1][0].documents).toEqual([
            { key: 'identity', type: 'ID_CARD', issuingCountry: 'PT' },
        ])
    })

    // Smoke test 30 Nov (TASK-25133): every ID check screen has the close that leaves the flow.
    it('the ID screen has the close; Exit in "Exit for now?" leaves the restart', async () => {
        const onExit = jest.fn()
        renderFlow(onExit)
        fireEvent.click(await screen.findByTestId('verify-id-exit'))
        fireEvent.click(within(screen.getByTestId('verify-id-exit-drawer')).getByTestId('verify-id-exit-confirm'))
        expect(onExit).toHaveBeenCalledTimes(1)
        expect(mockReplacement).not.toHaveBeenCalled()
    })

    it('restarts on the picked ID, opens Sumsub, then hands off to ordinary status observation', async () => {
        renderFlow()
        expect(await screen.findByText('Verify with a different document')).toBeInTheDocument()
        fireEvent.click(screen.getByTestId('verify-id-option-PASSPORT-PT'))

        await waitFor(() => expect(screen.getByTestId('sumsub')).toBeInTheDocument())
        expect(mockReplacement).toHaveBeenCalledWith({
            requestKey: expect.stringMatching(/^[0-9a-f]{32}$/),
            policyVersion: 'v7',
            routeId: 'base',
            documents: [{ key: 'identity', type: 'PASSPORT', issuingCountry: 'PT' }],
        })
        const sdk = screen.getByTestId('sumsub')
        expect(sdk).toHaveAttribute('data-token', 'token-1')
        expect(sdk).toHaveAttribute('data-session', 'replacement-1')
        expect(sdk).toHaveAttribute('data-document', JSON.stringify({ country: 'PRT', idDocType: 'PASSPORT' }))

        fireEvent.click(screen.getByText('sumsub-submit'))
        await waitFor(() => expect(mockUrlUpdate.mock.calls.at(-1)?.[0].queryString).toBe('?step=review'))
        expect(mockUrlUpdate.mock.calls.at(-1)?.[0].options.history).toBe('replace')
        expect(mockReplace).not.toHaveBeenCalled()
        await waitFor(() => expect(mockFetchUser).toHaveBeenCalled())
        expect(screen.queryByTestId('sumsub')).toBeNull()
    })

    // The rail and action shapes the API sends when a provider asks for a new ID.
    it.each([
        ['id_expired', 'Your ID has expired. Add a valid one to keep your accounts working.'],
        ['id_verification_failed', "We couldn't verify your ID. Add a valid one to keep your accounts working."],
        [
            'bridge_id_photo_replica',
            'Your ID photo looked like a picture of a screen or a copy. Take a new photo of your physical ID.',
        ],
        [
            'bridge_id_type_unsupported',
            "Our provider doesn't accept this ID type for bank accounts. Verify again with your passport.",
        ],
        ['identity_verification_required', 'Our card partner needs a new photo of your ID and a selfie.'],
        [
            'card_id_not_accepted',
            "The ID you verified with can't be used for the Peanut Card. Verify again with a different ID.",
        ],
    ])('says why at the start when a provider asked for a new ID (%s)', async (reason, copy) => {
        const card = reason === 'identity_verification_required' || reason === 'card_id_not_accepted'
        mockCapabilities = {
            rails: [
                {
                    id: card ? 'rain.card' : 'bridge.sepa_eu',
                    provider: card ? 'rain' : 'bridge',
                    method: card ? 'CARD' : 'SEPA_EU',
                    channel: card ? 'card' : 'bank',
                    country: 'EU',
                    currency: 'EUR',
                    status: 'blocked',
                    blockingActions: ['restart-identity'],
                    reason: { code: reason, userMessage: 'prose' },
                },
            ],
            // shared with an earlier cause, so the action's purpose names another reason
            nextActions: [{ key: 'restart-identity', kind: 'restart-identity', purpose: 'identity_document_missing' }],
            restrictions: [],
        }
        renderFlow()
        expect(await screen.findByText('Verify with a different document')).toBeInTheDocument()
        expect(screen.getByTestId('verify-restart-reason')).toHaveTextContent(copy)
    })

    it('shows no reason when no provider asked for a new ID', async () => {
        renderFlow()
        expect(await screen.findByText('Verify with a different document')).toBeInTheDocument()
        expect(screen.queryByTestId('verify-restart-reason')).toBeNull()
    })

    it('offers a foreign national the passport from their declared nationality', async () => {
        jest.mocked(getKycDetails).mockResolvedValue({
            name: { first: null, last: null },
            nationality: 'DE',
            idNationality: null,
            document: null,
            heldBySumsub: [],
        })
        mockPlan.mockResolvedValue({
            ...plan,
            routes: [{ ...plan.routes[0], documents: [{ ...plan.routes[0].documents[0], countries: ['PT', 'DE'] }] }],
        })
        renderFlow()
        fireEvent.click(await screen.findByTestId('verify-id-option-PASSPORT-DE'))
        await waitFor(() => expect(mockReplacement).toHaveBeenCalled())
        expect(mockReplacement.mock.calls[0][0].documents).toEqual([
            { key: 'identity', type: 'PASSPORT', issuingCountry: 'DE' },
        ])
    })

    it('refreshes the token through the replaced attempt', async () => {
        renderFlow()
        fireEvent.click(await screen.findByTestId('verify-id-option-PASSPORT-PT'))
        await screen.findByTestId('sumsub')
        await act(async () => {
            await expect(mockSdk.refresh?.()).resolves.toBe('token-2')
        })
        expect(mockResume).toHaveBeenCalledWith('replacement-1')
        expect(screen.getByTestId('sumsub')).toHaveAttribute('data-token', 'token-2')
    })

    it('preserves temporary protection in the replacement request for the API to translate', async () => {
        jest.mocked(getKycDetails).mockResolvedValue({
            name: { first: null, last: null },
            nationality: 'UA',
            idNationality: null,
            document: null,
            heldBySumsub: [],
        })
        mockPlan.mockResolvedValue({
            ...plan,
            temporaryProtection: { countries: ['PT'], until: '2028-03-04', proofOfAddress: false },
        })
        renderFlow()
        fireEvent.click(await screen.findByTestId('verify-id-other'))
        fireEvent.click(screen.getByTestId('verify-id-option-TEMPORARY_PROTECTION-PT'))
        await waitFor(() => expect(mockReplacement).toHaveBeenCalled())
        expect(mockReplacement.mock.calls[0][0].documents).toEqual([
            { key: 'identity', type: 'TEMPORARY_PROTECTION', issuingCountry: 'PT' },
        ])
    })

    it('shows the API’s message on the ID screen, keeps the user there, and retries on a new request key', async () => {
        mockReplacement.mockResolvedValueOnce({ kind: 'failed', error: 'Your ID is still being checked.' })
        renderFlow()
        fireEvent.click(await screen.findByTestId('verify-id-option-PASSPORT-PT'))
        expect(await screen.findByTestId('verify-id-error')).toHaveTextContent('Your ID is still being checked.')
        expect(screen.getByTestId('verify-id-option-PASSPORT-PT')).not.toHaveAttribute('aria-disabled')
        expect(screen.queryByTestId('sumsub')).toBeNull()

        fireEvent.click(screen.getByTestId('verify-id-option-PASSPORT-PT'))
        await screen.findByTestId('sumsub')
        const [first, second] = mockReplacement.mock.calls.map(([choices]) => choices.requestKey)
        expect(second).not.toBe(first)
    })

    it('a refusal the API did not word for users shows the localized restart error', async () => {
        mockReplacement.mockResolvedValue({
            kind: 'failed',
            error: 'Failed to restart identity verification',
            code: 'restart_failed',
        })
        renderFlow()
        fireEvent.click(await screen.findByTestId('verify-id-option-PASSPORT-PT'))
        expect(await screen.findByTestId('verify-id-error')).toHaveTextContent(
            'Could not restart identity verification. Please try again.'
        )
    })

    it('a frozen choice explains the original document and the next tap resumes that choice', async () => {
        mockReplacement.mockResolvedValueOnce({
            kind: 'failed',
            code: 'replacement_choice_frozen',
            error: 'Continue with your earlier document.',
            document: { type: 'PASSPORT', issuingCountry: 'PT' },
        } as Awaited<ReturnType<typeof startKycDocumentReplacement>>)
        renderFlow()
        fireEvent.click(await screen.findByTestId('verify-id-option-RESIDENCE_PERMIT-PT'))
        const explanation = await screen.findByTestId('verify-id-error')
        expect(explanation).toHaveTextContent(/passport/i)
        expect(explanation).toHaveTextContent(/Portugal/i)
        expect(explanation).not.toHaveTextContent('Could not restart identity verification')
        expect(screen.getByTestId('verify-id-option-PASSPORT-PT')).toHaveAttribute('aria-current', 'true')
        expect(mockReplacement).toHaveBeenCalledTimes(1)
        expect(screen.queryByTestId('sumsub')).toBeNull()

        // The user explicitly continues the document already frozen by the API.
        // No automatic extra reset is allowed.
        fireEvent.click(screen.getByTestId('verify-id-option-PASSPORT-PT'))
        await screen.findByTestId('sumsub')
        expect(mockReplacement).toHaveBeenCalledTimes(2)
        expect(mockReplacement.mock.calls[1][0].documents).toEqual([
            { key: 'identity', type: 'PASSPORT', issuingCountry: 'PT' },
        ])
    })

    it('a restart cooldown says when to try again', async () => {
        mockReplacement.mockResolvedValue({
            kind: 'failed',
            error: 'Too many',
            cooldown: { retryAt: '2026-10-24T10:00:00.000Z' },
        })
        renderFlow()
        fireEvent.click(await screen.findByTestId('verify-id-option-PASSPORT-PT'))
        expect(await screen.findByTestId('verify-id-error')).toHaveTextContent(
            /Verification attempts are temporarily limited. You can try again after Oct 24/
        )
    })

    it('an identity the restart plan does not cover goes Home, to today’s restart', async () => {
        mockPlan.mockResolvedValue(null)
        renderFlow()
        await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/home'))
        expect(mockReplacement).not.toHaveBeenCalled()
    })

    it('resumes an open legacy restart in place when no paperwork replacement plan exists (TASK-25960)', async () => {
        mockRestartPending = true
        mockPlan.mockResolvedValue(null)
        renderFlow()
        expect(await screen.findByTestId('legacy-sumsub-modals')).toBeInTheDocument()
        await waitFor(() => expect(mockLegacyHandleRestartIdentity).toHaveBeenCalledTimes(1))
        expect(mockReplace).not.toHaveBeenCalled()
    })

    it('a failed load offers a retry', async () => {
        mockPlan.mockRejectedValueOnce(new Error('KYC request failed'))
        renderFlow()
        fireEvent.click(await screen.findByTestId('verify-retry-load'))
        expect(await screen.findByTestId('verify-id')).toBeInTheDocument()
        expect(captured(ANALYTICS_EVENTS.KYC_PV_LOAD_FAILED)).toEqual([
            expect.objectContaining({ flow: 'paperwork_verification', restart: true }),
        ])
    })

    it('tracks the ID screen and its outcome as a restart, without the picked values', async () => {
        renderFlow()
        fireEvent.click(await screen.findByTestId('verify-id-option-PASSPORT-PT'))
        await screen.findByTestId('sumsub')
        expect(captured(ANALYTICS_EVENTS.KYC_PV_ID_VIEWED)).toEqual([expect.objectContaining({ restart: true })])
        expect(captured(ANALYTICS_EVENTS.KYC_PV_ID_SUBMITTED)).toEqual([expect.objectContaining({ restart: true })])
        const [outcome] = captured(ANALYTICS_EVENTS.KYC_PV_ID_OUTCOME)
        expect(outcome).toEqual(expect.objectContaining({ restart: true, outcome: 'opened' }))
        expect(outcome).not.toHaveProperty('issuing_country')
        expect(outcome).not.toHaveProperty('document_type')
    })

    describe('a declared residence that differs from the approved one', () => {
        const twoCountries = {
            ...plan,
            routes: [{ ...plan.routes[0], documents: [{ ...plan.routes[0].documents[0], countries: ['PT', 'ES'] }] }],
        }
        beforeEach(() => {
            // an ID card and a passport issued by the declared country (PT) are refused for the approved one (ES)
            mockResidence = { verified: approved('ES'), declared: declared('PT') }
            jest.mocked(getKycDetails).mockResolvedValue({
                name: { first: null, last: null },
                nationality: null,
                idNationality: null,
                document: null,
                heldBySumsub: [],
            })
        })

        // Verify again re-checks the approved residence; only the residence-change flow moves it.
        it('lists the IDs of the residence the API plans', async () => {
            mockPlan.mockResolvedValue({ ...twoCountries, residence: 'ES' })
            renderFlow()
            expect(await screen.findByTestId('verify-id-option-PASSPORT-ES')).toBeInTheDocument()
            expect(screen.queryByTestId('verify-id-option-PASSPORT-PT')).toBeNull()
            expect(captured(ANALYTICS_EVENTS.KYC_PV_ID_VIEWED)).toHaveLength(1)
        })

        it('falls back to the approved residence, never the declared one, when an older API plans none', async () => {
            mockPlan.mockResolvedValue(twoCountries)
            renderFlow()
            expect(await screen.findByTestId('verify-id-option-PASSPORT-ES')).toBeInTheDocument()
            expect(screen.queryByTestId('verify-id-option-PASSPORT-PT')).toBeNull()
        })

        it('sends the planned residence with the pick', async () => {
            mockPlan.mockResolvedValue({ ...twoCountries, residence: 'ES' })
            renderFlow()
            fireEvent.click(await screen.findByTestId('verify-id-option-PASSPORT-ES'))
            await waitFor(() => expect(mockReplacement).toHaveBeenCalled())
            expect(mockReplacement.mock.calls[0][0].documents).toEqual([
                { key: 'identity', type: 'PASSPORT', issuingCountry: 'ES' },
            ])
            expect(captured(ANALYTICS_EVENTS.KYC_PV_ID_SUBMITTED)).toEqual([
                expect.objectContaining({ issuing_country_is_residence: true }),
            ])
        })
    })

    describe('the picks the API left open', () => {
        // a driver's licence closes the card; the local account is not open, so the card is the only open pick
        const picks = { qr: false, bank: false, local: true, card: true }
        const withLicence = {
            ...plan,
            features: picks,
            routes: [
                {
                    ...plan.routes[0],
                    documents: [{ ...plan.routes[0].documents[0], types: ['PASSPORT', 'ID_CARD', 'DRIVERS'] }],
                },
            ],
            documentTypeRefusals: { PT: { DRIVERS: ['card' as const] } },
        } as KycDocumentPlan

        it('judges the IDs on the open picks: the licence that closes the one open feature is greyed', async () => {
            mockPlan.mockResolvedValue({ ...withLicence, openFeatures: { ...picks, local: false } })
            renderFlow()
            expect(await screen.findByTestId('verify-id-refused-DRIVERS-PT')).toHaveAttribute('aria-disabled', 'true')
            expect(screen.queryByTestId('verify-id-option-DRIVERS-PT')).toBeNull()
        })

        it('keeps the saved picks for a plan without open picks (an older API)', async () => {
            mockPlan.mockResolvedValue(withLicence)
            renderFlow()
            expect(await screen.findByTestId('verify-id-option-DRIVERS-PT')).toBeInTheDocument()
            expect(screen.queryByTestId('verify-id-refused-DRIVERS-PT')).toBeNull()
        })
    })
})
