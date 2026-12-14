jest.mock('@/utils/native-platform', () => require('@/test-utils/native-platform-mock').createNativePlatformMock())

import { act } from '@testing-library/react'
import { renderHookWithIntl as renderHook } from '@/test-utils/intl'
import { useSumsubKycFlow } from '@/hooks/useSumsubKycFlow'
import { startKycAction } from '@/app/actions/sumsub'

const mockWs: { handler?: (status: string, labels?: string[]) => void } = {}
jest.mock('@/app/actions/kyc-workflow', () => ({
    getKycDocumentStatus: jest.fn(async () => 'IN_REVIEW'),
}))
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
let mockUserId = 'account-A'
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: { user: { userId: mockUserId, username: mockUserId } } }),
}))
const mockRouterPush = jest.fn()
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockRouterPush, replace: jest.fn() }) }))
jest.mock('@/utils/capacitor', () => ({ isCapacitor: () => false }))

const mockStartAction = startKycAction as jest.MockedFunction<typeof startKycAction>

describe('handleRestartIdentity routes through IdentityRestartFlow', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockUserId = 'account-A'
    })

    it('navigates directly to /verify?step=id&restart=1 without opening legacy Sumsub SDK', async () => {
        const { result } = renderHook(() => useSumsubKycFlow())
        let opened = true
        await act(async () => {
            opened = await result.current.handleRestartIdentity()
        })
        expect(opened).toBe(false)
        expect(mockRouterPush).toHaveBeenCalledWith('/verify?step=id&restart=1')
        expect(result.current.showWrapper).toBe(false)
        expect(result.current.accessToken).toBeNull()
    })
})

const addressKey = 'sumsub:address_of_residence'
describe('address SDK refresh account isolation', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockStartAction.mockReset()
        mockUserId = 'account-A'
    })
    it('rejects a captured A SDK callback after switching to B without dispatching', async () => {
        const dispatchOwners: string[] = []
        mockStartAction.mockImplementation(async () => {
            dispatchOwners.push(mockUserId)
            return { data: { token: `${mockUserId}-token`, levelName: 'provider-rfi-address' } }
        })
        const { result, rerender } = renderHook(() => useSumsubKycFlow())
        await act(async () => {
            await result.current.handleStartAction(addressKey)
        })
        const oldSdkRefresh = result.current.refreshToken
        mockUserId = 'account-B'
        rerender()
        expect(result.current.accessToken).toBeNull()
        expect(result.current.showWrapper).toBe(false)
        await act(async () => {
            await expect(oldSdkRefresh()).rejects.toThrow('Address verification session changed')
        })
        expect(dispatchOwners).toEqual(['account-A'])
        expect(result.current.accessToken).toBeNull()
        expect(result.current.showWrapper).toBe(false)
    })
    it.each(['account-A', 'account-B'])(
        'rejects an old refresh without overwriting a new flow for %s',
        async (nextOwner) => {
            let resolveOldRefresh!: (value: any) => void
            mockStartAction
                .mockResolvedValueOnce({ data: { token: 'A-initial', levelName: 'provider-rfi-address' } })
                .mockImplementationOnce(
                    () =>
                        new Promise((resolve) => {
                            resolveOldRefresh = resolve
                        })
                )
                .mockResolvedValueOnce({ data: { token: 'B-initial', levelName: 'provider-rfi-address' } })
            const { result, rerender } = renderHook(() => useSumsubKycFlow())
            await act(async () => {
                await result.current.handleStartAction(addressKey)
            })
            let pending!: Promise<string>
            act(() => {
                pending = result.current.refreshToken()
            })
            mockUserId = nextOwner
            rerender()
            await act(async () => {
                await result.current.handleStartAction(addressKey)
            })
            expect(result.current.accessToken).toBe('B-initial')
            expect(result.current.showWrapper).toBe(true)
            await act(async () => {
                resolveOldRefresh({ data: { token: 'A-late-refresh', levelName: 'provider-rfi-address' } })
                await expect(pending).rejects.toThrow('Address verification session changed')
            })
            expect(result.current.accessToken).toBe('B-initial')
            expect(result.current.showWrapper).toBe(true)
        }
    )
    it('refreshes the current address session normally', async () => {
        mockStartAction
            .mockResolvedValueOnce({ data: { token: 'initial', levelName: 'provider-rfi-address' } })
            .mockResolvedValueOnce({ data: { token: 'refreshed', levelName: 'provider-rfi-address' } })
        const { result } = renderHook(() => useSumsubKycFlow())
        await act(async () => {
            await result.current.handleStartAction(addressKey)
        })
        await act(async () => {
            await expect(result.current.refreshToken()).resolves.toBe('refreshed')
        })
        expect(result.current.accessToken).toBe('refreshed')
        expect(result.current.showWrapper).toBe(true)
    })
    it.each(['close', 'unmount'])('rejects an address callback after %s without another request', async (end) => {
        mockStartAction.mockResolvedValue({ data: { token: 'initial', levelName: 'provider-rfi-address' } })
        const { result, unmount } = renderHook(() => useSumsubKycFlow())
        await act(async () => {
            await result.current.handleStartAction(addressKey)
        })
        const oldSdkRefresh = result.current.refreshToken
        act(() => {
            if (end === 'close') result.current.handleClose()
            else unmount()
        })
        await expect(oldSdkRefresh()).rejects.toThrow('Address verification session changed')
        expect(mockStartAction).toHaveBeenCalledTimes(1)
    })
})
