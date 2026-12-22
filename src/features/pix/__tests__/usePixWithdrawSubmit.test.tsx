/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { decodeFunctionData, erc20Abi, parseAbi } from 'viem'
import { ApiError } from '@/services/api-error'
import { markSpendMayHaveBroadcast } from '@/hooks/wallet/spendBroadcast'
import { PreparedPaymentRefusedError, WalletChangedError, type PreparedUserOp } from '@/hooks/wallet/preparedUserOp'
import { BALANCE_DECREASE, SEND_MONEY } from '@/constants/query.consts'
import { CeremonyTimeoutError } from '@/utils/passkeyCeremony.utils'

const USDC = '0xaf88d065e77c8cC2239327C5EDb3A432268e5831'
const BRIDGE = '0x10417734001162Ea139e8b044DFe28DbB8B28ad0'
const MINED = `0x${'ab'.repeat(32)}`

// general.utils reaches the viem clients, whose RPC-ranking timers keep the worker alive
jest.mock('@/app/actions/clients', () => ({}))
jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
jest.mock('posthog-js', () => ({ capture: jest.fn() }))
jest.mock('@/utils/sentry-lazy', () => ({ captureException: jest.fn() }))
const mockCaptureTriaged = jest.fn()
jest.mock('@/utils/network-triage', () => ({
    captureNetworkTriagedFailure: (...args: unknown[]) => mockCaptureTriaged(...args),
    isNetworkLayerFailure: () => false,
}))
jest.mock('@/constants/zerodev.consts', () => ({
    PEANUT_WALLET_CHAIN: { id: 42161 },
    PEANUT_WALLET_TOKEN: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
}))
jest.mock('@/hooks/useFriendlyError', () => ({
    useFriendlyError: () => (error: unknown) => `friendly: ${(error as Error).message}`,
}))
const mockFetchUser = jest.fn(() => Promise.resolve(null))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ fetchUser: mockFetchUser, user: { user: { userId: 'u1' } } }),
}))
const mockSendTransactions = jest.fn()
jest.mock('@/hooks/wallet/useWallet', () => ({
    useWallet: () => ({ sendTransactions: (...args: unknown[]) => mockSendTransactions(...args) }),
}))
// the wallet reads taken at the Confirm tap, beside the open (TASK-25863)
const mockWarmSpend = jest.fn((): object => ({ tap: 1 }))
jest.mock('@/hooks/wallet/useSpendWarmup', () => ({ useSpendWarmup: () => ({ warmSpend: () => mockWarmSpend() }) }))
const mockInit = jest.fn()
const mockReportFunding = jest.fn()
const mockCancelWithdrawal = jest.fn((_intentId: string, _init?: unknown) =>
    Promise.resolve({ status: 'CANCELLED', cancelled: true })
)
const mockSubmitTransfer = jest.fn()
jest.mock('@/services/pix', () => ({
    pixApi: {
        openWithdrawal: (request: unknown) => mockInit(request),
        reportFunding: (intentId: string, hash: string) => mockReportFunding(intentId, hash),
        cancelWithdrawal: (intentId: string, init?: unknown) => mockCancelWithdrawal(intentId, init),
        submitWithdrawal: (request: unknown) => mockSubmitTransfer(request),
    },
}))
// the transfer-then-submit signature: the card-aware signer, and its recovery, which finds nothing to replace
const mockSignSpend = jest.fn()
jest.mock('@/hooks/wallet/useSignSpendBundle', () => ({
    useSignSpendBundle: () => ({ signSpend: (input: unknown) => mockSignSpend(input) }),
}))
jest.mock('@/hooks/wallet/useRainControllerRepair', () => ({ useRainControllerRepair: () => jest.fn() }))
jest.mock('@/hooks/wallet/useSignedSpendRecovery', () => ({
    useSignedSpendRecovery: () => () => Promise.resolve(null),
}))
jest.mock('@/hooks/useRainCardOverview', () => ({
    useRainCardOverview: () => ({ overview: { balance: { spendingPower: 1250 } } }),
}))

import posthog from 'posthog-js'
import { usePixWithdrawSubmit } from '../usePixWithdrawSubmit'

const DEPOSIT_ABI = parseAbi(['function depositWithId(address tokenAddress, uint256 amount, uint256 commitmentId)'])
const REQUEST = { pixKey: '11144477735', amountBrl: '503' }
const display = {
    amountBrl: '503.00',
    pixKey: '11144477735',
    ownAccount: true as const,
    holderTaxIdMasked: null,
    holderName: 'Ana Souza',
    bankName: 'Banco Inter',
    withdrawUsd: '92.504310',
    rate: '5.445692',
    fixedFeeBrl: '0.75',
    arrivalEstimateSeconds: 60,
    provider: 'Avenia' as const,
}
const inAMinute = () => new Date(Date.now() + 60_000).toISOString()
const units = (usd: string) => {
    const [whole, fraction = ''] = usd.split('.')
    return BigInt(whole + fraction.padEnd(6, '0').slice(0, 6)).toString()
}
const initResponse = (overrides: Record<string, unknown> = {}, opened: Partial<typeof display> = {}) => ({
    provider: 'avenia',
    intentId: 'w1',
    display: { ...display, ...opened },
    sign: {
        kind: 'deposit-with-id',
        contractAddress: BRIDGE,
        tokenAddress: USDC,
        payAmount: opened.withdrawUsd ?? display.withdrawUsd,
        payAmountUnits: units(opened.withdrawUsd ?? display.withdrawUsd),
        commitmentId: '6aeb17ea29f84d1e9b0c3a5d7e2f1c08',
        quoteExpiresAt: inAMinute(),
        ticketExpiresAt: '2026-11-04T12:10:00.000Z',
        ...overrides,
    },
})

describe('usePixWithdrawSubmit', () => {
    let queryClient: QueryClient
    const wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    )

    beforeEach(() => {
        jest.clearAllMocks()
        queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
        mockReportFunding.mockResolvedValue({ status: 'PROCESSING' })
    })

    it("opens the ticket, signs Rhino's deposit for exactly the pay amount and reports the mined hash", async () => {
        mockInit.mockResolvedValue(initResponse())
        mockSendTransactions.mockResolvedValue({ receipt: { status: 'success', transactionHash: MINED, logs: [] } })
        const { result } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

        await act(async () => {
            await result.current.submit(REQUEST, display)
        })

        expect(mockInit).toHaveBeenCalledWith(REQUEST)
        const [calls, options] = mockSendTransactions.mock.calls[0]
        expect(options).toMatchObject({ chainId: '42161', requiredUsdcAmount: 92_504_310n, kind: 'FIAT_OFFRAMP' })
        expect(calls[0].to).toBe(USDC)
        expect(decodeFunctionData({ abi: erc20Abi, data: calls[0].data }).args).toEqual([BRIDGE, 92_504_310n])
        expect(calls[1].to).toBe(BRIDGE)
        expect(decodeFunctionData({ abi: DEPOSIT_ABI, data: calls[1].data }).args).toEqual([
            USDC,
            92_504_310n,
            BigInt('0x6aeb17ea29f84d1e9b0c3a5d7e2f1c08'),
        ])
        expect(mockReportFunding).toHaveBeenCalledWith('w1', MINED)
        expect(result.current.phase).toBe('funded')
        expect(result.current.opened).toEqual({ intentId: 'w1', display })
    })

    it('hands the opened id to the flow before anything is signed', async () => {
        mockInit.mockResolvedValue(initResponse())
        const order: string[] = []
        mockSendTransactions.mockImplementation(async () => {
            order.push('sign')
            return { receipt: { status: 'success', transactionHash: MINED, logs: [] } }
        })
        const onOpened = jest.fn((id: string | null) => order.push(`opened ${id}`))
        const { result } = renderHook(() => usePixWithdrawSubmit({ onOpened }), { wrapper })

        await act(async () => {
            await result.current.submit(REQUEST, display)
        })

        expect(order).toEqual(['opened w1', 'sign'])
    })

    it('signs as a balance-decreasing send, so the pending guard sees it', async () => {
        mockInit.mockResolvedValue(initResponse())
        let seen = 0
        mockSendTransactions.mockImplementation(async () => {
            seen = queryClient.isMutating({ mutationKey: [BALANCE_DECREASE] })
            return { receipt: { status: 'success', transactionHash: MINED, logs: [] } }
        })
        const { result } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

        await act(async () => {
            await result.current.submit(REQUEST, display)
        })

        expect(seen).toBe(1)
    })

    it('opens no withdrawal while another balance-decreasing send is pending', async () => {
        void queryClient
            .getMutationCache()
            .build(queryClient, {
                mutationKey: [BALANCE_DECREASE, SEND_MONEY],
                mutationFn: () => new Promise(() => {}),
            })
            .execute(undefined)
        const { result, rerender } = renderHook(() => usePixWithdrawSubmit(), { wrapper })
        rerender()

        await act(async () => {
            await result.current.submit(REQUEST, display)
        })

        expect(mockInit).not.toHaveBeenCalled()
    })

    it('reports an unexplained signing failure with the critical-flow tags', async () => {
        mockInit.mockResolvedValue(initResponse())
        mockSendTransactions.mockRejectedValue(new Error('bundler said no'))
        const { result } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

        await act(async () => {
            await result.current.submit(REQUEST, display)
        })

        expect(mockCaptureTriaged).toHaveBeenCalledWith(expect.any(Error), {
            tags: { critical_flow: 'withdraw-pix', withdraw_step: 'sign' },
            extra: { intentId: 'w1' },
        })
    })

    it("reports an init that failed without the API's refusal code, and not a refusal", async () => {
        mockInit.mockRejectedValueOnce(new ApiError('refused', { status: 422, code: 'PIX_KEY_BLOCKED' }))
        const { result } = renderHook(() => usePixWithdrawSubmit(), { wrapper })
        await act(async () => {
            await result.current.submit(REQUEST, display)
        })
        expect(mockCaptureTriaged).not.toHaveBeenCalled()

        mockInit.mockRejectedValueOnce(new TypeError('Failed to fetch'))
        await act(async () => {
            await result.current.submit(REQUEST, display)
        })
        expect(mockCaptureTriaged).toHaveBeenCalledWith(expect.any(TypeError), {
            tags: { critical_flow: 'withdraw-pix', withdraw_step: 'init' },
        })
    })

    it('never calls a send with no receipt a success, and reports nothing it cannot prove', async () => {
        mockInit.mockResolvedValue(initResponse())
        mockSendTransactions.mockResolvedValue({ receipt: null })
        const { result } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

        await act(async () => {
            await result.current.submit(REQUEST, display)
        })

        expect(result.current.phase).toBe('unconfirmed')
        expect(mockReportFunding).not.toHaveBeenCalled()
    })

    it.each([
        ['PIX_LIMIT_EXCEEDED', 'withdraw.errors.limitExceeded'],
        ['WITHDRAWAL_IN_PROGRESS', 'withdraw.errors.inProgress'],
        ['PIX_QUOTE_EXPIRED', 'withdraw.errors.quoteExpired'],
        ['PIX_KEY_BLOCKED', 'withdraw.keyBlocked'],
        ['PROVIDER_REJECTED', 'providerRejected'],
        ['PROVIDER_UNAVAILABLE', 'unavailable'],
    ])('names a refused init (%s) and allows another try', async (code, message) => {
        mockInit.mockRejectedValue(new ApiError('refused', { status: 422, code }))
        const { result } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

        await act(async () => {
            await result.current.submit(REQUEST, display)
        })

        expect(result.current.error).toBe(message)
        expect(result.current.lockedAfterInit).toBe(false)
        expect(result.current.phase).toBe('idle')
        expect(mockSendTransactions).not.toHaveBeenCalled()
    })

    // API-CONTRACT-M5 §2 (Changed): a re-quote at init that moved the reais opens nothing
    it('a quote that changed at init says so and reads the review again, so the next Confirm is for its figures', async () => {
        mockInit.mockRejectedValue(new ApiError('changed', { status: 409, code: 'PIX_QUOTE_CHANGED' }))
        const invalidate = jest.spyOn(queryClient, 'invalidateQueries')
        const { result } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

        await act(async () => {
            await result.current.submit(REQUEST, display)
        })

        expect(result.current.error).toBe('withdraw.errors.quoteChanged')
        expect(result.current.phase).toBe('idle')
        expect(invalidate).toHaveBeenCalledWith({ queryKey: ['pix-withdraw-preview'] })
        expect(mockSendTransactions).not.toHaveBeenCalled()
    })

    it.each([
        ['ROUTE_NOT_AVAILABLE', true],
        ['PROVIDER_UNAVAILABLE', true],
        ['PIX_LIMIT_EXCEEDED', false],
    ])('reads the route again when init says it moved (%s)', async (code, rereads) => {
        mockInit.mockRejectedValue(new ApiError('refused', { status: 403, code }))
        const { result } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

        await act(async () => {
            await result.current.submit(REQUEST, display)
        })

        expect(mockFetchUser).toHaveBeenCalledTimes(rereads ? 1 : 0)
    })

    it('opens one withdrawal for two taps in the same tick', async () => {
        mockInit.mockReturnValue(new Promise(() => {}))
        const { result } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

        await act(async () => {
            void result.current.submit(REQUEST, display)
            void result.current.submit(REQUEST, display)
        })

        expect(mockInit).toHaveBeenCalledTimes(1)
        expect(result.current.phase).toBe('starting')
    })

    it('never signs again once the ticket is open, even when the signature failed', async () => {
        mockInit.mockResolvedValue(initResponse())
        mockSendTransactions.mockRejectedValue(new Error('passkey cancelled'))
        const { result } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

        await act(async () => {
            await result.current.submit(REQUEST, display)
        })
        expect(result.current.error).toBe('friendly: passkey cancelled')
        expect(result.current.lockedAfterInit).toBe(true)

        await act(async () => {
            await result.current.submit(REQUEST, display)
        })
        expect(mockInit).toHaveBeenCalledTimes(1)
        expect(mockSendTransactions).toHaveBeenCalledTimes(1)
    })

    it('refuses to approve a token that is not the wallet USDC', async () => {
        mockInit.mockResolvedValue(initResponse({ tokenAddress: '0x0000000000000000000000000000000000000bad' }))
        const { result } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

        await act(async () => {
            await result.current.submit(REQUEST, display)
        })

        expect(mockSendTransactions).not.toHaveBeenCalled()
        expect(result.current.error).toBe('unavailable')
    })

    it('treats a reverted deposit as a failure, not a sent withdrawal', async () => {
        mockInit.mockResolvedValue(initResponse())
        mockSendTransactions.mockResolvedValue({ receipt: { status: 'reverted', transactionHash: MINED, logs: [] } })
        const { result } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

        await act(async () => {
            await result.current.submit(REQUEST, display)
        })

        expect(result.current.phase).toBe('opened')
        expect(result.current.lockedAfterInit).toBe(true)
        expect(mockReportFunding).not.toHaveBeenCalled()
    })

    it('signs nothing when the opened quote takes more USD than the review showed, until confirmed again', async () => {
        mockInit.mockResolvedValue(initResponse({}, { withdrawUsd: '93.100000' }))
        mockSendTransactions.mockResolvedValue({ receipt: { status: 'success', transactionHash: MINED, logs: [] } })
        const { result } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

        await act(async () => {
            await result.current.submit(REQUEST, display)
        })
        expect(result.current.phase).toBe('reconfirm')
        expect(result.current.opened?.display.withdrawUsd).toBe('93.100000')
        expect(mockSendTransactions).not.toHaveBeenCalled()

        await act(async () => {
            await result.current.confirmOpened()
        })
        expect(mockSendTransactions).toHaveBeenCalledTimes(1)
        expect(mockSendTransactions.mock.calls[0][1]).toMatchObject({ requiredUsdcAmount: 93_100_000n })
        expect(mockInit).toHaveBeenCalledTimes(1)
        expect(result.current.phase).toBe('funded')
    })

    it('asks again when the opened quote pays fewer reais, and signs at once when it is better', async () => {
        mockInit.mockResolvedValueOnce(initResponse({}, { amountBrl: '502.10' }))
        const first = renderHook(() => usePixWithdrawSubmit(), { wrapper })
        await act(async () => {
            await first.result.current.submit(REQUEST, display)
        })
        expect(first.result.current.phase).toBe('reconfirm')

        mockInit.mockResolvedValueOnce(initResponse({}, { withdrawUsd: '92.400000', amountBrl: '503.00' }))
        mockSendTransactions.mockResolvedValue({ receipt: { status: 'success', transactionHash: MINED, logs: [] } })
        const second = renderHook(() => usePixWithdrawSubmit(), { wrapper })
        await act(async () => {
            await second.result.current.submit(REQUEST, display)
        })
        expect(second.result.current.phase).toBe('funded')
    })

    it("refuses to sign once Rhino's quote has expired", async () => {
        mockInit.mockResolvedValue(
            initResponse({ quoteExpiresAt: new Date(Date.now() - 1000).toISOString() }, { withdrawUsd: '93.1' })
        )
        const { result } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

        await act(async () => {
            await result.current.submit(REQUEST, display)
        })
        await act(async () => {
            await result.current.confirmOpened()
        })

        expect(mockSendTransactions).not.toHaveBeenCalled()
        expect(result.current.error).toBe('withdraw.errors.quoteExpired')
        expect(result.current.lockedAfterInit).toBe(true)
    })

    it('signs nothing when the sign request asks for another amount than the opened quote shows', async () => {
        mockInit.mockResolvedValue(initResponse({ payAmount: '95', payAmountUnits: '95000000' }))
        const { result } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

        await act(async () => {
            await result.current.submit(REQUEST, display)
        })

        expect(mockSendTransactions).not.toHaveBeenCalled()
        expect(result.current.error).toBe('unavailable')
        expect(result.current.lockedAfterInit).toBe(true)
    })

    describe('a signature that failed after the ticket opened', () => {
        const dismissed = () => Object.assign(new Error('The operation was not allowed.'), { name: 'NotAllowedError' })
        const sentMark = () => window.localStorage.getItem('pix-withdraw-sent:w1')
        beforeEach(() => window.localStorage.clear())

        it('may be signed once more after a dismissed passkey, while the quote holds', async () => {
            mockInit.mockResolvedValue(initResponse())
            mockSendTransactions
                .mockRejectedValueOnce(dismissed())
                .mockResolvedValueOnce({ receipt: { status: 'success', transactionHash: MINED, logs: [] } })
            const { result } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

            await act(async () => {
                await result.current.submit(REQUEST, display)
            })
            expect(result.current.canSignOpened).toBe(true)
            // nothing went out, so a reload may say so
            expect(sentMark()).toBeNull()

            await act(async () => {
                await result.current.confirmOpened()
            })
            expect(mockSendTransactions).toHaveBeenCalledTimes(2)
            expect(mockInit).toHaveBeenCalledTimes(1)
            expect(result.current.phase).toBe('funded')
            expect(sentMark()).toBe('1')
        })

        it('may be signed once more after a revert, and only once', async () => {
            mockInit.mockResolvedValue(initResponse())
            mockSendTransactions.mockResolvedValue({
                receipt: { status: 'reverted', transactionHash: MINED, logs: [] },
            })
            const { result } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

            await act(async () => {
                await result.current.submit(REQUEST, display)
            })
            expect(result.current.canSignOpened).toBe(true)
            await act(async () => {
                await result.current.confirmOpened()
            })
            expect(result.current.canSignOpened).toBe(false)
            await act(async () => {
                await result.current.confirmOpened()
            })
            expect(mockSendTransactions).toHaveBeenCalledTimes(2)
        })

        it('is never signed again after a failure that may have sent the deposit', async () => {
            mockInit.mockResolvedValue(initResponse())
            mockSendTransactions.mockRejectedValue(new Error('bundler said no'))
            const { result } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

            await act(async () => {
                await result.current.submit(REQUEST, display)
            })
            await act(async () => {
                await result.current.confirmOpened()
            })

            expect(result.current.canSignOpened).toBe(false)
            expect(mockSendTransactions).toHaveBeenCalledTimes(1)
            // a reload keeps it unconfirmed, not "start again"
            expect(sentMark()).toBe('1')
        })

        // a card spend's session-key try crossed and failed ambiguously, then the passkey fallback was dismissed
        it('is never signed again after a dismissed passkey when an earlier try of the send may have broadcast', async () => {
            mockInit.mockResolvedValue(initResponse())
            mockSendTransactions.mockRejectedValue(markSpendMayHaveBroadcast(dismissed()))
            const { result } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

            await act(async () => {
                await result.current.submit(REQUEST, display)
            })
            await act(async () => {
                await result.current.confirmOpened()
            })

            expect(result.current.canSignOpened).toBe(false)
            expect(mockSendTransactions).toHaveBeenCalledTimes(1)
            expect(sentMark()).toBe('1')
        })

        it('is not signed again once the quote has expired', async () => {
            mockInit.mockResolvedValue(initResponse({ quoteExpiresAt: new Date(Date.now() + 50).toISOString() }))
            mockSendTransactions.mockImplementationOnce(async () => {
                await new Promise((resolve) => setTimeout(resolve, 60))
                throw dismissed()
            })
            const { result } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

            await act(async () => {
                await result.current.submit(REQUEST, display)
            })
            await act(async () => {
                await result.current.confirmOpened()
            })

            expect(mockSendTransactions).toHaveBeenCalledTimes(1)
            expect(result.current.error).toBe('withdraw.errors.quoteExpired')
            expect(result.current.canSignOpened).toBe(false)
        })
    })

    // Manteca's kind: nothing is open until the API takes the signed transfer, opens the order and broadcasts
    describe('a transfer-then-submit withdrawal', () => {
        const DEPOSIT_ADDRESS = '0x00000000000000000000000000000000000000d3'
        const dismissed = () => Object.assign(new Error('The operation was not allowed.'), { name: 'NotAllowedError' })
        const transferInit = (overrides: Record<string, unknown> = {}) => ({
            provider: 'manteca',
            intentId: null,
            display: { ...display, fixedFeeBrl: '0', provider: 'Manteca' },
            sign: {
                kind: 'transfer-then-submit',
                depositAddress: DEPOSIT_ADDRESS,
                tokenAddress: USDC,
                payAmount: display.withdrawUsd,
                payAmountUnits: units(display.withdrawUsd),
                priceLockCode: 'lock-1',
                quoteExpiresAt: inAMinute(),
                ...overrides,
            },
        })
        const signedUserOp = { sender: '0xabc', nonce: 1n, callData: '0x', signature: '0x1' }
        const artifact = {
            strategy: 'smart-only',
            signedUserOp: { signedUserOp, chainId: '42161', entryPointAddress: '0xe' },
        }

        // this account's marks: one key per price lock
        const markLocks = () =>
            Array.from({ length: window.localStorage.length }, (_, i) => window.localStorage.key(i))
                .filter((key) => key?.startsWith('pix-withdraw-pending:u1:'))
                .map((key) => key!.slice('pix-withdraw-pending:u1:'.length))
        const pendingMark = () => window.localStorage.getItem('pix-withdraw-pending:u1:lock-1')
        beforeEach(() => window.localStorage.clear())

        it('signs a transfer of exactly the pay amount to the deposit address, and opens nothing before the submit', async () => {
            mockInit.mockResolvedValue(transferInit())
            const order: string[] = []
            mockSignSpend.mockImplementation(async () => {
                order.push('sign')
                return artifact
            })
            mockSubmitTransfer.mockImplementation(async () => {
                // the device mark is down before the submit leaves: a reload from here shows it, not a new Confirm
                order.push(`submit, marked ${JSON.parse(pendingMark()!).priceLockCode}`)
                return { provider: 'manteca', intentId: 'm1', status: 'PROCESSING' }
            })
            const onOpened = jest.fn((id: string | null) => order.push(`opened ${id}`))
            const { result } = renderHook(() => usePixWithdrawSubmit({ onOpened }), { wrapper })

            await act(async () => {
                await result.current.submit(REQUEST, display)
            })

            expect(mockSignSpend).toHaveBeenCalledWith(
                expect.objectContaining({
                    requiredUsdcAmount: 92_504_310n,
                    recipient: DEPOSIT_ADDRESS,
                    rainSpendingPower: 12_500_000n,
                    kind: 'FIAT_OFFRAMP',
                })
            )
            expect(mockSubmitTransfer).toHaveBeenCalledWith({
                priceLockCode: 'lock-1',
                pixKey: display.pixKey,
                amountUsd: display.withdrawUsd,
                funding: { kind: 'userOp', signedUserOp, chainId: '42161', entryPointAddress: '0xe' },
            })
            // the withdrawal opens at the submit: its id reaches the flow after it, never before the signature
            expect(order).toEqual(['sign', 'submit, marked lock-1', 'opened m1'])
            // a named withdrawal is the URL's: the mark goes
            expect(pendingMark()).toBeNull()
            expect(mockSendTransactions).not.toHaveBeenCalled()
            expect(mockReportFunding).not.toHaveBeenCalled()
            expect(result.current.phase).toBe('funded')
            expect(result.current.opened?.intentId).toBe('m1')
        })

        it('sends a card collateral withdrawal as its own funding kind', async () => {
            mockInit.mockResolvedValue(transferInit())
            const rainWithdrawal = { preparationId: 'p1', amount: '92504310' }
            mockSignSpend.mockResolvedValue({ strategy: 'collateral-only', rainWithdrawal })
            mockSubmitTransfer.mockResolvedValue({ provider: 'manteca', intentId: 'm1', status: 'PROCESSING' })
            const { result } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

            await act(async () => {
                await result.current.submit(REQUEST, display)
            })

            expect(mockSubmitTransfer.mock.calls[0][0].funding).toEqual({
                kind: 'rainWithdrawal',
                signedRainWithdrawal: rainWithdrawal,
                chainId: '42161',
            })
        })

        it('goes back to Confirm after a dismissed signature: nothing is open, so a new tap opens a new one', async () => {
            mockInit.mockResolvedValue(transferInit())
            mockSignSpend.mockRejectedValueOnce(dismissed()).mockResolvedValueOnce(artifact)
            mockSubmitTransfer.mockResolvedValue({ provider: 'manteca', intentId: 'm1', status: 'PROCESSING' })
            const { result } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

            await act(async () => {
                await result.current.submit(REQUEST, display)
            })
            expect(result.current.phase).toBe('idle')
            expect(result.current.lockedAfterInit).toBe(false)
            expect(mockSubmitTransfer).not.toHaveBeenCalled()

            await act(async () => {
                await result.current.submit(REQUEST, display)
            })
            expect(mockInit).toHaveBeenCalledTimes(2)
            expect(result.current.phase).toBe('funded')
        })

        it('reports a passkey timeout with the critical-flow tags and goes back to Confirm', async () => {
            mockInit.mockResolvedValue(transferInit())
            const timeout = new CeremonyTimeoutError(180_000)
            mockSignSpend.mockRejectedValueOnce(timeout)
            const { result } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

            await act(async () => {
                await result.current.submit(REQUEST, display)
            })

            expect(mockCaptureTriaged).toHaveBeenCalledWith(timeout, {
                tags: { critical_flow: 'withdraw-pix', withdraw_step: 'sign' },
                extra: { intentId: null },
            })
            expect(result.current.phase).toBe('idle')
            expect(mockSubmitTransfer).not.toHaveBeenCalled()
        })

        // two tabs: tab A's submit lost its answer (lock-a); tab B's refusal must not lift A's guard
        it("clears only its own lock's mark on a refusal, never another tab's", async () => {
            window.localStorage.setItem(
                'pix-withdraw-pending:u1:lock-a',
                JSON.stringify({
                    priceLockCode: 'lock-a',
                    display,
                    submittedAt: Date.now() - 30_000,
                    settleBy: Date.now() + 10 * 60_000,
                })
            )
            mockInit.mockResolvedValue(transferInit())
            mockSignSpend.mockResolvedValue(artifact)
            mockSubmitTransfer.mockRejectedValue(
                new ApiError('This Pix key was not found.', { status: 404, code: 'PIX_KEY_NOT_FOUND' })
            )
            const { result } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

            await act(async () => {
                await result.current.submit(REQUEST, display)
            })

            expect(result.current.phase).toBe('idle')
            expect(markLocks()).toEqual(['lock-a'])
        })

        it('reads a submit the API refused before it broadcast as nothing sent', async () => {
            mockInit.mockResolvedValue(transferInit())
            mockSignSpend.mockResolvedValue(artifact)
            mockSubmitTransfer.mockRejectedValue(
                new ApiError('This Pix key was not found.', { status: 404, code: 'PIX_KEY_NOT_FOUND' })
            )
            const { result } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

            await act(async () => {
                await result.current.submit(REQUEST, display)
            })

            expect(result.current.phase).toBe('idle')
            expect(result.current.error).toBe('pixKey.notFound')
            // refused before the broadcast: nothing to wait for
            expect(pendingMark()).toBeNull()
        })

        it('says the passkey signature was refused, not that Pix is unavailable, when the card withdrawal was', async () => {
            mockInit.mockResolvedValue(transferInit())
            mockSignSpend.mockResolvedValue({ strategy: 'collateral-only', rainWithdrawal: { preparationId: 'p1' } })
            mockSubmitTransfer.mockRejectedValue(
                new ApiError('refused', { status: 400, code: 'WITHDRAWAL_SIGNATURE_REJECTED' })
            )
            const { result } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

            await act(async () => {
                await result.current.submit(REQUEST, display)
            })

            expect(result.current.phase).toBe('idle')
            expect(result.current.error).toBe('cardAuthorizationFailed')
            expect(pendingMark()).toBeNull()
        })

        it('reads a submit whose answer was lost, or failed after the broadcast, as not confirmed, and keeps the mark', async () => {
            for (const failure of [
                new ApiError('Pix is not available right now.', { status: 502, code: 'PROVIDER_UNAVAILABLE' }),
                new TypeError('Failed to fetch'),
            ]) {
                window.localStorage.clear()
                mockInit.mockResolvedValue(transferInit())
                mockSignSpend.mockResolvedValue(artifact)
                mockSubmitTransfer.mockRejectedValueOnce(failure)
                const onOpened = jest.fn()
                const { result, unmount } = renderHook(() => usePixWithdrawSubmit({ onOpened }), { wrapper })

                await act(async () => {
                    await result.current.submit(REQUEST, display)
                })

                // it may be paying: the last step, never a second Confirm, and the URL drops the form
                expect(result.current.phase).toBe('unconfirmed')
                expect(result.current.canSignOpened).toBe(false)
                expect(result.current.lockedAfterInit).toBe(true)
                expect(onOpened).toHaveBeenCalledWith(null)
                // the device mark outlives this page, so a reload shows the same withdrawal
                expect(JSON.parse(pendingMark()!)).toMatchObject({ priceLockCode: 'lock-1' })
                unmount()
            }
        })

        // peanut-api-ts src/routes/manteca/withdraw.ts: 409s answered while the funding may still land
        it.each([
            [
                'FUNDING_PENDING_CONFIRMATION',
                new ApiError('Still confirming.', { status: 409, code: 'FUNDING_PENDING_CONFIRMATION' }),
            ],
            [
                'WITHDRAWAL_PENDING_CONFIRMATION',
                new ApiError('Still confirming.', { status: 409, code: 'WITHDRAWAL_PENDING_CONFIRMATION' }),
            ],
            ['a lost card reservation', new ApiError('Rain reservation expired or no longer owned', { status: 409 })],
        ])('reads a 409 %s as not confirmed and keeps the mark, so Confirm cannot send again', async (_, failure) => {
            mockInit.mockResolvedValue(transferInit())
            mockSignSpend.mockResolvedValue(artifact)
            mockSubmitTransfer.mockRejectedValueOnce(failure)
            const { result } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

            await act(async () => {
                await result.current.submit(REQUEST, display)
            })
            await act(async () => {
                await result.current.confirmOpened()
                await result.current.submit(REQUEST, display)
            })

            expect(result.current.phase).toBe('unconfirmed')
            expect(result.current.canSignOpened).toBe(false)
            expect(JSON.parse(pendingMark()!)).toMatchObject({ priceLockCode: 'lock-1' })
            expect(mockSubmitTransfer).toHaveBeenCalledTimes(1)
        })

        // quota, private mode or blocked storage: the guard against a second payout cannot hold
        it('signs and sends nothing where this browser cannot keep the mark', async () => {
            mockInit.mockResolvedValue(transferInit())
            const setItem = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
                throw new DOMException('quota', 'QuotaExceededError')
            })
            const { result } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

            await act(async () => {
                await result.current.submit(REQUEST, display)
            })
            setItem.mockRestore()

            expect(mockSignSpend).not.toHaveBeenCalled()
            expect(mockSubmitTransfer).not.toHaveBeenCalled()
            expect(result.current.phase).toBe('idle')
            expect(result.current.error).toBe('withdraw.errors.noRecord')
        })

        it('sends nothing when the mark fails to hold after the signature', async () => {
            mockInit.mockResolvedValue(transferInit())
            // the probe before the signature passes; the mark itself does not stick
            mockSignSpend.mockImplementation(async () => {
                jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
                    throw new DOMException('quota', 'QuotaExceededError')
                })
                return artifact
            })
            const { result } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

            await act(async () => {
                await result.current.submit(REQUEST, display)
            })
            jest.restoreAllMocks()

            expect(mockSubmitTransfer).not.toHaveBeenCalled()
            expect(result.current.phase).toBe('idle')
            expect(result.current.error).toBe('withdraw.errors.noRecord')
        })

        it('signs nothing once the lock has expired, and lets Confirm open a new one', async () => {
            mockInit.mockResolvedValue(transferInit({ quoteExpiresAt: new Date(Date.now() - 1000).toISOString() }))
            const { result } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

            await act(async () => {
                await result.current.submit(REQUEST, display)
            })

            expect(mockSignSpend).not.toHaveBeenCalled()
            expect(result.current.phase).toBe('idle')
            expect(result.current.error).toBe('withdraw.errors.quoteExpired')
        })

        it('reads a submit that could not name its withdrawal as sent, and still tells the flow', async () => {
            mockInit.mockResolvedValue(transferInit())
            mockSignSpend.mockResolvedValue(artifact)
            mockSubmitTransfer.mockResolvedValue({ provider: 'manteca', intentId: null, status: 'PROCESSING' })
            const onOpened = jest.fn()
            const { result } = renderHook(() => usePixWithdrawSubmit({ onOpened }), { wrapper })

            await act(async () => {
                await result.current.submit(REQUEST, display)
            })

            expect(result.current.phase).toBe('funded')
            expect(onOpened).toHaveBeenCalledWith(null)
            // unnamed: the mark stays until the history row shows it
            expect(pendingMark()).not.toBeNull()
        })
    })

    // TASK-25863: the wallet reads that do not need the open run beside it, and the prompt is timed
    describe('the Confirm tap’s warm-up and pix_withdraw_stage', () => {
        const stages = () =>
            (posthog.capture as jest.Mock).mock.calls
                .filter(([name]) => name === 'pix_withdraw_stage')
                .map(([, props]) => props)
        const stageNames = () => stages().map((props) => props.stage)
        const MINED_RECEIPT = { receipt: { status: 'success', transactionHash: MINED, logs: [] } }
        type SendOptions = {
            warm?: unknown
            onStrategyDecided?: (strategy: string) => void
            onPrepared?: () => void
            onBroadcast?: (broadcast: unknown) => void
        }
        /** The wallet's side of a smart-only spend: routing, the prompt, the signature, then the send. */
        const walletSpend =
            (after: (seenAtSignature: string[]) => Promise<unknown>) =>
            async (_calls: unknown, options: SendOptions) => {
                options.onStrategyDecided?.('smart-only')
                options.onPrepared?.()
                options.onBroadcast?.({ via: 'wallet', userOp: null })
                return after(stageNames())
            }
        const render = () => renderHook(() => usePixWithdrawSubmit({ provider: 'avenia' }), { wrapper })

        it('starts the warm-up at the Confirm tap, before the open answers, and hands it to the deposit send', async () => {
            let answer!: (value: unknown) => void
            mockInit.mockReturnValue(new Promise((resolve) => (answer = resolve)))
            mockSendTransactions.mockResolvedValue(MINED_RECEIPT)
            const { result } = render()

            let confirm!: Promise<void>
            act(() => {
                confirm = result.current.submit(REQUEST, display)
            })
            expect(mockInit).toHaveBeenCalledTimes(1)
            expect(mockWarmSpend).toHaveBeenCalledTimes(1)

            await act(async () => {
                answer(initResponse())
                await confirm
            })
            expect(mockSendTransactions.mock.calls[0][1].warm).toEqual({ tap: 1 })
        })

        it('a tap on moved figures takes a warm-up of its own', async () => {
            mockInit.mockResolvedValue(initResponse({}, { withdrawUsd: '93.100000' }))
            mockSendTransactions.mockResolvedValue(MINED_RECEIPT)
            mockWarmSpend.mockReturnValueOnce({ tap: 1 }).mockReturnValueOnce({ tap: 2 })
            const { result } = render()

            await act(async () => {
                await result.current.submit(REQUEST, display)
            })
            expect(mockSendTransactions).not.toHaveBeenCalled()
            await act(async () => {
                await result.current.confirmOpened()
            })

            expect(mockWarmSpend).toHaveBeenCalledTimes(2)
            expect(mockSendTransactions.mock.calls[0][1].warm).toEqual({ tap: 2 })
            // each tap is an attempt of its own
            const ids = stages().map((props) => props.client_payment_attempt_id)
            expect(new Set(ids).size).toBe(2)
        })

        // C4 (review 2026-12-13): the second tap continues the opened withdrawal, and the first attempt ends
        it('a moved quote ends its attempt; the second tap is a continuation with no lock time of its own', async () => {
            mockInit.mockResolvedValue(initResponse({}, { withdrawUsd: '93.100000' }))
            mockSendTransactions.mockImplementation(walletSpend(async () => MINED_RECEIPT))
            const { result } = render()

            await act(async () => {
                await result.current.submit(REQUEST, display)
            })
            await act(async () => {
                await result.current.confirmOpened()
            })

            const [first, second] = [...new Set(stages().map((props) => props.client_payment_attempt_id))]
            const of = (id: string) =>
                stages()
                    .filter((props) => props.client_payment_attempt_id === id)
                    .map((props) => [props.stage, props.outcome ?? props.prepared, props.continuation])
            expect(of(first)).toEqual([
                ['pay_clicked', 'none', undefined],
                ['lock_ready', 'success', undefined],
                ['attempt_finished', 'cancelled', undefined],
            ])
            expect(of(second)).toEqual([
                ['pay_clicked', 'none', true],
                ['strategy_ready', undefined, true],
                ['signing_preparation_ready', 'none', true],
                ['signature_ready', 'success', true],
                ['request_sent', undefined, true],
                ['attempt_finished', 'success', true],
            ])
        })

        it('reports the tap, the open, the strategy, the prompt and the signature as each happens, then the mined send', async () => {
            mockInit.mockResolvedValue(initResponse())
            let seenAtSignature: string[] = []
            mockSendTransactions.mockImplementation(
                walletSpend(async (seen) => {
                    seenAtSignature = seen
                    return MINED_RECEIPT
                })
            )
            const { result } = render()

            await act(async () => {
                await result.current.submit(REQUEST, display)
            })

            // the signature is reported when it returns, before the send and its receipt
            expect(seenAtSignature).toEqual([
                'pay_clicked',
                'lock_ready',
                'strategy_ready',
                'signing_preparation_ready',
                'signature_ready',
            ])
            expect(stages().map((props) => [props.stage, props.outcome, props.strategy])).toEqual([
                ['pay_clicked', undefined, undefined],
                ['lock_ready', 'success', undefined],
                ['strategy_ready', undefined, 'smart-only'],
                ['signing_preparation_ready', undefined, 'smart-only'],
                ['signature_ready', 'success', 'smart-only'],
                ['request_sent', undefined, 'smart-only'],
                ['attempt_finished', 'success', 'smart-only'],
            ])
            expect(stages().every((props) => props.provider === 'avenia' && props.source === 'client')).toBe(true)
            // nothing that names the user or the money: the Pix key, the amount, the withdrawal's id
            const allowed = [
                'schema_version',
                'client_payment_attempt_id',
                'source',
                'stage',
                'elapsed_ms',
                'provider',
                'strategy',
                'outcome',
                'failure_code',
                // TASK-25863: a closed set, op | commitment | none
                'prepared',
                // a second tap on a withdrawal an earlier tap opened
                'continuation',
            ]
            expect(
                stages()
                    .flatMap((props) => Object.keys(props))
                    .every((key) => allowed.includes(key))
            ).toBe(true)
        })

        it('a refused open names its code, and the attempt ends failed', async () => {
            mockInit.mockRejectedValue(new ApiError('refused', { status: 422, code: 'PIX_LIMIT_EXCEEDED' }))
            const { result } = render()

            await act(async () => {
                await result.current.submit(REQUEST, display)
            })

            expect(stages().map((props) => [props.stage, props.outcome, props.failure_code])).toEqual([
                ['pay_clicked', undefined, undefined],
                ['lock_ready', 'failed', 'PIX_LIMIT_EXCEEDED'],
                ['attempt_finished', 'failed', undefined],
            ])
            expect(mockSendTransactions).not.toHaveBeenCalled()
        })

        it('a dismissed passkey reports its signature as cancelled, once', async () => {
            mockInit.mockResolvedValue(initResponse())
            mockSendTransactions.mockImplementation(async (_calls: unknown, options: SendOptions) => {
                options.onStrategyDecided?.('smart-only')
                options.onPrepared?.()
                throw Object.assign(new Error('The operation was not allowed.'), { name: 'NotAllowedError' })
            })
            const { result } = render()

            await act(async () => {
                await result.current.submit(REQUEST, display)
            })

            expect(stageNames()).toEqual([
                'pay_clicked',
                'lock_ready',
                'strategy_ready',
                'signing_preparation_ready',
                'signature_ready',
                'attempt_finished',
            ])
            expect(stages().slice(-2)).toEqual([
                expect.objectContaining({ stage: 'signature_ready', outcome: 'cancelled' }),
                expect.objectContaining({ stage: 'attempt_finished', outcome: 'cancelled' }),
            ])
        })

        it('a send that fails after the signature reports no second signature and no mined send', async () => {
            mockInit.mockResolvedValue(initResponse())
            mockSendTransactions.mockImplementation(
                walletSpend(async () => {
                    throw new Error('bundler did not answer')
                })
            )
            const { result } = render()

            await act(async () => {
                await result.current.submit(REQUEST, display)
            })

            // it may have gone out: never signed again
            expect(result.current.canSignOpened).toBe(false)
            expect(stages().filter((props) => props.stage === 'signature_ready')).toEqual([
                expect.objectContaining({ outcome: 'success' }),
            ])
            expect(stageNames()).not.toContain('request_sent')
            expect(stages().at(-1)).toMatchObject({ stage: 'attempt_finished', outcome: 'unknown' })
        })

        it('a transfer-then-submit withdrawal reports the tap, the open and the end', async () => {
            window.localStorage.clear()
            mockInit.mockResolvedValue({
                provider: 'manteca',
                intentId: null,
                display: { ...display, fixedFeeBrl: '0', provider: 'Manteca' },
                sign: {
                    kind: 'transfer-then-submit',
                    depositAddress: '0x00000000000000000000000000000000000000d3',
                    tokenAddress: USDC,
                    payAmount: display.withdrawUsd,
                    payAmountUnits: units(display.withdrawUsd),
                    priceLockCode: 'lock-1',
                    quoteExpiresAt: inAMinute(),
                },
            })
            mockSignSpend.mockResolvedValue({
                strategy: 'smart-only',
                signedUserOp: { signedUserOp: {}, chainId: '42161', entryPointAddress: '0xe' },
            })
            mockSubmitTransfer.mockResolvedValue({ provider: 'manteca', intentId: 'm1', status: 'PROCESSING' })
            const { result } = render()

            await act(async () => {
                await result.current.submit(REQUEST, display)
            })

            expect(result.current.phase).toBe('funded')
            expect(stageNames()).toEqual(['pay_clicked', 'lock_ready', 'attempt_finished'])
            expect(stages().at(-1)).toMatchObject({ outcome: 'success' })
        })
    })

    // TASK-25863: the review prepared Rhino's commitment and the wallet its op, so the passkey is asked at Confirm
    describe('a withdrawal whose commitment the review prepared', () => {
        const TOKEN = 'prep.token-w1'
        const HANDLE = {
            client: {},
            callData: '0xcd',
            op: { nonce: 7n },
            preparedAt: Date.now(),
        } as unknown as PreparedUserOp
        const RECEIPT = { receipt: { status: 'success', transactionHash: MINED, logs: [] } }
        const preparedSign = () => ({
            kind: 'deposit-with-id' as const,
            contractAddress: BRIDGE,
            tokenAddress: USDC,
            payAmount: display.withdrawUsd,
            payAmountUnits: units(display.withdrawUsd),
            commitmentId: '6aeb17ea29f84d1e9b0c3a5d7e2f1c08',
            quoteExpiresAt: new Date(Date.now() + 180_000).toISOString(),
        })
        const taken = (op: PreparedUserOp | null = HANDLE) => ({ token: TOKEN, sign: preparedSign(), op })
        type SendOptions = {
            prepared?: unknown
            gate?: () => Promise<void>
            onPrepared?: () => void
            onBroadcast?: (broadcast: unknown) => void
        }
        const deferred = <T,>() => {
            let resolve!: (value: T) => void
            const promise = new Promise<T>((res) => (resolve = res))
            return { promise, resolve }
        }
        // the wallet's own send: what leaves the device, never a callback of the flow
        const mockBroadcast = jest.fn()
        const order: string[] = []
        /** A smart-only spend as the wallet runs it: the prompt, the signature, the gate, then the send. */
        const wallet = async (calls: unknown, options: SendOptions) => {
            order.push('prompt')
            options.onPrepared?.()
            await options.gate?.()
            options.onBroadcast?.({ via: 'wallet', userOp: null })
            order.push('send')
            mockBroadcast(calls)
            return RECEIPT
        }
        const dismissed = () => Object.assign(new Error('The operation was not allowed.'), { name: 'NotAllowedError' })
        const sentMark = () => window.localStorage.getItem('pix-withdraw-sent:w1')
        const flush = () => act(async () => new Promise((resolve) => setTimeout(resolve, 20)))
        const stages = () =>
            (posthog.capture as jest.Mock).mock.calls
                .filter(([name]) => name === 'pix_withdraw_stage')
                .map(([, props]) => props)

        beforeEach(() => {
            window.localStorage.clear()
            order.length = 0
            mockSendTransactions.mockImplementation(wallet)
        })
        afterEach(() => {
            mockSendTransactions.mockReset()
            mockInit.mockReset()
        })

        describe('never sends before the open’s ok for the same commitment', () => {
            it('with the passkey signed and the open pending, nothing leaves; the open’s ok lets exactly one send go', async () => {
                const answer = deferred<unknown>()
                mockInit.mockImplementation(() => {
                    order.push('open')
                    return answer.promise.then((value) => {
                        order.push('open answered')
                        return value
                    })
                })
                const onOpened = jest.fn()
                const { result } = renderHook(() => usePixWithdrawSubmit({ onOpened }), { wrapper })

                let submitted!: Promise<void>
                act(() => {
                    submitted = result.current.submit(REQUEST, display, taken())
                })
                await flush()

                expect(mockSendTransactions.mock.calls[0][1]).toMatchObject({ prepared: HANDLE })
                expect(mockBroadcast).not.toHaveBeenCalled()
                expect(sentMark()).toBeNull()
                expect(onOpened).not.toHaveBeenCalled()

                await act(async () => {
                    answer.resolve(initResponse())
                    await submitted
                })
                // the passkey was asked before the open answered, and the op left after it
                expect(order).toEqual(['open', 'prompt', 'open answered', 'send'])
                expect(mockBroadcast).toHaveBeenCalledTimes(1)
                expect(onOpened).toHaveBeenCalledWith('w1')
                expect(sentMark()).toBe('1')
                expect(result.current.phase).toBe('funded')
                expect(mockReportFunding).toHaveBeenCalledWith('w1', MINED)
            })

            it('an open that refused sends nothing, ever, and reads the review again', async () => {
                mockInit.mockRejectedValue(new ApiError('changed', { status: 409, code: 'PIX_QUOTE_CHANGED' }))
                const invalidate = jest.spyOn(queryClient, 'invalidateQueries')
                const { result } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

                await act(async () => {
                    await result.current.submit(REQUEST, display, taken())
                })
                await flush()

                expect(mockBroadcast).not.toHaveBeenCalled()
                expect(sentMark()).toBeNull()
                expect(result.current.phase).toBe('idle')
                expect(result.current.error).toBe('withdraw.errors.quoteChanged')
                expect(invalidate).toHaveBeenCalledWith({ queryKey: ['pix-withdraw-preview'] })
            })

            it('an open that answered another commitment sends nothing; the user confirms it and it is signed today’s way', async () => {
                mockInit.mockResolvedValue(initResponse({ commitmentId: 'ffeb17ea29f84d1e9b0c3a5d7e2f1c08' }))
                const { result } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

                await act(async () => {
                    await result.current.submit(REQUEST, display, taken())
                })
                expect(mockBroadcast).not.toHaveBeenCalled()
                expect(result.current.phase).toBe('reconfirm')

                await act(async () => {
                    await result.current.confirmOpened()
                })
                expect(mockInit).toHaveBeenCalledTimes(1)
                expect(mockSendTransactions.mock.calls[1][1].prepared).toBeUndefined()
                expect(mockSendTransactions.mock.calls[1][1].gate).toBeUndefined()
                expect(
                    decodeFunctionData({ abi: DEPOSIT_ABI, data: mockSendTransactions.mock.calls[1][0][1].data })
                        .args[2]
                ).toBe(BigInt('0xffeb17ea29f84d1e9b0c3a5d7e2f1c08'))
                expect(mockBroadcast).toHaveBeenCalledTimes(1)
            })

            it('an open whose Rhino quote has under 15 s left sends nothing; the withdrawal stays open for the next Confirm', async () => {
                mockInit.mockResolvedValue(
                    initResponse({ quoteExpiresAt: new Date(Date.now() + 10_000).toISOString() })
                )
                let refusal: unknown
                mockSendTransactions.mockImplementationOnce(async (calls: unknown, options: SendOptions) =>
                    wallet(calls, {
                        ...options,
                        gate: () =>
                            options.gate!().catch((caught: unknown) => {
                                refusal = caught
                                throw caught
                            }),
                    })
                )
                const { result } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

                await act(async () => {
                    await result.current.submit(REQUEST, display, taken())
                })

                expect(refusal).toBeInstanceOf(PreparedPaymentRefusedError)
                expect(mockBroadcast).not.toHaveBeenCalled()
                expect(sentMark()).toBeNull()
                expect(result.current.phase).toBe('opened')
                expect(result.current.canSignOpened).toBe(true)
                // the next Confirm signs it: not the contact-support line
                expect(result.current.error).toBe('withdraw.errors.notConfirmed')
            })

            // its own refusal line, as today
            it('an open refused for its own reason sends nothing and shows that refusal', async () => {
                mockInit.mockRejectedValue(new ApiError('limit', { status: 422, code: 'PIX_LIMIT_EXCEEDED' }))
                const { result } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

                await act(async () => {
                    await result.current.submit(REQUEST, display, taken())
                })

                expect(mockBroadcast).not.toHaveBeenCalled()
                expect(result.current.phase).toBe('idle')
                expect(result.current.error).toBe('withdraw.errors.limitExceeded')
            })
        })

        it('a passkey dismissed before the open answered ends in the opened withdrawal, which the next Confirm signs, never opening a second', async () => {
            const answer = deferred<unknown>()
            mockInit.mockReturnValue(answer.promise)
            mockSendTransactions.mockImplementationOnce(async (_calls: unknown, options: SendOptions) => {
                options.onPrepared?.()
                throw dismissed()
            })
            const onOpened = jest.fn()
            const { result } = renderHook(() => usePixWithdrawSubmit({ onOpened }), { wrapper })

            let submitted!: Promise<void>
            act(() => {
                submitted = result.current.submit(REQUEST, display, taken())
            })
            await flush()
            // still on the attempt: Confirm opens nothing now
            await act(async () => {
                await result.current.submit(REQUEST, display)
            })
            expect(mockInit).toHaveBeenCalledTimes(1)

            await act(async () => {
                answer.resolve(initResponse())
                await submitted
            })
            expect(onOpened).toHaveBeenCalledWith('w1')
            expect(result.current.phase).toBe('opened')
            expect(result.current.canSignOpened).toBe(true)
            expect(result.current.error).toBe('friendly: The operation was not allowed.')
            expect(sentMark()).toBeNull()

            await act(async () => {
                await result.current.confirmOpened()
            })
            expect(mockInit).toHaveBeenCalledTimes(1)
            expect(mockSendTransactions.mock.calls[1][1].prepared).toBeUndefined()
            expect(mockBroadcast).toHaveBeenCalledTimes(1)
            expect(result.current.phase).toBe('funded')
        })

        it('the wallet changed since the op was prepared: nothing is sent, and the next Confirm signs the opened withdrawal', async () => {
            mockInit.mockResolvedValue(initResponse())
            mockSendTransactions.mockImplementationOnce(async (_calls: unknown, options: SendOptions) => {
                options.onPrepared?.()
                throw new WalletChangedError()
            })
            const { result } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

            await act(async () => {
                await result.current.submit(REQUEST, display, taken())
            })
            expect(mockBroadcast).not.toHaveBeenCalled()
            expect(result.current.phase).toBe('opened')
            expect(result.current.canSignOpened).toBe(true)
            expect(result.current.error).toBe('withdraw.errors.notConfirmed')

            await act(async () => {
                await result.current.confirmOpened()
            })
            expect(mockInit).toHaveBeenCalledTimes(1)
            expect(mockBroadcast).toHaveBeenCalledTimes(1)
        })

        // C8 (review 2026-12-13): a refusal the user did not cause is not a sign failure
        describe('a refusal after the passkey that is not the user’s doing', () => {
            const failures = () =>
                (posthog.capture as jest.Mock).mock.calls
                    .filter(([name]) => name === 'withdraw_failed')
                    .map(([, props]) => props)
            const REFUSALS: Array<[string, (calls: unknown, options: SendOptions) => Promise<unknown>]> = [
                [
                    'the wallet changed after the signature',
                    async (_calls, options) => {
                        options.onPrepared?.()
                        throw new WalletChangedError()
                    },
                ],
                ['the gate refused the open (under 15 s left)', async (calls, options) => wallet(calls, options)],
                // a card strategy refuses at the tap, before any prompt
                [
                    'a card strategy at the tap',
                    async () => {
                        throw new WalletChangedError()
                    },
                ],
            ]

            it.each(REFUSALS)(
                '%s: its own line with a next step, its own stage, no sign failure and nothing in Sentry',
                async (label, send) => {
                    mockInit.mockResolvedValue(
                        label.startsWith('the gate')
                            ? initResponse({ quoteExpiresAt: new Date(Date.now() + 10_000).toISOString() })
                            : initResponse()
                    )
                    mockSendTransactions.mockImplementationOnce(send)
                    const { result } = renderHook(() => usePixWithdrawSubmit({ provider: 'avenia' }), { wrapper })

                    await act(async () => {
                        await result.current.submit(REQUEST, display, taken())
                    })

                    expect(failures()).toEqual([{ method_type: 'avenia', stage: 'prepared_refused' }])
                    expect(mockCaptureTriaged).not.toHaveBeenCalled()
                    expect(result.current.error).toBe('withdraw.errors.notConfirmed')
                    expect(mockBroadcast).not.toHaveBeenCalled()
                    expect(result.current.phase).toBe('opened')
                    expect(result.current.canSignOpened).toBe(true)
                }
            )

            it('a passkey that failed on its own is still a sign failure', async () => {
                mockInit.mockResolvedValue(initResponse())
                mockSendTransactions.mockImplementationOnce(async (_calls: unknown, options: SendOptions) => {
                    options.onPrepared?.()
                    throw new Error('The authenticator failed')
                })
                const { result } = renderHook(() => usePixWithdrawSubmit({ provider: 'avenia' }), { wrapper })

                await act(async () => {
                    await result.current.submit(REQUEST, display, taken())
                })

                expect(failures()).toEqual([{ method_type: 'avenia', stage: 'sign' }])
                expect(result.current.error).toBe('friendly: The authenticator failed')
            })
        })

        // C4 (review 2026-12-13): the stages the op group is compared on
        describe('pix_withdraw_stage of a prepared op', () => {
            const order = () => stages().map((props) => [props.stage, props.outcome ?? props.prepared])

            it('a normal prepared payment: tap, prompt, open, signature, send, end', async () => {
                const answer = deferred<unknown>()
                mockInit.mockReturnValue(answer.promise)
                const { result } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

                let submitted!: Promise<void>
                act(() => {
                    submitted = result.current.submit(REQUEST, display, taken())
                })
                await flush()
                await act(async () => {
                    answer.resolve(initResponse())
                    await submitted
                })

                expect(order()).toEqual([
                    ['pay_clicked', 'op'],
                    ['signing_preparation_ready', 'op'],
                    ['lock_ready', 'success'],
                    ['signature_ready', 'success'],
                    ['request_sent', undefined],
                    ['attempt_finished', 'success'],
                ])
            })

            it('a passkey dismissed while the open is slow is reported at the dismissal, then the attempt ends', async () => {
                const answer = deferred<unknown>()
                mockInit.mockReturnValue(answer.promise)
                mockSendTransactions.mockImplementationOnce(async (_calls: unknown, options: SendOptions) => {
                    options.onPrepared?.()
                    throw dismissed()
                })
                const { result } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

                let submitted!: Promise<void>
                act(() => {
                    submitted = result.current.submit(REQUEST, display, taken())
                })
                await flush()
                // the open has not answered: the dismissal is already reported
                expect(order()).toEqual([
                    ['pay_clicked', 'op'],
                    ['signing_preparation_ready', 'op'],
                    ['signature_ready', 'cancelled'],
                ])

                await act(async () => {
                    answer.resolve(initResponse())
                    await submitted
                })
                expect(order().slice(3)).toEqual([
                    ['lock_ready', 'success'],
                    ['attempt_finished', 'cancelled'],
                ])
            })
        })

        it('with the op not ready, opens first with the token, then signs the opened withdrawal today’s way', async () => {
            mockInit.mockResolvedValue(initResponse())
            const { result } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

            await act(async () => {
                await result.current.submit(REQUEST, display, taken(null))
            })

            expect(mockInit).toHaveBeenCalledWith({ ...REQUEST, prepared: TOKEN })
            const [, options] = mockSendTransactions.mock.calls[0]
            expect(options.prepared).toBeUndefined()
            expect(options.gate).toBeUndefined()
            expect(mockBroadcast).toHaveBeenCalledTimes(1)
            expect(stages()[0]).toMatchObject({ stage: 'pay_clicked', prepared: 'commitment' })
        })

        it('sends the token in the open’s body only; the events say what was prepared and carry no key or token', async () => {
            mockInit.mockResolvedValue(initResponse())
            const { result } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

            await act(async () => {
                await result.current.submit(REQUEST, display, taken())
            })

            expect(mockInit).toHaveBeenCalledWith({ ...REQUEST, prepared: TOKEN })
            expect(stages()[0]).toMatchObject({ stage: 'pay_clicked', prepared: 'op' })
            expect(stages().find((props) => props.stage === 'signing_preparation_ready')).toMatchObject({
                prepared: 'op',
            })
            const events = JSON.stringify((posthog.capture as jest.Mock).mock.calls)
            for (const secret of [TOKEN, REQUEST.pixKey]) expect(events).not.toContain(secret)
        })

        it('a review without a preparation follows today’s order and says it prepared nothing', async () => {
            mockInit.mockResolvedValue(initResponse())
            const { result } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

            await act(async () => {
                await result.current.submit(REQUEST, display, null)
            })

            expect(mockInit).toHaveBeenCalledWith(REQUEST)
            expect(mockSendTransactions.mock.calls[0][1].prepared).toBeUndefined()
            expect(stages()[0]).toMatchObject({ stage: 'pay_clicked', prepared: 'none' })
        })
    })

    describe('cancelling an unsigned withdrawal on leave (TASK-26007)', () => {
        const cancelError = () => Object.assign(new Error('User cancelled'), { name: 'NotAllowedError' })
        beforeEach(() => localStorage.clear())

        it('does not cancel while the user stays on screen to retry, and cancels once on cancelUnsigned + unmount', async () => {
            mockInit.mockResolvedValue(initResponse())
            mockSendTransactions.mockRejectedValueOnce(cancelError())
            const { result, unmount } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

            await act(async () => {
                await result.current.submit(REQUEST, display)
            })
            expect(result.current.phase).toBe('opened')
            expect(result.current.canSignOpened).toBe(true)
            expect(mockCancelWithdrawal).not.toHaveBeenCalled()

            // Explicit leave cancels once with keepalive and resets canSignOpened; subsequent unmount is deduped.
            act(() => {
                result.current.cancelUnsigned()
            })
            expect(mockCancelWithdrawal).toHaveBeenCalledTimes(1)
            expect(mockCancelWithdrawal).toHaveBeenCalledWith('w1', { keepalive: true })
            expect(result.current.phase).toBe('idle')
            expect(result.current.canSignOpened).toBe(false)

            unmount()
            expect(mockCancelWithdrawal).toHaveBeenCalledTimes(1)
        })

        it('cancels on pagehide, resets canSignOpened for bfcache pageshow restore, and dedupes unmount', async () => {
            mockInit
                .mockResolvedValueOnce(initResponse({ intentId: 'w1' }))
                .mockResolvedValueOnce(initResponse({ intentId: 'w2' }))
            mockSendTransactions
                .mockRejectedValueOnce(cancelError())
                .mockResolvedValueOnce({ receipt: { transactionHash: MINED, status: 'success', logs: [] } })
            const { result, unmount } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

            await act(async () => {
                await result.current.submit(REQUEST, display)
            })
            expect(result.current.canSignOpened).toBe(true)

            act(() => {
                window.dispatchEvent(new Event('pagehide'))
                window.dispatchEvent(new Event('pageshow'))
            })
            expect(mockCancelWithdrawal).toHaveBeenCalledTimes(1)
            expect(mockCancelWithdrawal).toHaveBeenCalledWith('w1', { keepalive: true })
            expect(result.current.phase).toBe('idle')
            expect(result.current.canSignOpened).toBe(false)

            // Restored from bfcache: confirmOpened cannot re-sign w1; a new submit opens a fresh withdrawal.
            await act(async () => {
                await result.current.confirmOpened()
            })
            expect(mockSendTransactions).toHaveBeenCalledTimes(1)

            await act(async () => {
                await result.current.submit(REQUEST, display)
            })
            expect(mockInit).toHaveBeenCalledTimes(2)
            expect(result.current.phase).toBe('funded')

            unmount()
            expect(mockCancelWithdrawal).toHaveBeenCalledTimes(1)
        })

        it('cancels an in-flight openWithdrawal when cancelUnsigned runs mid-starting (Back to PixKeyStep)', async () => {
            let resolveOpen!: (value: unknown) => void
            mockInit.mockReturnValue(new Promise((resolve) => (resolveOpen = resolve)))
            const { result } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

            let pending!: Promise<void>
            act(() => {
                pending = result.current.submit(REQUEST, display)
            })
            expect(result.current.phase).toBe('starting')

            act(() => {
                result.current.cancelUnsigned()
            })
            expect(result.current.phase).toBe('idle')

            await act(async () => {
                resolveOpen(initResponse())
                await pending
            })
            expect(mockSendTransactions).not.toHaveBeenCalled()
            expect(mockCancelWithdrawal).toHaveBeenCalledTimes(1)
            expect(mockCancelWithdrawal).toHaveBeenCalledWith('w1', { keepalive: true })
            expect(result.current.phase).toBe('idle')
        })

        it('keeps same-screen retry signing the same opened withdrawal without cancelling', async () => {
            mockInit.mockResolvedValue(initResponse())
            mockSendTransactions
                .mockRejectedValueOnce(cancelError())
                .mockResolvedValueOnce({ receipt: { transactionHash: MINED, status: 'success', logs: [] } })
            const { result, unmount } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

            await act(async () => {
                await result.current.submit(REQUEST, display)
            })
            expect(mockCancelWithdrawal).not.toHaveBeenCalled()

            await act(async () => {
                await result.current.confirmOpened()
            })
            expect(mockInit).toHaveBeenCalledTimes(1)
            expect(result.current.phase).toBe('funded')
            unmount()
            expect(mockCancelWithdrawal).not.toHaveBeenCalled()
        })

        it('never cancels when funding may have been sent (MAYBE_SENT)', async () => {
            mockInit.mockResolvedValue(initResponse())
            mockSendTransactions.mockRejectedValueOnce(new Error('RPC timeout'))
            const { result, unmount } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

            await act(async () => {
                await result.current.submit(REQUEST, display)
            })
            expect(result.current.phase).toBe('opened')
            expect(result.current.canSignOpened).toBe(false)

            act(() => {
                result.current.cancelUnsigned()
            })
            unmount()
            expect(mockCancelWithdrawal).not.toHaveBeenCalled()
        })

        it('cancels an in-flight openWithdrawal that resolves after unmount without signing', async () => {
            let resolveOpen!: (value: unknown) => void
            mockInit.mockReturnValue(new Promise((resolve) => (resolveOpen = resolve)))
            const { result, unmount } = renderHook(() => usePixWithdrawSubmit(), { wrapper })

            let pending!: Promise<void>
            act(() => {
                pending = result.current.submit(REQUEST, display)
            })
            unmount()
            await act(async () => {
                resolveOpen(initResponse())
                await pending
            })
            expect(mockSendTransactions).not.toHaveBeenCalled()
            expect(mockCancelWithdrawal).toHaveBeenCalledTimes(1)
            expect(mockCancelWithdrawal).toHaveBeenCalledWith('w1', { keepalive: true })
        })
    })
})
