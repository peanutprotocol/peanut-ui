/** @jest-environment jsdom */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, screen, waitFor } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import en from '@/i18n/app/messages/en.json'
import { PAYMENT_LOADING_WORD_KEYS } from '@/components/Global/Loading/words'

/**
 * The two endings a Pix withdrawal shares with every other withdrawal (ruling
 * 2026-11-12): the payment loader while the provider pays, bounded by the
 * quoted arrival time, and the shared success view once the Pix landed. The
 * failure endings keep their own screen.
 */
jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
    usePathname: () => '/withdraw/pix',
    useSearchParams: () => new URLSearchParams(),
}))
jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: { user: { userId: 'u1' }, invitedBy: null } }),
}))
const mockOpenSupportWithMessage = jest.fn()
jest.mock('@/context/ModalsContext', () => ({
    useModalsContext: () => ({ openSupportWithMessage: mockOpenSupportWithMessage }),
    useModalsContextOptional: () => null,
}))
jest.mock('@/hooks/useSafeBack', () => ({ useSafeBack: () => jest.fn(), useReturnTo: () => jest.fn() }))
jest.mock('@/components/Global/NavHeader', () => ({
    __esModule: true,
    default: ({ title }: { title?: string }) => <div data-testid="nav-header">{title}</div>,
}))
jest.mock('@/components/Global/Loading', () => ({
    __esModule: true,
    default: () => <div data-testid="mascot-loader" />,
}))
jest.mock('@/components/Global/SoundPlayer', () => ({ SoundPlayer: () => <div data-testid="success-sound" /> }))
jest.mock('@/components/Provider/ProviderFinePrint', () => ({
    ProviderFinePrint: ({ providerId }: { providerId: string }) => <div>provider {providerId}</div>,
}))
const mockEntry = jest.fn()
jest.mock('@/hooks/useHistoryEntry', () => ({ useHistoryEntry: (...args: unknown[]) => mockEntry(...args) }))
// the real read, for the tests of how the screen reads the payout: GET /history/:id and the app's socket
const mockApiFetch = jest.fn()
jest.mock('@/utils/api-fetch', () => ({
    apiFetch: (...args: unknown[]) => mockApiFetch(...args),
    serverFetch: jest.fn(),
}))
// the app's real socket client, on a fake transport: a test delivers the frames the API sends
jest.mock('@/services/websocket', () => {
    const actual = jest.requireActual<typeof import('@/services/websocket')>('@/services/websocket')
    const socket = new actual.PeanutWebSocket('https://api.peanut.test', '/ws/charges/demo')
    return { ...actual, getWebSocketInstance: () => socket }
})
const mockTransport = {
    readyState: 1,
    send: jest.fn(),
    close: jest.fn(),
    onmessage: null as null | ((event: { data: string }) => void),
}
jest.mock('@/hooks/useRainCardOverview', () => ({ RAIN_CARD_OVERVIEW_QUERY_KEY: 'rain-card-overview' }))
// the shared success view's media and side effects, which jsdom cannot render
jest.mock('@/components/Global/PeanutMascot', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/TransactionDetails/TransactionDetailsDrawer', () => ({
    TransactionDetailsDrawer: () => null,
}))
jest.mock('@/hooks/useTransactionDetailsDrawer', () => ({
    useTransactionDetailsDrawer: () => ({
        selectedTxId: null,
        isTransactionSelected: () => false,
        openTransactionDetails: jest.fn(),
        closeTransactionDetails: jest.fn(),
    }),
}))
jest.mock('@/hooks/useTokenChainIcons', () => ({
    useTokenChainIcons: () => ({ tokenIconUrl: undefined, chainIconUrl: undefined }),
}))
jest.mock('@/hooks/usePointsConfetti', () => ({ usePointsConfetti: () => undefined }))
jest.mock('@/hooks/useAppReviewNudge', () => ({ useAppReviewNudge: () => undefined }))
jest.mock('@/hooks/useAppHaptic', () => ({ useAppHaptic: () => ({ triggerHaptic: jest.fn() }) }))
jest.mock('@/utils/demo', () => ({ isDemoMode: () => false }))
// a send's own read (its QR reward) and the QR lane's points estimate (ruling of 15 Nov)
const mockReadWithdrawal = jest.fn()
const mockCancelWithdrawal = jest.fn((_id: string, _init?: unknown) =>
    Promise.resolve({ status: 'CANCELLED', cancelled: true })
)
jest.mock('@/services/pix', () => ({
    pixApi: {
        readWithdrawal: (id: string) => mockReadWithdrawal(id),
        cancelWithdrawal: (id: string, init?: unknown) => mockCancelWithdrawal(id, init),
    },
}))
const mockCalculatePoints = jest.fn()
jest.mock('@/services/points', () => ({ pointsApi: { calculatePoints: (r: unknown) => mockCalculatePoints(r) } }))
jest.mock('@/components/Common/PointsCard', () => ({
    __esModule: true,
    default: ({ points }: { points: number }) => <div>points {points}</div>,
}))

import { PixWithdrawOutcome } from '../components/PixWithdrawOutcome'
import { SocketQueryRefresh } from '@/components/Global/SocketQueryRefresh'

const display = {
    amountBrl: '503.00',
    pixKey: '11144477735',
    ownAccount: true as boolean | null,
    holderTaxIdMasked: null,
    holderName: 'Ana Souza',
    bankName: 'Banco Inter',
    withdrawUsd: '92.504310',
    rate: '5.445692',
    fixedFeeBrl: '0.75',
    arrivalEstimateSeconds: 60,
    provider: 'Avenia' as const,
}
// GET /history/:id for the withdrawal, as the API sends it
const entry = (status: string, intentStatus?: string) => ({
    data: {
        uuid: 'w1',
        type: 'TRANSACTION_INTENT',
        timestamp: new Date('2026-11-12T10:00:00.000Z'),
        amount: '92.50431',
        chainId: '42161',
        tokenSymbol: 'USDC',
        tokenAddress: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
        status,
        userRole: 'SENDER',
        senderAccount: { identifier: 'demo', type: 'PEANUT_WALLET', isUser: true, username: 'demo' },
        recipientAccount: { identifier: '+5511912345678', fullName: 'ANA SOUZA', type: 'PIX', isUser: false },
        currency: { amount: '503.00', code: 'BRL' },
        extraData: { kind: 'OFFRAMP', provider: 'AVENIA', usdAmount: '92.50431', pixRecovery: null, intentStatus },
    },
    isLoading: false,
})
const CAPTIONS = PAYMENT_LOADING_WORD_KEYS.map((key) => `${en.paymentLoading[key]}...`)

const renderOutcome = (
    sent: Parameters<typeof PixWithdrawOutcome>[0]['sent'],
    providerId: Parameters<typeof PixWithdrawOutcome>[0]['providerId'] = 'avenia-br'
) =>
    renderWithIntl(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
            <PixWithdrawOutcome
                title="Withdraw"
                intentId="w1"
                providerId={providerId}
                sent={sent}
                onStartAgain={jest.fn()}
                onDone={jest.fn()}
            />
        </QueryClientProvider>
    )
const funded = { phase: 'funded' as const, display }

describe('PixWithdrawOutcome while the provider pays', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        jest.useFakeTimers()
    })
    afterEach(() => jest.useRealTimers())

    it('shows the shared payment loader under the withdrawal title, with no Done and no sound', () => {
        mockEntry.mockReturnValue(entry('PENDING', 'PROCESSING'))
        renderOutcome(funded)

        expect(screen.getByTestId('mascot-loader')).toBeInTheDocument()
        expect(screen.getByText(en.pix.withdraw.processingTitle)).toBeInTheDocument()
        expect(screen.getByText((text) => CAPTIONS.includes(text))).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: en.common.done })).toBeNull()
        expect(screen.queryByTestId('success-sound')).toBeNull()
    })

    it('falls back to "on its way" with Got it once the quoted arrival time has passed', () => {
        mockEntry.mockReturnValue(entry('PENDING', 'PROCESSING'))
        renderOutcome(funded)

        act(() => jest.advanceTimersByTime(59_999))
        expect(screen.getByTestId('mascot-loader')).toBeInTheDocument()

        act(() => jest.advanceTimersByTime(1))
        expect(screen.queryByTestId('mascot-loader')).toBeNull()
        expect(
            screen.getByText(en.pix.withdraw.sentTo.replace('{destination}', 'Banco Inter · Ana Souza'))
        ).toBeInTheDocument()
        expect(screen.getByText('R$503')).toBeInTheDocument()
        expect(screen.getByRole('button', { name: en.common.gotIt })).toBeInTheDocument()
    })

    // a reload has no quote: the loader lasts 90 s, then names no destination
    it('after a reload, falls back after 90 seconds to "on its way" without a destination', () => {
        mockEntry.mockReturnValue(entry('PENDING', 'PROCESSING'))
        renderOutcome(null)

        expect(screen.getByText(en.pix.withdraw.processingTitle)).toBeInTheDocument()
        act(() => jest.advanceTimersByTime(90_000))

        expect(screen.getByText(en.pix.withdraw.sent)).toBeInTheDocument()
        expect(screen.getByRole('button', { name: en.common.gotIt })).toBeInTheDocument()
    })

    it('a funded withdrawal that ended for support opens the chat with the withdrawal named', () => {
        mockEntry.mockReturnValue(entry('FAILED', 'FAILED'))
        renderOutcome(funded)

        expect(screen.getByText(en.pix.withdraw.stuck)).toBeInTheDocument()
        act(() => {
            screen.getByRole('button', { name: en.common.contactSupport }).click()
        })
        expect(mockOpenSupportWithMessage).toHaveBeenCalledWith(
            en.pix.withdraw.stuckSupportMessage.replace('{amount}', 'R$503').replace('{id}', 'w1')
        )
    })

    it('moves to the success view when the entry completes before the arrival time', () => {
        mockEntry.mockReturnValue(entry('PENDING', 'PROCESSING'))
        const view = renderOutcome(funded)
        act(() => jest.advanceTimersByTime(30_000))

        mockEntry.mockReturnValue(entry('COMPLETED'))
        view.rerender(
            <QueryClientProvider client={new QueryClient()}>
                <PixWithdrawOutcome
                    title="Withdraw"
                    intentId="w1"
                    providerId="avenia-br"
                    sent={funded}
                    onStartAgain={jest.fn()}
                    onDone={jest.fn()}
                />
            </QueryClientProvider>
        )

        expect(screen.getByText(en.payment.success.withdrew)).toBeInTheDocument()
        expect(screen.queryByTestId('mascot-loader')).toBeNull()
    })
})

// TASK-25776: once the provider paid, the result shows within about 3 s, or at once on the API's history push
describe('PixWithdrawOutcome reads the payout until it ends', () => {
    const { useHistoryEntry } = jest.requireActual<typeof import('@/hooks/useHistoryEntry')>('@/hooks/useHistoryEntry')
    // GET /history/:id, as the API answers it
    const read = (status: string, intentStatus?: string) => ({
        ok: true,
        json: () => Promise.resolve({ ...entry(status, intentStatus).data, timestamp: '2026-11-12T10:00:00.000Z' }),
    })
    const historyReads = () => mockApiFetch.mock.calls.filter(([path]) => String(path).startsWith('/history/w1')).length
    const advance = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms))
    // the app shell: the one socket listener that answers a history push, and the screen
    const renderInApp = (sent: Parameters<typeof PixWithdrawOutcome>[0]['sent'] = funded) =>
        renderWithIntl(
            <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
                <SocketQueryRefresh />
                <PixWithdrawOutcome
                    title="Withdraw"
                    intentId="w1"
                    providerId="avenia-br"
                    sent={sent}
                    onStartAgain={jest.fn()}
                    onDone={jest.fn()}
                />
            </QueryClientProvider>
        )

    // the socket client opens its transport once and keeps it across these tests
    const realWebSocket = global.WebSocket
    beforeAll(() => {
        global.WebSocket = Object.assign(
            jest.fn(() => mockTransport),
            { OPEN: 1, CONNECTING: 0 }
        ) as unknown as typeof WebSocket
    })
    afterAll(() => {
        global.WebSocket = realWebSocket
    })
    beforeEach(() => {
        jest.clearAllMocks()
        jest.useFakeTimers()
        mockEntry.mockImplementation(useHistoryEntry)
    })
    afterEach(() => jest.useRealTimers())

    it('reads an open payout every 3 s, shows the success view once it completed, then stops reading', async () => {
        mockApiFetch.mockResolvedValueOnce(read('PENDING', 'PROCESSING')).mockResolvedValue(read('COMPLETED'))
        renderInApp()
        await advance(0)
        expect(historyReads()).toBe(1)
        expect(screen.getByTestId('mascot-loader')).toBeInTheDocument()

        await advance(2_999)
        expect(historyReads()).toBe(1)
        await advance(1)
        expect(historyReads()).toBe(2)
        expect(await screen.findByText(en.payment.success.withdrew)).toBeInTheDocument()

        // the success view refreshes history once as it opens; after that nothing reads the completed payout
        const reads = historyReads()
        await advance(60_000)
        expect(historyReads()).toBe(reads)
    })

    it('shows the result at once when the history push for the withdrawal arrives', async () => {
        mockApiFetch.mockResolvedValueOnce(read('PENDING', 'PROCESSING')).mockResolvedValue(read('COMPLETED'))
        renderInApp()
        await advance(0)
        expect(historyReads()).toBe(1)

        // the frame the API sends when the intent's status moves: no kind, so the app reads again
        const pushedAt = Date.now()
        act(() => {
            mockTransport.onmessage?.({ data: JSON.stringify({ type: 'history_entry', data: { uuid: 'w1' } }) })
        })
        expect(await screen.findByText(en.payment.success.withdrew)).toBeInTheDocument()
        // well before the next 3 s read
        expect(Date.now() - pushedAt).toBeLessThan(3_000)
    })

    // the loader's window: past the quoted arrival time the screen says "on its way" with Got it, and the
    // read goes back to 15 s; a history push still shows a late result at once
    it.each([
        ['on its way (funded)', funded, read('PENDING', 'PROCESSING')],
        ['unconfirmed (no receipt)', { phase: 'unconfirmed' as const, display }, read('PENDING')],
    ])('%s: reads every 3 s within the 60 s arrival time, then every 15 s', async (_name, sent, pending) => {
        mockApiFetch.mockResolvedValue(pending)
        renderInApp(sent)
        await advance(0)
        await advance(57_000)
        expect(historyReads()).toBe(20)

        await advance(3_000)
        const reads = historyReads()
        await advance(14_000)
        expect(historyReads()).toBe(reads)
        await advance(2_000)
        expect(historyReads()).toBe(reads + 1)
    })

    it('stops reading once the payout ended: a refund reads no more', async () => {
        mockApiFetch.mockResolvedValueOnce(read('PENDING', 'PROCESSING')).mockResolvedValue(read('REFUNDED'))
        renderInApp()
        await advance(3_000)
        expect(await screen.findByText(en.pix.withdraw.refunded)).toBeInTheDocument()
        expect(historyReads()).toBe(2)

        await advance(60_000)
        expect(historyReads()).toBe(2)
    })

    // FAILED is not a final history state, so the hook keeps its own 15 s read; the screen asks for no faster one
    it('a payout that ended for support is read at the 15 s default, not every 3 s', async () => {
        mockApiFetch.mockResolvedValueOnce(read('PENDING', 'PROCESSING')).mockResolvedValue(read('FAILED'))
        renderInApp()
        await advance(3_000)
        expect(await screen.findByText(en.pix.withdraw.stuck)).toBeInTheDocument()
        expect(historyReads()).toBe(2)

        await advance(11_000)
        expect(historyReads()).toBe(2)
        await advance(4_000)
        expect(historyReads()).toBe(3)
    })

    it('reads again after a failed first read, and shows the result once a read succeeds', async () => {
        mockApiFetch
            .mockResolvedValueOnce({ ok: false, status: 503, json: () => Promise.resolve({}) })
            .mockResolvedValue(read('COMPLETED'))
        renderInApp()
        await advance(0)
        expect(historyReads()).toBe(1)
        expect(screen.getByTestId('mascot-loader')).toBeInTheDocument()

        await advance(3_000)
        expect(historyReads()).toBe(2)
        expect(await screen.findByText(en.payment.success.withdrew)).toBeInTheDocument()
    })
})

describe('PixWithdrawOutcome once the Pix landed', () => {
    beforeEach(() => jest.clearAllMocks())

    it('shows the shared success view: Withdrawn, the reais over the USD, the key at the bank, one sound', () => {
        mockEntry.mockReturnValue(entry('COMPLETED'))
        renderOutcome(funded)

        expect(screen.getByText(en.payment.success.withdrew)).toBeInTheDocument()
        expect(screen.getByText('R$503')).toBeInTheDocument()
        expect(screen.getByText('$92.50')).toBeInTheDocument()
        expect(screen.getByText('to your Pix key 111.444.777-35 at Banco Inter')).toBeInTheDocument()
        expect(screen.getAllByTestId('success-sound')).toHaveLength(1)
        expect(screen.getByRole('button', { name: en.payment.success.backToHome })).toBeInTheDocument()
        expect(screen.getByRole('button', { name: en.payment.success.seeReceipt })).toBeInTheDocument()
        expect(screen.getByText('provider avenia-br')).toBeInTheDocument()
        expect(
            screen.queryByText(en.pix.withdraw.sentTo.replace('{destination}', 'Banco Inter · Ana Souza'))
        ).toBeNull()
    })

    // the view is the one page shell: a shell around it stacked two min-h-inherit regions and pushed the
    // card down (Chip on 37aafd073)
    it('renders the success view as the one page shell, with its own header', () => {
        mockEntry.mockReturnValue(entry('COMPLETED'))
        const { container } = renderOutcome(funded)

        expect(container.querySelectorAll('.min-h-inherit')).toHaveLength(1)
        expect(screen.getAllByTestId('nav-header')).toHaveLength(1)
        expect(screen.getByTestId('nav-header')).toHaveTextContent('Withdraw')
    })

    it('names the key alone when the directory named no bank', () => {
        mockEntry.mockReturnValue(entry('COMPLETED'))
        renderOutcome({ phase: 'funded', display: { ...display, bankName: null, holderName: null } })

        expect(screen.getByText('to your Pix key 111.444.777-35')).toBeInTheDocument()
    })

    // TASK-24947: a payout to another person's key ends as a send to them
    it("ends a payout to another person's key as Sent, to the holder by name", () => {
        mockEntry.mockReturnValue(entry('COMPLETED'))
        renderOutcome({ phase: 'funded', display: { ...display, ownAccount: false, holderName: 'Bruno Lima' } })

        expect(screen.getByText(en.payment.success.justSent)).toBeInTheDocument()
        expect(screen.queryByText(en.payment.success.withdrew)).toBeNull()
        expect(screen.getByText('to Bruno Lima')).toBeInTheDocument()
    })

    // API-CONTRACT-M3 §8: after a reload the entry's payout says whom it paid
    it("after a reload, ends a payout to another person's key as Sent, by the entry's payout", () => {
        const paid = entry('COMPLETED')
        mockEntry.mockReturnValue({
            ...paid,
            data: {
                ...paid.data,
                extraData: {
                    ...paid.data.extraData,
                    pixPayout: {
                        pixKey: '+5511987654321',
                        holderName: 'Bruno Lima',
                        bankName: 'Nubank',
                        ownAccount: false,
                    },
                },
            },
        })
        renderOutcome(null)

        expect(screen.getByText(en.payment.success.justSent)).toBeInTheDocument()
        expect(screen.getByText('to Bruno Lima')).toBeInTheDocument()
    })

    // after a reload the entry is all the screen has: its reais, its USD, its key, and no bank
    it('after a reload, reads the amounts and the key from the history entry', () => {
        mockEntry.mockReturnValue(entry('COMPLETED'))
        renderOutcome(null)

        expect(screen.getByText(en.payment.success.withdrew)).toBeInTheDocument()
        expect(screen.getByText('R$503')).toBeInTheDocument()
        expect(screen.getByText('$92.50')).toBeInTheDocument()
        expect(screen.getByText('to your Pix key 11 91234-5678')).toBeInTheDocument()
    })
})

describe('PixWithdrawOutcome failure endings', () => {
    beforeEach(() => jest.clearAllMocks())

    it('keeps its own screen for a refused payout', () => {
        mockEntry.mockReturnValue(entry('REFUNDED'))
        renderOutcome(funded)

        expect(screen.getByText(en.pix.withdraw.refunded)).toBeInTheDocument()
        expect(screen.getByRole('button', { name: en.common.done })).toBeInTheDocument()
        expect(screen.queryByText(en.payment.success.withdrew)).toBeNull()
        expect(screen.queryByTestId('success-sound')).toBeNull()
    })

    // Chip: the route can name another provider by the time an ?intentId= link opens; the entry is the truth
    it('names the provider that opened the withdrawal, not the one the route names now', () => {
        mockEntry.mockReturnValue(entry('REFUNDED'))
        renderOutcome(null, 'manteca-br')

        expect(screen.getByText('provider avenia-br')).toBeInTheDocument()
        expect(screen.queryByText('provider manteca-br')).toBeNull()
    })

    it('shows no provider row after a reload when the entry names none', () => {
        const unnamed = entry('REFUNDED')
        mockEntry.mockReturnValue({
            ...unnamed,
            data: { ...unnamed.data, extraData: { ...unnamed.data.extraData, provider: undefined } },
        })
        renderOutcome(null, 'manteca-br')

        expect(screen.queryByText(/^provider /)).toBeNull()
    })
})

// The owner's ruling of 15 Nov: a send to another person's key earns what Manteca's key send earned,
// shown with the QR success's reward card and hold-to-claim (GET /pix/withdraw/:intentId's `perk`)
describe("PixWithdrawOutcome: a send's QR reward", () => {
    const perk = {
        eligible: true as const,
        discountPercentage: 0,
        claimed: false as const,
        sponsoredUsd: 1,
        reason: 'Pix cashback',
        usageId: 'usage-1',
        payoutStatus: 'pending' as const,
    }
    const read = (state: string, withPerk: Record<string, unknown> | null = perk) => ({
        provider: 'avenia',
        intentId: 'w1',
        state,
        status: 'COMPLETED',
        amountBrl: '503.00',
        holderName: 'Bruno Lima',
        ownAccount: false,
        perk: withPerk,
    })
    const toBruno = { phase: 'funded' as const, display: { ...display, ownAccount: false, holderName: 'Bruno Lima' } }
    // the hold's label is drawn twice (under and over its fill)
    const holdButton = () => screen.queryAllByText(en.qrPay.success.claimReward)[0] ?? null

    beforeEach(() => {
        jest.clearAllMocks()
        mockEntry.mockReturnValue(entry('COMPLETED'))
        mockCalculatePoints.mockResolvedValue({ estimatedPoints: 46 })
    })

    it('a paid send with a reward: the reward card and the hold, in place of the points and the other CTAs', async () => {
        mockReadWithdrawal.mockResolvedValue(read('paid'))
        renderOutcome(toBruno)

        expect(await screen.findByText(en.qrPay.success.earnedRewardTitle)).toBeInTheDocument()
        expect(mockReadWithdrawal).toHaveBeenCalledWith('w1')
        expect(holdButton()).toBeInTheDocument()
        expect(screen.queryByText('points 46')).toBeNull()
        expect(screen.queryByRole('button', { name: en.payment.success.backToHome })).toBeNull()
    })

    it('a reward already paid out reads as claimed: its banner, no hold', async () => {
        mockReadWithdrawal.mockResolvedValue(read('paid', { ...perk, payoutStatus: 'completed', txHash: '0xab' }))
        renderOutcome(toBruno)

        expect(await screen.findByText(en.qrPay.success.earnedRewardTitle)).toBeInTheDocument()
        expect(holdButton()).toBeNull()
        expect(screen.getByRole('button', { name: en.payment.success.backToHome })).toBeInTheDocument()
    })

    it('a send whose read is not paid (refunded) shows no reward, only its points', async () => {
        mockReadWithdrawal.mockResolvedValue(read('refunded'))
        renderOutcome(toBruno)

        expect(await screen.findByText('points 46')).toBeInTheDocument()
        expect(screen.queryByText(en.qrPay.success.earnedRewardTitle)).toBeNull()
        expect(holdButton()).toBeNull()
    })

    it('a paid send no campaign rewards shows the QR lane points', async () => {
        mockReadWithdrawal.mockResolvedValue(read('paid', null))
        renderOutcome(toBruno)

        expect(await screen.findByText('points 46')).toBeInTheDocument()
        expect(mockCalculatePoints).toHaveBeenCalledWith({ actionType: 'MANTECA_QR_PAYMENT', usdAmount: 92.50431 })
    })

    // the API's selfPay (a1c2b82d9): a send to a holder with the user's own name earns neither
    it('a send the read marks as one to the user’s own account shows no reward and no points', async () => {
        mockReadWithdrawal.mockResolvedValue({ ...read('paid'), selfPay: true })
        renderOutcome(toBruno)

        await waitFor(() => expect(mockReadWithdrawal).toHaveBeenCalledWith('w1'))
        expect(await screen.findByText(en.payment.success.justSent)).toBeInTheDocument()
        await new Promise((resolve) => setTimeout(resolve, 20))
        expect(screen.queryByText(en.qrPay.success.earnedRewardTitle)).toBeNull()
        expect(holdButton()).toBeNull()
        expect(screen.queryByText('points 46')).toBeNull()
        expect(mockCalculatePoints).not.toHaveBeenCalled()
    })

    it('a payout to the user’s own key reads no reward and shows no QR points', async () => {
        renderOutcome(funded)

        expect(await screen.findByText(en.payment.success.withdrew)).toBeInTheDocument()
        await waitFor(() => expect(mockReadWithdrawal).not.toHaveBeenCalled())
        expect(mockCalculatePoints).not.toHaveBeenCalled()
        expect(screen.queryByText(en.qrPay.success.earnedRewardTitle)).toBeNull()
    })
})

describe('PixWithdrawOutcome cancels unsigned withdrawal when leaving not-sent (TASK-26007)', () => {
    beforeEach(() => jest.clearAllMocks())

    it('cancels once with keepalive on Try again when outcome is Avenia AWAITING_USER_ACTION not-sent', () => {
        mockEntry.mockReturnValue(entry('PENDING', 'AWAITING_USER_ACTION'))
        const view = renderOutcome(null)

        expect(screen.getByText(en.pix.withdraw.notSent)).toBeInTheDocument()
        expect(mockCancelWithdrawal).not.toHaveBeenCalled()

        act(() => {
            screen.getByRole('button', { name: en.common.tryAgain }).click()
        })
        expect(mockCancelWithdrawal).toHaveBeenCalledTimes(1)
        expect(mockCancelWithdrawal).toHaveBeenCalledWith('w1', { keepalive: true })

        view.unmount()
        expect(mockCancelWithdrawal).toHaveBeenCalledTimes(1)
    })

    it('does not cancel on passive unmount, on Manteca entries, or on already-CANCELLED Avenia entries', () => {
        // Passive unmount without clicking Try again / Done (e.g. second device or blocked storage)
        mockEntry.mockReturnValue(entry('PENDING', 'AWAITING_USER_ACTION'))
        const passive = renderOutcome(null)
        passive.unmount()
        expect(mockCancelWithdrawal).not.toHaveBeenCalled()

        // Already-CANCELLED Avenia row
        mockEntry.mockReturnValue(entry('CANCELLED', 'CANCELLED'))
        const cancelled = renderOutcome(null)
        act(() => {
            screen.getByRole('button', { name: en.common.tryAgain }).click()
        })
        cancelled.unmount()
        expect(mockCancelWithdrawal).not.toHaveBeenCalled()

        // Manteca row (has no /cancel endpoint)
        const mantecaEntry = entry('FAILED', 'FAILED')
        mantecaEntry.data.extraData.provider = 'MANTECA'
        mockEntry.mockReturnValue(mantecaEntry)
        const manteca = renderOutcome(null, 'manteca-br')
        act(() => {
            screen.getByRole('button', { name: en.common.tryAgain }).click()
        })
        manteca.unmount()
        expect(mockCancelWithdrawal).not.toHaveBeenCalled()
    })

    it('never cancels when outcome is on-its-way', () => {
        mockEntry.mockReturnValue(entry('PENDING', 'PROCESSING'))
        const view = renderOutcome(funded)
        view.unmount()
        expect(mockCancelWithdrawal).not.toHaveBeenCalled()
    })
})

// "Done" is also the word for a completed transaction in some languages (pt "Concluído")
describe('PixWithdrawOutcome never says Done on a withdrawal that is not complete', () => {
    beforeEach(() => jest.clearAllMocks())

    it.each([
        ['unconfirmed', { phase: 'unconfirmed' as const, display }, entry('PENDING'), en.pix.withdraw.unconfirmed],
        ['stuck', funded, entry('FAILED', 'FAILED'), en.pix.withdraw.stuck],
        ['not sent', null, entry('PENDING', 'AWAITING_USER_ACTION'), en.pix.withdraw.notSent],
    ])('%s: the way out reads "Got it"', (_, sent, read, line) => {
        mockEntry.mockReturnValue(read)
        renderOutcome(sent)
        expect(screen.getByText(line)).toBeInTheDocument()
        expect(screen.getByRole('button', { name: en.common.gotIt })).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: en.common.done })).toBeNull()
    })
})
