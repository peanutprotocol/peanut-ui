/** @jest-environment jsdom */
import { renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'

const ACCOUNT = '0x00000000000000000000000000000000000000a1'

jest.mock('@/constants/zerodev.consts', () => ({ PEANUT_WALLET_CHAIN: { id: 42161 } }))
let mockDemoMode = false
jest.mock('@/utils/demo', () => ({ isDemoMode: () => mockDemoMode }))
const mockGetClientForChain = jest.fn()
jest.mock('@/context/kernelClient.context', () => ({
    useKernelClient: () => ({ getClientForChain: mockGetClientForChain }),
}))
const mockFetchLiveBalance = jest.fn()
jest.mock('../spendPreflight', () => ({
    fetchLiveSmartUsdcBalance: (...args: unknown[]) => mockFetchLiveBalance(...args),
}))

import { useSpendWarmup } from '../useSpendWarmup'

/** A read the test settles by hand, to see what starts before anything answers. */
function deferred<T>() {
    let resolve!: (value: T) => void
    let reject!: (reason: unknown) => void
    const promise = new Promise<T>((res, rej) => {
        resolve = res
        reject = rej
    })
    return { promise, resolve, reject }
}

describe('useSpendWarmup', () => {
    let queryClient: QueryClient
    const wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    )
    const warmSpend = () => renderHook(() => useSpendWarmup(), { wrapper }).result.current.warmSpend()

    beforeEach(() => {
        jest.clearAllMocks()
        mockDemoMode = false
        queryClient = new QueryClient()
    })

    it('starts the balance, nonce and deployed reads at once, for the wallet chain, and awaits none of them', async () => {
        const balance = deferred<bigint>()
        const nonce = deferred<bigint>()
        const deployed = deferred<boolean>()
        const account = {
            address: ACCOUNT,
            getNonce: jest.fn(() => nonce.promise),
            isDeployed: jest.fn(() => deployed.promise),
        }
        const client = { account }
        mockGetClientForChain.mockReturnValue(client)
        mockFetchLiveBalance.mockReturnValue(balance.promise)
        const before = Date.now()

        const warmup = warmSpend()

        expect(mockGetClientForChain).toHaveBeenCalledWith('42161')
        // the routing's own query, so the balance on screen refreshes too
        expect(mockFetchLiveBalance).toHaveBeenCalledWith(queryClient, ACCOUNT)
        expect(account.getNonce).toHaveBeenCalledTimes(1)
        expect(account.isDeployed).toHaveBeenCalledTimes(1)
        expect(warmup?.client).toBe(client)
        expect(warmup?.startedAt).toBeGreaterThanOrEqual(before)

        balance.resolve(5_000_000n)
        nonce.resolve(3n)
        deployed.resolve(true)
        await expect(warmup?.smartBalance).resolves.toBe(5_000_000n)
        await expect(warmup?.nonce).resolves.toBe(3n)
    })

    it('a read that fails, or throws before it starts, resolves to undefined and never rejects', async () => {
        const account = {
            address: ACCOUNT,
            getNonce: jest.fn(() => {
                throw new Error('no nonce')
            }),
            isDeployed: jest.fn(() => Promise.reject(new Error('no code'))),
        }
        mockGetClientForChain.mockReturnValue({ account })
        mockFetchLiveBalance.mockRejectedValue(new Error('rpc down'))

        const warmup = warmSpend()

        await expect(warmup?.smartBalance).resolves.toBeUndefined()
        await expect(warmup?.nonce).resolves.toBeUndefined()
    })

    it('an account without a deployed flag still warms the balance and the nonce', async () => {
        mockGetClientForChain.mockReturnValue({ account: { address: ACCOUNT, getNonce: async () => 9n } })
        mockFetchLiveBalance.mockResolvedValue(1n)

        const warmup = warmSpend()

        await expect(warmup?.nonce).resolves.toBe(9n)
        await expect(warmup?.smartBalance).resolves.toBe(1n)
    })

    it('warms nothing in demo mode', () => {
        mockDemoMode = true
        expect(warmSpend()).toBeNull()
        expect(mockGetClientForChain).not.toHaveBeenCalled()
        expect(mockFetchLiveBalance).not.toHaveBeenCalled()
    })

    it('warms nothing while the wallet client is not ready', () => {
        mockGetClientForChain.mockImplementation(() => {
            throw new Error('No client found for chain 42161')
        })
        expect(warmSpend()).toBeNull()

        mockGetClientForChain.mockReturnValue({ account: undefined })
        expect(warmSpend()).toBeNull()
        expect(mockFetchLiveBalance).not.toHaveBeenCalled()
    })
})
