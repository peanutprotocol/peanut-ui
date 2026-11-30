/**
 * A link out of a verification drawer. The drawer lives in the URL, so closing it is a URL write. A write
 * that lands after `router.push` has started makes Next drop the navigation (TASK-24960): the tap then
 * closed the drawer and went nowhere. The push waits for the write.
 */
import { act, fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import { VerificationDrawerHost } from '../components/VerificationDrawerHost'

let resolveClose: () => void
const mockClose = jest.fn(() => new Promise<void>((resolve) => (resolveClose = resolve)))
const mockPush = jest.fn()

jest.mock('@/hooks/useKycDegraded', () => ({ useKycDegraded: () => false }))
jest.mock('@/hooks/useCapabilities', () => ({ useCapabilities: () => ({ capabilities: {}, nextActions: [] }) }))
jest.mock('@/hooks/useIdentityVerification', () => ({
    useIdentityVerification: () => ({ isTerminalFailure: false, identity: {} }),
}))
jest.mock('@/hooks/useVerification', () => ({ useVerification: () => ({ identityVerified: true }) }))
jest.mock('@/features/deposit-accounts/useResidenceIso2s', () => ({ useResidenceIso2s: () => ['AR'] }))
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
    useVerificationDrawer: () => ({ drawer: 'crypto', subject: null, open: jest.fn(), close: mockClose }),
}))
jest.mock('@/context/ModalsContext', () => ({ useModalsContext: () => ({ openSupportWithMessage: jest.fn() }) }))
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }) }))
// the closed-row drawer reads half the app and plays no part here
jest.mock('@/features/deposit-accounts/components/ClosedRowDrawer', () => ({ ClosedRowDrawer: () => null }))

describe('a link out of a verification drawer', () => {
    it('navigates only after the drawer has left the URL', async () => {
        renderWithIntl(<VerificationDrawerHost />)
        fireEvent.click(screen.getByRole('button', { name: 'Deposit crypto' }))
        expect(mockClose).toHaveBeenCalledTimes(1)
        expect(mockPush).not.toHaveBeenCalled()

        await act(async () => resolveClose())
        expect(mockPush).toHaveBeenCalledWith('/add-money/crypto')
    })
})
