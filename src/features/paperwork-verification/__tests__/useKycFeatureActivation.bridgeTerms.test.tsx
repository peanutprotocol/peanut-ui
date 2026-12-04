/**
 * TASK-25694: the "Set up bank accounts" tap is the acceptance of Bridge's terms. The acceptance is
 * recorded before the activation, so the API sends it when the activation creates the Bridge customer.
 */
import { act, renderHook } from '@testing-library/react'
import { activateKycFeature } from '@/app/actions/kyc-feature-activation'
import { acceptBridgeTerms } from '@/app/actions/users'
import { useAuth } from '@/context/authContext'
import type { FeatureReport, FeatureReportEntry } from '@/types/capabilities'
import { useKycFeatureActivation } from '../useKycFeatureActivation'

const mockPush = jest.fn()
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }) }))
jest.mock('@/app/actions/kyc-feature-activation', () => ({ activateKycFeature: jest.fn() }))
jest.mock('@/app/actions/users', () => ({ acceptBridgeTerms: jest.fn() }))
jest.mock('@/context/authContext', () => ({ useAuth: jest.fn() }))
jest.mock('../paperworkVerificationEntry', () => ({
    paperworkVerificationFeaturePath: (feature: string) => '/verify?feature=' + feature,
}))

type Reply = Awaited<ReturnType<typeof activateKycFeature>>
const READY: FeatureReportEntry = { state: 'ready', action: 'activate' }
const features: FeatureReport = {
    qr: READY,
    card: READY,
    bank: { ...READY, accounts: { EUR: READY, USD: READY } },
    local: { ...READY, accounts: { BRL: READY, ARS: READY } },
}

beforeEach(() => {
    jest.clearAllMocks()
    jest.mocked(useAuth).mockReturnValue({
        user: {
            user: { userId: 'a' },
            identityVerification: { oneShot: true, status: 'verified' },
            capabilities: { rails: [], nextActions: [], restrictions: [], features },
        },
        isFetchingUser: false,
        fetchUser: jest.fn(),
    } as unknown as ReturnType<typeof useAuth>)
    jest.mocked(activateKycFeature).mockResolvedValue({ kind: 'report', report: { state: 'setting_up' } } as Reply)
})

it('records the acceptance before the activation that creates the customer', async () => {
    const order: string[] = []
    jest.mocked(acceptBridgeTerms).mockImplementation(async () => {
        order.push('accept')
        return { accepted: true }
    })
    jest.mocked(activateKycFeature).mockImplementation(async () => {
        order.push('activate')
        return { kind: 'report', report: { state: 'setting_up' } } as Reply
    })
    const { result } = renderHook(() => useKycFeatureActivation('bank'))
    await act(async () => {
        await result.current.activate({ acceptBridgeTerms: true })
    })
    expect(order).toEqual(['accept', 'activate'])
    expect(result.current.result).toEqual({ kind: 'report', report: { state: 'setting_up' } })
})

it('a failed record stops before the activation, so no customer is created without it', async () => {
    jest.mocked(acceptBridgeTerms).mockResolvedValue({ accepted: false })
    const { result } = renderHook(() => useKycFeatureActivation('bank'))
    await act(async () => {
        await result.current.activate({ acceptBridgeTerms: true })
    })
    expect(activateKycFeature).not.toHaveBeenCalled()
    expect(result.current.result).toEqual({ kind: 'failed' })
})

it('nothing to accept (no Bridge documents, or a customer already) opens the account as before', async () => {
    jest.mocked(acceptBridgeTerms).mockResolvedValue({ accepted: false, nothingToAccept: true })
    const { result } = renderHook(() => useKycFeatureActivation('bank'))
    await act(async () => {
        await result.current.activate({ acceptBridgeTerms: true })
    })
    expect(activateKycFeature).toHaveBeenCalledWith('bank')
})

it('a plain activation records nothing', async () => {
    const { result } = renderHook(() => useKycFeatureActivation('bank'))
    await act(async () => {
        await result.current.activate()
    })
    expect(acceptBridgeTerms).not.toHaveBeenCalled()
    expect(activateKycFeature).toHaveBeenCalledWith('bank')
})
