/**
 * A locked row after a final ID rejection (TASK-25133 item 8): its drawer says what every other screen says
 * for that rejection, and support is prefilled by the same rule.
 */
import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import type { IdentityVerification } from '@/types/capabilities'
import { VerificationDrawerHost } from '../components/VerificationDrawerHost'

let mockIdentity: IdentityVerification
const mockOpenSupport = jest.fn()

// the cap-nudge flow reads the limits and the user; it plays no part here
jest.mock('@/features/limits/useCapNudge', () => ({
    useCapNudge: () => ({
        nudge: undefined,
        showsCta: false,
        isStarting: false,
        error: null,
        start: jest.fn(),
        sdk: null,
    }),
}))
jest.mock('@/hooks/useKycDegraded', () => ({ useKycDegraded: () => false }))
jest.mock('@/hooks/useMultiPhaseKycFlow', () => ({ useMultiPhaseKycFlow: () => ({}) }))
jest.mock('@/components/Kyc/SumsubKycModals', () => ({ SumsubKycModals: () => null }))
// the ID check gate has its own suite; after a final refusal it offers nothing
jest.mock('../useIdCheckGate', () => ({ useIdCheckGate: () => ({ gate: null, open: jest.fn(), modals: null }) }))
jest.mock('@/hooks/useCapabilities', () => ({ useCapabilities: () => ({ capabilities: {}, nextActions: [] }) }))
jest.mock('@/hooks/useIdentityVerification', () => ({
    useIdentityVerification: () => ({ isTerminalFailure: true, identity: mockIdentity }),
}))
jest.mock('@/hooks/useVerification', () => ({ useVerification: () => ({ identityVerified: false }) }))
jest.mock('@/features/deposit-accounts/useResidenceIso2s', () => ({ useResidenceIso2s: () => ['DE'] }))
jest.mock('@/features/deposit-accounts/useDepositGateRemediation', () => ({
    useDepositGateRemediation: () => ({ resolveGate: jest.fn(), verifyCorridor: jest.fn(), modals: null }),
}))
const mockDeposit = { isLoading: false, accounts: {}, gates: {} }
jest.mock('@/features/deposit-accounts/useDepositAccounts', () => ({ useDepositAccounts: () => mockDeposit }))
jest.mock('../useAccountsDrawerModel', () => ({
    useAccountsDrawerModel: () => ({ model: null, deposit: mockDeposit }),
}))
jest.mock('../verificationDrawerParams', () => ({
    ...jest.requireActual('../verificationDrawerParams'),
    useVerificationDrawer: () => ({ drawer: 'after-id-check', subject: 'card', open: jest.fn(), close: jest.fn() }),
}))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: { user: { userId: 'user-a' } } }) }))
jest.mock('@/context/ModalsContext', () => ({ useModalsContext: () => ({ openSupportWithMessage: mockOpenSupport }) }))
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }))
jest.mock('@/features/deposit-accounts/components/ClosedRowDrawer', () => ({ ClosedRowDrawer: () => null }))

beforeEach(() => mockOpenSupport.mockClear())

it('a duplicate ID: the duplicate message and support prefilled for it', () => {
    mockIdentity = {
        status: 'failed',
        canRetry: false,
        rejectType: 'FINAL',
        rejectLabels: ['DUPLICATE', 'REGULATIONS_VIOLATIONS'],
        reason: { code: 'duplicate_account', userMessage: 'On another account.' },
    }
    renderWithIntl(<VerificationDrawerHost />)
    expect(
        screen.getByText(
            'This ID is on another Peanut account, and each person can have one. Log in there. If you deleted that account or lost access, message support.'
        )
    ).toBeInTheDocument()
    expect(screen.getByTestId('verification-after-id-drawer')).toHaveTextContent('Duplicate account')
    expect(screen.queryByText(/so this cannot be set up/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Contact support' }))
    expect(mockOpenSupport.mock.calls[0][0]).toContain('my documents are already on another Peanut account')
})

it('any other final rejection keeps the drawer’s own line', () => {
    mockIdentity = { status: 'failed', canRetry: false, rejectLabels: ['FORGERY'] }
    renderWithIntl(<VerificationDrawerHost />)
    expect(screen.getByText('The documents were not accepted, so this cannot be set up.')).toBeInTheDocument()
    expect(screen.queryByText('Duplicate account')).toBeNull()
    expect(screen.getByRole('button', { name: 'Contact support' })).toBeInTheDocument()
})
