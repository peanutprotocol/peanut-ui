/** @jest-environment jsdom */
import { renderHook } from '@testing-library/react'
import type { SpendWarmup } from '../spendWarmup'
import type { PreparedUserOp } from '../preparedUserOp'

const WALLET_ADDRESS = '0x1111111111111111111111111111111111111111'

jest.mock('@/constants/zerodev.consts', () => ({
    PEANUT_WALLET_TOKEN: '0x1234567890123456789012345678901234567890',
    PEANUT_WALLET_TOKEN_DECIMALS: 6,
    PEANUT_WALLET_CHAIN: { id: 42161 },
}))
jest.mock('../useBalance', () => ({ useBalance: () => ({ data: 0n, refetch: jest.fn() }) }))
jest.mock('../../useRainCardOverview', () => ({
    useRainCardOverview: () => ({ overview: { balance: { spendingPower: 0 } }, refetch: jest.fn() }),
    RAIN_CARD_OVERVIEW_QUERY_KEY: 'rain-card-overview',
}))
jest.mock('@tanstack/react-query', () => ({ useIsFetching: () => 0 }))
const mockHandleSend = jest.fn()
jest.mock('../../useZeroDev', () => ({
    useZeroDev: () => ({ address: WALLET_ADDRESS, isKernelClientReady: true, handleSendUserOpEncoded: mockHandleSend }),
}))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({
        user: { user: { userId: 'u1' }, accounts: [{ type: 'peanut-wallet', identifier: WALLET_ADDRESS }] },
    }),
}))
jest.mock('../useSendMoney', () => ({ useSendMoney: () => ({ mutateAsync: jest.fn() }) }))
const mockSpend = jest.fn()
jest.mock('../useSpendBundle', () => ({ useSpendBundle: () => ({ spend: mockSpend }) }))
jest.mock('@/utils/demo', () => ({ isDemoMode: () => false }))
jest.mock('@/utils/demo-balance', () => ({ useDemoBalanceUnits: () => undefined }))

import { useWallet } from '../useWallet'

const CALL = { to: '0x0000000000000000000000000000000000000002', data: '0x' }

describe('useWallet.sendTransactions', () => {
    beforeEach(() => {
        mockSpend.mockReset().mockResolvedValue({ strategy: 'smart-only', userOpHash: '0xop' })
        mockHandleSend.mockReset().mockResolvedValue({ userOpHash: '0xop', receipt: null })
    })

    // TASK-25863
    it("hands a spend the Pay tap's warm-up and its prompt mark", async () => {
        const warm = {} as SpendWarmup
        const onPrepared = jest.fn()
        const { result } = renderHook(() => useWallet())

        await result.current.sendTransactions([CALL], { requiredUsdcAmount: 1n, kind: 'QR_PAY', warm, onPrepared })

        expect(mockSpend).toHaveBeenCalledWith(expect.objectContaining({ warm, onPrepared }))
    })

    it('hands a spend the op prepared before the tap and the gate its send waits on', async () => {
        const prepared = {} as PreparedUserOp
        const gate = jest.fn()
        const { result } = renderHook(() => useWallet())

        await result.current.sendTransactions([CALL], { requiredUsdcAmount: 1n, kind: 'QR_PAY', prepared, gate })

        expect(mockSpend).toHaveBeenCalledWith(expect.objectContaining({ prepared, gate }))
    })

    it('a spend without them reads everything as before', async () => {
        const { result } = renderHook(() => useWallet())

        await result.current.sendTransactions([CALL], { requiredUsdcAmount: 1n, kind: 'QR_PAY' })

        expect(mockSpend.mock.calls[0][0].warm).toBeUndefined()
        expect(mockSpend.mock.calls[0][0].onPrepared).toBeUndefined()
    })

    // a send without requiredUsdcAmount is a plain op with no gate: it must refuse one, never drop it
    it.each([
        ['a gate', { gate: async () => undefined }],
        ['a prepared op', { prepared: {} as PreparedUserOp }],
    ])('refuses %s on a send that cannot hold it, before anything is signed or sent', async (_label, option) => {
        const { result } = renderHook(() => useWallet())

        await expect(result.current.sendTransactions([CALL], option)).rejects.toThrow()

        expect(mockHandleSend).not.toHaveBeenCalled()
        expect(mockSpend).not.toHaveBeenCalled()
    })
})
