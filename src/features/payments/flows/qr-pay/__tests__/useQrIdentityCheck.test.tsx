import { featureReport } from '@/test-utils/featureReport.fixture'
import type { NextAction } from '@/types/capabilities'
import { act } from '@testing-library/react'
import { renderHookWithIntl as renderHook } from '@/test-utils/intl'
import { activateKycFeature } from '@/app/actions/kyc-feature-activation'
import { useQrIdentityCheck } from '../useQrIdentityCheck'

const mockPush = jest.fn()
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }) }))
jest.mock('@/app/actions/kyc-feature-activation', () => ({ activateKycFeature: jest.fn() }))
jest.mock('@/components/Kyc/KycDegradedModal', () => ({ KycDegradedModal: () => null }))
jest.mock('@/components/Kyc/modals/KycRegionRestrictedModal', () => ({ KycRegionRestrictedModal: () => null }))
const mockToastError = jest.fn()
jest.mock('@/components/0_Bruddle/Toast', () => ({ useToast: () => ({ error: mockToastError }) }))
const mockFetchUser = jest.fn()
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: { user: { userId: 'u1' } }, fetchUser: mockFetchUser }),
}))
jest.mock('@/hooks/useKycDegraded', () => ({ useKycDegraded: () => false }))
let mockIdentityVerified = false
jest.mock('@/hooks/useVerification', () => ({ useVerification: () => ({ identityVerified: mockIdentityVerified }) }))
let mockNextActions: NextAction[] = []
jest.mock('@/hooks/useCapabilities', () => ({
    useCapabilities: () => ({
        capabilities: {
            features: {
                ...featureReport({
                    rails: [],
                    nextActions: mockNextActions,
                    identity: { status: 'not_started' },
                    residence: null,
                }),
                qr: { state: 'action_required', action: 'verify' },
            },
        },
        railsForProvider: () => [],
        nextActions: mockNextActions,
        isLoading: false,
    }),
}))
jest.mock('@/hooks/useIdentityVerification', () => ({
    useIdentityVerification: () => ({ isRegionRestricted: false, isTerminalFailure: false }),
}))

beforeEach(() => {
    jest.clearAllMocks()
    mockIdentityVerified = false
    mockNextActions = []
    mockFetchUser.mockResolvedValue(null)
})

describe('useQrIdentityCheck', () => {
    it('routes unverified users straight to /verify', async () => {
        const { result } = renderHook(() => useQrIdentityCheck())
        await act(async () => {
            result.current.start()
        })
        expect(mockPush).toHaveBeenCalledWith('/verify')
        expect(activateKycFeature).not.toHaveBeenCalled()
    })

    it('restarts the identity check via /verify?step=id&restart=1 when identity evidence is missing', async () => {
        mockNextActions = [{ key: 'restart-identity', kind: 'restart-identity', purpose: 'identity_missing' }]
        const { result } = renderHook(() => useQrIdentityCheck())
        await act(async () => {
            result.current.start()
        })
        expect(mockPush).toHaveBeenCalledWith('/verify?step=id&restart=1')
        expect(activateKycFeature).not.toHaveBeenCalled()
    })

    it('activates qr feature in place for already-verified users and refreshes user', async () => {
        mockIdentityVerified = true
        jest.mocked(activateKycFeature).mockResolvedValue({ kind: 'report', report: { state: 'setting_up' } } as never)
        const { result } = renderHook(() => useQrIdentityCheck())
        await act(async () => {
            result.current.start()
        })
        expect(activateKycFeature).toHaveBeenCalledWith('qr')
        expect(mockFetchUser).toHaveBeenCalledTimes(1)
        expect(mockPush).not.toHaveBeenCalled()
    })

    it('shows a toast when qr activation fails', async () => {
        mockIdentityVerified = true
        jest.mocked(activateKycFeature).mockResolvedValue({ kind: 'error', message: 'Failed' } as never)
        const { result } = renderHook(() => useQrIdentityCheck())
        await act(async () => {
            result.current.start()
        })
        expect(mockToastError).toHaveBeenCalledTimes(1)
    })
})
