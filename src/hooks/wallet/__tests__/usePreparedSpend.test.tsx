/** @jest-environment jsdom */
import { renderHook } from '@testing-library/react'
import type { SpendWarmup } from '../spendWarmup'

jest.mock('@/constants/zerodev.consts', () => ({ PEANUT_WALLET_CHAIN: { id: 42161 } }))
const mockClient = { account: {} }
const mockGetClientForChain = jest.fn((): object => mockClient)
jest.mock('@/context/kernelClient.context', () => ({
    useKernelClient: () => ({ getClientForChain: () => mockGetClientForChain() }),
}))
const mockPrepareUserOp = jest.fn()
const mockSend = jest.fn()
jest.mock('@/hooks/useZeroDev', () => ({
    useZeroDev: () => ({ prepareUserOp: mockPrepareUserOp, handleSendUserOpEncoded: mockSend }),
}))
const mockWarmSpend = jest.fn()
jest.mock('../useSpendWarmup', () => ({ useSpendWarmup: () => ({ warmSpend: () => mockWarmSpend() }) }))

import { usePreparedSpend } from '../usePreparedSpend'

const AMOUNT = 8_062_211n
const TXS = [
    { to: '0x00000000000000000000000000000000000000a1', data: '0x01' },
    { to: '0x00000000000000000000000000000000000000b2', data: '0x02' },
]
const warmup = (smartBalance: bigint | undefined): SpendWarmup => ({
    client: mockClient,
    startedAt: Date.now(),
    smartBalance: Promise.resolve(smartBalance),
    nonce: Promise.resolve(7n),
})

describe('usePreparedSpend', () => {
    const hook = () => renderHook(() => usePreparedSpend()).result.current

    beforeEach(() => {
        jest.clearAllMocks()
        mockGetClientForChain.mockReturnValue(mockClient)
    })

    it('prepares the op of a smart-only spend from the warm reads, for the calls the send encodes', async () => {
        const warm = warmup(AMOUNT)
        mockWarmSpend.mockReturnValue(warm)
        const handle = { client: mockClient, callData: '0xcd', op: { nonce: 7n }, preparedAt: 1 }
        mockPrepareUserOp.mockResolvedValue(handle)

        await expect(hook().prepare(TXS, { requiredUsdcAmount: AMOUNT })).resolves.toBe(handle)

        expect(mockPrepareUserOp).toHaveBeenCalledWith(
            [
                { to: TXS[0].to, value: 0n, data: '0x01' },
                { to: TXS[1].to, value: 0n, data: '0x02' },
            ],
            '42161',
            { warm }
        )
        // preparing signs and sends nothing
        expect(mockSend).not.toHaveBeenCalled()
    })

    it.each([
        ['the wallet’s own USDC does not cover the spend (a card spend)', AMOUNT - 1n],
        ['the balance could not be read', undefined],
    ])('prepares nothing when %s', async (_label, balance) => {
        mockWarmSpend.mockReturnValue(warmup(balance))

        await expect(hook().prepare(TXS, { requiredUsdcAmount: AMOUNT })).resolves.toBeNull()
        expect(mockPrepareUserOp).not.toHaveBeenCalled()
    })

    it('prepares nothing in demo mode or while the wallet is not ready', async () => {
        mockWarmSpend.mockReturnValue(null)

        await expect(hook().prepare(TXS, { requiredUsdcAmount: AMOUNT })).resolves.toBeNull()
        expect(mockPrepareUserOp).not.toHaveBeenCalled()
    })

    it('a failed preparation resolves to null and never throws', async () => {
        mockWarmSpend.mockReturnValue(warmup(AMOUNT))
        mockPrepareUserOp.mockRejectedValue(new Error('paymaster down'))

        await expect(hook().prepare(TXS, { requiredUsdcAmount: AMOUNT })).resolves.toBeNull()
    })

    it('a prepared op is current only for the client that prepared it, while it is young enough', () => {
        const handle = { client: mockClient, callData: '0xcd' as const, op: { nonce: 7n }, preparedAt: Date.now() }
        const { isCurrent } = hook()

        expect(isCurrent(handle as never)).toBe(true)
        expect(isCurrent({ ...handle, preparedAt: Date.now() - 120_001 } as never)).toBe(false)
        mockGetClientForChain.mockReturnValue({ account: {} })
        expect(isCurrent(handle as never)).toBe(false)
        mockGetClientForChain.mockImplementation(() => {
            throw new Error('No client found for chain 42161')
        })
        expect(isCurrent(handle as never)).toBe(false)
    })
})
