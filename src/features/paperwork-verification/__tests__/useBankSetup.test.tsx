/**
 * TASK-25694 (Aleks, 2026-12-04): a bank row's "Set up" sets bank up in place with no terms owed, or opens
 * Bridge's terms drawer; its Accept records the acceptance and then activates, and the drawer stays up
 * until the set-up answers. A set-up that did not start opens the drawer with the failure and a way on.
 * An identity of the older flow sets nothing up here: the tap opens the page the row opened before.
 */
import { act, renderHook } from '@testing-library/react'
import { acceptBridgeTerms } from '@/app/actions/users'
import type { KycFeatureActivationResult } from '@/app/actions/kyc-feature-activation'
import { useKycFeatureActivation } from '../useKycFeatureActivation'
import { useBankSetup } from '../useBankSetup'

const mockPush = jest.fn()
let mockRestartPending = false
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }) }))
jest.mock('@/context/authContext', () => ({
    useOptionalAuth: () =>
        mockRestartPending ? { user: { identityVerification: { status: 'verified', restartPending: true } } } : null,
}))
jest.mock('../useKycFeatureActivation', () => ({ useKycFeatureActivation: jest.fn() }))
jest.mock('@/app/actions/users', () => ({ acceptBridgeTerms: jest.fn() }))

const US = {
    terms: 'https://www.bridge.xyz/legal/us-terms/bridge-building-inc',
    privacy: 'https://www.bridge.xyz/legal/us-privacy-policy/bridge-building-inc',
}
// the activation hook's state: `activate` sets the answer it is given, as the hook stores its result
let state: { allowed: boolean; bridgeTerms: typeof US | null; result: KycFeatureActivationResult | null }
let answer: KycFeatureActivationResult
const openPage = jest.fn()
const activate = jest.fn(async () => {
    state.result = answer
    return false
})

beforeEach(() => {
    jest.clearAllMocks()
    mockRestartPending = false
    state = { allowed: false, bridgeTerms: null, result: null }
    answer = { kind: 'report', report: { state: 'setting_up' } } as KycFeatureActivationResult
    jest.mocked(useKycFeatureActivation).mockImplementation(
        () => ({ activate, isLoading: false, ...state }) as unknown as ReturnType<typeof useKycFeatureActivation>
    )
})

it('no terms owed: the tap activates at once and no drawer exists', async () => {
    const { result, rerender } = renderHook(() => useBankSetup(openPage))
    await act(async () => result.current.start())
    rerender()
    expect(activate).toHaveBeenCalledTimes(1)
    expect(result.current.drawer).toBeNull()
})

it('terms owed: the tap opens the drawer and activates nothing', () => {
    state.bridgeTerms = US
    const { result } = renderHook(() => useBankSetup(openPage))
    expect(result.current.drawer).toMatchObject({ open: false, documents: US })
    act(() => result.current.start())
    expect(result.current.drawer?.open).toBe(true)
    expect(activate).not.toHaveBeenCalled()
})

it('Accept records the acceptance, activates, and closes the drawer once the set-up started', async () => {
    state.bridgeTerms = US
    const order: string[] = []
    jest.mocked(acceptBridgeTerms).mockImplementation(async () => {
        order.push('accept')
        return { accepted: true }
    })
    activate.mockImplementationOnce(async () => {
        order.push('activate')
        state.result = answer
        return false
    })
    const { result } = renderHook(() => useBankSetup(openPage))
    act(() => result.current.start())
    await act(async () => {
        result.current.drawer?.onAccept()
        await Promise.resolve()
    })
    expect(order).toEqual(['accept', 'activate'])
    expect(result.current.drawer?.open).toBe(false)
})

it('a record that was not saved keeps the drawer open with its error', async () => {
    state.bridgeTerms = US
    jest.mocked(acceptBridgeTerms).mockResolvedValue({ accepted: false })
    const { result } = renderHook(() => useBankSetup(openPage))
    act(() => result.current.start())
    await act(async () => {
        result.current.drawer?.onAccept()
        await Promise.resolve()
    })
    expect(result.current.drawer).toMatchObject({ open: true, failed: true })
    expect(activate).not.toHaveBeenCalled()
})

it('a set-up that failed from the row opens the drawer with the failure, and Try again asks again', async () => {
    answer = { kind: 'failed' }
    const { result, rerender } = renderHook(() => useBankSetup(openPage))
    await act(async () => result.current.start())
    rerender()
    expect(result.current.drawer).toMatchObject({ open: true, outcome: 'failed' })

    answer = { kind: 'report', report: { state: 'setting_up' } } as KycFeatureActivationResult
    await act(async () => result.current.drawer?.onRetry())
    rerender()
    expect(activate).toHaveBeenCalledTimes(2)
    expect(result.current.drawer).toBeNull()
})

it('a set-up that failed after Accept keeps the drawer up with the failure', async () => {
    state.bridgeTerms = US
    answer = { kind: 'failed' }
    jest.mocked(acceptBridgeTerms).mockResolvedValue({ accepted: true })
    const { result } = renderHook(() => useBankSetup(openPage))
    act(() => result.current.start())
    await act(async () => {
        result.current.drawer?.onAccept()
        await Promise.resolve()
    })
    expect(result.current.drawer).toMatchObject({ open: true, outcome: 'failed' })
})

it('a feature the API does not open says so; a dismiss closes it', async () => {
    answer = { kind: 'conflict', code: 'feature_not_open' } as KycFeatureActivationResult
    const { result, rerender } = renderHook(() => useBankSetup(openPage))
    await act(async () => result.current.start())
    rerender()
    expect(result.current.drawer).toMatchObject({ open: true, outcome: 'unavailable' })
    act(() => result.current.drawer?.onOpenChange(false))
    expect(result.current.drawer?.open).toBe(false)
})

it('an answer that names a step (the ID check) opens no drawer: the activation redirects', async () => {
    answer = { kind: 'conflict', code: 'identity_not_approved' } as KycFeatureActivationResult
    const { result, rerender } = renderHook(() => useBankSetup(openPage))
    await act(async () => result.current.start())
    rerender()
    expect(result.current.drawer).toBeNull()
})

it('an identity of the older flow (the activation allows it at once) opens the page the row opened before', () => {
    state.allowed = true
    state.bridgeTerms = US
    const { result } = renderHook(() => useBankSetup(openPage))
    act(() => result.current.start())
    expect(openPage).toHaveBeenCalledTimes(1)
    expect(activate).not.toHaveBeenCalled()
    expect(result.current.drawer?.open).toBe(false)
})

it('an open unsubmitted ID restart keeps the drawer up after Accept and Continue routes to the restart picker', async () => {
    state.bridgeTerms = US
    answer = {
        kind: 'report',
        report: { state: 'pending', reason: 'identity_restart_pending' },
    } as unknown as KycFeatureActivationResult
    jest.mocked(acceptBridgeTerms).mockResolvedValue({ accepted: true })
    const { result } = renderHook(() => useBankSetup(openPage))
    act(() => result.current.start())
    await act(async () => {
        result.current.drawer?.onAccept()
        await Promise.resolve()
    })
    expect(result.current.drawer).toMatchObject({ open: true, outcome: 'restart_pending' })
    act(() => result.current.drawer?.onContinueIdCheck())
    expect(result.current.drawer?.open).toBe(false)
    expect(mockPush).toHaveBeenCalledWith('/verify?step=id&restart=1&returnToFeature=1')
})

it('an open unsubmitted ID restart with no terms owed opens the drawer directly', async () => {
    mockRestartPending = true
    answer = { kind: 'report', report: { state: 'pending' } } as KycFeatureActivationResult
    const { result, rerender } = renderHook(() => useBankSetup(openPage))
    await act(async () => result.current.start())
    rerender()
    expect(result.current.drawer).toMatchObject({ open: true, outcome: 'restart_pending' })
})

it('a plain pending report without an open restart does not open the restart drawer', async () => {
    answer = { kind: 'report', report: { state: 'pending' } } as KycFeatureActivationResult
    const { result, rerender } = renderHook(() => useBankSetup(openPage))
    await act(async () => result.current.start())
    rerender()
    expect(result.current.drawer).toBeNull()
})
