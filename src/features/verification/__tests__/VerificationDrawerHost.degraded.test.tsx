/**
 * A step from a verification drawer during a verification outage (`useKycDegraded`). The deleted Money
 * settings screen showed the outage instead of starting a step; the drawers keep that rule, because the
 * proof-of-address step opens the provider's flow with no start modal in front of it.
 */
import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import { RESIDENCE_ADDRESS_ACTION_KEY } from '@/constants/kyc.consts'
import type { FeatureReport } from '@/types/capabilities'
import { VerificationDrawerHost } from '../components/VerificationDrawerHost'

let mockDegraded = false
const mockResolveGate = jest.fn()
const mockClose = jest.fn()
const usdGate = { kind: 'fixable-rejection', actionKey: RESIDENCE_ADDRESS_ACTION_KEY }
const report: FeatureReport = {
    qr: { state: 'on' },
    card: { state: 'ready' },
    local: { state: 'ready', accounts: {} },
    bank: {
        state: 'action_required',
        accounts: { USD: { state: 'action_required', action: RESIDENCE_ADDRESS_ACTION_KEY } },
    },
}

jest.mock('@/hooks/useKycDegraded', () => ({ useKycDegraded: () => mockDegraded }))
jest.mock('@/hooks/useCapabilities', () => ({ useCapabilities: () => ({ capabilities: { features: report } }) }))
jest.mock('@/hooks/useIdentityVerification', () => ({
    useIdentityVerification: () => ({ isVerified: true, isTerminalFailure: false, identity: {} }),
}))
jest.mock('@/features/deposit-accounts/useResidenceIso2s', () => ({ useResidenceIso2s: () => ['US'] }))
jest.mock('@/features/deposit-accounts/useDepositGateRemediation', () => ({
    useDepositGateRemediation: () => ({ resolveGate: mockResolveGate, modals: null }),
}))
jest.mock('../useAccountsDrawerModel', () => ({
    useAccountsDrawerModel: () => ({
        model: null,
        deposit: { isLoading: false, accounts: {}, gates: { ACH_US: usdGate } },
    }),
}))
jest.mock('../verificationDrawerParams', () => ({
    ...jest.requireActual('../verificationDrawerParams'),
    useVerificationDrawer: () => ({ drawer: 'account', subject: 'USD', open: jest.fn(), close: mockClose }),
}))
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
    mockResolveGate.mockReset()
    mockClose.mockReset()
})

const tapStep = () => fireEvent.click(screen.getByRole('button', { name: 'Add a proof of address' }))

describe('a step from the one-account drawer', () => {
    it('starts the proof-of-address step', () => {
        renderWithIntl(<VerificationDrawerHost />)
        tapStep()
        expect(mockResolveGate).toHaveBeenCalledWith(usdGate, 'ACH_US')
        expect(screen.queryByTestId('closed-row-drawer')).not.toBeInTheDocument()
    })

    it('during a verification outage, says verification is down and starts nothing', () => {
        mockDegraded = true
        renderWithIntl(<VerificationDrawerHost />)
        tapStep()
        expect(mockResolveGate).not.toHaveBeenCalled()
        expect(mockClose).toHaveBeenCalled()
        expect(screen.getByTestId('closed-row-drawer')).toHaveTextContent('verification-down')
    })
})
