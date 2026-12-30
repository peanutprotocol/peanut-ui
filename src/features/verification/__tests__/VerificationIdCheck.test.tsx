/**
 * The ID check on the Verification screen (TASK-25133, spec 4.3): one notice per state, or the
 * "ID check" card before anything is sent. The mapping is `idCheckStage`; this pins what each stage
 * shows and what its one action does.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import type { PaperworkVerificationQuestions } from '@/app/actions/types/kyc-paperwork-verification.types'
import type { KycDocumentPlan } from '@/app/actions/types/kyc-workflow.types'
import { renderWithIntl } from '@/test-utils/intl'
import type { IdentityVerification } from '@/types/capabilities'
import type { KycGate } from '@/features/paperwork-verification/kycGate'
import { VerificationIdCheck } from '../components/VerificationIdCheck'
import { idCheckStage, nextIdCheckStep } from '../idCheckStage'

let mockIdentity: IdentityVerification = { status: 'not_started' }
let mockTerminal = false
let mockKycGate: KycGate | undefined
let mockResidence: { declared?: { country?: string } } | undefined
// the server's plan and questions; no plan is a user on today's flow
let mockPlan: KycDocumentPlan | null = null
let mockQuestions: PaperworkVerificationQuestions
// how the reads answer: with the values above, never (still loading), or with an error
let mockPlanRead: () => Promise<KycDocumentPlan | null>
let mockQuestionsRead: () => Promise<PaperworkVerificationQuestions>
const never = () => new Promise<never>(() => {})
const fails = async (): Promise<never> => {
    throw new Error('read failed')
}
const mockStart = jest.fn()
const mockOpenSupport = jest.fn()
const mockPush = jest.fn()
const mockRestartIdentity = jest.fn()
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }) }))
jest.mock('@/context/authContext', () => ({
    useOptionalAuth: () => ({
        user: { user: { userId: 'user-a' }, kycDepositGate: mockKycGate, residence: mockResidence },
    }),
    useAuth: () => ({
        user: { user: { userId: 'user-a' }, kycDepositGate: mockKycGate, residence: mockResidence },
    }),
}))
jest.mock('@/app/actions/kyc-workflow', () => ({
    findKycDocumentPlan: () => mockPlanRead(),
    getKycDocumentStatus: async () => undefined,
}))
jest.mock('@/app/actions/kyc-paperwork-verification', () => ({ getKycQuestions: () => mockQuestionsRead() }))
jest.mock('@/hooks/useIdentityVerification', () => ({
    useIdentityVerification: () => ({ identity: mockIdentity, isTerminalFailure: mockTerminal }),
}))
jest.mock('@/context/ModalsContext', () => ({
    // the late wait opens the support modal; a refusal opens it prefilled
    useModalsContext: () => ({ setIsSupportModalOpen: mockOpenSupport, openSupportWithMessage: mockOpenSupport }),
    useModalsContextOptional: () => null,
}))
jest.mock('@/hooks/useMultiPhaseKycFlow', () => ({
    useMultiPhaseKycFlow: () => ({ handleRestartIdentity: mockRestartIdentity }),
}))
jest.mock('@/features/paperwork-verification/useIdentityCheckStart', () => ({
    useIdentityCheckStart: () => ({ start: mockStart, modals: null }),
}))
jest.mock('@/components/Kyc/SumsubKycModals', () => ({ SumsubKycModals: () => null }))
jest.mock('@/components/Kyc/KycStatusDrawer', () => ({
    KycStatusDrawer: ({ isOpen }: { isOpen: boolean }) => (isOpen ? <p>identity status drawer</p> : null),
}))

/** A plan on Smart Paperwork Verification; `needs` is what it asks before the questions. */
const onFlow = (needs: NonNullable<KycDocumentPlan['needs']> = []): KycDocumentPlan => ({
    available: true,
    activeAttemptId: null,
    policyVersion: null,
    features: { qr: true, bank: true, local: false, card: false },
    routes: [],
    flow: 'verify-once',
    needs,
})

/** The questions as the server holds them: the address answered or still open. */
const questionsWith = (addressAnswered: boolean): PaperworkVerificationQuestions => ({
    available: true,
    attemptId: 'attempt-a',
    residence: 'DE',
    steps: [
        { id: 'birth', features: ['base'], fields: [], answered: true },
        { id: 'address', features: ['base'], fields: [], answered: addressAnswered },
    ],
    firstUnanswered: addressAnswered ? null : 'address',
    progress: { done: addressAnswered ? 2 : 1, total: 2 },
})

const render = () =>
    renderWithIntl(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
            <VerificationIdCheck />
        </QueryClientProvider>
    )

const stepRow = (label: string) => screen.getByText(label).closest('li')

beforeEach(() => {
    mockIdentity = { status: 'not_started' }
    mockTerminal = false
    mockPlan = null
    mockQuestions = questionsWith(false)
    mockPlanRead = async () => mockPlan
    mockQuestionsRead = async () => mockQuestions
    mockStart.mockReset()
    mockOpenSupport.mockReset()
    mockPush.mockReset()
    mockRestartIdentity.mockReset()
})

// Smoke test of 30 Nov (TASK-25133): a user who answered the questions and left at the ID photo saw the residence
// step next. The card now follows what the server holds, as /verify resumes from it.
describe('nextIdCheckStep', () => {
    it.each<[string, KycDocumentPlan | null, PaperworkVerificationQuestions | undefined, string]>([
        ['nothing done: the residence', onFlow(['residence', 'features']), undefined, 'residence'],
        ['residence set, features not picked: the questions', onFlow(['features']), undefined, 'questions'],
        ['residence set, questions open: the questions', onFlow(), questionsWith(false), 'questions'],
        ['questions answered, document not sent: the ID photo', onFlow(), questionsWith(true), 'photo'],
        ['the questions not read yet: the questions', onFlow(), undefined, 'questions'],
        ['a user on today’s flow: the residence', null, undefined, 'residence'],
    ])('%s', (_, plan, questions, step) => {
        expect(nextIdCheckStep('not_started', plan, questions)).toBe(step)
    })

    it('left part way: the questions without a plan, else what the server holds', () => {
        expect(nextIdCheckStep('part_way', null, undefined)).toBe('questions')
        expect(nextIdCheckStep('part_way', onFlow(), questionsWith(true))).toBe('photo')
    })

    it('a residence the check does not support is not progress', () => {
        expect(
            nextIdCheckStep('not_started', { ...onFlow(), unavailableReason: 'residence_not_supported' }, undefined)
        ).toBe('residence')
    })
})

describe('idCheckStage', () => {
    it.each<[string, IdentityVerification, boolean, ReturnType<typeof idCheckStage>]>([
        ['not started', { status: 'not_started' }, false, 'not_started'],
        ['left part way', { status: 'action_required', notSubmitted: true }, false, 'part_way'],
        ['in review', { status: 'processing' }, false, 'in_review'],
        ['a selfie to retake', { status: 'action_required', rejectLabels: ['SELFIE_MISMATCH'] }, false, 'retake'],
        [
            'another step',
            { status: 'action_required', rejectLabels: ['BAD_PROOF_OF_IDENTITY'] },
            false,
            'action_needed',
        ],
        ['a final refusal', { status: 'failed', canRetry: false }, true, 'not_accepted'],
        ['a final refusal stored as action_required', { status: 'action_required' }, true, 'not_accepted'],
        ['a check that errored', { status: 'failed', canRetry: true }, false, 'action_needed'],
        [
            'a region refusal, which has its own screen',
            { status: 'failed', canRetry: false },
            false,
            'region_restricted',
        ],
        ['verified', { status: 'verified' }, false, 'verified'],
        [
            'verified with pending restart stays verified so working features stay unlocked',
            { status: 'verified', restartPending: true },
            false,
            'verified',
        ],
    ])('%s', (_, identity, terminal, stage) => {
        expect(idCheckStage(identity, terminal)).toBe(stage)
    })

    it('reads an API without notSubmitted as a check that needs the user, never as left part way', () => {
        expect(idCheckStage({ status: 'action_required' }, false)).toBe('action_needed')
    })
})

describe('VerificationIdCheck', () => {
    it('before the check: the four steps and Start, which starts the ID check', async () => {
        render()
        expect(screen.getByText('ID check')).toBeInTheDocument()
        for (const step of [
            'Set your country of residence',
            'Answer a few questions',
            'Take a photo of your ID',
            'Take a quick selfie',
        ])
            expect(screen.getByText(step)).toBeInTheDocument()
        fireEvent.click(await screen.findByRole('button', { name: 'Start' }))
        expect(mockStart).toHaveBeenCalledTimes(1)
    })

    it('left part way: Continue, with the residence step done', async () => {
        mockIdentity = { status: 'action_required', notSubmitted: true }
        render()
        expect(await screen.findByRole('button', { name: 'Continue' })).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'Start' })).not.toBeInTheDocument()
        expect(stepRow('Set your country of residence')).not.toHaveAttribute('aria-current')
        expect(stepRow('Answer a few questions')).toHaveAttribute('aria-current', 'step')
    })

    it('questions answered, document not sent: residence and questions done, the ID photo next, Continue', async () => {
        mockPlan = onFlow()
        mockQuestions = questionsWith(true)
        render()
        await waitFor(() => expect(stepRow('Take a photo of your ID')).toHaveAttribute('aria-current', 'step'))
        for (const done of ['Set your country of residence', 'Answer a few questions'])
            expect(stepRow(done)).toHaveTextContent('Done')
        expect(stepRow('Take a quick selfie')).not.toHaveAttribute('aria-current')
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
        expect(mockStart).toHaveBeenCalledTimes(1)
    })

    // Review of ui#4349 (C3): a cold load flashed Start and step 1, and a failed read kept a passed step as next.
    const noStepNamed = () => {
        for (const label of ['Set your country of residence', 'Answer a few questions', 'Take a photo of your ID']) {
            expect(stepRow(label)).not.toHaveAttribute('aria-current')
            expect(stepRow(label)).not.toHaveTextContent('Done')
        }
    }

    it('while the plan loads: the four steps with none marked, and a waiting button with no label', () => {
        mockPlanRead = never
        render()
        noStepNamed()
        expect(screen.getByRole('button', { name: 'Loading' })).toBeDisabled()
        expect(screen.queryByText('Start')).not.toBeInTheDocument()
        expect(screen.queryByText('Continue')).not.toBeInTheDocument()
    })

    it('while the questions load: no step is named either', async () => {
        mockPlan = onFlow()
        mockQuestionsRead = never
        render()
        await waitFor(() => expect(screen.getByRole('button', { name: 'Loading' })).toBeDisabled())
        noStepNamed()
    })

    it('the questions read fails: no step is marked, and the button the identity gives starts the check', async () => {
        mockPlan = onFlow()
        mockQuestionsRead = fails
        render()
        fireEvent.click(await screen.findByRole('button', { name: 'Start' }))
        noStepNamed()
        expect(mockStart).toHaveBeenCalledTimes(1)
    })

    it('the plan read fails for a check left part way: no step is marked, and Continue', async () => {
        mockIdentity = { status: 'action_required', notSubmitted: true }
        mockPlanRead = fails
        render()
        expect(await screen.findByRole('button', { name: 'Continue' })).toBeInTheDocument()
        noStepNamed()
    })

    const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()

    it('in review: the notice and nothing to tap, no date and no time promise', () => {
        mockIdentity = { status: 'processing', submittedAt: daysAgo(6) }
        render()
        const notice = screen.getByTestId('verification-id-notice')
        expect(notice).toHaveTextContent('Documents in review. Nothing to do for now.')
        expect(notice).not.toHaveTextContent(/Nov|day|minute|longer than usual/)
        expect(screen.queryByRole('button')).not.toBeInTheDocument()
    })

    it('in review for over a week: says it is late, and "Contact support" opens support (Release 171 UX audit R3)', () => {
        mockIdentity = { status: 'processing', submittedAt: daysAgo(8) }
        render()
        const notice = screen.getByTestId('verification-id-notice')
        expect(notice).toHaveTextContent('ID check in review')
        expect(notice).toHaveTextContent('This is taking longer than usual.')
        expect(notice).not.toHaveTextContent('Nothing to do for now.')
        fireEvent.click(screen.getByRole('button', { name: 'Contact support' }))
        expect(mockOpenSupport).toHaveBeenCalledWith(true)
    })

    it('in review with no submission time: never late', () => {
        mockIdentity = { status: 'processing' }
        render()
        expect(screen.getByTestId('verification-id-notice')).toHaveTextContent('Nothing to do for now.')
    })

    it('a retake: the notice and Retake selfie, which opens the identity status drawer', () => {
        mockIdentity = { status: 'action_required', rejectLabels: ['SELFIE_MISMATCH'] }
        render()
        expect(screen.getByTestId('verification-id-notice')).toHaveTextContent('The selfie needs a retake.')
        fireEvent.click(screen.getByRole('button', { name: 'Retake selfie' }))
        expect(screen.getByText('identity status drawer')).toBeInTheDocument()
    })

    it('documents not accepted: the notice and Contact support, prefilled by the one rule', () => {
        mockIdentity = { status: 'failed', canRetry: false, rejectLabels: ['FORGERY'] }
        mockTerminal = true
        render()
        expect(screen.getByTestId('verification-id-notice')).toHaveTextContent('The documents were not accepted.')
        expect(screen.queryByText('Duplicate account')).toBeNull()
        fireEvent.click(screen.getByRole('button', { name: 'Contact support' }))
        expect(mockOpenSupport.mock.calls[0][0]).toContain('My ID check didn’t go through')
        expect(mockOpenSupport.mock.calls[0][0]).not.toMatch(/FORGERY/)
    })

    it('a duplicate ID: the duplicate message, with no restriction, and support prefilled for it', () => {
        mockIdentity = {
            status: 'failed',
            canRetry: false,
            rejectType: 'FINAL',
            rejectLabels: ['DUPLICATE', 'REGULATIONS_VIOLATIONS'],
            reason: { code: 'duplicate_account', userMessage: 'On another account.' },
        }
        mockTerminal = true
        render()
        expect(screen.getByTestId('verification-id-notice')).toHaveTextContent(
            'This ID is on another Peanut account, and each person can have one. Log in there. If you deleted that account or lost access, message support.'
        )
        expect(screen.getByTestId('verification-id-notice')).toHaveTextContent('Duplicate account')
        expect(screen.queryByText(/regulatory|not accepted/i)).toBeNull()
        fireEvent.click(screen.getByRole('button', { name: 'Contact support' }))
        expect(mockOpenSupport.mock.calls[0][0]).toContain('my documents are already on another Peanut account')
    })

    it('verified: nothing', () => {
        mockIdentity = { status: 'verified' }
        const { container } = render()
        expect(container).toBeEmptyDOMElement()
    })

    it('verified with an open unsubmitted restart (one-shot): attention notice and Continue opens the restart picker', () => {
        mockIdentity = { status: 'verified', oneShot: true, restartPending: true }
        render()
        expect(screen.getByTestId('verification-id-notice')).toHaveTextContent('Finish your new ID check.')
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
        expect(mockPush).toHaveBeenCalledWith('/verify?step=id&restart=1')
        expect(mockRestartIdentity).not.toHaveBeenCalled()
    })

    it('verified with an open unsubmitted restart (legacy): Continue delegates to handleRestartIdentity', () => {
        mockIdentity = { status: 'verified', restartPending: true }
        render()
        expect(screen.getByTestId('verification-id-notice')).toHaveTextContent('Finish your new ID check.')
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
        expect(mockRestartIdentity).toHaveBeenCalledTimes(1)
        expect(mockPush).not.toHaveBeenCalled()
    })

    it('gated user sees the $10 step first and declared residence marked done in the ID check step list', async () => {
        mockIdentity = { status: 'not_started' }
        mockKycGate = { required: true, mode: 'deposit', requiredUsd: 10, depositedUsd: 0 }
        mockResidence = { declared: { country: 'HK' } }
        try {
            const first = render()
            expect(await screen.findByText('Add $10 to your balance')).toBeInTheDocument()
            expect(screen.getByText('Done')).toBeInTheDocument()
            first.unmount()

            mockKycGate = { required: true, mode: 'payment', requiredUsd: 10, depositedUsd: 0, paidUsd: 0 }
            render()
            expect(await screen.findByText('Pay $10 to Peanut')).toBeInTheDocument()
        } finally {
            mockKycGate = undefined
            mockResidence = undefined
        }
    })

    it('a payment on its way is the first step, and no more money is asked for', async () => {
        mockKycGate = {
            required: true,
            mode: 'payment',
            requiredUsd: 10,
            depositedUsd: 0,
            choice: {
                payment: { requiredUsd: 10, paidUsd: 0, status: 'confirming' },
                deposit: { requiredUsd: 100, depositedUsd: 0 },
            },
        }
        try {
            render()
            expect(await screen.findByText('Payment on its way')).toBeInTheDocument()
            expect(screen.queryByText('Pay or add money first')).not.toBeInTheDocument()
        } finally {
            mockKycGate = undefined
        }
    })

    it('a refused ID check says how to get the unlock payment back, only to somebody who paid it', () => {
        mockIdentity = { status: 'failed', canRetry: false }
        mockTerminal = true
        const line = 'You paid $10 to Peanut. Ask support for a refund.'
        const unpaid = render()
        expect(screen.getByTestId('verification-id-notice')).not.toHaveTextContent('Ask support for a refund')
        unpaid.unmount()
        mockKycGate = { required: false, requiredUsd: 10, depositedUsd: 0, paidUsd: 10 }
        try {
            render()
            expect(screen.getByTestId('verification-id-notice')).toHaveTextContent(line)
        } finally {
            mockKycGate = undefined
        }
    })
})
