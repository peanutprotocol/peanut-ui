import { render as rtlRender, screen, fireEvent } from '@testing-library/react'
import { IntlWrapper } from '@/test-utils/intl'
import { KycStatusDrawer } from '../KycStatusDrawer'
import type { UseIdentityVerificationResult } from '@/hooks/useIdentityVerification'

// Which state the identity drawer shows. A FINAL rejection the API stores as
// action_required is a decision: the failed view with support, never
// "Resubmit". An email collision gets its own way out.

const render = (ui: Parameters<typeof rtlRender>[0]) => rtlRender(ui, { wrapper: IntlWrapper })

let mockIdentity: Partial<UseIdentityVerificationResult>
jest.mock('@/hooks/useIdentityVerification', () => ({
    useIdentityVerification: () => mockIdentity,
}))
const mockInitiateKyc = jest.fn()
const mockRestartIdentity = jest.fn()
let mockFlowOptions: { onIdentityVerified?: () => void } = {}
jest.mock('@/hooks/useMultiPhaseKycFlow', () => ({
    useMultiPhaseKycFlow: (options: typeof mockFlowOptions) => ({
        ...((mockFlowOptions = options), {}),
        handleInitiateKyc: mockInitiateKyc,
        handleRestartIdentity: mockRestartIdentity,
        isLoading: false,
        error: null,
    }),
}))
jest.mock('@/components/Kyc/SumsubKycModals', () => ({ SumsubKycModals: () => null }))
const mockOpenSupportWithMessage = jest.fn()
jest.mock('@/context/ModalsContext', () => ({
    useModalsContext: () => ({ setIsSupportModalOpen: jest.fn(), openSupportWithMessage: mockOpenSupportWithMessage }),
    useModalsContextOptional: () => undefined,
}))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ logoutUser: jest.fn() }) }))
const mockPush = jest.fn()
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }) }))
jest.mock('../KYCStatusDrawerItem', () => ({
    KYCStatusDrawerItem: ({ status, customText }: { status: string; customText?: string }) => (
        <div data-testid={`status-${status}`}>{customText}</div>
    ),
}))
jest.mock('use-haptic', () => ({ useHaptic: () => ({ triggerHaptic: jest.fn() }) }))
jest.mock('@/hooks/useLongPress', () => ({
    useLongPress: () => ({ isLongPressed: false, pressProgress: 0, handlers: {} }),
}))

const actionRequired = (overrides: Partial<UseIdentityVerificationResult>) => {
    mockIdentity = {
        status: 'action_required',
        identity: { status: 'action_required', rejectLabels: ['FORGERY'] },
        isRegionRestricted: false,
        isTerminalFailure: false,
        isEmailCollision: false,
        ...overrides,
    }
    render(<KycStatusDrawer isOpen onClose={jest.fn()} />)
}

describe('KycStatusDrawer — action_required', () => {
    it('a FINAL rejection shows the failed view with support, not "Resubmit"', () => {
        actionRequired({ isTerminalFailure: true })
        expect(screen.getByTestId('status-failed')).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Contact support' })).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: /re-submit|retry/i })).not.toBeInTheDocument()
    })

    it('an email collision shows its way out, not "Resubmit"', () => {
        actionRequired({
            identity: { status: 'action_required', rejectLabels: ['DUPLICATE_EMAIL'] },
            isEmailCollision: true,
        })
        expect(
            screen.getByText(/If you deleted it, can't sign in or don't recognize it, contact support/i)
        ).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Contact support' })).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: /re-submit/i })).not.toBeInTheDocument()
    })

    // TASK-24046: support has to find both accounts, so the message names the case
    it('an email collision opens support with a message naming the duplicate account', () => {
        actionRequired({
            identity: { status: 'action_required', rejectLabels: ['DUPLICATE_EMAIL'] },
            isEmailCollision: true,
        })
        fireEvent.click(screen.getByRole('button', { name: 'Contact support' }))
        expect(mockOpenSupportWithMessage).toHaveBeenCalledWith(
            expect.stringMatching(/linked to another Peanut account[\s\S]*reason: duplicate_account/)
        )
    })

    it('a retryable rejection keeps Resubmit', () => {
        actionRequired({ identity: { status: 'action_required', rejectLabels: ['BAD_PROOF_OF_IDENTITY'] } })
        expect(screen.getByRole('button', { name: /re-submit verification/i })).toBeInTheDocument()
    })
})

// TASK-24046: an identity imported from Bridge, never reviewed by Peanut, whose ID
// Bridge rejected. It must not read verified, and must not offer a retry.
describe('KycStatusDrawer — a rejected imported identity', () => {
    it('names the cause, offers no retry, and opens support on its case', () => {
        mockIdentity = {
            status: 'failed',
            identity: {
                status: 'failed',
                canRetry: false,
                actionMessage: "Our banking partner couldn't verify the ID from your earlier verification.",
                reason: {
                    code: 'imported_identity_rejected',
                    userMessage: "Our banking partner couldn't verify the ID from your earlier verification.",
                    details: 'Bridge asks: government_id_verification_failed',
                },
            },
            isRegionRestricted: false,
            isTerminalFailure: true,
            isEmailCollision: false,
        }
        render(<KycStatusDrawer isOpen onClose={jest.fn()} />)

        expect(screen.getByTestId('status-failed')).toBeInTheDocument()
        expect(screen.getByText(/needs? a current government ID/)).toBeInTheDocument()
        expect(screen.queryByText(/cannot be retried/)).not.toBeInTheDocument()
        expect(screen.queryByRole('button', { name: /retry/i })).not.toBeInTheDocument()

        fireEvent.click(screen.getByRole('button', { name: 'Contact support' }))
        expect(mockOpenSupportWithMessage).toHaveBeenCalledWith(
            expect.stringMatching(/reason: imported_identity_rejected[\s\S]*Bridge asks/)
        )
        expect(mockInitiateKyc).not.toHaveBeenCalled()
        expect(mockRestartIdentity).not.toHaveBeenCalled()
    })
})

// TASK-25133 item 8: a final rejection reads the one rule, so the drawer says what every other screen says.
describe('KycStatusDrawer — a final rejection', () => {
    const failed = (identity: Partial<UseIdentityVerificationResult['identity']>) => {
        mockIdentity = {
            status: 'failed',
            identity: { status: 'failed', canRetry: false, rejectType: 'FINAL', ...identity },
            isRegionRestricted: false,
            isTerminalFailure: true,
            isEmailCollision: false,
        }
        render(<KycStatusDrawer isOpen onClose={jest.fn()} />)
    }

    it('a duplicate filed under regulations too says the duplicate message and prefills that case', () => {
        failed({
            rejectLabels: ['DUPLICATE', 'REGULATIONS_VIOLATIONS'],
            reason: { code: 'duplicate_account', userMessage: 'On another account.' },
            actionMessage: 'On another account.',
        })
        expect(
            screen.getByText(
                'This ID is on another Peanut account, and each person can have one. Log in there. If you deleted that account or lost access, message support.'
            )
        ).toBeInTheDocument()
        expect(screen.getByTestId('status-failed')).toHaveTextContent('Duplicate account')
        expect(screen.queryByText(/regulatory|can’t verify you/i)).toBeNull()
        // the badge names the duplicate, so no Reason row repeats it or says the generic line
        expect(screen.getAllByText('Duplicate account')).toHaveLength(1)
        expect(screen.queryByText('Reason')).toBeNull()
        expect(screen.queryByText("We couldn't verify your identity. Please contact support.")).toBeNull()
        fireEvent.click(screen.getByRole('button', { name: 'Contact support' }))
        expect(mockOpenSupportWithMessage).toHaveBeenCalledWith(
            expect.stringMatching(/documents are already on another Peanut account[\s\S]*reason: duplicate_account/)
        )
    })

    it('the regulations label alone keeps its message', () => {
        failed({ rejectLabels: ['REGULATIONS_VIOLATIONS'], actionMessage: 'Not approved.' })
        expect(screen.getByText(/We can’t verify you for Peanut right now/)).toBeInTheDocument()
        expect(screen.getByText('Reason')).toBeInTheDocument()
        expect(screen.getByText("We couldn't verify your identity. Please contact support.")).toBeInTheDocument()
        expect(screen.getByTestId('status-failed')).toBeEmptyDOMElement()
    })
})

// api#1776: an approval with no identity document on file reads action_required.
// The start route answers "already approved" for it and opens nothing, so the
// button must restart the identity check.
describe('KycStatusDrawer — the button follows the API', () => {
    const awaitingDocument = {
        status: 'action_required' as const,
        actionMessage: 'We need an identity document and a selfie to complete your verification.',
    }

    beforeEach(() => {
        mockInitiateKyc.mockClear()
        mockRestartIdentity.mockClear()
    })

    it('restarts the identity check when the approval has no identity document', () => {
        actionRequired({ identity: awaitingDocument, needsDocumentRestart: true })
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
        expect(mockRestartIdentity).toHaveBeenCalledWith()
        expect(mockInitiateKyc).not.toHaveBeenCalled()
    })

    it('starts the identity check as before for every other user', () => {
        actionRequired({ identity: awaitingDocument, needsDocumentRestart: false })
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
        expect(mockInitiateKyc).toHaveBeenCalledWith()
        expect(mockRestartIdentity).not.toHaveBeenCalled()
    })
})

describe('KycStatusDrawer — processing', () => {
    it('drops the submitted date when the API has no real one', () => {
        mockIdentity = {
            status: 'processing',
            identity: { status: 'processing' },
            isRegionRestricted: false,
            isTerminalFailure: false,
            isEmailCollision: false,
        }
        render(<KycStatusDrawer isOpen onClose={jest.fn()} />)
        expect(screen.queryByText(/not available/i)).not.toBeInTheDocument()
        expect(screen.queryByText('Submitted')).not.toBeInTheDocument()
    })
})

// Kush, add-money slice 1: resuming the check from Home's status drawer is self-started, so its approval ends on
// the verified page (the hook's own test covers which approvals call onIdentityVerified)
describe('KycStatusDrawer — a resumed check ends on the verified page', () => {
    it('closes the drawer and opens /verified on approval', () => {
        const onClose = jest.fn()
        mockIdentity = {
            status: 'action_required',
            identity: { status: 'action_required', rejectLabels: [] },
            isRegionRestricted: false,
            isTerminalFailure: false,
            isEmailCollision: false,
        }
        render(<KycStatusDrawer isOpen onClose={onClose} />)
        mockFlowOptions.onIdentityVerified?.()
        expect(onClose).toHaveBeenCalled()
        expect(mockPush).toHaveBeenCalledWith('/verified')
    })
})
