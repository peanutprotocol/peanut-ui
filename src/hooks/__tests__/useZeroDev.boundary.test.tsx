/**
 * TASK-21815 review — the REAL handleSendUserOpEncoded must fire
 * onBroadcastAttempt at the transport boundary: encode, preparation, and
 * signature failures leave the marker untouched; a transport rejection
 * observes it exactly once, fired before the send.
 */
import { renderHook } from '@testing-library/react'
import { RpcRequestError } from 'viem'
import { useZeroDev } from '../useZeroDev'
import { zeroDevFlowActions } from '@/hooks/useZeroDevFlow'
import { USER_OP_ENTRY_POINT } from '@/constants/zerodev.consts'
import { SPEND_WARMUP_MAX_AGE_MS, type SpendWarmup } from '@/hooks/wallet/spendWarmup'
import { WalletChangedError, type PreparedUserOp } from '@/hooks/wallet/preparedUserOp'
import { PAYMASTER_PREVIEW_CONTEXT, sponsorUserOperationArgs } from '@/hooks/wallet/paymasterSponsorship'
import { InvalidSponsorshipResponseError } from '@/hooks/wallet/sponsorshipRefresh'
import { spendMayHaveBroadcast } from '@/hooks/wallet/spendBroadcast'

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
        const prepare: jest.Mock =
            overrides.prepare ?? jest.fn(async () => ({ callData: '0xencoded', callGasLimit: 1n }))
        const sign = overrides.sign ?? jest.fn(async () => `0x${'e'.repeat(130)}`)
        const send = overrides.send ?? jest.fn(async () => '0x' + 'f'.repeat(64))
        fakeClient.account = { encodeCalls: encode, signUserOperation: sign } as never
        // viem's prepareUserOperation with the kernel client's one paymaster callback: called once per
        // preparation, with the request's paymaster context or else the client's, its answer merged into the op
        fakeClient.prepareUserOperation = jest.fn(async (request: { paymasterContext?: unknown }) => {
            const op = await prepare(request)
            const paymaster = fakeClient.paymaster as unknown as { getPaymasterData: jest.Mock } | undefined
            if (!paymaster) return op
            const sponsorship = await paymaster.getPaymasterData({
                chainId: 42161,
                entryPointAddress: USER_OP_ENTRY_POINT.address,
                context: request.paymasterContext || fakeClient.paymasterContext,
                ...op,
            })
            return { ...op, ...sponsorship }
        })
        Object.assign(fakeClient, { paymaster: undefined, paymasterContext: undefined })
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

    it('waits for the operation reservation and stops on refusal', async () => {
        const send = jest.fn()
        wireClient({ send })
        const { result } = renderHook(() => useZeroDev())
        await expect(
            result.current.handleSendUserOpEncoded(calls, '42161', {
                onBroadcastAttempt: async () => {
                    throw new Error('hold lost')
                },
            })
        ).rejects.toThrow('hold lost')
        expect(send).not.toHaveBeenCalled()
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

    // TASK-25863: an op prepared while the user reads the review, and a gate between the signature and the send
    describe('a prepared op and the gate before the send', () => {
        const OP = { nonce: 7n, callData: '0xencoded', callGasLimit: 1n }
        const SIGNATURE = `0x${'e'.repeat(130)}`
        const handle = (overrides: Partial<PreparedUserOp> = {}): PreparedUserOp => ({
            client: fakeClient,
            callData: '0xencoded',
            op: OP as unknown as PreparedUserOp['op'],
            preparedAt: Date.now(),
            ...overrides,
        })
        const warmup = (nonce: Promise<bigint | undefined>): SpendWarmup => ({
            client: fakeClient,
            startedAt: Date.now(),
            smartBalance: Promise.resolve(1n),
            nonce,
        })
        // the one consuming sponsorship a prepared op takes at the tap, and the op it signs with it
        const SPONSORSHIP = {
            paymaster: '0x1111111111111111111111111111111111111111',
            paymasterData: '0xabcd',
            paymasterVerificationGasLimit: 5n,
            paymasterPostOpGasLimit: 6n,
            callGasLimit: 2n,
            verificationGasLimit: 3n,
            preVerificationGas: 4n,
        }
        const SPONSORED = { ...OP, ...SPONSORSHIP }
        /**
         * The client, with the account's live nonce read and its paymaster: the kernel client's callback,
         * which asks the ZeroDev paymaster with `sponsorUserOperationArgs` and gets `sponsor`'s answer.
         */
        const wire = (
            overrides: Parameters<typeof wireClient>[0] = {},
            liveNonce: () => Promise<bigint> = async () => 7n,
            sponsor: () => Promise<unknown> = async () => SPONSORSHIP
        ) => {
            const wired = wireClient(overrides)
            const getNonce = jest.fn(liveNonce)
            Object.assign(fakeClient.account as object, { getNonce })
            // every request the paymaster saw, as the ZeroDev paymaster client sends it
            const requests: ReturnType<typeof sponsorUserOperationArgs>[] = []
            const getPaymasterData = jest.fn(async (userOperation: Record<string, unknown>) => {
                requests.push(sponsorUserOperationArgs(userOperation))
                return sponsor()
            })
            Object.assign(fakeClient, { paymaster: { getPaymasterData }, paymasterContext: undefined })
            const consuming = () => requests.filter((request) => request.shouldConsume)
            return { ...wired, getNonce, getPaymasterData, requests, consuming }
        }

        it('prepareUserOp fills the op for the calls on a preview sponsorship, with the warm nonce, and consumes, signs, sends and flags nothing', async () => {
            const { encode, prepare, sign, send, requests, consuming } = wire()
            const sending = zeroDevFlowActions.setIsSendingUserOp as jest.Mock
            sending.mockClear()
            const { result } = renderHook(() => useZeroDev())

            const prepared = await result.current.prepareUserOp(calls, '42161', { warm: warmup(Promise.resolve(7n)) })

            expect(encode).toHaveBeenCalledWith(calls)
            expect(prepare).toHaveBeenCalledWith({
                account: fakeClient.account,
                callData: '0xencoded',
                nonce: 7n,
                paymasterContext: PAYMASTER_PREVIEW_CONTEXT,
            })
            // a preparation never sent uses no sponsorship policy: the paymaster saw one preview request
            expect(requests).toHaveLength(1)
            expect(consuming()).toHaveLength(0)
            expect(prepared).toEqual({
                client: fakeClient,
                callData: '0xencoded',
                op: { callData: '0xencoded', ...SPONSORSHIP },
                preparedAt: expect.any(Number),
            })
            expect(sign).not.toHaveBeenCalled()
            expect(send).not.toHaveBeenCalled()
            expect(sending).not.toHaveBeenCalled()
        })

        it('with a usable op, takes one consuming sponsorship, then asks the passkey before the nonce read answers', async () => {
            const { prepare, sign, send, getPaymasterData, requests, consuming } = wire()
            let nonce!: (value: bigint) => void
            const { result } = renderHook(() => useZeroDev())

            const sent = result.current.handleSendUserOpEncoded(calls, '42161', {
                prepared: handle(),
                warm: warmup(new Promise((resolve) => (nonce = resolve))),
            })
            await new Promise((resolve) => setTimeout(resolve, 0))

            // the tap's nonce read has not answered, and the prompt is already up, on the consumed sponsorship
            expect(requests).toHaveLength(1)
            expect(consuming()).toHaveLength(1)
            expect(getPaymasterData).toHaveBeenCalledWith(
                expect.objectContaining({ ...OP, chainId: 42161, context: undefined })
            )
            expect(sign).toHaveBeenCalledWith(SPONSORED)
            expect(prepare).not.toHaveBeenCalled()
            expect(send).not.toHaveBeenCalled()

            nonce(7n)
            await sent
            expect(send).toHaveBeenCalledTimes(1)
            expect(consuming()).toHaveLength(1)
        })

        it('an op from prepareUserOp: the paymaster sees its preview, then exactly one consuming request, whose fields are signed', async () => {
            const CONSUMED = { ...SPONSORSHIP, paymasterData: '0xc0ffee', callGasLimit: 9n }
            const answers = [SPONSORSHIP, CONSUMED]
            const { prepare, sign, send, requests } = wire(
                { prepare: jest.fn(async () => ({ ...OP })) },
                async () => 7n,
                async () => answers.shift()
            )
            const { result } = renderHook(() => useZeroDev())

            const prepared = await result.current.prepareUserOp(calls, '42161')
            await result.current.handleSendUserOpEncoded(calls, '42161', { prepared })

            expect(prepare).toHaveBeenCalledTimes(1)
            expect(requests.map((request) => request.shouldConsume)).toEqual([false, true])
            expect(sign).toHaveBeenCalledTimes(1)
            expect(sign).toHaveBeenCalledWith({ ...OP, ...CONSUMED })
            expect(send).toHaveBeenCalledTimes(1)
        })

        it('a gate that rejects sends nothing, fires no broadcast mark, and throws its own error untagged', async () => {
            const { send } = wire()
            const marker = jest.fn()
            const refusal = new Error('the open refused')
            const { result } = renderHook(() => useZeroDev())

            const caught = await result.current
                .handleSendUserOpEncoded(calls, '42161', {
                    prepared: handle(),
                    onBroadcastAttempt: marker,
                    gate: async () => {
                        throw refusal
                    },
                })
                .catch((error: unknown) => error)

            expect(caught).toBe(refusal)
            expect(spendMayHaveBroadcast(caught)).toBe(false)
            expect(send).not.toHaveBeenCalled()
            expect(marker).not.toHaveBeenCalled()
        })

        it('a gate that resolves lets exactly one send go, of the op that was signed, after the signature', async () => {
            const order: string[] = []
            const { send } = wire({
                sign: jest.fn(async () => {
                    order.push('sign')
                    return SIGNATURE
                }),
                send: jest.fn(async () => {
                    order.push('send')
                    return '0x' + 'f'.repeat(64)
                }),
            })
            const { result } = renderHook(() => useZeroDev())

            await result.current.handleSendUserOpEncoded(calls, '42161', {
                prepared: handle(),
                onBroadcastAttempt: () => order.push('broadcast'),
                gate: async () => {
                    order.push('gate')
                },
            })

            expect(order).toEqual(['sign', 'gate', 'broadcast', 'send'])
            expect(send).toHaveBeenCalledTimes(1)
            expect(send).toHaveBeenCalledWith({
                ...SPONSORED,
                account: fakeClient.account,
                signature: SIGNATURE,
                parameters: [],
            })
        })

        it('a gate on a freshly prepared op runs after the signature too', async () => {
            const order: string[] = []
            wire({
                sign: jest.fn(async () => {
                    order.push('sign')
                    return SIGNATURE
                }),
            })
            const { result } = renderHook(() => useZeroDev())

            await result.current.handleSendUserOpEncoded(calls, '42161', {
                gate: async () => {
                    order.push('gate')
                },
                onBroadcastAttempt: () => order.push('broadcast'),
            })

            expect(order).toEqual(['sign', 'gate', 'broadcast'])
        })

        it.each([
            ['for other calls', () => handle({ callData: '0xother' })],
            ['made with another client', () => handle({ client: {} })],
            ['older than 120 s', () => handle({ preparedAt: Date.now() - 120_001 })],
        ])('ignores an op %s and prepares the op afresh', async (_label, stale) => {
            const { prepare, sign, getNonce, consuming } = wire()
            const { result } = renderHook(() => useZeroDev())

            await result.current.handleSendUserOpEncoded(calls, '42161', { prepared: stale() })

            expect(prepare).toHaveBeenCalledWith({ account: fakeClient.account, callData: '0xencoded' })
            expect(sign).toHaveBeenCalledWith({ callData: '0xencoded', ...SPONSORSHIP })
            // no prepared op, so no nonce check, and the fresh preparation's sponsorship is the one consuming request
            expect(getNonce).not.toHaveBeenCalled()
            expect(consuming()).toHaveLength(1)
        })

        it('with no paymaster on the client, nothing was asked, so the op is prepared afresh and signed', async () => {
            const { prepare, sign, send, getPaymasterData } = wire()
            Object.assign(fakeClient, { paymaster: undefined })
            const { result } = renderHook(() => useZeroDev())

            await result.current.handleSendUserOpEncoded(calls, '42161', { prepared: handle() })

            expect(getPaymasterData).not.toHaveBeenCalled()
            expect(prepare).toHaveBeenCalledWith({ account: fakeClient.account, callData: '0xencoded' })
            expect(sign).toHaveBeenCalledTimes(1)
            expect(sign).toHaveBeenCalledWith({ callData: '0xencoded', callGasLimit: 1n })
            expect(send).toHaveBeenCalledTimes(1)
        })

        const PAYMASTER_DOWN = new Error('paymaster down')
        const PAYMASTER_REFUSED = new RpcRequestError({
            body: {},
            error: { code: -32500, message: 'sponsorship refused' },
            url: 'https://paymaster.invalid',
        })
        it.each([
            [
                'the request is rejected',
                async () => {
                    throw PAYMASTER_DOWN
                },
                PAYMASTER_DOWN,
            ],
            [
                'the paymaster answers with an error',
                async () => {
                    throw PAYMASTER_REFUSED
                },
                PAYMASTER_REFUSED,
            ],
            [
                'the answer is malformed',
                async () => ({ callGasLimit: 'x' }),
                expect.any(InvalidSponsorshipResponseError),
            ],
        ])(
            'when the consuming sponsorship fails because %s, throws before the passkey, sends nothing and never asks again',
            async (_label, sponsor, expected) => {
                const { prepare, sign, send, consuming } = wire({}, async () => 7n, sponsor)
                const onPrepared = jest.fn()
                const gate = jest.fn(async () => undefined)
                const marker = jest.fn()
                const { result } = renderHook(() => useZeroDev())

                const caught = await result.current
                    .handleSendUserOpEncoded(calls, '42161', {
                        prepared: handle(),
                        onPrepared,
                        gate,
                        onBroadcastAttempt: marker,
                    })
                    .catch((error: unknown) => error)

                expect(caught).toEqual(expected)
                // provably not broadcast: the flows show they could not sign, and the next tap signs in today's order
                expect(spendMayHaveBroadcast(caught)).toBe(false)
                // the policy may be used already: one consuming request, and no fresh preparation asks again
                expect(consuming()).toHaveLength(1)
                expect(prepare).not.toHaveBeenCalled()
                expect(onPrepared).not.toHaveBeenCalled()
                expect(sign).not.toHaveBeenCalled()
                expect(gate).not.toHaveBeenCalled()
                expect(marker).not.toHaveBeenCalled()
                expect(send).not.toHaveBeenCalled()
            }
        )

        it.each([
            ['another op spent the nonce', async () => 8n],
            [
                'the nonce could not be read',
                async (): Promise<bigint> => {
                    throw new Error('rpc down')
                },
            ],
        ])('sends nothing when %s since the preparation, with a typed error', async (_label, liveNonce) => {
            const { send } = wire({}, liveNonce)
            const marker = jest.fn()
            const gate = jest.fn(async () => undefined)
            const { result } = renderHook(() => useZeroDev())

            const caught = await result.current
                .handleSendUserOpEncoded(calls, '42161', { prepared: handle(), onBroadcastAttempt: marker, gate })
                .catch((error: unknown) => error)

            expect(caught).toBeInstanceOf(WalletChangedError)
            expect(spendMayHaveBroadcast(caught)).toBe(false)
            expect(gate).not.toHaveBeenCalled()
            expect(marker).not.toHaveBeenCalled()
            expect(send).not.toHaveBeenCalled()
        })

        it('in demo mode, a gate that rejects rejects the simulated send', async () => {
            mockDemoMode = true
            const refusal = new Error('the open refused')
            const { result } = renderHook(() => useZeroDev())

            await expect(
                result.current.handleSendUserOpEncoded(calls, '42161', {
                    gate: async () => {
                        throw refusal
                    },
                })
            ).rejects.toBe(refusal)
        })

        it('in demo mode, a gate that passes is awaited before the simulated success', async () => {
            mockDemoMode = true
            const gate = jest.fn(async () => undefined)
            const { result } = renderHook(() => useZeroDev())

            await expect(result.current.handleSendUserOpEncoded(calls, '42161', { gate })).resolves.toEqual({
                userOpHash: `0x${'de'.repeat(32)}`,
                receipt: null,
            })
            expect(gate).toHaveBeenCalledTimes(1)
        })

        // C7 (review 2026-12-13): a check whose read already answered refuses before the passkey prompt
        it('a refusal before the prompt asks no passkey, sends nothing, fires no mark and throws its own error untagged', async () => {
            const { sign, send } = wire()
            const marker = jest.fn()
            const onPrepared = jest.fn()
            const refusal = new WalletChangedError()
            const { result } = renderHook(() => useZeroDev())

            const caught = await result.current
                .handleSendUserOpEncoded(calls, '42161', {
                    prepared: handle(),
                    onPrepared,
                    onBroadcastAttempt: marker,
                    refuseBeforePrompt: () => {
                        throw refusal
                    },
                })
                .catch((error: unknown) => error)

            expect(caught).toBe(refusal)
            expect(spendMayHaveBroadcast(caught)).toBe(false)
            expect(onPrepared).not.toHaveBeenCalled()
            expect(sign).not.toHaveBeenCalled()
            expect(send).not.toHaveBeenCalled()
            expect(marker).not.toHaveBeenCalled()
        })

        it('a check before the prompt that passes asks the passkey at once', async () => {
            const order: string[] = []
            const { send } = wire({
                sign: jest.fn(async () => {
                    order.push('sign')
                    return SIGNATURE
                }),
            })
            const { result } = renderHook(() => useZeroDev())

            await result.current.handleSendUserOpEncoded(calls, '42161', {
                prepared: handle(),
                refuseBeforePrompt: () => {
                    order.push('check')
                },
                onPrepared: () => order.push('prepared'),
            })

            expect(order).toEqual(['check', 'prepared', 'sign'])
            expect(send).toHaveBeenCalledTimes(1)
        })

        it('checks the nonce on the read the tap started, not one after the signature', async () => {
            const { getNonce, send } = wire({}, async () => 8n)
            const { result } = renderHook(() => useZeroDev())

            await result.current.handleSendUserOpEncoded(calls, '42161', {
                prepared: handle(),
                warm: warmup(Promise.resolve(7n)),
            })

            expect(getNonce).not.toHaveBeenCalled()
            expect(send).toHaveBeenCalledTimes(1)
        })
    })
})
