/**
 * The legacy start sends a user whose banking is closed and whose card is open to /card. Started from the card
 * page itself (the card hold's "Verify identity", the card's add-money drawer), that push opened nothing
 * (TASK-24764, Chip on ui#4514). There it restarts the document when one is due, and otherwise opens support.
 */
import { act, renderHook } from '@testing-library/react'
import type { useMultiPhaseKycFlow } from '@/hooks/useMultiPhaseKycFlow'
import type { VerifySource } from '../verifySource'
import { useIdentityCheckStart } from '../useIdentityCheckStart'

const mockPush = jest.fn()
const mockOpenSupport = jest.fn()
let mockNeedsDocumentRestart = false
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush, replace: jest.fn() }) }))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: { user: { userId: 'u1' } } }) }))
jest.mock('@/context/ModalsContext', () => ({ useModalsContext: () => ({ openSupportWithMessage: mockOpenSupport }) }))
jest.mock('@/features/payments/flows/qr-pay/useQrIdentityCheck', () => ({
    useQrIdentityCheck: () => ({ start: jest.fn(), modals: null }),
}))
// a legacy identity: no Smart Paperwork path
jest.mock('@/features/paperwork-verification/usePaperworkVerificationStart', () => ({
    usePaperworkVerificationStart: () => async () => null,
}))
jest.mock('@/hooks/useResidenceRestrictions', () => ({
    useResidenceRestrictions: () => ({ banking: true, card: false }),
}))
jest.mock('@/hooks/useIdentityVerification', () => ({
    useIdentityVerification: () => ({ needsDocumentRestart: mockNeedsDocumentRestart }),
}))
jest.mock('@/components/Kyc/InitiateKycModal', () => ({ InitiateKycModal: () => null }))

const handleInitiateKyc = jest.fn()
const handleRestartIdentity = jest.fn()
const kycFlow = { showWrapper: false, handleInitiateKyc, handleRestartIdentity } as unknown as ReturnType<
    typeof useMultiPhaseKycFlow
>

async function startFrom(source: VerifySource) {
    const { result } = renderHook(() => useIdentityCheckStart(kycFlow, { source }))
    await act(() => result.current.start())
}

beforeEach(() => {
    jest.clearAllMocks()
    mockNeedsDocumentRestart = false
})

it('on the card page, restarts the document when one is due instead of reopening /card', async () => {
    mockNeedsDocumentRestart = true
    await startFrom('card')
    expect(handleRestartIdentity).toHaveBeenCalledTimes(1)
    expect(mockPush).not.toHaveBeenCalled()
    expect(mockOpenSupport).not.toHaveBeenCalled()
})

it('on the card page, opens support when no step opens there', async () => {
    await startFrom('card')
    expect(mockOpenSupport).toHaveBeenCalledTimes(1)
    expect(mockPush).not.toHaveBeenCalled()
    expect(handleRestartIdentity).not.toHaveBeenCalled()
    expect(handleInitiateKyc).not.toHaveBeenCalled()
})

it('anywhere else, the card stays the door', async () => {
    await startFrom('home')
    expect(mockPush).toHaveBeenCalledWith('/card')
    expect(mockOpenSupport).not.toHaveBeenCalled()
})
