import { act, renderHook } from '@testing-library/react'
import { useDocumentRequestFlow } from '../useDocumentRequestFlow'
import type { NextAction } from '@/types/capabilities'
import type { InformationRequestSummary } from '@/services/information-requests.types'

const mockPush = jest.fn()
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }) }))
jest.mock('@/hooks/useEeaUpliftFunnel', () => ({
    useEeaUpliftFunnel: () => ({ trackStarted: jest.fn(), trackCompleted: jest.fn(), reset: jest.fn() }),
}))
jest.mock('@/components/Kyc/SumsubKycModals', () => ({ SumsubKycModals: () => null }))

const mockHandleSelfHealResubmit = jest.fn()
const mockHandleFixableRejection = jest.fn()
jest.mock('@/hooks/useMultiPhaseKycFlow', () => ({
    useMultiPhaseKycFlow: () => ({
        isLoading: false,
        error: null,
        handleSelfHealResubmit: mockHandleSelfHealResubmit,
        handleFixableRejection: mockHandleFixableRejection,
    }),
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

const POA_TASK: NextAction = {
    key: 'bridge-document:sumsub:proof_of_address',
    kind: 'sumsub',
    purpose: 'unlock-bridge',
    levelKey: 'proof_of_address',
}

const ADDRESS_TASK: NextAction = {
    key: 'bridge-document:sumsub:address_of_residence',
    kind: 'sumsub',
    purpose: 'unlock-bridge',
    levelKey: 'address_of_residence',
}

const UNIFIED_TASK: NextAction = {
    key: 'sumsub:eea_uplift',
    kind: 'sumsub',
    purpose: 'unlock-bridge-sepa',
    levelKey: 'eea_uplift',
    effectiveDate: '2027-01-04',
    requirementKey: 'place_of_birth_missing',
}

describe('useDocumentRequestFlow', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockBankRequest = undefined
    })

    it('launches Sumsub for proof_of_address and address_of_residence even when a Bridge information request is open', () => {
        mockBankRequest = {
            id: 'req-open-2',
            provider: 'bridge',
            state: 'open',
            deadline: '2027-01-04T00:00:00.000Z',
            onExpiry: 'close_request',
            itemCount: 1,
        }
        const { result } = renderHook(() => useDocumentRequestFlow())

        act(() => result.current.start(POA_TASK, 'proof_of_address', 'BRIDGE'))
        expect(mockPush).not.toHaveBeenCalled()
        expect(mockHandleFixableRejection).toHaveBeenCalledWith({
            provider: 'BRIDGE',
            actionKey: 'sumsub:proof_of_address',
            reasonCode: 'proof_of_address',
        })

        act(() => result.current.start(ADDRESS_TASK, 'address_of_residence', 'BRIDGE'))
        expect(mockPush).not.toHaveBeenCalled()
        expect(mockHandleFixableRejection).toHaveBeenCalledWith({
            provider: 'BRIDGE',
            actionKey: 'sumsub:address_of_residence',
            reasonCode: 'address_of_residence',
        })
    })

    it('routes unified Bridge tasks to the open bank information request instead of Sumsub self-heal', () => {
        mockBankRequest = {
            id: 'req-open-2',
            provider: 'bridge',
            state: 'open',
            deadline: '2027-01-04T00:00:00.000Z',
            onExpiry: 'close_request',
            itemCount: 1,
        }
        const { result } = renderHook(() => useDocumentRequestFlow())

        act(() => result.current.start(UNIFIED_TASK, undefined, 'BRIDGE'))

        expect(mockPush).toHaveBeenCalledWith('/settings/verification/request?request=req-open-2')
        expect(mockHandleFixableRejection).not.toHaveBeenCalled()
        expect(mockHandleSelfHealResubmit).not.toHaveBeenCalled()
    })

    it('keeps launching Sumsub for MANTECA even when a Bridge information request is open', () => {
        mockBankRequest = {
            id: 'req-open-2',
            provider: 'bridge',
            state: 'open',
            deadline: null,
            onExpiry: 'close_request',
            itemCount: 1,
        }
        const { result } = renderHook(() => useDocumentRequestFlow())

        act(() => result.current.start(POA_TASK, 'pep_documentation', 'MANTECA'))

        expect(mockPush).not.toHaveBeenCalled()
        expect(mockHandleFixableRejection).toHaveBeenCalledWith({
            provider: 'MANTECA',
            actionKey: 'sumsub:proof_of_address',
            reasonCode: 'pep_documentation',
        })
    })
})
