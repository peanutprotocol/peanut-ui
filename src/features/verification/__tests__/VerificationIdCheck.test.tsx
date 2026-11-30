/**
 * The ID check on the Verification screen (TASK-25133, spec 4.3): one notice per state, or the
 * "ID check" card before anything is sent. The mapping is `idCheckStage`; this pins what each stage
 * shows and what its one action does.
 */
import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import type { IdentityVerification } from '@/types/capabilities'
import { VerificationIdCheck } from '../components/VerificationIdCheck'
import { idCheckStage } from '../idCheckStage'

let mockIdentity: IdentityVerification = { status: 'not_started' }
let mockTerminal = false
const mockStart = jest.fn()
const mockOpenSupport = jest.fn()
jest.mock('@/hooks/useIdentityVerification', () => ({
    useIdentityVerification: () => ({ identity: mockIdentity, isTerminalFailure: mockTerminal }),
}))
jest.mock('@/context/ModalsContext', () => ({
    useModalsContext: () => ({ setIsSupportModalOpen: mockOpenSupport }),
    useModalsContextOptional: () => null,
}))
jest.mock('@/hooks/useMultiPhaseKycFlow', () => ({ useMultiPhaseKycFlow: () => ({}) }))
jest.mock('@/features/paperwork-verification/useIdentityCheckStart', () => ({
    useIdentityCheckStart: () => ({ start: mockStart, modals: null }),
}))
jest.mock('@/components/Kyc/SumsubKycModals', () => ({ SumsubKycModals: () => null }))
jest.mock('@/components/Kyc/KycStatusDrawer', () => ({
    KycStatusDrawer: ({ isOpen }: { isOpen: boolean }) => (isOpen ? <p>identity status drawer</p> : null),
}))

beforeEach(() => {
    mockIdentity = { status: 'not_started' }
    mockTerminal = false
    mockStart.mockReset()
    mockOpenSupport.mockReset()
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
    ])('%s', (_, identity, terminal, stage) => {
        expect(idCheckStage(identity, terminal)).toBe(stage)
    })

    it('reads an API without notSubmitted as a check that needs the user, never as left part way', () => {
        expect(idCheckStage({ status: 'action_required' }, false)).toBe('action_needed')
    })
})

describe('VerificationIdCheck', () => {
    it('before the check: the four steps and Start, which starts the ID check', () => {
        renderWithIntl(<VerificationIdCheck />)
        expect(screen.getByText('ID check')).toBeInTheDocument()
        for (const step of [
            'Set your country of residence',
            'Answer a few questions',
            'Take a photo of your ID',
            'Take a quick selfie',
        ])
            expect(screen.getByText(step)).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Start' }))
        expect(mockStart).toHaveBeenCalledTimes(1)
    })

    it('left part way: Continue, with the residence step done', () => {
        mockIdentity = { status: 'action_required', notSubmitted: true }
        renderWithIntl(<VerificationIdCheck />)
        expect(screen.getByRole('button', { name: 'Continue' })).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'Start' })).not.toBeInTheDocument()
        expect(screen.getByText('Set your country of residence').closest('li')).not.toHaveAttribute('aria-current')
        expect(screen.getByText('Answer a few questions').closest('li')).toHaveAttribute('aria-current', 'step')
    })

    const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()

    it('in review: the notice and nothing to tap, no date and no time promise', () => {
        mockIdentity = { status: 'processing', submittedAt: daysAgo(6) }
        renderWithIntl(<VerificationIdCheck />)
        const notice = screen.getByTestId('verification-id-notice')
        expect(notice).toHaveTextContent('Documents in review. Nothing to do for now.')
        expect(notice).not.toHaveTextContent(/Nov|day|minute|longer than usual/)
        expect(screen.queryByRole('button')).not.toBeInTheDocument()
    })

    it('in review for over a week: says it is late, and "Message us" opens support (Release 171 UX audit R3)', () => {
        mockIdentity = { status: 'processing', submittedAt: daysAgo(8) }
        renderWithIntl(<VerificationIdCheck />)
        const notice = screen.getByTestId('verification-id-notice')
        expect(notice).toHaveTextContent('ID check in review')
        expect(notice).toHaveTextContent('This is taking longer than usual.')
        expect(notice).not.toHaveTextContent('Nothing to do for now.')
        fireEvent.click(screen.getByRole('button', { name: "Message us and we'll chase it" }))
        expect(mockOpenSupport).toHaveBeenCalledWith(true)
    })

    it('in review with no submission time: never late', () => {
        mockIdentity = { status: 'processing' }
        renderWithIntl(<VerificationIdCheck />)
        expect(screen.getByTestId('verification-id-notice')).toHaveTextContent('Nothing to do for now.')
    })

    it('a retake: the notice and Retake selfie, which opens the identity status drawer', () => {
        mockIdentity = { status: 'action_required', rejectLabels: ['SELFIE_MISMATCH'] }
        renderWithIntl(<VerificationIdCheck />)
        expect(screen.getByTestId('verification-id-notice')).toHaveTextContent('The selfie needs a retake.')
        fireEvent.click(screen.getByRole('button', { name: 'Retake selfie' }))
        expect(screen.getByText('identity status drawer')).toBeInTheDocument()
    })

    it('documents not accepted: the notice and Contact support', () => {
        mockIdentity = { status: 'failed', canRetry: false }
        mockTerminal = true
        renderWithIntl(<VerificationIdCheck />)
        expect(screen.getByTestId('verification-id-notice')).toHaveTextContent('The documents were not accepted.')
        fireEvent.click(screen.getByRole('button', { name: 'Contact support' }))
        expect(mockOpenSupport).toHaveBeenCalledWith(true)
    })

    it('verified: nothing', () => {
        mockIdentity = { status: 'verified' }
        const { container } = renderWithIntl(<VerificationIdCheck />)
        expect(container).toBeEmptyDOMElement()
    })
})
