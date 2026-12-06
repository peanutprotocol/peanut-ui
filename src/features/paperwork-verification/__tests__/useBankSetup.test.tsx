/**
 * TASK-25694 (Aleks, 2026-12-04): a bank row's "Set up" sets bank up in place with no terms owed, or opens
 * Bridge's terms drawer; its Accept records the acceptance, closes and then activates.
 */
import { act, renderHook } from '@testing-library/react'
import { acceptBridgeTerms } from '@/app/actions/users'
import { useKycFeatureActivation } from '../useKycFeatureActivation'
import { useBankSetup } from '../useBankSetup'

jest.mock('../useKycFeatureActivation', () => ({ useKycFeatureActivation: jest.fn() }))
jest.mock('@/app/actions/users', () => ({ acceptBridgeTerms: jest.fn() }))

const US = {
    terms: 'https://www.bridge.xyz/legal/us-terms/bridge-building-inc',
    privacy: 'https://www.bridge.xyz/legal/us-privacy-policy/bridge-building-inc',
}
const activate = jest.fn(async () => false)
const activation = (bridgeTerms: typeof US | null) =>
    jest.mocked(useKycFeatureActivation).mockReturnValue({
        activate,
        bridgeTerms,
        isLoading: false,
    } as unknown as ReturnType<typeof useKycFeatureActivation>)

beforeEach(() => jest.clearAllMocks())

it('no terms owed: the tap activates at once and no drawer exists', () => {
    activation(null)
    const { result } = renderHook(() => useBankSetup())
    act(() => result.current.start())
    expect(activate).toHaveBeenCalledTimes(1)
    expect(result.current.drawer).toBeNull()
})

it('terms owed: the tap opens the drawer and activates nothing', () => {
    activation(US)
    const { result } = renderHook(() => useBankSetup())
    expect(result.current.drawer).toMatchObject({ open: false, documents: US })
    act(() => result.current.start())
    expect(result.current.drawer?.open).toBe(true)
    expect(activate).not.toHaveBeenCalled()
})

it('Accept records the acceptance, closes the drawer and then activates', async () => {
    activation(US)
    const order: string[] = []
    jest.mocked(acceptBridgeTerms).mockImplementation(async () => {
        order.push('accept')
        return { accepted: true }
    })
    activate.mockImplementation(async () => {
        order.push('activate')
        return false
    })
    const { result } = renderHook(() => useBankSetup())
    act(() => result.current.start())
    await act(async () => {
        result.current.drawer?.onAccept()
        await Promise.resolve()
    })
    expect(order).toEqual(['accept', 'activate'])
    expect(result.current.drawer?.open).toBe(false)
})

it('a record that was not saved keeps the drawer open with its error', async () => {
    activation(US)
    jest.mocked(acceptBridgeTerms).mockResolvedValue({ accepted: false })
    const { result } = renderHook(() => useBankSetup())
    act(() => result.current.start())
    await act(async () => {
        result.current.drawer?.onAccept()
        await Promise.resolve()
    })
    expect(result.current.drawer).toMatchObject({ open: true, failed: true })
    expect(activate).not.toHaveBeenCalled()
})
