/**
 * TASK-25694: which Bridge documents a bank set-up owes, the start on arrival they hold, and the user read
 * again after an answer (B1: the row then reads "Getting ready").
 */
import React from 'react'
import { act, renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { activateKycFeature } from '@/app/actions/kyc-feature-activation'
import { USER } from '@/constants/query.consts'
import { useAuth } from '@/context/authContext'
import { DEPOSIT_ACCOUNTS_QUERY_KEY } from '@/features/deposit-accounts/useDepositAccounts'
import type { FeatureReport, FeatureReportEntry } from '@/types/capabilities'
import { useKycFeatureActivation } from '../useKycFeatureActivation'

const mockPush = jest.fn()
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }) }))
jest.mock('@/app/actions/kyc-feature-activation', () => ({ activateKycFeature: jest.fn() }))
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

const auth = (report: FeatureReport = features, verified: string | null = null) =>
    jest.mocked(useAuth).mockReturnValue({
        user: {
            user: { userId: 'a' },
            identityVerification: { oneShot: true, status: 'verified' },
            capabilities: { rails: [], nextActions: [], restrictions: [], features: report },
            residence: { verified: verified ? { country: verified } : null, declared: null },
        },
        isFetchingUser: false,
        fetchUser: jest.fn(),
    } as unknown as ReturnType<typeof useAuth>)

beforeEach(() => {
    jest.clearAllMocks()
    auth()
    jest.mocked(activateKycFeature).mockResolvedValue({ kind: 'report', report: { state: 'setting_up' } } as Reply)
})

it('awaits fetchUser and invalidates USER and deposit accounts before activate() resolves on setting_up', async () => {
    let resolveFetch!: () => void
    const fetchUser = jest.fn(
        () =>
            new Promise<undefined>((resolve) => {
                resolveFetch = () => resolve(undefined)
            })
    )
    jest.mocked(useAuth).mockReturnValue({
        ...jest.mocked(useAuth)(),
        fetchUser,
    } as unknown as ReturnType<typeof useAuth>)
    const queryClient = new QueryClient()
    const invalidateSpy = jest.spyOn(queryClient, 'invalidateQueries')
    const wrapper = ({ children }: { children: React.ReactNode }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    )
    const { result } = renderHook(() => useKycFeatureActivation('bank'), { wrapper })
    let settled = false
    let pending!: Promise<boolean>
    act(() => {
        pending = result.current.activate().then((val) => {
            settled = true
            return val
        })
    })
    await act(async () => {
        await Promise.resolve()
    })
    expect(activateKycFeature).toHaveBeenCalledWith('bank')
    expect(fetchUser).toHaveBeenCalledTimes(1)
    expect(settled).toBe(false)
    expect(result.current.isLoading).toBe(true)

    await act(async () => {
        resolveFetch()
        await pending
    })
    expect(settled).toBe(true)
    expect(result.current.isLoading).toBe(false)
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: [USER] })
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: DEPOSIT_ACCOUNTS_QUERY_KEY })
    queryClient.clear()
})

it('does not hang activate() if follow-up fetchUser rejects on setting_up', async () => {
    const fetchUser = jest.fn(async () => {
        throw new Error('transient refresh error')
    })
    jest.mocked(useAuth).mockReturnValue({
        ...jest.mocked(useAuth)(),
        fetchUser,
    } as unknown as ReturnType<typeof useAuth>)
    const { result } = renderHook(() => useKycFeatureActivation('bank'))
    await act(async () => {
        await expect(result.current.activate()).resolves.toBe(false)
    })
    expect(result.current.result).toEqual({ kind: 'report', report: { state: 'setting_up' } })
    expect(result.current.isLoading).toBe(false)
})

it('invalidates USER and deposit accounts when activate() returns on', async () => {
    jest.mocked(activateKycFeature).mockResolvedValueOnce({ kind: 'report', report: { state: 'on' } } as Reply)
    const fetchUser = jest.fn(async () => undefined)
    jest.mocked(useAuth).mockReturnValue({
        ...jest.mocked(useAuth)(),
        fetchUser,
    } as unknown as ReturnType<typeof useAuth>)
    const queryClient = new QueryClient()
    const invalidateSpy = jest.spyOn(queryClient, 'invalidateQueries')
    const wrapper = ({ children }: { children: React.ReactNode }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    )
    const { result } = renderHook(() => useKycFeatureActivation('bank'), { wrapper })
    await act(async () => {
        await expect(result.current.activate()).resolves.toBe(true)
    })
    expect(fetchUser).toHaveBeenCalledWith({ throwOnError: true })
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: [USER] })
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: DEPOSIT_ACCOUNTS_QUERY_KEY })
    queryClient.clear()
})

describe('which documents the set-up tap accepts', () => {
    it("a verified resident's bank account not opened yet: the documents of that region", () => {
        auth(features, 'US')
        const { result } = renderHook(() => useKycFeatureActivation('bank'))
        expect(result.current.bridgeTerms).toEqual({
            terms: 'https://www.bridge.xyz/legal/us-terms/bridge-building-inc',
            privacy: 'https://www.bridge.xyz/legal/us-privacy-policy/bridge-building-inc',
        })
    })

    it('none for another feature, an account being set up, or no verified residence', () => {
        auth(features, 'US')
        expect(renderHook(() => useKycFeatureActivation('card')).result.current.bridgeTerms).toBeNull()
        auth({ ...features, bank: { state: 'setting_up', accounts: {} } }, 'US')
        expect(renderHook(() => useKycFeatureActivation('bank')).result.current.bridgeTerms).toBeNull()
        auth(features, null)
        expect(renderHook(() => useKycFeatureActivation('bank')).result.current.bridgeTerms).toBeNull()
    })

    it('owed terms hold a start on arrival: the tap is the acceptance', async () => {
        auth(features, 'DE')
        renderHook(() => useKycFeatureActivation('bank', { startOnArrival: true }))
        await act(async () => {
            await Promise.resolve()
        })
        expect(activateKycFeature).not.toHaveBeenCalled()
    })

    it('without owed terms a start on arrival activates at once', async () => {
        auth(features, null)
        renderHook(() => useKycFeatureActivation('bank', { startOnArrival: true }))
        await act(async () => {
            await Promise.resolve()
        })
        expect(activateKycFeature).toHaveBeenCalledWith('bank')
    })
})
