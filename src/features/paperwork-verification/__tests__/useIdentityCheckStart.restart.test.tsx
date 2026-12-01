/**
 * An approval with no identity document on file (about 222 Manteca-import users, TASK-23227): the API marks the
 * identity action_required with a restart-identity action, and the start route answers "already approved" and
 * opens nothing. The shared ID-check start must restart the check for them, or every "Continue" loops (R171 Neon
 * review). Every entry point that starts the check goes through this one hook.
 */
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ReactNode } from 'react'
import type { useMultiPhaseKycFlow } from '@/hooks/useMultiPhaseKycFlow'
import { useIdentityCheckStart } from '../useIdentityCheckStart'

let mockNeedsDocumentRestart = false
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn() }) }))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: { user: { userId: 'u1' } } }) }))
jest.mock('@/context/ModalsContext', () => ({ useModalsContext: () => ({ openSupportWithMessage: jest.fn() }) }))
jest.mock('@/features/payments/flows/qr-pay/useQrIdentityCheck', () => ({
    useQrIdentityCheck: () => ({ start: jest.fn(), modals: null }),
}))
// outside the paperwork rollout: the start modal opens
jest.mock('@/features/paperwork-verification/usePaperworkVerificationStart', () => ({
    usePaperworkVerificationStart: () => async () => null,
}))
jest.mock('@/hooks/useResidenceRestrictions', () => ({
    useResidenceRestrictions: () => ({ banking: false, card: false }),
}))
jest.mock('@/hooks/useIdentityVerification', () => ({
    useIdentityVerification: () => ({ needsDocumentRestart: mockNeedsDocumentRestart }),
}))
jest.mock('@/components/Kyc/InitiateKycModal', () => ({
    InitiateKycModal: ({ visible, onVerify }: { visible: boolean; onVerify: () => void }) =>
        visible ? <button onClick={onVerify}>Continue</button> : null,
}))

const handleInitiateKyc = jest.fn()
const handleRestartIdentity = jest.fn()
const kycFlow = { showWrapper: false, handleInitiateKyc, handleRestartIdentity } as unknown as ReturnType<
    typeof useMultiPhaseKycFlow
>

async function tapContinue() {
    const { result } = renderHook(() => useIdentityCheckStart(kycFlow))
    await act(() => result.current.start())
    render(<>{result.current.modals as ReactNode}</>)
    fireEvent.click(screen.getByText('Continue'))
}

beforeEach(() => {
    jest.clearAllMocks()
    mockNeedsDocumentRestart = false
})

it('restarts the check for an approval with no identity document', async () => {
    mockNeedsDocumentRestart = true
    await tapContinue()
    expect(handleRestartIdentity).toHaveBeenCalledTimes(1)
    expect(handleInitiateKyc).not.toHaveBeenCalled()
})

it('starts the check for everyone else', async () => {
    await tapContinue()
    expect(handleInitiateKyc).toHaveBeenCalledTimes(1)
    expect(handleRestartIdentity).not.toHaveBeenCalled()
})

// The entry points the review named. A new start written inline would skip the restart again.
it.each([
    ['Settings → Verification ID check card', 'features/verification/components/VerificationIdCheck.tsx'],
    ['AfterIdCheckDrawer, through useIdCheckGate', 'features/verification/components/VerificationDrawerHost.tsx'],
    ['PixVerifyScreen, through useIdCheckGate', 'features/pix/components/PixVerifyScreen.tsx'],
    ['Add money’s DrawerIdentityCheck', 'features/add-money/drawer/DrawerIdentityCheck.tsx'],
    ['the gate hook itself', 'features/verification/useIdCheckGate.tsx'],
])('%s starts the check through the shared hook', (_name, path) => {
    const source = readFileSync(join(__dirname, '..', '..', '..', path), 'utf8')
    const usesSharedStart = /\buseIdentityCheckStart\(/.test(source) || /\buseIdCheckGate\(/.test(source)
    expect(usesSharedStart).toBe(true)
    expect(source).not.toMatch(/\.handleInitiateKyc\(\)/)
})
