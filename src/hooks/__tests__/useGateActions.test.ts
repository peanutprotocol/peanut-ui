import { act, renderHook } from '@testing-library/react'
import { useGateActions } from '../useGateActions'
import type { GateState } from '@/utils/capability-gate'
import type { InformationRequestSummary } from '@/services/information-requests.types'

const mockPush = jest.fn()
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }) }))
jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
jest.mock('@/context/ModalsContext', () => ({
    useModalsContext: () => ({ setIsSupportModalOpen: jest.fn(), openSupportWithMessage: jest.fn() }),
}))

let mockBankRequest: InformationRequestSummary | undefined
jest.mock('@/hooks/useCapabilities', () => ({
    useCapabilities: () => ({
        capabilities: {
            rails: [],
            nextActions: [],
            restrictions: [],
            features: {
                bank: { state: 'action_required', accounts: {}, informationRequest: mockBankRequest },
            },
        },
    }),
}))

const mockFlow = {
    handleInitiateKyc: jest.fn(),
    handleRestartIdentity: jest.fn(),
    handleFixableGate: jest.fn(),
}

const fixableGate: GateState = {
    kind: 'fixable-rejection',
    userMessage: 'More information needed',
    actionKey: 'sumsub:proof_of_address',
}

describe('useGateActions', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockBankRequest = undefined
    })

    it('routes Bridge provider-fix directly to the open information request when one exists', async () => {
        mockBankRequest = {
            id: 'req-open-1',
            provider: 'bridge',
            state: 'open',
            deadline: null,
            onExpiry: 'close_request',
            itemCount: 1,
        }
        const { result } = renderHook(() => useGateActions(mockFlow))

        await act(async () => {
            await result.current.verify(fixableGate, { provider: 'BRIDGE' })
        })

        expect(mockPush).toHaveBeenCalledWith('/settings/verification/request?request=req-open-1')
        expect(mockFlow.handleFixableGate).not.toHaveBeenCalled()
    })

    it('falls back to handleFixableGate when the request is not open or the provider is Manteca', async () => {
        mockBankRequest = {
            id: 'req-prep-1',
            provider: 'bridge',
            state: 'preparing',
            deadline: null,
            onExpiry: 'close_request',
            itemCount: 1,
        }
        const { result } = renderHook(() => useGateActions(mockFlow))

        await act(async () => {
            await result.current.verify(fixableGate, { provider: 'BRIDGE' })
        })
        expect(mockFlow.handleFixableGate).toHaveBeenCalledWith('BRIDGE', fixableGate)
        expect(mockPush).not.toHaveBeenCalled()

        mockBankRequest = { ...mockBankRequest, state: 'open' }
        const { result: mantecaResult } = renderHook(() => useGateActions(mockFlow))
        await act(async () => {
            await mantecaResult.current.verify(fixableGate, { provider: 'MANTECA' })
        })
        expect(mockFlow.handleFixableGate).toHaveBeenCalledWith('MANTECA', fixableGate)
    })
})
