/** @jest-environment jsdom */
/**
 * Pix's verify screen by where the ID check stands, as the Manteca QR gate offers it (TASK-25514), and a check
 * that ends back on the scan (Release 171 review round 2, finding 3).
 */
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import en from '@/i18n/app/messages/en.json'
import { PixVerifyScreen } from '../components/PixVerifyScreen'

const mockPush = jest.fn()
let mockIdentity: { status: string; notSubmitted?: boolean }
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush, replace: jest.fn() }) }))
jest.mock('@/components/Global/NavHeader', () => ({ __esModule: true, default: () => null }))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: { user: { userId: 'u1' } } }) }))
jest.mock('@/context/ModalsContext', () => ({ useModalsContext: () => ({ openSupportWithMessage: jest.fn() }) }))
jest.mock('@/features/payments/flows/qr-pay/useQrIdentityCheck', () => ({
    useQrIdentityCheck: () => ({ start: jest.fn(), modals: null }),
}))
// a verify-once user: the start opens /verify
jest.mock('@/features/paperwork-verification/usePaperworkVerificationStart', () => ({
    usePaperworkVerificationStart: () => async () => '/verify',
}))
jest.mock('@/hooks/useResidenceRestrictions', () => ({
    useResidenceRestrictions: () => ({ banking: true, card: true }),
}))
jest.mock('@/hooks/useMultiPhaseKycFlow', () => ({ useMultiPhaseKycFlow: () => ({ showWrapper: false }) }))
jest.mock('@/components/Kyc/SumsubKycModals', () => ({ SumsubKycModals: () => null }))
jest.mock('@/components/Kyc/InitiateKycModal', () => ({ InitiateKycModal: () => null }))
jest.mock('@/hooks/useIdentityVerification', () => ({
    useIdentityVerification: () => ({ identity: mockIdentity, isTerminalFailure: false }),
}))

// a scanned Pix QR lives in the pay page's URL
const SCAN = '/pay?qrCode=00020126580014br.gov.bcb.pix&t=1700000000000'
const renderScreen = (onBack = jest.fn()) => {
    renderWithIntl(<PixVerifyScreen title="Pay" onBack={onBack} />)
    return onBack
}

beforeEach(() => {
    jest.clearAllMocks()
    window.sessionStorage.clear()
    window.history.replaceState(null, '', SCAN)
})

it('never started: Verify identity opens /verify, which ends back on the scan', async () => {
    mockIdentity = { status: 'not_started' }
    renderScreen()
    fireEvent.click(screen.getByRole('button', { name: en.pix.setup.verifyCta }))
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith(`/verify?returnTo=${encodeURIComponent(SCAN)}`))
    expect(window.sessionStorage.getItem('peanut:verify-source-pending')).toBe('unlock_payments')
})

it('started, scan not sent: Continue picks the check up, and it ends back on the scan', async () => {
    mockIdentity = { status: 'action_required', notSubmitted: true }
    renderScreen()
    expect(screen.queryByRole('button', { name: en.pix.setup.verifyCta })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: en.common.continue }))
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith(`/verify?returnTo=${encodeURIComponent(SCAN)}`))
})

it('sent, in review: says so, and never sends the user to verify again', () => {
    mockIdentity = { status: 'processing' }
    const onBack = renderScreen()
    expect(screen.getByText(en.home.gettingStarted.documentsInReview)).toBeInTheDocument()
    expect(screen.getByText(en.kyc.processingStatusValue)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: en.pix.setup.verifyCta })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: en.common.gotIt }))
    expect(onBack).toHaveBeenCalled()
    expect(mockPush).not.toHaveBeenCalled()
})
