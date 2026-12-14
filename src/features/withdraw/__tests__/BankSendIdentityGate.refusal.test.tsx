/**
 * Send to a bank behind a final ID rejection (TASK-25133 item 8): the gate's failed view reads the one
 * rejection rule, so a duplicate is titled and explained as on every other screen.
 */
import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import type { IdentityVerification } from '@/types/capabilities'
import { BankSendIdentityGate } from '../BankSendIdentityGate'

let mockIdentity: IdentityVerification
const mockOpenSupport = jest.fn()
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }), usePathname: () => '/withdraw' }))
jest.mock('@/hooks/useSendFlowOrigin', () => ({ useSendFlowOrigin: () => ({ isBankFromSend: true }) }))
jest.mock('@/hooks/useSafeBack', () => ({ useSafeBack: () => jest.fn() }))
jest.mock('@/hooks/useKycDegraded', () => ({ useKycDegraded: () => false }))
jest.mock('@/features/paperwork-verification/usePaperworkVerificationStart', () => ({
    usePaperworkVerificationStart: () => async () => '/verify',
}))
jest.mock('@/hooks/useVerification', () => ({ useVerification: () => ({ identityVerified: false }) }))
jest.mock('@/hooks/useIdentityVerification', () => ({
    useIdentityVerification: () => ({
        identity: mockIdentity,
        status: 'failed',
        isRegionRestricted: false,
        isTerminalFailure: true,
        isEmailCollision: false,
        needsDocumentRestart: false,
    }),
}))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: { user: { userId: 'user-a' } }, logoutUser: jest.fn(), fetchUser: jest.fn() }),
}))
jest.mock('@/context/ModalsContext', () => ({
    useModalsContext: () => ({ setIsSupportModalOpen: jest.fn(), openSupportWithMessage: mockOpenSupport }),
    useModalsContextOptional: () => undefined,
}))
jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))

beforeEach(() => mockOpenSupport.mockClear())

it('a final duplicate: "Duplicate account", the duplicate message and support prefilled for it', () => {
    mockIdentity = {
        status: 'failed',
        canRetry: false,
        rejectType: 'FINAL',
        rejectLabels: ['DUPLICATE', 'REGULATIONS_VIOLATIONS'],
        reason: { code: 'duplicate_account', userMessage: 'On another account.' },
    }
    renderWithIntl(<BankSendIdentityGate>bank send</BankSendIdentityGate>)
    expect(screen.getByText('Duplicate account')).toBeInTheDocument()
    expect(
        screen.getByText(
            'This ID is on another Peanut account, and each person can have one. Log in there. If you lost access, message support.'
        )
    ).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Contact support' }))
    expect(mockOpenSupport.mock.calls[0][0]).toContain('my documents are already on another Peanut account')
})

it('any other final rejection keeps the generic review line', () => {
    mockIdentity = { status: 'failed', canRetry: false, rejectLabels: ['FORGERY'] }
    renderWithIntl(<BankSendIdentityGate>bank send</BankSendIdentityGate>)
    expect(
        screen.getByText('Your account must be reviewed before you can verify again. Your funds stay in your account.')
    ).toBeInTheDocument()
    expect(screen.queryByText('Duplicate account')).toBeNull()
})
