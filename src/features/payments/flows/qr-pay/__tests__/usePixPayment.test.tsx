/** @jest-environment jsdom */
import { act, renderHook, waitFor } from '@testing-library/react'
import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NuqsTestingAdapter, type UrlUpdateEvent } from 'nuqs/adapters/testing'
import type { ReactNode } from 'react'
import { decodeFunctionData, parseAbi } from 'viem'
import { ApiError } from '@/services/api-error'
import { markSpendMayHaveBroadcast } from '@/hooks/wallet/spendBroadcast'
import { PreparedPaymentRefusedError, WalletChangedError } from '@/hooks/wallet/preparedUserOp'

const USDC = '0xaf88d065e77c8cC2239327C5EDb3A432268e5831'
const BRIDGE = '0x10417734001162Ea139e8b044DFe28DbB8B28ad0'
const MINED = `0x${'ab'.repeat(32)}`

// general.utils reaches the viem clients, whose RPC-ranking timers keep the worker alive
jest.mock('@/app/actions/clients', () => ({}))
jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
jest.mock('@/i18n/app/useAppTranslations', () => ({ useAppTranslations: () => (key: string) => key }))
jest.mock('@/utils/sentry-lazy', () => ({ captureException: jest.fn() }))
jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))
jest.mock('@/utils/network-triage', () => ({ captureNetworkTriagedFailure: jest.fn() }))
jest.mock('@/constants/zerodev.consts', () => ({
    PEANUT_WALLET_CHAIN: { id: 42161 },
    PEANUT_WALLET_TOKEN: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
}))
jest.mock('@/hooks/useFriendlyError', () => ({
    useFriendlyError: () => (error: unknown) => `friendly: ${(error as Error).message}`,
}))
const mockFetchUser = jest.fn(() => Promise.resolve(null))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ fetchUser: mockFetchUser }) }))
const mockSendTransactions = jest.fn()
jest.mock('@/hooks/wallet/useWallet', () => ({
    useWallet: () => ({ sendTransactions: (...args: unknown[]) => mockSendTransactions(...args) }),
}))
// the wallet reads taken at the Pay tap, beside the open (TASK-25863)
const mockWarmup = { client: {}, startedAt: 0, smartBalance: Promise.resolve(1n), nonce: Promise.resolve(1n) }
const mockWarmSpend = jest.fn(() => mockWarmup)
jest.mock('@/hooks/wallet/useSpendWarmup', () => ({ useSpendWarmup: () => ({ warmSpend: () => mockWarmSpend() }) }))
// the wallet's op for a review's prepared commitment (TASK-25863)
const mockPrepare = jest.fn()
const mockPreparedSpend = { prepare: (...args: unknown[]) => mockPrepare(...args), isCurrent: () => true }
jest.mock('@/hooks/wallet/usePreparedSpend', () => ({ usePreparedSpend: () => mockPreparedSpend }))
const mockPreview = jest.fn()
const mockOpen = jest.fn()
const mockReport = jest.fn()
const mockCancelPayment = jest.fn((_intentId: string, _init?: unknown) =>
    Promise.resolve({ status: 'CANCELLED', cancelled: true })
)
const mockRead = jest.fn()
jest.mock('@/services/pix', () => ({
    pixApi: {
        previewPayment: (request: unknown) => mockPreview(request),
        openPayment: (request: unknown) => mockOpen(request),
        reportPaymentFunding: (intentId: string, hash: string) => mockReport(intentId, hash),
        cancelPayment: (intentId: string, init?: unknown) => mockCancelPayment(intentId, init),
        readPayment: (intentId: string) => mockRead(intentId),
    },
}))
// the app's one socket listener (SocketQueryRefresh), fed by a fake socket
const mockSocketHandlers: Record<string, Array<(data: unknown) => void>> = {}
jest.mock('@/services/websocket', () => ({
    getWebSocketInstance: () => ({
        on: (event: string, cb: (data: unknown) => void) => {
            ;(mockSocketHandlers[event] ??= []).push(cb)
        },
        off: (event: string, cb: (data: unknown) => void) => {
            mockSocketHandlers[event] = (mockSocketHandlers[event] ?? []).filter((h) => h !== cb)
        },
        connect: () => undefined,
        disconnect: () => undefined,
    }),
}))
jest.mock('@/hooks/useRainCardOverview', () => ({ RAIN_CARD_OVERVIEW_QUERY_KEY: 'rain-card-overview' }))

import posthog from 'posthog-js'
import * as Sentry from '@/utils/sentry-lazy'
import { captureNetworkTriagedFailure } from '@/utils/network-triage'
import { usePixPayment } from '../usePixPayment'
import { SocketQueryRefresh } from '@/components/Global/SocketQueryRefresh'

const DEPOSIT_ABI = parseAbi(['function depositWithId(address tokenAddress, uint256 amount, uint256 commitmentId)'])
const FIXED_CODE = '000201-fixed'
const OPEN_CODE = '000201-open'
const display = (amountBrl: string, withdrawUsd: string, amountFixed = true) => ({
    amountBrl,
    amountFixed,
    merchantName: 'PADARIA PAO DOURADO LTDA',
    merchantTaxIdMasked: '12.345.678/0001-95',
    bankName: 'Banco Inter S.A.',
    withdrawUsd,
    rate: '5.364547',
    fixedFeeBrl: '0.75',
    arrivalEstimateSeconds: 60,
    provider: 'Avenia',
})
const FIXED = display('42.50', '8.062211')
const units = (usd: string) => {
    const [whole, fraction = ''] = usd.split('.')
    return BigInt(whole + fraction.padEnd(6, '0').slice(0, 6)).toString()
}
const opened = (shown = FIXED, intentId = 'pay-1') => ({
    provider: 'avenia',
    intentId,
    display: shown,
    sign: {
        kind: 'deposit-with-id',
        contractAddress: BRIDGE,
        tokenAddress: USDC,
        payAmount: shown.withdrawUsd,
        payAmountUnits: units(shown.withdrawUsd),
        commitmentId: '6aeb17ea29f84d1e9b0c3a5d7e2f1c08',
        quoteExpiresAt: new Date(Date.now() + 60_000).toISOString(),
        ticketExpiresAt: new Date(Date.now() + 600_000).toISOString(),
    },
})
const refusal = (status: number, body: Record<string, unknown>) =>
    new ApiError(String(body.error ?? 'refused'), {
        status,
        code: body.code as string,
        intentId: body.intentId as string | undefined,
        minimum: body.minAmount ? { amount: body.minAmount as string, currency: 'BRL' } : undefined,
    })

describe('usePixPayment', () => {
    let queryClient: QueryClient
    let urlUpdates: UrlUpdateEvent[]
    const wrapper = ({ children }: { children: ReactNode }) => (
        <NuqsTestingAdapter hasMemory onUrlUpdate={(event) => urlUpdates.push(event)}>
            <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
        </NuqsTestingAdapter>
    )
    const render = (props: { brCode: string; amountBrl?: string }) =>
        renderHook(
            ({ amountBrl }: { amountBrl?: string }) =>
                usePixPayment({
                    brCode: props.brCode,
                    timestamp: '1',
                    enabled: true,
                    canStart: true,
                    amountBrl,
                    minimumBrl: '5',
                }),
            { wrapper, initialProps: { amountBrl: props.amountBrl } }
        )

    const urlIntentId = () => urlUpdates.at(-1)?.searchParams.get('intentId') ?? null

    beforeEach(() => {
        jest.clearAllMocks()
        sessionStorage.clear()
        localStorage.clear()
        urlUpdates = []
        queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
        mockReport.mockResolvedValue({ status: 'PROCESSING' })
        mockRead.mockResolvedValue({ provider: 'avenia', intentId: 'pay-1', state: 'processing', status: 'PROCESSING' })
    })

    it("a code with its own amount: reviews it, opens it for the review's spend, signs one bridge and reports it", async () => {
        mockPreview.mockResolvedValue(FIXED)
        mockOpen.mockResolvedValue(opened())
        mockSendTransactions.mockResolvedValue({ receipt: { status: 'success', transactionHash: MINED, logs: [] } })
        const { result } = render({ brCode: FIXED_CODE })

        await waitFor(() => expect(result.current.reviewed).toEqual(FIXED))
        expect(mockPreview).toHaveBeenCalledWith({ brCode: FIXED_CODE })
        expect(result.current.amountFixed).toBe(true)

        await act(async () => {
            await result.current.pay()
        })

        // no amount for a code that has one; the review's USDC is the ceiling
        const request = mockOpen.mock.calls[0][0]
        expect(request).toEqual({
            brCode: FIXED_CODE,
            maxSpendUsd: '8.062211',
            idempotencyKey: expect.stringMatching(/^[0-9a-f]{32}$/),
        })
        const [calls, options] = mockSendTransactions.mock.calls[0]
        expect(options).toMatchObject({ chainId: '42161', requiredUsdcAmount: 8_062_211n, kind: 'QR_PAY' })
        expect(decodeFunctionData({ abi: DEPOSIT_ABI, data: calls[1].data }).args).toEqual([
            USDC,
            8_062_211n,
            BigInt('0x6aeb17ea29f84d1e9b0c3a5d7e2f1c08'),
        ])
        expect(mockReport).toHaveBeenCalledWith('pay-1', MINED)
        // the URL names the payment, so a reload reads it instead of offering Pay again
        await waitFor(() => expect(urlIntentId()).toBe('pay-1'))
        await waitFor(() => expect(result.current.outcome).toBe('processing'))

        mockRead.mockResolvedValue({ provider: 'avenia', intentId: 'pay-1', state: 'paid', status: 'COMPLETED' })
        await act(async () => {
            await queryClient.invalidateQueries({ queryKey: ['pix-pay'] })
        })
        await waitFor(() => expect(result.current.outcome).toBe('paid'))
    })

    it('a code without an amount: no call under the route minimum, then a review of the reais typed', async () => {
        mockPreview.mockImplementation(async (request: { amountBrl?: string }) => {
            if (!request.amountBrl) throw refusal(400, { code: 'PAYMENT_DESTINATION_MISSING_AMOUNT' })
            return display(request.amountBrl, '9.460000', false)
        })
        const { result, rerender } = render({ brCode: OPEN_CODE })
        await waitFor(() => expect(result.current.amountFixed).toBe(false))
        expect(result.current.codeRefusal).toBeNull()

        rerender({ amountBrl: '4' })
        await new Promise((resolve) => setTimeout(resolve, 700))
        await act(async () => {
            await result.current.pay()
        })
        expect(mockPreview).toHaveBeenCalledTimes(1)
        expect(mockOpen).not.toHaveBeenCalled()
        expect(mockSendTransactions).not.toHaveBeenCalled()

        rerender({ amountBrl: '50' })
        await waitFor(() => expect(result.current.reviewed?.amountBrl).toBe('50'), { timeout: 2_000 })
        expect(mockPreview).toHaveBeenLastCalledWith({ brCode: OPEN_CODE, amountBrl: '50' })
    })

    it('a code whose own amount is under the route minimum is reviewed, and Pay calls nothing', async () => {
        mockPreview.mockResolvedValue(display('3.00', '0.699000'))
        const { result } = render({ brCode: FIXED_CODE })
        await waitFor(() => expect(result.current.reviewed?.amountBrl).toBe('3.00'))
        await act(async () => {
            await result.current.pay()
        })
        expect(mockOpen).not.toHaveBeenCalled()
        expect(mockSendTransactions).not.toHaveBeenCalled()
    })

    it('a payment already past its signature is read, never signed again', async () => {
        mockPreview.mockResolvedValue(FIXED)
        mockOpen.mockRejectedValue(refusal(409, { code: 'PIX_PAYMENT_EXISTS', intentId: 'pay-0' }))
        const { result } = render({ brCode: FIXED_CODE })
        await waitFor(() => expect(result.current.reviewed).not.toBeNull())

        await act(async () => {
            await result.current.pay()
        })

        expect(mockSendTransactions).not.toHaveBeenCalled()
        await waitFor(() => expect(urlIntentId()).toBe('pay-0'))
        await waitFor(() => expect(mockRead).toHaveBeenCalledWith('pay-0'))
        expect(result.current.outcome).toBe('processing')
    })

    // review 2, finding 2: two tabs of one scan share its key, so the API hands both the same sign
    it('a payment whose deposit this device may have sent is read, never signed again', async () => {
        mockPreview.mockResolvedValue(FIXED)
        mockOpen.mockResolvedValue(opened())
        localStorage.setItem('pix-withdraw-sent:pay-1', '1')
        const { result } = render({ brCode: FIXED_CODE })
        await waitFor(() => expect(result.current.reviewed).toEqual(FIXED))

        await act(async () => {
            await result.current.pay()
        })

        expect(mockOpen).toHaveBeenCalledTimes(1)
        expect(mockSendTransactions).not.toHaveBeenCalled()
        await waitFor(() => expect(urlIntentId()).toBe('pay-1'))
        await waitFor(() => expect(mockRead).toHaveBeenCalledWith('pay-1'))
        await waitFor(() => expect(result.current.outcome).toBe('processing'))
    })

    // review 2, finding 7
    it('a refused read for the user’s spent lookup budget shows the wait-a-moment line', async () => {
        mockPreview.mockResolvedValue(FIXED)
        mockOpen.mockRejectedValue(refusal(429, { code: 'PIX_KEY_LOOKUP_THROTTLED' }))
        const { result } = render({ brCode: FIXED_CODE })
        await waitFor(() => expect(result.current.reviewed).toEqual(FIXED))
        await act(async () => {
            await result.current.pay()
        })
        expect(result.current.error).toBe('errors.throttled')
    })

    it('names the USDC it signed for, which the success shows, where the open’s figures beat the review’s', async () => {
        mockPreview.mockResolvedValue(FIXED)
        mockOpen.mockResolvedValue(opened(display('42.50', '8.050000')))
        mockSendTransactions.mockResolvedValue({ receipt: { status: 'success', transactionHash: MINED, logs: [] } })
        const { result } = render({ brCode: FIXED_CODE })
        await waitFor(() => expect(result.current.reviewed).toEqual(FIXED))
        expect(result.current.signedUsd).toBeNull()
        await act(async () => {
            await result.current.pay()
        })
        expect(mockSendTransactions.mock.calls[0][1]).toMatchObject({ requiredUsdcAmount: 8_050_000n })
        expect(result.current.signedUsd).toBe('8.050000')
    })

    it('a dismissed passkey sends nothing: the form stays, and the next tap opens the same payment again', async () => {
        mockPreview.mockResolvedValue(FIXED)
        mockOpen.mockResolvedValue(opened())
        const cancelled = new Error('The operation either timed out or was not allowed.')
        cancelled.name = 'NotAllowedError'
        mockSendTransactions.mockRejectedValueOnce(cancelled)
        const { result } = render({ brCode: FIXED_CODE })
        await waitFor(() => expect(result.current.reviewed).not.toBeNull())

        await act(async () => {
            await result.current.pay()
        })
        expect(result.current.phase).toBe('idle')
        expect(result.current.error).toBe('errors.confirmTransaction')
        await waitFor(() => expect(urlIntentId()).toBeNull())

        mockSendTransactions.mockResolvedValue({ receipt: { status: 'success', transactionHash: MINED, logs: [] } })
        await act(async () => {
            await result.current.pay()
        })
        // one key per scan and amount: the retry answers the same payment
        expect(mockOpen.mock.calls[1][0].idempotencyKey).toBe(mockOpen.mock.calls[0][0].idempotencyKey)
        expect(mockReport).toHaveBeenCalledWith('pay-1', MINED)
    })

    // a card spend's session-key try crossed and failed ambiguously, then the passkey fallback was dismissed
    it('a dismissed passkey after a try that may have broadcast is read, never paid again', async () => {
        mockPreview.mockResolvedValue(FIXED)
        mockOpen.mockResolvedValue(opened())
        const cancelled = new Error('The operation either timed out or was not allowed.')
        cancelled.name = 'NotAllowedError'
        mockSendTransactions.mockRejectedValueOnce(markSpendMayHaveBroadcast(cancelled))
        const { result } = render({ brCode: FIXED_CODE })
        await waitFor(() => expect(result.current.reviewed).not.toBeNull())

        await act(async () => {
            await result.current.pay()
        })

        expect(result.current.phase).toBe('unconfirmed')
        expect(localStorage.getItem('pix-withdraw-sent:pay-1')).toBe('1')
        await waitFor(() => expect(urlIntentId()).toBe('pay-1'))
    })

    // Aleks, 2026-11-15: no "processing" status behind the passkey prompt; the review waits for the signature
    it('while the passkey is open, the payment it opened has no outcome and is not read', async () => {
        mockPreview.mockResolvedValue(FIXED)
        mockOpen.mockResolvedValue(opened())
        let signed!: (result: unknown) => void
        mockSendTransactions.mockImplementation(() => new Promise((resolve) => (signed = resolve)))
        const { result } = render({ brCode: FIXED_CODE })
        await waitFor(() => expect(result.current.reviewed).not.toBeNull())

        let payment!: Promise<void>
        act(() => {
            payment = result.current.pay()
        })
        await waitFor(() => expect(result.current.phase).toBe('signing'))
        // the URL and the device mark already name the payment, so a reload reads it; this page waits
        expect(result.current.intentId).toBe('pay-1')
        expect(result.current.outcome).toBeNull()
        expect(mockRead).not.toHaveBeenCalled()

        await act(async () => {
            signed({ receipt: { status: 'success', transactionHash: MINED, logs: [] } })
            await payment
        })
        expect(result.current.phase).toBe('sent')
        await waitFor(() => expect(result.current.outcome).toBe('processing'))
    })

    it('an open whose spend moved against the user is held unsigned; the next tap signs that same payment', async () => {
        mockPreview.mockResolvedValue(FIXED)
        const moved = display('42.50', '8.090000')
        mockOpen.mockResolvedValue(opened(moved))
        mockSendTransactions.mockResolvedValue({ receipt: { status: 'success', transactionHash: MINED, logs: [] } })
        const { result } = render({ brCode: FIXED_CODE })
        await waitFor(() => expect(result.current.reviewed).not.toBeNull())

        await act(async () => {
            await result.current.pay()
        })
        expect(mockSendTransactions).not.toHaveBeenCalled()
        expect(result.current.notice).toBe('reviewUpdatedQuote')
        expect(result.current.reviewed?.withdrawUsd).toBe('8.090000')

        await act(async () => {
            await result.current.pay()
        })
        expect(mockOpen).toHaveBeenCalledTimes(1)
        expect(mockSendTransactions.mock.calls[0][1]).toMatchObject({ requiredUsdcAmount: 8_090_000n })
    })

    // API-CONTRACT-M5 §2: a re-quote at the open would pay other reais than the user entered
    it('a quote that changed at the open shows the amount-changed line and reviews the code again', async () => {
        mockPreview.mockResolvedValue(FIXED)
        mockOpen.mockRejectedValue(refusal(409, { code: 'PIX_QUOTE_CHANGED' }))
        const { result } = render({ brCode: FIXED_CODE })
        await waitFor(() => expect(result.current.reviewed).toEqual(FIXED))

        await act(async () => {
            await result.current.pay()
        })

        expect(result.current.error).toBe('withdraw.errors.quoteChanged')
        expect(result.current.phase).toBe('idle')
        await waitFor(() => expect(mockPreview).toHaveBeenCalledTimes(2))
        expect(mockSendTransactions).not.toHaveBeenCalled()
    })

    // review 2, finding 4: the API ends the payment it recorded under a key it refused
    it.each([
        ['PIX_QUOTE_CHANGED', refusal(409, { code: 'PIX_QUOTE_CHANGED' })],
        ['PIX_LIMIT_EXCEEDED', refusal(422, { code: 'PIX_LIMIT_EXCEEDED' })],
        ['PROVIDER_UNAVAILABLE (502)', refusal(502, { code: 'PROVIDER_UNAVAILABLE' })],
        ['a 400 without a code', refusal(400, {})],
    ])('an open the API refused (%s): the next Pay opens with a new key', async (_label, refused) => {
        mockPreview.mockResolvedValue(FIXED)
        mockOpen.mockRejectedValueOnce(refused).mockResolvedValueOnce(opened())
        mockSendTransactions.mockResolvedValue({ receipt: { status: 'success', transactionHash: MINED, logs: [] } })
        const { result } = render({ brCode: FIXED_CODE })
        await waitFor(() => expect(result.current.reviewed).toEqual(FIXED))

        await act(async () => {
            await result.current.pay()
        })
        await waitFor(() => expect(result.current.reviewed).toEqual(FIXED))
        await act(async () => {
            await result.current.pay()
        })

        expect(mockOpen).toHaveBeenCalledTimes(2)
        expect(mockOpen.mock.calls[1][0].idempotencyKey).not.toBe(mockOpen.mock.calls[0][0].idempotencyKey)
    })

    it.each([
        ['no answer (offline)', new TypeError('Failed to fetch')],
        ['a 504 the API did not name', refusal(504, {})],
    ])('an open with %s may have opened a payment: the next Pay asks with the same key', async (_label, lost) => {
        mockPreview.mockResolvedValue(FIXED)
        mockOpen.mockRejectedValueOnce(lost).mockResolvedValueOnce(opened())
        mockSendTransactions.mockResolvedValue({ receipt: { status: 'success', transactionHash: MINED, logs: [] } })
        const { result } = render({ brCode: FIXED_CODE })
        await waitFor(() => expect(result.current.reviewed).toEqual(FIXED))

        await act(async () => {
            await result.current.pay()
        })
        await act(async () => {
            await result.current.pay()
        })

        expect(mockOpen.mock.calls[1][0].idempotencyKey).toBe(mockOpen.mock.calls[0][0].idempotencyKey)
    })

    // API review 2 (6575b4dd8): a same-key retry after a payment that ended with nothing paid
    it('nothing was paid (PIX_QUOTE_EXPIRED at the open): the scan-again line, and the next Pay opens with a new key', async () => {
        mockPreview.mockResolvedValue(FIXED)
        mockOpen.mockRejectedValueOnce(refusal(409, { code: 'PIX_QUOTE_EXPIRED' })).mockResolvedValueOnce(opened())
        mockSendTransactions.mockResolvedValue({ receipt: { status: 'success', transactionHash: MINED, logs: [] } })
        const { result } = render({ brCode: FIXED_CODE })
        await waitFor(() => expect(result.current.reviewed).toEqual(FIXED))

        await act(async () => {
            await result.current.pay()
        })
        expect(result.current.error).toBe('errors.restartScan')
        expect(urlIntentId()).toBeNull()

        await waitFor(() => expect(result.current.reviewed).toEqual(FIXED))
        await act(async () => {
            await result.current.pay()
        })
        expect(mockOpen.mock.calls[1][0].idempotencyKey).not.toBe(mockOpen.mock.calls[0][0].idempotencyKey)
    })

    it('a lapsed payment the same key opened (PIX_PAYMENT_EXISTS) is read, not paid again', async () => {
        mockPreview.mockResolvedValue(FIXED)
        mockOpen.mockRejectedValue(refusal(409, { code: 'PIX_PAYMENT_EXISTS', intentId: 'pay-lapsed' }))
        mockRead.mockResolvedValue({
            provider: 'avenia',
            intentId: 'pay-lapsed',
            state: 'cancelled',
            status: 'CANCELLED',
            perk: null,
        })
        const { result } = render({ brCode: FIXED_CODE })
        await waitFor(() => expect(result.current.reviewed).toEqual(FIXED))

        await act(async () => {
            await result.current.pay()
        })
        await waitFor(() => expect(result.current.outcome).toBe('cancelled'))
        expect(mockSendTransactions).not.toHaveBeenCalled()
    })

    // API review 2 (dc2b6bc50): a second scan of a fixed-amount code while the first attempt holds its USDC
    it('an amount another payment still holds says so in QR words, not the withdrawal line', async () => {
        mockPreview.mockResolvedValue(FIXED)
        mockOpen.mockRejectedValue(refusal(409, { code: 'WITHDRAWAL_IN_PROGRESS' }))
        const { result } = render({ brCode: FIXED_CODE })
        await waitFor(() => expect(result.current.reviewed).toEqual(FIXED))

        await act(async () => {
            await result.current.pay()
        })
        expect(result.current.error).toBe('errors.amountHeld')
        expect(mockSendTransactions).not.toHaveBeenCalled()
    })

    it('a refused review of the code is the scan refusal, in the QR copy', async () => {
        mockPreview.mockRejectedValue(refusal(422, { code: 'PIX_KEY_BLOCKED' }))
        const { result } = render({ brCode: FIXED_CODE })
        await waitFor(() => expect(result.current.codeRefusal).toBe('errors.merchantNotAvailable'))
        await act(async () => {
            await result.current.pay()
        })
        expect(mockOpen).not.toHaveBeenCalled()
    })

    describe('the same QR analytics as Manteca, with the route’s provider (TASK-24947 M5)', () => {
        const captured = (event: string) =>
            (posthog.capture as jest.Mock).mock.calls.filter(([name]) => name === event).map(([, props]) => props)

        it('reports each stage of an attempt under qr_payment_stage, provider avenia, ending with the paid read', async () => {
            mockPreview.mockResolvedValue(FIXED)
            mockOpen.mockResolvedValue(opened())
            mockSendTransactions.mockResolvedValue({ receipt: { status: 'success', transactionHash: MINED, logs: [] } })
            mockRead.mockResolvedValue({
                provider: 'avenia',
                intentId: 'pay-1',
                state: 'paid',
                status: 'COMPLETED',
                perk: null,
            })
            const { result } = renderHook(
                () =>
                    usePixPayment({
                        brCode: FIXED_CODE,
                        timestamp: '1',
                        enabled: true,
                        canStart: true,
                        amountBrl: undefined,
                        minimumBrl: '5',
                        provider: 'avenia',
                    }),
                { wrapper }
            )
            await waitFor(() => expect(result.current.reviewed).toEqual(FIXED))
            expect(captured('pix_qr_init_result')).toEqual([
                expect.objectContaining({ outcome: 'ready', provider: 'avenia' }),
            ])

            await act(async () => {
                await result.current.pay()
            })
            await waitFor(() => expect(result.current.outcome).toBe('paid'))

            const stages = captured('qr_payment_stage')
            expect(stages.every((props) => props.provider === 'avenia' && props.qr_type === 'PIX')).toBe(true)
            expect(stages.map((props) => props.stage)).toEqual([
                'pay_clicked',
                'lock_ready',
                'signature_ready',
                'request_sent',
                'response_received',
                'success_committed',
                'attempt_finished',
            ])
            expect(stages.at(-1)).toMatchObject({ outcome: 'success' })
            expect(new Set(stages.map((props) => props.client_payment_attempt_id)).size).toBe(1)
        })

        it('a refused open finishes the attempt as failed, naming the refusal', async () => {
            mockPreview.mockResolvedValue(FIXED)
            mockOpen.mockRejectedValue(refusal(422, { code: 'PIX_LIMIT_EXCEEDED' }))
            const { result } = renderHook(
                () =>
                    usePixPayment({
                        brCode: FIXED_CODE,
                        timestamp: '1',
                        enabled: true,
                        canStart: true,
                        amountBrl: undefined,
                        minimumBrl: '5',
                        provider: 'avenia',
                    }),
                { wrapper }
            )
            await waitFor(() => expect(result.current.reviewed).toEqual(FIXED))
            await act(async () => {
                await result.current.pay()
            })
            const stages = captured('qr_payment_stage')
            expect(stages.map((props) => [props.stage, props.outcome, props.failure_code])).toEqual([
                ['pay_clicked', undefined, undefined],
                ['lock_ready', 'failed', 'PIX_LIMIT_EXCEEDED'],
                ['attempt_finished', 'failed', undefined],
            ])
        })
    })

    // TASK-25863: the wallet reads that do not need the open run beside it, and the prompt is timed
    describe('the Pay tap’s warm-up and the four moments of a payment', () => {
        const stages = () =>
            (posthog.capture as jest.Mock).mock.calls
                .filter(([name]) => name === 'qr_payment_stage')
                .map(([, props]) => props)
        const stageNames = () => stages().map((props) => props.stage)
        type SendOptions = {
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

        it('starts the warm-up at the tap, before the open answers, and hands it to the deposit send', async () => {
            mockPreview.mockResolvedValue(FIXED)
            let answer!: (value: unknown) => void
            mockOpen.mockReturnValue(new Promise((resolve) => (answer = resolve)))
            mockSendTransactions.mockResolvedValue({ receipt: { status: 'success', transactionHash: MINED, logs: [] } })
            const { result } = render({ brCode: FIXED_CODE })
            await waitFor(() => expect(result.current.reviewed).toEqual(FIXED))

            let payment!: Promise<void>
            act(() => {
                payment = result.current.pay()
            })
            await waitFor(() => expect(mockOpen).toHaveBeenCalledTimes(1))
            expect(mockWarmSpend).toHaveBeenCalledTimes(1)
            expect(mockSendTransactions).not.toHaveBeenCalled()

            await act(async () => {
                answer(opened())
                await payment
            })
            expect(mockSendTransactions.mock.calls[0][1].warm).toBe(mockWarmup)
            expect(mockWarmSpend).toHaveBeenCalledTimes(1)
        })

        it('a refused open drops the warm-up and sends nothing', async () => {
            mockPreview.mockResolvedValue(FIXED)
            mockOpen.mockRejectedValue(refusal(422, { code: 'PIX_LIMIT_EXCEEDED' }))
            const { result } = render({ brCode: FIXED_CODE })
            await waitFor(() => expect(result.current.reviewed).toEqual(FIXED))
            await act(async () => {
                await result.current.pay()
            })
            expect(mockWarmSpend).toHaveBeenCalledTimes(1)
            expect(mockSendTransactions).not.toHaveBeenCalled()
        })

        it('reports the tap, the open, the strategy, the prompt and the signature as each happens, then the mined send', async () => {
            mockPreview.mockResolvedValue(FIXED)
            mockOpen.mockResolvedValue(opened())
            let seenAtSignature: string[] = []
            mockSendTransactions.mockImplementation(
                walletSpend(async (seen) => {
                    seenAtSignature = seen
                    return { receipt: { status: 'success', transactionHash: MINED, logs: [] } }
                })
            )
            mockRead.mockResolvedValue({ provider: 'avenia', intentId: 'pay-1', state: 'paid', perk: null })
            const { result } = render({ brCode: FIXED_CODE })
            await waitFor(() => expect(result.current.reviewed).toEqual(FIXED))

            await act(async () => {
                await result.current.pay()
            })
            await waitFor(() => expect(result.current.outcome).toBe('paid'))

            // the signature is reported when it returns, before the send and its receipt
            expect(seenAtSignature).toEqual([
                'pay_clicked',
                'lock_ready',
                'strategy_ready',
                'signing_preparation_ready',
                'signature_ready',
            ])
            expect(stageNames()).toEqual([
                'pay_clicked',
                'lock_ready',
                'strategy_ready',
                'signing_preparation_ready',
                'signature_ready',
                'request_sent',
                'response_received',
                'success_committed',
                'attempt_finished',
            ])
            expect(stages().find((props) => props.stage === 'signature_ready')).toMatchObject({
                outcome: 'success',
                strategy: 'smart-only',
            })
            const elapsed = stages().map((props) => props.elapsed_ms as number)
            expect(elapsed).toEqual([...elapsed].sort((a, b) => a - b))
        })

        it('a dismissed passkey reports its signature as cancelled, once', async () => {
            mockPreview.mockResolvedValue(FIXED)
            mockOpen.mockResolvedValue(opened())
            mockSendTransactions.mockImplementation(async (_calls: unknown, options: SendOptions) => {
                options.onStrategyDecided?.('smart-only')
                options.onPrepared?.()
                throw Object.assign(new Error('The operation was not allowed.'), { name: 'NotAllowedError' })
            })
            const { result } = render({ brCode: FIXED_CODE })
            await waitFor(() => expect(result.current.reviewed).toEqual(FIXED))

            await act(async () => {
                await result.current.pay()
            })

            expect(stages().map((props) => [props.stage, props.outcome])).toEqual([
                ['pay_clicked', undefined],
                ['lock_ready', 'success'],
                ['strategy_ready', undefined],
                ['signing_preparation_ready', undefined],
                ['signature_ready', 'cancelled'],
                ['attempt_finished', 'cancelled'],
            ])
        })

        it('a send that fails after the signature reports no second signature, and the read finishes it', async () => {
            mockPreview.mockResolvedValue(FIXED)
            mockOpen.mockResolvedValue(opened())
            mockSendTransactions.mockImplementation(
                walletSpend(async () => {
                    throw new Error('bundler did not answer')
                })
            )
            const { result } = render({ brCode: FIXED_CODE })
            await waitFor(() => expect(result.current.reviewed).toEqual(FIXED))

            await act(async () => {
                await result.current.pay()
            })

            expect(result.current.phase).toBe('unconfirmed')
            expect(stages().filter((props) => props.stage === 'signature_ready')).toEqual([
                expect.objectContaining({ outcome: 'success' }),
            ])
            expect(stageNames()).not.toContain('attempt_finished')
        })

        it('a reverted send finishes failed, with the one signature it had', async () => {
            mockPreview.mockResolvedValue(FIXED)
            mockOpen.mockResolvedValue(opened())
            mockSendTransactions.mockImplementation(
                walletSpend(async () => ({ receipt: { status: 'reverted', transactionHash: MINED, logs: [] } }))
            )
            const { result } = render({ brCode: FIXED_CODE })
            await waitFor(() => expect(result.current.reviewed).toEqual(FIXED))

            await act(async () => {
                await result.current.pay()
            })

            expect(
                stages()
                    .map((props) => [props.stage, props.outcome])
                    .slice(-2)
            ).toEqual([
                ['signature_ready', 'success'],
                ['attempt_finished', 'failed'],
            ])
        })
    })

    // TASK-25863: the review prepares Rhino's commitment and the wallet its op, so the passkey is asked at the tap
    describe('Rhino’s commitment prepared before the tap', () => {
        const TOKEN = 'prep.token-1'
        const COMMITMENT = '6aeb17ea29f84d1e9b0c3a5d7e2f1c08'
        const HANDLE = { client: {}, callData: '0xcd', op: { nonce: 7n }, preparedAt: Date.now() }
        const RECEIPT = { receipt: { status: 'success', transactionHash: MINED, logs: [] } }
        const prepared = (token = TOKEN, signWithinMs = 90_000, shown = FIXED) => ({
            ...shown,
            prepared: {
                token,
                signWithinMs,
                sign: {
                    kind: 'deposit-with-id',
                    contractAddress: BRIDGE,
                    tokenAddress: USDC,
                    payAmount: shown.withdrawUsd,
                    payAmountUnits: units(shown.withdrawUsd),
                    commitmentId: COMMITMENT,
                    quoteExpiresAt: new Date(Date.now() + 180_000).toISOString(),
                },
            },
        })
        type SendOptions = {
            prepared?: unknown
            gate?: () => Promise<void>
            onPrepared?: () => void
            onBroadcast?: (broadcast: unknown) => void
        }
        const deferred = <T,>() => {
            let resolve!: (value: T) => void
            let reject!: (reason: unknown) => void
            const promise = new Promise<T>((res, rej) => {
                resolve = res
                reject = rej
            })
            return { promise, resolve, reject }
        }
        // the wallet's own send: what leaves the device, never a callback of the flow
        const mockBroadcast = jest.fn()
        const order: string[] = []
        /** A smart-only spend as the wallet runs it: the prompt, the signature, the gate, then the send. */
        const wallet =
            (signature: Promise<unknown> = Promise.resolve()) =>
            async (calls: unknown, options: SendOptions) => {
                order.push('prompt')
                options.onPrepared?.()
                await signature
                await options.gate?.()
                options.onBroadcast?.({ via: 'wallet', userOp: null })
                order.push('send')
                mockBroadcast(calls)
                return RECEIPT
            }
        const stages = () =>
            (posthog.capture as jest.Mock).mock.calls
                .filter(([name]) => name === 'qr_payment_stage')
                .map(([, props]) => props)
        const sentMark = () => localStorage.getItem('pix-withdraw-sent:pay-1')
        /** The review is on screen and the wallet's op for its commitment is ready. */
        const reviewReady = async () => {
            const view = render({ brCode: FIXED_CODE })
            await waitFor(() => expect(view.result.current.reviewed?.prepared?.token).toBe(TOKEN))
            await waitFor(() => expect(mockPrepare).toHaveBeenCalledTimes(1))
            await act(async () => {})
            return view
        }
        const startPay = (result: { current: ReturnType<typeof usePixPayment> }) => {
            let payment!: Promise<void>
            act(() => {
                payment = result.current.pay()
            })
            return payment
        }
        const flush = () => act(async () => new Promise((resolve) => setTimeout(resolve, 20)))

        beforeEach(() => {
            order.length = 0
            mockPrepare.mockResolvedValue(HANDLE)
            mockPreview.mockResolvedValue(prepared())
            mockSendTransactions.mockImplementation(wallet())
        })
        // the tests after this block set their own answers
        afterEach(() => {
            for (const mock of [mockPrepare, mockPreview, mockOpen, mockSendTransactions]) mock.mockReset()
        })

        it('prepares the wallet’s op for exactly the calls the deposit sends', async () => {
            await reviewReady()
            const [calls, options] = mockPrepare.mock.calls[0]
            expect(options).toEqual({ requiredUsdcAmount: 8_062_211n })
            expect(decodeFunctionData({ abi: DEPOSIT_ABI, data: calls[1].data }).args).toEqual([
                USDC,
                8_062_211n,
                BigInt(`0x${COMMITMENT}`),
            ])
        })

        describe('the app never sends before the open’s ok for the same commitment', () => {
            it('with the passkey signed and the open pending, nothing leaves; the open’s ok lets exactly one send go', async () => {
                const answer = deferred<unknown>()
                mockOpen.mockReturnValue(answer.promise)
                const { result } = await reviewReady()

                const payment = startPay(result)
                await flush()

                expect(mockSendTransactions).toHaveBeenCalledTimes(1)
                expect(mockSendTransactions.mock.calls[0][1]).toMatchObject({ prepared: HANDLE })
                expect(mockBroadcast).not.toHaveBeenCalled()
                // no mark, no URL: nothing may have left
                expect(sentMark()).toBeNull()
                expect(urlIntentId()).toBeNull()

                await act(async () => {
                    answer.resolve(opened())
                    await payment
                })
                expect(mockBroadcast).toHaveBeenCalledTimes(1)
                expect(sentMark()).toBe('1')
                await waitFor(() => expect(urlIntentId()).toBe('pay-1'))
                expect(result.current.signedUsd).toBe('8.062211')
                expect(mockReport).toHaveBeenCalledWith('pay-1', MINED)
            })

            it('asks the passkey before the open answers', async () => {
                const answer = deferred<unknown>()
                mockOpen.mockImplementation(() => {
                    order.push('open')
                    return answer.promise.then((value) => {
                        order.push('open answered')
                        return value
                    })
                })
                const { result } = await reviewReady()

                const payment = startPay(result)
                await flush()
                await act(async () => {
                    answer.resolve(opened())
                    await payment
                })

                expect(order).toEqual(['open', 'prompt', 'open answered', 'send'])
            })

            it('an open that refused sends nothing, ever', async () => {
                mockOpen.mockRejectedValue(refusal(409, { code: 'PIX_QUOTE_CHANGED' }))
                const { result } = await reviewReady()

                await act(async () => {
                    await result.current.pay()
                })
                await flush()

                expect(mockSendTransactions).toHaveBeenCalledTimes(1)
                expect(mockBroadcast).not.toHaveBeenCalled()
                expect(sentMark()).toBeNull()
                expect(urlIntentId()).toBeNull()
                expect(result.current.error).toBe('withdraw.errors.quoteChanged')
                expect(result.current.phase).toBe('idle')
            })

            // its own refusal line, as today
            it('an open refused for its own reason sends nothing and shows that refusal', async () => {
                mockOpen.mockRejectedValue(refusal(422, { code: 'PIX_LIMIT_EXCEEDED' }))
                const { result } = await reviewReady()

                await act(async () => {
                    await result.current.pay()
                })
                await flush()

                expect(mockBroadcast).not.toHaveBeenCalled()
                expect(sentMark()).toBeNull()
                expect(result.current.error).toBe('errors.monthlyCapReachedFixedAmount')
            })

            it('an open that answered another commitment sends nothing; that payment is held for the next tap', async () => {
                const other = opened()
                other.sign.commitmentId = 'ffeb17ea29f84d1e9b0c3a5d7e2f1c08'
                mockOpen.mockResolvedValue(other)
                const { result } = await reviewReady()

                await act(async () => {
                    await result.current.pay()
                })

                expect(mockBroadcast).not.toHaveBeenCalled()
                expect(sentMark()).toBeNull()
                expect(result.current.notice).toBe('reviewUpdatedQuote')

                // the next tap signs the held payment in today's order: no second open, no prepared op
                await act(async () => {
                    await result.current.pay()
                })
                expect(mockOpen).toHaveBeenCalledTimes(1)
                expect(mockSendTransactions.mock.calls[1][1].prepared).toBeUndefined()
                expect(mockSendTransactions.mock.calls[1][1].gate).toBeUndefined()
                expect(
                    decodeFunctionData({ abi: DEPOSIT_ABI, data: mockSendTransactions.mock.calls[1][0][1].data })
                        .args[2]
                ).toBe(BigInt('0xffeb17ea29f84d1e9b0c3a5d7e2f1c08'))
            })

            it('an open whose Rhino quote has under 15 s left sends nothing, and says it could not sign', async () => {
                const late = opened()
                late.sign.quoteExpiresAt = new Date(Date.now() + 10_000).toISOString()
                mockOpen.mockResolvedValue(late)
                let refusal: unknown
                mockSendTransactions.mockImplementationOnce(async (calls: unknown, options: SendOptions) =>
                    wallet()(calls, {
                        ...options,
                        gate: () =>
                            options.gate!().catch((caught: unknown) => {
                                refusal = caught
                                throw caught
                            }),
                    })
                )
                const { result } = await reviewReady()

                await act(async () => {
                    await result.current.pay()
                })

                expect(refusal).toBeInstanceOf(PreparedPaymentRefusedError)
                expect(mockBroadcast).not.toHaveBeenCalled()
                expect(sentMark()).toBeNull()
                expect(urlIntentId()).toBeNull()
                expect(result.current.error).toBe('errors.signFailed')
            })
        })

        it('the wallet changed since the op was prepared: nothing is sent, and the next tap signs the opened payment in today’s order', async () => {
            mockOpen.mockResolvedValue(opened())
            mockSendTransactions.mockImplementationOnce(async (_calls: unknown, options: SendOptions) => {
                options.onPrepared?.()
                throw new WalletChangedError()
            })
            const { result } = await reviewReady()

            await act(async () => {
                await result.current.pay()
            })
            expect(mockBroadcast).not.toHaveBeenCalled()
            // C8 (review 2026-12-13): the line with a next step, and no sign failure in Sentry
            expect(result.current.error).toBe('errors.signFailed')
            expect(captureNetworkTriagedFailure).not.toHaveBeenCalled()
            expect(Sentry.captureException).not.toHaveBeenCalled()
            expect(sentMark()).toBeNull()

            await act(async () => {
                await result.current.pay()
            })
            // the same key opens the same payment, and it is signed today's way
            expect(mockOpen.mock.calls[1][0].idempotencyKey).toBe(mockOpen.mock.calls[0][0].idempotencyKey)
            expect(mockOpen.mock.calls[1][0].prepared).toBeUndefined()
            expect(mockSendTransactions.mock.calls[1][1].prepared).toBeUndefined()
            expect(mockBroadcast).toHaveBeenCalledTimes(1)
        })

        it('a passkey dismissed while the open is in flight waits for its answer, so the next tap finds that payment', async () => {
            const answer = deferred<unknown>()
            mockOpen.mockReturnValueOnce(answer.promise).mockResolvedValue(opened())
            mockSendTransactions.mockImplementationOnce(async (_calls: unknown, options: SendOptions) => {
                options.onPrepared?.()
                throw Object.assign(new Error('The operation was not allowed.'), { name: 'NotAllowedError' })
            })
            const { result } = await reviewReady()

            const payment = startPay(result)
            await flush()
            // still on the attempt: a second tap now would open nothing
            expect(result.current.phase).not.toBe('idle')
            await act(async () => {
                await result.current.pay()
            })
            expect(mockOpen).toHaveBeenCalledTimes(1)

            await act(async () => {
                answer.resolve(opened())
                await payment
            })
            expect(result.current.error).toBe('errors.confirmTransaction')
            expect(result.current.phase).toBe('idle')

            await act(async () => {
                await result.current.pay()
            })
            expect(mockOpen.mock.calls[1][0].idempotencyKey).toBe(mockOpen.mock.calls[0][0].idempotencyKey)
            expect(mockBroadcast).toHaveBeenCalledTimes(1)
        })

        it('after a refused prepared open, the next review is read without prepare and the next tap follows today’s order', async () => {
            // the API prepares only when asked
            mockPreview.mockImplementation(async (request: { prepare?: boolean }) =>
                request.prepare === false ? FIXED : prepared()
            )
            mockOpen.mockRejectedValueOnce(refusal(409, { code: 'PIX_QUOTE_CHANGED' })).mockResolvedValue(opened())
            const { result } = await reviewReady()

            await act(async () => {
                await result.current.pay()
            })
            await waitFor(() => expect(mockPreview).toHaveBeenCalledTimes(2))
            expect(mockPreview.mock.calls[1][0]).toEqual({ brCode: FIXED_CODE, prepare: false })
            await waitFor(() => expect(result.current.reviewed?.prepared).toBeUndefined())

            await act(async () => {
                await result.current.pay()
            })
            expect(mockOpen.mock.calls[1][0].prepared).toBeUndefined()
            const [, options] = mockSendTransactions.mock.calls[1]
            expect(options.prepared).toBeUndefined()
            expect(options.gate).toBeUndefined()
            expect(mockBroadcast).toHaveBeenCalledTimes(1)
        })

        // C5 (review 2026-12-13): a new request starts again at zero, but a screen a failed tap stopped stays stopped
        it('after a refused prepared open, a new amount typed is reviewed without prepare', async () => {
            mockPreview.mockImplementation(async (request: { amountBrl?: string; prepare?: boolean }) => {
                if (!request.amountBrl) throw refusal(400, { code: 'PAYMENT_DESTINATION_MISSING_AMOUNT' })
                const shown = display(request.amountBrl, '8.062211', false)
                return request.prepare === false ? shown : prepared(`t-${request.amountBrl}`, 90_000, shown)
            })
            mockOpen.mockRejectedValue(refusal(409, { code: 'PIX_QUOTE_CHANGED' }))
            const { result, rerender } = render({ brCode: OPEN_CODE, amountBrl: '42.50' })
            await waitFor(() => expect(result.current.reviewed?.prepared?.token).toBe('t-42.5'))
            await waitFor(() => expect(mockPrepare).toHaveBeenCalledTimes(1))
            await act(async () => {})

            await act(async () => {
                await result.current.pay()
            })
            rerender({ amountBrl: '43' })

            await waitFor(() =>
                expect(mockPreview).toHaveBeenCalledWith({ brCode: OPEN_CODE, amountBrl: '43', prepare: false })
            )
            expect(mockPreview).not.toHaveBeenCalledWith({ brCode: OPEN_CODE, amountBrl: '43' })
        })

        // C6 (review 2026-12-13): a focus refetch asked the API to prepare again
        it('a return to the app reads the reais typed no more while their preparation is held', async () => {
            mockPreview.mockImplementation(async (request: { amountBrl?: string }) => {
                if (!request.amountBrl) throw refusal(400, { code: 'PAYMENT_DESTINATION_MISSING_AMOUNT' })
                return prepared('t-1', 90_000, display(request.amountBrl, '8.062211', false))
            })
            const { result } = render({ brCode: OPEN_CODE, amountBrl: '42.50' })
            await waitFor(() => expect(result.current.reviewed?.prepared?.token).toBe('t-1'))
            const reads = mockPreview.mock.calls.length
            const now = Date.now()
            const clock = jest.spyOn(Date, 'now').mockReturnValue(now + 31_000)
            try {
                act(() => {
                    focusManager.setFocused(false)
                    focusManager.setFocused(true)
                })
                await act(async () => new Promise((resolve) => setTimeout(resolve, 20)))
                expect(mockPreview).toHaveBeenCalledTimes(reads)
            } finally {
                clock.mockRestore()
                focusManager.setFocused(undefined)
            }
        })

        it('with the op not ready, opens first with the token, then signs the opened payment today’s way', async () => {
            mockPrepare.mockReturnValue(new Promise(() => {}))
            mockOpen.mockResolvedValue(opened())
            const { result } = render({ brCode: FIXED_CODE })
            await waitFor(() => expect(result.current.reviewed?.prepared?.token).toBe(TOKEN))

            await act(async () => {
                await result.current.pay()
            })

            expect(mockOpen.mock.calls[0][0].prepared).toBe(TOKEN)
            const [, options] = mockSendTransactions.mock.calls[0]
            expect(options.prepared).toBeUndefined()
            expect(options.gate).toBeUndefined()
            expect(mockBroadcast).toHaveBeenCalledTimes(1)
            expect(stages().find((props) => props.stage === 'pay_clicked')).toMatchObject({ prepared: 'commitment' })
        })

        it('a preparation older than signWithinMs is never signed: the review is read again while Pay waits, at most twice', async () => {
            const second = deferred<unknown>()
            mockPreview
                .mockResolvedValueOnce(prepared('t-1', 50))
                .mockReturnValueOnce(second.promise)
                .mockResolvedValueOnce(prepared('t-3', 50))
            mockOpen.mockResolvedValue(opened())
            const { result } = render({ brCode: FIXED_CODE })
            await waitFor(() => expect(result.current.reviewed?.prepared?.token).toBe('t-1'))

            // aged out: read again, and Pay waits for it
            await waitFor(() => expect(mockPreview).toHaveBeenCalledTimes(2))
            await waitFor(() => expect(result.current.isRefreshingQuote).toBe(true))
            await act(async () => {
                await result.current.pay()
            })
            expect(mockOpen).not.toHaveBeenCalled()

            await act(async () => {
                second.resolve(prepared('t-2', 50))
            })
            await waitFor(() => expect(mockPreview).toHaveBeenCalledTimes(3))
            await waitFor(() => expect(result.current.reviewed?.prepared?.token).toBe('t-3'))
            // the third preparation ages out too: no read and no preparation is asked again
            await new Promise((resolve) => setTimeout(resolve, 150))
            expect(mockPreview).toHaveBeenCalledTimes(3)
            expect(mockPreview.mock.calls.map(([request]) => request)).toEqual([
                { brCode: FIXED_CODE },
                { brCode: FIXED_CODE },
                { brCode: FIXED_CODE },
            ])
            expect(result.current.isRefreshingQuote).toBe(false)

            await act(async () => {
                await result.current.pay()
            })
            // today's order: an open without the token, then a spend of the opened payment
            expect(mockOpen.mock.calls[0][0].prepared).toBeUndefined()
            expect(mockSendTransactions.mock.calls[0][1].prepared).toBeUndefined()
            expect(mockBroadcast).toHaveBeenCalledTimes(1)
        })

        // C2 (review 2026-12-13): on dev the review was never read again, so a refresh must not break it
        describe('a refresh that fails', () => {
            const initResults = () =>
                (posthog.capture as jest.Mock).mock.calls.filter(([name]) => name === 'pix_qr_init_result')
            const FAILURES: Array<[string, () => unknown]> = [
                ['a transport failure', () => new Error('Failed to fetch')],
                ['a wire refusal', () => refusal(422, { code: 'PIX_LIMIT_EXCEEDED' })],
            ]
            const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 50)))

            it.each(FAILURES)(
                'of a code with its own amount (%s) keeps the review as it was, sends no second init-result, stops preparing, and the next tap follows today’s order',
                async (_label, failure) => {
                    // the query's own retries of a transport failure, without their wait
                    queryClient.setDefaultOptions({ queries: { retry: false, retryDelay: 0 } })
                    mockPreview.mockResolvedValueOnce(prepared('t-1', 50)).mockImplementation(async () => {
                        throw failure()
                    })
                    mockOpen.mockResolvedValue(opened())
                    const { result } = render({ brCode: FIXED_CODE })
                    await waitFor(() => expect(result.current.reviewed?.prepared?.token).toBe('t-1'))
                    const shown = result.current.reviewed

                    await waitFor(() => expect(mockPreview.mock.calls.length).toBeGreaterThanOrEqual(2))
                    await settle()
                    expect(result.current.isRefreshingQuote).toBe(false)

                    expect(result.current.reviewed).toBe(shown)
                    expect(result.current.codeRefusal).toBeNull()
                    expect(result.current.error).toBeNull()
                    expect(initResults()).toEqual([
                        ['pix_qr_init_result', expect.objectContaining({ outcome: 'ready' })],
                    ])

                    // the screen asks no preparation again (the API prepares only when asked)
                    mockPreview.mockImplementation(async (request: { prepare?: boolean }) =>
                        request.prepare === false ? FIXED : prepared('t-2')
                    )
                    await act(async () => {
                        await queryClient.invalidateQueries({ queryKey: ['pix-pay-preview'] })
                    })
                    expect(mockPreview.mock.calls.at(-1)?.[0]).toEqual({ brCode: FIXED_CODE, prepare: false })

                    await act(async () => {
                        await result.current.pay()
                    })
                    expect(mockOpen.mock.calls[0][0].prepared).toBeUndefined()
                    expect(mockSendTransactions.mock.calls[0][1].prepared).toBeUndefined()
                    expect(mockBroadcast).toHaveBeenCalledTimes(1)
                }
            )

            it('of the reais typed keeps that review and shows no refusal', async () => {
                const reviewOf = prepared('t-1', 50, display('42.50', '8.062211', false))
                let amountReads = 0
                mockPreview.mockImplementation(async (request: { amountBrl?: string }) => {
                    if (!request.amountBrl) throw refusal(400, { code: 'PAYMENT_DESTINATION_MISSING_AMOUNT' })
                    amountReads += 1
                    if (amountReads === 1) return reviewOf
                    throw refusal(422, { code: 'PIX_LIMIT_EXCEEDED' })
                })
                const { result } = render({ brCode: OPEN_CODE, amountBrl: '42.50' })
                await waitFor(() => expect(result.current.reviewed?.prepared?.token).toBe('t-1'))
                const shown = result.current.reviewed

                await waitFor(() => expect(amountReads).toBe(2))
                await settle()
                expect(result.current.isRefreshingQuote).toBe(false)

                expect(result.current.reviewed).toBe(shown)
                expect(result.current.amountRefusal).toBeNull()
                expect(result.current.codeRefusal).toBeNull()
            })
        })

        it('a refreshed review whose figures moved against the user shows the quote-updated notice', async () => {
            mockPreview
                .mockResolvedValueOnce(prepared('t-1', 50))
                .mockResolvedValueOnce(prepared('t-2', 90_000, display('42.50', '8.090000')))
            const { result } = render({ brCode: FIXED_CODE })
            await waitFor(() => expect(result.current.reviewed?.prepared?.token).toBe('t-2'))
            expect(result.current.notice).toBe('reviewUpdatedQuote')
        })

        // C4 (review 2026-12-13): the stages the op group is compared on
        describe('qr_payment_stage of a prepared op and of a held payment', () => {
            const order = () => stages().map((props) => [props.stage, props.outcome ?? props.prepared])

            it('a normal prepared payment: tap, prompt, open, signature, send', async () => {
                mockOpen.mockResolvedValue(opened())
                const { result } = await reviewReady()

                await act(async () => {
                    await result.current.pay()
                })

                expect(order()).toEqual([
                    ['pay_clicked', 'op'],
                    ['signing_preparation_ready', 'op'],
                    ['lock_ready', 'success'],
                    ['signature_ready', 'success'],
                    ['request_sent', undefined],
                ])
            })

            it('a passkey dismissed while the open is slow is reported at the dismissal, then the attempt ends', async () => {
                const answer = deferred<unknown>()
                mockOpen.mockReturnValue(answer.promise)
                mockSendTransactions.mockImplementationOnce(async (_calls: unknown, options: SendOptions) => {
                    options.onPrepared?.()
                    throw Object.assign(new Error('The operation was not allowed.'), { name: 'NotAllowedError' })
                })
                const { result } = await reviewReady()

                const payment = startPay(result)
                await flush()
                // the open has not answered: the dismissal is already reported
                expect(order()).toEqual([
                    ['pay_clicked', 'op'],
                    ['signing_preparation_ready', 'op'],
                    ['signature_ready', 'cancelled'],
                ])

                await act(async () => {
                    answer.resolve(opened())
                    await payment
                })
                expect(order().slice(3)).toEqual([
                    ['lock_ready', 'success'],
                    ['attempt_finished', 'cancelled'],
                ])
            })

            it('a moved quote ends its attempt; the tap on the held payment is a continuation with no lock time', async () => {
                mockPreview.mockResolvedValue(FIXED)
                mockOpen.mockResolvedValue(opened(display('42.50', '8.090000')))
                const { result } = render({ brCode: FIXED_CODE })
                await waitFor(() => expect(result.current.reviewed).toEqual(FIXED))

                await act(async () => {
                    await result.current.pay()
                })
                expect(result.current.notice).toBe('reviewUpdatedQuote')
                await act(async () => {
                    await result.current.pay()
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
                    ['signing_preparation_ready', 'none', true],
                    ['signature_ready', 'success', true],
                    ['request_sent', undefined, true],
                ])
            })
        })

        it('reports whether the tap signed a prepared op, and lock_ready when the open answers', async () => {
            const answer = deferred<unknown>()
            mockOpen.mockReturnValue(answer.promise)
            const { result } = await reviewReady()

            const payment = startPay(result)
            await flush()
            await act(async () => {
                answer.resolve(opened())
                await payment
            })

            const names = stages().map((props) => props.stage)
            expect(names.slice(0, 4)).toEqual([
                'pay_clicked',
                'signing_preparation_ready',
                'lock_ready',
                'signature_ready',
            ])
            expect(stages()[0]).toMatchObject({ stage: 'pay_clicked', prepared: 'op' })
            expect(stages()[1]).toMatchObject({ stage: 'signing_preparation_ready', prepared: 'op' })
        })

        it('an old API’s review, without prepared, prepares nothing and says so', async () => {
            mockPreview.mockResolvedValue(FIXED)
            mockOpen.mockResolvedValue(opened())
            const { result } = render({ brCode: FIXED_CODE })
            await waitFor(() => expect(result.current.reviewed).toEqual(FIXED))

            await act(async () => {
                await result.current.pay()
            })

            expect(mockPrepare).not.toHaveBeenCalled()
            expect(mockOpen.mock.calls[0][0].prepared).toBeUndefined()
            expect(stages()[0]).toMatchObject({ stage: 'pay_clicked', prepared: 'none' })
        })

        it('sends the token in the open’s body and nowhere else; no event carries the code, the key or the token', async () => {
            mockOpen.mockResolvedValue(opened())
            const { result } = await reviewReady()

            await act(async () => {
                await result.current.pay()
            })

            expect(mockOpen.mock.calls[0][0].prepared).toBe(TOKEN)
            const idempotencyKey = mockOpen.mock.calls[0][0].idempotencyKey as string
            const urls = urlUpdates.map((event) => event.queryString).join(' ')
            expect(urls).not.toContain(TOKEN)
            const events = JSON.stringify((posthog.capture as jest.Mock).mock.calls)
            for (const secret of [TOKEN, FIXED_CODE, idempotencyKey]) expect(events).not.toContain(secret)
        })
    })

    // review 2, finding 6: blocked storage, or a reload right after signing, leaves no device mark
    it('a payment still waiting for its signature, with no device mark, reads as processing until the API ends it', async () => {
        const reopened = ({ children }: { children: ReactNode }) => (
            <NuqsTestingAdapter searchParams="?intentId=pay-1">
                <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
            </NuqsTestingAdapter>
        )
        mockRead
            .mockResolvedValueOnce({ provider: 'avenia', intentId: 'pay-1', state: 'awaiting_signature', perk: null })
            .mockResolvedValue({ provider: 'avenia', intentId: 'pay-1', state: 'cancelled', perk: null })
        const { result } = renderHook(
            () =>
                usePixPayment({
                    brCode: FIXED_CODE,
                    timestamp: '1',
                    enabled: true,
                    canStart: true,
                    amountBrl: undefined,
                    minimumBrl: '5',
                }),
            { wrapper: reopened }
        )
        await waitFor(() => expect(mockRead).toHaveBeenCalledTimes(1))
        await waitFor(() => expect(result.current.outcome).toBe('processing'))
        await waitFor(() => expect(result.current.outcome).toBe('cancelled'), { timeout: 6_000 })
        expect(mockRead).toHaveBeenCalledTimes(2)
    }, 10_000)

    it('reads a paid payment once more when its reward is not issued yet, then stops (API-CONTRACT-M5 §3)', async () => {
        const reopened = ({ children }: { children: ReactNode }) => (
            <NuqsTestingAdapter searchParams="?intentId=pay-1">
                <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
            </NuqsTestingAdapter>
        )
        const perk = {
            eligible: true,
            discountPercentage: 0,
            claimed: false,
            sponsoredUsd: 1,
            reason: 'Pix cashback',
            usageId: 'u-1',
            payoutStatus: 'pending',
        }
        mockRead
            .mockResolvedValueOnce({
                provider: 'avenia',
                intentId: 'pay-1',
                state: 'paid',
                status: 'COMPLETED',
                perk: null,
            })
            .mockResolvedValue({ provider: 'avenia', intentId: 'pay-1', state: 'paid', status: 'COMPLETED', perk })
        const { result } = renderHook(
            () =>
                usePixPayment({
                    brCode: FIXED_CODE,
                    timestamp: '1',
                    enabled: true,
                    canStart: true,
                    amountBrl: undefined,
                    minimumBrl: '5',
                }),
            { wrapper: reopened }
        )
        await waitFor(() => expect(result.current.outcome).toBe('paid'))
        expect(result.current.payment?.perk).toBeNull()
        await waitFor(() => expect(result.current.payment?.perk).toEqual(perk), { timeout: 6_000 })
        expect(mockRead).toHaveBeenCalledTimes(2)
    }, 10_000)

    // TASK-25776: the API pushes a history ping with no kind when the payment's intent moves
    const inApp = ({ children }: { children: ReactNode }) => (
        <NuqsTestingAdapter searchParams="?intentId=pay-1">
            <QueryClientProvider client={queryClient}>
                <SocketQueryRefresh />
                {children}
            </QueryClientProvider>
        </NuqsTestingAdapter>
    )
    const renderInApp = () =>
        renderHook(
            () =>
                usePixPayment({
                    brCode: FIXED_CODE,
                    timestamp: '1',
                    enabled: true,
                    canStart: true,
                    amountBrl: undefined,
                    minimumBrl: '5',
                }),
            { wrapper: inApp }
        )
    const push = () =>
        act(() => {
            mockSocketHandlers.history_entry?.forEach((cb) =>
                cb({ uuid: 'pay-1', type: 'TRANSACTION_INTENT', status: 'COMPLETED' })
            )
        })

    it('a history push reads the open payment at once, before its next 4 s poll', async () => {
        const { result } = renderInApp()
        await waitFor(() => expect(result.current.outcome).toBe('processing'))
        expect(mockRead).toHaveBeenCalledTimes(1)

        mockRead.mockResolvedValue({ provider: 'avenia', intentId: 'pay-1', state: 'paid', status: 'COMPLETED' })
        const pushedAt = Date.now()
        push()
        await waitFor(() => expect(result.current.outcome).toBe('paid'))
        expect(mockRead).toHaveBeenCalledTimes(2)
        expect(Date.now() - pushedAt).toBeLessThan(4_000)
    })

    // a ping can be for any entry: a final payment is not read again (its reward has its own one re-read)
    it.each(['paid', 'refunded', 'cancelled', 'needs_support'])(
        'a history push does not read a %s payment again',
        async (state) => {
            mockRead.mockResolvedValue({
                provider: 'avenia',
                intentId: 'pay-1',
                state,
                status: 'COMPLETED',
                perk: null,
            })
            const { result } = renderInApp()
            await waitFor(() => expect(result.current.payment?.state).toBe(state))

            push()
            await new Promise((resolve) => setTimeout(resolve, 300))
            expect(mockRead).toHaveBeenCalledTimes(1)
        }
    )
})

describe('usePixPayment: cancelling an unsigned QR payment on leave or amount change (TASK-26007)', () => {
    const cancelError = () => Object.assign(new Error('User cancelled'), { name: 'NotAllowedError' })
    let qc: QueryClient
    const wrap = ({ children }: { children: ReactNode }) => (
        <NuqsTestingAdapter>
            <QueryClientProvider client={qc}>{children}</QueryClientProvider>
        </NuqsTestingAdapter>
    )

    beforeEach(() => {
        jest.clearAllMocks()
        localStorage.clear()
        qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
        mockPreview.mockResolvedValue(FIXED)
        mockOpen.mockResolvedValue(opened())
    })

    it('keeps the open payment while staying on screen to retry, and cancels on unmount after passkey dismissal', async () => {
        mockSendTransactions.mockRejectedValueOnce(cancelError())
        const { result, unmount } = renderHook(
            () =>
                usePixPayment({
                    brCode: FIXED_CODE,
                    timestamp: '1',
                    enabled: true,
                    canStart: true,
                    amountBrl: undefined,
                    minimumBrl: '5',
                }),
            { wrapper: wrap }
        )
        await waitFor(() => expect(result.current.reviewed).toEqual(FIXED))

        await act(async () => {
            await result.current.pay()
        })
        expect(result.current.phase).toBe('idle')
        expect(mockCancelPayment).not.toHaveBeenCalled()

        unmount()
        expect(mockCancelPayment).toHaveBeenCalledTimes(1)
        expect(mockCancelPayment).toHaveBeenCalledWith('pay-1', { keepalive: true })
    })

    it('never cancels when a second tap signs and sends', async () => {
        mockSendTransactions
            .mockRejectedValueOnce(cancelError())
            .mockResolvedValueOnce({ receipt: { transactionHash: MINED, status: 'success', logs: [] } })
        const { result, unmount } = renderHook(
            () =>
                usePixPayment({
                    brCode: FIXED_CODE,
                    timestamp: '1',
                    enabled: true,
                    canStart: true,
                    amountBrl: undefined,
                    minimumBrl: '5',
                }),
            { wrapper: wrap }
        )
        await waitFor(() => expect(result.current.reviewed).toEqual(FIXED))

        await act(async () => {
            await result.current.pay()
        })
        await act(async () => {
            await result.current.pay()
        })
        expect(result.current.phase).toBe('sent')
        unmount()
        expect(mockCancelPayment).not.toHaveBeenCalled()
    })

    it('never cancels on unmount after an ambiguous MAYBE_SENT send error', async () => {
        mockSendTransactions.mockRejectedValueOnce(new Error('network timeout after sign'))
        const { result, unmount } = renderHook(
            () =>
                usePixPayment({
                    brCode: FIXED_CODE,
                    timestamp: '1',
                    enabled: true,
                    canStart: true,
                    amountBrl: undefined,
                    minimumBrl: '5',
                }),
            { wrapper: wrap }
        )
        await waitFor(() => expect(result.current.reviewed).toEqual(FIXED))

        await act(async () => {
            await result.current.pay()
        })
        unmount()
        expect(mockCancelPayment).not.toHaveBeenCalled()
    })

    it('cancels the unsigned open payment when the user edits the amount on an open-amount QR', async () => {
        const openDisplay = display('25.00', '5.000000', false)
        mockPreview.mockImplementation((req: { amountBrl?: string }) =>
            req.amountBrl
                ? Promise.resolve(openDisplay)
                : Promise.reject(refusal(400, { code: 'PAYMENT_DESTINATION_MISSING_AMOUNT' }))
        )
        mockOpen.mockResolvedValue(opened(openDisplay, 'pay-open-1'))
        mockSendTransactions.mockRejectedValueOnce(cancelError())

        const { result, rerender } = renderHook(
            ({ amountBrl }: { amountBrl: string }) =>
                usePixPayment({
                    brCode: OPEN_CODE,
                    timestamp: '1',
                    enabled: true,
                    canStart: true,
                    amountBrl,
                    minimumBrl: '5',
                }),
            { initialProps: { amountBrl: '25' }, wrapper: wrap }
        )
        await waitFor(() => expect(result.current.reviewed).toEqual(openDisplay), { timeout: 3000 })

        await act(async () => {
            await result.current.pay()
        })
        expect(mockCancelPayment).not.toHaveBeenCalled()

        rerender({ amountBrl: '40' })
        await waitFor(() => expect(mockCancelPayment).toHaveBeenCalledWith('pay-open-1', { keepalive: true }))

        // Editing back to the original amount must use a rotated idempotencyKey so the backend
        // opens a fresh payment instead of replaying the cancelled one into 409 PIX_PAYMENT_EXISTS.
        mockOpen.mockResolvedValueOnce(opened(openDisplay, 'pay-open-2'))
        mockSendTransactions.mockResolvedValueOnce({ receipt: { transactionHash: MINED, status: 'success', logs: [] } })
        rerender({ amountBrl: '25' })
        await waitFor(() => expect(result.current.reviewed).toEqual(openDisplay), { timeout: 3000 })
        await act(async () => {
            await result.current.pay()
        })
        expect(mockOpen).toHaveBeenCalledTimes(2)
        expect(mockOpen.mock.calls[1][0].idempotencyKey).not.toBe(mockOpen.mock.calls[0][0].idempotencyKey)
    })

    it('cancels on pagehide, clears held state and rotates keyGeneration for bfcache restore, and never cancels depositMaybeSent', async () => {
        // 1. After passkey dismissal, pagehide + bfcache pageshow restore must rotate keyGeneration so Pay opens fresh.
        mockOpen.mockResolvedValueOnce(opened(FIXED, 'pay-1')).mockResolvedValueOnce(opened(FIXED, 'pay-2'))
        mockSendTransactions
            .mockRejectedValueOnce(cancelError())
            .mockResolvedValueOnce({ receipt: { transactionHash: MINED, status: 'success', logs: [] } })
        const { result, unmount } = renderHook(
            () =>
                usePixPayment({
                    brCode: FIXED_CODE,
                    timestamp: '1',
                    enabled: true,
                    canStart: true,
                    amountBrl: undefined,
                    minimumBrl: '5',
                }),
            { wrapper: wrap }
        )
        await waitFor(() => expect(result.current.reviewed).toEqual(FIXED))

        await act(async () => {
            await result.current.pay()
        })
        act(() => {
            window.dispatchEvent(new Event('pagehide'))
            window.dispatchEvent(new Event('pageshow'))
        })
        expect(mockCancelPayment).toHaveBeenCalledTimes(1)
        expect(mockCancelPayment).toHaveBeenCalledWith('pay-1', { keepalive: true })

        await act(async () => {
            await result.current.pay()
        })
        expect(mockOpen).toHaveBeenCalledTimes(2)
        expect(mockOpen.mock.calls[1][0].idempotencyKey).not.toBe(mockOpen.mock.calls[0][0].idempotencyKey)
        expect(result.current.phase).toBe('sent')
        unmount()
        expect(mockCancelPayment).toHaveBeenCalledTimes(1)

        // 2. After quote-updated hold(), pagehide + pageshow restore must clear held so Pay opens fresh instead of signing pay-held.
        mockCancelPayment.mockClear()
        mockOpen.mockClear()
        mockSendTransactions.mockClear()
        const moved = display('42.50', '8.200000')
        mockOpen.mockResolvedValueOnce(opened(moved, 'pay-held')).mockResolvedValueOnce(opened(FIXED, 'pay-fresh'))
        mockSendTransactions.mockResolvedValueOnce({ receipt: { transactionHash: MINED, status: 'success', logs: [] } })
        const heldHook = renderHook(
            () =>
                usePixPayment({
                    brCode: FIXED_CODE,
                    timestamp: '3',
                    enabled: true,
                    canStart: true,
                    amountBrl: undefined,
                    minimumBrl: '5',
                }),
            { wrapper: wrap }
        )
        await waitFor(() => expect(heldHook.result.current.reviewed).toEqual(FIXED))
        await act(async () => {
            await heldHook.result.current.pay()
        })
        expect(heldHook.result.current.reviewed).toEqual(moved)
        act(() => {
            window.dispatchEvent(new Event('pagehide'))
            window.dispatchEvent(new Event('pageshow'))
        })
        expect(mockCancelPayment).toHaveBeenCalledWith('pay-held', { keepalive: true })
        expect(heldHook.result.current.reviewed).toEqual(FIXED)
        await act(async () => {
            await heldHook.result.current.pay()
        })
        expect(mockOpen).toHaveBeenCalledTimes(2)
        expect(mockOpen.mock.calls[1][0].idempotencyKey).not.toBe(mockOpen.mock.calls[0][0].idempotencyKey)
        heldHook.unmount()

        // 3. Second tab opens a payment already marked depositMaybeSent in localStorage and unmounts mid-open:
        mockCancelPayment.mockClear()
        localStorage.setItem('pix-withdraw-sent:pay-other', '1')
        let resolveOpen!: (value: unknown) => void
        mockOpen.mockReturnValueOnce(new Promise((resolve) => (resolveOpen = resolve)))
        const second = renderHook(
            () =>
                usePixPayment({
                    brCode: FIXED_CODE,
                    timestamp: '2',
                    enabled: true,
                    canStart: true,
                    amountBrl: undefined,
                    minimumBrl: '5',
                }),
            { wrapper: wrap }
        )
        await waitFor(() => expect(second.result.current.reviewed).toEqual(FIXED))
        let pending!: Promise<void>
        act(() => {
            pending = second.result.current.pay()
        })
        second.unmount()
        await act(async () => {
            resolveOpen(opened(FIXED, 'pay-other'))
            await pending
        })
        expect(mockCancelPayment).not.toHaveBeenCalled()
    })
})
