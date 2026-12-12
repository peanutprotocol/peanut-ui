/**
 * TASK-21815 review — the REAL handleSendUserOpEncoded must fire
 * onBroadcastAttempt at the transport boundary: encode, preparation, and
 * signature failures leave the marker untouched; a transport rejection
 * observes it exactly once, fired before the send.
 */
import { renderHook } from '@testing-library/react'
import { useZeroDev } from '../useZeroDev'
import { SPEND_WARMUP_MAX_AGE_MS, type SpendWarmup } from '@/hooks/wallet/spendWarmup'

jest.mock('@/hooks/useZeroDevFlow', () => ({
    useZeroDevFlow: () => ({
        isKernelClientReady: true,
        isRegistering: false,
        isLoggingIn: false,
        isSendingUserOp: false,
        address: undefined,
    }),
    zeroDevFlowActions: {
        reset: jest.fn(),
        setIsKernelClientReady: jest.fn(),
        setIsRegistering: jest.fn(),
        setIsLoggingIn: jest.fn(),
        setIsSendingUserOp: jest.fn(),
        setAddress: jest.fn(),
    },
}))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: null, fetchUser: jest.fn() }) }))
const fakeClient: Record<string, jest.Mock | { encodeCalls: jest.Mock; signUserOperation: jest.Mock }> = {} as never
jest.mock('@/context/kernelClient.context', () => ({
    useKernelClient: () => ({
        setWebAuthnKey: jest.fn(),
        getClientForChain: () => fakeClient,
        ensureClientForChain: jest.fn(async () => undefined),
    }),
}))
let mockDemoMode = false
jest.mock('@/utils/demo', () => ({ isDemoMode: () => mockDemoMode }))
afterEach(() => {
    mockDemoMode = false
})
jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn() }))
jest.mock('@/services/invites', () => ({ invitesApi: {} }))
jest.mock('@/services/badge-campaigns', () => ({}))

describe('handleSendUserOpEncoded — real broadcast boundary', () => {
    function wireClient(overrides: { encode?: jest.Mock; prepare?: jest.Mock; sign?: jest.Mock; send?: jest.Mock }) {
        const encode = overrides.encode ?? jest.fn(async () => '0xencoded')
        const prepare = overrides.prepare ?? jest.fn(async () => ({ callData: '0xencoded', callGasLimit: 1n }))
        const sign = overrides.sign ?? jest.fn(async () => `0x${'e'.repeat(130)}`)
        const send = overrides.send ?? jest.fn(async () => '0x' + 'f'.repeat(64))
        fakeClient.account = { encodeCalls: encode, signUserOperation: sign } as never
        fakeClient.prepareUserOperation = prepare
        fakeClient.sendUserOperation = send
        fakeClient.waitForUserOperationReceipt = jest.fn(async () => ({
            success: true,
            receipt: { status: 'success' },
        }))
        return { encode, prepare, sign, send }
    }

    const calls = [
        { to: '0x0000000000000000000000000000000000000001' as `0x${string}`, value: 0n, data: '0x' as `0x${string}` },
    ]

    it('simulates a demo payment without encoding, signing, or broadcasting a transaction', async () => {
        mockDemoMode = true
        const { encode, prepare, sign, send } = wireClient({})
        const marker = jest.fn()
        const { result } = renderHook(() => useZeroDev())
        await expect(
            result.current.handleSendUserOpEncoded(calls, '42161', { onBroadcastAttempt: marker })
        ).resolves.toEqual({ userOpHash: `0x${'de'.repeat(32)}`, receipt: null })
        expect(encode).not.toHaveBeenCalled()
        expect(prepare).not.toHaveBeenCalled()
        expect(sign).not.toHaveBeenCalled()
        expect(send).not.toHaveBeenCalled()
        expect(marker).not.toHaveBeenCalled()
    })

    it.each([
        [
            'encode',
            () =>
                wireClient({
                    encode: jest.fn(async () => {
                        throw new Error('encode boom')
                    }),
                }),
        ],
        [
            'prepare',
            () =>
                wireClient({
                    prepare: jest.fn(async () => {
                        throw new Error('prepare boom')
                    }),
                }),
        ],
        [
            'sign',
            () =>
                wireClient({
                    sign: jest.fn(async () => {
                        throw new Error('sign boom')
                    }),
                }),
        ],
    ] as const)('a %s failure never fires the marker', async (_stage, wire) => {
        wire()
        const marker = jest.fn()
        const { result } = renderHook(() => useZeroDev())
        await expect(
            result.current.handleSendUserOpEncoded(calls, '42161', { onBroadcastAttempt: marker })
        ).rejects.toThrow('boom')
        expect(marker).not.toHaveBeenCalled()
    })

    it('a transport rejection observes the marker exactly once, fired before the send', async () => {
        const marker = jest.fn()
        const send = jest.fn(async () => {
            expect(marker).toHaveBeenCalledTimes(1)
            throw new Error('bundler down')
        })
        wireClient({ send })
        const { result } = renderHook(() => useZeroDev())
        await expect(
            result.current.handleSendUserOpEncoded(calls, '42161', { onBroadcastAttempt: marker })
        ).rejects.toThrow('bundler down')
        expect(send).toHaveBeenCalledTimes(1)
        expect(marker).toHaveBeenCalledTimes(1)
    })

    // TASK-25863: the nonce read at the Pay tap stands in for viem's own read
    describe('with a warm-up from the Pay tap', () => {
        const warmup = (overrides: Partial<SpendWarmup> = {}): SpendWarmup => ({
            client: fakeClient,
            startedAt: Date.now(),
            smartBalance: Promise.resolve(1n),
            nonce: Promise.resolve(7n),
            ...overrides,
        })

        it('with no options, prepares exactly as before', async () => {
            const { prepare } = wireClient({})
            const { result } = renderHook(() => useZeroDev())
            await result.current.handleSendUserOpEncoded(calls, '42161')
            expect(prepare).toHaveBeenCalledTimes(1)
            expect(Object.keys(prepare.mock.calls[0][0])).toEqual(['account', 'callData'])
            expect(prepare.mock.calls[0][0]).toEqual({ account: fakeClient.account, callData: '0xencoded' })
        })

        it('prepares with the warm nonce, so viem reads none of its own', async () => {
            const { prepare } = wireClient({})
            const { result } = renderHook(() => useZeroDev())
            await result.current.handleSendUserOpEncoded(calls, '42161', { warm: warmup() })
            expect(prepare).toHaveBeenCalledWith({ account: fakeClient.account, callData: '0xencoded', nonce: 7n })
        })

        it.each([
            ['the warm nonce read failed', () => warmup({ nonce: Promise.resolve(undefined) })],
            ['the warm-up is older than 10 s', () => warmup({ startedAt: Date.now() - 10_001 })],
            ['the warm-up was made for another client', () => warmup({ client: {} })],
        ])('leaves the nonce to viem when %s', async (_label, warm) => {
            const { prepare } = wireClient({})
            const { result } = renderHook(() => useZeroDev())
            await result.current.handleSendUserOpEncoded(calls, '42161', { warm: warm() })
            expect(Object.keys(prepare.mock.calls[0][0])).toEqual(['account', 'callData'])
        })

        describe('when the warm nonce settles while the send waits on it', () => {
            let now = 0
            let clock: jest.SpyInstance
            beforeEach(() => {
                now = 1_000
                clock = jest.spyOn(Date, 'now').mockImplementation(() => now)
            })
            afterEach(() => clock.mockRestore())

            const sendWhenNonceSettlesAt = async (settledAt: number) => {
                const { prepare } = wireClient({})
                let settle!: (nonce: bigint) => void
                const nonce = new Promise<bigint | undefined>((resolve) => (settle = resolve))
                const { result } = renderHook(() => useZeroDev())
                const sent = result.current.handleSendUserOpEncoded(calls, '42161', {
                    warm: warmup({ startedAt: 1_000, nonce }),
                })
                // every step before the nonce is a settled mock: one macrotask brings the send to it
                await new Promise((resolve) => setTimeout(resolve, 0))
                now = settledAt
                settle(7n)
                await sent
                return prepare
            }

            it('prepares with a warm nonce that settled within the 10 s', async () => {
                const prepare = await sendWhenNonceSettlesAt(1_000 + SPEND_WARMUP_MAX_AGE_MS)
                expect(prepare).toHaveBeenCalledWith({ account: fakeClient.account, callData: '0xencoded', nonce: 7n })
            })

            it('leaves the nonce to viem when the warm nonce settled after the 10 s', async () => {
                const prepare = await sendWhenNonceSettlesAt(1_001 + SPEND_WARMUP_MAX_AGE_MS)
                expect(Object.keys(prepare.mock.calls[0][0])).toEqual(['account', 'callData'])
            })
        })

        it('says the op is prepared after the prepare and before the passkey signs it', async () => {
            const order: string[] = []
            wireClient({
                prepare: jest.fn(async () => {
                    order.push('prepare')
                    return { callData: '0xencoded' }
                }),
                sign: jest.fn(async () => {
                    order.push('sign')
                    return `0x${'e'.repeat(130)}`
                }),
            })
            const { result } = renderHook(() => useZeroDev())
            await result.current.handleSendUserOpEncoded(calls, '42161', { onPrepared: () => order.push('prepared') })
            expect(order).toEqual(['prepare', 'prepared', 'sign'])
        })
    })
})
