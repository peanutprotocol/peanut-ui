import { act, renderHook } from '@testing-library/react'
import { useAccountStep } from '@/features/home/useAccountStep'
import { __resetBridgeTosAcceptedForTests, markBridgeTosAccepted } from '@/hooks/useBridgeTosAccepted'
import type { DepositCorridor } from '@/features/deposit-accounts/types'
import type { FeatureReport, NextAction } from '@/types/capabilities'
import type { GateState } from '@/utils/capability-gate'

let mockGates: Partial<Record<DepositCorridor, GateState>> = {}
let mockFeatures: FeatureReport | undefined
let mockNextActions: NextAction[] = []
const mockResolveGate = jest.fn()
const mockVerifyCorridor = jest.fn()
const mockOpenDrawer = jest.fn()

jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: { user: { userId: 'user-step-1' } } }),
}))
jest.mock('@/features/deposit-accounts/useDepositAccounts', () => ({
    useDepositAccounts: () => ({ gates: mockGates }),
}))
jest.mock('@/features/deposit-accounts/useDepositGateRemediation', () => ({
    useDepositGateRemediation: () => ({
        resolveGate: mockResolveGate,
        verifyCorridor: mockVerifyCorridor,
        modals: null,
    }),
}))
jest.mock('@/hooks/useCapabilities', () => ({
    useCapabilities: () => ({
        capabilities: { features: mockFeatures, nextActions: mockNextActions },
        nextActions: mockNextActions,
    }),
}))
jest.mock('@/features/verification/verificationDrawerParams', () => ({
    useVerificationDrawer: () => ({ open: mockOpenDrawer }),
}))

describe('useAccountStep', () => {
    beforeEach(() => {
        __resetBridgeTosAcceptedForTests()
        mockGates = {}
        mockFeatures = undefined
        mockNextActions = []
        mockResolveGate.mockClear()
        mockVerifyCorridor.mockClear()
        mockOpenDrawer.mockClear()
    })

    it.each<GateState | undefined>([
        { kind: 'loading' },
        { kind: 'waiting-on-provider', userMessage: null },
        { kind: 'pending', userMessage: null },
        { kind: 'ready' },
        undefined,
    ])('falls back to opening the accounts drawer for bank row when gate is %o', (gate) => {
        if (gate) mockGates = { ACH_US: gate }
        const { result } = renderHook(() => useAccountStep(true))
        act(() => result.current.start('USD'))
        expect(mockOpenDrawer).toHaveBeenCalledWith('accounts')
        expect(mockResolveGate).not.toHaveBeenCalled()
    })

    it('falls back to opening the local account drawer for ARS when gate is loading', () => {
        mockGates = { BANK_TRANSFER_AR: { kind: 'loading' } }
        const { result } = renderHook(() => useAccountStep(true))
        act(() => result.current.start('ARS'))
        expect(mockOpenDrawer).toHaveBeenCalledWith('account', 'ARS')
        expect(mockResolveGate).not.toHaveBeenCalled()
    })

    it('still delegates actionable gates (fixable-rejection) to resolveGate', () => {
        const fixable: GateState = {
            kind: 'fixable-rejection',
            userMessage: null,
            actionKey: 'sumsub:proof_of_address',
        }
        mockGates = { SEPA_EU: fixable }
        const { result } = renderHook(() => useAccountStep(true))
        act(() => result.current.start('EUR'))
        expect(mockResolveGate).toHaveBeenCalledWith(fixable, 'SEPA_EU')
        expect(mockOpenDrawer).not.toHaveBeenCalled()
    })

    it('opens the accounts drawer instead of re-prompting when accept-tos was already accepted in this tab', () => {
        mockNextActions = [{ key: 'accept-tos', kind: 'accept-tos', purpose: 'unlock-bridge' }]
        mockFeatures = {
            qr: { state: 'on' },
            card: { state: 'ready' },
            local: { state: 'ready', accounts: {} },
            bank: {
                state: 'action_required',
                action: 'accept-tos',
                accounts: { USD: { state: 'action_required', action: 'accept-tos' } },
            },
        }
        markBridgeTosAccepted('user-step-1', 'accept-tos')
        const { result } = renderHook(() => useAccountStep(true))
        act(() => result.current.start('USD'))
        expect(mockOpenDrawer).toHaveBeenCalledWith('accounts')
        expect(mockResolveGate).not.toHaveBeenCalled()
    })
})
