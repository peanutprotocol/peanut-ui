/**
 * A step from a verification drawer. During a verification outage (`useKycDegraded`) the deleted Money
 * settings screen showed the outage instead of starting a step; the drawers keep that rule, because the
 * proof-of-address step opens the provider's flow with no start modal in front of it. A step that is a new
 * ID document starts the identity restart, whatever the corridor's gate reads.
 */
import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import messages from '@/i18n/app/messages/en.json'
import { RESIDENCE_ADDRESS_ACTION_KEY } from '@/constants/kyc.consts'
import type { FeatureReport, NextAction } from '@/types/capabilities'
import { VerificationDrawerHost } from '../components/VerificationDrawerHost'

let mockDegraded = false
let mockSubject = 'USD'
let mockReport: FeatureReport
let mockNextActions: NextAction[] = []
const mockResolveGate = jest.fn()
const mockVerifyCorridor = jest.fn()
const mockClose = jest.fn()
const usdGate = { kind: 'fixable-rejection', actionKey: RESIDENCE_ADDRESS_ACTION_KEY }
// the Pix route reads a new-ID request as an enrolment
const pixGate = { kind: 'needs-enrollment' }
const restart: NextAction = { key: 'restart-identity', kind: 'restart-identity', purpose: 'identity_tax_id_missing' }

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
jest.mock('@/hooks/useMultiPhaseKycFlow', () => ({ useMultiPhaseKycFlow: () => ({}) }))
jest.mock('@/components/Kyc/SumsubKycModals', () => ({ SumsubKycModals: () => null }))
jest.mock('../useIdCheckGate', () => ({ useIdCheckGate: () => ({ gate: null, open: jest.fn(), modals: null }) }))
jest.mock('@/hooks/useKycDegraded', () => ({ useKycDegraded: () => mockDegraded }))
jest.mock('@/hooks/useCapabilities', () => ({
    useCapabilities: () => ({ capabilities: { features: mockReport }, nextActions: mockNextActions }),
}))
jest.mock('@/hooks/useIdentityVerification', () => ({
    useIdentityVerification: () => ({ isTerminalFailure: false, identity: {} }),
}))
jest.mock('@/hooks/useVerification', () => ({ useVerification: () => ({ identityVerified: true }) }))
jest.mock('@/features/deposit-accounts/useResidenceIso2s', () => ({ useResidenceIso2s: () => ['BR'] }))
jest.mock('@/features/deposit-accounts/useDepositGateRemediation', () => ({
    useDepositGateRemediation: () => ({
        resolveGate: mockResolveGate,
        verifyCorridor: mockVerifyCorridor,
        modals: null,
    }),
}))
const mockDeposit = { isLoading: false, accounts: {}, gates: { ACH_US: usdGate, PIX_BR: pixGate } }
jest.mock('@/features/deposit-accounts/useDepositAccounts', () => ({ useDepositAccounts: () => mockDeposit }))
jest.mock('../useAccountsDrawerModel', () => ({
    useAccountsDrawerModel: () => ({ model: null, deposit: mockDeposit }),
}))
jest.mock('../verificationDrawerParams', () => ({
    ...jest.requireActual('../verificationDrawerParams'),
    useVerificationDrawer: () => ({ drawer: 'account', subject: mockSubject, open: jest.fn(), close: mockClose }),
}))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: null }) }))
jest.mock('@/context/ModalsContext', () => ({ useModalsContext: () => ({ openSupportWithMessage: jest.fn() }) }))
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }))
// the closed-row drawer reads half the app; only whether it opens, and with which reason, matters here
jest.mock('@/features/deposit-accounts/components/ClosedRowDrawer', () => ({
    ClosedRowDrawer: ({ closed }: { closed: { kind: string } | null }) =>
        closed ? <div data-testid="closed-row-drawer">{closed.kind}</div> : null,
}))
jest.mock('@/components/Provider/ProviderRow', () => ({ ProviderRow: () => null }))

beforeEach(() => {
    mockDegraded = false
    mockSubject = 'USD'
    mockNextActions = []
    mockReport = {
        qr: { state: 'on' },
        card: { state: 'ready' },
        local: { state: 'ready', accounts: {} },
        bank: {
            state: 'action_required',
            accounts: { USD: { state: 'action_required', action: RESIDENCE_ADDRESS_ACTION_KEY } },
        },
    }
    mockResolveGate.mockReset()
    mockVerifyCorridor.mockReset()
    mockClose.mockReset()
})

describe('a step from the one-account drawer', () => {
    it('starts the proof-of-address step', () => {
        renderWithIntl(<VerificationDrawerHost />)
        fireEvent.click(screen.getByRole('button', { name: 'Add a proof of address' }))
        expect(mockResolveGate).toHaveBeenCalledWith(usdGate, 'ACH_US')
        expect(screen.queryByTestId('closed-row-drawer')).not.toBeInTheDocument()
    })

    it('during a verification outage, says verification is down and starts nothing', () => {
        mockDegraded = true
        renderWithIntl(<VerificationDrawerHost />)
        fireEvent.click(screen.getByRole('button', { name: 'Add a proof of address' }))
        expect(mockResolveGate).not.toHaveBeenCalled()
        expect(mockClose).toHaveBeenCalled()
        expect(screen.getByTestId('closed-row-drawer')).toHaveTextContent('verification-down')
    })

    // The Home card "Verify with a different document" is gone (spec 6.1 rule 3); the step stays reachable here
    it('a Pix transfer that needs a new ID document starts the identity restart, not the enrolment', () => {
        mockSubject = 'BRL'
        mockNextActions = [restart]
        mockReport.local.accounts = { BRL: { state: 'action_required', action: restart.key } }
        renderWithIntl(<VerificationDrawerHost />)
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
        expect(mockVerifyCorridor).toHaveBeenCalledWith('PIX_BR', restart)
        expect(mockResolveGate).not.toHaveBeenCalled()
    })
})

describe('an account in review', () => {
    const { bankReviewing, reviewing } = messages.verification.drawers
    const { reviewDeleteNote } = messages.depositAccounts.gate

    it('a bank account says reviews can take days and that deleting the account does not help', () => {
        mockReport.bank = { state: 'setting_up', accounts: { USD: { state: 'setting_up', inReview: true } } }
        renderWithIntl(<VerificationDrawerHost />)
        const drawer = screen.getByTestId('verification-account-drawer')
        expect(drawer).toHaveTextContent(bankReviewing)
        expect(drawer).toHaveTextContent(reviewDeleteNote)
    })

    it.each(['ARS', 'BRL'])('a %s transfer keeps the plain review line', (currency) => {
        mockSubject = currency
        mockReport.local = { state: 'setting_up', accounts: { [currency]: { state: 'setting_up', inReview: true } } }
        renderWithIntl(<VerificationDrawerHost />)
        const drawer = screen.getByTestId('verification-account-drawer')
        expect(drawer).toHaveTextContent(reviewing)
        expect(drawer).not.toHaveTextContent(bankReviewing)
        expect(drawer).not.toHaveTextContent(reviewDeleteNote)
    })
})
