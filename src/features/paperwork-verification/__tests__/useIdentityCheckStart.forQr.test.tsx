/**
 * The QR payments row starts the ID check for QR payments. Where bank and card are both closed (the UK, China),
 * the API refuses a first check unless the QR start asked for it (api#2653). Everyone else keeps the general
 * start, whose check covers bank and card too.
 */
import { act, renderHook } from '@testing-library/react'
import type { useMultiPhaseKycFlow } from '@/hooks/useMultiPhaseKycFlow'
import { useIdentityCheckStart } from '../useIdentityCheckStart'

const mockPush = jest.fn()
const mockQrStart = jest.fn()
let mockRestrictions = { banking: false, card: false }
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush, replace: jest.fn() }) }))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: { user: { userId: 'u1' } } }) }))
jest.mock('@/context/ModalsContext', () => ({ useModalsContext: () => ({ openSupportWithMessage: jest.fn() }) }))
jest.mock('@/features/payments/flows/qr-pay/useQrIdentityCheck', () => ({
    useQrIdentityCheck: () => ({ start: mockQrStart, modals: null }),
}))
jest.mock('@/features/paperwork-verification/usePaperworkVerificationStart', () => ({
    usePaperworkVerificationStart: () => async () => '/verify',
}))
jest.mock('@/hooks/useResidenceRestrictions', () => ({ useResidenceRestrictions: () => mockRestrictions }))
jest.mock('@/hooks/useIdentityVerification', () => ({
    useIdentityVerification: () => ({ needsDocumentRestart: false }),
}))
jest.mock('@/components/Kyc/InitiateKycModal', () => ({ InitiateKycModal: () => null }))

const kycFlow = { showWrapper: false } as unknown as ReturnType<typeof useMultiPhaseKycFlow>

async function startForQr(restrictions: typeof mockRestrictions) {
    mockRestrictions = restrictions
    const { result } = renderHook(() => useIdentityCheckStart(kycFlow, { source: 'unlock_payments' }))
    await act(async () => result.current.startForQr())
}

beforeEach(() => jest.clearAllMocks())

it('bank and card closed: starts the QR check, never the general one the API refuses', async () => {
    await startForQr({ banking: true, card: true })
    expect(mockQrStart).toHaveBeenCalledTimes(1)
    expect(mockPush).not.toHaveBeenCalled()
})

it.each([
    { banking: false, card: false },
    { banking: true, card: false },
    { banking: false, card: true },
])('%p: keeps the general start', async (restrictions) => {
    await startForQr(restrictions)
    expect(mockPush).toHaveBeenCalledWith('/verify')
    expect(mockQrStart).not.toHaveBeenCalled()
})
