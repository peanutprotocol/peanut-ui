/**
 * An approval with no identity document on file routes straight to
 * `/verify?step=id&restart=1` via the shared ID-check start hook.
 */
import { act, renderHook } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { useIdentityCheckStart } from '../useIdentityCheckStart'

const mockPush = jest.fn()
let mockNeedsDocumentRestart = false
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush, replace: jest.fn() }) }))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: { user: { userId: 'u1' } } }) }))
jest.mock('@/features/paperwork-verification/usePaperworkVerificationStart', () => ({
    usePaperworkVerificationStart: () => async () => '/verify',
}))
jest.mock('@/hooks/useKycDegraded', () => ({ useKycDegraded: () => false }))
jest.mock('@/hooks/useIdentityVerification', () => ({
    useIdentityVerification: () => ({ needsDocumentRestart: mockNeedsDocumentRestart, isRegionRestricted: false }),
}))
jest.mock('@/components/Kyc/KycDegradedModal', () => ({ KycDegradedModal: () => null }))
jest.mock('@/components/Kyc/modals/KycRegionRestrictedModal', () => ({ KycRegionRestrictedModal: () => null }))

beforeEach(() => {
    jest.clearAllMocks()
    mockNeedsDocumentRestart = false
})

it('restarts the check via /verify?step=id&restart=1 for an approval with no identity document', async () => {
    mockNeedsDocumentRestart = true
    const { result } = renderHook(() => useIdentityCheckStart())
    await act(() => result.current.start())
    expect(mockPush).toHaveBeenCalledWith('/verify?step=id&restart=1')
})

it('starts /verify for everyone else', async () => {
    const { result } = renderHook(() => useIdentityCheckStart())
    await act(() => result.current.start())
    expect(mockPush).toHaveBeenCalledWith('/verify')
})

it.each([
    ['Settings → Verification ID check card', 'features/verification/components/VerificationIdCheck.tsx'],
    ['AfterIdCheckDrawer, through useIdCheckGate', 'features/verification/components/VerificationDrawerHost.tsx'],
    ['PixVerifyScreen, through useIdCheckGate', 'features/pix/components/PixVerifyScreen.tsx'],
    ['Add money’s DrawerIdentityCheck', 'features/add-money/drawer/DrawerIdentityCheck.tsx'],
    ['the gate hook itself', 'features/verification/useIdCheckGate.tsx'],
])('%s starts the check through the shared hook without legacy initiation', (_name, path) => {
    const source = readFileSync(join(__dirname, '..', '..', '..', path), 'utf8')
    const usesSharedStart = /\buseIdentityCheckStart\(/.test(source) || /\buseIdCheckGate\(/.test(source)
    expect(usesSharedStart).toBe(true)
    expect(source).not.toMatch(/\.handleInitiateKyc\(\)/)
})
