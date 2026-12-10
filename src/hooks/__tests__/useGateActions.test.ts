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

const poaGate: GateState = {
    kind: 'fixable-rejection',
    userMessage: 'Proof of address needed',
    actionKey: 'sumsub:proof_of_address',
}

const addressGate: GateState = {
    kind: 'fixable-rejection',
    userMessage: 'Address needed',
    actionKey: 'sumsub:address_of_residence',
}

const infoRequestGate: GateState = {
    kind: 'fixable-rejection',
    userMessage: 'More information needed',
    informationRequestId: 'req-open-1',
}

describe('useGateActions', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockBankRequest = undefined
    })

    it('routes information-request remedy directly to /settings/verification/request', async () => {
        const { result } = renderHook(() => useGateActions(mockFlow))

        await act(async () => {
            await result.current.verify(infoRequestGate, { provider: 'BRIDGE' })
        })

        expect(mockPush).toHaveBeenCalledWith('/settings/verification/request?request=req-open-1')
        expect(mockFlow.handleFixableGate).not.toHaveBeenCalled()
    })

    it('keeps explicit sumsub:proof_of_address and sumsub:address_of_residence on handleFixableGate even when a Bridge request is open', async () => {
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
            await result.current.verify(poaGate, { provider: 'BRIDGE' })
        })
        expect(mockFlow.handleFixableGate).toHaveBeenCalledWith('BRIDGE', poaGate)
        expect(mockPush).not.toHaveBeenCalled()

        await act(async () => {
            await result.current.verify(addressGate, { provider: 'BRIDGE' })
        })
        expect(mockFlow.handleFixableGate).toHaveBeenCalledWith('BRIDGE', addressGate)
        expect(mockPush).not.toHaveBeenCalled()
    })
})
