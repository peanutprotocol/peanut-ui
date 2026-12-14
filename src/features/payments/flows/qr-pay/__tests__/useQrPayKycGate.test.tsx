import { featureReport } from '@/test-utils/featureReport.fixture'
import type { FeatureReportEntry, NextAction } from '@/types/capabilities'
import { QrKycState } from '@/constants/kyc.consts'
import { act } from '@testing-library/react'
import { renderHookWithIntl as renderHook } from '@/test-utils/intl'
import { activateKycFeature } from '@/app/actions/kyc-feature-activation'
import { useQrPayKycGate } from '../useQrPayKycGate'

const mockPush = jest.fn()
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }) }))
jest.mock('@/app/actions/kyc-feature-activation', () => ({ activateKycFeature: jest.fn() }))

const mockFlow = {
    handleRestartIdentity: jest.fn(),
    handleFixableRejection: jest.fn(),
    completeFlow: jest.fn(),
    showWrapper: false,
    isModalOpen: false,
    error: null as string | null,
    isLoading: false,
}
jest.mock('@/hooks/useSumsubKycFlow', () => ({ useSumsubKycFlow: () => mockFlow }))
const mockToastError = jest.fn()
jest.mock('@/components/0_Bruddle/Toast', () => ({ useToast: () => ({ error: mockToastError }) }))
const mockFetchUser = jest.fn()
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: { user: { userId: 'u1' } }, fetchUser: mockFetchUser }),
}))
let mockIdentityVerified = false
jest.mock('@/hooks/useVerification', () => ({ useVerification: () => ({ identityVerified: mockIdentityVerified }) }))
let mockNextActions: NextAction[] = []
let mockQrEntry: FeatureReportEntry = { state: 'action_required', action: 'verify' }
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
                qr: mockQrEntry,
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
    mockQrEntry = { state: 'action_required', action: 'verify' }
    mockFetchUser.mockResolvedValue(null)
    mockFlow.showWrapper = false
    mockFlow.isModalOpen = false
    mockFlow.error = null
    window.history.replaceState(null, '', '/qr-pay')
})

describe('useQrPayKycGate — startVerification', () => {
    it('blocks and releases payment from the QR report, independently of identity approval', () => {
        mockQrEntry = { state: 'refused', reason: 'country_not_supported', message: 'QR is unavailable' }
        const { result, rerender } = renderHook(() => useQrPayKycGate())
        expect(result.current).toMatchObject({
            kycGateState: QrKycState.PROVIDER_REJECTION_BLOCKED,
            qrKycUserMessage: 'QR is unavailable',
            shouldBlockPay: true,
        })
        mockQrEntry = { state: 'setting_up' }
        rerender()
        expect(result.current.kycGateState).toBe(QrKycState.IDENTITY_VERIFICATION_IN_PROGRESS)
        expect(result.current.shouldBlockPay).toBe(true)
        expect(mockFlow.completeFlow).not.toHaveBeenCalled()
        mockQrEntry = { state: 'on' }
        mockFlow.isModalOpen = true
        rerender()
        expect(result.current.kycGateState).toBe(QrKycState.PROCEED_TO_PAY)
        expect(result.current.shouldBlockPay).toBe(false)
        expect(mockFlow.completeFlow).toHaveBeenCalledTimes(1)
    })

    it('routes unverified users to /verify with returnTo', async () => {
        const { result } = renderHook(() => useQrPayKycGate())
        await act(async () => {
            result.current.startVerification()
        })
        expect(mockPush).toHaveBeenCalledWith(expect.stringMatching(/^\/verify(\?|$)/))
        expect(activateKycFeature).not.toHaveBeenCalled()
    })

    it('activates qr feature in place for already-verified users and routes refusal inline without toast', async () => {
        mockIdentityVerified = true
        jest.mocked(activateKycFeature).mockResolvedValue({ kind: 'report', report: { state: 'refused' } } as never)
        const { result } = renderHook(() => useQrPayKycGate())
        await act(async () => {
            result.current.startVerification()
        })
        expect(activateKycFeature).toHaveBeenCalledWith('qr')
        expect(result.current.isQrUnlockRefused).toBe(true)
        expect(mockToastError).not.toHaveBeenCalled()
    })

    it('restarts the identity check via /verify?step=id&restart=1 when identity evidence is missing', async () => {
        mockNextActions = [{ key: 'restart-identity', kind: 'restart-identity', purpose: 'identity_missing' }]
        const { result } = renderHook(() => useQrPayKycGate())
        expect(result.current.needsIdentityRestart).toBe(true)
        await act(async () => {
            result.current.startVerification()
        })
        expect(mockPush).toHaveBeenCalledWith('/verify?step=id&restart=1')
    })

    it('a failed start is a toast, not a tap that does nothing', () => {
        const { rerender } = renderHook(() => useQrPayKycGate())
        mockFlow.error = 'Could not restart verification. Please try again.'
        rerender()
        expect(mockToastError).toHaveBeenCalledWith('Could not restart verification. Please try again.')
    })
})
