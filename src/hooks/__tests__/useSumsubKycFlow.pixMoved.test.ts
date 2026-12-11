jest.mock('@/utils/native-platform', () => require('@/test-utils/native-platform-mock').createNativePlatformMock())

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
let mockRoutes: Array<Record<string, unknown>> = []
const mockFetchUser = jest.fn(async () => ({ user: { username: 'test' }, capabilities: { routes: mockRoutes } }))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: { user: { username: 'test' } }, fetchUser: mockFetchUser }),
}))
const mockRouterPush = jest.fn()
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockRouterPush, replace: jest.fn() }) }))
jest.mock('@/utils/capacitor', () => ({ isCapacitor: () => false }))

const mockStartAction = startKycAction as jest.MockedFunction<typeof startKycAction>

const MOVED = { code: 'PIX_PROVIDER_MOVED' as const, error: 'Pix now runs through another partner.' }
const route = (operation: string, state = 'action_required') => ({
    operation,
    method: 'PIX_BR',
    provider: 'avenia',
    state,
})

describe('useSumsubKycFlow — a Manteca Brazil session refused because Pix moved', () => {
    beforeEach(() => {
        mockStartAction.mockReset()
        mockRouterPush.mockReset()
        mockFetchUser.mockClear()
        mockWs.handler = undefined
    })

    it('start-action refused with PIX_PROVIDER_MOVED sends a resident to /add-money/pix', async () => {
        mockRoutes = [route('deposit')]
        mockStartAction.mockResolvedValue(MOVED)
        const { result } = renderHook(() => useSumsubKycFlow())

        await act(async () => {
            await result.current.handleFixableRejection({ provider: 'MANTECA', actionKey: 'sumsub:manteca_br' })
        })

        expect(mockFetchUser).toHaveBeenCalled()
        expect(mockRouterPush).toHaveBeenCalledWith('/add-money/pix')
        expect(result.current.error).toBeNull()
        expect(result.current.showWrapper).toBe(false)
    })

    it('routes to /withdraw/pix when the deposit route is refused', async () => {
        mockRoutes = [{ operation: 'deposit', method: 'PIX_BR', state: 'refused' }, route('withdraw')]
        mockStartAction.mockResolvedValue(MOVED)
        const { result } = renderHook(() => useSumsubKycFlow())

        await act(async () => {
            await result.current.handleFixableRejection({ provider: 'MANTECA', actionKey: 'sumsub:manteca_br' })
        })

        expect(mockRouterPush).toHaveBeenCalledWith('/withdraw/pix')
    })
})
