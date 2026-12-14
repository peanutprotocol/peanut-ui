/**
 * TASK-25863: a spend handed an op prepared before the tap, and a gate the op waits on after its
 * signature. Only a smart-only spend takes either; with a usable op nothing is awaited before the prompt.
 */
import { renderHook, act } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { useSpendBundle } from '../useSpendBundle'
import { fetchLiveSmartUsdcBalance, resolveSpendStrategy, runCollateralSpendPreflight } from '../spendPreflight'
import { rainApi } from '@/services/rain'
import { spendMayHaveBroadcast } from '../spendBroadcast'
import { WalletChangedError, type PreparedUserOp } from '../preparedUserOp'
import { readNow, type SpendWarmup } from '../spendWarmup'

const ACCOUNT = '0x00000000000000000000000000000000000000a1'
const RECIPIENT = '0x00000000000000000000000000000000000000b2'

jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))
jest.mock('@/constants/zerodev.consts', () => ({
    PEANUT_WALLET_CHAIN: { id: 42161 },
    PEANUT_WALLET_TOKEN: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
    PEANUT_WALLET_TOKEN_DECIMALS: 6,
}))
// one client for the session: a handle prepared with it matches it
const mockClient = { account: { address: '0x00000000000000000000000000000000000000a1' } }
jest.mock('@/context/kernelClient.context', () => ({
    useKernelClient: () => ({
        getClientForChain: () => mockClient,
        rebuildClientForChain: jest.fn(),
        getPatchedSudoValidator: jest.fn(async () => ({})),
    }),
}))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: { accounts: [{ type: 'peanut-wallet', identifier: ACCOUNT }] } }),
}))
const mockHandleSendUserOpEncoded = jest.fn()
jest.mock('@/hooks/useZeroDev', () => ({
    useZeroDev: () => ({ handleSendUserOpEncoded: mockHandleSendUserOpEncoded }),
}))
jest.mock('@/context/ModalsContext', () => ({ useModalsContextOptional: () => undefined }))
jest.mock('@/hooks/useRainCardOverview', () => ({
    useRainCardOverview: () => ({
        overview: { status: { coordinatorAddress: '0xc0' }, cards: [{ id: 'c', status: 'ACTIVE' }] },
        refetch: jest.fn(),
    }),
    RAIN_CARD_OVERVIEW_QUERY_KEY: 'rain-card-overview',
}))
const mockGrant = jest.fn()
jest.mock('../useGrantSessionKey', () => ({ useGrantSessionKey: () => ({ grant: () => mockGrant() }) }))
jest.mock('@/app/actions/clients', () => ({ peanutPublicClient: {} }))
jest.mock('../mixedEphemeralSpend', () => ({ tryMixedEphemeralSpend: jest.fn() }))
let mockDemoMode = false
jest.mock('@/utils/demo', () => ({ isDemoMode: () => mockDemoMode }))
const mockDebitDemo = jest.fn()
jest.mock('@/utils/demo-balance', () => ({ debitDemoBalance: (amount: bigint) => mockDebitDemo(amount) }))
jest.mock('@/services/rain', () => ({
    RainCooldownError: class RainCooldownError extends Error {},
    rainApi: {
        prepareWithdrawal: jest.fn(),
        cancelPreparation: jest.fn(),
        submitWithdrawal: jest.fn(),
        stampWithdrawal: jest.fn(),
        refreshControllerAddress: jest.fn(),
    },
}))
jest.mock('../spendPreflight', () => ({
    ...jest.requireActual('../spendPreflight'),
    resolveSpendStrategy: jest.fn(),
    runCollateralSpendPreflight: jest.fn(),
    fetchLiveSmartUsdcBalance: jest.fn(),
}))

const mockResolveSpendStrategy = resolveSpendStrategy as jest.Mock
const mockPreflight = runCollateralSpendPreflight as jest.Mock
const mockLiveBalance = fetchLiveSmartUsdcBalance as jest.Mock
const AMOUNT = 8_062_211n
const CALL = { to: RECIPIENT as `0x${string}`, value: 0n, data: '0x' as `0x${string}` }
const HANDLE: PreparedUserOp = {
    client: mockClient,
    callData: '0xencoded',
    op: { nonce: 7n } as PreparedUserOp['op'],
    preparedAt: Date.now(),
}
const warmup = (smartBalance: Promise<bigint | undefined>, client: object = mockClient): SpendWarmup => ({
    client,
    startedAt: Date.now(),
    smartBalance,
    nonce: Promise.resolve(7n),
})
type SendOptions = {
    prepared?: PreparedUserOp | null
    gate?: () => Promise<void>
    warm?: SpendWarmup | null
    refuseBeforePrompt?: () => void
}
const sendOptions = (): SendOptions | undefined => mockHandleSendUserOpEncoded.mock.calls.at(-1)?.[2]
/** The wallet's side: the check before the prompt, the prompt and signature, then the gate, then the send. */
const walletPrompt = jest.fn()
const walletSend = jest.fn()
const signThenGate = async (_calls: unknown, _chain: unknown, options: SendOptions) => {
    options.refuseBeforePrompt?.()
    walletPrompt()
    await options.gate?.()
    walletSend()
    return { userOpHash: '0xop', receipt: null }
}

let queryClient: QueryClient
const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
)

async function spend(input: Record<string, unknown>) {
    const { result } = renderHook(() => useSpendBundle(), { wrapper })
    let caught: unknown
    await act(async () => {
        await result.current
            .spend({
                requiredUsdcAmount: AMOUNT,
                rainSpendingPower: 0n,
                kind: 'QR_PAY',
                subsequentCalls: [CALL],
                ...input,
            })
            .catch((error: unknown) => {
                caught = error
            })
    })
    return caught
}

beforeEach(() => {
    jest.clearAllMocks()
    mockDemoMode = false
    queryClient = new QueryClient()
    mockPreflight.mockImplementation(async ({ kernelClient }) => kernelClient)
    mockResolveSpendStrategy.mockResolvedValue({ strategy: 'smart-only', smartBalance: AMOUNT })
    mockHandleSendUserOpEncoded.mockImplementation(signThenGate)
})

describe('useSpendBundle — a prepared op and the gate before the send', () => {
    it('with a usable op, routes nothing, checks no card and asks the prompt before any read answers', async () => {
        mockHandleSendUserOpEncoded.mockResolvedValue({ userOpHash: '0xop', receipt: null })
        const onStrategyDecided = jest.fn()
        const warm = warmup(new Promise(() => {}))

        await spend({ prepared: HANDLE, warm, onStrategyDecided, gate: jest.fn() })

        expect(mockResolveSpendStrategy).not.toHaveBeenCalled()
        expect(mockPreflight).not.toHaveBeenCalled()
        expect(rainApi.refreshControllerAddress).not.toHaveBeenCalled()
        expect(onStrategyDecided).toHaveBeenCalledWith('smart-only')
        expect(sendOptions()).toMatchObject({ prepared: HANDLE, warm, gate: expect.any(Function) })
    })

    it('the gate refuses when the balance read at the tap no longer covers the spend, and the caller’s check never runs', async () => {
        const gate = jest.fn(async () => undefined)

        const caught = await spend({ prepared: HANDLE, warm: warmup(Promise.resolve(AMOUNT - 1n)), gate })

        expect(caught).toBeInstanceOf(WalletChangedError)
        expect(spendMayHaveBroadcast(caught)).toBe(false)
        expect(gate).not.toHaveBeenCalled()
        expect(walletSend).not.toHaveBeenCalled()
    })

    it('the gate refuses when the balance could not be read', async () => {
        const caught = await spend({ prepared: HANDLE, warm: warmup(Promise.resolve(undefined)), gate: jest.fn() })

        expect(caught).toBeInstanceOf(WalletChangedError)
        expect(walletSend).not.toHaveBeenCalled()
    })

    it('with the balance covered, the caller’s check runs and the op is sent once', async () => {
        const order: string[] = []
        walletSend.mockImplementation(() => order.push('send'))

        await spend({
            prepared: HANDLE,
            warm: warmup(Promise.resolve(AMOUNT)),
            gate: async () => {
                order.push('caller')
            },
        })

        expect(order).toEqual(['caller', 'send'])
        expect(mockLiveBalance).not.toHaveBeenCalled()
    })

    it('a caller’s refusal reaches the caller as it is, untagged', async () => {
        const refusal = new Error('the open refused')

        const caught = await spend({
            prepared: HANDLE,
            warm: warmup(Promise.resolve(AMOUNT)),
            gate: async () => {
                throw refusal
            },
        })

        expect(caught).toBe(refusal)
        expect(spendMayHaveBroadcast(caught)).toBe(false)
        expect(walletSend).not.toHaveBeenCalled()
    })

    it('reads the balance live at the tap when the warm-up was made for another client', async () => {
        mockLiveBalance.mockResolvedValue(AMOUNT)

        await spend({ prepared: HANDLE, warm: warmup(Promise.resolve(0n), {}), gate: jest.fn(async () => undefined) })

        expect(mockLiveBalance).toHaveBeenCalledWith(queryClient, ACCOUNT)
        expect(walletSend).toHaveBeenCalledTimes(1)
    })

    it('an op prepared with another client is not used: the spend routes as today and the caller’s check still holds the send', async () => {
        const gate = jest.fn(async () => undefined)

        await spend({ prepared: { ...HANDLE, client: {} }, warm: warmup(Promise.resolve(0n)), gate })

        expect(mockResolveSpendStrategy).toHaveBeenCalledTimes(1)
        expect(sendOptions()?.prepared).toBeNull()
        expect(gate).toHaveBeenCalledTimes(1)
        expect(walletSend).toHaveBeenCalledTimes(1)
    })

    it.each(['mixed', 'collateral-only'])(
        'a %s spend never takes a gate: it refuses before anything is prepared, signed or granted',
        async (strategy) => {
            mockResolveSpendStrategy.mockResolvedValue({ strategy, smartBalance: 0n })

            const caught = await spend({ gate: jest.fn(), recipient: RECIPIENT, subsequentCalls: [] })

            expect(caught).toBeInstanceOf(WalletChangedError)
            expect(mockHandleSendUserOpEncoded).not.toHaveBeenCalled()
            expect(rainApi.prepareWithdrawal).not.toHaveBeenCalled()
            expect(rainApi.refreshControllerAddress).not.toHaveBeenCalled()
            expect(mockGrant).not.toHaveBeenCalled()
        }
    )

    it.each(['mixed', 'collateral-only'])(
        'a %s spend handed a prepared op it cannot use refuses before anything is prepared, signed or granted',
        async (strategy) => {
            mockResolveSpendStrategy.mockResolvedValue({ strategy, smartBalance: 0n })

            const caught = await spend({
                prepared: { ...HANDLE, client: {} },
                recipient: RECIPIENT,
                subsequentCalls: [],
            })

            expect(caught).toBeInstanceOf(WalletChangedError)
            expect(mockHandleSendUserOpEncoded).not.toHaveBeenCalled()
            expect(rainApi.prepareWithdrawal).not.toHaveBeenCalled()
            expect(mockGrant).not.toHaveBeenCalled()
        }
    )

    it('in demo mode, a gate that rejects rejects the simulated spend, and nothing is debited', async () => {
        mockDemoMode = true
        const refusal = new Error('the open refused')

        const caught = await spend({
            gate: async () => {
                throw refusal
            },
        })

        expect(caught).toBe(refusal)
        expect(mockDebitDemo).not.toHaveBeenCalled()
    })

    it('in demo mode, a gate that passes is awaited before the simulated spend', async () => {
        mockDemoMode = true
        const gate = jest.fn(async () => undefined)

        expect(await spend({ gate })).toBeUndefined()

        expect(gate).toHaveBeenCalledTimes(1)
        expect(mockDebitDemo).toHaveBeenCalledWith(AMOUNT)
    })

    // C7 (review 2026-12-13): the tap's balance read is checked before the prompt when it has already answered
    describe('the tap’s balance read, before the prompt', () => {
        /** A warm-up whose balance read has answered `value` by the time the spend starts. */
        const answered = async (value: bigint) => {
            const read = readNow(async () => value)
            await read
            return warmup(read)
        }

        it('answered and short: no prompt, the same typed error, nothing sent', async () => {
            const gate = jest.fn(async () => undefined)

            const caught = await spend({ prepared: HANDLE, warm: await answered(AMOUNT - 1n), gate })

            expect(caught).toBeInstanceOf(WalletChangedError)
            expect(spendMayHaveBroadcast(caught)).toBe(false)
            expect(walletPrompt).not.toHaveBeenCalled()
            expect(gate).not.toHaveBeenCalled()
            expect(walletSend).not.toHaveBeenCalled()
        })

        it('answered and enough: the prompt at once, and the op is sent', async () => {
            await spend({ prepared: HANDLE, warm: await answered(AMOUNT), gate: jest.fn(async () => undefined) })

            expect(walletPrompt).toHaveBeenCalledTimes(1)
            expect(walletSend).toHaveBeenCalledTimes(1)
        })

        it('not answered yet: the prompt at once, and the check after the signature', async () => {
            let answer!: (value: bigint) => void
            const read = readNow(() => new Promise<bigint>((resolve) => (answer = resolve)))
            let promptedBeforeAnswer = false
            walletPrompt.mockImplementationOnce(() => {
                promptedBeforeAnswer = true
                answer(AMOUNT - 1n)
            })

            const caught = await spend({ prepared: HANDLE, warm: warmup(read), gate: jest.fn() })

            expect(promptedBeforeAnswer).toBe(true)
            expect(caught).toBeInstanceOf(WalletChangedError)
            expect(walletSend).not.toHaveBeenCalled()
        })
    })

    it('a spend with neither sends the smart-only op as before', async () => {
        await spend({})

        expect(mockResolveSpendStrategy).toHaveBeenCalledTimes(1)
        expect(sendOptions()?.prepared).toBeFalsy()
        expect(sendOptions()?.gate).toBeUndefined()
        expect(walletSend).toHaveBeenCalledTimes(1)
    })
})
