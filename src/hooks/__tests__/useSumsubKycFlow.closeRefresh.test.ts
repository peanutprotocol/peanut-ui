jest.mock('@/utils/native-platform', () => require('@/test-utils/native-platform-mock').createNativePlatformMock())

import { getKycDocumentStatus } from '@/app/actions/kyc-workflow'
import { act } from '@testing-library/react'
import { renderHookWithIntl as renderHook } from '@/test-utils/intl'
import { useSumsubKycFlow } from '@/hooks/useSumsubKycFlow'
import { startKycAction } from '@/app/actions/sumsub'

jest.mock('@/app/actions/kyc-workflow', () => ({
    getKycDocumentStatus: jest.fn(async () => 'IN_REVIEW'),
}))

const mockWs: { handler?: (status: string, labels?: string[]) => void } = {}
jest.mock('@/app/actions/sumsub', () => ({
    ...jest.requireActual('@/app/actions/sumsub'),
    initiateSelfHealResubmission: jest.fn(),
    restartIdentityVerification: jest.fn(),
    startKycAction: jest.fn(),
}))
jest.mock('@/utils/api-fetch', () => ({ serverFetch: jest.fn() }))

jest.mock('@/hooks/useWebSocket', () => ({
    useWebSocket: (opts: { onSumsubKycStatusUpdate?: (status: string, labels?: string[]) => void }) => {
        mockWs.handler = opts.onSumsubKycStatusUpdate
    },
}))
let mockUserId = 'owner-A'
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({
        user: { user: { userId: mockUserId, username: mockUserId } },
        fetchUser: jest.fn(async () => null),
    }),
}))
const mockRouterPush = jest.fn()
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockRouterPush, replace: jest.fn() }) }))
jest.mock('@/utils/capacitor', () => ({ isCapacitor: () => false }))

describe('action SDK close behavior', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockUserId = 'owner-A'
        jest.mocked(getKycDocumentStatus).mockResolvedValue('IN_REVIEW')
    })

    it('closes an unsubmitted action SDK without refreshing identity status', async () => {
        jest.mocked(startKycAction).mockResolvedValue({
            data: { token: 'action-token', levelName: 'provider-rfi-proof-of-address' },
        })
        const { result } = renderHook(() => useSumsubKycFlow())
        await act(async () => {
            await result.current.handleStartAction('provider-rfi-proof-of-address')
        })
        expect(result.current.showWrapper).toBe(true)
        await act(async () => {
            result.current.handleClose()
        })
        expect(result.current.showWrapper).toBe(false)
        expect(getKycDocumentStatus).not.toHaveBeenCalled()
    })

    it('does not complete a manually closed unsubmitted action SDK from delayed identity approval', async () => {
        jest.mocked(startKycAction).mockResolvedValue({
            data: { token: 'action-token', levelName: 'provider-rfi-proof-of-address' },
        })
        const onKycSuccess = jest.fn()
        const { result } = renderHook(() => useSumsubKycFlow({ onKycSuccess }))
        await act(async () => {
            await result.current.handleStartAction('supplement:bridge')
        })
        expect(result.current.showWrapper).toBe(true)
        await act(async () => {
            result.current.handleClose()
            result.current.handleClose()
        })
        expect(result.current.showWrapper).toBe(false)
        expect(mockWs.handler).toEqual(expect.any(Function))
        await act(async () => {
            mockWs.handler?.('APPROVED')
        })
        expect(onKycSuccess).not.toHaveBeenCalled()
        expect(result.current.showWrapper).toBe(false)
    })

    it('completes a submitted action once through SDK submission and completion', async () => {
        jest.mocked(startKycAction).mockResolvedValue({
            data: { token: 'action-token', levelName: 'provider-rfi-proof-of-address' },
        })
        const onKycSuccess = jest.fn()
        const { result } = renderHook(() => useSumsubKycFlow({ onKycSuccess }))
        await act(async () => {
            await result.current.handleStartAction('supplement:bridge')
        })
        expect(result.current.showWrapper).toBe(true)
        act(() => {
            result.current.handleSdkSubmitted()
            result.current.handleSdkComplete()
        })
        await act(async () => {
            result.current.handleClose()
            result.current.handleClose()
        })
        expect(mockWs.handler).toEqual(expect.any(Function))
        await act(async () => {
            mockWs.handler?.('APPROVED')
        })
        expect(onKycSuccess).toHaveBeenCalledTimes(1)
    })
})
